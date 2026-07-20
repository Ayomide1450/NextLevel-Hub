import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendWelcomeEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/auth/verify-email-code — { email, code }
// The typed-code alternative to clicking the link — same underlying
// VerificationToken row, same one-time consumption, just a different way in.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`verify-code:${ip}`, 8, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const { email, code } = await request.json();
  if (!email || !code) return NextResponse.json({ error: "Email and code are required." }, { status: 400 });

  const record = await prisma.verificationToken.findFirst({ where: { identifier: email, code } });
  if (!record || record.expires < new Date()) {
    return NextResponse.json({ error: "That code is incorrect or has expired." }, { status: 400 });
  }

  const user = await prisma.user.update({ where: { email: record.identifier }, data: { emailVerified: new Date() } });
  await prisma.verificationToken.deleteMany({ where: { identifier: email } });

  sendWelcomeEmail(user.email, user.name ?? "").catch((err) => console.error("Welcome email failed:", err));

  return NextResponse.json({ message: "Email verified." });
}
