"use client";
import { motion, useReducedMotion } from "framer-motion";

/** Fill bar that animates from 0 to `percent` on mount instead of appearing pre-filled. */
export default function AnimatedProgressBar({ percent, className }: { percent: number; className?: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <div className={className}>
      <motion.div
        className="h-full bg-gold rounded-full"
        initial={{ width: reduceMotion ? `${percent}%` : 0 }}
        animate={{ width: `${percent}%` }}
        transition={{ duration: 0.8, ease: "easeOut", delay: reduceMotion ? 0 : 0.15 }}
      />
    </div>
  );
}
