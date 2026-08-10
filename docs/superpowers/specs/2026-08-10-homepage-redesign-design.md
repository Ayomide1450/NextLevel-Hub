# Homepage Redesign — Design Spec

**Date:** 2026-08-10
**Status:** Approved direction, spec for review
**Scope:** `src/app/page.tsx` and the components it renders (hero, stats bar, category
grid, AI features, gates, testimonials, newsletter CTA). This is the first of several
page redesigns — later passes (pricing, opportunities, about, etc.) get their own specs
once this one ships and the reusable system it produces is validated.

## Background

A DesignMeter audit (49/100 overall: UI 43, UX 55) flagged two clusters of real issues
on the current homepage:

1. **Mobile responsiveness** — first screen crowded on narrow viewports, several
   sections excessively tall with dead space before reaching proof/sign-up content.
2. **Typography/contrast** — small supporting text and thin labels score 39/100,
   flagged as the single highest-impact issue (est. 50–65% cognitive-load cost).

Separately, the user wants the homepage to read as less generic/templated and less
"AI-written" in its copy, while keeping the site's existing boarding-pass / departures-
board motif rather than replacing it with a neutral template look.

Both goals are addressed by the same redesign pass rather than as two separate patches,
since fixing spacing/typography in isolation would just get redone once the visual
system changes.

## Direction (approved via visual companion mockup)

Keep the airport/boarding-pass motif, refine it toward more editorial restraint:

- **Flight-path label** replaces the loud dark mono banner: a slim rounded pill
  (`DISCOVER → PREPARE → APPLY → ARRIVE`), one line, on the light background instead of
  a dark panel.
- **Departures board becomes the actual hero visual** — not a smaller element lower on
  the page. Presented as a layered ticket card: white card, subtle rotation, drop
  shadow, ticket-stub notch cutouts on the left/right edges, a second card peeking out
  behind it for depth.
- **One accent color per moment** — gold used sparingly for emphasis (status text,
  the flight-path dot), not gold+teal+dashed-borders competing on screen at once. Teal
  stays reserved for "Open" status and secondary accents elsewhere on the page.
- **Warm neutral base** (`paper`/`muted` tokens, already defined) instead of a dark
  hero panel — the dark `ink` treatment is reserved for the board card itself, giving
  it visual weight as the focal object instead of the whole hero.
- **Large serif display headline** (`font-display`) at increased scale, keeping the
  strongest existing line ("Your next opportunity is already boarding") — the audit's
  typography complaint is about *body/label* text being thin and small, not the
  headline, so the fix is calibrating the *supporting* type scale up, not changing the
  headline's identity.

## What changes, section by section

### Hero (`page.tsx` hero `<section>`, `DeparturesBoard.tsx`)
- Rebuild the hero layout: text column + layered board-card visual, per the approved
  mockup, replacing the current stacked dark-panel-then-board layout.
- `DeparturesBoard` gets a `variant="hero"` presentational mode: ticket-notch corner
  cutouts, rotation, drop shadow, second card layered behind (a plain decorative div,
  not a second live board). Existing `variant` (implicit default) stays unchanged for
  any other place `DeparturesBoard` is used.
- New small `FlightPathLabel` component (or inline in hero) replaces the current gate
  banner markup — single pill, not the 4-gate wall of text.
- Motion (framer-motion, already a dependency): board rows continue their existing
  stagger-in animation; add a slow layout-animated row swap on an interval (rows
  reorder/update like a live board) gated behind `useReducedMotion` exactly as
  `DeparturesBoard` already does for its entrance animation. Hero board parallaxes
  slightly slower than the text column on scroll (framer-motion `useScroll` +
  `useTransform`), also disabled under reduced motion.

### Mobile spacing (site-wide within this page, all sections)
- Fix the DesignMeter-flagged oversized mobile gaps: audit every section's mobile
  padding/margins in `page.tsx` and tighten to the fix values already scoped from the
  audit report:
  - Section-to-section spacing: ~48px on mobile (was noticeably larger)
  - Hero top padding: 24px, bottom padding: 32px on mobile
  - Any fixed-height decorative panel (e.g. dark feature card) that forces a tall empty
    mobile block: reduce `min-height` so content determines height instead of a
    desktop-sized fixed value bleeding into mobile.
- Goal: testimonials and the sign-up/newsletter CTA should be reachable within roughly
  the first 5–6 mobile scroll-screens, not buried under empty space.

### Typography scale (global impact, but scoped to this page's usage for now)
- Increase the minimum size/weight for supporting text and labels that the audit
  flagged as too thin/small to read comfortably (category card labels, stat captions,
  testimonial meta text, footer-adjacent CTA copy). Exact scale to be finalized during
  implementation against the existing Tailwind type scale — no new font sizes invented,
  just moving flagged instances up a step and confirming weight isn't below `medium`
  for anything under 14px.
- Color contrast: any text currently using a light/faded tone against `paper`/`muted`
  backgrounds gets re-checked against WCAG AA and darkened where it fails — ties into
  the same audit finding (color contrast scored "Fair", 20–35% impact).

### Stats bar, category grid, AI features, gates, testimonials
- No structural rebuild — these sections keep their current component boundaries
  (`Stagger`/`StaggerItem`, `TestimonialCarousel`, category cards) but get:
  - The typography/contrast pass above applied.
  - A copy pass (see below) so headings/blurbs don't read as generic AI copy.
  - Spacing brought in line with the new tighter mobile rhythm.

### Copy pass (anti-"AI-sounding" text)
- Rewrite section headings and short blurbs (`aiFeatures`, `gates`, category names,
  stat labels) that currently read as generic AI-website copy — pattern to avoid:
  vague benefit statements with no concrete detail ("AI matches opportunities to your
  profile" → keep specifics like "ATS score", "ready to export as PDF/DOCX" that the
  copy already sometimes has, and extend that concreteness everywhere it's currently
  missing).
- Testimonials (`postcards`) already read as specific and human (named person, named
  outcome, named institution) — keep that pattern as the copy voice reference for the
  rest of the page rather than rewriting them.
- No claims invented — copy changes are phrasing/specificity only, not new features or
  numbers not already backed by `computeHomepageStats`/real data.

## Non-goals for this pass

- Other pages (pricing, opportunities, about, careers, for-recruiters, etc.) — separate
  specs once this one ships.
- No new dependencies — framer-motion is already installed and used throughout; no new
  animation/plugin library needed for what's described above.
- No backend/data changes — `computeHomepageStats`, `getOrSetCache`, and the Prisma
  query in `page.tsx` are untouched.
- No design-token overhaul — reuse the existing `gold`/`teal`/`ink`/`paper`/`muted`
  palette and `display`/`body`/`mono` font stack rather than introducing a new palette.

## Implementation approach

Execution will lean on the project's installed design-review skills
(`impeccable` for UI critique/polish passes, `frontend-design:frontend-design` for
distinctive/anti-template visual judgment) as part of the build and self-review loop,
rather than as separate deliverables — they inform *how* the plan gets executed and
reviewed, not additional spec content.

## Verification

- Manual visual review against the approved mockup direction (hero especially).
- Re-run the DesignMeter scan (or at minimum eyeball the same criteria: mobile
  spacing, typography contrast, first-screen clarity) after implementation to confirm
  the flagged issues are resolved.
- `npm run lint && npm run typecheck && npm run test` must pass (CI parity, per repo
  convention).
- Manual mobile-viewport check (375×812, matching the audit's mobile test size) for the
  hero and at least one full scroll-through of the page.
