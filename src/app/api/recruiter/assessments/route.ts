import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { sendAssessmentInviteEmail } from "@/lib/email";
import { recordInviteEvent, resolveActorName } from "@/lib/interview-invite-events";
import { issueAssessmentFromTemplate } from "@/lib/assessment-attempt";
import { ensureInviteForApplication } from "@/lib/applicant-assessment-invite";
import {
  checkAssessmentEligibility,
  INELIGIBILITY_MESSAGES,
} from "@/lib/assessment-eligibility";
import { clampExtraTimeSeconds, getRoleFamily } from "@/lib/assessment-roles";
import { getSection, parseSectionPlan, planTotalItems } from "@/lib/assessment-sections";
import { planForTemplate } from "@/lib/assessment-attempt";
import { sectionAllowances, totalAllowedSecondsForDisplay } from "@/lib/assessment-timer";

// Sequential sends, same as the invite batch — concurrent sends trip the
// email provider's own rate limit.
export const maxDuration = 60;

// One request = one template, up to this many candidates. The cap is a
// runtime budget rather than a policy: each candidate costs a transaction
// plus an external send inside one invocation. Mirrors
// MAX_CANDIDATES_PER_REQUEST in the interview-invites route.
const MAX_CANDIDATES_PER_REQUEST = 25;

/** Per-candidate outcome, so one bad row never sinks the rest of the batch. */
type AssessmentResult = {
  inviteId: string;
  candidateName: string;
  status:
    | "SENT"
    | "ALREADY_SENT"
    | "NOT_FOUND"
    | "NOT_ELIGIBLE"
    | "EMAIL_FAILED"
    | "RATE_LIMITED"
    | "FAILED";
  message?: string;
  assessmentId?: string;
};

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}

/** The workspace's assessments, newest first — the recruiter's results list. */
export async function GET(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  const status = new URL(request.url).searchParams.get("status");

  const assessments = await prisma.candidateAssessment.findMany({
    where: {
      kind: "LIVE_TIMED",
      invite: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      title: true,
      status: true,
      roleFamily: true,
      autoScore: true,
      maxScore: true,
      score: true,
      durationSeconds: true,
      extraTimeSeconds: true,
      sectionsJson: true,
      startedAt: true,
      submittedAt: true,
      scoredAt: true,
      dueAt: true,
      createdAt: true,
      publicLinkId: true,
      tabSwitchCount: true,
      pasteCount: true,
      faceMonitoringSupported: true,
      invite: {
        select: { id: true, candidateName: true, candidateEmail: true, roleTitle: true, stage: true },
      },
      _count: { select: { questions: true } },
    },
  });

  return NextResponse.json({
    assessments: assessments.map((a) => ({
      ...a,
      roleFamilyLabel: getRoleFamily(a.roleFamily).label,
      // From the snapshotted section plan, not from durationSeconds — that
      // column is the ROLE section's allowance alone now, and reporting it
      // as the whole test would understate a 60-minute battery as 30. The
      // helper falls back to durationSeconds for pre-battery rows, which
      // have no plan and would otherwise render as "0 min".
      totalSeconds: totalAllowedSecondsForDisplay(
        parseSectionPlan(a.sectionsJson),
        a.durationSeconds,
        a.extraTimeSeconds
      ),
      // Surfaced on the list, not buried in the detail view: whether this
      // candidate's identity was proven by an emailed code or merely typed
      // into a public form changes how the score should be read.
      selfRegistered: a.publicLinkId !== null,
      questionCount: a._count.questions,
    })),
  });
}

