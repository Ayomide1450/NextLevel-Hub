import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getNowPaymentStatus } from "@/lib/nowpayments";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";

// GET /api/payments/nowpayments/status/[paymentId] — polled by the client
// while waiting for crypto confirmation, since there's no redirect-back
// flow like Paystack's hosted checkout has.
export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { paymentId } = await params;

  // NOWPayments payment_ids are sequential integers — without this check,
  // any signed-in user could poll the status of ANY other user's crypto
  // payment just by guessing/incrementing the id.
  const owned = await prisma.payment.findFirst({ where: { userId, providerPaymentId: paymentId } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    const status = await getNowPaymentStatus(paymentId);
    // Reflects the same "finished" terminal state the webhook itself checks
    // for — the actual premium grant still only happens via the verified
    // webhook, this route is purely informational for the UI to show progress.
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { premiumUntil: true } });
    return NextResponse.json({ paymentStatus: status.payment_status, premiumUntil: user?.premiumUntil });
  } catch (err) {
    console.error("NOWPayments status check error:", err);
    logError("api/payments/nowpayments/status", err);
    return NextResponse.json({ error: "Couldn't check payment status." }, { status: 502 });
  }
}
