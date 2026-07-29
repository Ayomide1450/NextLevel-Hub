"use client";
import { useEffect, useRef } from "react";
import "rrweb-player/dist/style.css";

// rrweb-player exposes an imperative (Svelte-internal, plain-JS-facing)
// class API, not a React component — mounted into a plain div via useEffect
// rather than rendered declaratively.
export default function ReplayPlayer({ events }: { events: unknown[] }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current || events.length === 0) return;
    const container = containerRef.current;
    container.innerHTML = "";

    let destroyed = false;
    import("rrweb-player").then(({ default: Player }) => {
      if (destroyed) return;
      type PlayerCtor = new (options: { target: HTMLElement; props: { events: unknown[]; width: number; height: number; autoPlay: boolean } }) => unknown;
      new (Player as unknown as PlayerCtor)({
        target: container,
        props: { events, width: 760, height: 440, autoPlay: false },
      });
    });

    return () => {
      destroyed = true;
      container.innerHTML = "";
    };
  }, [events]);

  return <div ref={containerRef} className="rounded-xl overflow-hidden border border-line" />;
}
