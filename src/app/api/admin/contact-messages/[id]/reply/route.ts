import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { sendContactReplyEmail } from "@/lib/email";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { reply } = await request.json();
  if (!reply || !reply.trim()) return NextResponse.json({ error: "Reply can't be empty." }, { status: 400 });

  const message = await prisma.contactMessage.findUnique({ where: { id } });
  if (!message) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.contactMessage.update({
    where: { id },
    data: { adminReply: reply, repliedAt: new Date(), repliedBy: admin.name },
  });

  await sendContactReplyEmail(message.email, message.name, message.message, reply);

  return NextResponse.json({ replied: true });
}
