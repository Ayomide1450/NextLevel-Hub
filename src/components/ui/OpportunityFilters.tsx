"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";

function PillLink({
  href,
  active,
  onClick,
  children,
}: {
  href: string;
  active: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={`inline-block md:block w-fit text-[13px] px-3.5 py-2 md:px-3 md:py-1.5 rounded-full transition-colors ${
        active
          ? "font-semibold text-ink bg-gold border-[1.5px] border-gold"
          : "text-ink/65 bg-white border-[1.5px] border-line-2 hover:border-ink/30"
      }`}
    >
      {children}
    </Link>
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h5 className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-2.5">{title}</h5>
      <div className="flex flex-wrap md:flex-col gap-2 md:gap-1.5">{children}</div>
    </div>
  );
}

/**
 * All four filters (Category, Country, Remote, Sort) live here once, and get
 * rendered in two places: an always-visible sidebar on md+, and an off-canvas
 * drawer below md — same overlay + slide-in pattern AppShellClient already
 * uses for the mobile nav, including its onNavigate convention so picking a
 * filter auto-closes the drawer instead of leaving it open after navigating.
 *
 * Every filter is a plain <Link> to an updated query string — no client-side
 * state for the filter values themselves, so results stay fully driven by
 * page.tsx's server-side read of searchParams (shareable/bookmarkable URLs).
 * The only local state here is whether the mobile drawer is open.
 */
export default function OpportunityFilters({
  categoryLabels,
  countries,
}: {
  categoryLabels: Record<string, string>;
  countries: string[];
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const category = searchParams.get("category") ?? undefined;
  const country = searchParams.get("country") ?? undefined;
  const remote = searchParams.get("remote") === "1";
  const sort = searchParams.get("sort") ?? undefined;
  const q = searchParams.get("q") ?? undefined;

  function hrefWith(changes: Record<string, string | null>): string {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  const activeCount = [category, country, remote || null, sort].filter(Boolean).length;

  function FilterContent({ onNavigate }: { onNavigate?: () => void }) {
    return (
      <>
        <FilterSection title="Category">
          <PillLink href={hrefWith({ category: null })} active={!category} onClick={onNavigate}>
            All categories
          </PillLink>
          {Object.entries(categoryLabels).map(([value, label]) => (
            <PillLink key={value} href={hrefWith({ category: value })} active={category === value} onClick={onNavigate}>
              {label}
            </PillLink>
          ))}
        </FilterSection>

        {countries.length > 0 && (
          <FilterSection title="Country">
            <PillLink href={hrefWith({ country: null })} active={!country} onClick={onNavigate}>
              All countries
            </PillLink>
            {countries.map((c) => (
              <PillLink key={c} href={hrefWith({ country: c })} active={country === c} onClick={onNavigate}>
                {c}
              </PillLink>
            ))}
          </FilterSection>
        )}

        <FilterSection title="Work type">
          <PillLink href={hrefWith({ remote: remote ? null : "1" })} active={remote} onClick={onNavigate}>
            Remote only
          </PillLink>
        </FilterSection>

        <FilterSection title="Sort by">
          <PillLink href={hrefWith({ sort: null })} active={!sort}>
            {q ? "Relevance" : "Newest"}
          </PillLink>
          {q && (
            <PillLink href={hrefWith({ sort: "newest" })} active={sort === "newest"} onClick={onNavigate}>
              Newest
            </PillLink>
          )}
          <PillLink href={hrefWith({ sort: "closing" })} active={sort === "closing"} onClick={onNavigate}>
            Closing soon
          </PillLink>
        </FilterSection>
      </>
    );
  }

  return (
    <>
      {/* Mobile trigger */}
      <div className="md:hidden mb-3">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          className="flex items-center gap-2 border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-ink bg-white"
        >
          <SlidersHorizontal size={15} />
          Filters
          {activeCount > 0 && (
            <span className="bg-gold text-ink text-[11px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
              {activeCount}
            </span>
          )}
        </button>
      </div>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Filter opportunities"
        className={`fixed inset-y-0 right-0 z-50 w-[85%] max-w-[340px] bg-paper md:hidden transition-transform duration-200 overflow-y-auto p-5 ${
          drawerOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between mb-5">
          <h4 className="font-display text-lg font-semibold text-ink">Filters</h4>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close filters"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-ink/50 hover:text-ink hover:bg-muted"
          >
            <X size={18} />
          </button>
        </div>
        <FilterContent onNavigate={() => setDrawerOpen(false)} />
      </div>

      {/* Desktop sidebar */}
      <aside className="hidden md:block">
        <FilterContent />
      </aside>
    </>
  );
}
