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
  const isVerified = Boolean(verified);

  // companyVerified alone doesn't gate anything — the recruiter dashboard
  // (src/app/recruiter/(dashboard)/layout.tsx) checks Profile.verificationStatus,
  // the same field the Company Verifications approve/reject routes write. Keep
  // both in sync here so this toggle actually does what its label claims:
  // "Unverify" really does revoke dashboard access (and puts the recruiter back
  // into the PENDING review queue) rather than only flipping a display badge.
  await prisma.profile.update({
    where: { userId: id },
    data: {
      companyVerified: isVerified,
      verificationStatus: isVerified ? "APPROVED" : "PENDING",
    },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: verified ? "VERIFY_COMPANY" : "UNVERIFY_COMPANY",
    targetType: "User",
    targetId: id,
  });

  return NextResponse.json({ verified: Boolean(verified) });
}
