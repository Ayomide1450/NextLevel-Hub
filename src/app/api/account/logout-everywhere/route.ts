import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

// POST /api/account/logout-everywhere — bumps the caller's own sessionVersion,
// invalidating every session currently issued for this account (including
// this one — the client should call signOut() right after this succeeds).
export async function POST() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
  return NextResponse.json({ message: "Logged out everywhere." });
}
