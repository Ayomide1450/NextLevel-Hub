# Handoff (scratch memory only — not part of the project, safe to overwrite/delete)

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

## Next step

1. Commit + push this round's motion-redesign changes to `dev`, then decide with the user whether to PR
   it to `main`/deploy, or keep iterating on `dev` first (this was an open-ended "redesign" ask, likely
   more rounds coming rather than a one-shot ship).
2. Longer-running open threads, still untouched: the Upstash Redis root-cause investigation (only the
   timeout blast-radius was mitigated, not why it's intermittently unreachable), and the Google OAuth
   preview/production client split (user is handling the Google Cloud Console + Vercel env var side
   manually — no code changes needed on this end unless they hit something).
