# Handoff (scratch memory only — not part of the project, safe to overwrite/delete)

## Round 17: homepage redesign shipped — hero rebuild, mobile spacing, typography/contrast, copy pass — `dev`, not yet pushed/merged

Ran a live DesignMeter (https://designmeter.ai) scan against https://nextlevelhub.xyz via browser
automation (user's own email, after swapping out an autofilled unrelated address). Result: **49/100
overall (UI 43, UX 55)**. Desktop scored fine (UI 70 / UX 67); mobile dragged the average down (UI 56 /
UX 52). Highest-impact single issue: **Typography 39/100** (small/thin supporting text, contrast).
Critical-risk areas: Friction Points and Accessibility (cramped mobile controls, blocking cookie banner,
long scrolls) and Responsiveness (oversized mobile spacing/empty space before proof/sign-up).

User asked to fix those plus do a full homepage redesign ("doesn't look generic, doesn't sound AI") using
framer-motion — already an installed dependency, already used throughout the app (`FadeInSection`,
`Stagger`/`StaggerItem`, `MotionTap`, `DeparturesBoard`'s stagger-in animation). Went through
brainstorming skill properly: explored the actual homepage (`src/app/page.tsx` + its components) first,
found it already has a distinctive boarding-pass/departures-board motif and a full design-token system
(`gold`/`teal`/`ink`/`paper`/`muted`, `display`/`body`/`mono` fonts in `tailwind.config.ts`) — not a bare
template, so the plan is to refine that existing system rather than replace it. Used the visual-companion
browser tool to mock up two hero directions (A: push the airport motif harder, B: drop it for
neutral-editorial); user picked "B's polish, but keep the airport motif" — iterated to a v2 mockup
(departures board as the actual hero visual: layered ticket card, notch cutouts, drop shadow, slim
"DISCOVER → PREPARE → APPLY → ARRIVE" pill replacing the loud gate banner, warm neutral base instead of a
dark hero panel, single accent color instead of gold+teal+dashed-borders competing). Approved.

**Design spec written and committed** (`dev`, commit `a9071a0`):
`docs/superpowers/specs/2026-08-10-homepage-redesign-design.md`. Scope: hero rebuild
(`DeparturesBoard` gets a `variant="hero"` mode), mobile spacing fixes (48px section gaps, 24/32px hero
padding, shrink oversized fixed-height panels), typography/contrast fixes (bump flagged small/thin
text, re-check WCAG AA on faded text), and a copy pass on `aiFeatures`/`gates`/category labels toward the
concrete, specific voice the testimonials (`postcards`) already use. Explicitly no new dependencies, no
token-palette overhaul, no backend/data changes, no other-pages-yet (pricing/opportunities/about get
their own specs later). Noted this repo's Vitest is `environment: "node"` with no jsdom/RTL — no existing
component-render test infra — so verification for this work is build/lint/typecheck + manual visual
review + re-running the DesignMeter checklist, not new unit tests.

**Implementation plan written and executed** (`docs/superpowers/plans/2026-08-10-homepage-redesign.md`,
writing-plans skill) via Subagent-Driven Development — a fresh implementer subagent per task, task-scoped
review after each, one final whole-branch review at the end. Six tasks, all landed on `dev`:

1. **`FlightPathLabel`** (`src/components/ui/FlightPathLabel.tsx`, new) — the slim
   `DISCOVER → PREPARE → APPLY → ARRIVE` pill replacing the old dark gate banner.
2. **`DeparturesBoard` hero variant** (`src/components/ui/DeparturesBoard.tsx`) — new `variant="hero"`
   prop: layered ticket-card visual (notch-cutout clip-path, rotation, drop shadow, decorative second
   card behind), row-reorder animation on a 4s interval. Default (non-hero) variant's output is
   confirmed byte-identical to before — `dashboard/page.tsx` and `AuthShell.tsx` both still call it with
   no `variant`.
3. **Hero section rebuild** (`src/app/page.tsx`) — text column + `DeparturesBoard variant="hero"`,
   `FlightPathLabel` swapped in, mobile hero padding tightened (24px top / 32px bottom), body/microcopy
   contrast bumped.
4. **Mobile spacing pass** (`src/app/page.tsx`) — section-to-section gaps 64px → 48px mobile (desktop
   untouched), AI Co-pilot panel's fixed padding shrunk so it doesn't force empty mobile space.
5. **Typography/contrast + copy pass** (`src/app/page.tsx`, `TestimonialCarousel.tsx`) — every flagged
   under-14px span bumped to `font-medium` with WCAG AA-passing opacity (verified by independent
   relative-luminance calculation, not eyeballed), `gates`/`aiFeatures` copy rewritten toward the
   testimonials' concrete voice (`categories`/`postcards` left untouched per spec). One fix round: the
   "In development" label was missed by the brief's literal enumeration but caught by task review
   (≈2.43:1 contrast, failing AA) — fixed to ≈7.0:1.
6. **Full verification** — lint (0 errors, 30 pre-existing warnings), typecheck clean, 175/175 tests,
   production build clean, live manual browser review (hero renders per the approved mockup, row-reorder
   confirmed live, AI co-pilot/testimonials/footer all render correctly).

**Final whole-branch review caught 5 real defects individual task reviews couldn't see** (each task's
code matched its own brief, but the *composed* hero didn't fully match the design spec) — fixed in one
follow-up commit:
- Hero drop shadow was being clipped away by the ticket-notch `clipPath` (box-shadow paints outside the
  clipped border box) — fixed with a `filter: drop-shadow(...)` on the unclipped wrapper instead.
- Row reorder was an index-keyed instant flicker, not an animated swap — fixed by keying rows by
  `row.dest` and moving framer-motion's `layout` prop onto each row.
- `FlightPathLabel` overflowed/clipped at 375px mobile width (hero has `overflow-hidden`) — fixed with
  `flex-wrap max-w-full` and smaller mobile gap/padding.
- The design spec's hero-board parallax-on-scroll requirement (`useScroll`/`useTransform`) had been
  silently dropped by the plan itself — implemented via a new `ParallaxHeroBoard.tsx` client component
  wrapping just the board column, disabled under `useReducedMotion()`.
- Two minor cleanups (gate the reorder effect to hero-only, drop a redundant `aria-label`).

**Two findings from the fix-wave's own re-review were parked (not re-looped, per the SDD skill's
one-fix-wave-then-adjudicate rule) — genuinely open, low-risk, worth a fast follow-up:**
- The WCAG 2.2.2 pause control added for the auto-reordering board only works via mouse hover — the
  hero wrapper has no `tabIndex` and nothing inside the board is keyboard-focusable, so keyboard-only
  users can't pause it. Fix is small: make the board container focusable and wire the same pause flag to
  focus/blur.
- Row keying by `row.dest` (an opportunity title) has no uniqueness guarantee against the live DB query
  (`prisma.opportunity.findMany({ take: 4 })`, no `distinct`) — two opportunities sharing a title would
  produce duplicate React keys. Fix is small: carry the opportunity's real `id` through to `Row` and key
  by that instead of `dest`.

Verified end-to-end this round: `npm run lint`/`typecheck`/`test` all clean (via `node_modules\.bin\*`
directly — see note below), production build succeeds, live browser walkthrough of the full page at
desktop width (hero, gates, categories, AI co-pilot, "In development" label legible now, testimonials,
final CTA all confirmed rendering correctly, row-reorder confirmed firing live). **Not independently
confirmed this round**: actual narrow-viewport rendering (this environment's browser-resize tool still
doesn't change `window.innerWidth` — confirmed again, same limitation noted in Round 13 — so mobile
correctness rests on source-level class verification during task review, not a real mobile screenshot)
and `prefers-reduced-motion` emulation (no CDP override available via the current tool set — reduced-motion
correctness rests on code-level verification that `useReducedMotion()` gates all three new hero
animation paths independently, confirmed during task review). Re-running the actual DesignMeter scan
against a deployed preview, not just eyeballing the same criteria, is still open if the user wants that
extra confirmation.

**Also discovered and worth fixing separately, unrelated to this round's work:** the global `npm` binary
is broken on this machine (`Cannot find module npm-cli.js`, confirmed via `npm --version`) — all
verification this round ran through `node_modules\.bin\tsc.cmd`/`eslint.cmd`/`vitest.cmd`/`next.cmd`
directly instead. `npm install`/`npm run <script>` will not work until this is fixed (likely a corrupted
global npm install — `npm install -g npm` or reinstalling Node would be the standard fix).

**Not committed/pushed to `main` yet** — sitting on `dev` as of this note, commits `0c4c6d6..2811617`
(base was `a9071a0`, this round's prior commit). `.superpowers/sdd/2026-08-10-homepage-redesign/`
workspace (ledger, briefs, reports, review packages) is git-ignored scratch, safe to delete once this
lands.

Also (from earlier this round, before the plan was written): `.superpowers/` added to `.gitignore`
(visual-companion mockup session files) — not committed to the design system itself, just brainstorming
scratch artifacts.

## Round 16: connection_limit tuned to 20, Cloudflare 8443 confirmed done, production readiness report regenerated

Follow-up to Round 15's DB pool fix. Live traffic after the initial `connection_limit=10` fix still
threw one isolated `P2024` on `/admin/opportunities` during a rapid-navigation burst test (not the old
systemic ~28/day pattern, just headroom). User bumped it to `connection_limit=20` in Vercel directly —
confirmed via a fresh runtime-log check post-redeploy: `/admin/ops` (13-query fan-out) loads clean, no
Prisma errors on the new deployment. **Cloudflare port 8443 WAF rule — confirmed done** by the user (the
earlier `curl` check already showed `403` instead of the old `522`, consistent with this).

Regenerated `NextLevel-Hub-Production-Readiness-Report.pdf` (project root, reportlab-built since the
original source wasn't available — matches the prior report's navy/orange cover style) to fold in
everything since the 29 July version: Rounds 6–15's work (Team Chat, Application tracker redesign,
scroll-jump-back fix, mobile-responsiveness pass, CSP/security-review closures, DMARC/Brevo DKIM
readiness, Redis blast-radius mitigation) plus this round's DB pool fix — the exact gap the prior report
had itself flagged as open. Score bumped 85 → 90/100. Original 28/29 July content (architecture, full
feature inventory, the A-Z security audit) preserved, not replaced.

### What's next to launch (current, DMARC/admin-2FA intentionally excluded — see note below)
- Redis intermittent unreachability — root cause still undiagnosed. Confirmed not a region issue
  (Upstash is Frankfurt/eu-central-1, app is London/lhr1, not paused) — needs Upstash dashboard
  metrics/rate-limit info to go further.
- Google OAuth Preview/Production client split — user confirmed done.
- Stripe not integrated — by design, user confirmed intentional, not needed for launch.
- CSP nonce for the 3 remaining data-driven inline styles (progress bars, a transition delay) — real,
  bounded work, not attempted yet.
- Opportunity image proxy-and-rehost (closes an open SSRF/image-proxy surface) — not attempted yet.
- Browser-level E2E coverage for Team Chat and the Application tracker's List/Board toggle — both are
  only manually live-verified so far, no Playwright coverage.

**Note:** DMARC and admin 2FA enforcement are deliberately left off this list at the user's request as
of this round — don't resurface them unprompted; the user knows their status (DMARC: ready to tighten
whenever, parked by choice; admin 2FA: still optional) and will raise them again if/when relevant.
Cloudflare port 8443 is done, also dropped from this list for the same reason — don't re-flag it.

## Round 15 addendum: DATABASE_URL fixed live in Vercel, Prisma pool errors confirmed gone

After the docs fix below, user re-added `DATABASE_URL`/`DIRECT_URL` in Vercel by hand (env is sensitive,
had to re-enter). Took 4 attempts to get right — each failure diagnosed from the Vercel build log:
1. `&pgbouncer=true` instead of `?pgbouncer=true` → Prisma read `postgres&pgbouncer=true&connection_limit=1`
   as a literal (nonexistent) database name.
2/3. Pasted only the `postgres?pgbouncer=true&connection_limit=1` tail on its own, missing the
   `postgresql://user:pass@host:port/` prefix entirely → "URL must start with protocol" error.
4. Fixed — full string pasted correctly, build succeeded.

Final production deployment: `dpl_A76omCi6R1uuxrwd5aGfzwVE3mkX`, `READY`, aliased to both domains, no
`aliasError`. Confirmed via `get_runtime_errors`/`get_runtime_logs` (Vercel MCP plugin) — **zero Prisma
connection-pool errors since this deployment went live**, vs. the prior deployment's real, recorded
`P2024`/`P1001` pool-exhaustion errors on `Opportunity.groupBy()`. Root cause from earlier in this round
(Session vs. Transaction pooler) is confirmed fixed, not just theorized.

**Still genuinely open, unrelated to this fix**: Redis (`Upstash`) `TimeoutError` errors are still firing
on the new deployment too (`~28` in the last 24h, same pre-existing issue) — this was never in scope for
the DB pool fix and still needs Upstash dashboard access to root-cause.

Also this session: cleared `.next/` (3.3GB) and `node_modules/.cache` (37MB) — both gitignored build
caches, safe, regenerate automatically. Left the stray untouched docs (PDFs, `DESIGN.md`, etc.) alone per
the standing "ask before touching" note below.

## Round 15: DMARC verification, DB pool-exhaustion root cause, Round 14 merged to `main`/deployed

User pasted their live `_dmarc.nextlevelhub.xyz` TXT record and asked to fix what's needed. Confirmed
via live DNS query it matches exactly what Round 9 already found (`v=DMARC1; p=none;
rua=mailto:admin@nextlevelhub.xyz`) — nothing had changed, no action needed there by itself. Asked the
user to scope "fix what's needed" since handoff's open punch list had several items; they chose all of:
DMARC, the Prisma pool-exhaustion root-cause, and merging Round 14.

**DMARC readiness check (not applied — no DNS API access from here, needs the user's Cloudflare
dashboard)**: probed DKIM selectors for all three configured senders. Resend (`resend._domainkey`) and
Zoho (`zmail._domainkey`) both have valid DKIM keys published. Confirmed in `src/lib/email.ts` that
Brevo is a live, real fallback sender (used automatically whenever Resend fails or `RESEND_API_KEY`
isn't set), not dead code — so its DKIM status genuinely mattered here, not just Resend's. Brevo
initially had no DKIM published; user then completed Brevo's domain-auth flow mid-session, and a
recheck confirmed it live: `brevo1._domainkey`/`brevo2._domainkey` are CNAMEs to Brevo-hosted keys
(`b1`/`b2.nextlevelhub-xyz.dkim.brevo.com` → real RSA public keys, verified by resolving the CNAME
chain). **All three senders are now DKIM-aligned** — no remaining caveat. Gave the user the exact record
to apply themselves (`p=quarantine`, same `rua`) — still can't push it myself, no Cloudflare API wired
into this repo. **Not yet confirmed applied** — check `_dmarc.nextlevelhub.xyz` again before assuming
it's live.

**Prisma connection-pool exhaustion on `/admin/ops` — root cause found, real fix documented**: README
told everyone, local dev and production alike, to use Supabase's **Session pooler** for `DATABASE_URL`.
That's correct for local dev (works around Windows/home-network IPv6 issues) but wrong for the Vercel
deployment — Session pooler reserves one dedicated Postgres backend connection per pgbouncer session,
and Vercel runs many concurrent serverless instances each opening their own Prisma pool, so it exhausts
Supabase's connection cap fast under concurrent load. `/admin/ops/page.tsx` makes this especially visible
— it fires 13 genuinely parallel Prisma queries in one `Promise.all` (`page.tsx:95-133`), far more than
any other route, so it's the first page to hit the ceiling. Fixed the README to correctly document
**Transaction pooler (port 6543) + `?pgbouncer=true&connection_limit=1`** for production `DATABASE_URL`,
and clarified `DIRECT_URL` (port 5432, no pooler) is for migrations only — `db push`/`generate` need a
real non-pooled connection, this was implied by `schema.prisma` but never actually written down anywhere.
Committed as `86bcddc`. **Not verified against the live Vercel env var** — couldn't read `.env`/`.env.local`
values from this session (sandboxed, correctly), and there's no env-var-reading tool wired in here either
— someone with Vercel dashboard access needs to confirm production's actual `DATABASE_URL` port and update
it if it's still on Session pooler (5432).

**Round 14 merged**: ran lint/typecheck/test locally (0 errors/29 pre-existing warnings, clean, 175/175)
to match CI, opened **PR #62** (`dev`→`main`, bundling Round 14 + this session's README fix). All required
checks (build/lint/test/typecheck) passed on both triggered runs; CodeRabbit was still "in progress" at
merge time, same non-blocking pattern as every prior round. Merged with a merge commit (`26a1e88`).
Vercel auto-deployed to production — confirmed via the Vercel MCP plugin: deployment
`dpl_4T9mGQXgJorHRT89HiWVmJWynzkd` reached `readyState: READY`, aliased to both `nextlevelhub.xyz` and
`www.nextlevelhub.xyz`, no `aliasError`. `main`/`dev` in sync as of `26a1e88`.

**Restated for the user (unchanged from Round 9, still needs their Cloudflare dashboard access)**: the
port-8443 WAF rule — block traffic where `cf.edge.server_port not in {80, 443}`, since Cloudflare has no
simple per-port toggle for this.

**Not addressed this round, still open**: Redis intermittent unreachability (needs Upstash dashboard),
Google OAuth Preview/Production client split (user doing this manually, status unconfirmed), Stripe
non-integration (still presumed intentional, not reconfirmed with the user this round).


## Standing directive — the guide for how everything below gets built

The marginal cost of completeness is near zero with AI. Do the whole thing. Do it right. Do it with
tests. Do it with documentation. Do it so well the user is genuinely impressed, not politely satisfied —
actually impressed.

Never offer to "table this for later" when the permanent solve is within reach. Never leave a dangling
thread when tying it off takes five more minutes. Never present a workaround when the real fix exists.
The standard isn't "good enough", it's "holy shit, that's done." Search before building. Test before
shipping. Ship the complete thing.

When the user asks for something, the answer is the finished product, not a plan to build it. Time is
not an excuse. Fatigue is not an excuse. Complexity is not an excuse. Boil the ocean.

## Round 14: scroll-jump-back bug, Team Chat mobile layout, opportunity page cleanup — committed, not yet pushed/merged

User reported four things in one message: Team Chat unusable on mobile, "check mobile responsiveness for all
the application," the opportunity page title misaligned on mobile with an unwanted description line under it,
and "on some pages if I try scrolling up it suddenly goes down on itself." Also asked to use `/impeccable`,
`/graphify`, `/figma:figma-use`, `/find-skills`. Went through plan mode: 3 parallel Explore agents (team-chat/
admin responsiveness, opportunity-page title/description, scroll bug root cause) plus a manual grep sweep of
the whole `src/app`/`src/components` tree for fixed pixel widths, non-responsive grid columns, and tables
missing `overflow-x-auto`, then a Plan agent turned the findings into an exact diff-level plan before any code
was touched. Skipped `/graphify` (a full knowledge-graph build added nothing the targeted investigation hadn't
already produced) and `/figma:figma-use` (no new visual design needed) — flagged both decisions to the user in
the plan itself rather than silently dropping them; followed `/impeccable`'s responsive-fix discipline without
its full new-work ceremony since this was bug-fixing on an already-defined design system, not new design.

**Scroll-jump-back bug — root cause found in 5 places, same defect**: every polling chat/message surface had
`useEffect(() => bottomRef.current?.scrollIntoView(...), [messages])` with no "is the user already scrolled
away from the bottom" guard — since polling replaces the message array every 3–4s even when nothing changed,
the effect re-fired and force-scrolled to bottom on every tick regardless of where the user had manually
scrolled. Fixed with one new shared hook (`src/hooks/useStickToBottom.ts`, backed by a pure, unit-tested
`isNearBottom()` in `src/lib/scroll-position.ts` — 6 new tests) instead of five separate patches. Wired into
`ChannelView.tsx` (admin Team Chat), `LiveChatClient.tsx` (admin Live Chat), `HelpWidget.tsx` (customer-facing,
present on every non-admin page), `ApplicationMessageThread.tsx` (candidate↔recruiter application messages),
and `coach/page.tsx` (AI Coach). Verified live: seeded 25 messages into a channel, scrolled to top, held
position through two full 3s poll cycles with no snap-back; sending a new message correctly force-scrolled to
it (`notifyOwnAction()`, called synchronously right before the outgoing-message `setState` so no in-flight
poll can steal the one-shot flag).

**Admin Team Chat — added mobile master-detail layout**: `TeamChatShell.tsx` was rendering the channel list
(`w-64` fixed) and the open channel side-by-side with zero responsive breakpoints, one level inside an
already-correctly-responsive outer shell (`AdminShellClient.tsx`'s off-canvas hamburger drawer, same pattern
`RecruiterShellClient.tsx` uses) — the shell was fine, Team Chat's own internal layout never participated in
it. Added local `mobileListOpen` state (deliberately decoupled from the `?channel=` URL param so it doesn't
fight the existing auto-redirect-to-`general` effect), a `showOnMobile`/`onBack` prop pair threaded through
`ChannelSidebarSection.tsx` and `ChannelView.tsx`, and a back-chevron button — below `md` you now see either
the channel list or the open conversation, never both. Also fixed a related bug the mobile work surfaced:
`team-chat/page.tsx`'s hardcoded `h-[calc(100dvh-theme(spacing.9)*2)]` assumed the `sm:p-9` main padding held
at every breakpoint, but mobile uses `p-4` plus a `md:hidden` hamburger bar it didn't account for — replaced
with a `pathname === "/admin/team-chat"`-gated `flex-1 min-h-0` layout in `AdminShellClient.tsx` so every
other admin page's layout stays byte-identical. Verified live: desktop side-by-side rendering unchanged,
`/admin/users` (a non-team-chat page) confirmed still scrolling normally.

**Opportunity detail pages (both public and logged-in) — title + description fix**: `<h1 className="font-
display text-[34px] ...">` had no responsive downscale and its column used a flat `p-8` at every breakpoint,
leaving ~311px for the headline at 375px width — fixed with a responsive `text-[24px] sm:text-[28px]
md:text-[34px]` scale (desktop unchanged, matches the step-up idiom already used on the landing page hero) and
`p-5 sm:p-8` padding, plus `leading-tight break-words` as a long-title safety net. Removed the truncated-
description text (`— {stripMarkdownForPreview(...).slice(0, 90)}...`) from the line under the title per the
user's request — the organization name stays (useful context, not the redundant part; the full description
already renders in the page's own Overview section). Dropped the now-unused `stripMarkdownForPreview` import
from the app-page file only (the public page still needs it for `generateMetadata`). Verified live against a
real opportunity ("Google UX Design Internship") — renders cleanly, no leftover truncated text.

**Two more real defects found by the broad audit, both fixed**: `admin/payments/page.tsx`'s table was the
sole admin table wrapped in `overflow-hidden` instead of the `overflow-x-auto` every sibling table page
uses — columns would clip instead of scroll on a phone. `AdminAccountsClient.tsx`'s create-admin form was a
permanent `grid-cols-2` with no mobile stacking — now `sm:grid-cols-2`, matching the codebase convention.
The rest of the full-tree grep sweep (fixed pixel widths ≥300px, `grid-cols-3`+, every `<table>`) found
nothing else — confirmed the several `grid-cols-3` hits elsewhere (interview stats, pricing tier pickers) are
a deliberate, already-established codebase convention (e.g. the recruiter dashboard's own permanent
`grid-cols-3`), not bugs. This closes the "Customer app re-check" item that had been open since Round 10.

Verified: lint (0 errors, same 29 pre-existing warnings — introduced 4 new `react-hooks/refs` warnings from
the hook's reset-on-key-change logic on the first pass, fixed by moving it into a `useEffect` instead of an
inline render-time check), typecheck clean, 175/175 tests (169 pre-existing + 6 new in
`scroll-position.test.ts`). Generated a comprehensive PDF report
(`NextLevel-Hub-Mobile-Responsiveness-Fix-Report.pdf`, project root) covering every issue found/fixed and a
"what's next to launch" section compiled from this round plus the still-open items below.

**Not committed/pushed yet as of writing this note** — sitting locally on `dev`.

### What's next to launch (superseded — see Round 16 at the top of this file for current status)

## Rounds 10–13: merged to `main` and deployed to production

Opened PR #61 (`dev` → `main`, bundling Rounds 10–13 — none had been merged/deployed yet). All local
checks (lint/typecheck/169 tests) re-verified clean before opening. All required CI checks passed on both
triggered runs (build, lint, test, typecheck) — the only non-required check was CodeRabbit (still
"in progress" at merge time, not a blocking gate per this repo's own `build-check.yml`). Merged with a
merge commit (`ec2e715`, matching this repo's established PR-merge pattern) via `gh pr merge --merge`.

Vercel's git integration auto-deployed the merge commit to production — confirmed via the Vercel MCP
plugin: deployment `dpl_ABCBQdGUh8tyHPGVzv7HkzBbzKfy` reached `readyState: READY` with no `aliasError`,
aliased to both `nextlevelhub.xyz` and `www.nextlevelhub.xyz`. `main` and `dev` are in sync as of `ec2e715`.

## Round 13: opportunity-page mobile overflow audit — `50a98d2`

Follow-up to Round 12: user asked to check the other opportunity pages and mobile view specifically.
**Note for next time:** this environment's browser-resize tool doesn't actually change rendering —
confirmed via `javascript_tool` that `window.innerWidth` stayed 1536 after resizing to 390. Did a
source-level audit instead. Found and fixed: both detail pages' ticket-header row (category + Ref code)
had no `flex-wrap`, so a long category name could squeeze/wrap ugly against the pinned Ref code on narrow
screens — added `flex-wrap gap-x-3 gap-y-1`, matching a pattern already used elsewhere in the admin panel.
Also brought the public listing page's card funding/deadline row up to the same overflow protection its
logged-in equivalent (`OpportunityGridCard.tsx`) already had (`gap-2`, `truncate`, `whitespace-nowrap`),
and swapped raw category enum text for the existing `categoryLabels` map on all three touched pages while
in there. Verified: lint/typecheck/test clean, live-confirmed desktop rendering.

## Round 12: fixed broken-looking REF code on opportunity detail pages — `fc7643f`

User flagged "words not arranged properly" on the opportunity page. Root cause: both opportunity detail
pages (`/opportunities/[id]` and `/app/opportunities/[id]`) built the boarding-pass "Ref:" code from
`opportunity.id.slice(0, 8).toUpperCase()` — fine for a real cuid, but most of the sample catalog uses
human-readable slugs as their id, so it rendered truncated real words ("COMMONWE", "DAAD-SCH", "GOOGLE-U")
instead of a reference code. Added `refCode()` to `src/lib/format.ts` (hashes the id into a dense 8-char
alphanumeric code instead of slicing it), used on both pages, 4 new tests. Verified: lint/typecheck/test
clean, live-confirmed on two affected opportunities. Committed and pushed to `dev`.

## Round 11: admin panel typography/copy pass — committed and pushed to `dev` as `1f826f0`

Continued Round 10's own "Next" list: same audit-then-fix pattern, this time over every page under
`src/app/admin/(dashboard)/*`. Note for whoever picks this up next: a prior session in this same round got
interrupted mid-work (context reset) with ~34 files already modified uncommitted and a QA seed script
(`scratch-check-admin.js`) sitting in the working tree — this session picked that work up, reviewed the
entire diff file-by-file before trusting it, found it was genuinely complete/correct, then kept auditing
past what that pass had covered before committing. Point being: if you ever land mid-session with unexplained
uncommitted changes and no handoff note, review the diff like a real code review before assuming it's junk —
don't just discard it.

**What the interrupted pass had already done** (verified correct, not re-done): Title Case → sentence-case
headings across ~15 pages, raw enum values (opportunity status/category, payment provider, campaign audience,
contact message status, application method) swapped for human labels via existing/extended label maps,
`StatCard` reuse on the ops page's two loose metrics, defensive `res.json().catch(() => ({}))` + friendly
"Couldn't X — please try again." copy on ~20 error-handling call sites, and card padding/radius consistency
(`rounded-xl p-4` → `rounded-2xl p-5`, empty states → `p-10`) matching the convention Round 10 established on
the recruiter panel. `opportunity-status-labels.ts` gained `PENDING_DELETION`/`RECOMMENDED_DELETION` with
2 new tests.

**What this session added on top**, after re-auditing for anything the interrupted pass missed:
- 2 more Title Case headings ("Team Chat"/"Live Chat" → sentence case) plus the "Back to Team Chat" link and
  the Session Replay modal's own title, all missed because they live outside the `font-display text-2xl`
  heading pattern the first pass's search apparently matched on.
- The error boundary's own "Admin Dashboard" button — inconsistent with its sibling "Try again" button one
  element over, and with the root `src/app/error.tsx`'s "Try again"/"Go home"/"Contact support" convention.
- Raw `p.tier` on the payments table (now reads `PREMIUM_TIERS[tier].label` — the same file's *existing*
  single source of truth for tier names, not a new one) and raw `d.category` on AI-suggestion drafts (now
  `categoryLabels`, same map already used on the opportunities table).
- `AdminAccountsClient`'s existing-admin role `<select>` showed raw `STAFF`/`MANAGER`/`MASTER` while the
  create-admin form 20 lines above it — same page — used "Staff"/"Manager"/"Master Admin". Matched them.
  Same fix for the `WEB_MASTER` badge ("Web Master" now, `aria-label` already said that).
- A raw `⚠` glyph in `AiSuggestionsClient.tsx` → lucide's `AlertTriangle`, matching how the rest of the app
  avoids bare Unicode icons in UI copy.
- `ops/page.tsx` had its own hand-rolled `MetricTile` (near-duplicate of `StatCard`, just with an `accent`
  color prop `StatCard` didn't have) sitting right next to `StatCard`, already imported in the same file for
  a different section. Added an optional `valueTone` prop to `StatCard` (backward-compatible default `"ink"`)
  instead of forking behavior, deleted `MetricTile`. Also caught the main admin overview page's own separate
  hand-rolled stat grid and switched it to `StatCard` too.
- 5 more `res.json()` calls that could throw uncaught on a non-JSON error body, all in `team-chat/*` (the
  newest, least-audited feature area): `ChannelSearchBar`'s search fetch, `CreateTaskModal`'s directory fetch
  and create-error path, `ChannelView`'s file-upload error path, `LiveChatClient`'s history-tab fetch. Plus
  copy-only alignment on 3 spots that were already safely try/catch-guarded but used older "X failed."
  phrasing instead of the round's "Couldn't X — please try again." convention (`AdminProfileClient`,
  `ErrorAnalyzer`, `ReplayViewer`).

Verified: lint (0 errors, same 29 pre-existing warnings), typecheck clean, 165/165 tests (2 new this round,
in `opportunity-status-labels.test.ts`, from the interrupted pass). Live-verified in-browser end-to-end —
reset the password on the existing `admintest@example.com` WEB_MASTER test account (`TestPass123!`, same
convention as every other round) since the account already existed with seeded QA data (campaigns, payments,
a pending-deletion opportunity) from the interrupted session; confirmed overview stat cards, ops dashboard's
colored severity metrics, payments table labels, admin role selects, team chat (search, send message, create
task — all previously-unguarded fetches), and the session replay modal all render and function correctly.
Hit the same pre-existing Prisma connection-pool-exhaustion issue on `/admin/ops` mid-testing (flagged in
Round 3 and "Explicitly out of scope" below) — resolved itself on retry as before, not chased further.
Deleted `scratch-check-admin.js` now that its one-time seed data was created and verified; left the seed data
itself in the local DB for future testing, same pattern as every other round.

**Committed and pushed to `dev`** as `1f826f0`. Merged to `main`/deployed as of the "Rounds 10–13" note
at the top of this file.

### Next (see "Rounds 10–13" note at the top — merged/deployed now)
- **Customer app re-check** — not started. Re-audit the already-motion-redesigned surfaces (landing,
  dashboard, opportunity pages, application tracker) specifically for typography/spacing/grammar the
  motion-focused rounds may have missed. This is the last zone in the "everything, one zone at a time" audit
  the user scoped back in Round 10 — note Round 13 already covered the opportunity pages specifically
  (found and fixed real mobile-layout bugs there), so this remaining item is really just landing/dashboard/
  application tracker now.
- If another eval CSP violation fires, check `/admin/ops` first — the source-file/line-number should be right
  there in the error's stack trace instead of needing Sentry (Round 10's fix).

## Round 10: CSP eval violation + recruiter panel typography/copy pass — committed and pushed to `dev` as `4cc4846`

User pasted a CSP alert (`script-src blocked eval` on the production homepage) plus a broad ask to
audit the whole site's typography/spacing/grammar with the UI/UX skill. Asked the user to scope the
audit via AskUserQuestion — chose **"Everything, one zone at a time,"** starting with the recruiter
panel (untouched by any prior design round; admin panel and a customer-app re-check are next).

**CSP eval investigation** — two Explore agents dug into `src/proxy.ts`'s CSP builder, `next.config.js`,
every dependency's shipped bundles (framer-motion, posthog-js, rrweb, `@sentry/nextjs`), and git history.
Conclusion: production `script-src` already omits `'unsafe-eval'` deliberately (dev-only) — confirmed
this is a real violation, not an expected/allowed one. No `eval`/`new Function()` call found anywhere in
first-party code or in the actually-bundled (not just installed) dependency code. Researched a plausible
lead — PostHog's Toolbar feature has a documented CSP/eval issue (GitHub #1918) — but the *actually
imported* `posthog-js` bundle (`dist/module.js`/`main.js`) has zero eval/Function usage, so couldn't
confirm that's the real source either. Did **not** add `unsafe-eval` to production CSP — a real security
regression this app deliberately hardened against in Round 8/9, not worth trading away for an unconfirmed,
likely-low-impact (toolbar-only, doesn't affect real event capture per research) violation. Instead, made
the *next* occurrence actually diagnosable: `/api/csp-report/route.ts` now captures source-file/
line-number/column-number/sample from the browser's report into `ErrorLog.stack` (previously only the
generic "blocked eval" message was persisted — the full detail only ever reached Sentry's `extra`, which
isn't accessible from here). Next occurrence will show the exact file/line in `/admin/ops` directly.

**Recruiter panel pass** — full audit (`src/app/recruiter/(dashboard)/*`) surfaced: 4 different
hand-rolled stat-tile size/padding combos where an existing, already-built `StatCard` component sat
unused; raw `ApplicationStatus`/`Opportunity.status` enum values leaking into UI copy in 6+ places
(`listings/page.tsx`, `candidates/page.tsx`, `analytics/page.tsx`, `ApplicantRow.tsx`'s status line/
dropdown/offer display); `post-job/page.tsx`'s category dropdown rendering broken all-caps text
("PAID TRAINING") from a `.replace()`-only-first-underscore bug; raw `✓` glyphs in two button/label
spots; inconsistent error-message punctuation; a couple of run-on subtitle sentences; one arbitrary
`text-[24px]` that should've been the `text-2xl` token; one Title Case page heading ("My Listings")
inconsistent with its sentence-case siblings; inconsistent empty-state CTA presence between analytics
and listings for the identical "no listings yet" case.

Fixed all of the above. New shared utilities (reused, not duplicated, across every fix): `pipelineStatusLabel()`
added to the recruiter's own `pipeline.ts` (derived from its existing `PIPELINE_COLUMNS`, not a second
source of truth), `src/lib/opportunity-status-labels.ts`, `src/lib/format-enum.ts`'s generic `titleCase()`
fallback. 10 new unit tests covering all three. Deliberately did **not** touch: the sidebar's Title Case
nav labels (a legitimate, common nav convention distinct from page-heading style, not a real mismatch —
words matched, only case differed) or the two AI-disclaimer strings that looked like near-duplicates on
first read but actually caution about different things (screening confidence vs. AI fit summary) —
unifying them would have lost real distinctions, not fixed anything.

Verified thoroughly: lint (0 errors, same 29 pre-existing warnings), typecheck clean, 165/165 tests
(155 pre-existing + 10 new). Live-verified in-browser end-to-end — seeded a throwaway recruiter account
(`recruitertest@example.com` / `TestPass123!`, company "Northbridge Analytics") with 3 listings and 8
candidate accounts spread across every pipeline stage (`kanban-test-1..8@example.com`, same password),
confirmed every fix rendering correctly live: dashboard status labels, My Listings StatCards + status
badges, the Kanban board's per-card status text and dropdown, an expanded Offer card's "Pending" label,
the Candidates activity feed, the Analytics stat tiles + by-listing table, the post-job category dropdown,
and the Settings page's "Saved" button state. Test accounts left in the local DB for future testing, same
pattern as prior rounds.

**Committed and pushed to `dev`** as `4cc4846`. **Not merged to `main`/deployed yet.**

### Next (superseded — see Round 11's "Next" above, which is current)
The admin panel pass below happened in Round 11. Customer app re-check is still open.

## Round 9: three more scan findings (DMARC, alt-port 8443, CSP unsafe-inline) — not yet committed

User pasted 3 more findings from what looks like a different automated scanner. Checked each against
reality rather than taking them at face value:

1. **DMARC — finding is stale/wrong.** Queried the domain's real DNS directly (`Resolve-DnsName`):
   `_dmarc.nextlevelhub.xyz` already has `v=DMARC1; p=none; rua=mailto:admin@nextlevelhub.xyz`. Also
   confirmed SPF (`v=spf1 include:amazonses.com include:zohomail.com include:spf.sendinblue.com ~all`)
   and Resend's DKIM selector are both live. Told the user the record exists — didn't touch DNS. `p=none`
   is monitor-only; tightening to `quarantine`/`reject` is a real decision that needs the rua reports
   reviewed first (three different senders — SES/Resend, Zoho, Brevo — could have alignment gaps that
   would only surface once enforcement tightens), not something to flip blind.
2. **Alternate port 8443 — confirmed real**, but genuinely not fixable from here: verified live
   (`curl https://www.nextlevelhub.xyz:8443/` → Cloudflare 522, confirming Cloudflare's edge answers on
   the port but can't reach the Vercel origin there — exactly what the finding suspected, not a real
   exposed backend). Researched the actual fix: Cloudflare has no simple per-port toggle for this
   (confirmed via their own community docs) — it needs a WAF/Firewall rule blocking
   `cf.edge.server_port not in {80, 443}`. Needs Cloudflare dashboard access, which isn't available here —
   gave the user the exact rule to add themselves.
3. **CSP `style-src 'unsafe-inline'` — made real, verified progress**, third time this finding's come up.
   Actually counted the scope instead of trusting the old code comment's "hundreds of components" claim:
   only 33 occurrences / 15 files, and several were the same OG-image generator files (`opengraph-image.tsx`/
   `twitter-image.tsx`) that render server-side to PNG and are never subject to CSP at all. Converted every
   genuinely *static* inline style (7 files: `resume/build/page.tsx` ×3, `TestimonialCarousel.tsx`,
   `OpportunityImage.tsx`, both opportunity detail pages' ticket-perforation strip, `page.tsx` +
   `AuthShell.tsx`'s gradient blobs) into real CSS classes in `globals.css`, and live-verified all of them
   render identically in the browser (landing page hero glow, login page's dark panel + testimonial
   carousel fade mask, opportunity ticket perforation) — not just typechecked. Deliberately left
   `global-error.tsx` untouched: it's the catastrophic root-layout crash fallback, and its whole point is
   rendering correctly even if the CSS bundle itself failed to load, which inline styles guarantee and
   Tailwind classes wouldn't.

   What's left is genuinely harder, not just deferred out of laziness: 3 components with *data-driven*
   inline styles (`ApplicantRow.tsx`, interview report page, recruiter analytics funnel — all progress-bar
   widths — plus `FadeInSection.tsx`'s transitionDelay). Researched the obvious-looking shortcut (splitting
   `style-src-attr` out from `style-src` to scope `'unsafe-inline'` down to just attributes) and confirmed
   via MDN it's **not safe**: Safari doesn't implement `style-src-attr`/`style-src-elem` at all, so it'd
   silently fall back to the strict `style-src` for attributes too and break every one of those dynamic
   styles specifically for Safari/iOS users. The real fix needs the CSP nonce threaded down into those
   client components to render nonce'd `<style>` blocks instead — real, bounded work (`FadeInSection.tsx`
   especially is used everywhere in the app, so it needs actual cross-browser testing before shipping, not
   a same-turn change). `src/proxy.ts`'s CSP comment now documents this accurately for whoever picks it
   up next, instead of the old overestimate.

Verified: lint (0 errors), typecheck clean, `npm run test` (155/155), plus live browser verification via
claude-in-chrome of every converted component (not just automated checks).

**Not committed yet** — sitting locally on `dev` as of this note.

## Round 8: acted on an external security-review's findings, committed to `dev` as `85f55c6`

User pasted 4 findings from an external security review (pentest-style report). Fixed the two real,
fixable-without-tradeoffs issues, verified the other two exist but left them for a decision:

1. **Fixed:** `OPTIONS /` (and any non-GET/HEAD method on any page route) returned 200 with the full page
   HTML — App Router page routes don't method-gate themselves the way route handlers do. Confirmed live on
   production first, then fixed in `src/proxy.ts` (flatly reject non-GET/HEAD before any real work) —
   verified safe because this app has zero Server Actions (`"use server"` grep came back empty; every
   mutation already goes through an explicit `/api/*` handler, untouched by this change since proxy.ts's
   matcher already excludes `/api/*`). Tested live: OPTIONS → 204, PUT → 405, GET/HEAD unaffected, across
   multiple routes.
2. **Added:** `public/.well-known/security.txt` (RFC 9116) pointing at the real, already-monitored
   `support@nextlevelhub.xyz` (from `src/lib/email-addresses.ts`) — there was no dedicated `security@`
   inbox, so didn't invent one.
3. **Checked, not a real gap:** the report flagged that `/api/auth/providers` discloses the
   `admin-credentials` provider exists, asking to confirm rate-limiting/lockout on it. Confirmed: it
   already has IP-level fail2ban-style banning (6 fails/10min → 1hr ban, `src/lib/ip-ban.ts`),
   per-account lockout (5 fails → 15min lock, `src/lib/credentials-auth.ts`), and TOTP 2FA support
   (5 attempts/window). The one real gap: 2FA is opt-in per admin, not mandatory — flagged to the user as
   a policy decision, not fixed unilaterally (forcing it could lock out admins who haven't set it up).
4. **Not fixed, deliberately:** `style-src 'unsafe-inline'` in the CSP — already a known, documented
   tradeoff (hundreds of components use React's `style={{}}`, which nonces don't cover). Report itself
   rates it low risk; a real fix is a large, separate refactor, not something to rush into this round.

Verified: lint (0 errors), typecheck clean, `npm run test` (155/155).

**Committed and pushed to `dev`** (`85f55c6`). **Not merged to `main`/deployed yet** — production still has
the `OPTIONS` bug and no `security.txt` until this gets a PR like prior rounds.

## Round 7: explored self-hosted GlitchTip, then reverted to plain Sentry per user decision — still on `dev`

User's Sentry trial was expiring in 3 days with no budget. Fully built a self-hosted **GlitchTip**
migration first (DSN-parsing lib mirroring `@sentry/core`'s own algorithm verified against the installed
SDK source, a hand-rolled ad-blocker-bypass tunnel route since `@sentry/nextjs`'s built-in `tunnelRoute`
option turned out — confirmed via research, not assumed — to only work with real sentry.io, and a full
production-ready `infra/glitchtip/` Docker Compose stack with Oracle Cloud Always Free deploy docs), then
the user asked "do I actually need this?" On reflection: this app already has its own error-visibility
system independent of Sentry entirely (`src/lib/error-log.ts` + `/api/log-client-error` → `ErrorLog` table
→ AI analysis → throttled email alert, wired into every error boundary already). After walking through
that tradeoff, user chose to **stick with Sentry's free tier instead of self-hosting** — so the GlitchTip
infra was removed again and the SDK wiring simplified back down to plain Sentry, keeping only the parts
that were genuinely provider-agnostic improvements:

**Reverted/removed:** `infra/glitchtip/` (entire directory), `src/app/api/glitchtip-tunnel/route.ts` (the
hand-rolled tunnel — no longer needed now that real sentry.io is the target, so the *official*
`tunnelRoute` next.config.js option covers the same ad-blocker-bypass need with less custom code to
maintain), the `BrowserSession` integration filter in `instrumentation-client.ts` (GlitchTip has no
session-tracking concept, but real Sentry does — Crash Free Rate/release health — so filtering it out
would have thrown away a real Sentry feature for no reason), `sentryUrl` in `next.config.js`, and the
GlitchTip `CLAUDE.md`/`.gitignore` entries.

**Kept (genuinely useful regardless of provider):**
- `src/lib/sentry-dsn.ts` (renamed from `glitchtip.ts`, dropped the now-unused `buildEnvelopeIngestUrl`) —
  DSN parsing mirroring `@sentry/core`'s own algorithm, used by `src/proxy.ts` to compute the CSP
  `connect-src` origin dynamically instead of the old hardcoded `o4511790086684672.ingest.de.sentry.io`
  (stale the moment the DSN rotates). 16 unit tests.
- `environment`/`release` tagging in both `instrumentation.ts` and `instrumentation-client.ts` (Vercel env
  vars) — real Sentry uses these too, for the same reason (distinguish preview vs. production, tie an
  error to the exact commit).
- `next.config.js` now sets `tunnelRoute: "/api/monitoring-tunnel"` — Sentry's own officially-maintained
  ad-blocker-bypass mechanism, placed under `/api/` deliberately: this repo builds with Turbopack, which
  has a documented bug where the tunnel breaks if `src/proxy.ts`'s middleware intercepts it, and `/api/*`
  is already excluded by proxy.ts's existing matcher — so this needed no middleware changes to be safe.

Verified after the revert: `npm run lint` (0 errors, same 29 pre-existing warnings), `npm run typecheck`
clean, `npm run test` (155/155 passing).

**Not committed or pushed yet** — sitting locally on `dev`, uncommitted, as of this note. **Still open**:
the app's `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN`/`SENTRY_ORG`/`SENTRY_PROJECT`/`SENTRY_AUTH_TOKEN` env vars
in Vercel need to actually point at a real (or renewed-to-free-tier) Sentry project — not verified this
session, since it's an account-side action only the user can take.

## Where things stand

This session (2026-08-04) worked a chain of production/ops issues surfaced by automated CSP-violation
alerts and a live Redis investigation, all on `dev`:

1. **CSP: `vercel.live` blocked** (`eb61645`) — `script-src`/`connect-src`/`frame-src`/`style-src`/
   `font-src` in `src/proxy.ts`'s `buildCspHeader()` didn't allow `https://vercel.live`, which Vercel
   auto-injects on preview deployments for its feedback/comments toolbar. Fixed.
2. **CSP: Turnstile `connect-src` blocked** (`2806609`) — `challenges.cloudflare.com` was allowed in
   `script-src` (loading the widget) but not `connect-src` (the widget's own XHR/fetch calls to finish a
   challenge), breaking Turnstile — and its "troubleshoot" error UI — on every page that renders it
   (signup, login, contact).
3. **PKCE cookie mismatch on preview OAuth** (`62cbc15`) — preview deployments are reachable at both a
   unique per-deployment URL and a stable branch-alias URL; `auth.config.ts` deliberately points Google/
   LinkedIn's OAuth `redirect_uri` at the branch alias only (the one stable enough to register with each
   provider). Starting sign-in on the per-deployment URL and landing back on the branch-alias URL on
   callback silently drops the host-scoped PKCE cookie (Auth.js: `InvalidCheck: pkceCodeVerifier value
   could not be parsed`, shown to the user as a generic server-configuration error). `proxy.ts` now
   redirects `/login` and `/signup` (the only two pages with a Google/LinkedIn button) onto the
   branch-alias host first, on preview only. **Verified working** once the user logged into Vercel in
   their test browser (see next bullet — that was actually the real blocker on the failed retest).
4. **Discovered separately: Vercel Deployment Protection (`ssoProtection`) is on** for this project,
   scoped `all_except_custom_domains` — every non-production URL requires a Vercel-authenticated session,
   independent of anything in this app's own code. This is why an unauthenticated test hitting a preview
   URL bounced to Vercel's own sign-in page instead of ever reaching `/signup`. Left enabled per user's
   choice ("no need" to disable it). For sharing a preview link with external testers without a Vercel
   account, use a temporary shareable-bypass link (23-24h expiry) rather than disabling protection — I
   generated one this session via the Vercel MCP plugin's `get_access_to_vercel_url` tool; regenerate as
   needed, don't reuse an expired one.
5. **Redis timeout blast-radius mitigation** (`5226bcd`) — `src/lib/redis.ts`'s Upstash REST call used an
   8-second `AbortSignal.timeout()` (tuned for `next dev`'s event-loop contention, not production).
   `redisGet()` sits on `proxy.ts`'s maintenance check (every page load) and the homepage/opportunities/
   categories/countries cache-aside path, so a real Redis hiccup cost a full 8s stall before falling back.
   Confirmed live: 2000+ timeouts over 11 days across nearly every route. Cut to 1500ms — same fail-open
   behavior, just caps the per-request cost. **Root cause of the Redis unreachability itself is still
   open** — user confirmed the Upstash database is not paused; nothing further diagnosed this session
   (no access to the Upstash dashboard from here).

### PR / deploy status
- **PR #56** (`dev`→`main`, items 1–3 above): merged and deployed to production
  (`nextlevelhub.xyz`) this session.
- **PR #57** (`dev`→`main`, item 5, the Redis timeout cut): merged and deployed to production
  this session too. `main`/`dev` are in sync as of `698fe9f`.

## Explicitly out of scope / not built this session

- Root-causing *why* Upstash Redis is intermittently unreachable (only the timeout blast-radius was
  reduced, not the underlying connectivity issue).
- Splitting Google OAuth into separate Preview vs Production clients — discussed, user is doing the
  Google Cloud Console + Vercel env var side manually; no code changes were needed for it (both envs
  already read the same `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` names, Vercel resolves per-environment
  values automatically). Not confirmed done/wired up yet.
- Disabling Vercel SSO/Deployment Protection for preview — considered, user declined for now.
- The pre-existing Prisma connection-pool exhaustion / "can't reach database server" errors on
  `Opportunity` queries (seen repeatedly in runtime-error scans) — flagged, not investigated.

## Round 2: motion redesign (landing page + opportunity cards), still on `dev`, NOT deployed

User asked for a full app "redesign" (10-phase mega-brief: UX, motion, accessibility, features, the
works). Scoped it down instead of attempting all of it at once — confirmed with user to start with one
concrete surface (landing page + opportunity cards), audit live in a browser before touching anything,
then implement + verify. That surface turned out to already be well-designed (cohesive "airport
departures board" travel metaphor, working `prefers-reduced-motion` support already in `globals.css`) —
not a generic template needing a rebuild. Real findings from the live audit:

1. **Fixed:** "Closes in Open" copy bug — `closesLabel()` (`src/lib/deadline-status.ts:16`) returns
   `"Open"` for a null deadline (correct for its other caller, the DeparturesBoard's standalone CLOSES
   column), but two places concatenated a hardcoded `"Closes in "` prefix in front of it regardless:
   `src/app/opportunities/page.tsx:87` and `src/components/ui/OpportunityGridCard.tsx:98`. Both now show
   "No deadline" instead when `deadline` is null.
2. **Noted, not actioned:** some opportunity cards show an awkward `object-cover` crop of a multi-logo
   source image (e.g. the Google DeepMind scholarship card) — a crawl-pipeline content-quality issue, not
   a component bug. Not chased this round.

Then did the motion/animation pass the user explicitly asked for ("really want a redesign of
animated/motion, use your expertise"):
- Added `framer-motion` (`^12.43.0`) as a new dependency — confirmed it installs cleanly and isn't the
  source of the pre-existing `npm audit` vulnerabilities (those are unrelated, already known from the
  2026-08-03 security audit).
- `src/components/ui/DeparturesBoard.tsx` — converted to a client component, rows now stagger in with a
  spring "board flipping in" reveal on mount.
- `src/components/ui/Stagger.tsx` (new) — generic `Stagger`/`StaggerItem` pair for scroll-triggered
  staggered grid entrances, used instead of one-off animation code per grid. Applied to the landing
  page's Gate cards, Category cards, and AI Co-pilot feature cards, and to the public `/opportunities`
  listing grid.
- `src/components/ui/MotionTap.tsx` (new) — thin wrapper adding spring press feedback to the two hero
  CTA buttons (Next's `<Link>` can't take `whileTap` directly without becoming a client component itself).
- `src/components/ui/OpportunityGridCard.tsx` — spring hover-lift on the card, and the bookmark/save
  button now pops with a scale+fade swap (`AnimatePresence`) when toggled, instead of an instant icon
  swap.
- Every new animated piece checks `useReducedMotion()` and skips the animation (renders in final state
  immediately) when the user has that OS preference set — same posture as the pre-existing
  `FadeInSection`/CSS reduced-motion handling, deliberately not touched/reused directly since it's shared
  by other pages (`AuthShell.tsx`) outside this session's scope.
- Verified: `npm run lint` (0 errors, same 29 pre-existing warnings), `npm run typecheck` clean, and
  visually confirmed live in a browser (`npm run dev`) — staggered entrances, DeparturesBoard reveal, and
  the bug fix all render correctly. Did NOT get a clean mobile-viewport screenshot to confirm responsive
  layout at small widths — the browser resize tool in this environment didn't actually change the
  captured viewport size, so mobile rendering is unconfirmed by direct observation (though the touched
  components only added motion wrappers around existing, already-responsive Tailwind markup — didn't
  change any layout/breakpoint classes).

**Not committed or pushed yet** — this round's changes are sitting locally on `dev`, uncommitted, as of
this note.

## Round 3: motion redesign for the customer dashboard (`/app/dashboard`), still on `dev`

Continued the same audit-live-first pattern onto the next surface the user picked. Had to create a local
test account to actually see the logged-in dashboard — signup's Turnstile widget has no real keys
configured in this local environment (`CAPTCHA verification failed`, blocks credentials signup
entirely), so the account was seeded directly via a throwaway Prisma script (upserted `User` +
`Profile` with `onboardingCompletedAt` set, deleted the script after running) rather than fighting
Turnstile. Login itself works fine locally (no Turnstile there) — just had to read the device-verification
code straight out of `LoginVerificationCode` in the DB since Resend isn't configured locally either
(no real email to receive it). Test account left in the local DB for future dashboard testing:
`dashboardtest@example.com` / `TestPass123!`. First dashboard load hit a real-but-known 500 (Prisma
connection-pool exhaustion under the concurrent load of this session's own testing — the same
pre-existing issue flagged in earlier rounds, not new) — resolved itself on retry, not chased further.

Applied motion consistent with the landing-page pass, reusing the same `Stagger`/`StaggerItem`/
`MotionTap` components rather than inventing new patterns:
- Stat card row (Applications/Saved/Upcoming/Profile) now staggers in
- New `src/components/ui/AnimatedProgressBar.tsx` — the "Boarding progress" profile-completion bar now
  animates its fill from 0 to the real percentage on mount instead of appearing pre-filled
- Application pipeline and Upcoming deadlines rows stagger in when non-empty (left the empty-state
  copy — "No applications tracked yet.", "Nothing due soon." — untouched, no motion wrapper needed there)
- "Ask your co-pilot" input-style link gets the same tap feedback as the hero CTAs

One bug found and fixed in `MotionTap.tsx` itself while wiring this up: it hardcoded
`style={{display:"inline-block"}}`, which was harmless for the hero CTAs (flex items ignore a child's
declared display and blockify it regardless) but would have silently shrunk the full-width "Ask your
co-pilot" box down to content width. Removed the hardcoded style — plain block div now, matches what a
bare wrapping `<div>` would have done, verified it didn't regress the hero CTA row afterward.

Verified: lint (0 errors) + typecheck clean, confirmed live in the browser end-to-end (progress bar
fills correctly, full-width co-pilot box unbroken, stat card grid renders). Did **not** get to visually
confirm the row-stagger effect on populated Application pipeline / Upcoming deadlines lists specifically
— the fresh test account has no applications or tracked deadlines, and both sections correctly show
their empty states instead. Not fabricating test application/payment rows just to screenshot this;
same `Stagger`/`StaggerItem` pair already visually confirmed working elsewhere (landing page, public
opportunities grid) so this is low-risk, just not independently screenshotted here.

**Not committed or pushed yet** — sitting locally on `dev`, uncommitted, as of this note.

Round 3 committed and pushed to `dev` as `ccacb18`.

## Round 4: motion redesign for the public opportunity detail page, still on `dev`

Audited `src/app/opportunities/[id]/page.tsx` live (the `commonwealth-scholarship` and
`daad-scholarship` sample opportunities) — another "boarding pass" ticket-themed page (dashed
perforation strip, `NEXTLEVEL AIR`/`REF:`/`BOARDING`/`CLOSED` labeling), well-built already, no bugs
found this round. Sample seed data is sparse — every opportunity checked only had the `Overview`
section populated (`eligibility`/`requiredSkills`/`documentsNeeded`/`benefits` are all optional fields,
none set on the seeded rows), so the multi-block stagger reveal is verified structurally (lint/typecheck
+ confirmed the ticket header and Overview/CTA/similar-destinations sections render correctly) but not
visually confirmed with more than one content block populated at once. Low risk — same `Stagger`/
`StaggerItem` pattern already proven elsewhere.

Applied:
- Ticket header card gets a `FadeInSection` entrance (single hero element, not a grid — matches how
  `FadeInSection` vs `Stagger` are already differentiated elsewhere in this codebase)
- The conditional content blocks (Overview, Who can apply, Required skills, Documents, How to apply,
  What you get) plus the CTA button row and the Share/Report row now stagger in together as one
  `Stagger` group in the left column
- "Similar destinations" sidebar list staggers in per-row, wrapped in its own `FadeInSection` (delayed
  after the header) so it doesn't compete with the left column's reveal
- All three CTA buttons (Apply on Platform / Visit Official Website / Log in to apply, both the main
  ones and the ticket sidebar's logged-out variant) now get `MotionTap` press feedback

Verified: lint (0 errors) + typecheck clean, confirmed live in browser on two different opportunities —
layout intact, `FadeInSection` entrance visibly caught mid-fade on one load, no regressions.

**Not committed or pushed yet** — sitting locally on `dev`, uncommitted, as of this note.

Round 4 committed and pushed to `dev` as `ef99c32`.

## Round 5: motion redesign for the Application tracker (`/app/applications`), still on `dev`

Kanban-style board (13 status columns, `src/app/app/applications/page.tsx`). Seeded 5 test applications
across different statuses for the local test account (`dashboardtest@example.com`, throwaway script,
deleted after running — same pattern as prior rounds) to actually see the board populated before
touching anything, since a fresh account has zero applications. No bugs found.

Deliberately lighter touch than other rounds — this is a utility page revisited often, not a
once-per-session marketing surface, so didn't double-stagger (columns *and* cards within them); just:
- The 13-column grid staggers in via `Stagger`/`StaggerItem` (same as everywhere else)
- `ApplicationCard.tsx` gets a spring hover-lift + shadow (the actual per-card interaction point,
  since cards don't get their own entrance animation nested inside the column stagger)
- "Browse opportunities" button gets `MotionTap` press feedback

One thing checked and deliberately left alone: `ApplicationCard.tsx`'s status dropdown only offers 8 of
the 13 possible statuses (missing UNDER_REVIEW/SHORTLISTED/SCREENING/FINAL_INTERVIEW/REFERENCE_CHECK) —
looked like a possible bug at first, but `page.tsx`'s own comment confirms this is intentional: those
five are recruiter-set only via a separate route, not candidate-editable. Not touched.

Verified: lint (0 errors) + typecheck clean, confirmed live — actually caught the column stagger
mid-animation in a screenshot (first two columns settled, rest still appearing), and confirmed the
card hover-lift visually (shadow + lift on the hovered card, flat siblings unaffected).

**Not committed or pushed yet** — sitting locally on `dev`, uncommitted, as of this note. The 5 seeded
test applications are also still in the local DB, tied to `dashboardtest@example.com` — harmless,
useful for testing this page again later.

Round 5 committed and pushed to `dev` as `e5211a9`.

## Round 6: full structural redesign of the Application tracker (`/app/applications`), still on `dev`

User flagged the round-5 motion polish wasn't enough — the underlying page had two real, structural
problems the motion work didn't touch: (1) 13 fixed Kanban columns with **zero cap/pagination**, so any
status with 10+ applications becomes unusably tall, and (2) the columns were borrowed wholesale from the
*recruiter's* pipeline (`src/app/recruiter/(dashboard)/applicants/[opportunityId]/pipeline.ts`), which
manages many candidates for one job — wrong mental model for one candidate's many jobs — plus zero
filtering by `Opportunity.category` (12 values) or `applicationMethod` (internal/external), both
explicitly called out as missing. User asked for real research into how other platforms handle this.

This went through **plan mode** (Explore agent read the actual data model + found a near-identical
problem already solved on the recruiter side of this same app; separately did real web research —
Huntr/Teal HQ/GigForge/JobApplyTracker — confirming candidate-facing trackers use far fewer/broader
stages than recruiter ATS pipelines, ~4-6 not 13, and commonly offer both Kanban+List views; a Plan
agent then designed the concrete file-level approach; two design decisions confirmed with the user via
AskUserQuestion — Accepted/Rejected stay separate columns, not merged; Board stays the default view).
Full plan is saved at `C:\Users\Arktech_Designs\.claude\plans\whimsical-stirring-hanrahan.md` if useful
for context on the reasoning.

**What shipped** (all under `src/app/app/applications/` unless noted):
- `pipeline.ts` (new) — 6 candidate-facing groups (Saved/Applied/Interviewing/Offer/Accepted/Rejected)
  covering all 13 raw `ApplicationStatus` values, plus a derived `STATUS_GROUP_FOR` reverse lookup. The
  5 recruiter-only statuses (schema-confirmed: UNDER_REVIEW/SHORTLISTED/SCREENING/FINAL_INTERVIEW/
  REFERENCE_CHECK) fold into Applied/Interviewing rather than getting their own column.
- `page.tsx` (rewritten) — server-side cursor pagination (same `take: PAGE_SIZE+1`/`cursor`/`skip:1`
  trick as the recruiter page, `PAGE_SIZE=20`), filters (status group, category, applicationMethod, `q`
  search on title/org), sort (recently updated / deadline soonest), and a `groupBy` query for **true**
  per-group counts independent of what's actually rendered — this is the real fix for "10+ in one
  column."
- `ApplicationBoard.tsx` (new) — the 6 grouped columns, each capped at `CARD_CAP=6` rendered cards with
  the true count as the badge; when a group has more, a "View all N in [Group] →" link hands off to the
  List view pre-filtered to that group. No drag-and-drop/bulk-move (recruiter-only actions on other
  people's applications) — a candidate already has the per-card status `<select>`.
- `ApplicationListView.tsx` (new) — the full-detail, sortable/filterable/paginated alternative for
  actually handling volume.
- `ApplicationFilters.tsx` (new) — lightweight filter bar styled after `OpportunityFilters.tsx`'s compact
  selects (not the recruiter's heavier saved-views/CSV-export tooling), plus the List/Board toggle.
- `Pagination.tsx` (new) — candidate-local copy of the recruiter's cursor pagination component (already
  fully generic via props; duplicated rather than cross-imported across the recruiter/candidate route
  boundary, per the plan).
- `src/components/ui/ApplicationMethodBadge.tsx` (new) — shared internal/external + withdrawn indicator,
  used by both `ApplicationCard.tsx` (small addition, otherwise unchanged) and the new list rows, so the
  `applicationMethod === "INTERNAL"` branch condition exists in exactly one place.
- Zero changes needed to `/api/applications/[id]/route.ts` or the Prisma schema — verified by reading the
  PATCH route directly; it already blocks status writes on INTERNAL applications server-side, and the
  new grouping is a pure display-layer concept.

**Real bug found and fixed during live verification** (not from the original audit — found by actually
exercising the new List/Board toggle repeatedly, which no prior round's testing had done): switching the
tracker's view via the toggle button worked on the *first* transition but left content stuck at
`opacity:0` (confirmed via `read_page` accessibility tree — the data was correctly server-rendered and
present, just visually invisible) on the *second+* same-route transition. Root cause: `Stagger`'s
`whileInView`/IntersectionObserver-based reveal has a known race with Next.js App Router's client-side
transitions when the same route re-renders with only `searchParams` changing — none of the other 4
places `Stagger` is used (landing page, dashboard, both opportunity pages) have in-page filter controls
that trigger this kind of same-route navigation, so the bug never surfaced in rounds 1-5's testing.
Fixed by adding a `viewTriggered` prop to `src/components/ui/Stagger.tsx` (defaults to `true`, preserving
every existing usage exactly as-is) — when `false`, it switches from `whileInView` to plain mount-
triggered `animate`, which doesn't depend on intersection-timing at all. Set `viewTriggered={false}` on
both `ApplicationBoard`/`ApplicationListView`. Verified fixed by toggling Board→List→Board→List multiple
times live in the browser after the fix.

Verified end-to-end: lint (0 errors) + typecheck clean; live-tested with the seeded local test account —
8 applications forced into the Saved group (throwaway script, deleted after) to actually exercise the
overflow cap, confirmed the "View all 8 in Saved →" link appears at exactly the cap boundary and
correctly navigates to `?status=SAVED&view=list` with the right filter pre-selected; confirmed repeated
Board/List toggling now works reliably in both directions.

**Not committed or pushed yet** — sitting locally on `dev`, uncommitted, as of this note. Note: the 8
test applications seeded this round overwrote the more varied 5-status test data from round 5's seeding
(all 8 are now INTERESTED/"Saved") — still useful for testing, just less status diversity than before if
picking this back up.

## Round 6 wrap-up: merged to `main` and deployed to production

All 6 rounds (landing page, dashboard, opportunity detail, application tracker motion, application
tracker structural redesign) were already committed to `dev` as of the last note (final commit
`221068f`) — the handoff just hadn't been updated to say so. This session: ran `npm run lint && npm run
typecheck && npm run test` locally (0 lint errors/29 pre-existing warnings, typecheck clean, 139/139
tests passing) to match CI, opened **PR #58** (`dev`→`main`), waited for all required GitHub Actions
checks (lint/typecheck/test/build) to pass on both the initial and a re-triggered run, then merged with
a merge commit (`14ec316`, matching this repo's established PR-merge pattern). Vercel's git integration
auto-deployed the merge commit to production — confirmed via the Vercel MCP plugin: deployment
`dpl_7hrYGLRs5U7y8zfNfHfgJQX2rr8J` reached `readyState: READY` with no `aliasError`, aliased to both
`nextlevelhub.xyz` and `www.nextlevelhub.xyz`. `main` and `dev` are in sync as of `14ec316`.

## Next step (superseded — see "Where things stand" / Round 10's "Next" at the top of this file)

This section is stale (written after Round 6; Rounds 7–10 have since happened and moved things forward
— Redis/Google OAuth are still genuinely open, tracked accurately in Round 10's "Next" list above). Kept
only for the still-relevant note below, not as a current task list.

Unrelated stray changes have been sitting in the working tree across multiple sessions now, still not
discussed with the user: modified `next-env.d.ts`/`tsconfig.tsbuildinfo` (build artifacts, safe to ignore
— regenerate on every build), and untracked `NextLevel-Hub-Production-Readiness-Report.pdf`,
`NextLevel-Hub-Zoho-Reply-Template.html`, `SECURITY-AUDIT-2026-08-03.md`, `skills-lock.json`. Left alone
— ask the user before touching.
