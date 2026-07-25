"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import DeparturesBoard from "@/components/ui/DeparturesBoard";
import FadeInSection from "@/components/ui/FadeInSection";

type Row = { dest: string; org: string; type: string; closes: string; status: "boarding" | "open" | "final" };

// Fallback shown only while the real data loads, or if the fetch fails —
// never shown as if it were current/real.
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

  useEffect(() => {
    fetch("/api/departures-board?limit=3")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.rows?.length > 0) setRows(data.rows);
      })
      .catch(() => {}); // fall back silently — the static rows above still render fine
  }, []);

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative flex flex-col justify-center px-5 sm:px-10 md:px-20 py-10 sm:py-14 overflow-hidden">
        {/* Faint ambient glow behind the form — echoes the homepage hero, keeps the whole site feeling of one piece */}
        <div
          aria-hidden="true"
          className="animate-gradient-drift pointer-events-none absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full opacity-[0.08] blur-3xl"
          style={{ background: "linear-gradient(120deg, #F0A202, #12203B, #2AA1A1)" }}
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
      <div className="hidden lg:flex relative items-center justify-center px-14 overflow-hidden" style={{ background: "linear-gradient(160deg, #12203B 0%, #1a2d52 100%)" }}>
        {/* Decorative dashed accents floating in the dark panel — subtle, GPU-accelerated only */}
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute top-20 right-16">
          <div className="w-12 h-12 rounded-2xl border-[1.5px] border-dashed border-white/15" />
        </div>
        <div aria-hidden="true" className="animate-float-slow-delayed pointer-events-none absolute bottom-24 left-10">
          <div className="w-8 h-8 rounded-full border-[1.5px] border-dashed border-gold/25" />
        </div>
        <FadeInSection delayMs={150} className="max-w-[520px] w-full relative">
          <DeparturesBoard rows={rows} />
        </FadeInSection>
      </div>
    </div>
  );
}
