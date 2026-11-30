import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { validateExternalUrl } from "@/lib/validate-external-url";

// PATCH /api/admin/opportunity-sources/[id] — MANAGER+ only. Edit or
// activate/deactivate a source. Explicit whitelist, same reasoning as the
// Opportunity PATCH route: never spread the raw body.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunitySource.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await request.json();
  const data: Record<string, unknown> = {};

  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.extractionHints === "string") data.extractionHints = body.extractionHints.trim() || null;
  if (typeof body.isActive === "boolean") data.isActive = body.isActive;
  if (typeof body.autoPublish === "boolean") data.autoPublish = body.autoPublish;
  if (body.method != null) {
    // Same rule as POST: only methods the scheduled crawler dispatches on,
    // so a row can never advertise an acquisition path that won't run.
    if (body.method !== "HTML" && body.method !== "RSS") {
      return NextResponse.json({ error: 'method must be "HTML" or "RSS".' }, { status: 400 });
    }
    data.method = body.method;
  }
  if (body.crawlFrequencyHours != null) {
    const hours = Number(body.crawlFrequencyHours);
    if (!Number.isFinite(hours) || hours < 1) {
      return NextResponse.json({ error: "Crawl frequency must be at least 1 hour." }, { status: 400 });
    }
    data.crawlFrequencyHours = hours;
  }
  if (typeof body.url === "string" && body.url.trim()) {
    const urlCheck = await validateExternalUrl(body.url.trim());
    if (!urlCheck.ok) return NextResponse.json({ error: urlCheck.reason }, { status: 400 });
    data.url = body.url.trim();
  }

  const updated = await prisma.opportunitySource.update({ where: { id }, data });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "EDIT_OPPORTUNITY_SOURCE", targetType: "OpportunitySource", targetId: id, details: updated.name });
  return NextResponse.json(updated);
}
