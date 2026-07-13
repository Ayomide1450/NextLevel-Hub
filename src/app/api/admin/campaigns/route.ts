import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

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
  return NextResponse.json({ campaign }, { status: 201 });
}
