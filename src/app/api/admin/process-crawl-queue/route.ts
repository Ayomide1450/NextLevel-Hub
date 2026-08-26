import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { isAiConfigured } from "@/lib/ai";
import { processCrawlQueueBatch } from "@/lib/crawl-queue";

// POST /api/admin/process-crawl-queue — Master+ only, "Process queue now"
// button on /admin/crawler-monitoring. The actual extraction/dedup/change-
// detection logic lives in src/lib/crawl-queue.ts, shared with the daily
// synthetic-checks cron piggyback so the queue drains on a schedule too,
// not only when an admin remembers to click the button.
export const maxDuration = 60;

export async function POST() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) return NextResponse.json({ error: "No AI provider configured." }, { status: 503 });

  const result = await processCrawlQueueBatch("MANUAL");
  return NextResponse.json(result);
}
