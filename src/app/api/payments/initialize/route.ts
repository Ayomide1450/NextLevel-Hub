import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { initializeTransaction, isPaystackConfigured, PREMIUM_PRICE_KOBO } from "@/lib/paystack";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/payments/initialize — starts a Premium checkout, returns the
// Paystack hosted checkout URL to redirect the user to.
export async function POST() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isPaystackConfigured()) {
    return NextResponse.json({ error: "Payments aren't configured yet (missing PAYSTACK_SECRET_KEY)." }, { status: 503 });
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const reference = `nlh_${crypto.randomBytes(12).toString("hex")}`;

  await prisma.payment.create({
    data: { userId, reference, amountKobo: PREMIUM_PRICE_KOBO, status: "PENDING" },
  });

  try {
    const { authorization_url } = await initializeTransaction({
      email: user.email,
      amountKobo: PREMIUM_PRICE_KOBO,
      reference,
      callbackUrl: `${APP_URL}/app/upgrade/callback`,
    });
    return NextResponse.json({ authorizationUrl: authorization_url });
  } catch (err) {
    console.error("Paystack initialize error:", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 502 });
  }
}
