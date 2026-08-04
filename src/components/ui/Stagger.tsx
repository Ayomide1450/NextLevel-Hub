"use client";
import { motion, useReducedMotion, type Variants } from "framer-motion";

/**
 * Generic scroll-triggered staggered-entrance pair for grids — `Stagger`
 * wraps the grid container, `StaggerItem` wraps each child. Split into two
 * components (rather than one that maps over children) so callers keep
 * writing normal JSX/`.map()` in their own server components; these two are
 * the only client boundary needed; layout classes (grid, gap, etc.) stay on
 * `Stagger` exactly as they'd sit on the plain <div> being replaced.
 *
 * Distinct from FadeInSection (single-element, reveal-once via
 * IntersectionObserver + CSS) — this one is for multi-child grids that want
 * a staggered cascade rather than every card fading in at once.
 */
const containerVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08 } },
};
const itemVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 260, damping: 24 } },
};

export function Stagger({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.2 }}
      variants={containerVariants}
    >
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
