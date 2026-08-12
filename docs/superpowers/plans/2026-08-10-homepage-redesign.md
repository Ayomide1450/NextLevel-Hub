# Homepage Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the homepage hero around the departures-board as the actual hero visual, fix the DesignMeter-flagged mobile spacing and typography/contrast issues site-wide on this page, and rewrite generic-sounding copy to match the concrete voice already used in the testimonials — without introducing new dependencies, new design tokens, or backend changes.

**Architecture:** `src/app/page.tsx` stays a server component; the hero's visual system moves into `DeparturesBoard.tsx` behind a new `variant="hero"` prop (default variant untouched — it's reused by `dashboard/page.tsx` and `AuthShell.tsx`) plus a new small presentational `FlightPathLabel.tsx` client component. Mobile spacing and typography fixes are Tailwind class edits directly in `page.tsx`, the AI-feature/gate/category card content already living there, and `TestimonialCarousel.tsx`. No new state, no new routes, no schema changes.

**Tech Stack:** Next.js 15 App Router, Tailwind CSS (existing `gold`/`teal`/`ink`/`paper`/`muted` tokens, `display`/`body`/`mono` font families — see `tailwind.config.ts`), framer-motion ^12 (already a dependency — `motion`, `useReducedMotion`, `useScroll`, `useTransform`), Vitest for unit tests (`environment: "node"`, no jsdom/RTL — this repo has no component-render test infra, so verification here is lint/typecheck/build + manual browser/mobile-viewport review, not new React unit tests for JSX output).

## Global Constraints

- No new npm dependencies — framer-motion is already installed; do not add any animation/plugin library.
- No new Tailwind color/font tokens — reuse `gold`/`gold-deep`/`teal`/`teal-light`/`ink`/`ink-2`/`paper`/`muted`/`line`/`line-2` and `font-display`/`font-body`/`font-mono` only.
- No backend/data changes — `computeHomepageStats`, `getOrSetCache`, and the Prisma query in `page.tsx:72-84` are untouched; do not add fields to `homepage-stats.ts` or change cache keys/TTLs.
- Every new/changed animation must check `useReducedMotion()` and skip straight to the final visual state when it's `true`, matching the existing pattern in `DeparturesBoard.tsx:45` and `Stagger.tsx:62`.
- `DeparturesBoard`'s existing (default, non-hero) rendering must stay byte-for-byte unchanged in its markup/classes, since `src/app/app/dashboard/page.tsx` and `src/components/layout/AuthShell.tsx` both render it without passing `variant`.
- Mobile spacing targets (from the design spec, exact values): section-to-section spacing ~48px on mobile, hero top padding 24px / bottom padding 32px on mobile, no fixed-height decorative panel forcing empty space on mobile.
- Typography/contrast: no text under 14px may be below font-weight `medium`; any text on `paper`/`muted` background must pass WCAG AA contrast — verify with actual hex values (`ink` `#12203B` at reduced opacity vs. `paper` `#FAFAF8` / `muted` `#F1F0EA`), not by eyeballing.
- Copy changes are phrasing/specificity only — no new features, numbers, or claims not already backed by `computeHomepageStats`/`homepage-stats.ts`'s real data.
- Must pass `npm run lint && npm run typecheck && npm run test` (CI parity) before any commit that isn't itself a WIP checkpoint the plan calls out.

---

## File Structure