/**
 * Issues a reviewed template to one or more candidates already in the
 * pipeline, and emails each of them.
 *
 * Refuses an unreviewed template outright. That is the enforcement point for
 * the whole "AI writes, human approves" model — without it, generation and
 * sending collapse into one step and nobody ever reads what went out.
 */
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your access level is read-only, so you cannot send assessments." },
      { status: 403 }
    );
  }

  // Defence in depth, matching every other route that emails a stranger
  // (interview-invites, remind, close-out, assessment-templates,
  // assessment-links). In practice an unverified recruiter cannot reach a
  // reviewed template to send, so this closed no hole — but "this endpoint
  // emails somebody who never signed up here, so the company must be
  // verified" is the rule, and a send route is exactly where it belongs
  // rather than being inferred from an upstream step.
  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can send assessments."
            : "Your company needs to be verified before you can send assessments to candidates.",
      },
      { status: 403 }
    );
  }

  let body: {
    templateId?: unknown;
    inviteIds?: unknown;
    /**
     * Applicants to one of this recruiter's own postings.
     *
     * Resolved to invite ids before the send loop, because the whole
     * assessment surface is keyed on InterviewInvite — see
     * ensureInviteForApplication for why an applicant needs one at all and
     * why that is better than a second nullable owner on
     * CandidateAssessment.
     */
    applicationIds?: unknown;
    dueAt?: unknown;
    extraTimeSeconds?: unknown;
    whatItCovers?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const templateId = typeof body.templateId === "string" ? body.templateId : "";
  if (!templateId) return NextResponse.json({ error: "Pick an assessment to send." }, { status: 400 });

  const template = await prisma.assessmentTemplate.findFirst({
    where: { id: templateId, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: {
      id: true,
      title: true,
      reviewedAt: true,
      durationSeconds: true,
      sections: true,
      sectionDurationsJson: true,
      roleFamily: true,
      _count: { select: { questions: true } },
    },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!template.reviewedAt) {
    return NextResponse.json(
      {
        error:
          "Review and approve this assessment before sending it. The questions are AI-generated and nobody has checked them yet.",
      },
      { status: 400 }
    );
  }
  if (template._count.questions === 0) {
    return NextResponse.json({ error: "This assessment has no questions." }, { status: 400 });
  }

  const requestedInviteIds = Array.isArray(body.inviteIds)
    ? [...new Set(body.inviteIds.filter((i): i is string => typeof i === "string" && i.length > 0))]
    : [];
  const applicationIds = Array.isArray(body.applicationIds)
    ? [...new Set(body.applicationIds.filter((i): i is string => typeof i === "string" && i.length > 0))]
    : [];

  // Applicants are turned into invites BEFORE the cap and the send loop, so
  // the rest of this route stays a single uniform path over invite ids and
  // the cap counts real people rather than whichever shape they arrived in.
  const resolvedResults: AssessmentResult[] = [];
  const inviteIds = [...requestedInviteIds];
  for (const applicationId of applicationIds) {
    const shim = await ensureInviteForApplication(applicationId, userId);
    if (!shim.ok) {
      resolvedResults.push({
        inviteId: applicationId,
        candidateName: "",
        status: "NOT_FOUND",
        message:
          shim.reason === "FORBIDDEN"
            ? "You can only assess applicants to postings in your workspace."
            : "That applicant could not be found.",
      });
      continue;
    }
    if (!inviteIds.includes(shim.inviteId)) inviteIds.push(shim.inviteId);
  }

  if (inviteIds.length === 0) {
    return NextResponse.json(
      resolvedResults.length > 0
        ? { results: resolvedResults }
        : { error: "Pick at least one candidate." },
      { status: resolvedResults.length > 0 ? 201 : 400 }
    );
  }
  if (inviteIds.length > MAX_CANDIDATES_PER_REQUEST) {
    return NextResponse.json(
      { error: `You can send to at most ${MAX_CANDIDATES_PER_REQUEST} candidates at a time.` },
      { status: 400 }
    );
  }

  const dueAt =
    typeof body.dueAt === "string" && body.dueAt ? new Date(body.dueAt) : null;
  if (dueAt && (Number.isNaN(dueAt.getTime()) || dueAt.getTime() <= Date.now())) {
    return NextResponse.json({ error: "That start-by date is in the past." }, { status: 400 });
  }

  const extraTimeSeconds =
    typeof body.extraTimeSeconds === "number" ? clampExtraTimeSeconds(body.extraTimeSeconds) : 0;
  const whatItCovers =
    typeof body.whatItCovers === "string" && body.whatItCovers.trim()
      ? body.whatItCovers.trim().slice(0, 300)
      : null;

  const invites = await prisma.interviewInvite.findMany({
    where: {
      id: { in: inviteIds },
      recruiterId: { in: team.visibleRecruiterIds },
      // Shared scope, not a bare deletedAt: this route emails the candidate,
      // and a deleted candidate must not be reachable through an invite id
      // that is no longer visible anywhere in the UI.
      ...LIVE_INVITE_SCOPE,
    },
    select: {
      id: true,
      recruiterId: true,
      candidateName: true,
      candidateEmail: true,
      companyName: true,
      roleTitle: true,
      // The three facts the eligibility rule needs.
      status: true,
      stage: true,
      applicationId: true,
    },
  });
  const inviteById = new Map(invites.map((i) => [i.id, i]));

  // Computed once outside the per-candidate loop: the plan is a property of
  // the template and the extra time is the same for every candidate in this
  // batch, so recomputing it 25 times would be pure waste.
  const emailPlan = planForTemplate(template);
  const emailAllowances = sectionAllowances(emailPlan, extraTimeSeconds);

  const actorName = await resolveActorName(userId);
  // Seeded with any applicant that could not be resolved above, so one bad
  // row is reported alongside the rest instead of sinking the batch.
  const results: AssessmentResult[] = [...resolvedResults];

  for (const inviteId of inviteIds) {
    const invite = inviteById.get(inviteId);
    if (!invite) {
      results.push({ inviteId, candidateName: "", status: "NOT_FOUND" });
      continue;
    }

    // The assessment is the stage AFTER the AI interview, so a candidate
    // picked from the interview list must have completed theirs. Enforced
    // here and not only in the picker: the picker hides ineligible people,
    // but a stale tab or a direct POST would otherwise still send a timed
    // test to somebody nobody has screened — or, worst of all, to somebody
    // already rejected. See assessment-eligibility.ts, including why an
    // applicant to one of the company's own postings is exempt.
    const eligibility = checkAssessmentEligibility(invite);
    if (!eligibility.eligible) {
      results.push({
        inviteId,
        candidateName: invite.candidateName,
        status: "NOT_ELIGIBLE",
        message: INELIGIBILITY_MESSAGES[eligibility.reason],
      });
      continue;
    }

    // Charged PER CANDIDATE inside the loop, not once per request.
    // checkRateLimit writes one row per call, so a batched request would
    // otherwise cost a single unit no matter how many emails it sent — the
    // exact reasoning recorded for the invite batch, and the reason a `cost`
    // param was deliberately not added to that shared primitive.
    const limit = await checkRateLimit(`assessment-send:${userId}`, 100, 60 * 60 * 1000);
    if (!limit.allowed) {
      results.push({
        inviteId,
        candidateName: invite.candidateName,
        status: "RATE_LIMITED",
        message: "Hourly send limit reached — send the rest shortly.",
      });
      continue;
    }

    // One live assessment per candidate per template. Re-sending the same
    // test to someone already sitting it would hand them a second attempt
    // at different questions, which is both unfair to everyone else and
    // impossible to report on coherently.
    const existing = await prisma.candidateAssessment.findFirst({
      where: {
        inviteId,
        templateId: template.id,
        status: { in: ["SENT", "STARTED", "SUBMITTED", "SCORED"] },
      },
      select: { id: true, status: true },
    });
    if (existing) {
      results.push({
        inviteId,
        candidateName: invite.candidateName,
        status: "ALREADY_SENT",
        message:
          existing.status === "SENT"
            ? "Already sent — use Resend if they didn't get it."
            : "They have already started or finished this assessment.",
        assessmentId: existing.id,
      });
      continue;
    }

    try {
      const issued = await issueAssessmentFromTemplate({
        inviteId,
        templateId: template.id,
        dueAt,
        extraTimeSeconds,
      });
      if (!issued) {
        results.push({ inviteId, candidateName: invite.candidateName, status: "FAILED" });
        continue;
      }

      const sender = await resolveCompanySender(invite.recruiterId);
      const email = await sendAssessmentInviteEmail(
        invite.candidateEmail,
        invite.candidateName,
        brandedCompanyName(sender, invite.companyName),
        invite.roleTitle,
        `${appUrl()}/assessment/${issued.token}`,
        {
          durationSeconds: emailAllowances.reduce((sum, n) => sum + n, 0),
          sections: emailPlan.map((entry, i) => ({
            label: getSection(entry.section).label,
            itemCount: entry.itemCount,
            durationSeconds: emailAllowances[i] ?? entry.durationSeconds,
            scored: entry.scored,
          })),
          dueAt,
          whatItCovers,
          hasExtraTime: extraTimeSeconds > 0,
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
        }
      );

      // Recorded whether or not the email landed, and saying which.
      //
      // A failed send is the case that most needs a trail entry, not least:
      // somebody has to chase it, and "who issued this and when?" has to
      // stay answerable. An earlier version wrote the event only on the
      // success path, so an assessment that existed but never reached the
      // candidate had no record of ever being created — found in a real
      // browser run, where the trail jumped straight from the invite to the
      // candidate starting a test nobody could see had been sent.
      await recordInviteEvent({
        inviteId,
        type: "ASSESSMENT_SENT",
        actorType: "RECRUITER",
        actorId: userId,
        actorName,
        message: email.success
          ? `${actorName} sent the "${template.title}" assessment to ${invite.candidateName}.`
          : `${actorName} issued the "${template.title}" assessment to ${invite.candidateName}, but the email failed to send.`,
      }).catch(() => {});

      if (!email.success) {
        // The assessment row stays. The candidate can still be reached with
        // Resend, and deleting it would lose the snapshot that was already
        // taken — a failed send is a delivery problem, not a reason to
        // discard the test that was issued.
        results.push({
          inviteId,
          candidateName: invite.candidateName,
          status: "EMAIL_FAILED",
          assessmentId: issued.id,
          message: "Created, but the email didn't go out. Try Resend.",
        });
        continue;
      }

      results.push({
        inviteId,
        candidateName: invite.candidateName,
        status: "SENT",
        assessmentId: issued.id,
      });
    } catch (err) {
      console.error(`Issuing assessment for invite ${inviteId} failed:`, err);
      logError("api/recruiter/assessments:issue", err);
      results.push({ inviteId, candidateName: invite.candidateName, status: "FAILED" });
    }
  }

  return NextResponse.json({ results }, { status: 201 });
}
