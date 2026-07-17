import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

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

  return NextResponse.json({ admin: created }, { status: 201 });
}
