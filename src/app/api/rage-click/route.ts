import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

// POST /api/rage-click — lightweight, always-recorded companion to the
// heavier SessionReplay upload (see SessionReplayRecorder.tsx). Cheap
// structured rows so the admin dashboard can list/filter rage clicks
// instantly without opening a full replay for every one.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`rage-click:${ip}`, 30, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const { pageUrl, selector, clickCount } = body;
  if (typeof pageUrl !== "string" || typeof selector !== "string" || typeof clickCount !== "number") {
    return NextResponse.json({ error: "Missing or invalid fields." }, { status: 400 });
  }
  // Unauthenticated, attacker-controllable — validated as a real URL (same
  // as /api/session-replay) rather than just capped, since these rows are
  // later exported verbatim as CSV to an admin.
  try {
    new URL(pageUrl);
  } catch {
    return NextResponse.json({ error: "Invalid pageUrl." }, { status: 400 });
  }

  try {
    const session = await auth().catch(() => null);
    await prisma.rageClickEvent.create({
      data: { userId: session?.user?.id ?? null, pageUrl: pageUrl.slice(0, 500), selector: selector.slice(0, 200), clickCount },
    });
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Rage-click log error:", err);
    logError("api/rage-click", err);
    return NextResponse.json({ received: false });
  }
}
