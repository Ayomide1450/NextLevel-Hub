import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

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
    await prisma.errorLog.create({
      data: {
        source: "client-error",
        message: `${message || "Unknown client error"} | url: ${url || "unknown"} | digest: ${digest || "none"}${stack ? `\n${stack.slice(0, 2000)}` : ""}`,
      },
    });
  } catch (err) {
    console.error("Failed to log client error:", err);
  }
  return NextResponse.json({ logged: true });
}
