import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { createAdminInvite } from "@/lib/admin-invite";
import { checkRateLimit } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/admin/invite/self — any authenticated admin generates a device
// invite link for THEIR OWN email, from a device they're already trusted
// on. Exists so a lone admin (or anyone getting a new laptop) never
// actually needs another admin to hand them a link — see /admin/profile.
// Any rank can self-invite; this only ever unlocks /admin/login's gate for
// the exact same account already making the request, never a different one.
export async function POST() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`admin-self-invite:${admin.id}`, 10, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many invites generated — please wait a while." }, { status: 429 });

  const self = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { email: true } });
  if (!self) return NextResponse.json({ error: "Admin not found." }, { status: 404 });

  const { token } = await createAdminInvite(self.email, admin.id);
  return NextResponse.json({ url: `${APP_URL}/admin/login?invite=${token}` });
}
