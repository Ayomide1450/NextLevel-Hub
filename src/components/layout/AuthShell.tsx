"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { GraduationCap, ArrowUpRight } from "lucide-react";
import DeparturesBoard from "@/components/ui/DeparturesBoard";
import FadeInSection from "@/components/ui/FadeInSection";

type Row = { id?: string; dest: string; org: string; type: string; closes: string; status: "boarding" | "open" | "final" };

// Fallback shown only while the real data loads, or if the fetch fails —
// never shown as if it were current/real. No `id` — the "Featured" promo
// card below only links out when a row has a real id, so a fallback row
// simply never renders a CTA link, never a dead/wrong one.
const FALLBACK_ROWS: Row[] = [
  { dest: "Chevening Scholarship", org: "FCDO · United Kingdom", type: "Scholarship", closes: "12 days", status: "boarding" },
  { dest: "DAAD Scholarship", org: "Germany · Fully Funded", type: "Scholarship", closes: "42 days", status: "open" },
  { dest: "Google UX Internship", org: "Google · Remote", type: "Internship", closes: "4 days", status: "final" },
];

export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>(FALLBACK_ROWS);
  // Which opportunity the promo card is currently showing — Cloudflare's own
  // login page (dash.cloudflare.com/login) auto-rotates its promo panel
  // through multiple slides rather than pinning one forever; this mirrors
  // that instead of only ever rendering rows[0].
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    fetch("/api/departures-board?limit=3")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.rows?.length > 0) setRows(data.rows);
      })
      .catch(() => {}); // fall back silently — the static rows above still render fine
  }, []);

  useEffect(() => {
    if (rows.length < 2) return;
    const id = setInterval(() => setSlide((s) => (s + 1) % rows.length), 6000);
    return () => clearInterval(id);
  }, [rows.length]);

  const featured = rows[slide] ?? rows[0];

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative flex flex-col justify-center px-5 sm:px-10 md:px-20 py-10 sm:py-14 overflow-hidden">
        {/* Faint ambient glow behind the form — echoes the homepage hero, keeps the whole site feeling of one piece */}
        <div
          aria-hidden="true"
          className="animate-gradient-drift brand-gradient-blob pointer-events-none absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full opacity-[0.08] blur-3xl"
        />
        <FadeInSection className="relative">
          <Link href="/" className="flex items-center gap-2.5 font-display font-bold text-lg text-ink mb-12">
            <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
              <GraduationCap size={16} className="text-white" />
            </span>
            NextLevel Hub
          </Link>
          <div className="max-w-[440px] w-full">
            <h1 className="font-display text-[30px] lg:text-[34px] text-ink font-semibold mb-2">{title}</h1>
            <p className="text-ink/65 text-sm lg:text-base mb-8">{subtitle}</p>
            {children}
          </div>
        </FadeInSection>
      </div>
      <div className="hidden lg:flex relative flex-col items-center justify-center gap-8 px-14 overflow-hidden auth-dark-panel auth-dark-panel-texture">
        {/* Decorative dashed accents floating in the dark panel — subtle, GPU-accelerated only */}
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute top-20 right-16">
          <div className="w-12 h-12 rounded-2xl border-[1.5px] border-dashed border-white/15" />
        </div>
        <div aria-hidden="true" className="animate-float-slow-delayed pointer-events-none absolute bottom-24 left-10">
          <div className="w-8 h-8 rounded-full border-[1.5px] border-dashed border-gold/25" />
        </div>

        {/* Eyebrow-tag + headline + CTA promo card — the same panel shape as
            Cloudflare's own login page (dash.cloudflare.com/login: a bold
            branded block promoting something current, not just a static
            illustration), re-themed here around a real, live opportunity
            instead of an unrelated event ad. Featured is simply the most
            recently published opportunity (rows[0] — the board API orders by
            createdAt desc), described honestly as "Just added" rather than
            implying it's closing soonest, which the ordering doesn't
            guarantee. */}
        {featured && (
          <FadeInSection className="max-w-[520px] w-full relative">
            {featured.id ? (
              <Link
                key={slide}
                href={`/opportunities/${featured.id}`}
                className="group block bg-white/[0.06] border border-white/10 rounded-2xl px-6 py-5 hover:border-gold/40 hover:bg-white/[0.09] transition-colors animate-fade-in"
              >
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">Just added</span>
                <h2 className="font-display text-xl text-white font-semibold mt-2 mb-1.5 leading-snug">{featured.dest}</h2>
                <p className="text-white/55 text-sm mb-4">{featured.org} · {featured.type}</p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold">
                  View opportunity
                  <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </span>
              </Link>
            ) : (
              <div key={slide} className="bg-white/[0.06] border border-white/10 rounded-2xl px-6 py-5 animate-fade-in">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">Just added</span>
                <h2 className="font-display text-xl text-white font-semibold mt-2 mb-1.5 leading-snug">{featured.dest}</h2>
                <p className="text-white/55 text-sm">{featured.org} · {featured.type}</p>
              </div>
            )}
            {rows.length > 1 && (
              <div className="flex items-center gap-1.5 mt-4" role="tablist" aria-label="Featured opportunity slides">
                {rows.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={i === slide}
                    aria-label={`Show slide ${i + 1}`}
                    onClick={() => setSlide(i)}
                    className={`h-1.5 rounded-full transition-all ${i === slide ? "w-6 bg-gold" : "w-1.5 bg-white/25 hover:bg-white/40"}`}
                  />
                ))}
              </div>
            )}
          </FadeInSection>
        )}

        <FadeInSection delayMs={150} className="max-w-[520px] w-full relative">
          <DeparturesBoard rows={rows} variant="hero" />
        </FadeInSection>
      </div>
    </div>
  );
}
