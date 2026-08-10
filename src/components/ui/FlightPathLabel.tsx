// src/components/ui/FlightPathLabel.tsx
import { ArrowRight } from "lucide-react";

const STAGES = ["Discover", "Prepare", "Apply", "Arrive"];

// Replaces the old dark "GATE 01..04" banner in the hero with a single slim
// pill on the light background — the loud dark panel competed with the
// departures-board card for visual weight; this stays quiet and lets the
// board be the hero's one focal object (see design spec: "One accent color
// per moment").
export default function FlightPathLabel() {
  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border border-line bg-white/70 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-ink/70"
      aria-label="Discover, Prepare, Apply, Arrive"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-gold flex-shrink-0" aria-hidden="true" />
      {STAGES.map((stage, i) => (
        <span key={stage} className="flex items-center gap-2">
          {stage}
          {i < STAGES.length - 1 && (
            <ArrowRight size={11} className="text-ink/35" aria-hidden="true" />
          )}
        </span>
      ))}
    </div>
  );
}
