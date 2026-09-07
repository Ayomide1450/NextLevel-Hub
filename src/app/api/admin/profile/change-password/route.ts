import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { isPasswordStrongEnough } from "@/lib/password-strength";
import { logAdminAction } from "@/lib/admin-audit";
import { sendEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { escapeHtml } from "@/lib/html-escape";

// POST /api/admin/profile/change-password — { currentPassword, newPassword }.
// Self-service password change for the logged-in admin. There was previously
// no way for an admin to change their own password short of a MASTER admin
// editing passwordHash directly in Prisma Studio — this closes that gap.
// Requires the current password (not just an active session) so a
// left-unlocked admin laptop can't be used to silently take over the
// account by someone who already has physical/session access.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin();
  if (!admin) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  // Same shape as the customer reset-confirm limiter — this is the step an
  // attacker with a stolen session would actually try to brute-force the
  // current password against.
  const { allowed } = await checkRateLimit(`admin-change-password:${admin.id}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please try again later." }, { status: 429 });

  const { currentPassword, newPassword } = await request.json();
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: "Current password and new password are required." }, { status: 400 });
  }
  if (!isPasswordStrongEnough(newPassword)) {
    return NextResponse.json(
      { error: "New password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol." },
      { status: 400 }
    );
  }

  const row = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { passwordHash: true, email: true, name: true } });
  if (!row) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  const isCurrentCorrect = await bcrypt.compare(currentPassword, row.passwordHash);
  if (!isCurrentCorrect) return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });

  const isSamePassword = await bcrypt.compare(newPassword, row.passwordHash);
  if (isSamePassword) return NextResponse.json({ error: "That's your current password — please choose a different one." }, { status: 400 });

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash } });

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "SELF_CHANGE_PASSWORD", targetType: "AdminUser", targetId: admin.id, details: "Changed their own password" });

  sendEmail(
    row.email,
    "Your NextLevel Hub admin password was changed",
    `<p>Hi ${escapeHtml(row.name)},</p>
     <p>Your admin account password was just changed. If this was you, no action is needed.</p>
     <p>If you did NOT make this change, contact a Master Admin immediately — your account may be compromised.</p>`
  ).catch(() => {}); // best-effort — the change itself already succeeded regardless

  return NextResponse.json({ message: "Password updated." });
}
