import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const report = await prisma.opportunityReport.findUnique({ where: { id } });
  if (!report || report.status !== "PENDING") {
    return NextResponse.json({ error: "This report is no longer pending." }, { status: 400 });
  }

  await prisma.opportunityReport.update({
    where: { id },
    data: { status: "DISMISSED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
  });

  return NextResponse.json({ dismissed: true });
}
