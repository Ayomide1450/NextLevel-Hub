import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { createAdminInvite } from "@/lib/admin-invite";
import { checkRateLimit } from "@/lib/rate-limit";
import { logAdminAction } from "@/lib/admin-audit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/admin/admins/[id]/invite — Master Admin generates a device
// invite link for a target admin (new-admin onboarding, or recovering
// someone locked out after switching devices). Same email, different
// device — never creates or changes an account, only unlocks /admin/login's
// gate for one new browser (see that page's own comment for the full
// mechanism this closes the loop on).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  const { allowed } = await checkRateLimit(`admin-invite:${admin.id}`, 20, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many invites generated — please wait a while." }, { status: 429 });

  const { id } = await params;
  const target = await prisma.adminUser.findUnique({ where: { id }, select: { id: true, email: true, name: true } });
  if (!target) return NextResponse.json({ error: "Admin not found." }, { status: 404 });

  const { token } = await createAdminInvite(target.email, admin.id);
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "ADMIN_INVITE_GENERATED", targetType: "AdminUser", targetId: target.id, details: `Generated a device invite for ${target.name}` });

  return NextResponse.json({ url: `${APP_URL}/admin/login?invite=${token}` });
}
