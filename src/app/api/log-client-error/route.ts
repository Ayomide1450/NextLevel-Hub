import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

// POST /api/log-client-error — { message, digest?, stack?, url }
// Deliberately open (no auth) — a crash can happen to someone not logged in,
// and this only ever writes a log entry, nothing sensitive is returned.
// Fire-and-forget from the client; failures here are silently swallowed by
// the caller, so this endpoint itself should never throw back at them.
// Rate-limited per IP — previously unbounded, a trivial DB-flood vector.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`client-error:${ip}`, 20, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ logged: false }, { status: 429 });

  try {
    const { message, digest, stack, url } = await request.json();
    // Fully unauthenticated, attacker-controllable input — ErrorLog rows are
    // later fed verbatim into an LLM prompt by /api/admin/analyze-errors and
    // src/lib/ops-ai-analysis.ts, so every field is capped and the row is
    // clearly labeled untrusted, matching the same convention used by
    // /api/session-replay for its client-reported errors.
    const safeMessage = String(message || "Unknown client error").slice(0, 500);
    const safeUrl = String(url || "unknown").slice(0, 500);
    const safeDigest = String(digest || "none").slice(0, 200);
    const safeStack = typeof stack === "string" ? stack.slice(0, 2000) : "";
    // logError() (not a raw prisma.errorLog.create()) — this used to write
    // directly to the table and skip logError()'s alert email entirely,
    // meaning a real client-side crash (like the one that broke
    // /admin/opportunities/new) generated zero notification, ever, no
    // matter how many times it recurred. Routing through the same shared
    // helper every other error source uses gets this the same throttled
    // (30 min per source) email + AI triage as everything else.
    await logError(
      "client-error",
      `[client-reported, untrusted] ${safeMessage} | url: ${safeUrl} | digest: ${safeDigest}${safeStack ? `\n${safeStack}` : ""}`
    );
  } catch (err) {
    console.error("Failed to log client error:", err);
  }
  return NextResponse.json({ logged: true });
}
