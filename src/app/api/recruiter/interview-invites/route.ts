import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSpeechToTextConfigured } from "@/lib/speech-to-text";
import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";
import { sendCompanyInterviewInviteEmail } from "@/lib/email";
import { logError } from "@/lib/error-log";
import {
  generateInviteToken,
  generateInviteCode,
  hashInviteCode,
  inviteExpiryFromNow,
  isInviteUsable,
  normalizeEmail,
} from "@/lib/interview-invite";

export const maxDuration = 30;

const VALID_QUESTION_COUNTS = [4, 6, 8];
const MAX_JD_CHARS = 6000; // mirrors MAX_JD_CHARS in voice-interview-ai.ts — no point storing more than the prompt will ever use

// Email is the identity for an ExternalCandidate (unique column), so a
// malformed one doesn't just bounce — it permanently claims a bad row. Same
// deliberately-simple shape check used elsewhere in the app rather than a
// clever RFC-complete regex.
function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/**
 * Confirms the caller is a recruiter whose company an admin has actually
 * verified, and returns their company name.
 *
 * The verification gate is not optional here, and is stricter than posting
 * an opportunity: this endpoint causes a stranger to be emailed and asked
 * to sit in front of their webcam and have their face recorded. An
 * unverified account that can send those invites is a face-and-voice
 * harvesting tool with our branding on the email. Posting a fake job
 * listing is recoverable; this isn't.
 */
async function requireVerifiedRecruiter(
  userId: string
): Promise<{ ok: true; companyName: string } | { ok: false; status: 403; error: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, name: true, profile: { select: { company: true, companyVerified: true } } },
  });

  if (!user || user.role !== "RECRUITER") {
    return { ok: false, status: 403, error: "Only recruiter accounts can send interview invites." };
  }
  if (!user.profile?.companyVerified) {
    return {
      ok: false,
      status: 403,
      error:
        "Your company needs to be verified before you can invite candidates to interview. We review this manually — you'll get an email once it's approved.",
    };
  }

  return { ok: true, companyName: user.profile.company?.trim() || user.name?.trim() || "A hiring company" };
}

