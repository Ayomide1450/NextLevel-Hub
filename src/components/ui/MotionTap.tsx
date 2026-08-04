"use client";
import { motion, useReducedMotion } from "framer-motion";

/**
 * Thin wrapper adding spring-based press feedback (scale down on tap/
 * click-hold) to whatever's inside — typically a Link styled as a button,
 * since Next's <Link> can't take whileTap itself without becoming its own
 * client component. Hover lift/shadow stays on the child's own Tailwind
 * classes (already GPU-accelerated transforms); this only adds the tactile
 * press response CSS :active can't replicate smoothly. Renders as a plain
 * block div by default (matches a bare wrapping <div>) — pass className to
 * control display/width for the specific layout it's dropped into (e.g.
 * flex-item sizing in a button row vs. full-width in a panel).
 */
export default function MotionTap({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      whileTap={reduceMotion ? undefined : { scale: 0.96 }}
      transition={{ type: "spring", stiffness: 400, damping: 20 }}
    >
      {children}
    </motion.div>
  );
}
