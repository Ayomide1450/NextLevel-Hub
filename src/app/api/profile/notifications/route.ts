import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

const VALID_FREQUENCIES = ["DAILY", "WEEKLY", "INSTANT"];
const VALID_CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sub = await prisma.notificationSubscription.findUnique({ where: { userId } });
  return NextResponse.json(sub || { categories: [], frequency: "WEEKLY", enabled: false });
}

// POST — { categories: string[], frequency: "DAILY"|"WEEKLY"|"INSTANT", enabled: boolean }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { categories, frequency, enabled } = await request.json();
  if (!Array.isArray(categories) || categories.some((c) => !VALID_CATEGORIES.includes(c))) {
    return NextResponse.json({ error: "Invalid categories." }, { status: 400 });
  }
  if (!VALID_FREQUENCIES.includes(frequency)) {
    return NextResponse.json({ error: "Invalid frequency." }, { status: 400 });
  }

  const sub = await prisma.notificationSubscription.upsert({
    where: { userId },
    update: { categories, frequency, enabled: Boolean(enabled) },
    create: { userId, categories, frequency, enabled: Boolean(enabled) },
  });

  return NextResponse.json(sub);
}
