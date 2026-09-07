import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html-escape";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// GET /api/admin/admins — list all admin accounts (MASTER only)
export async function GET() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  const admins = await prisma.adminUser.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
  return NextResponse.json({ admins });
}

// POST /api/admin/admins — create a new admin account (MASTER only)
// There's no self-service admin signup by design — only an existing Master
// Admin can provision a new one.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  const { name, email, password, role } = await request.json();
  if (!name || !email || !password || !["STAFF", "MANAGER", "MASTER"].includes(role)) {
    return NextResponse.json({ error: "Name, email, password, and a valid role are required." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }

  const existing = await prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) {
    return NextResponse.json({ error: "An admin with this email already exists." }, { status: 409 });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const created = await prisma.adminUser.create({
    data: { name, email: email.toLowerCase(), passwordHash, role },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "CREATE_ADMIN",
    targetType: "AdminUser",
    targetId: created.id,
    details: `${created.email} as ${role}`,
  });

  // Deliberately does NOT include the password — sending a plaintext
  // credential by email is a real security anti-pattern (mail is often
  // unencrypted in transit/at rest, forwarded, or archived). The creating
  // admin still has to hand over the password out-of-band; this just
  // confirms the account exists and gives the new admin a real, visible
  // "your account was just created" signal, plus a place to set their own
  // password once they're in (see /admin/profile's Change Password card).
  sendEmail(
    created.email,
    "Your NextLevel Hub admin account was created",
    `<p>Hi ${escapeHtml(created.name)},</p>
     <p>An admin account was just created for you on NextLevel Hub as a <strong>${escapeHtml(role)}</strong>.</p>
     <p>Sign in at <a href="${APP_URL}/admin/login">${APP_URL}/admin/login</a> using the credentials
     ${escapeHtml(admin.name)} gave you, then update your password from your profile page once you're in.</p>
     <p>If you weren't expecting this, contact ${escapeHtml(admin.name)} or another Master Admin.</p>`
  ).catch(() => {}); // best-effort — account creation itself already succeeded regardless

  return NextResponse.json({ admin: created }, { status: 201 });
}
