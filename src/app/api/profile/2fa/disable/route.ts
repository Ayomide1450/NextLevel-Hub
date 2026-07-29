import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { logAuditEvent } from "@/lib/audit-trail";

export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.update({
    where: { id: userId },
    data: { twoFactorEnabled: false, twoFactorSecret: null },
    select: { email: true },
  });
  logAuditEvent({ userId, userEmail: user.email, action: "TWO_FACTOR_DISABLED", request });
  return NextResponse.json({ disabled: true });
}
