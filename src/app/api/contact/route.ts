import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";

// A pragmatic email check, not a full RFC 5322 parser (nothing fully
// validates an email without actually sending to it) — but it does catch
// the exact kind of junk that got through before: missing/invalid domain,
// stray characters, no @ at all.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

// POST /api/contact — { name, email, message }
export async function POST(request: Request) {
  const { name, email, message } = await request.json();
  if (!name || !email || !message) {
    return NextResponse.json({ error: "Name, email, and message are all required." }, { status: 400 });
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  await prisma.contactMessage.create({ data: { name, email, message } });

  notifyAllAdmins(
    "New contact form message",
    `<p><strong>${name}</strong> (${email}) sent a message:</p><p>${message}</p>`
  ).catch((err) => console.error("Contact notification email failed:", err));

  return NextResponse.json({ message: "Sent." });
}
