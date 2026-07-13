const invoices = [
  { date: "Jul 1, 2026", amount: "₦4,500", status: "Paid" },
  { date: "Jun 1, 2026", amount: "₦4,500", status: "Paid" },
];

export default function BillingPage() {
  return (
    <div className="max-w-[640px]">
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Billing</h2>

      <div className="bg-ink text-white rounded-2xl p-6 mb-5">
        <div className="font-mono text-[11px] uppercase tracking-wide text-gold">Current plan</div>
        <h3 className="font-display text-xl font-semibold mt-1.5">Premium — ₦4,500/month</h3>
        <p className="text-white/60 text-sm mt-1.5">Unlimited AI, advanced resume analysis, priority alerts.</p>
        <button className="mt-4 border-[1.5px] border-white/30 text-white font-semibold text-sm px-5 py-2.5 rounded-xl">Cancel subscription</button>
      </div>

      <h3 className="text-base font-semibold text-ink mb-3">Billing history</h3>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        {invoices.map((inv, i) => (
          <div key={inv.date} className={`flex justify-between items-center px-5 py-4 ${i < invoices.length - 1 ? "border-b border-line" : ""}`}>
            <div className="text-sm text-ink">{inv.date}</div>
            <div className="text-sm font-semibold text-ink">{inv.amount}</div>
            <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-teal/10 text-teal">{inv.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
