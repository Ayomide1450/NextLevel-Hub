import Link from "next/link";
import { Check } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { PREMIUM_TIERS, PremiumTier, formatNaira } from "@/lib/pricing";

const TIER_ORDER: PremiumTier[] = ["MONTHLY", "QUARTERLY", "YEARLY"];

const FREE_FEATURES = ["Browse & save opportunities", "10 AI messages / day", "Basic resume score", "1 cover letter / week"];
const PREMIUM_FEATURES = ["Everything in Free", "Unlimited AI Career Coach", "Advanced resume analysis + keyword optimization", "Unlimited cover letters", "Priority deadline alerts", "AI interview preparation"];

export default function PricingPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[900px] mx-auto px-8 py-16 text-center">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Pricing</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-12">Simple, honest pricing.</h1>
        <div className="grid md:grid-cols-2 gap-6 text-left">
          {/* Free */}
          <div className="rounded-2xl p-8 border bg-white border-line">
            <h2 className="font-display text-xl font-semibold text-ink">Free</h2>
            <div className="font-display text-3xl font-semibold mt-2 mb-6 text-ink">₦0</div>
            <ul className="space-y-3 mb-8">
              {FREE_FEATURES.map((f) => (
                <li key={f} className="flex gap-2.5 text-sm items-start text-ink/65">
                  <Check size={16} className="text-teal flex-shrink-0 mt-0.5" />
                  {f}
                </li>
              ))}
            </ul>
            <Link href="/signup" className="block text-center font-semibold text-sm py-3 rounded-xl bg-ink text-white">
              Get started
            </Link>
          </div>

          {/* Premium */}
          <div className="rounded-2xl p-8 border bg-ink text-white border-ink">
            <h2 className="font-display text-xl font-semibold text-white">Premium</h2>

            <div className="grid grid-cols-3 gap-2 mt-4 mb-6">
              {TIER_ORDER.map((t) => {
                const info = PREMIUM_TIERS[t];
                return (
                  <div key={t} className="relative bg-white/10 rounded-xl px-2.5 py-3 text-center">
                    {info.savingsLabel && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 bg-gold text-ink text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap">
                        {info.savingsLabel}
                      </span>
                    )}
                    <div className="text-[11px] text-white/60 font-semibold mb-1">{info.label}</div>
                    <div className="font-mono text-sm font-bold text-gold">{formatNaira(info.priceKobo)}</div>
                  </div>
                );
              })}
            </div>

            <ul className="space-y-3 mb-8">
              {PREMIUM_FEATURES.map((f) => (
                <li key={f} className="flex gap-2.5 text-sm items-start text-white/70">
                  <Check size={16} className="text-gold flex-shrink-0 mt-0.5" />
                  {f}
                </li>
              ))}
            </ul>
            <Link href="/signup" className="block text-center font-semibold text-sm py-3 rounded-xl bg-gold text-ink">
              Go Premium
            </Link>
            <p className="text-white/40 text-xs mt-3 text-center">Card, bank transfer, or crypto — pick after signup.</p>
          </div>
        </div>
      </section>
      </main>
      <Footer />
    </div>
  );
}
