export default function StatCard({
  label,
  value,
  delta,
  deltaTone = "good",
}: {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: "good" | "warn" | "neutral";
}) {
  const toneClass =
    deltaTone === "good" ? "text-teal" : deltaTone === "warn" ? "text-coral" : "text-ink/50";
  return (
    <div className="bg-white border border-line rounded-2xl px-5 py-4">
      <div className="font-mono text-[11px] uppercase tracking-wide text-ink/50">{label}</div>
      <div className="font-display text-[28px] mt-2 text-ink font-semibold">{value}</div>
      {delta && <div className={`text-xs mt-1 ${toneClass}`}>{delta}</div>}
    </div>
  );
}
