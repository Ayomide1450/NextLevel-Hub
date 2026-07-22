import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/users/[id]/verify-company — { verified: boolean } (STAFF+)
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { verified } = await request.json();

  await prisma.profile.update({ where: { userId: id }, data: { companyVerified: Boolean(verified) } });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: verified ? "VERIFY_COMPANY" : "UNVERIFY_COMPANY",
    targetType: "User",
    targetId: id,
  });

  return NextResponse.json({ verified: Boolean(verified) });
}
