import Link from "next/link";
import { Check } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { PREMIUM_TIERS, formatNaira } from "@/lib/pricing";

const plans = [
  {
    name: "Free",
    price: "₦0",
    features: ["Browse & save opportunities", "10 AI messages / day", "Basic resume score", "1 cover letter / week"],
    cta: "Get started",
    highlight: false,
  },
  {
    name: "Premium",
    price: `${formatNaira(PREMIUM_TIERS.MONTHLY.priceKobo)}/mo`,
    features: ["Everything in Free", "Unlimited AI Career Coach", "Advanced resume analysis + keyword optimization", "Unlimited cover letters", "Priority deadline alerts", "AI interview preparation"],
    cta: "Go Premium",
    highlight: true,
  },
];

export default function PricingPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[900px] mx-auto px-8 py-16 text-center">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Pricing</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-12">Simple, honest pricing.</h1>
        <div className="grid md:grid-cols-2 gap-6 text-left">
          {plans.map((p) => (
            <div key={p.name} className={`rounded-2xl p-8 border ${p.highlight ? "bg-ink text-white border-ink" : "bg-white border-line"}`}>
              <h2 className={`font-display text-xl font-semibold ${p.highlight ? "text-white" : "text-ink"}`}>{p.name}</h2>
              <div className={`font-display text-3xl font-semibold mt-2 mb-2 ${p.highlight ? "text-gold" : "text-ink"}`}>{p.price}</div>
              {p.highlight && (
                <p className="text-white/50 text-xs mb-4">Quarterly and yearly plans (up to 25% off) available after signup.</p>
              )}
              <ul className="space-y-3 mb-8">
                {p.features.map((f) => (
                  <li key={f} className={`flex gap-2.5 text-sm items-start ${p.highlight ? "text-white/70" : "text-ink/65"}`}>
                    <Check size={16} className={p.highlight ? "text-gold flex-shrink-0 mt-0.5" : "text-teal flex-shrink-0 mt-0.5"} />
                    {f}
                  </li>
                ))}
              </ul>
              <Link href="/signup" className={`block text-center font-semibold text-sm py-3 rounded-xl ${p.highlight ? "bg-gold text-ink" : "bg-ink text-white"}`}>
                {p.cta}
              </Link>
            </div>
          ))}
        </div>
      </section>
      </main>
      <Footer />
    </div>
  );
}
