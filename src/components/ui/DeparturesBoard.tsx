import LiveClock from "./LiveClock";

type Row = {
  dest: string;
  org: string;
  type: string;
  closes: string;
  status: "boarding" | "final" | "open";
};

const statusStyles: Record<Row["status"], { label: string; className: string }> = {
  boarding: { label: "Boarding", className: "text-gold" },
  final: { label: "Final Call", className: "text-[#FF6B61] font-semibold" },
  open: { label: "Open", className: "text-teal-light" },
};

export default function DeparturesBoard({
  title = "Departures Board",
  clock,
  rows,
}: {
  title?: string;
  clock?: string;
  rows: Row[];
}) {
  return (
    <div className="bg-ink rounded-[20px] p-5 pb-4 text-white shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)]">
      <div className="flex items-center justify-between pb-3.5 border-b border-white/10 mb-1.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">{title}</span>
        <span className="font-mono text-xs text-white/50">{clock ?? <LiveClock />}</span>
      </div>

      <div className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-2 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-white/55">
        <span>Destination</span><span className="hidden sm:block">Type</span><span>Closes</span><span>Status</span>
      </div>

      {rows.map((row, i) => {
        const s = statusStyles[row.status];
        return (
          <div key={i} className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-3 px-1 items-center border-b border-white/[0.07] last:border-none">
            <span className="font-mono text-[13px] font-medium min-w-0 leading-snug">
              <span className="block line-clamp-2" title={row.dest}>{row.dest}</span>
              <span className="block font-body text-[11px] text-white/50 mt-1 truncate">
                <span className="truncate">{row.org}</span>
                {/* On mobile there's no room for a separate Type column — shown inline here instead, hidden again once the real column reappears at sm+ */}
                <span className="sm:hidden text-gold/80"> · {row.type}</span>
              </span>
            </span>
            <span className="hidden sm:block font-mono text-xs text-white/75 truncate">{row.type}</span>
            <span className="font-mono text-xs text-white/75 truncate">{row.closes}</span>
            <span className={`font-mono text-[11.5px] font-semibold ${s.className}`}>{s.label}</span>
          </div>
        );
      })}
    </div>
  );
}
