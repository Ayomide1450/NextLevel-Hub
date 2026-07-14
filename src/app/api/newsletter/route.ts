import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST /api/newsletter — { email } — the "Your seat is ready" homepage form.
// Public, no auth — someone can join before ever creating an account.
export async function POST(request: Request) {
  const { email } = await request.json();
  if (!email || typeof email !== "string" || !email.includes("@")) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }

  await prisma.newsletterSignup.upsert({
    where: { email: email.toLowerCase() },
    update: {}, // already signed up — treat as a harmless no-op, not an error
    create: { email: email.toLowerCase() },
  });

  return NextResponse.json({ message: "You're on the list." });
}
