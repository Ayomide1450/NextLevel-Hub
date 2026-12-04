import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSpeechToTextConfigured } from "@/lib/speech-to-text";
import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";
import { sendCompanyInterviewInviteEmail } from "@/lib/email";
import { resolveCompanySender } from "@/lib/company-sender";
import { logError } from "@/lib/error-log";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import {
  generateInviteToken,
  generateInviteCode,
  hashInviteCode,
  inviteExpiryFromNow,
  isInviteUsable,
  normalizeEmail,
} from "@/lib/interview-invite";
import { allowedStageTransitions } from "@/lib/interview-stage";
import { effectiveInviteStatus } from "@/lib/interview-invite-views";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";
import {
  getDeliveryForRecipients,
  pickLatestDelivery,
  CANDIDATE_EMAIL_TYPES,
} from "@/lib/email-delivery";

// 300, not 30. This route does up to MAX_CANDIDATES_PER_REQUEST sequential
// external email sends in one invocation, and 30s was a guess that the loop
// would always fit — the comment below used to claim 25 sends "sit comfortably
// inside maxDuration". They do not when the provider is slow: the function was
// killed mid-batch, the platform answered with an HTML error page, and the
// recruiter saw a JSON parse error while some invites had already gone out.
//
// Raising the ceiling is the right fix rather than shrinking the batch,
// because the per-candidate work is already committed as it goes (so a kill is
// genuinely partial) and the response is the only place the recruiter learns
// which rows succeeded. Losing that is the actual damage.
export const maxDuration = 300;

const VALID_QUESTION_COUNTS = [4, 6, 8];
const MAX_JD_CHARS = 6000; // mirrors MAX_JD_CHARS in voice-interview-ai.ts — no point storing more than the prompt will ever use

// One request = one role, up to this many candidates. Each candidate costs a
// DB write plus an external email send inside a single serverless
// invocation, so the cap is really a runtime budget. 25 sequential sends fit
// inside the 300s maxDuration above with a lot of room; they did NOT fit
// inside the 30s it used to be, which is how a batch send came to die
// mid-loop. 200 would still be too many. A recruiter working a larger
// pipeline sends a second batch.
const MAX_CANDIDATES_PER_REQUEST = 25;

/** Per-candidate outcome, so one bad row never sinks the rest of the batch. */
type InviteResult = {
  email: string;
  name: string;
  status:
    | "SENT"
    | "ALREADY_INVITED"
    | "ALREADY_INTERVIEWED"
    | "DUPLICATE"
    | "INVALID"
    | "EMAIL_FAILED"
    | "RATE_LIMITED"
    | "FAILED";
  message?: string;
  inviteId?: string;
};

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
  // Resolved through the team, not just this user's own profile: a
  // colleague invited into a verified company's workspace inherits that
  // verification. Checking only their own profile would block every team
  // member who never went through company verification themselves — which
  // is every team member, by definition.
  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return {
      ok: false,
      status: 403,
      error:
        company.reason === "NOT_RECRUITER"
          ? "Only recruiter accounts can send interview invites."
          : "Your company needs to be verified before you can invite candidates to interview. We review this manually — you'll get an email once it's approved.",
    };
  }
  return { ok: true, companyName: company.companyName };
}

