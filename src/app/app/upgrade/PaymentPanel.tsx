"use client";
import { useState, useEffect, useRef } from "react";
import { PREMIUM_TIERS, PremiumTier, formatNaira, formatUsd } from "@/lib/pricing";
import { ShieldCheck, CreditCard, Bitcoin, CheckCircle2, Copy } from "lucide-react";

const TIER_ORDER: PremiumTier[] = ["MONTHLY", "QUARTERLY", "YEARLY"];

type CryptoState = {
  paymentId: string;
  payAddress: string;
  payAmount: number;
  payCurrency: string;
};

export default function PaymentPanel() {
  const [tier, setTier] = useState<PremiumTier>("MONTHLY");
  const [method, setMethod] = useState<"PAYSTACK" | "CRYPTO">("PAYSTACK");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [crypto, setCrypto] = useState<CryptoState | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function parseErrorResponse(res: Response, fallback: string): Promise<string> {
    try {
      const data = await res.json();
      return data.error || fallback;
    } catch {
      return fallback; // response wasn't JSON at all — an HTML error page shouldn't crash the error message itself
    }
  }

  async function handlePaystack() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });
      if (!res.ok) throw new Error(await parseErrorResponse(res, `Checkout failed (${res.status}).`));
      const data = await res.json();
      window.location.href = data.authorizationUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  }

  async function handleCrypto() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/payments/nowpayments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });
      if (!res.ok) throw new Error(await parseErrorResponse(res, `Checkout failed (${res.status}).`));
      const data = await res.json();
      setCrypto({ paymentId: data.paymentId, payAddress: data.payAddress, payAmount: data.payAmount, payCurrency: data.payCurrency });
      startPolling(data.paymentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function startPolling(paymentId: string) {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/payments/nowpayments/status/${paymentId}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.paymentStatus === "finished" || data.paymentStatus === "confirmed") {
          setConfirmed(true);
          if (pollRef.current) clearInterval(pollRef.current);
        }
      } catch {
        // a single failed poll isn't worth surfacing — it'll just try again on the next interval
      }
    }, 8000);
  }

  if (confirmed) {
    return (
      <div className="text-center py-6">
        <CheckCircle2 size={40} className="text-teal mx-auto mb-4" />
        <h3 className="font-display text-xl font-semibold text-ink mb-2">Payment confirmed</h3>
        <p className="text-ink/60 text-sm">Your Premium access is now active.</p>
      </div>
    );
  }

  if (crypto) {
    return (
      <div>
        <p className="text-sm text-ink/70 mb-4 text-center">
          Send exactly <span className="font-mono font-semibold text-ink">{crypto.payAmount} {crypto.payCurrency.toUpperCase()}</span> to the address below.
        </p>
        <div className="bg-muted rounded-2xl p-3 w-fit mx-auto mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- external QR image API, not a local/optimizable asset */}
          <img
            src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(crypto.payAddress)}`}
            alt="Scan to pay with your crypto wallet"
            width={180}
            height={180}
          />
        </div>
        <div className="flex items-center gap-2 bg-white border border-line-2 rounded-xl px-3 py-2.5 mb-4">
          <code className="text-xs text-ink flex-1 break-all">{crypto.payAddress}</code>
          <button onClick={() => navigator.clipboard.writeText(crypto.payAddress)} className="text-ink/40 hover:text-ink flex-shrink-0" title="Copy address">
            <Copy size={16} />
          </button>
        </div>
        <p className="text-xs text-ink/40 text-center">
          Waiting for confirmation — this updates automatically once your payment is detected. This can take a few minutes depending on network congestion.
        </p>
      </div>
    );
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
              className={`relative text-left px-3 py-3.5 rounded-xl border-[1.5px] transition-colors ${
                active ? "border-ink bg-ink text-white" : "border-line-2 text-ink hover:border-ink/40"
              }`}
            >
              {info.savingsLabel && (
                <span className="absolute -top-2 right-2 bg-gold text-ink text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                  {info.savingsLabel}
                </span>
              )}
              <div className="text-xs font-semibold mb-1">{info.label}</div>
              <div className={`font-mono text-sm font-bold ${active ? "text-white" : "text-ink"}`}>
                {method === "CRYPTO" ? formatUsd(info.priceUsdCents) : formatNaira(info.priceKobo)}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mb-6">
        <p className="text-xs font-semibold text-ink/50 mb-2 uppercase tracking-wide">Payment method</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setMethod("PAYSTACK")}
            className={`flex items-center gap-2 justify-center px-3 py-2.5 rounded-xl border-[1.5px] text-sm font-semibold transition-colors ${
              method === "PAYSTACK" ? "border-ink bg-ink/5 text-ink" : "border-line-2 text-ink/50"
            }`}
          >
            <CreditCard size={15} /> Card / Bank
          </button>
          <button
            onClick={() => setMethod("CRYPTO")}
            className={`flex items-center gap-2 justify-center px-3 py-2.5 rounded-xl border-[1.5px] text-sm font-semibold transition-colors ${
              method === "CRYPTO" ? "border-ink bg-ink/5 text-ink" : "border-line-2 text-ink/50"
            }`}
          >
            <Bitcoin size={15} /> Crypto
          </button>
        </div>
      </div>

      {error && <p className="text-coral text-sm mb-3 text-center">{error}</p>}

      <button
        onClick={method === "PAYSTACK" ? handlePaystack : handleCrypto}
        disabled={loading}
        className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60"
      >
        {loading
          ? "Preparing checkout..."
          : `Subscribe — ${method === "CRYPTO" ? formatUsd(PREMIUM_TIERS[tier].priceUsdCents) : formatNaira(PREMIUM_TIERS[tier].priceKobo)}`}
      </button>

      <p className="flex items-center justify-center gap-1.5 text-xs text-ink/40 mt-4">
        <ShieldCheck size={13} />
        {method === "PAYSTACK" ? "Secured by Paystack — we never see your card details." : "Secured by NOWPayments — funds go directly to our wallet, no intermediary custody."}
      </p>
    </div>
  );
}
