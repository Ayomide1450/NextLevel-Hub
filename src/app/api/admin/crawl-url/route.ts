import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { crawlAndExtractUrl } from "@/lib/adhoc-crawl";

// POST /api/admin/crawl-url — "Crawl a URL now" on /admin/crawler-monitoring.
// Same MANAGER+ rank as source management/monitoring itself. Fetches one
// admin-supplied URL immediately and runs it through the same extraction
// pipeline as the scheduled OpportunitySource crawl — see
// src/lib/adhoc-crawl.ts. Ad-hoc results always land in the AI_DRAFT
// review queue; they never auto-publish (see the gate in crawl-queue.ts).
export const maxDuration = 60;

export async function POST(req: Request) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url) return NextResponse.json({ error: "A URL is required." }, { status: 400 });

  const result = await crawlAndExtractUrl(url);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });

  return NextResponse.json(result.stats);
}
