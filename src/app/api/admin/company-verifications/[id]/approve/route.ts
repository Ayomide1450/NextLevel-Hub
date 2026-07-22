import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { sendCompanyVerificationEmail } from "@/lib/email";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const user = await prisma.user.findUnique({ where: { id }, select: { email: true, name: true } });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.profile.update({ where: { userId: id }, data: { verificationStatus: "APPROVED", companyVerified: true } });

  sendCompanyVerificationEmail(user.email, user.name || "there", true).catch(() => {});

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "APPROVE_COMPANY_VERIFICATION", targetType: "User", targetId: id, details: user.email });
  return NextResponse.json({ approved: true });
}
