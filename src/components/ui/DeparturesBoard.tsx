"use client";
import { useState, useEffect, useRef } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import LiveClock from "./LiveClock";

type Row = {
  // Optional — real opportunities carry their DB id (see page.tsx/dashboard/page.tsx),
  // used as the React key so the hero variant's row-reorder animation can't
  // collide on two opportunities that happen to share a title (`dest`,
  // the old key, had no uniqueness guarantee against the live query). Falls
  // back to `dest` for AuthShell's hand-authored decorative rows, which have
  // no backing id and are hardcoded distinct anyway.
  id?: string;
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

// Container/row variants for the "board flipping in" reveal — declared
// outside the component so they're stable references, not recreated every
// render (framer-motion re-runs variant objects on every parent re-render
// otherwise, which is wasteful for something this static).
const boardVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07, delayChildren: 0.1 } },
};
const rowVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 28 } },
};

function BoardTable({ rows, reduceMotion }: { rows: Row[]; reduceMotion: boolean | null }) {
  return (
    <motion.div initial={reduceMotion ? false : "hidden"} animate="visible" variants={boardVariants}>
      {rows.map((row) => {
        const s = statusStyles[row.status];
        return (
          <motion.div
            key={row.id ?? row.dest}
            layout={!reduceMotion}
            variants={reduceMotion ? undefined : rowVariants}
            className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-3 px-1 items-center border-b border-white/[0.07] last:border-none"
          >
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
          </motion.div>
        );
      })}
    </motion.div>
  );
}

export default function DeparturesBoard({
  title = "Departures Board",
  clock,
  rows,
  variant = "default",
}: {
  title?: string;
  clock?: string;
  rows: Row[];
  variant?: "default" | "hero";
}) {
  // useReducedMotion respects the OS-level prefers-reduced-motion setting —
  // when true, rows render in their final state immediately instead of
  // sliding/fading in, matching the rest of the app's reduced-motion
  // handling (see globals.css for the CSS-driven equivalent).
  const reduceMotion = useReducedMotion();

  // Hero variant slowly re-sorts the row order on an interval, like a real
  // departures board updating — skipped entirely under reduced motion so
  // the board never re-renders in a way that could be jarring for anyone
  // who's asked their OS to minimize motion.
  const [displayRows, setDisplayRows] = useState(rows);
  // Ref (not state) so hovering/focusing to pause doesn't tear down and
  // recreate the interval — it's just read inside the existing tick.
  const pausedRef = useRef(false);
  useEffect(() => {
    if (variant !== "hero") return;
    setDisplayRows(rows);
    if (reduceMotion || rows.length < 2) return;
    const id = setInterval(() => {
      if (pausedRef.current) return;
      setDisplayRows((prev) => [...prev.slice(1), prev[0]]);
    }, 4000);
    return () => clearInterval(id);
  }, [rows, variant, reduceMotion]);

  const board = (
    <div
      className={`bg-ink rounded-[20px] p-5 pb-4 text-white ${
        variant === "hero" ? "departures-board-hero-clip" : "shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)]"
      }`}
    >
      <div className="flex items-center justify-between pb-3.5 border-b border-white/10 mb-1.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">{title}</span>
        <span className="font-mono text-xs text-white/50">{clock ?? <LiveClock />}</span>
      </div>

      <div className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-2 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-white/55">
        <span>Destination</span><span className="hidden sm:block">Type</span><span>Closes</span><span>Status</span>
      </div>

      {variant === "hero" ? (
        <motion.div layout={!reduceMotion}>
          <BoardTable rows={displayRows} reduceMotion={reduceMotion} />
        </motion.div>
      ) : (
        <BoardTable rows={rows} reduceMotion={reduceMotion} />
      )}
    </div>
  );

  if (variant !== "hero") return board;

  return (
    <div
      className="relative rounded-[20px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold"
      // WCAG 2.2.2 (pause/stop/hide) needs a keyboard path to this same pause,
      // not just hover — tabIndex makes the wrapper itself focusable (it has
      // no other focusable descendant; the board's rows are plain text) so
      // Tab can reach onFocus/onBlur the same way a mouse reaches
      // onMouseEnter/onMouseLeave.
      tabIndex={0}
      role="group"
      aria-label={`${title} — live updating list, auto-reorders every few seconds; focus or hover to pause`}
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => { pausedRef.current = false; }}
      onFocus={() => { pausedRef.current = true; }}
      onBlur={() => { pausedRef.current = false; }}
    >
      {/* Decorative second card peeking out behind the real board — plain
          div, not a second live DeparturesBoard, purely for depth per the
          approved mockup. aria-hidden since it carries no content. */}
      <div
        aria-hidden="true"
        className="absolute -right-3 -bottom-3 w-full h-full bg-ink/10 rounded-[20px] rotate-3 hidden sm:block"
      />
      {/* box-shadow can't paint outside a clipped element, so the shadow
          lives here (on the unclipped wrapper) as a drop-shadow filter,
          which follows the clipped silhouette instead of the border box. */}
      <motion.div className="relative -rotate-1 sm:-rotate-2 [filter:drop-shadow(0_30px_45px_rgba(18,32,59,0.45))]">
        {board}
      </motion.div>
    </div>
  );
}
