import ClientRedirect from "@/components/ClientRedirect";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { formatNaira, formatUsd, PREMIUM_TIERS, PremiumTier } from "@/lib/pricing";

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: "bg-teal/10 text-teal",
  PENDING: "bg-gold/10 text-gold-deep",
  FAILED: "bg-coral/10 text-coral",
};

export default async function BillingPage() {
  const session = await auth();
  if (!session?.user?.id) return <ClientRedirect to="/login?callbackUrl=/app/billing" />;

  const [user, payments] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id }, select: { premiumUntil: true, role: true } }),
    prisma.payment.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);

  const isPremium = user?.role === "PREMIUM" || (user?.premiumUntil && user.premiumUntil > new Date());

  return (
    <div className="max-w-[640px]">
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Billing</h2>

      <div className="bg-ink text-white rounded-2xl p-6 mb-5">
        <div className="font-mono text-[11px] uppercase tracking-wide text-gold">Current plan</div>
        <h3 className="font-display text-xl font-semibold mt-1.5">{isPremium ? "Premium" : "Free"}</h3>
        <p className="text-white/60 text-sm mt-1.5">
          {isPremium && user?.premiumUntil
            ? `Active until ${user.premiumUntil.toLocaleDateString()}. This is a one-time charge for the period you picked — it simply expires on this date, nothing to cancel.`
            : "Unlimited AI, advanced resume analysis, priority alerts — available on Premium."}
        </p>
        {!isPremium && (
          <Link href="/app/upgrade" className="inline-block mt-4 bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl">
            Upgrade to Premium
          </Link>
        )}
      </div>

      <h3 className="text-base font-semibold text-ink mb-3">Payment history</h3>
      {payments.length === 0 ? (
        <div className="bg-muted rounded-2xl p-8 text-center text-sm text-ink/40">No payments yet.</div>
      ) : (
        <div className="bg-white border border-line rounded-2xl overflow-hidden">
          {payments.map((p, i) => {
            const tierLabel = (p.tier as PremiumTier) in PREMIUM_TIERS ? PREMIUM_TIERS[p.tier as PremiumTier].label : p.tier;
            const amount = p.provider === "NOWPAYMENTS" ? formatUsd(p.amountKobo) : formatNaira(p.amountKobo);
            return (
              <div key={p.id} className={`flex justify-between items-center px-5 py-4 ${i < payments.length - 1 ? "border-b border-line" : ""}`}>
                <div>
                  <div className="text-sm text-ink">{p.createdAt.toLocaleDateString()}</div>
                  <div className="text-xs text-ink/40">{tierLabel} · {p.provider}</div>
                </div>
                <div className="text-sm font-semibold text-ink">{amount}</div>
                <span className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md ${STATUS_STYLE[p.status] || "bg-muted text-ink/50"}`}>
                  {p.status}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
