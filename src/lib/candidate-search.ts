import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateEmbedding, isEmbeddingConfigured } from "@/lib/embeddings";
import { logError } from "@/lib/error-log";

// Mirrors src/lib/vector-search.ts's exact pattern (Gemini embedding +
// pgvector cosine distance), just pointed at candidate Profile rows instead
// of Opportunity rows. Only ever touches profiles with
// discoverableByRecruiters = true — a candidate must explicitly opt in
// (see the settings toggle), there is no default-on searchable database.

// pgvector's Postgres array literal format: '[0.1,0.2,...]'
function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

function buildCandidateEmbeddingText(profile: { skills: string[]; education: string | null; careerInterests: string[] }): string {
  return [profile.skills.join(", "), profile.education, profile.careerInterests.join(", ")].filter(Boolean).join("\n");
}

/**
 * Generates and stores a candidate's embedding from their skills/education/
 * career interests. Fire-and-forget from the caller's perspective — call
 * this after anything that changes those fields (profile save, resume
 * re-analysis), never blocks the actual save if it fails.
 */
export async function updateCandidateEmbedding(userId: string): Promise<boolean> {
  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { skills: true, education: true, careerInterests: true },
  });
  if (!profile) return false;

  const text = buildCandidateEmbeddingText(profile);
  if (!text.trim()) return false; // nothing worth embedding yet

  const embedding = await generateEmbedding(text);
  if (!embedding) {
    if (isEmbeddingConfigured()) {
      logError("candidate-search:updateCandidateEmbedding", new Error(`Embedding generation returned null for user ${userId} despite GEMINI_API_KEY being set`));
    }
    return false;
  }

  await prisma.$executeRaw`
    UPDATE "Profile" SET embedding = ${toVectorLiteral(embedding)}::vector WHERE "userId" = ${userId}
  `;
  return true;
}

export type CandidateSearchResult = {
  userId: string;
  name: string | null;
  email: string;
  skills: string[];
  education: string | null;
  country: string | null;
  careerInterests: string[];
  distance: number | null; // null when browsing by filters only, no semantic query
};

/**
 * Recruiter-facing candidate search — semantic (if `query` given) over
 * opted-in profiles, combined with plain structured filters. Never returns
 * a profile with discoverableByRecruiters = false, regardless of filters.
 */
export async function searchCandidates(params: {
  query?: string;
  skills?: string[];
  education?: string;
  country?: string;
  limit?: number;
}): Promise<CandidateSearchResult[]> {
  const { query, skills, education, country, limit = 20 } = params;

  if (query?.trim()) {
    const embedding = await generateEmbedding(query);
    if (!embedding) return [];

    const conditions: Prisma.Sql[] = [
      Prisma.sql`p."discoverableByRecruiters" = true`,
      Prisma.sql`p.embedding IS NOT NULL`,
    ];
    if (education) conditions.push(Prisma.sql`p.education = ${education}`);
    if (country) conditions.push(Prisma.sql`p.country = ${country}`);
    if (skills && skills.length > 0) conditions.push(Prisma.sql`p.skills && ${skills}::text[]`);

    return prisma.$queryRaw<CandidateSearchResult[]>`
      SELECT p."userId" AS "userId", u.name, u.email, p.skills, p.education, p.country,
             p."careerInterests" AS "careerInterests",
             p.embedding <=> ${toVectorLiteral(embedding)}::vector AS distance
      FROM "Profile" p
      JOIN "User" u ON u.id = p."userId"
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY distance ASC
      LIMIT ${limit}
    `;
  }

  // No semantic query — plain structured browsing.
  const rows = await prisma.profile.findMany({
    where: {
      discoverableByRecruiters: true,
      ...(education ? { education } : {}),
      ...(country ? { country } : {}),
      ...(skills && skills.length > 0 ? { skills: { hasSome: skills } } : {}),
    },
    include: { user: { select: { name: true, email: true } } },
    take: limit,
  });

  return rows.map((p) => ({
    userId: p.userId,
    name: p.user.name,
    email: p.user.email,
    skills: p.skills,
    education: p.education,
    country: p.country,
    careerInterests: p.careerInterests,
    distance: null,
  }));
}
