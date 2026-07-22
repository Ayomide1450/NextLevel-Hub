import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// DELETE /api/admin/contact-messages/[id] — permanent, no soft-delete chain.
// Lower stakes than deleting a published Opportunity (no public-facing
// content, no candidate depending on it), so a single-step admin action is
// appropriate here rather than the multi-tier approval chain used elsewhere.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const message = await prisma.contactMessage.findUnique({ where: { id }, select: { email: true, subject: true } });
  if (!message) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.contactMessage.delete({ where: { id } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "DELETE_CONTACT_MESSAGE", targetType: "ContactMessage", targetId: id, details: `${message.email}: ${message.subject}` });

  return NextResponse.json({ deleted: true });
}
