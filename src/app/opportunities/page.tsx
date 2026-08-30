import Link from "next/link";
import OpportunityImage from "@/components/ui/OpportunityImage";
import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { prisma } from "@/lib/prisma";
import { getOrSetCache, CACHE_KEYS, CACHE_TTL } from "@/lib/cache";
import { boardStatus, closesLabel } from "@/lib/deadline-status";
import { formatSalaryRange } from "@/lib/salary";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import { Bookmark } from "lucide-react";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";

const STATUS_STYLES: Record<"boarding" | "open" | "final", { label: string; badgeClass: string }> = {
  final: { label: "Closing soon", badgeClass: "bg-coral text-white" },
  boarding: { label: "Closing this month", badgeClass: "bg-gold text-ink" },
  open: { label: "Open", badgeClass: "bg-teal-light text-ink" },
};

export const metadata: Metadata = {
  title: "Browse Opportunities — Scholarships, Jobs, Grants & Fellowships | NextLevel Hub",
  description: "Find open scholarships, remote jobs, internships, grants, and fellowships — updated daily. Nigeria-first, open to the world.",
  alternates: { canonical: "/opportunities" },
};

export default async function PublicOpportunitiesPage() {
  const opportunitiesRaw = await getOrSetCache(CACHE_KEYS.TRENDING_OPPORTUNITIES, CACHE_TTL.TRENDING_OPPORTUNITIES, () =>
    prisma.opportunity.findMany({
      where: {
        status: "PUBLISHED",
        OR: [{ deadline: null }, { deadline: { gte: new Date() } }],
      },
      orderBy: { createdAt: "desc" },
      take: 12,
    })
  );
  // JSON (what the cache stores) has no Date type — re-hydrate before closesLabel touches it
  const opportunities = opportunitiesRaw.map((o) => ({ ...o, deadline: o.deadline ? new Date(o.deadline) : null }));

  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[1320px] mx-auto px-8 py-14">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Opportunities</div>
        <h1 className="font-display text-[36px] text-ink font-semibold mt-3 mb-2">
          {opportunities.length}+ open right now.
        </h1>
        <p className="text-ink/65 text-[15px] mb-8">Create a free account to apply, save opportunities, and get AI-matched recommendations.</p>

        {opportunities.length === 0 ? (
          <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
            No opportunities yet — run <code className="font-mono bg-white px-1.5 py-0.5 rounded">npx prisma db seed</code> to load sample data.
          </div>
        ) : (
          <Stagger className="grid md:grid-cols-2 gap-4">
            {opportunities.map((o) => {
              const status = boardStatus(o.deadline);
              const s = STATUS_STYLES[status];
              const salaryDisplay = formatSalaryRange(o) || o.funding;
              return (
                <StaggerItem key={o.id}>
                <Link href={`/opportunities/${o.id}`} className="group bg-white border border-line rounded-2xl overflow-hidden hover:border-ink hover:shadow-[0_20px_40px_-24px_rgba(18,32,59,0.25)] transition block">
                  <div className="relative w-full aspect-[16/9]">
                    <OpportunityImage
                      imageUrl={o.imageUrl}
                      title={o.title}
                      sizes="(max-width: 768px) 100vw, 50vw"
                      className="object-cover group-hover:scale-[1.03] transition duration-300"
                    />
                    {/* Gradient wash at the bottom of every image (real or fallback) so the badges below stay readable regardless of what the underlying photo looks like */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                    <span className={`absolute top-3 left-3 font-mono text-[10.5px] font-semibold px-2.5 py-1 rounded-md ${s.badgeClass}`}>
                      {s.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/90 flex items-center justify-center text-ink/60 group-hover:text-ink transition"
                    >
                      <Bookmark size={14} />
                    </span>
                    <span className="absolute bottom-3 left-3 font-mono text-[10.5px] font-semibold text-white uppercase tracking-wide">
                      {categoryLabels[o.category] ?? o.category}
                    </span>
                  </div>
                  <div className="p-5">
                    <h3 className="text-base font-semibold text-ink mb-1.5">{o.title}</h3>
                    <div className="text-[12.5px] text-ink/65 mb-3">{o.organization}{o.destinationCountry ? ` · ${o.destinationCountry}` : ""}</div>
                    <div className="flex items-center justify-between gap-2">
                      {salaryDisplay && <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-muted text-ink/65 truncate">{salaryDisplay}</span>}
                      <span className="font-mono text-xs text-ink/65 ml-auto whitespace-nowrap">{o.deadline ? `Closes in ${closesLabel(o.deadline)}` : "No deadline"}</span>
                    </div>
                  </div>
                </Link>
                </StaggerItem>
              );
            })}
          </Stagger>
        )}

        <div className="bg-ink rounded-2xl p-10 text-center mt-10">
          <h2 className="font-display text-2xl text-white font-semibold mb-2">See full details, save opportunities, get matched</h2>
          <p className="text-white/60 text-sm mb-6">Free forever plan — no credit card required.</p>
          <Link href="/signup" className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Create free account</Link>
        </div>
      </section>

      </main>
      <Footer />
    </div>
  );
}