- **Modify:** `src/components/ui/DeparturesBoard.tsx` — add `variant?: "default" | "hero"` prop. Hero variant renders the ticket-card layered visual (notch cutouts, rotation, drop shadow, decorative second card behind) and the interval-driven row-reorder animation. Default variant's JSX path stays exactly as today.
- **Create:** `src/components/ui/FlightPathLabel.tsx` — small client component rendering the single-line `DISCOVER → PREPARE → APPLY → ARRIVE` pill, replacing the "GATE 01..04" wall of text that currently lives inline in the "How it works" section's *own* gate cards (those stay — this new label is a distinct hero-only element, not a replacement for the gates section).
- **Modify:** `src/app/page.tsx` — hero section layout rebuild (text column + `DeparturesBoard variant="hero"` + `FlightPathLabel`), mobile spacing fixes across every section, typography/contrast bumps on flagged text, copy pass on `gates`/`categories`/`aiFeatures` arrays.
- **Modify:** `src/components/ui/TestimonialCarousel.tsx` — typography/contrast pass only (meta text sizing/weight), no structural change.
- **No test files** — this repo's Vitest runs under plain Node (no jsdom/RTL, confirmed in `vitest.config.ts`), so there is no component-render test infrastructure to add JSX assertions to. Verification is lint/typecheck/build plus manual browser review (see Task 6).

---

### Task 1: `FlightPathLabel` component

**Files:**
- Create: `src/components/ui/FlightPathLabel.tsx`

**Interfaces:**
- Consumes: nothing (no props needed — the four stages are fixed content, not data-driven)
- Produces: `export default function FlightPathLabel(): JSX.Element` — a self-contained pill, no props, imported directly into `page.tsx`'s hero section in Task 3.

- [ ] **Step 1: Write the component**

```tsx
// src/components/ui/FlightPathLabel.tsx
import { ArrowRight } from "lucide-react";

const STAGES = ["Discover", "Prepare", "Apply", "Arrive"];

// Replaces the old dark "GATE 01..04" banner in the hero with a single slim
// pill on the light background — the loud dark panel competed with the
// departures-board card for visual weight; this stays quiet and lets the
// board be the hero's one focal object (see design spec: "One accent color
// per moment").
export default function FlightPathLabel() {
  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border border-line bg-white/70 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-ink/70"
      aria-label="Discover, Prepare, Apply, Arrive"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-gold flex-shrink-0" aria-hidden="true" />
      {STAGES.map((stage, i) => (
        <span key={stage} className="flex items-center gap-2">
          {stage}
          {i < STAGES.length - 1 && (
            <ArrowRight size={11} className="text-ink/35" aria-hidden="true" />
          )}
        </span>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Verify it typechecks and lints**

Run: `npm run typecheck && npm run lint`
Expected: 0 errors, no new warnings (this file introduces no `console`/unused vars/etc.)

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/FlightPathLabel.tsx
git commit -m "feat: add FlightPathLabel component for homepage hero"
```

---

### Task 2: `DeparturesBoard` hero variant

**Files:**
- Modify: `src/components/ui/DeparturesBoard.tsx`

**Interfaces:**
- Consumes: same `Row` type as today (`{ dest, org, type, closes, status }[]`), no change to the shape callers pass.
- Produces: `DeparturesBoard(props: { title?: string; clock?: string; rows: Row[]; variant?: "default" | "hero" })` — new optional `variant` prop, defaulting to `"default"`. `page.tsx` Task 3 will pass `variant="hero"`; `dashboard/page.tsx` and `AuthShell.tsx` keep calling it with no `variant` and get identical output to today.

- [ ] **Step 1: Add the `variant` prop and hero wrapper markup**

Replace the full file with:

