import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

// POST /api/csp-report — the report-uri target set on the CSP header in
// src/proxy.ts. Browsers POST here automatically whenever a page
// blocks something under our Content-Security-Policy — including, notably,
// the exact "cached HTML + fresh per-request nonce" mismatch that caused a
// blank homepage in production: every affected visitor's browser would have
// reported it here in real time, instead of the breakage only surfacing
// once a person happened to notice and say something. Excluded from
// middleware's own matcher (which skips /api/*), so this route isn't
// subject to the auth/redirect logic or the CSP header itself.
//
// Rate-limited per IP like session-replay/rage-click — a real CSP issue
// affecting many visitors at once means many browsers reporting
// simultaneously, and this endpoint must never become its own cause of
// DB/connection-pool pressure on top of whatever's already wrong.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`csp-report:${ip}`, 20, 60 * 60 * 1000);
  if (!allowed) return new NextResponse(null, { status: 204 });

  try {
    const rawBody = await request.text();
    const parsed = JSON.parse(rawBody);
    // Two shapes exist in the wild: the classic report-uri body
    // ({"csp-report": {...}}) and the newer Reporting API body (an array of
    // {type, body} objects) — normalize whichever one arrived.
    const report = parsed?.["csp-report"] ?? (Array.isArray(parsed) ? parsed[0]?.body : parsed) ?? {};

    const documentUri = report["document-uri"] ?? report.url ?? "unknown";
    const violatedDirective = report["violated-directive"] ?? report["effectiveDirective"] ?? "unknown";
    const blockedUri = report["blocked-uri"] ?? report.blockedURL ?? "unknown";

    const message = `CSP violation on ${documentUri}: ${violatedDirective} blocked ${blockedUri}`;

    // The browser also sends source-file/line-number/column-number pinpointing
    // exactly which script called the blocked API (e.g. which file's eval()
    // call tripped script-src) — critical for tracking down a violation with a
    // generic blocked-uri like "eval" that has no URL of its own. Previously
    // discarded (only `message` went to ErrorLog; the full `report` only ever
    // reached Sentry's `extra`), which meant a lapsed/inaccessible Sentry
    // account left no way to diagnose an eval violation beyond "something,
    // somewhere, called eval" — reusing the .stack field ops/page.tsx already
    // renders means this shows up in /admin/ops with zero new UI needed.
    const sourceFile = report["source-file"] ?? report.sourceFile ?? null;
    const lineNumber = report["line-number"] ?? report.lineNumber ?? null;
    const columnNumber = report["column-number"] ?? report.columnNumber ?? null;
    const sample = report["script-sample"] ?? report.sample ?? null;
    const detailLines = [
      sourceFile ? `source-file: ${sourceFile}${lineNumber ? `:${lineNumber}${columnNumber ? `:${columnNumber}` : ""}` : ""}` : null,
      sample ? `sample: ${sample}` : null,
      `ip: ${ip}`,
    ].filter(Boolean);
    const errorForLog = new Error(message);
    errorForLog.stack = [message, ...detailLines].join("\n");

    Sentry.captureMessage(message, { level: "warning", extra: { report, ip } });
    await logError("csp-violation", errorForLog);
  } catch (err) {
    // Malformed report body — not worth failing over, just note it happened.
    console.error("Failed to parse CSP report:", err);
  }

  return new NextResponse(null, { status: 204 });
}
