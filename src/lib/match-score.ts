import { prisma } from "@/lib/prisma";
import { computeSkillMatch } from "@/lib/skill-match";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";

export type FitSummary = {
  strengths: string;
  concerns: string;
  recommendedNextStep: string;
};

const FIT_SUMMARY_PROMPT = `You are helping a recruiter quickly assess a job applicant's fit for a specific role —
a starting point for human review, never a decision. Given the job description and the candidate's listed skills,
respond with ONLY valid JSON (no markdown fences, no commentary) in exactly this shape:
{
  "strengths": "<1-2 sentences on what makes this candidate a plausible fit, grounded in the actual overlap you see>",
  "concerns": "<1-2 sentences on real gaps or unknowns — be honest, not falsely reassuring; say so if nothing stands out>",
  "recommendedNextStep": "<one concrete suggestion, e.g. 'Worth an initial screen' or 'Ask about X before proceeding'>"
}
Base this strictly on the skills/text given — never invent experience, credentials, or details not present. This is
advisory input for a human recruiter, not a hiring decision — never imply the candidate should be rejected outright,
and never produce anything that reads as a final verdict.`;

// pgvector's <=> operator returns cosine DISTANCE (0 = identical direction,
// up to 2 = opposite) — convert to a 0-100 "similarity" score, higher is
// better, matching matchScore's own 0-100 scale.
function similarityFromDistance(distance: number): number {
  const similarity = Math.max(0, 1 - distance / 2);
  return Math.round(similarity * 100);
}

/**
 * Computes and stores one application's match score + AI fit summary.
 * Fire-and-forget from every caller — never blocks the apply/re-apply
 * response, and never throws (logs via logError instead). Idempotent: safe
 * to call again later (e.g. after a candidate updates their resume) since
 * it always overwrites with a fresh computation.
 */
export async function computeApplicationMatchScore(applicationId: string): Promise<void> {
  try {
    const application = await prisma.application.findUnique({
      where: { id: applicationId },
      select: {
        userId: true,
        opportunityId: true,
        opportunity: { select: { title: true, description: true, eligibility: true, requiredSkills: true } },
        user: { select: { profile: { select: { skills: true } } } },
      },
    });
    if (!application) return;

    // requiredSkills is structured (set once at posting time), so folding it
    // into the same text blob computeSkillMatch() scans lets an exact
    // required-skill listing match reliably, not just whatever happens to
    // appear in the free-text title/description/eligibility.
    const opportunityText = [
      application.opportunity.title,
      application.opportunity.description,
      application.opportunity.eligibility,
      application.opportunity.requiredSkills.join(" "),
    ]
      .filter(Boolean)
      .join(" ");
    const candidateSkills = application.user.profile?.skills || [];
    const skillMatch = computeSkillMatch(candidateSkills, opportunityText);

    const latestResume = await prisma.resume.findFirst({
      where: { userId: application.userId },
      orderBy: { createdAt: "desc" },
      select: { atsScore: true },
    });

    // Same Profile.embedding built for recruiter candidate search (see
    // src/lib/candidate-search.ts) — reused here, not regenerated, pointed
    // at this specific opportunity's own embedding instead of a search query.
    const semanticRows = await prisma.$queryRaw<{ distance: number }[]>`
      SELECT p.embedding <=> o.embedding AS distance
      FROM "Profile" p, "Opportunity" o
      WHERE p."userId" = ${application.userId} AND o.id = ${application.opportunityId}
        AND p.embedding IS NOT NULL AND o.embedding IS NOT NULL
    `;
    const semanticScore = semanticRows[0] ? similarityFromDistance(semanticRows[0].distance) : null;

    // Weighted blend, gracefully degrading to whichever signals actually
    // exist (e.g. a candidate with no resume yet still gets a score from
    // skills + semantic similarity alone). Semantic similarity carries the
    // most weight since it captures overall fit, not just exact keyword
    // overlap the way the skills signal does.
    const signals: { value: number; weight: number }[] = [];
    if (skillMatch.totalSkills > 0) signals.push({ value: skillMatch.percentage, weight: 0.35 });
    if (latestResume?.atsScore != null) signals.push({ value: latestResume.atsScore, weight: 0.25 });
    if (semanticScore != null) signals.push({ value: semanticScore, weight: 0.4 });

    const matchScore = signals.length > 0
      ? Math.round(signals.reduce((sum, s) => sum + s.value * s.weight, 0) / signals.reduce((sum, s) => sum + s.weight, 0))
      : null;

    let aiFitSummary: FitSummary | null = null;
    if (isAiConfigured()) {
      try {
        aiFitSummary = await generateJson<FitSummary>([
          { role: "system", content: FIT_SUMMARY_PROMPT },
          {
            role: "user",
            content: `Job: ${application.opportunity.title}\n${opportunityText.slice(0, 2000)}\n\nCandidate skills: ${candidateSkills.join(", ") || "none listed"}`,
          },
        ]);
      } catch (err) {
        logError("match-score:aiFitSummary", err);
      }
    }

    await prisma.application.update({
      where: { id: applicationId },
      data: { matchScore, ...(aiFitSummary ? { aiFitSummary } : {}) },
    });
  } catch (err) {
    logError("match-score:computeApplicationMatchScore", err);
  }
}
