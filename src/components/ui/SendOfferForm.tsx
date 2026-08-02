"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SendOfferForm({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("");
  const [period, setPeriod] = useState("");
  const [startDate, setStartDate] = useState("");
  const [terms, setTerms] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSend() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/recruiter/applications/${applicationId}/offer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, currency, period, startDate, terms }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't send the offer.");
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-xs font-semibold text-teal">
        Send offer
      </button>
    );
  }

  return (
    <div className="w-full bg-gold/5 border border-gold/20 rounded-xl p-4">
      <p className="text-xs font-semibold text-ink mb-3">Send an offer</p>
      {error && <p className="text-[11px] text-coral mb-2">{error}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
        <input aria-label="Offer amount" type="number" min="0" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white" />
        <select aria-label="Offer currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white">
          <option value="">Currency</option>
          <option value="USD">USD</option>
          <option value="NGN">NGN</option>
          <option value="GBP">GBP</option>
          <option value="EUR">EUR</option>
          <option value="CAD">CAD</option>
        </select>
        <select aria-label="Offer period" value={period} onChange={(e) => setPeriod(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white">
          <option value="">Per...</option>
          <option value="YEAR">Year</option>
          <option value="MONTH">Month</option>
          <option value="HOUR">Hour</option>
          <option value="PROJECT">Project</option>
        </select>
        <input aria-label="Start date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white" />
      </div>
      <textarea
        aria-label="Additional offer terms"
        value={terms}
        onChange={(e) => setTerms(e.target.value)}
        placeholder="Additional terms/benefits (optional)"
        className="w-full border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white min-h-[60px] mb-2"
      />
      <div className="flex gap-2">
        <button onClick={handleSend} disabled={loading} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
          {loading ? "Sending..." : "Send offer"}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-ink/50">Cancel</button>
      </div>
    </div>
  );
}
