# Mobile Responsiveness Audit — 2026-08-11

Audit only, no fixes applied. Scope: `src/app/admin/(dashboard)/*`, `src/app/app/*`,
`src/app/recruiter/(dashboard)/*`, shared shell components. Findings are grouped by zone,
prioritized High/Medium/Low, each with file path (+ line where useful), the specific
Tailwind issue, and a concrete suggested class change.

Good news first: most data tables in this codebase already wrap `<table>` in
`overflow-x-auto` (users, admins, audit-log, opportunities, payments, reports,
session-replays, user-activity, ops recent-checks, recruiter analytics) — that pattern is
consistently applied and does not need fixing.

---

## 1. Admin Ops Dashboard — flagged by user

`src/app/admin/(dashboard)/ops/page.tsx`

This page is the worst offender for "too long on mobile" because nearly every section
collapses to a single column below the `sm`/`md` breakpoint, turning a page that's already
data-dense into a very long single-file scroll.

- **HIGH — line 226**: `<div className="grid sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4">`
  (7-Day Uptime target cards). Below `sm` (< 640px) this is 1 column. Each item is compact
  (label, big percentage, small "N checks" line, tiny signal-strip) — there's no reason it
  needs the full row width on a phone. With more than 2-3 targets this card alone can push
  the page hundreds of px longer than necessary.
  **Fix**: `grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-4` (drop to
  `gap-x-4` on mobile so two narrow columns don't feel cramped).

- **HIGH — line 244**: `<div className="grid md:grid-cols-2 gap-5 mb-8">` wrapping the
  "Connections" status list and "Errors by page/route" list. This is exactly the pattern
  the user described: two containers that render one full-width column each, stacked,
  instead of side-by-side, on every screen under `md` (768px). Both panels are narrow
  enough content (label + short badge) that they could sit side-by-side much earlier.
  **Fix**: `grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8` — moves the 2-column split down to
  the `sm` breakpoint (640px) instead of `md` (768px), which covers most phones in
  landscape and all small tablets, and meaningfully shortens the page on anything but the
  narrowest portrait phones.

- **MEDIUM — line 326**: `<div className="grid sm:grid-cols-2 gap-4 mb-8">` (Locked
  accounts / Rate-limit hits `StatCard`s). Same pattern as the dashboard overview page —
  two small stat tiles forced into a single column on phones for no layout reason.
  **Fix**: `grid grid-cols-2 gap-4 mb-8` (StatCard content is short enough to always be
  2-up, same as the top stats row at line 206 which already does this correctly).

- **LOW — line 367**: `summary` row for individual error entries already handles this well
  (`flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1`) — no action needed,
  called out only as the "do it like this" reference pattern for the fixes above.

- **LOW — line 21/25/230**: `w-[3px]` / `w-[5px]` fixed-pixel decorative dots/bars in
  `SignalStrip` and uptime target markers. Not a responsiveness bug (they're meant to stay
  tiny), no fix needed.

## 2. Admin Overview Dashboard

`src/app/admin/(dashboard)/page.tsx`

- **MEDIUM — line 59**: `<div className="grid sm:grid-cols-2 gap-3">` ("Needs Your
  Attention" list). Same single-column-on-mobile issue as ops — each item is a short
  label + number pill, well suited to 2 columns even on a phone.
  **Fix**: `grid grid-cols-2 gap-3` (or keep `sm:` but drop the breakpoint to none, since
  content width doesn't need it).
- Line 70 stats grid (`grid grid-cols-2 md:grid-cols-4`) is already correct — reference
  pattern, no fix needed.

## 3. Admin — other pages

- `src/app/admin/(dashboard)/team-chat/tasks/TaskDetailPanel.tsx:94` —
  `<div className="grid grid-cols-2 gap-3 text-xs">` — fixed 2-column with no mobile
  override. If this panel is opened at very narrow widths (in-app panel inside team chat,
  not necessarily full viewport) confirm the two columns don't truncate metadata labels;
  if it does, add `grid-cols-1 sm:grid-cols-2`. Flagged as **LOW** pending visual check —
  the panel is usually a fixed-width side panel, not full page width.
- `src/app/admin/(dashboard)/team-chat/ChannelView.tsx:342` —
  `<span className="truncate max-w-[220px]">{a.filename}</span>` for attachment filenames.
  Fixed px max-width is fine (truncates with ellipsis by design), **LOW**, no fix needed.
- `src/app/admin/(dashboard)/settings/MaintenanceToggle.tsx:50` —
  `<div className="bg-white border border-line rounded-2xl p-6 max-w-[640px]">` — fixed
  max-width without `w-full`, could clip padding awkwardly on very narrow viewports if the
  parent doesn't already constrain width. **LOW** — verify parent container; if unconstrained
  add `w-full max-w-[640px]`.
- Tables in `users/page.tsx`, `AdminAccountsClient.tsx`, `audit-log/page.tsx`,
  `opportunities/page.tsx`, `payments/page.tsx`, `reports/page.tsx`,
  `session-replays/page.tsx`, `user-activity/page.tsx` — all already correctly wrapped in
  `overflow-x-auto`. No action needed, but note none of them additionally hide low-priority
  columns at small breakpoints (e.g. `hidden sm:table-cell` on a "when" or secondary column)
  — that's a **LOW/nice-to-have** UX improvement (scroll-to-see vs. hide-the-noise), not a
  correctness bug, since the horizontal scroll container already prevents page overflow.

## 4. Customer App (`src/app/app/*`)

- **MEDIUM — `src/app/app/upgrade/SubscribeButton.tsx:43`** and
  **`src/app/app/upgrade/PaymentPanel.tsx:133`** — `<div className="grid grid-cols-3 gap-2 mb-6">`
  (pricing tier picker) has no mobile fallback; 3 equal columns on a narrow phone (~375px)
  leaves each tier column ~110px wide including padding/gap, which is tight for
  price + plan name + any "save X%" badge.
  **Fix**: `grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-2 mb-6` or, simpler,
  `grid grid-cols-3 gap-1.5 sm:gap-2` (keep 3-up but tighten gap/padding/font-size at the
  narrowest breakpoint) depending on how much copy each tile carries — recommend visually
  checking actual copy length before deciding stack-vs-shrink.
- **MEDIUM — `src/app/app/interviews/page.tsx:74`** —
  `<div className="grid grid-cols-3 gap-3 mt-6 mb-8">` stat row, same fixed-3-column
  concern as above; verify against `StatCard`'s min content width — if it matches the
  pattern already proven safe elsewhere (`grid-cols-2 md:grid-cols-4`), prefer that instead
  of fixed 3-up.
- **LOW — `src/app/app/opportunities/[id]/page.tsx:71`** —
  `grid grid-cols-2 md:grid-cols-4` is already the safe pattern; no fix needed.
- **LOW — `src/app/app/resume/build/page.tsx:252/292/326`** —
  `max-w-[680px] min-h-[880px]` resume preview panes. This is intentional (mimics a
  printable page), and the ancestor scroll container should be checked to ensure it's
  `overflow-x-auto`'d rather than causing page-level horizontal scroll on phones narrower
  than 680px. **Verify**: confirm the wrapping container around each preview has
  `overflow-x-auto` or the preview scales down (e.g. `scale-` transform) on mobile —
  if neither, this is a real horizontal-overflow bug, not just a fixed-width curiosity.
- **LOW — `src/app/app/applications/ApplicationBoard.tsx:50`** and
  **`src/app/recruiter/(dashboard)/applicants/[opportunityId]/KanbanBoard.tsx:90`** —
  Kanban-style `flex-shrink-0 w-[280px]`/`w-[320px]` columns inside an
  `overflow-x-auto` flex row. This is the correct, intentional pattern for a horizontally
  scrolling kanban board on mobile — no fix needed, flagged only so it isn't mistaken for
  an oversight during a fix pass.
- **LOW — `src/app/app/coach/page.tsx:68`** —
  `max-w-[760px] mx-auto flex flex-col h-[calc(100vh-140px)]` — the `140px` offset is a
  fixed value; if the mobile header/nav height differs from desktop this could either
  clip the chat input or leave excess empty space. **Verify** against the actual mobile
  shell header height; if it differs, replace with a CSS custom property or
  `h-[calc(100dvh-var(--mobile-header-h))]`-style approach instead of a single hardcoded
  constant shared across breakpoints.

## 5. Recruiter Dashboard (`src/app/recruiter/(dashboard)/*`)

- **MEDIUM — `src/app/recruiter/(dashboard)/post-job/page.tsx:158`** and **`:244`** —
  `<div className="grid grid-cols-2 gap-3">` (job posting form field pairs, e.g.
  salary-min/salary-max or location/type) with no mobile stacking. Form label + input at
  half-width on a 375px phone is workable but tight for longer labels/placeholder text —
  worth a visual check; if labels wrap awkwardly, **Fix**: `grid grid-cols-1 sm:grid-cols-2 gap-3`.
- **MEDIUM — `src/app/recruiter/(dashboard)/post-job/page.tsx:165`** —
  `grid grid-cols-2 sm:grid-cols-4 gap-2` — already improves at `sm`, but starts at 2
  columns on the smallest phones; confirm the 4 fields at this row (likely
  workType/experience/etc. pills) aren't truncating at 2-up on a 320-375px screen.
- **MEDIUM — `src/app/recruiter/verify-company/VerifyCompanyForm.tsx:96`** and **`:101`** —
  same `grid grid-cols-2 gap-3` fixed pairing with no mobile override, same recommended
  fix as post-job form fields above.
- **LOW — `src/app/recruiter/(dashboard)/dashboard/page.tsx:57`** —
  `grid grid-cols-3 gap-3 sm:gap-6` — already 3-up at all sizes with only gap changing;
  likely fine for 3 short stat numbers (verify against actual stat label lengths, similar
  to the interviews page item above).
- Recruiter analytics table (`analytics/page.tsx:76-77`) already has the correct
  `overflow-x-auto` wrapper — no fix needed.
- `CandidateSearch.tsx:89` (`grid sm:grid-cols-3`) and `listings/page.tsx:40`
  (`grid sm:grid-cols-3`) both collapse to 1 column below `sm` — **LOW**, likely acceptable
  since these are filter/summary rows with longer text content that benefits from full
  width on the smallest phones, but worth a quick visual check against the ops-dashboard
  pattern above (short-content grids can safely go 2-up on mobile; longer-content ones
  often shouldn't).

## 6. Shared Shell / Layout

`src/components/layout/AdminShellClient.tsx` — not deeply reviewed line-by-line in this
pass; flagged for a **follow-up check**: confirm the sidebar nav collapses to a
drawer/hamburger (not just a narrowed fixed-width column) below `md`, and that the
panel-wide unread-badge polling UI (per CLAUDE.md) doesn't rely on a fixed-width sidebar
assumption that would push main content off-screen on narrow viewports. This file wasn't
grep-matched for the fixed-width/grid-cols patterns above, so it may already handle this
correctly — worth a manual/visual pass rather than a static-analysis one.

---

## Priority Summary

| Priority | Count | Representative issue |
|---|---|---|
| High | 2 | Ops dashboard Connections/Errors panel (`ops/page.tsx:244`) and Uptime targets grid (`ops/page.tsx:226`) both collapse to 1 column below `md`/`sm`, directly matching the user's complaint |
| Medium | 7 | Various `grid-cols-2`/`grid-cols-3` form and stat grids across recruiter post-job, verify-company, admin overview "Needs Attention", app upgrade pricing tiles, and app interviews stats — none stack or shrink for the narrowest phones |
| Low / Verify | 8 | Fixed-px widths and calc() heights that are likely intentional (kanban columns, resume preview panes, chat bubbles) but worth a visual confirmation pass; already-correct patterns flagged for reference only |

**User-flagged item confirmed**: `src/app/admin/(dashboard)/ops/page.tsx` lines 226 and 244
are the concrete instances of "containers too long on mobile... could be two columns
instead of one column" — both currently use `sm:grid-cols-*`/`md:grid-cols-*` with no
`grid-cols-2` base class, so they render as a single long column on any phone-width
viewport. These are the two highest-value fixes for that specific complaint.
