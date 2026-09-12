"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useNonce } from "@/components/NonceProvider";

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
  const nonce = useNonce();
  // transitionDelay is per-instance and data-driven (the `delayMs` prop),
  // so it can't be a static CSS class — rendered as a scoped nonce'd
  // <style> tag instead of a style="" attribute, which is what lets
  // src/proxy.ts's style-src drop 'unsafe-inline'. useId() gives a stable,
  // collision-free id across re-renders; sanitized because useId() includes
  // colons, which aren't valid in a bare CSS attribute-selector token.
  const safeId = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Real, reproducible bug: content already in the viewport at mount (the
    // whole hero, on first load) could stay stuck at opacity:0 forever —
    // IntersectionObserver's spec promises its callback fires "at the next
    // available opportunity," not synchronously before paint, and confirmed
    // live that opportunity sometimes never arrives until an actual scroll
    // event happens. A page that loads with its entire hero invisible until
    // the user scrolls is a broken first impression, not a cosmetic nit.
    // Checking the bounding rect synchronously on mount and revealing
    // immediately if it's already on-screen sidesteps waiting on the
    // observer at all for above-the-fold content; the observer still
    // handles the real scroll-triggered case for everything below the fold.
    const rect = el.getBoundingClientRect();
    const alreadyVisible = rect.top < window.innerHeight && rect.bottom > 0;
    if (alreadyVisible) {
      setVisible(true);
      return;
    }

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
    <>
      <style nonce={nonce}>{`[data-fade-id="${safeId}"]{transition-delay:${visible ? delayMs : 0}ms}`}</style>
      <div
        ref={ref}
        data-fade-id={safeId}
        className={`${visible ? "reveal-visible" : "reveal-init"} ${className}`}
      >
        {children}
      </div>
    </>
  );
}
