import Link from "next/link";
import { redirect } from "next/navigation";
import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { confirmAndGrantPremium } from "@/lib/premium";
import { logError } from "@/lib/error-log";
import { prisma } from "@/lib/prisma";
import { CheckCircle2, XCircle } from "lucide-react";

export default async function UpgradeCallbackPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; trxref?: string }>;
}) {
  // Read the query params BEFORE the auth check — Paystack redirects back
  // here with ?reference=...&trxref=..., and a bare redirect("/login") on a
  // session hiccup (JWT expiry, sessionVersion bump from another device)
  // would otherwise discard them, permanently orphaning that transaction.
  const { reference, trxref } = await searchParams;
  const ref = reference || trxref;

  const userId = await getVerifiedUserId();
  if (!userId) {
    const qs = new URLSearchParams();
    if (reference) qs.set("reference", reference);
    if (trxref) qs.set("trxref", trxref);
    const callbackUrl = `/app/upgrade/callback${qs.toString() ? `?${qs.toString()}` : ""}`;
    return <ClientRedirect to={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} />;
  }

  if (!ref) return <ClientRedirect to="/app/upgrade" />;

  // Ownership check — Paystack redirects here with the reference in a public
  // query string, and confirmAndGrantPremium/grantPremiumForReference grant
  // to the *payment row's* userId regardless of who's viewing (correct: it's
  // shared with the webhook and reconciliation cron, which have no session).
  // Without this check, any signed-in user who obtains someone else's
  // reference (support ticket, shared screenshot, browser history on a
  // shared device) could view — and, for a still-pending payment, flip the
  // status of — another user's payment. Redirecting to the same place as a
  // missing reference, rather than a distinct "not yours" message, so this
  // can't be used to probe which references exist.
  const paymentRow = await prisma.payment.findUnique({ where: { reference: ref }, select: { userId: true } });
  if (!paymentRow || paymentRow.userId !== userId) redirect("/app/upgrade");

  // Best-effort, instant confirmation for the UI. The webhook is still the
  // authoritative source (it fires server-to-server regardless of whether
  // the user's browser makes it back to this page at all) — this just makes
  // "did it work?" feel immediate instead of waiting on webhook delivery.
  // Guarded unlike a bare await: verifyTransaction can throw (Paystack API
  // error, network hiccup, or a genuinely malformed reference), and an
  // unhandled exception here would render Next's generic error screen
  // instead of the friendly "not confirmed yet" state below — the webhook
  // will still pick this payment up regardless.
  let result: { granted: boolean; reason?: string };
  try {
    result = await confirmAndGrantPremium(ref);
  } catch (err) {
    console.error("Payment callback confirmation error:", err);
    logError("app/upgrade/callback", err);
    result = {
      granted: false,
      reason: "We couldn't confirm this right away. If you were charged, it will be applied automatically within a few minutes.",
    };
  }

  return (
    <div className="max-w-md mx-auto text-center py-16">
      {result.granted ? (
        <>
          <CheckCircle2 size={40} className="text-teal mx-auto mb-4" />
          <h1 className="font-display text-xl font-semibold text-ink mb-2">You&apos;re Premium 🎉</h1>
          <p className="text-sm text-ink/65 mb-6">Unlimited AI Coach, Resume Studio, and cover letters — enjoy.</p>
          <Link href="/app/dashboard" className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl inline-block">
            Go to dashboard
          </Link>
        </>
      ) : (
        <>
          <XCircle size={40} className="text-coral mx-auto mb-4" />
          <h1 className="font-display text-xl font-semibold text-ink mb-2">Payment not confirmed</h1>
          <p className="text-sm text-ink/65 mb-6">{result.reason || "Something went wrong."} No charge was applied if this failed.</p>
          <Link href="/app/upgrade" className="text-ink font-semibold text-sm">← Try again</Link>
        </>
      )}
    </div>
  );
}
