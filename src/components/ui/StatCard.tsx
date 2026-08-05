export default function StatCard({
  label,
  value,
  delta,
  deltaTone = "good",
  valueTone = "ink",
}: {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: "good" | "warn" | "neutral";
  // For the value itself flagging severity at a glance (e.g. ops metrics
  // that turn coral/gold past a threshold) — distinct from `delta`, which
  // is a secondary line, not the headline number.
  valueTone?: "ink" | "coral" | "gold";
}) {
  const toneClass =
    deltaTone === "good" ? "text-teal" : deltaTone === "warn" ? "text-coral" : "text-ink/50";
  const valueToneClass =
    valueTone === "coral" ? "text-coral" : valueTone === "gold" ? "text-gold-deep" : "text-ink";
  return (
    <div className="bg-white border border-line rounded-2xl px-5 py-4">
      <div className="font-mono text-[11px] uppercase tracking-wide text-ink/50">{label}</div>
      <div className={`font-display text-[28px] mt-2 font-semibold ${valueToneClass}`}>{value}</div>
      {delta && <div className={`text-xs mt-1 ${toneClass}`}>{delta}</div>}
    </div>
  );
}
