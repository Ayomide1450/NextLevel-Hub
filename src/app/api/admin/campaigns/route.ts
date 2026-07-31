import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

const VALID_AUDIENCES = ["ALL", "USER", "PREMIUM"] as const;

// GET /api/admin/campaigns — list all
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const campaigns = await prisma.campaign.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ campaigns });
}

// POST /api/admin/campaigns — create a draft or scheduled campaign
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { title, message, audience, scheduledAt } = await request.json();
  if (!title || !message) return NextResponse.json({ error: "Title and message are required." }, { status: 400 });
  // A bad value here survives creation silently and only surfaces later —
  // when a Master+ admin calls send/approve-send, `audience as "USER" |
  // "PREMIUM"` hits Prisma with an invalid enum value and throws, crashing
  // an approval for a campaign that looked fine until then.
  if (audience !== undefined && !VALID_AUDIENCES.includes(audience)) {
    return NextResponse.json({ error: "Invalid audience — must be ALL, USER, or PREMIUM." }, { status: 400 });
  }

  const campaign = await prisma.campaign.create({
    data: {
      title,
      message,
      audience: audience || "ALL",
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      status: scheduledAt ? "SCHEDULED" : "DRAFT",
      createdBy: admin.id,
    },
  });

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "CREATE_CAMPAIGN", targetType: "Campaign", targetId: campaign.id, details: title });

  return NextResponse.json({ campaign }, { status: 201 });
}
