import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { initializeTransaction, isPaystackConfigured } from "@/lib/paystack";
import { PREMIUM_TIERS, PremiumTier } from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/payments/initialize — { tier?: "MONTHLY"|"QUARTERLY"|"YEARLY" }
// Starts a Premium checkout for the selected tier, returns the Paystack
// hosted checkout URL to redirect the user to. Defaults to MONTHLY if no
// tier is sent, so existing callers keep working unchanged.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`payment-init:${ip}`, 10, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many checkout attempts — please try again later." }, { status: 429 });

  if (!isPaystackConfigured()) {
    return NextResponse.json({ error: "Payments aren't configured yet (missing PAYSTACK_SECRET_KEY)." }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const tier: PremiumTier = body.tier in PREMIUM_TIERS ? body.tier : "MONTHLY";
  const { priceKobo } = PREMIUM_TIERS[tier];

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const reference = `nlh_${crypto.randomBytes(12).toString("hex")}`;

  await prisma.payment.create({
    data: { userId, reference, amountKobo: priceKobo, tier, status: "PENDING" },
  });

  try {
    const { authorization_url } = await initializeTransaction({
      email: user.email,
      amountKobo: priceKobo,
      reference,
      callbackUrl: `${APP_URL}/app/upgrade/callback`,
    });
    return NextResponse.json({ authorizationUrl: authorization_url });
  } catch (err) {
    console.error("Paystack initialize error:", err);
    logError("api/payments/initialize", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 502 });
  }
}
