import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { backfillMissingEmbeddings } from "@/lib/vector-search";

// POST /api/admin/backfill-embeddings — Master+ only, manual trigger for the
// same batch this app also runs automatically once a day (see
// api/cron/synthetic-checks) — use this to catch up sooner without waiting
// for the next scheduled run. Processes a bounded batch per call (not
// everything at once) to stay well within a serverless function's execution
// time limit and Gemini's free-tier rate limit.
export async function POST() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { processed, succeeded, failed } = await backfillMissingEmbeddings(25);

  return NextResponse.json({
    processed,
    succeeded,
    failed,
    remaining: processed === 25 ? "possibly more — call this again" : 0,
  });
}
