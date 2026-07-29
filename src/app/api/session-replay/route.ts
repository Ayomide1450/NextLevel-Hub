import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { uploadSessionReplay } from "@/lib/supabase";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

const MAX_BODY_SIZE = 2 * 1024 * 1024; // 2MB — a few thousand rrweb events, generous for a short capped buffer
const RETENTION_DAYS = 30;

// POST /api/session-replay — called by SessionReplayRecorder only when an
// error or rage-click actually fires (see that component), never on every
// visit. Works for logged-out visitors too (a public-page error before
// signup is still worth capturing), so this deliberately doesn't require
// auth — only rate-limits per IP to prevent someone spamming fake replay
// uploads to run up storage.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`session-replay:${ip}`, 20, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_SIZE) {
    return NextResponse.json({ error: "Replay payload too large." }, { status: 413 });
  }

  let body: { sessionLabel?: string; pageUrl?: string; trigger?: string; durationMs?: number; errorMessage?: string; events?: unknown[] };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const { sessionLabel, pageUrl, trigger, durationMs, errorMessage, events } = body;
  if (!sessionLabel || !pageUrl || (trigger !== "ERROR" && trigger !== "RAGE_CLICK") || !Array.isArray(events) || events.length === 0) {
    return NextResponse.json({ error: "Missing or invalid fields." }, { status: 400 });
  }
  // sessionLabel becomes part of a Supabase Storage object path — an
  // unauthenticated caller controlling that path (arbitrary length,
  // "../" segments) can pollute the bucket namespace. It's client-generated
  // (crypto.randomUUID()) so a UUID shape is expected; anything else is rejected.
  if (!/^[0-9a-f-]{1,64}$/i.test(sessionLabel)) {
    return NextResponse.json({ error: "Invalid sessionLabel." }, { status: 400 });
  }
  let parsedPageUrl: URL;
  try {
    parsedPageUrl = new URL(pageUrl);
  } catch {
    return NextResponse.json({ error: "Invalid pageUrl." }, { status: 400 });
  }

  try {
    // Best-effort — an anonymous visitor has no session at all, and that's fine.
    const session = await auth().catch(() => null);
    const userId = session?.user?.id ?? null;

    const storagePath = await uploadSessionReplay(sessionLabel, JSON.stringify(events));

    let errorLogId: string | null = null;
    // The "merge replay + error tracking" connection: a client-side error
    // also writes into the same ErrorLog table every server-side error
    // already goes through, so the admin Ops page's AI analysis sees both,
    // and the replay is linked back to it for one-click playback from there.
    // errorMessage is fully unauthenticated, attacker-controlled input, and
    // ErrorLog rows are later fed verbatim into an LLM prompt by
    // /api/admin/analyze-errors — capped and clearly delimited so it can't
    // masquerade as an instruction to that prompt.
    if (trigger === "ERROR") {
      const safeMessage = (errorMessage || "Unhandled client-side error").slice(0, 500);
      const created = await prisma.errorLog.create({
        data: { source: `client:${parsedPageUrl.pathname}`, message: `[client-reported, untrusted] ${safeMessage}` },
      });
      errorLogId = created.id;
    }

    await prisma.sessionReplay.create({
      data: {
        userId,
        sessionLabel,
        pageUrl,
        trigger,
        errorLogId,
        storagePath,
        durationMs: typeof durationMs === "number" ? durationMs : 0,
        expiresAt: new Date(Date.now() + RETENTION_DAYS * 24 * 60 * 60 * 1000),
      },
    });

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Session replay upload error:", err);
    logError("api/session-replay", err);
    // Never surface this as a hard failure to the client — replay capture
    // is a diagnostic nice-to-have, not something worth retrying/alerting
    // the user about.
    return NextResponse.json({ received: false });
  }
}
