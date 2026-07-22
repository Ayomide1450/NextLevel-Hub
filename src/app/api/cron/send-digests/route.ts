import { NextResponse } from "next/server";
import { runScheduledDigests } from "@/lib/notification-engine";

// Vercel Cron, once daily (see vercel.json) — protected by CRON_SECRET, same
// pattern as the synthetic-checks cron. Handles DAILY and WEEKLY
// subscriptions; INSTANT ones are triggered separately at opportunity-
// publish time, not from here.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runScheduledDigests();
  return NextResponse.json(result);
}
