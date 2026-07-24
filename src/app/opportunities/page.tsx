import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { prisma } from "@/lib/prisma";
import { getOrSetCache, CACHE_KEYS, CACHE_TTL } from "@/lib/cache";

export const metadata: Metadata = {
  title: "Browse Opportunities — Scholarships, Jobs, Grants & Fellowships | NextLevel Hub",
  description: "Find open scholarships, remote jobs, internships, grants, and fellowships — updated daily. Nigeria-first, open to the world.",
};

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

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
  // JSON (what the cache stores) has no Date type — re-hydrate before formatDate touches it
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
          <div className="grid md:grid-cols-2 gap-4">
            {opportunities.map((o) => (
              <Link key={o.id} href={`/opportunities/${o.id}`} className="bg-white border border-line rounded-2xl overflow-hidden hover:border-ink transition block">
                {o.imageUrl ? (
                  <div className="relative w-full h-32">
                    <Image src={o.imageUrl} alt="" fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" />
                  </div>
                ) : (
                  <div aria-hidden="true" className="w-full h-16" style={{ background: "linear-gradient(135deg, #12203B, #1a2d52)" }} />
                )}
                <div className="p-5">
                <h3 className="text-base font-semibold text-ink mb-1.5">{o.title}</h3>
                <div className="text-[12.5px] text-ink/65 mb-3">{o.organization}{o.country ? ` · ${o.country}` : ""}</div>
                <div className="flex gap-1.5 flex-wrap mb-3">
                  <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-muted text-ink/65">
                    {o.category.replace("_", " ")}
                  </span>
                  {o.funding && <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-muted text-ink/65">{o.funding}</span>}
                </div>
                <div className="font-mono text-xs text-ink/65">Closes {formatDate(o.deadline)}</div>
                </div>
              </Link>
            ))}
          </div>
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
