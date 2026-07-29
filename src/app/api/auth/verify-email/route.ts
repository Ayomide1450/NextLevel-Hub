import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendWelcomeEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/auth/verify-email — { token }
// This is the ONLY place that actually mutates emailVerified. The page at
// /verify-email/[token] only reads the token to check validity — it never
// writes — specifically so that automated link-scanners (Gmail/Outlook/
// corporate security proxies pre-fetch every link in an email with a plain
// GET, before the person ever opens it) can't silently "verify" an account
// nobody actually confirmed. Only a real button click here fires this POST.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`verify-email:${ip}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please try again later." }, { status: 429 });

  const { token } = await request.json();
  if (!token) return NextResponse.json({ error: "Token is required." }, { status: 400 });

  const record = await prisma.verificationToken.findUnique({ where: { token } });
  if (!record || record.expires < new Date()) {
    if (record) await prisma.verificationToken.deleteMany({ where: { token } });
    return NextResponse.json({ error: "This link is invalid or has expired." }, { status: 400 });
  }

  const user = await prisma.user.update({
    where: { email: record.identifier },
    data: { emailVerified: new Date() },
  });
  await prisma.verificationToken.deleteMany({ where: { token } });

  sendWelcomeEmail(user.email, user.name ?? "").catch((err) => console.error("Welcome email failed:", err));

  return NextResponse.json({ message: "Email verified." });
}