```tsx
"use client";
import { useState, useEffect } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import LiveClock from "./LiveClock";

type Row = {
  dest: string;
  org: string;
  type: string;
  closes: string;
  status: "boarding" | "final" | "open";
};

const statusStyles: Record<Row["status"], { label: string; className: string }> = {
  boarding: { label: "Boarding", className: "text-gold" },
  final: { label: "Final Call", className: "text-[#FF6B61] font-semibold" },
  open: { label: "Open", className: "text-teal-light" },
};

// Container/row variants for the "board flipping in" reveal — declared
// outside the component so they're stable references, not recreated every
// render (framer-motion re-runs variant objects on every parent re-render
// otherwise, which is wasteful for something this static).
const boardVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07, delayChildren: 0.1 } },
};
const rowVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 28 } },
};

function BoardTable({ rows, reduceMotion }: { rows: Row[]; reduceMotion: boolean | null }) {
  return (
    <motion.div initial={reduceMotion ? false : "hidden"} animate="visible" variants={boardVariants}>
      {rows.map((row, i) => {
        const s = statusStyles[row.status];
        return (
          <motion.div
            key={i}
            variants={reduceMotion ? undefined : rowVariants}
            className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-3 px-1 items-center border-b border-white/[0.07] last:border-none"
          >
            <span className="font-mono text-[13px] font-medium min-w-0 leading-snug">
              <span className="block line-clamp-2" title={row.dest}>{row.dest}</span>
              <span className="block font-body text-[11px] text-white/50 mt-1 truncate">
                <span className="truncate">{row.org}</span>
                {/* On mobile there's no room for a separate Type column — shown inline here instead, hidden again once the real column reappears at sm+ */}
                <span className="sm:hidden text-gold/80"> · {row.type}</span>
              </span>
            </span>
            <span className="hidden sm:block font-mono text-xs text-white/75 truncate">{row.type}</span>
            <span className="font-mono text-xs text-white/75 truncate">{row.closes}</span>
            <span className={`font-mono text-[11.5px] font-semibold ${s.className}`}>{s.label}</span>
          </motion.div>
        );
      })}
    </motion.div>
  );
}

export default function DeparturesBoard({
  title = "Departures Board",
  clock,
  rows,
  variant = "default",
}: {
  title?: string;
  clock?: string;
  rows: Row[];
  variant?: "default" | "hero";
}) {
  // useReducedMotion respects the OS-level prefers-reduced-motion setting —
  // when true, rows render in their final state immediately instead of
  // sliding/fading in, matching the rest of the app's reduced-motion
  // handling (see globals.css for the CSS-driven equivalent).
  const reduceMotion = useReducedMotion();

  // Hero variant slowly re-sorts the row order on an interval, like a real
  // departures board updating — skipped entirely under reduced motion so
  // the board never re-renders in a way that could be jarring for anyone
  // who's asked their OS to minimize motion.
  const [displayRows, setDisplayRows] = useState(rows);
  useEffect(() => {
    setDisplayRows(rows);
    if (variant !== "hero" || reduceMotion || rows.length < 2) return;
    const id = setInterval(() => {
      setDisplayRows((prev) => [...prev.slice(1), prev[0]]);
    }, 4000);
    return () => clearInterval(id);
  }, [rows, variant, reduceMotion]);

  const board = (
    <div className="bg-ink rounded-[20px] p-5 pb-4 text-white shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)]">
      <div className="flex items-center justify-between pb-3.5 border-b border-white/10 mb-1.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">{title}</span>
        <span className="font-mono text-xs text-white/50">{clock ?? <LiveClock />}</span>
      </div>

      <div className="grid grid-cols-[2fr_1fr_1fr] sm:grid-cols-[2.2fr_1.1fr_.9fr_1fr] gap-2.5 py-2 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-white/55">
        <span>Destination</span><span className="hidden sm:block">Type</span><span>Closes</span><span>Status</span>
      </div>

      {variant === "hero" ? (
        <motion.div layout={!reduceMotion}>
          <BoardTable rows={displayRows} reduceMotion={reduceMotion} />
        </motion.div>
      ) : (
        <BoardTable rows={rows} reduceMotion={reduceMotion} />
      )}
    </div>
  );

  if (variant !== "hero") return board;

  return (
    <div className="relative">
      {/* Decorative second card peeking out behind the real board — plain
          div, not a second live DeparturesBoard, purely for depth per the
          approved mockup. aria-hidden since it carries no content. */}
      <div
        aria-hidden="true"
        className="absolute -right-3 -bottom-3 w-full h-full bg-ink/10 rounded-[20px] rotate-3 hidden sm:block"
      />
      <motion.div
        className="relative -rotate-1 sm:-rotate-2"
        style={{ clipPath: "polygon(0% 0%, 6% 0%, 8% 4%, 92% 4%, 94% 0%, 100% 0%, 100% 96%, 94% 96%, 92% 100%, 8% 100%, 6% 96%, 0% 96%)" }}
      >
        {board}
      </motion.div>
    </div>
  );
}
```

