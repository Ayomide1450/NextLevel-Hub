"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Wraps any content in a scroll-triggered fade-in-up reveal, using
 * IntersectionObserver directly rather than a library — no new dependency,
 * no bundle size cost, and it's a genuinely simple browser API for this
 * exact job. Respects prefers-reduced-motion via the CSS itself
 * (see globals.css), so this never fights an accessibility preference.
 */
export default function FadeInSection({
  children,
  delayMs = 0,
  className = "",
}: {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect(); // reveal once, don't re-trigger on scroll back up
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`${visible ? "reveal-visible" : "reveal-init"} ${className}`}
      style={{ transitionDelay: visible ? `${delayMs}ms` : "0ms" }}
    >
      {children}
    </div>
  );
}
