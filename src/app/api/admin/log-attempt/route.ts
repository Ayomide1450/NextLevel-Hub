import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendThrottledAlert } from "@/lib/alerts";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { escapeHtml } from "@/lib/html-escape";

const VALID_OUTCOMES = new Set(["SUCCESS", "WRONG_CREDENTIALS", "NOT_ADMIN"]);

// POST /api/admin/log-attempt — { email, outcome }
// Records every admin login attempt (success, wrong password, or "valid
// account but not an admin") for the audit trail — but only genuinely
// concerning outcomes (a failed attempt) trigger an alert email. A
// successful login isn't an error and shouldn't produce one — it was
// previously routed through logError() for every outcome including
// "SUCCESS", which meant every routine admin login sent an email that read
// like a crash report ("Check /admin/health for the full log...").
// Deliberately open (no auth required) since a failed attempt, by
// definition, doesn't have a valid session yet.
// Fully unauthenticated by design (see above), which previously meant
// anyone could POST unlimited requests here, and had their raw `email` and
// `outcome` values injected unescaped into an HTML alert email sent to
// ALERT_EMAIL — a trivial way to inject arbitrary HTML/links into the
// admin security-alert inbox. Now rate-limited per IP, outcome is
// validated against a fixed set instead of accepted as free text, and
// email is escaped before it ever reaches the email HTML.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`log-attempt:${ip}`, 20, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const { email, outcome } = await request.json();
  if (!email || typeof email !== "string" || !VALID_OUTCOMES.has(outcome)) {
    return NextResponse.json({ error: "email and a valid outcome are required" }, { status: 400 });
  }
  const safeEmail = escapeHtml(email.slice(0, 200));

  await prisma.errorLog.create({ data: { source: "admin-login", message: `${outcome}: ${email.slice(0, 200)}` } }).catch(() => {});

  if (outcome !== "SUCCESS") {
    await sendThrottledAlert(
      "admin-login-failure",
      "Failed admin login attempt",
      `<p>A login attempt to the admin panel failed: <strong>${outcome}</strong> for ${safeEmail}.</p>
       <p>If this wasn't you, no action needed unless it keeps happening — the account lockout after repeated failures handles that automatically.</p>`
    );
  }

  return NextResponse.json({ message: "Logged." });
}
