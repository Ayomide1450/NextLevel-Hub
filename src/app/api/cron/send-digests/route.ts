import { NextResponse } from "next/server";
import { runScheduledDigests } from "@/lib/notification-engine";

// Batched to one opportunity query total (not one per subscriber, see
// notification-engine.ts), but sending itself is still sequential per
// subscriber (shared daily quota can't be checked concurrently without
// racing), so this still needs real headroom at scale. Capped at 60s to
// match every other maxDuration override in this repo (see
// src/app/api/interviews/route.ts etc.) — this project is on Vercel's
// Hobby plan (see the 2-cron-job cap documented in
// synthetic-checks/route.ts), whose serverless function ceiling is 60s
// regardless of what's requested here.
export const maxDuration = 60;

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
