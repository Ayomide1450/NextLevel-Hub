import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { validateExternalUrl } from "@/lib/validate-external-url";

// GET/POST /api/admin/opportunity-sources — MANAGER+ only. Source
// configuration is "who gets crawled," a lower-frequency higher-impact
// action than day-to-day opportunity content edits (STAFF), matching this
// app's existing rank-gating convention (e.g. deletion-requests, campaigns).
export async function GET() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sources = await prisma.opportunitySource.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json(sources);
}

export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const extractionHints = typeof body.extractionHints === "string" ? body.extractionHints.trim() : null;
  const crawlFrequencyHours = Number.isFinite(Number(body.crawlFrequencyHours)) ? Number(body.crawlFrequencyHours) : 24;
  // HTML and RSS are the two methods the scheduled crawler actually
  // dispatches on today (src/lib/scheduled-crawl.ts); anything else is
  // rejected rather than stored-as-HTML, so the row never claims an
  // acquisition method that won't run.
  const method = body.method === "RSS" ? "RSS" : body.method === "HTML" ? "HTML" : null;
  const autoPublish = body.autoPublish === true;

  if (!name || !url) {
    return NextResponse.json({ error: "Name and URL are required." }, { status: 400 });
  }
  if (!method) {
    return NextResponse.json({ error: 'method must be "HTML" or "RSS".' }, { status: 400 });
  }
  if (crawlFrequencyHours < 1) {
    return NextResponse.json({ error: "Crawl frequency must be at least 1 hour." }, { status: 400 });
  }

  const urlCheck = await validateExternalUrl(url);
  if (!urlCheck.ok) {
    return NextResponse.json({ error: urlCheck.reason }, { status: 400 });
  }

  const source = await prisma.opportunitySource.create({
    data: { name, url, extractionHints: extractionHints || null, crawlFrequencyHours, method, autoPublish },
  });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "CREATE_OPPORTUNITY_SOURCE", targetType: "OpportunitySource", targetId: source.id, details: `${source.name} (method=${method}${autoPublish ? ", autoPublish" : ""})` });
  return NextResponse.json(source, { status: 201 });
}
