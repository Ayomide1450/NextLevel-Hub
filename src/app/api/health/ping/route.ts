import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendThrottledAlert } from "@/lib/alerts";

// GET /api/health/ping — public, unauthenticated, lightweight.
// Point an external uptime monitor at this (e.g. UptimeRobot's free tier —
// see setup notes). This is the one thing that can catch "the whole site is
// down" — nothing running INSIDE a dead server can alert you that it's dead.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", db: true, timestamp: new Date().toISOString() });
  } catch (err) {
    // Separately throttled from the general error-log alert — this one means
    // an external monitor is about to (or already did) see downtime, which
    // is the most urgent class of alert this app can produce.
    await sendThrottledAlert(
      "health-ping-db-down",
      "Health check failed — database unreachable",
      `<p>/api/health/ping just failed to reach the database.</p>
       <p>${err instanceof Error ? err.message : String(err)}</p>
       <p>Check whether your Supabase project has paused (common on the free tier after inactivity).</p>`
    );
    return NextResponse.json({ status: "error", db: false, timestamp: new Date().toISOString() }, { status: 503 });
  }
}