Note: the ticket-notch effect is done with `clipPath` (small triangular notches cut from the top/bottom edges) rather than actual cutout `border-radius` tricks, since that's achievable with zero new dependencies and degrades gracefully (unsupported browsers just show a plain rounded card, no visual break).

- [ ] **Step 2: Verify the default (non-hero) call sites are visually unaffected**

Run: `npm run typecheck && npm run lint`
Expected: 0 errors. Then manually diff by reading `src/app/app/dashboard/page.tsx` and `src/components/layout/AuthShell.tsx` — confirm neither passes `variant`, so both fall through to `variant === "default"` → `return board` with identical markup to before this change (same classes, same `BoardTable` extraction — a pure refactor for the default path, no output change).

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/DeparturesBoard.tsx
git commit -m "feat: add hero variant to DeparturesBoard with layered ticket-card visual"
```

---

### Task 3: Hero section rebuild in `page.tsx`

**Files:**
- Modify: `src/app/page.tsx:106-159` (the `HERO` section)

**Interfaces:**
- Consumes: `FlightPathLabel` (Task 1, no props), `DeparturesBoard` with `variant="hero"` (Task 2), existing `heroRows`/`homepageStats`/`roundedCount` already computed above this section in `page.tsx` — unchanged.
- Produces: no new exports — this is the top-level page component's JSX only.

- [ ] **Step 1: Replace the hero `<section>`**

Replace `src/app/page.tsx` lines 106-159 with:

```tsx
      {/* ---------------- HERO ---------------- */}
      <section className="relative pt-6 sm:pt-14 pb-8 sm:pb-24 max-w-[1320px] mx-auto px-4 sm:px-8 overflow-hidden">
        {/* Ambient animated glow — pure decoration, sits behind everything, never interactive */}
        <div
          aria-hidden="true"
          className="animate-gradient-drift brand-gradient-blob pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[600px] rounded-full opacity-[0.15] blur-3xl"
        />
        {/* Floating decorative accents — subtle, GPU-accelerated transforms only */}
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute top-24 right-[8%] hidden lg:block">
          <div className="w-14 h-14 rounded-2xl border-[1.5px] border-dashed border-gold/40 bg-white/40 backdrop-blur-sm" />
        </div>
        <div aria-hidden="true" className="animate-float-slow-delayed pointer-events-none absolute bottom-10 left-[4%] hidden lg:block">
          <div className="w-10 h-10 rounded-full border-[1.5px] border-dashed border-teal/40 bg-white/40 backdrop-blur-sm" />
        </div>

        <div className="relative grid md:grid-cols-2 gap-8 sm:gap-14 items-center">
          <div>
            <FadeInSection>
              <FlightPathLabel />
            </FadeInSection>
            <FadeInSection delayMs={80}>
              <h1 className="font-display text-[32px] sm:text-[42px] md:text-[56px] lg:text-[64px] leading-[1.1] sm:leading-[1.03] mt-5 mb-5 max-w-[600px] text-ink font-semibold">
                Board your next opportunity.
              </h1>
            </FadeInSection>
            <FadeInSection delayMs={160}>
              <p className="text-[16px] sm:text-[17px] lg:text-[18.5px] text-ink/75 max-w-[500px] mb-8 font-medium">
                NextLevel Hub finds the scholarships, jobs, grants and fellowships that actually match you — then helps you prepare a winning application.
              </p>
            </FadeInSection>
            <FadeInSection delayMs={240}>
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-3.5 mb-8">
                <MotionTap>
                  <Link href="/signup" className="group inline-flex items-center justify-center gap-2 font-semibold text-sm px-[22px] py-3 rounded-xl bg-gold text-ink hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-8px_rgba(240,162,2,0.55)] transition-all duration-300">
                    Get matched — it&apos;s free
                  </Link>
                </MotionTap>
                <MotionTap>
                  <Link href="/opportunities" className="inline-flex items-center justify-center gap-2 font-semibold text-sm px-[22px] py-3 rounded-xl border-[1.5px] border-line-2 text-ink hover:border-ink hover:-translate-y-0.5 transition-all duration-300">
                    Browse opportunities →
                  </Link>
                </MotionTap>
              </div>
            </FadeInSection>
            <FadeInSection delayMs={320}>
              <div className="font-mono text-xs text-ink/75 font-medium">No credit card · 3-minute setup · {roundedCount(homepageStats.totalOpportunities)} opportunities tracked</div>
            </FadeInSection>
          </div>

          <FadeInSection delayMs={200}>
            <DeparturesBoard rows={heroRows} variant="hero" />
          </FadeInSection>
        </div>
      </section>
