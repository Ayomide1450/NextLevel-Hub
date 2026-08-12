"use client";
import { useState } from "react";
import { PREMIUM_TIERS, PremiumTier, formatNaira } from "@/lib/pricing";

const TIER_ORDER: PremiumTier[] = ["MONTHLY", "QUARTERLY", "YEARLY"];

export default function SubscribeButton() {
  const [tier, setTier] = useState<PremiumTier>("MONTHLY");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubscribe() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });

      if (!res.ok) {
        let message = `Checkout failed (${res.status}).`;
        try {
          const data = await res.json();
          if (data.error) message = data.error;
        } catch {
          // response wasn't JSON at all — the generic status-based message above stands
        }
        throw new Error(message);
      }

      const data = await res.json();
      window.location.href = data.authorizationUrl; // send them to Paystack's hosted checkout
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2 mb-6">
        {TIER_ORDER.map((t) => {
          const info = PREMIUM_TIERS[t];
          const active = tier === t;
          return (
            <button
              key={t}
              onClick={() => setTier(t)}
              className={`relative text-left px-3 py-3 rounded-xl border-[1.5px] transition-colors ${
                active ? "border-ink bg-ink text-white" : "border-line-2 text-ink"
              }`}
            >
              {info.savingsLabel && (
                <span className="absolute -top-2 right-2 bg-gold text-ink text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                  {info.savingsLabel}
                </span>
              )}
              <div className="text-xs font-semibold mb-1">{info.label}</div>
              <div className={`font-mono text-sm font-bold ${active ? "text-white" : "text-ink"}`}>{formatNaira(info.priceKobo)}</div>
            </button>
          );
        })}
      </div>

      {error && <p className="text-coral text-sm mb-3 text-center">{error}</p>}
      <button
        onClick={handleSubscribe}
        disabled={loading}
        className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60"
      >
        {loading ? "Redirecting to checkout..." : `Subscribe — ${formatNaira(PREMIUM_TIERS[tier].priceKobo)}`}
      </button>
    </div>
  );
}
