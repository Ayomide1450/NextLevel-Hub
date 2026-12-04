import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSpeechToTextConfigured } from "@/lib/speech-to-text";
import { startInterview } from "@/lib/voice-interview-ai";
import { notifyInviteInterviewStarted } from "@/lib/interview-invite-notify";
import { logError } from "@/lib/error-log";
import {
  CANDIDATE_SESSION_COOKIE,
  MAX_CODE_ATTEMPTS,
  createCandidateSession,
  isInviteUsable,
  normalizeEmail,
  verifyInviteCode,
} from "@/lib/interview-invite";

export const maxDuration = 60;

// POST /api/interview-invite/[token]/verify — { code }
//
// This is the entire "login" for a company-referred candidate. It accepts
// the 6-digit code, provisions (or reuses) their ExternalCandidate row,
// creates the InterviewSession with its opening question, and sets the
// opaque candidate cookie. No User row, no NextAuth, no password — see
// interview-invite.ts for why that's deliberate.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // Keyed on the token, not the IP: the thing being protected is one
  // invite's 6-digit code, and an IP-keyed limit both punishes candidates
  // behind a shared NAT/carrier gateway and does nothing against an
  // attacker spreading attempts across addresses. The per-invite
  // failedAttempts ceiling below is the real defence; this just blunts the
  // request rate.
  try {
    const { allowed } = await checkRateLimit(`interview-invite-verify:${token}`, 20, 10 * 60 * 1000);
    if (!allowed) {
      return NextResponse.json({ error: "Too many attempts — please wait a few minutes and try again." }, { status: 429 });
    }
  } catch (err) {
    console.error("Interview invite rate-limit check failed:", err);
  }

  const body = await request.json().catch(() => ({}));
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter the 6-digit code from your invite email." }, { status: 400 });
  }

  const invite = await prisma.interviewInvite.findUnique({ where: { token } });
  if (!invite) return NextResponse.json({ error: "This interview link isn't valid." }, { status: 404 });

  if (invite.failedAttempts >= MAX_CODE_ATTEMPTS) {
    return NextResponse.json(
      { error: "This invite has been locked after too many incorrect codes. Ask the company to resend it." },
      { status: 423 }
    );
  }

  if (!verifyInviteCode(code, invite.codeHash)) {
    await prisma.interviewInvite.update({
      where: { id: invite.id },
      data: { failedAttempts: { increment: 1 } },
    });
    const remaining = MAX_CODE_ATTEMPTS - (invite.failedAttempts + 1);
    return NextResponse.json(
      {
        error:
          remaining > 0
            ? `That code isn't right — ${remaining} ${remaining === 1 ? "attempt" : "attempts"} left.`
            : "That code isn't right. This invite is now locked — ask the company to resend it.",
      },
      { status: 401 }
    );
  }

  const email = normalizeEmail(invite.candidateEmail);

  if (invite.status === "COMPLETED") {
    try {
      const candidate = await prisma.externalCandidate.upsert({
        where: { email },
        create: { email, name: invite.candidateName, phone: invite.candidatePhone },
        update: { name: invite.candidateName, phone: invite.candidatePhone ?? undefined },
      });
      if (!invite.sessionId) return NextResponse.json({ error: "This interview link isn't valid." }, { status: 404 });
      const { token: sessionToken, expiresAt } = await createCandidateSession(
        invite.externalCandidateId ?? candidate.id,
        invite.id
      );
      const jar = await cookies();
      jar.set(CANDIDATE_SESSION_COOKIE, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        expires: expiresAt,
      });
      return NextResponse.json({ sessionId: invite.sessionId, resumed: true });
    } catch (err) {
      console.error("Interview invite re-entry error:", err);
      logError("api/interview-invite/verify re-entry", err);
      return NextResponse.json({ error: "Couldn't reopen your interview. Please try again." }, { status: 502 });
    }
  }

  // An invite that already has a session is a RESUME, not a new start, and
  // the 48h window gates handing out a new interview. authorizeInterviewSession
  // already lets a STARTED invite whose session is still IN_PROGRESS carry
  // on past expiry (see interview-actor.ts); 403-ing here would lock the
  // candidate out of the front door of an interview the live page would
  // happily let them finish. Gated on the session's own status so we never
  // issue a cookie for a session the live page will then reject.
  const existingSession = invite.sessionId
    ? await prisma.interviewSession.findUnique({ where: { id: invite.sessionId }, select: { status: true } })
    : null;
  const resumingInProgress = existingSession?.status === "IN_PROGRESS";

  // Belt and braces on the completed case. The check at the top of this route
  // reads `invite.status`, whose COMPLETED flip is allowed to fail silently
  // (see effectiveInviteStatus) — and if it did, a candidate with a valid
  // code would be handed a fresh start on an interview they had already sat,
  // overwriting nothing but producing a second, contradictory session.
  if (existingSession?.status === "COMPLETED") {
    return NextResponse.json(
      {
        error:
          "You've already completed this interview. Your answers were submitted — there's nothing more to do.",
      },
      { status: 409 }
    );
  }

  if (!resumingInProgress && !isInviteUsable(invite)) {
    return NextResponse.json(
      { error: "This interview link has expired. Ask the company that invited you to send a new one." },
      { status: 403 }
    );
  }

  // Only gates STARTING an interview. A resume has no session to create,
  // and the panel falls back to a typed answer when transcription fails, so
  // turning someone away from an interview they're already mid-way through
  // because the STT provider is unconfigured would strand them for nothing.
  if (!resumingInProgress && !isSpeechToTextConfigured()) {
    return NextResponse.json({ error: "AI Interview isn't available right now. Please try again later." }, { status: 503 });
  }

  try {
    // Keyed by email so a candidate invited by two companies is one person
    // with two interviews, not two rows (see ExternalCandidate). `update`
    // refreshes the name/phone from the most recent invite — the newer
    // company's spelling of their name is the better one to show.
    const candidate = await prisma.externalCandidate.upsert({
      where: { email },
      create: { email, name: invite.candidateName, phone: invite.candidatePhone },
      update: { name: invite.candidateName, phone: invite.candidatePhone ?? undefined },
    });

    // Resuming: the invite already has a session, so re-issue a cookie for
    // it rather than starting a second interview. This is the path taken
    // when someone closes the tab mid-interview and re-opens the email
    // link, which is common enough to be the normal case, not an edge one.
    let sessionId = invite.sessionId;
    let resumed = false;

    if (sessionId) {
      resumed = true;
    } else {
      // The opening question is generated BEFORE the session row is
      // written, so a provider failure leaves no half-built interview the
      // candidate would land in with no question to answer — the same
      // ordering POST /api/interviews already uses.
      const openingQuestion = await startInterview({
        type: invite.type,
        role: invite.roleTitle,
        industry: null,
        experienceLevel: invite.experienceLevel,
        difficulty: invite.difficulty,
        targetQuestions: invite.targetQuestions,
        jobDescription: invite.jobDescription,
      });

      const session = await prisma.interviewSession.create({
        data: {
          externalCandidateId: candidate.id,
          type: invite.type,
          role: invite.roleTitle,
          jobDescription: invite.jobDescription,
          companyName: invite.companyName,
          experienceLevel: invite.experienceLevel,
          difficulty: invite.difficulty,
          targetQuestions: invite.targetQuestions,
          voice: invite.voice,
          turns: { create: { turnIndex: 0, questionText: openingQuestion } },
        },
      });
      sessionId = session.id;

      await prisma.interviewInvite.update({
        where: { id: invite.id },
        data: {
          status: "STARTED",
          startedAt: new Date(),
          sessionId: session.id,
          externalCandidateId: candidate.id,
          // Zeroed on success so a candidate who fat-fingered the code a
          // few times isn't left one typo away from a lock on a later
          // resume.
          failedAttempts: 0,
        },
      });

      notifyInviteInterviewStarted({
        recruiterId: invite.recruiterId,
        candidateName: invite.candidateName,
        roleTitle: invite.roleTitle,
      }).catch(() => {});
    }

    const { token: sessionToken, expiresAt } = await createCandidateSession(candidate.id, invite.id);

    const jar = await cookies();
    jar.set(CANDIDATE_SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
    });

    return NextResponse.json({ sessionId, resumed });
  } catch (err) {
    console.error("Interview invite verify error:", err);
    logError("api/interview-invite/verify", err);
    return NextResponse.json({ error: "Couldn't start your interview. Please try again." }, { status: 502 });
  }
}
