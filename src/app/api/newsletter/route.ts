import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail } from "@/lib/validate-email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendNewsletterConfirmationEmail } from "@/lib/email";

// POST /api/newsletter — { email } — the "Your seat is ready" homepage form.
// Public, no auth — someone can join before ever creating an account.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`newsletter:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please try again later." }, { status: 429 });

  const { email } = await request.json();
  if (!email || typeof email !== "string" || !isValidEmail(email)) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }

  const normalizedEmail = email.toLowerCase();
  const existing = await prisma.newsletterSignup.findUnique({ where: { email: normalizedEmail } });

  const signup = await prisma.newsletterSignup.upsert({
    where: { email: normalizedEmail },
    update: {}, // already signed up — treat as a harmless no-op, not an error
    create: { email: normalizedEmail },
  });

  // Only confirm genuine first-time signups — resubmitting an already-
  // subscribed email shouldn't trigger a repeat "you're in!" email.
  if (!existing) {
    sendNewsletterConfirmationEmail(normalizedEmail, signup.id).catch((err) => console.error("Newsletter confirmation failed:", err));
  }

  return NextResponse.json({ message: "You're on the list." });
}
