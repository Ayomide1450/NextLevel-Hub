import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { sendContactReplyEmail } from "@/lib/email";
import { sanitizeRichText } from "@/lib/sanitize-rich-text";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { reply } = await request.json();
  if (!reply || !reply.trim()) return NextResponse.json({ error: "Reply can't be empty." }, { status: 400 });

  // Any STAFF-rank admin can write this, and it's rendered with
  // dangerouslySetInnerHTML in front of MASTER/WEB_MASTER admins in
  // ContactMessageRow — sanitize before it's ever stored, not just on read,
  // so every past-and-future reader sees the same safe content.
  const safeReply = sanitizeRichText(reply);

  const message = await prisma.contactMessage.findUnique({ where: { id } });
  if (!message) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.contactMessage.update({
    where: { id },
    data: { adminReply: safeReply, repliedAt: new Date(), repliedBy: admin.name },
  });

  await sendContactReplyEmail(message.email, message.name, message.message, safeReply);

  return NextResponse.json({ replied: true });
}