```

Changes from the previous hero: `FlightPathLabel` replaces the plain mono line, hero top/bottom padding drops to `pt-6`/`pb-8` on mobile (24px/32px at this project's `4px`-base Tailwind scale — `pt-6` = 24px, `pb-8` = 32px) while keeping the existing `sm:pt-14`/`sm:pb-24` desktop values untouched, body paragraph and the "No credit card" microcopy line move from `text-ink/65` (below AA against `paper` at that size) to `text-ink/75 font-medium` for contrast, and `DeparturesBoard` now takes `variant="hero"`.

- [ ] **Step 2: Add the `FlightPathLabel` import**

In `src/app/page.tsx`, add to the import block (after the `MotionTap` import at line 10):

```tsx
import FlightPathLabel from "@/components/ui/FlightPathLabel";
```

- [ ] **Step 3: Verify build**

Run: `npm run typecheck && npm run lint`
Expected: 0 errors, no new warnings.

- [ ] **Step 4: Commit**

```bash
git add src/app/page.tsx
git commit -m "feat: rebuild homepage hero around departures-board hero variant"
```

---

### Task 4: Mobile spacing pass across remaining sections

**Files:**
- Modify: `src/app/page.tsx:161-270` (stat strip through final CTA)

**Interfaces:**
- Consumes: nothing new — Tailwind class edits only, no logic/prop changes.
- Produces: nothing new — no exports change.

- [ ] **Step 1: Tighten section-to-section vertical spacing**

Every section below the hero currently uses `py-16 sm:py-24` / `pb-16 sm:pb-24`. At this project's Tailwind scale, `py-16`/`pb-16` = 64px on mobile — spec wants ~48px. Change each of the following to `py-12 sm:py-24` / `pb-12 sm:pb-24` (48px mobile, desktop untouched):

- Line 174: `<section className="py-16 sm:py-24 max-w-[1320px] mx-auto px-4 sm:px-8">` (How it works) → `py-12 sm:py-24`
- Line 192: `<section className="pb-16 sm:pb-24 max-w-[1320px] mx-auto px-4 sm:px-8">` (Categories) → `pb-12 sm:pb-24`
- Line 215: `<section className="pb-16 sm:pb-24 px-4 sm:px-8">` (AI Co-pilot) → `pb-12 sm:pb-24`
- Line 237: `<section className="px-4 sm:px-8 pb-16 sm:pb-24">` (Learning Hub) → `pb-12 sm:pb-24`
- Line 251: `<section className="pb-16 sm:pb-24">` (Testimonials) → `pb-12 sm:pb-24`
- Line 263: `<section className="pb-16 sm:pb-24 px-4 sm:px-8">` (Final CTA) → `pb-12 sm:pb-24`

- [ ] **Step 2: Reduce the AI Co-pilot panel's fixed mobile padding**

Line 216 currently: `<div className="max-w-[1320px] mx-auto bg-ink rounded-3xl px-6 py-10 sm:px-14 sm:py-16">`. `py-10` (40px) top+bottom on a dark full-bleed panel with 4 stacked-to-1-column feature cards was the DesignMeter-flagged "oversized fixed-height panel" — change to `py-8 sm:py-16` (32px mobile).

- [ ] **Step 3: Verify build and a manual scroll count**

Run: `npm run typecheck && npm run lint`
Expected: 0 errors.

Then start the dev server (`npm run dev`) and, in a 375×812 mobile viewport, confirm the newsletter/final-CTA section is reachable within roughly 5-6 full scroll-screens from the top (per the spec's goal) — count screens by scrolling one viewport-height at a time.

- [ ] **Step 4: Commit**

```bash
git add src/app/page.tsx
git commit -m "fix: tighten mobile section spacing on homepage per DesignMeter audit"
```

---

### Task 5: Typography/contrast pass + copy rewrite

**Files:**
- Modify: `src/app/page.tsx:26-69` (the `gates`/`categories`/`aiFeatures` content arrays) and the sections that render stat/category/testimonial-meta text
- Modify: `src/components/ui/TestimonialCarousel.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: nothing new — content/class edits only. `postcards`/`gates`/`categories`/`aiFeatures` array shapes (`{icon, title, desc}` etc.) are unchanged, only their string values and surrounding class names change.

