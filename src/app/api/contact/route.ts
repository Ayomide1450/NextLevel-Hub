import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { isValidEmail } from "@/lib/validate-email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/contact — { name, email, message }
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`contact:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many messages sent — please try again later." }, { status: 429 });

  const { name, email, message } = await request.json();
  if (!name || !email || !message) {
    return NextResponse.json({ error: "Name, email, and message are all required." }, { status: 400 });
  }
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  await prisma.contactMessage.create({ data: { name, email, message } });

  notifyAllAdmins(
    "New contact form message",
    `<p><strong>${name}</strong> (${email}) sent a message:</p><p>${message}</p>`
  ).catch((err) => console.error("Contact notification email failed:", err));

  return NextResponse.json({ message: "Sent." });
}
