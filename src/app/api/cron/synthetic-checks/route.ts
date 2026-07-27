import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendAlertEmail } from "@/lib/email";
import { analyzeIssue } from "@/lib/ops-ai-analysis";
import { backfillMissingEmbeddings } from "@/lib/vector-search";
import { logError } from "@/lib/error-log";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// Targets checked each run. Kept deliberately small and cheap — this fires
// on a schedule (see vercel.json), so it needs to be fast and not itself
// become a load problem. Each is a plain fetch; a page returning any 2xx/3xx
// counts as healthy (we're checking "does it load," not doing full visual
// verification, which needs a headless browser this environment can't add).
const TARGETS = [
  { name: "homepage", path: "/" },
  { name: "login", path: "/login" },
  { name: "signup", path: "/signup" },
  { name: "forgot-password", path: "/forgot-password" },
  { name: "opportunities", path: "/opportunities" },
  { name: "api-status", path: "/api/status" },
];

// GET /api/cron/synthetic-checks — triggered by Vercel Cron (see
// vercel.json). Protected by CRON_SECRET so this can't be triggered by
// anyone who finds the URL — Vercel automatically sends this header for
// configured cron jobs.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = [];

  for (const target of TARGETS) {
    const start = Date.now();
    let success = false;
    let statusCode: number | null = null;
    let errorMessage: string | null = null;

    try {
      const res = await fetch(`${APP_URL}${target.path}`, { signal: AbortSignal.timeout(10000) });
      statusCode = res.status;
      success = res.status < 400;
      if (!success) errorMessage = `Returned HTTP ${res.status}`;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Request failed";
    }

    const responseMs = Date.now() - start;
    await prisma.syntheticCheckResult.create({
      data: { target: target.name, success, statusCode, responseMs, errorMessage },
    });
    results.push({ target: target.name, success, responseMs });

    if (!success) {
      const analysis = await analyzeIssue(
        `Synthetic check failed for "${target.name}" (${target.path}). Status: ${statusCode ?? "no response"}. Error: ${errorMessage}. Response time before failure: ${responseMs}ms.`
      );
      sendAlertEmail(
        `Synthetic check failed: ${target.name}`,
        `<p><strong>${target.name}</strong> (${target.path}) failed a routine health check.</p>
         <p>Status: ${statusCode ?? "no response"} · Error: ${errorMessage}</p>
         ${analysis ? `
           <p><strong>AI analysis</strong> (priority: ${analysis.priority}, urgency: ${analysis.urgency}):</p>
           <p>Root cause: ${analysis.rootCause}</p>
           <p>Recommended fix: ${analysis.recommendedFix}</p>
           <p>Likely affects real users: ${analysis.likelyAffectsUsers ? "Yes" : "Probably not"}</p>
         ` : ""}
         <p><a href="${APP_URL}/admin/ops">View the Operations Dashboard →</a></p>`
      ).catch(() => {});
    }
  }

  // Piggybacks on this same daily cron slot rather than requesting a new
  // one — semantic search silently excludes any opportunity whose embedding
  // failed to generate at create time (embeddings.ts never throws, just
  // returns null), and previously the only catch-up path was an admin
  // remembering to click a button on /admin/ai-suggestions after noticing
  // search results looked thin. This makes it self-healing.
  let embeddingBackfill = null;
  try {
    embeddingBackfill = await backfillMissingEmbeddings(25);
  } catch (err) {
    console.error("Daily embedding backfill failed:", err);
    logError("cron/synthetic-checks:embedding-backfill", err);
  }

  return NextResponse.json({ checkedAt: new Date().toISOString(), results, embeddingBackfill });
}