// GET /api/recruiter/interview-invites — the recruiter's own invites,
// newest first, with just enough of the session to render a status + score
// column. The report itself is fetched per-invite by the detail route.
export async function GET() {
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const gate = await requireVerifiedRecruiter(recruiterId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const invites = await prisma.interviewInvite.findMany({
    where: { recruiterId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      candidateName: true,
      candidateEmail: true,
      roleTitle: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      startedAt: true,
      emailSentAt: true,
      // Never the token or codeHash — the recruiter has no legitimate use
      // for the raw link (the candidate was emailed it), and exposing it
      // here would let a recruiter sit their own candidate's interview.
      session: { select: { id: true, status: true, overallScore: true, completedAt: true } },
    },
  });

  // "EXPIRED" is computed, not stored — nothing sweeps PENDING rows on a
  // schedule (no free Vercel cron slot, see CLAUDE.md), so the list has to
  // derive it the same way isInviteUsable does.
  const now = new Date();
  return NextResponse.json({
    invites: invites.map((invite) => ({
      ...invite,
      status: isInviteUsable(invite, now) ? invite.status : invite.status === "COMPLETED" ? "COMPLETED" : "EXPIRED",
    })),
  });
}

// POST /api/recruiter/interview-invites
// Creates one invite and emails the candidate a link + 6-digit code. Does
// NOT create the InterviewSession — that happens when the candidate
// actually verifies their code (see /api/interview-invite/[token]/verify),
// so an ignored invite costs zero AI calls. Deliberately bypasses
// getUsageStatus/recordUsage for VOICE_INTERVIEW entirely: that quota
// meters a candidate's own free weekly self-practice, and this candidate
// has no account to meter.
export async function POST(request: Request) {
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const gate = await requireVerifiedRecruiter(recruiterId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  // The interview is unusable without transcription, and the candidate
  // finding that out is a wasted invite and a bad first impression of the
  // company that sent them — fail here instead.
  if (!isSpeechToTextConfigured()) {
    return NextResponse.json({ error: "AI Interview isn't configured yet (missing GROQ_API_KEY)." }, { status: 501 });
  }

  const { allowed } = await checkRateLimit(`interview-invite-create:${recruiterId}`, 40, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "You've sent a lot of invites in the last hour — please slow down." }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));

  const candidateName = typeof body.candidateName === "string" ? body.candidateName.trim().slice(0, 120) : "";
  const candidateEmailRaw = typeof body.candidateEmail === "string" ? normalizeEmail(body.candidateEmail) : "";
  const candidatePhone = typeof body.candidatePhone === "string" && body.candidatePhone.trim()
    ? body.candidatePhone.trim().slice(0, 40)
    : null;
  const roleTitle = typeof body.roleTitle === "string" ? body.roleTitle.trim().slice(0, 200) : "";
  const jobDescription = typeof body.jobDescription === "string" ? body.jobDescription.trim().slice(0, MAX_JD_CHARS) : "";

  if (!candidateName) return NextResponse.json({ error: "Candidate name is required." }, { status: 400 });
  if (!looksLikeEmail(candidateEmailRaw)) return NextResponse.json({ error: "A valid candidate email is required." }, { status: 400 });
  if (!roleTitle) return NextResponse.json({ error: "Role title is required." }, { status: 400 });
  // A one-line JD produces generic questions, which defeats the entire
  // point of a role-specific interview — better to reject than to quietly
  // deliver a bad interview the company only discovers from the report.
  if (jobDescription.length < 120) {
    return NextResponse.json(
      { error: "Paste the job description (at least a short paragraph) — the interview questions are built from it." },
      { status: 400 }
    );
  }

  const industry = typeof body.industry === "string" && body.industry.trim() ? body.industry.trim().slice(0, 200) : null;
  const experienceLevel = ["entry", "mid", "senior"].includes(body.experienceLevel) ? body.experienceLevel : null;
  const difficulty = ["easy", "medium", "hard"].includes(body.difficulty) ? body.difficulty : null;
  const targetQuestions = VALID_QUESTION_COUNTS.includes(body.targetQuestions) ? body.targetQuestions : 6;
  const voice = typeof body.voice === "string" && isValidVoice(body.voice) ? body.voice : DEFAULT_VOICE;

  // One live invite per (candidate, role, company) — re-sending to chase a
  // candidate is normal and should resend the SAME link, not mint a second
  // one. Two live invites for the same role would let the candidate sit the
  // interview twice and leave the recruiter with two contradictory reports.
  const existing = await prisma.interviewInvite.findFirst({
    where: { recruiterId, candidateEmail: candidateEmailRaw, roleTitle, status: { in: ["PENDING", "STARTED"] } },
  });
  if (existing && isInviteUsable(existing)) {
    return NextResponse.json(
      {
        error: "You've already invited this candidate to interview for this role — resend that invite instead of creating a new one.",
        existingInviteId: existing.id,
      },
      { status: 409 }
    );
  }

  const token = generateInviteToken();
  const code = generateInviteCode();
  const expiresAt = inviteExpiryFromNow();

  const invite = await prisma.interviewInvite.create({
    data: {
      token,
      codeHash: hashInviteCode(code),
      recruiterId,
      companyName: gate.companyName,
      candidateName,
      candidateEmail: candidateEmailRaw,
      candidatePhone,
      roleTitle,
      jobDescription,
      type: "CUSTOM_FROM_JD",
      experienceLevel,
      difficulty,
      targetQuestions,
      voice,
      expiresAt,
    },
  });

  // The plaintext code exists only in this function and in the email —
  // only its hash is stored, so a failed send genuinely strands the invite
  // and has to be surfaced rather than swallowed. Awaited (not
  // fire-and-forget) for exactly that reason.
  const interviewUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${token}`;
  try {
    await sendCompanyInterviewInviteEmail(
      candidateEmailRaw,
      candidateName,
      gate.companyName,
      roleTitle,
      interviewUrl,
      code,
      expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    );
    await prisma.interviewInvite.update({ where: { id: invite.id }, data: { emailSentAt: new Date() } });
  } catch (err) {
    logError("api/recruiter/interview-invites send", err);
    // The invite row stays, deliberately — the recruiter can hit Resend,
    // which regenerates a fresh code against this same row, rather than
    // losing the typed-out JD to a transient Resend outage.
    return NextResponse.json(
      {
        id: invite.id,
        emailSent: false,
        error: "The invite was created but we couldn't email it — try resending in a moment.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json({ id: invite.id, emailSent: true }, { status: 201 });
}
