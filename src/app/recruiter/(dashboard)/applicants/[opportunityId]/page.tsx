import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, ApplicationStatus } from "@prisma/client";
import { computeSkillMatch } from "@/lib/skill-match";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import type { InterviewReport } from "@/lib/voice-interview-ai";
import { PIPELINE_COLUMNS } from "./pipeline";
import ApplicantFilters from "./ApplicantFilters";
import ApplicantListView from "./ApplicantListView";
import KanbanBoard from "./KanbanBoard";
import Pagination from "./Pagination";

// Bounds every query and every render to a fixed, small slice — this is the
// actual fix for "the recruiter applicant page falls over at volume": the
// old version had no take/skip/cursor at all and loaded every application
// for the opportunity on every render, unbounded.
const PAGE_SIZE = 50;

export default async function RecruiterApplicantsPage({
  params,
  searchParams,
}: {
  params: Promise<{ opportunityId: string }>;
  searchParams: Promise<{ cursor?: string; prev?: string; status?: string; gender?: string; view?: string; sort?: string; q?: string }>;
}) {
  const { opportunityId } = await params;
  const sp = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
  const access = await getApplicantAccess(session.user.id);
  if (!opportunity || !canManageApplicantsOf(opportunity.submittedBy, access)) notFound();
  if (opportunity.applicationMethod !== "INTERNAL") redirect("/recruiter/listings");

  const statusGroup = sp.status ? PIPELINE_COLUMNS.find((c) => c.key === sp.status) : undefined;
  const q = sp.q?.trim();

  // gender and q both filter on the related `user` — combined into a single
  // Prisma.UserWhereInput rather than two separate `user:` spreads, which
  // would silently overwrite each other (a later object-spread key wins)
  // and drop whichever filter was written first.
  const userWhere: Prisma.UserWhereInput = {
    ...(sp.gender ? { profile: { gender: sp.gender } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const where: Prisma.ApplicationWhereInput = {
    opportunityId,
    ...(statusGroup ? { status: { in: statusGroup.statuses as unknown as ApplicationStatus[] } } : {}),
    ...(Object.keys(userWhere).length > 0 ? { user: userWhere } : {}),
  };

  const currentCursor = sp.cursor ?? "";
  // "Best match" is the default — turns "find the best candidate" into a
  // solved sort instead of manual scrolling. Prisma's cursor pagination
  // only needs a unique field (id) regardless of the orderBy sequence used
  // to resolve the cursor row's position, so both sort modes share the same
  // plain id-based cursor from Pagination.tsx without any extra bookkeeping.
  const sort = sp.sort === "recent" ? "recent" : "match";
  const orderBy: Prisma.ApplicationOrderByWithRelationInput[] =
    sort === "recent"
      ? [{ updatedAt: "desc" }, { id: "desc" }]
      : [{ matchScore: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }, { id: "desc" }];
  const [totalCount, page] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: { user: { select: { name: true, email: true, profile: { select: { skills: true, gender: true } } } } },
      orderBy,
      take: PAGE_SIZE + 1, // one extra row just to know whether a next page exists
      ...(currentCursor ? { cursor: { id: currentCursor }, skip: 1 } : {}),
    }),
  ]);

  const hasNext = page.length > PAGE_SIZE;
  const applications = page.slice(0, PAGE_SIZE);
  const nextCursor = hasNext ? applications[applications.length - 1].id : null;

  // Screening answers/questions are now bounded to this page's IDs (at most
  // PAGE_SIZE), not every applicant across the whole opportunity.
  const questions = await prisma.screeningQuestion.findMany({ where: { opportunityId }, orderBy: { order: "asc" } });
  const questionMap = new Map(questions.map((q) => [q.id, q.question]));
  const allAnswers = applications.length
    ? await prisma.screeningAnswer.findMany({ where: { applicationId: { in: applications.map((a) => a.id) } } })
    : [];
  const answersByApplication = new Map<string, { question: string; answer: string }[]>();
  for (const ans of allAnswers) {
    const list = answersByApplication.get(ans.applicationId) || [];
    list.push({ question: questionMap.get(ans.questionId) || "Question", answer: ans.answer });
    answersByApplication.set(ans.applicationId, list);
  }

  // Matched against the opportunity's own text — title carries more
  // relevance than the long description, so it's included plainly too.
  const opportunityText = [opportunity.title, opportunity.description, opportunity.eligibility, opportunity.requiredSkills.join(" ")].filter(Boolean).join(" ");

  // Recruiter-requested AI screening interviews (Phase 3) — at most one
  // "current" session per application surfaced on its card; orderBy desc +
  // first-hit-wins picks the most recent if a candidate was ever
  // re-screened for a later round.
  const screeningSessions = applications.length
    ? await prisma.interviewSession.findMany({
        // A deleted screening must not resurface on the applicant's card —
        // the recruiter deleted it, and on a permanent delete the report and
        // scores it would render from are cleared anyway.
        where: { applicationId: { in: applications.map((a) => a.id) }, status: { not: "DELETED" } },
        orderBy: { startedAt: "desc" },
        select: { id: true, applicationId: true, status: true, overallScore: true, report: true },
      })
    : [];
  const screeningByApplication = new Map<string, (typeof screeningSessions)[number]>();
  for (const s of screeningSessions) {
    if (s.applicationId && !screeningByApplication.has(s.applicationId)) {
      screeningByApplication.set(s.applicationId, s);
    }
  }

  // Current (most recent) offer per application, same first-hit-wins
  // pattern as screening sessions above — a revised offer is a fresh row,
  // so ordering desc naturally surfaces the latest one.
  const offers = applications.length
    ? await prisma.offer.findMany({
        where: { applicationId: { in: applications.map((a) => a.id) } },
        orderBy: { createdAt: "desc" },
        select: { applicationId: true, status: true, amount: true, currency: true, period: true },
      })
    : [];
  const offerByApplication = new Map<string, (typeof offers)[number]>();
  for (const o of offers) {
    if (!offerByApplication.has(o.applicationId)) offerByApplication.set(o.applicationId, o);
  }

  // Any timed assessment this applicant has been sent. Reached through the
  // shim InterviewInvite rather than from Application directly — the whole
  // assessment surface is keyed on InterviewInvite, and
  // ensureInviteForApplication is what gives an applicant one. Same
  // first-hit-wins ordering as screenings and offers above.
  //
  // Scoped to the workspace as well as this application: applicationId is a
  // plain string, so without the recruiterId filter the index would happily
  // match a shim invite minted by somebody else for the same row. It is the
  // whole workspace rather than just the caller because whoever sends the
  // assessment owns the shim invite — narrowing this to the caller would show
  // a colleague a "Send timed assessment" button for a test already sat.
  const assessments = applications.length
    ? await prisma.candidateAssessment.findMany({
        where: {
          kind: "LIVE_TIMED",
          invite: {
            applicationId: { in: applications.map((a) => a.id) },
            recruiterId: { in: access.manageableRecruiterIds },
            deletedAt: null,
          },
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          score: true,
          autoScore: true,
          maxScore: true,
          submittedAt: true,
          dueAt: true,
          invite: { select: { applicationId: true } },
        },
      })
    : [];
  const assessmentByApplication = new Map<string, (typeof assessments)[number]>();
  for (const a of assessments) {
    const applicationId = a.invite?.applicationId;
    if (applicationId && !assessmentByApplication.has(applicationId)) {
      assessmentByApplication.set(applicationId, a);
    }
  }

  const serialized = applications.map((a) => {
    const screening = screeningByApplication.get(a.id);
    const currentOffer = offerByApplication.get(a.id);
    const assessment = assessmentByApplication.get(a.id);
    const skillMatch = computeSkillMatch(a.user.profile?.skills || [], opportunityText);
    return {
      id: a.id,
      name: a.user.name || a.user.email,
      email: a.user.email,
      gender: a.user.profile?.gender ?? null,
      status: a.status,
      recruiterNotes: a.recruiterNotes,
      interviewRound: a.interviewRound,
      interviewScheduledAt: a.interviewScheduledAt?.toISOString() ?? null,
      interviewConfirmedAt: a.interviewConfirmedAt?.toISOString() ?? null,
      interviewScore: a.interviewScore,
      screeningAnswers: answersByApplication.get(a.id) || [],
      skillMatch,
      matchScore: a.matchScore,
      aiFitSummary: a.aiFitSummary as { strengths: string; concerns: string; recommendedNextStep: string } | null,
      tags: a.tags,
      viewedAt: a.viewedAt?.toISOString() ?? null,
      withdrawnAt: a.withdrawnAt?.toISOString() ?? null,
      currentOffer: currentOffer
        ? { status: currentOffer.status, amount: currentOffer.amount, currency: currentOffer.currency, period: currentOffer.period }
        : null,
      screening: screening
        ? { id: screening.id, status: screening.status, overallScore: screening.overallScore, report: screening.report as unknown as InterviewReport | null }
        : null,
      assessment: assessment
        ? {
            id: assessment.id,
            status: assessment.status,
            // All three kept separate, never collapsed into one number: a
            // human override, an auto-score and "not scored yet" are
            // different facts, and `score` is the only one a person wrote.
            // See the scoring layers note in CLAUDE.md.
            score: assessment.score,
            autoScore: assessment.autoScore,
            maxScore: assessment.maxScore,
            submittedAt: assessment.submittedAt?.toISOString() ?? null,
            dueAt: assessment.dueAt?.toISOString() ?? null,
          }
        : null,
    };
  });

  const view = sp.view === "board" ? "board" : "list";
  const searchParamsForNav = new URLSearchParams();
  if (sp.status) searchParamsForNav.set("status", sp.status);
  if (sp.gender) searchParamsForNav.set("gender", sp.gender);
  if (sp.view) searchParamsForNav.set("view", sp.view);
  if (sp.sort) searchParamsForNav.set("sort", sp.sort);
  if (sp.prev) searchParamsForNav.set("prev", sp.prev);
  if (q) searchParamsForNav.set("q", q);

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">{opportunity.title}</h2>
      <p className="text-sm text-ink/65 mb-6">
        {totalCount} applicant{totalCount === 1 ? "" : "s"} across the pipeline
        <span className="hidden sm:inline"> — {view === "board" ? "drag a card between columns, or use the status dropdown" : "expand a row to review and update"}</span>
      </p>

      <ApplicantFilters totalCount={totalCount} opportunityId={opportunityId} />

      {totalCount === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No applicants yet.</div>
      ) : applications.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No applicants match these filters.</div>
      ) : view === "board" ? (
        <KanbanBoard applications={serialized} />
      ) : (
        <ApplicantListView applications={serialized} />
      )}

      <Pagination
        basePath={`/recruiter/applicants/${opportunityId}`}
        searchParams={searchParamsForNav}
        currentCursor={currentCursor}
        nextCursor={nextCursor}
        hasNext={hasNext}
      />
    </div>
  );
}
