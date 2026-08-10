"use client";
import { useRef } from "react";
import { motion, useScroll, useTransform, useReducedMotion } from "framer-motion";

// Wraps the hero's board column so it parallaxes slightly slower than the
// text column on scroll, per the design spec. Scroll progress is scoped to
// the hero section itself (via `ref`) rather than the whole page, so the
// effect only plays out over the hero's own scroll range. Disabled entirely
// under prefers-reduced-motion — the board just sits still in that case.
export default function ParallaxHeroBoard({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], reduceMotion ? [0, 0] : [-40, 40]);

  return (
    <div ref={ref}>
      <motion.div style={{ y }}>{children}</motion.div>
    </div>
  );
}