// GET /api/recruiter/interview-invites — the recruiter's own invites,
// newest first, with just enough of the session to render a status + score
// column. The report itself is fetched per-invite by the detail route.
export async function GET(request: Request) {
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const gate = await requireVerifiedRecruiter(recruiterId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  // The team's invites, not just this user's — that visibility IS the
  // point of a shared workspace. A recruiter with no team gets exactly
  // their own id back, so behaviour is unchanged for them.
  const team = await getTeamContext(recruiterId);

  // The deleted list is a separate view, not a flag on every row: it's looked
  // at rarely (to undo a mistake) and mixing soft-deleted candidates into the
  // active pipeline is exactly the bug this split fixes.
  const url = new URL(request.url);
  const wantsDeleted = url.searchParams.get("view") === "deleted";

  const invites = await prisma.interviewInvite.findMany({
    // Two shapes count as deleted, and both have to be handled: an invite
    // soft-deleted here (deletedAt set), and a session deleted before this
    // feature existed, which left the invite row untouched. That second case
    // is why deleted interviews were still appearing in this list — the
    // session was gone but nothing filtered the invite pointing at it.
    where: {
      recruiterId: { in: team.visibleRecruiterIds },
      ...(wantsDeleted
        ? {
            OR: [{ deletedAt: { not: null } }, { session: { status: "DELETED" } }],
            // A permanently-deleted interview keeps a tombstone row (status
            // REVOKED + deletedAt) so the PURGED audit event survives — but
            // "Delete permanently" promised the recruiter it was gone, so it
            // must not reappear in the Deleted list. That exact combination is
            // only ever produced by the purge; a plain revoke never sets
            // deletedAt, and archiving never flips status to REVOKED.
            NOT: { AND: [{ status: "REVOKED" }, { deletedAt: { not: null } }] },
          }
        : LIVE_INVITE_SCOPE),
    },
    orderBy: wantsDeleted ? { deletedAt: "desc" } : { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      candidateName: true,
      candidateEmail: true,
      roleTitle: true,
      status: true,
      stage: true,
      stageUpdatedAt: true,
      deletedAt: true,
      // Marks the invite as standing in for an on-platform job applicant
      // rather than a real interview invitation. The assessment picker needs
      // it to apply the eligibility exemption — see
      // assessment-eligibility.ts — and it is why that rule can tell "never
      // invited to interview" apart from "invited and didn't turn up".
      applicationId: true,
      expiresAt: true,
      createdAt: true,
      startedAt: true,
      emailSentAt: true,
      // Never the token or codeHash — the recruiter has no legitimate use
      // for the raw link (the candidate was emailed it), and exposing it
      // here would let a recruiter sit their own candidate's interview.
      session: {
        select: {
          id: true,
          status: true,
          overallScore: true,
          completedAt: true,
          // Just the count on the list — the reports themselves are read on
          // the detail view. A recruiter scanning 25 rows needs to know
          // "this one hit a problem", not what the problem was.
          _count: { select: { issueReports: true } },
        },
      },
    },
  });

  // Did the candidate actually receive what we sent them? EmailLog.status
  // only ever recorded that the provider ACCEPTED the send, which is also
  // true of an accepted send to a typo'd address that reached nobody.
  //
  // Fetched for the whole page in one query rather than per row: 25
  // candidates would otherwise be 25 round-trips for a status badge.
  const deliveries = await getDeliveryForRecipients(
    invites.map((i) => i.candidateEmail),
    CANDIDATE_EMAIL_TYPES
  ).catch(() => new Map());

  // "EXPIRED" is computed, not stored — nothing sweeps PENDING rows on a
  // schedule (no free Vercel cron slot, see CLAUDE.md), so the list has to
  // derive it the same way isInviteUsable does.
  const now = new Date();
  return NextResponse.json({
    canInviteCandidates: team.canInviteCandidates,
    invites: invites.map((invite) => ({
      ...invite,
      // Not the raw column — see effectiveInviteStatus for the two
      // corrections it makes and why each one exists.
      status: effectiveInviteStatus(invite, now),
      // Computed server-side so the dropdown can't offer a move the route
      // would reject. "AI interview" drops out once the candidate has
      // actually sat it — see allowedStageTransitions.
      allowedStages: allowedStageTransitions(invite.stage, invite.session?.status === "COMPLETED"),
      openIssueCount: invite.session?._count.issueReports ?? 0,
      // Null when no webhook has arrived for this candidate — rendered as
      // "not confirmed", never as "not delivered". The distinction matters:
      // webhooks may not be configured at all, and claiming a successfully
      // delivered email never arrived would have a recruiter chasing someone
      // who already has it.
      delivery: pickLatestDelivery(deliveries, invite.candidateEmail, CANDIDATE_EMAIL_TYPES),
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

  const team = await getTeamContext(recruiterId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your team access is view-only — ask the workspace owner for full access to invite candidates." },
      { status: 403 }
    );
  }

  // The interview is unusable without transcription, and the candidate
  // finding that out is a wasted invite and a bad first impression of the
  // company that sent them — fail here instead.
  if (!isSpeechToTextConfigured()) {
    return NextResponse.json({ error: "AI Interview isn't configured yet (missing GROQ_API_KEY)." }, { status: 501 });
  }

  const body = await request.json().catch(() => ({}));

  // Accepts a batch: one shared role/JD/settings, many candidates. Still
  // accepts the old single-candidate shape so nothing that posts
  // candidateName/candidateEmail breaks.
  const rawCandidates: unknown[] = Array.isArray(body.candidates)
    ? body.candidates
    : [{ name: body.candidateName, email: body.candidateEmail, phone: body.candidatePhone }];

  if (rawCandidates.length === 0) {
    return NextResponse.json({ error: "Add at least one candidate." }, { status: 400 });
  }
  if (rawCandidates.length > MAX_CANDIDATES_PER_REQUEST) {
    return NextResponse.json(
      { error: `You can invite up to ${MAX_CANDIDATES_PER_REQUEST} candidates at a time.` },
      { status: 400 }
    );
  }

  const roleTitle = typeof body.roleTitle === "string" ? body.roleTitle.trim().slice(0, 200) : "";
  const jobDescription = typeof body.jobDescription === "string" ? body.jobDescription.trim().slice(0, MAX_JD_CHARS) : "";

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

  // Normalize and de-duplicate the batch before touching the DB. Pasting a
  // list from a spreadsheet very often contains the same person twice; two
  // invites for one candidate and one role would let them sit the interview
  // twice and leave the recruiter with two contradictory reports.
  const seen = new Set<string>();
  const parsed: { name: string; email: string; phone: string | null }[] = [];
  const results: InviteResult[] = [];

  for (const raw of rawCandidates) {
    const row = (raw ?? {}) as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim().slice(0, 120) : "";
    const email = typeof row.email === "string" ? normalizeEmail(row.email) : "";
    const phone = typeof row.phone === "string" && row.phone.trim() ? row.phone.trim().slice(0, 40) : null;

    if (!name) {
      results.push({ email: email || "(blank)", name, status: "INVALID", message: "A name is required." });
      continue;
    }
    if (!looksLikeEmail(email)) {
      results.push({ email: email || "(blank)", name, status: "INVALID", message: "That email doesn't look valid." });
      continue;
    }
    if (seen.has(email)) {
      results.push({ email, name, status: "DUPLICATE", message: "Listed more than once — invited only once." });
      continue;
    }

    seen.add(email);
    parsed.push({ name, email, phone });
  }

  if (parsed.length === 0) {
    return NextResponse.json({ error: "None of those candidates were valid.", results }, { status: 400 });
  }

  // Dedup is checked across the whole team: two colleagues working the
  // same shortlist must not each send the same candidate an invite for the
  // same role, which would let them sit it twice and produce two
  // contradictory reports.
  const teamIds = team.visibleRecruiterIds;

  const expiresLabel = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";

  // Where candidate replies land. Resolved once per request, from the
  // workspace owner (not this member), so the invite speaks for the company
  // and a reply reaches the company inbox no matter who sent it.
  const sender = await resolveCompanySender(recruiterId);

  // Sequential, not Promise.all: these are N external email sends sharing
  // one serverless invocation, and firing them concurrently is the fastest
  // way to trip the provider's own rate limit and have half the batch fail
  // for a reason that has nothing to do with the recruiter's input.
  let rateLimited = false;

  for (const candidate of parsed) {
    // Charged per invite rather than per request: checkRateLimit writes one
    // row per call, so a single batched request would otherwise cost one
    // unit no matter how many emails it sent, making the limit meaningless.
    // Checking inside the loop keeps the existing primitive untouched and
    // lets the response say exactly which candidates were cut off.
    if (rateLimited) {
      results.push({
        email: candidate.email,
        name: candidate.name,
        status: "RATE_LIMITED",
        message: "Hourly invite limit reached — send this one again later.",
      });
      continue;
    }

    const { allowed } = await checkRateLimit(`interview-invite-create:${recruiterId}`, 80, 60 * 60 * 1000);
    if (!allowed) {
      rateLimited = true;
      results.push({
        email: candidate.email,
        name: candidate.name,
        status: "RATE_LIMITED",
        message: "Hourly invite limit reached — send this one again later.",
      });
      continue;
    }

    try {
      // One live invite per (candidate, role, company) — chasing a
      // candidate should resend the SAME link, not mint a second one.
      //
      // COMPLETED is in this check, not just PENDING/STARTED. Leaving it out
      // meant a candidate who had already sat the interview for this exact
      // role — including one the team had already rejected or hired — could
      // be silently re-invited, producing a second interview and a second
      // report for the same role with nothing flagging it. The recruiter
      // sending a batch has no way to remember 25 names, so the tool has to.
      //
      // Deleted invites are deliberately NOT matched: deleting an interview
      // and inviting that person again is a coherent thing to want, and
      // blocking it would mean the only way to re-interview someone is to
      // restore a record you chose to remove. That intent needs the SHARED
      // scope to actually hold — a bare `deletedAt: null` here still matched
      // an invite whose session had been deleted, so deleting an interview
      // left the candidate permanently un-reinvitable.
      const existing = await prisma.interviewInvite.findFirst({
        where: {
          recruiterId: { in: teamIds },
          candidateEmail: candidate.email,
          roleTitle,
          ...LIVE_INVITE_SCOPE,
          status: { in: ["PENDING", "STARTED", "COMPLETED"] },
        },
        orderBy: { createdAt: "desc" },
      });

      // An already-finished interview is a different situation from a live
      // invite, and saying "already invited — use Resend" would be actively
      // wrong advice (there is nothing to resend; the interview is done).
      if (existing?.status === "COMPLETED") {
        results.push({
          email: candidate.email,
          name: candidate.name,
          status: "ALREADY_INTERVIEWED",
          message: "Already completed this interview — open their report instead of re-inviting.",
          inviteId: existing.id,
        });
        continue;
      }

      if (existing && isInviteUsable(existing)) {
        results.push({
          email: candidate.email,
          name: candidate.name,
          status: "ALREADY_INVITED",
          message: "Already invited for this role — use Resend on that invite instead.",
          inviteId: existing.id,
        });
        continue;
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
          candidateName: candidate.name,
          candidateEmail: candidate.email,
          candidatePhone: candidate.phone,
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

      // The code travels in the URL so the emailed button alone gets the
      // candidate in — clicking a link from that inbox is already proof
      // they control it, which is all a separately-typed code established.
      // The plaintext code exists only here and in the email (only its hash
      // is stored), so a failed send genuinely strands the invite and is
      // reported per-candidate rather than swallowed.
      const interviewUrl = `${baseUrl}/interview/invite/${token}?c=${code}`;

      try {
        await sendCompanyInterviewInviteEmail(
          candidate.email,
          candidate.name,
          gate.companyName,
          roleTitle,
          interviewUrl,
          code,
          expiresLabel(expiresAt),
          { replyToEmail: sender.replyTo }
        );
        await prisma.interviewInvite.update({ where: { id: invite.id }, data: { emailSentAt: new Date() } });
        results.push({ email: candidate.email, name: candidate.name, status: "SENT", inviteId: invite.id });
      } catch (err) {
        logError("api/recruiter/interview-invites send", err);
        // The invite row stays on purpose — Resend regenerates a fresh code
        // against it, rather than losing the typed-out JD to a transient
        // provider outage.
        results.push({
          email: candidate.email,
          name: candidate.name,
          status: "EMAIL_FAILED",
          message: "Invite created but the email didn't send — use Resend.",
          inviteId: invite.id,
        });
      }
    } catch (err) {
      logError("api/recruiter/interview-invites create", err);
      results.push({
        email: candidate.email,
        name: candidate.name,
        status: "FAILED",
        message: "Something went wrong creating this invite.",
      });
    }
  }

  const sent = results.filter((r) => r.status === "SENT").length;

  // 201 whenever at least one invite went out, even with failures in the
  // batch — the recruiter needs the per-candidate breakdown either way, and
  // a blanket error would hide the ones that succeeded and tempt a re-send
  // of the whole list.
  return NextResponse.json({ sent, total: parsed.length, results }, { status: sent > 0 ? 201 : 502 });
}
