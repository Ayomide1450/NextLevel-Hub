import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logAuditEvent } from "@/lib/audit-trail";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/account/confirm-email-change — { token }
// The ONLY place that actually mutates User.email. The page itself only
// reads the token to check validity — same link-scanner-safe pattern as
// email verification (automated scanners pre-fetch links with a plain GET
// before a person opens the email; only a real button click POSTs here).
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`confirm-email-change:${ip}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please try again later." }, { status: 429 });

  const { token } = await request.json();
  if (!token) return NextResponse.json({ error: "Token is required." }, { status: 400 });

  const record = await prisma.emailChangeRequest.findUnique({ where: { token } });
  if (!record || record.expiresAt < new Date()) {
    if (record) await prisma.emailChangeRequest.delete({ where: { token } }).catch(() => {});
    return NextResponse.json({ error: "This link is invalid or has expired." }, { status: 400 });
  }

  // Re-check the new email hasn't been taken by someone else in the meantime.
  const existing = await prisma.user.findUnique({ where: { email: record.newEmail } });
  if (existing) {
    await prisma.emailChangeRequest.delete({ where: { token } });
    return NextResponse.json({ error: "That email is now in use by another account." }, { status: 409 });
  }

  const previousUser = await prisma.user.findUnique({ where: { id: record.userId }, select: { email: true } });

  // Bumping sessionVersion invalidates every session issued before this
  // change — the same protection as a password change, since email is also
  // effectively a login credential.
  await prisma.user.update({
    where: { id: record.userId },
    data: { email: record.newEmail, sessionVersion: { increment: 1 } },
  });
  await prisma.emailChangeRequest.delete({ where: { token } });

  logAuditEvent({
    userId: record.userId,
    userEmail: record.newEmail,
    action: "EMAIL_CHANGED",
    details: `${previousUser?.email ?? "unknown"} → ${record.newEmail}`,
    request,
  });

  return NextResponse.json({ message: "Email updated. Please log in again." });
}
