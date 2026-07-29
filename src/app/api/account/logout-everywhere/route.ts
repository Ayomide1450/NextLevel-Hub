import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { logAuditEvent } from "@/lib/audit-trail";

// POST /api/account/logout-everywhere — bumps the caller's own sessionVersion,
// invalidating every session currently issued for this account (including
// this one — the client should call signOut() right after this succeeds).
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { email: true },
  });
  logAuditEvent({ userId, userEmail: user.email, action: "LOGOUT_EVERYWHERE", request });
  return NextResponse.json({ message: "Logged out everywhere." });
}
