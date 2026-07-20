import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { updateOpportunityEmbedding } from "@/lib/vector-search";

// POST /api/admin/backfill-embeddings — Master+ only, one-time (or periodic)
// catch-up for opportunities that existed before semantic search was added,
// or that somehow have no embedding yet. Processes a bounded batch per call
// (not everything at once) to stay well within a serverless function's
// execution time limit and Gemini's free-tier rate limit.
export async function POST() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const missing = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Opportunity" WHERE status = 'PUBLISHED' AND embedding IS NULL LIMIT 25
  `;

  let succeeded = 0;
  for (const { id } of missing) {
    await updateOpportunityEmbedding(id);
    succeeded++;
    await new Promise((r) => setTimeout(r, 300)); // stay well under Gemini's free-tier rate limit
  }

  return NextResponse.json({
    processed: succeeded,
    remaining: missing.length === 25 ? "possibly more — call this again" : 0,
  });
}
