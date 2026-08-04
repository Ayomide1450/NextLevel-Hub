"use client";
import { motion, useReducedMotion, type Variants } from "framer-motion";

/**
 * Generic staggered-entrance pair for grids — `Stagger` wraps the grid
 * container, `StaggerItem` wraps each child. Split into two components
 * (rather than one that maps over children) so callers keep writing normal
 * JSX/`.map()` in their own server components; these two are the only
 * client boundary needed; layout classes (grid, gap, etc.) stay on `Stagger`
 * exactly as they'd sit on the plain <div> being replaced.
 *
 * Distinct from FadeInSection (single-element, reveal-once via
 * IntersectionObserver + CSS) — this one is for multi-child grids that want
 * a staggered cascade rather than every card fading in at once.
 *
 * Default (`viewTriggered=true`, scroll-into-view via `whileInView`) fits
 * below-the-fold content reached by scrolling on a page that loaded once
 * (landing page sections, dashboard). Pass `viewTriggered={false}` for
 * content whose mount is driven by a same-route client-side navigation
 * instead — e.g. a filter/view toggle that swaps which component renders at
 * the same position (src/app/app/applications/{ApplicationBoard,
 * ApplicationListView}.tsx). `whileInView`'s IntersectionObserver has a
 * known race with Next.js App Router's client-side transitions (confirmed
 * live: switching the applications tracker's Board/List toggle back and
 * forth left content stuck at opacity:0 — visible in the accessibility tree
 * the whole time, just never animated in) since the observer's first check
 * can land before the transition finishes laying the new content out.
 * Mount-triggered `animate` sidesteps this entirely — it doesn't depend on
 * intersection timing, just on React actually mounting the component, which
 * a same-route conditional swap between two different component types
 * (confirmed via React reconciliation rules) always does.
 */
const containerVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08 } },
};
const itemVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 260, damping: 24 } },
};

export function Stagger({
  children,
  className,
  viewTriggered = true,
}: {
  children: React.ReactNode;
  className?: string;
  viewTriggered?: boolean;
}) {
  const viewProps = viewTriggered
    ? { whileInView: "visible", viewport: { once: true, amount: 0.2 } }
    : { animate: "visible" };
  return (
    <motion.div className={className} initial="hidden" variants={containerVariants} {...viewProps}>
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div className={className} variants={reduceMotion ? undefined : itemVariants}>
      {children}
    </motion.div>
  );
}
