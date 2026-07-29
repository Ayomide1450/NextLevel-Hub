import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getSessionReplaySignedUrl } from "@/lib/supabase";

// GET /api/admin/session-replays/[id] — fetches the actual rrweb event
// stream for one replay (the Postgres row only holds metadata + a Storage
// path, see SessionReplay in schema.prisma) so the admin player can render it.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const replay = await prisma.sessionReplay.findUnique({ where: { id } });
  if (!replay) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const signedUrl = await getSessionReplaySignedUrl(replay.storagePath);
  if (!signedUrl) return NextResponse.json({ error: "Storage not configured or blob missing." }, { status: 503 });

  const res = await fetch(signedUrl);
  if (!res.ok) return NextResponse.json({ error: "Couldn't fetch replay data." }, { status: 502 });
  const events = await res.json();

  return NextResponse.json({ replay, events });
}