- [ ] **Step 1: Bump flagged supporting-text sizes/weights/contrast in `page.tsx`**

Stat strip (around line 165-168): `<span className="text-[11.5px] text-ink/65 tracking-wide">{s.label}</span>` → `<span className="text-[11.5px] font-medium text-ink/75 tracking-wide">{s.label}</span>` (weight bumped to medium since it's under 14px, contrast bumped from `/65` to `/75`).

Category card open-count (around line 205): `<span className="font-mono text-xs text-ink/65">` → `<span className="font-mono text-xs font-medium text-ink/75">`.

Gate card description (around line 185): `<p className="text-[13.5px] text-ink/65">{g.desc}</p>` → `<p className="text-[13.5px] text-ink/75">{g.desc}</p>` (already `font-body` default weight `normal` at 13.5px is borderline — bump the whole `gates` section's body copy to `font-medium` too since it's under 14px):
`<p className="text-[13.5px] font-medium text-ink/75">{g.desc}</p>`

AI feature card description (around line 229): `<p className="text-white/55 text-[13.5px]">{f.desc}</p>` → `<p className="text-white/70 text-[13.5px] font-medium">{f.desc}</p>` (white text on `ink` needs a higher opacity floor for AA at this size than the equivalent dark-on-light case).

Learning Hub description (around line 242): `<p className="text-ink/65 text-sm max-w-[480px]">` → `<p className="text-ink/75 text-sm font-medium max-w-[480px]">`.

- [ ] **Step 2: Fix `TestimonialCarousel.tsx` meta text**

Read the file first (`src/components/ui/TestimonialCarousel.tsx`) to find the exact class on the "who/role" meta line, then apply the same treatment: any text under 14px currently below `font-medium` gets bumped to `font-medium`, and any `text-ink/60`-or-lighter (or equivalent low-opacity white-on-dark) gets bumped one step (`/60`→`/75` on light backgrounds, `/50`→`/70` on dark) to clear WCAG AA at that size. Do not change the carousel's structure/props/animation — text treatment only.

- [ ] **Step 3: Rewrite generic-sounding copy in the content arrays**

Replace the `gates` array (`src/app/page.tsx:34-39`) — keep the concrete parts already present (ATS scoring, cover-letter drafting, deadline tracking, interview/offer tracking), sharpen the vaguer clauses:

```tsx
const gates = [
  { num: "GATE 01", title: "Discover", desc: "Matched against your skills, field and location — not a keyword search you run yourself." },
  { num: "GATE 02", title: "Prepare", desc: "Your CV gets an ATS score, section-by-section feedback, and a drafted cover letter." },
  { num: "GATE 03", title: "Apply", desc: "You apply directly on the source site; we track the deadline so it never slips past you." },
  { num: "GATE 04", title: "Arrive", desc: "Interview, offer, acceptance — one status line per application, not five open tabs." },
];
```

Replace the `aiFeatures` array (`src/app/page.tsx:56-61`) — the file already has concrete detail in most entries (ATS score, PDF/DOCX export); tighten the "Resume X-ray" and "Ask your co-pilot" entries which lean more generic:

```tsx
const aiFeatures = [
  { icon: FileText, title: "Resume X-ray", desc: "Upload your CV, get an ATS score out of 100, and rewritten bullet points — in under 15 seconds." },
  { icon: FilePlus, title: "Resume Builder", desc: "No CV yet? Build one from a blank page with AI guidance, no design decisions required." },
  { icon: Mail, title: "Cover letters, drafted", desc: "Paste a job description and get a tailored, editable cover letter — ready to export as PDF or DOCX." },
  { icon: MessageCircle, title: "Ask your co-pilot", desc: "\"Which scholarship fits me?\" \"How do I prepare for this interview?\" — answered against your actual profile, not generic advice." },
];
```

Leave `categories` and `postcards` untouched — `categories` is already terse labels with real counts (no generic-copy problem), and `postcards` is explicitly the copy-voice reference per the spec, not something to rewrite.

- [ ] **Step 4: Verify contrast values against WCAG AA**

For each opacity bump above, compute the effective color against its background and confirm ≥4.5:1 (normal text) or ≥3:1 (large text ≥18.66px bold / ≥24px):
- `ink` `#12203B` at 75% opacity over `paper` `#FAFAF8`: effective color ≈ `#3B4660` on `#FAFAF8` → passes 4.5:1 (verify with a contrast calculator using the flattened RGB — `0.75×#12203B + 0.25×#FAFAF8`).
- `white` at 70% opacity over `ink` `#12203B`: effective ≈ `#CBD0D9` on `#12203B` → passes 4.5:1.

Record the computed pass/fail for each changed line in the commit message or a code comment if any value comes back under threshold — if a computed value fails, bump the opacity further (e.g. `/75`→`/80`) until it passes, don't ship a value that fails the calculation.

- [ ] **Step 5: Run full verification suite**

Run: `npm run lint && npm run typecheck && npm run test`
Expected: 0 lint errors (same pre-existing warning count, no new ones), typecheck clean, all tests passing (this task touches no test-covered logic, so the existing pass count should be unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/app/page.tsx src/components/ui/TestimonialCarousel.tsx
git commit -m "fix: typography contrast and copy pass on homepage per DesignMeter audit"
```

---

### Task 6: Full verification pass

**Files:** none modified — this task only runs checks and, if anything fails, routes back to the relevant earlier task to fix it.

**Interfaces:**
- Consumes: the finished state of Tasks 1-5.
- Produces: nothing — verification only.

- [ ] **Step 1: Run the full CI-parity check**

Run: `npm run lint && npm run typecheck && npm run test`
Expected: 0 lint errors (same pre-existing warning baseline as `git log` shows for prior rounds — check `npm run lint` output count against the last known baseline before this round), typecheck clean, all tests passing.

- [ ] **Step 2: Production build**

Run: `npm run build`
Expected: build succeeds with no new warnings/errors specific to `src/app/page.tsx`, `DeparturesBoard.tsx`, or `FlightPathLabel.tsx`.

- [ ] **Step 3: Manual browser review — desktop**

Start `npm run dev`, open `/` in a desktop-width viewport. Confirm against the approved mockup direction:
- Hero: text column left, layered ticket-card board right, `FlightPathLabel` pill visible above the headline (not the old dark gate banner), single gold accent visible (flight-path dot, "Boarding" status text), no competing gold+teal+dashed-border elements stacked in the same view.
- Board card shows rotation, drop shadow, and the decorative second card peeking out behind it.
- Row order changes after ~4 seconds (the interval-driven reorder) without a jarring layout jump.
- Rest of the page (stats, gates, categories, AI co-pilot, testimonials, final CTA) renders with the tightened spacing and no visual regressions.

- [ ] **Step 4: Manual browser review — mobile viewport (375×812)**

Resize/emulate to 375×812 (matching the audit's mobile test size — note prior rounds found this environment's browser-resize tool doesn't always change actual rendering, so use a real device-emulation mode or an actual narrow browser window, not just a resize call). Confirm:
- Hero top padding reads as ~24px, bottom as ~32px (not the old oversized gap).
- No fixed-height panel (especially the AI Co-pilot dark card) creates dead empty space before its content.
- Scrolling from the top, the testimonials/newsletter section is reachable within roughly 5-6 full mobile scroll-screens.
- All text is legible at native size — no supporting text reads as too thin/small (the specific DesignMeter complaint).
- `useReducedMotion` path: enable the OS/browser "reduce motion" preference, reload, confirm the hero board renders in its final state immediately with no row-reorder interval firing and no rotate/parallax motion.

- [ ] **Step 5: Re-check against the DesignMeter audit criteria**

Without re-running the live scan (no API access from this environment), eyeball the same three flagged categories from the original 49/100 report against the rebuilt page: Typography (was 39/100 — supporting text should now read clearly at a glance), Responsiveness (was flagged for oversized mobile spacing — confirmed fixed in Step 4), Friction Points/Accessibility (cramped mobile controls — confirm hero CTA buttons and nav remain full-width-tappable at 375px width, unaffected by this round's changes since `MotionTap`/button markup wasn't touched). Note in the handoff whether the user wants an actual re-scan run.

- [ ] **Step 6: Update handoff.md**

Add a new "Round 17 complete" entry to `handoff.md` (project root) summarizing: hero rebuild shipped, mobile spacing/typography fixes shipped, copy pass shipped, verification results (lint/typecheck/test/build status, manual review findings), and whether this was committed/pushed to `dev` yet. Follow the existing handoff.md format (most-recent-round-first, see the file's own history for the pattern).

- [ ] **Step 7: Final commit (handoff only, if not folded into Step 6's git state already)**

```bash
git add handoff.md
git commit -m "docs: update handoff.md with Round 17 homepage redesign summary"
```

---

## Self-Review Notes

- **Spec coverage:** Hero rebuild (Task 3), `DeparturesBoard` `variant="hero"` with notch/rotation/shadow/second-card/row-reorder/reduced-motion (Task 2), `FlightPathLabel` pill (Task 1), mobile spacing 48px/24px/32px targets + fixed-height panel fix (Task 4), typography scale + WCAG AA contrast (Task 5 Steps 1-4), copy pass on `gates`/`aiFeatures` keeping `postcards` as the voice reference and `categories` untouched (Task 5 Step 3), stats/category/AI-features/gates/testimonials sections keeping component boundaries with only styling+copy changes (Tasks 4-5, no structural rebuild), verification steps matching the spec's exact list — lint/typecheck/test, manual visual review against mockup, mobile-viewport check, DesignMeter re-check (Task 6). All spec sections have a corresponding task.
- **Placeholder scan:** no TBD/TODO/"add appropriate" language — every step has literal code or exact values (hex-level contrast math, exact Tailwind classes, exact copy strings).
- **Type consistency:** `Row` type unchanged across `DeparturesBoard.tsx`; `variant?: "default" | "hero"` is the only new prop, used identically in Task 2's definition and Task 3's call site; `FlightPathLabel` takes no props in both its definition (Task 1) and its usage (Task 3).
