import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendThrottledAlert } from "@/lib/alerts";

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
export async function POST(request: Request) {
  const { email, outcome } = await request.json();
  if (!email || !outcome) return NextResponse.json({ error: "email and outcome are required" }, { status: 400 });

  await prisma.errorLog.create({ data: { source: "admin-login", message: `${outcome}: ${email}` } }).catch(() => {});

  if (outcome !== "SUCCESS") {
    await sendThrottledAlert(
      "admin-login-failure",
      "Failed admin login attempt",
      `<p>A login attempt to the admin panel failed: <strong>${outcome}</strong> for ${email}.</p>
       <p>If this wasn't you, no action needed unless it keeps happening — the account lockout after repeated failures handles that automatically.</p>`
    );
  }

  return NextResponse.json({ message: "Logged." });
}
