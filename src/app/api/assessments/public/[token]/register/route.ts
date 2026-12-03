import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { issueAssessmentFromTemplate, planForTemplate } from "@/lib/assessment-attempt";
import {
  isPublicLinkOpen,
  looksLikeEmail,
  normalizeSelfRegisteredName,
} from "@/lib/assessment-public-link";
import { normalizeEmail, generateInviteToken, generateInviteCode, hashInviteCode, inviteExpiryFromNow } from "@/lib/interview-invite";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { resolveCompanySender } from "@/lib/company-sender";
import { sendAssessmentInviteEmail } from "@/lib/email";
import { getSection } from "@/lib/assessment-sections";
import { sectionAllowances } from "@/lib/assessment-timer";

export const maxDuration = 30;

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}

/**
 * Lets a candidate the company never emailed register themselves for an
 * assessment, from a link pasted into a job post.
 *
 * This is the only unauthenticated endpoint in the feature that CREATES
 * rows and SENDS email, so it is worth being explicit about what it is and
 * is not:
 *
 * **The identity it produces is self-asserted.** Nobody has proved they
 * control the address they typed. That is a deliberate trade — requiring a
 * verification round-trip before letting someone start would lose a large
 * share of real candidates at the exact moment they were willing to do the
 * work — and it is made survivable by recording it rather than hiding it:
 * `CandidateAssessment.publicLinkId` is set, the recruiter's list and report
 * both say "self-registered", and a SELF_REGISTERED event goes in the trail.
 * The reviewer therefore always knows which kind of identity they are
 * looking at. What is NOT acceptable is this being indistinguishable from an
 * invited candidate, which is why the link is its own model.
 *
 * **It still lands in the normal pipeline.** Registration creates an
 * ordinary InterviewInvite, so a self-registered candidate appears in the
 * same list, with the same stages and the same event trail, as everyone
 * else. The link is an entry point, not a parallel system.
 *
 * The candidate gets their assessment URL in the response (so they can start
 * immediately, which is the whole point) AND by email (so they can come back
 * to it, and so a typo'd address becomes visible as a bounce rather than
 * staying silent).
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Two limits, because they stop different things. Per-link caps the total
  // damage one leaked URL can do; per-email stops one person registering
  // repeatedly to farm attempts at the same questions.
  const linkLimit = await checkRateLimit(`assessment-register-link:${token}`, 60, 60 * 60 * 1000);
  if (!linkLimit.allowed) {
    return NextResponse.json(
      { error: "This assessment has had a lot of sign-ups in the last hour. Please try again shortly." },
      { status: 429 }
    );
  }

  let body: { candidateName?: unknown; candidateEmail?: unknown; candidatePhone?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const candidateName = normalizeSelfRegisteredName(body.candidateName);
  if (!candidateName) {
    return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
  }

  const rawEmail = typeof body.candidateEmail === "string" ? body.candidateEmail : "";
  const candidateEmail = normalizeEmail(rawEmail);
  if (!looksLikeEmail(candidateEmail)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const emailLimit = await checkRateLimit(`assessment-register-email:${candidateEmail}`, 5, 24 * 60 * 60 * 1000);
  if (!emailLimit.allowed) {
    return NextResponse.json(
      { error: "You've already signed up for several assessments today. Please check your email for the link." },
      { status: 429 }
    );
  }

  const link = await prisma.assessmentPublicLink.findUnique({
    where: { token },
    select: {
      id: true,
      recruiterId: true,
      companyName: true,
      enabled: true,
      maxUses: true,
      useCount: true,
      expiresAt: true,
      deletedAt: true,
      templateId: true,
      template: {
        select: {
          reviewedAt: true,
          deletedAt: true,
          roleTitle: true,
          jobDescription: true,
          experienceLevel: true,
          difficulty: true,
          durationSeconds: true,
          sections: true,
          sectionDurationsJson: true,
          roleFamily: true,
          title: true,
        },
      },
    },
  });

  if (!link || link.deletedAt) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!isPublicLinkOpen(link)) {
    return NextResponse.json(
      {
        error:
          "This assessment is no longer accepting responses. If you were asked to complete it, please reply to whoever sent you the link.",
      },
      { status: 409 }
    );
  }

  try {
    // Already registered on this link? Hand back the SAME assessment rather
    // than creating a second one. A candidate who closed the tab and came
    // back through the job post must land in their existing attempt — a new
    // one would be a fresh clock, which is a free extension, and two rows
    // for one person makes the recruiter's list wrong.
    const existing = await prisma.candidateAssessment.findFirst({
      where: {
        publicLinkId: link.id,
        invite: { candidateEmail, deletedAt: null },
      },
      select: { token: true, status: true },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      return NextResponse.json({
        assessmentUrl: `${appUrl()}/assessment/${existing.token}`,
        alreadyRegistered: true,
        status: existing.status,
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      // Claim a use slot conditionally, inside the transaction. Two
      // simultaneous registrations on a link with one slot left would both
      // pass the isPublicLinkOpen check above; only one can match here.
      // Same conditional-updateMany pattern the scheduling plan records for
      // slot booking, for the same reason.
      const claimed = await tx.assessmentPublicLink.updateMany({
        where: {
          id: link.id,
          enabled: true,
          ...(link.maxUses !== null ? { useCount: { lt: link.maxUses } } : {}),
        },
        data: { useCount: { increment: 1 } },
      });
      if (claimed.count === 0) return null;

      // An ordinary invite row, so this candidate is in the same pipeline as
      // everyone else. A code is generated and hashed for shape consistency
      // with every other invite, but it is never emailed or checked on this
      // path — the assessment token is the credential here, and pretending
      // otherwise by asking for a code they were never sent would just lock
      // them out.
      const invite = await tx.interviewInvite.create({
        data: {
          token: generateInviteToken(),
          codeHash: hashInviteCode(generateInviteCode()),
          recruiterId: link.recruiterId,
          companyName: link.companyName,
          candidateName,
          candidateEmail,
          candidatePhone:
            typeof body.candidatePhone === "string" && body.candidatePhone.trim()
              ? body.candidatePhone.trim().slice(0, 40)
              : null,
          roleTitle: link.template.roleTitle,
          jobDescription: link.template.jobDescription,
          experienceLevel: link.template.experienceLevel,
          difficulty: link.template.difficulty,
          expiresAt: inviteExpiryFromNow(),
          // They arrived at the assessment step directly — they were never
          // sent an AI interview, and parking them at the default INTERVIEW
          // stage would show the recruiter a candidate who is "waiting to
          // interview" when they are in fact sitting a test.
          stage: "ASSESSMENT",
          stageUpdatedAt: new Date(),
        },
        select: { id: true },
      });

      return invite;
    });

    if (!result) {
      return NextResponse.json(
        { error: "This assessment has just reached its limit of responses." },
        { status: 409 }
      );
    }

    const issued = await issueAssessmentFromTemplate({
      inviteId: result.id,
      templateId: link.templateId,
      publicLinkId: link.id,
      // Already confirmed by definition: this candidate typed their own name
      // and email into the form that created this invite seconds ago, so the
      // identity screen would be checking them against their own input. They
      // stay marked self-registered, which is the honest signal here.
      identityConfirmedName: candidateName,
    });
    if (!issued) {
      return NextResponse.json(
        { error: "This assessment isn't available right now. Please try again later." },
        { status: 500 }
      );
    }

    await recordInviteEvent({
      inviteId: result.id,
      type: "SELF_REGISTERED",
      actorType: "CANDIDATE",
      message: `${candidateName} registered themselves for the "${link.template.title}" assessment using a shared link. Their email address is self-reported and has not been verified.`,
    }).catch(() => {});

    const assessmentUrl = `${appUrl()}/assessment/${issued.token}`;

    // Not awaited: the candidate is on the page and about to press start.
    // Making them wait on an email provider — or failing their registration
    // because a send failed — would be the wrong trade when they already
    // have the URL in the response.
    void (async () => {
      try {
        const sender = await resolveCompanySender(link.recruiterId);
        // The battery, not just the role section. A self-registered
        // candidate gets the identical breakdown an invited one does —
        // entering through a shared link changes how their identity is
        // recorded, never what they are told about the test.
        const plan = planForTemplate(link.template);
        const allowances = sectionAllowances(plan, 0);
        await sendAssessmentInviteEmail(
          candidateEmail,
          candidateName,
          link.companyName,
          link.template.roleTitle,
          assessmentUrl,
          {
            durationSeconds: allowances.reduce((sum, n) => sum + n, 0),
            sections: plan.map((entry, i) => ({
              label: getSection(entry.section).label,
              itemCount: entry.itemCount,
              durationSeconds: allowances[i] ?? entry.durationSeconds,
              scored: entry.scored,
            })),
            replyToEmail: sender.replyTo,
            companyLogoUrl: sender.logoUrl,
          }
        );
      } catch (err) {
        logError("api/assessments/public:register-email", err);
      }
    })();

    return NextResponse.json({ assessmentUrl, alreadyRegistered: false }, { status: 201 });
  } catch (err) {
    console.error(`Self-registration on assessment link ${link.id} failed:`, err);
    logError("api/assessments/public:register", err);
    return NextResponse.json(
      { error: "Something went wrong signing you up. Please try again." },
      { status: 500 }
    );
  }
}
