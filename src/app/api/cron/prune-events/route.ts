import { NextResponse } from "next/server";
import { pruneEventTables } from "@/lib/prune-events";

// Deletes RateLimitEvent/UsageEvent rows older than any sliding window that
// still reads them (see src/lib/prune-events.ts for the cutoffs). Same
// CRON_SECRET auth pattern as the other cron routes.
//
// NOT registered in vercel.json's `crons` array — the existing
// src/app/api/cron/synthetic-checks/route.ts already documents that
// Vercel's Hobby plan caps a project at 2 cron jobs (synthetic-checks +
// send-digests), and a 3rd entry fails the whole deployment regardless of
// its schedule. This route exists so pruning has a clean, independently
// testable/callable entry point (and is ready to register the moment the
// project is on a plan that allows a 3rd cron), but it's actually invoked
// on schedule via a piggyback call from synthetic-checks/route.ts today.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await pruneEventTables();
  return NextResponse.json(result);
}
