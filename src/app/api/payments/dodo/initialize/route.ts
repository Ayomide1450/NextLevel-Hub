import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { createDodoCheckout, isDodoConfigured } from "@/lib/dodo-payments";
import { logError } from "@/lib/error-log";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/payments/dodo/initialize — international checkout option via
// Dodo's Merchant-of-Record platform (handles tax/compliance globally).
export async function POST() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isDodoConfigured()) {
    return NextResponse.json({ error: "International payments aren't configured yet (missing DODO_PAYMENTS_API_KEY / DODO_PREMIUM_PRODUCT_ID)." }, { status: 503 });
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  try {
    const checkout = await createDodoCheckout({
      email: user.email,
      name: user.name || "there",
      returnUrl: `${APP_URL}/app/upgrade/callback`,
    });

    // Dodo's own session_id becomes this row's reference — the webhook
    // will look payments up by this same value.
    await prisma.payment.create({
      data: { userId, provider: "DODO", reference: checkout.session_id, amountKobo: 500, status: "PENDING" },
    });

    return NextResponse.json({ checkoutUrl: checkout.checkout_url });
  } catch (err) {
    console.error("Dodo initialize error:", err);
    logError("api/payments/dodo/initialize", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 502 });
  }
}
