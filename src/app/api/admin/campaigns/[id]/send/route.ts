import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// POST /api/admin/campaigns/[id]/send — sends a DRAFT/SCHEDULED campaign now.
// Fans it out as a Notification per matching user. Fine at launch scale;
// move to a background queue if the user count makes this loop too slow.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (campaign.status === "SENT") return NextResponse.json({ error: "Already sent." }, { status: 400 });

  const users = await prisma.user.findMany({
    where: campaign.audience === "ALL" ? {} : { role: campaign.audience as "USER" | "PREMIUM" },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.notification.createMany({
      data: users.map((u) => ({ userId: u.id, type: "CAMPAIGN", message: campaign.message })),
    }),
    prisma.campaign.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } }),
  ]);

  return NextResponse.json({ sentTo: users.length });
}
