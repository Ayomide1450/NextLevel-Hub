import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/session-replays/export — CSV of replay + rage-click
// metadata for offline reference (the "for future reference" ask) — not the
// actual recorded events themselves, which aren't tabular data.
export async function GET() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const [replays, rageClicks] = await Promise.all([
    prisma.sessionReplay.findMany({ orderBy: { createdAt: "desc" }, take: 5000 }),
    prisma.rageClickEvent.findMany({ orderBy: { createdAt: "desc" }, take: 5000 }),
  ]);

  const replayCsv = toCsv(
    replays.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      trigger: r.trigger,
      pageUrl: r.pageUrl,
      userId: r.userId ?? "",
      durationMs: r.durationMs,
      errorLogId: r.errorLogId ?? "",
      expiresAt: r.expiresAt.toISOString(),
    })),
    ["id", "createdAt", "trigger", "pageUrl", "userId", "durationMs", "errorLogId", "expiresAt"]
  );

  const rageClickCsv = toCsv(
    rageClicks.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      pageUrl: r.pageUrl,
      selector: r.selector,
      clickCount: r.clickCount,
      userId: r.userId ?? "",
    })),
    ["id", "createdAt", "pageUrl", "selector", "clickCount", "userId"]
  );

  const combined = `SESSION REPLAYS\r\n${replayCsv}\r\n\r\nRAGE CLICKS\r\n${rageClickCsv}`;
  return csvResponse(`session-replays-${new Date().toISOString().slice(0, 10)}.csv`, combined);
}
