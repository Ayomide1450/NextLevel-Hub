# NextLevel Hub — 10,000 Concurrent User Scale Audit

**Date:** 2026-08-11
**Scope:** Audit only — no fixes applied. Read-only review of database, rate limiting, caching, AI
throughput, file uploads, cron jobs, polling, and bundle size against a target of ~10,000
concurrent/active users in production (Vercel + Prisma/Postgres via Supabase).

**Method note:** `npm run build` could not be executed in this environment (the local npm
installation itself is broken — `Cannot find module '...npm-cli.js'`, unrelated to this repo).
Section 8 is therefore a static-analysis assessment of `next.config.js`/`package.json`/image usage
rather than actual build output sizes; re-run `npm run build` with a working Node/npm install to get
first-load JS numbers per route before prioritizing frontend work.

---

## Critical

### C1. `runScheduledDigests()` does one `opportunity.findMany` + one `update` per subscriber, sequentially, with no cron timeout override
**File:** `src/lib/notification-engine.ts:26-71`, cron wiring in `vercel.json` (`/api/cron/send-digests`, daily 08:00 UTC), route at `src/app/api/cron/send-digests/route.ts`

The digest cron loads every `enabled` DAILY/WEEKLY `NotificationSubscription` in one query, then
`for`-loops over them, running a *separate* `prisma.opportunity.findMany` and a *separate*
`prisma.notificationSubscription.update` per subscriber (lines 40 and 56/66) — classic N+1, and
strictly sequential (`await` inside the loop, no `Promise.all`/batching).

- At today's scale this is invisible. At 10,000 users with the stated default `WEEKLY` frequency,
  a single Sunday-equivalent run could face up to ~10,000 subscribers due that day, each costing 2
  round-trips to Postgres (findMany + update) plus a `checkRateLimit` call (itself 2 more writes/reads,
  see R1) and a Resend API call. That's on the order of 40,000+ sequential DB round-trips in one
  serverless invocation.
- None of the cron routes (`send-digests`, `synthetic-checks`) set `export const maxDuration` — grep
  across `src/app/api` only turns up `maxDuration = 60` on AI/interview routes. Cron functions default
  to the platform's standard function timeout (10s on Hobby, up to 60s default on Pro unless raised),
  which this loop will blow through long before 10,000 iterations complete. The job will be killed
  mid-run, `lastSentAt` cursors for not-yet-processed subscribers won't advance, and Resend's stated
  80/day digest budget (`DAILY_DIGEST_EMAIL_BUDGET`) makes this doubly moot in practice, but the query
  pattern itself doesn't scale independent of the email budget.
- Before/after: today (dozens of subscribers) this finishes in well under a second. At 10k, expect
  multi-minute wall time even before hitting any function timeout — this needs batching (single
  `findMany` fetching opportunities for all active categories, grouped in memory; `updateMany` for
  cursor advancement) or moving to a queue/worker model, not a fix to apply blindly here since it's
  audit-only.

### C2. `checkRateLimit()` writes a row per request and does a full window scan per request — no pruning, ever
**File:** `src/lib/rate-limit.ts:14-31`, model `RateLimitEvent` in `prisma/schema.prisma`

Every rate-limited action (login attempts, password reset requests, the digest quota counter itself,
etc.) does an unconditional `INSERT` followed by a `findMany` over all rows for that key in the
window (line 21-22), fetching full row objects just to read `.length` and the oldest `createdAt`.

- **No cleanup job exists anywhere in the repo.** `grep` for `rateLimitEvent.delete`/`deleteMany`
  across `src/lib` and `src/app/api` returns zero hits, and there is no `/api/cron/*` route that
  prunes `RateLimitEvent` or `UsageEvent`. Every single rate-limited request that has ever hit
  production is still a row in this table. At 10,000 active users hitting login, password-reset,
  and the digest-quota key repeatedly, this table grows unbounded and the per-request `findMany`
  scan (even though the `key` presumably has an implicit index need — see H1) gets slower every
  month, permanently, with no self-healing mechanism.
- `UsageEvent` (RESUME_ANALYSIS/COACH_MESSAGE/COVER_LETTER/VOICE_INTERVIEW gating, `src/lib/usage.ts`)
  has the exact same pattern: `getUsageStatus()` (line 53-57) does `findMany` selecting every event
  row in the (up to 7-day, for voice interviews) window rather than a `count()`, and there is no
  pruning cron for `UsageEvent` either.
- Before/after estimate: assuming ~5 rate-limited actions/user/day at 10k DAU, `RateLimitEvent` grows
  by ~50,000 rows/day (~1.5M/month, ~18M/year) with no deletion, ever. `UsageEvent` grows similarly
  bounded by AI feature usage. Both are indexed (`@@index([key, createdAt])` at schema.prisma:1043,
  presumably a similar index exists on `UsageEvent` — verify), so lookups stay reasonably fast via
  the index, but table bloat still costs autovacuum overhead, backup size/time, and Prisma round-trip
  payload size as `findMany` (not `count`) pulls full rows instead of just a count.

### C3. `/app/opportunities` (the main browse/search page) has no `take`/pagination and is not cached
**File:** `src/app/app/opportunities/page.tsx:65-91`

Contrast this directly with the homepage (`src/app/page.tsx:66-73`), which wraps its
`prisma.opportunity.findMany` in `getOrSetCache(CACHE_KEYS.FEATURED_OPPORTUNITIES, 300, …)` (Redis,
5-minute TTL, see `src/lib/cache.ts`) and takes only 4 rows. The full opportunities search/browse
page:
- Has **no `take`/`skip`** on its `prisma.opportunity.findMany` call — it fetches every row matching
  the filter (which can be as broad as "all PUBLISHED, non-expired opportunities" with no filters
  applied) on every single request, unbounded.
- Is **not cached** — no `getOrSetCache` wrapper, unlike the homepage's featured/stats queries. It's a
  Server Component executing Prisma directly on every request.
- Also runs `getCountryOptions()` (line 22-36, a `SELECT DISTINCT country` raw query) uncached on
  every request, and — when there's a search query — `semanticSearchOpportunities()` (pgvector
  cosine-distance query) also uncached, per request.

This is the single highest-traffic page in the app (it's what "browsing opportunities" *is*) and it's
also the least protected. At 10,000 concurrent users, if even a fraction are browsing/filtering
simultaneously, this is N full, unbounded, uncached Postgres scans per second directly against the
primary — the page most likely to produce a real outage under load, ahead of anything AI-related.

---

## High

### H1. No explicit connection pool sizing / no evidence of PgBouncer-mode tuning for serverless concurrency
**File:** `src/lib/prisma.ts:1-7`, `prisma/schema.prisma:9-13`

The datasource block correctly separates `url` (pooled, presumably Supabase's PgBouncer connection
string on port 6543) from `directUrl` (used for `db push`/introspection, port 5432) — this is the
right shape for Prisma + Supabase. However:
- `src/lib/prisma.ts` instantiates `new PrismaClient()` with zero explicit `datasources.db.url`
  connection-limit tuning and no `connection_limit`/`pool_timeout` query params visible in code (they'd
  need to live in the `DATABASE_URL` env var itself, which isn't checked into the repo — verify in
  Vercel's env var dashboard, not visible to this audit).
- Prisma's default connection pool size when unconfigured is `num_physical_cpus * 2 + 1` **per Prisma
  Client instance** — and on Vercel, each concurrent serverless function invocation instantiates its
  own process (the `globalForPrisma` singleton pattern here only dedupes within a single warm
  lambda instance, not across concurrent invocations). At 10,000 concurrent requests hitting
  Prisma-touching routes, this can trivially open thousands of simultaneous Postgres connections
  even through PgBouncer's transaction-mode pooling, unless `DATABASE_URL` explicitly caps
  `connection_limit=1` (the standard advice for Prisma+serverless+PgBouncer) — cannot confirm from
  code alone since the value lives in an env var. **Action item for someone with env access:** check
  `DATABASE_URL` for `connection_limit` and `pgbouncer=true` params, and Supabase's pooler dashboard
  for max client connections vs. Vercel's expected peak concurrent function count.

### H2. `Opportunity.category`/`country`/`deadline` each get their own single-column index, but no composite covering common combined filters
**File:** `prisma/schema.prisma:495-516`

`@@index([status, createdAt])`, `@@index([category])`, `@@index([country])`, `@@index([deadline])`,
`@@index([submittedBy])` are all present and reasonably justified by inline comments. However, the
`/app/opportunities` page (see C3) filters on `status` + up to 4 of `category`/`country`/`remote`/
`deadline`/text-search simultaneously (lines 66-84) — Postgres can only efficiently use one index per
table scan branch without a bitmap-and across several indexes, which is workable but not as fast as a
composite covering the actual common combination (e.g. `[status, category, deadline]`). Not urgent on
its own — C3 (pagination + caching) matters far more — but worth revisiting once C3 is fixed and query
patterns stabilize.

### H3. AI provider fallback chain has no per-call timeout — a slow/hanging provider blocks the whole chain
**File:** `src/lib/ai.ts:133-150`

`chatWithFallback()` iterates `PROVIDERS` and `await`s each `provider.chat()` call with no `AbortSignal`/
timeout wrapper. `fetch` calls to Gemini/OpenRouter/Mistral (lines 67-107) have no explicit timeout, and
the Groq SDK call (line 49-56) also has no per-call timeout override. If Groq (the primary, and the
only provider with a real free-tier ceiling likely to be hit first at 10k-user scale) starts
degrading — slow responses rather than hard errors — every request waits out Groq's full response time
before even attempting Gemini, serially. Under a real spike in AI feature usage (resume analyzer,
coach, cover letter — three separate features all funneling through this one file per CLAUDE.md), a
degraded primary provider turns into compounding latency across the whole fallback chain rather than a
fast failover, and Vercel functions calling this (several with no `maxDuration` override, others
capped at 60s for AI routes per `src/app/api/interviews/*`) risk running out the function timeout
mid-fallback rather than actually reaching a working provider.

### H4. Per-user AI usage limits exist but are enforced per-feature-call-site, not centrally, and free-tier limits are extremely tight relative to expected 10k-scale traffic patterns
**File:** `src/lib/usage.ts:9-14`, `LIMITS = { RESUME_ANALYSIS: 1, COACH_MESSAGE: 5, COVER_LETTER: 1, VOICE_INTERVIEW: 1 }`

This is by design (intentionally tight per the inline comment, to drive upgrades) and PREMIUM/ADMIN
bypass entirely (line 46-49) — not a bug. Flagging as High rather than a finding to fix because at
10,000 concurrent free-tier users, if even 1% attempt a resume analysis in the same rolling 24h window,
that's 100 calls gated correctly by `usage.ts`, but each gate check itself still costs a `findMany`
scan of `UsageEvent` (see C2 — should be `count()`), and PREMIUM users have **zero** usage ceiling at
all (`isPremium` short-circuits to `{ allowed: true, ... }`, line 47-49) — a compromised or scripted
premium account (or enough premium accounts) could drive unlimited AI provider spend with no backstop
in this file. Worth a hard ceiling even for premium (e.g. "fair use" cap) before scale amplifies the
blast radius of a single leaked premium credential.

### H5. Team chat / live chat / admin shell polling intervals are aggressive and panel-wide
**File:** `src/components/layout/AdminShellClient.tsx:14,92,128` (5s, two separate intervals — unread
badge + something else), `src/app/admin/(dashboard)/team-chat/ChannelView.tsx:14,102` (3s),
`src/app/admin/(dashboard)/team-chat/ThreadPanel.tsx:9` (3s), `src/app/admin/(dashboard)/live-chat/
LiveChatClient.tsx:11,31` (3s), `src/components/HelpWidget.tsx:16,73` (3s), `src/components/ui/
ApplicationMessageThread.tsx:21` (4000ms hardcoded, not a named constant)

These are all admin-side (Team Chat, Live Chat support console) or scoped to one active conversation
(`HelpWidget`, `ApplicationMessageThread`), so they scale with **admin headcount** and **concurrently
open conversations**, not with the full 10,000-user base directly — the actual load concern is
different from what the task description implies. That said:
- `AdminShellClient` polls the unread-channels aggregate **on every admin page**, panel-wide, every
  5 seconds, per CLAUDE.md's own description ("polls the aggregate `/api/admin/channels/unread`
  panel-wide... regardless of which admin page is open"). With N admins online, that's N requests/5s
  regardless of whether any admin is actually looking at Team Chat — a fixed background load
  proportional to staff headcount, not user count, but still worth lowering (10-15s) or moving to a
  push-based signal (SSE/websocket) if admin headcount grows.
- `HelpWidget` (customer-facing, 3s poll) is the one genuinely proportional to the 10,000-user figure —
  every user with an open support widget polls every 3 seconds. At even 200 concurrently-open support
  widgets (2% of 10k), that's ~67 req/s sustained just for "any new messages?" checks, each a DB read.
  Not catastrophic on its own, but combined with C2/C3's unindexed-scan risk, this is exactly the kind
  of steady background load that turns a marginal DB into a saturated one during a traffic spike
  elsewhere.

---

## Medium

### M1. Embedding backfill (`backfillMissingEmbeddings`) is intentionally throttled but fully serial
**File:** `src/lib/vector-search.ts:53-70`

`for (const { id } of missing) { await updateOpportunityEmbedding(id); await sleep(300); }` — correct
and deliberate (300ms sleep to respect Gemini's free-tier rate limit, per the inline comment), but
worth flagging that this makes embedding backfill a slow, serial, request-blocking operation if ever
called synchronously from a request path rather than a cron/background job. At 10k scale with a larger
opportunity catalog (more crawled/AI-drafted content), a `limit=25` batch takes ~7.5s minimum
(25 × 300ms) plus provider latency per call — fine for a cron, would be a problem if any admin-facing
"backfill now" button calls this inline without its own timeout headroom (`maxDuration` not checked
for this specific route in this pass — verify the route wrapping this function has one).

### M2. `notifyInstantSubscribers` fires-and-forgets email sends inside a loop with only a quota check, no concurrency cap
**File:** `src/lib/notification-engine.ts:81-96`

Each iteration calls `sendOpportunityDigestEmail(...).catch(...)` without `await`ing it (line 92) —
so a popular opportunity in a category with many INSTANT subscribers fires all its Resend calls
concurrently in a tight loop bounded only by the per-recipient quota check happening synchronously
before each fire. This is more resilient than C1's fully-sequential pattern, but with no concurrency
cap, a burst of concurrent outbound Resend API calls could itself hit Resend's own rate limits
(separate from the app's own 80/day *budget*, which is a count, not a concurrency limiter) — worth
capping concurrent in-flight sends (e.g. batches of 5-10) once volume grows.

### M3. Team chat / crawl-queue file & attachment uploads pass through the serverless function body, not a signed direct-upload URL
**File:** `src/lib/supabase.ts:253` (25MB cap, `uploadTeamChatFile`), similar pattern implied for
`application-documents` bucket per CLAUDE.md's own description ("following the same private-bucket-
plus-signed-URL shape as `application-documents`")

Uploads are capped at a reasonable 25MB, but the described flow re-encodes images and validates type
via `matchesDeclaredType`/`checkFileReputation` server-side — meaning the full file body transits the
Vercel function (ingress) before being forwarded to Supabase Storage (egress), rather than the client
uploading directly to a Supabase signed upload URL. At 10k users this isn't a correctness problem, but
every large concurrent upload occupies a serverless function's execution time and memory for the
full transfer + re-encode duration rather than a fire-and-return pattern — worth moving to
client-side direct-to-Supabase upload with server-side validation on a follow-up webhook/HEAD check,
if uploads become a meaningfully large fraction of traffic.

### M4a. Additional smaller N+1s confirmed by targeted search (all bounded batches, low individual risk, worth batching on general principle)
- `src/app/api/admin/process-crawl-queue/route.ts:82-102` — nested loop, per-draft `prisma.opportunity.create` instead of `createMany`, capped at 5 queue items/run.
- `src/lib/vector-search.ts:64-69` (`backfillMissingEmbeddings`, feeding `updateOpportunityEmbedding` at line 27) — per-id `prisma.opportunity.findUnique` inside an intentionally-serial, rate-limit-throttled loop (see M1); the read itself could be a single upfront `findMany({ id: { in } })` even though the AI calls stay serial.
- `src/app/api/cron/synthetic-checks/route.ts:222-230` — per-application match-score backfill; `computeApplicationMatchScore` (`src/lib/match-score.ts:41,67,76,113`) does up to 4 DB calls per application, 20 times/run.
- `src/app/api/cron/synthetic-checks/route.ts:113-117` — per-opportunity image-rehost update loop, not collapsible into `updateMany` since each row gets a distinct URL, but still N sequential writes, capped at 20/run.

Positive finding for balance: `src/app/api/admin/channels/route.ts`, `src/app/api/admin/dm/route.ts`, and `src/lib/homepage-stats.ts` all show evidence of a *previous* N+1 having already been fixed (explicit code comments describing the batched `findMany({ in: [...] })` + in-memory grouping replacement, and one citing a prior connection-pool-exhaustion incident from an over-eager `Promise.all`) — the pattern to replicate for C1's digest loop already exists elsewhere in this codebase.

### M4. Nightly crawl and `process-crawl-queue` have no visible idempotency/dedup guard against a double-trigger
**File:** `.github/workflows/crawl.yml` (scheduled + `workflow_dispatch` manual trigger both enabled),
`src/app/api/admin/process-crawl-queue` (not read in this pass — flagged for follow-up)

The crawl workflow allows both a scheduled run and a manual `workflow_dispatch` — if a manual re-run
overlaps a scheduled run (or someone double-clicks "Run workflow"), two crawlers could write
concurrently to `RawCrawlResult` via the same plain Postgres connection described in CLAUDE.md. Did
not verify whether `RawCrawlResult` writes are dedup'd on URL/content hash or whether
`process-crawl-queue`'s "turn unprocessed rows into AI_DRAFT opportunities" step guards against
processing the same row twice under concurrent invocation (e.g. `processed` flag with a
`SELECT ... FOR UPDATE SKIP LOCKED`-style claim, vs. a plain `WHERE processed = false` read-then-write
race). Worth a dedicated follow-up read of `src/app/api/admin/process-crawl-queue/route.ts` and
`scripts/crawl.py`'s write path before scaling crawl frequency/source count.

---

## Low

### L1. `getClientIp` trusts `x-forwarded-for` directly with no allowlist of trusted proxy hops
**File:** `src/lib/rate-limit.ts:34-36`

Not a scale issue on its own, but relevant to C2: if `x-forwarded-for` can be spoofed by a client
(depends on whether Vercel's edge strips/overwrites it before the app sees it — likely safe on Vercel
specifically, but worth confirming), an attacker could generate unlimited distinct rate-limit `key`
values cheaply, accelerating C2's unbounded `RateLimitEvent` growth deliberately rather than just
organically.

### L2. Raw `<img>` tags still present alongside `next/image` usage
**File:** 8 files under `src/app`/`src/components` still use `<img>` (grep count) vs. 5 using
`next/image` — did not enumerate every file in this pass (low-signal without also checking whether
those are intentionally external/data-URI images `next/image` couldn't help with, e.g. AI-generated
preview thumbnails). Static images served via raw `<img>` skip Next's automatic resizing/format
negotiation (`next.config.js`'s `remotePatterns` is scoped to `**.supabase.co` only, so any raw `<img>`
pointing at Supabase-hosted content is leaving free optimization on the table). Re-run
`grep -rln "<img" src/app src/components` and check each hit once a working `npm run build` is
available to see actual bundle/LCP impact before prioritizing.

### L3. `package.json` dependency list is reasonably lean (27 prod deps)
No obviously bloated dependency stands out — `framer-motion`, `rrweb`/`rrweb-player` (PostHog session
replay) are the heaviest, both plausibly acceptable if code-split to routes that use them. Could not
confirm actual first-load JS per route without a working `npm run build` in this environment — treat
this as "no red flag found by inspection," not "confirmed fine," and re-check with real build output.

---

## Summary table

| # | Severity | Area | One-line finding |
|---|----------|------|-------------------|
| C1 | Critical | Cron / N+1 | Digest email cron: N+1 query per subscriber, sequential, no `maxDuration` override — will time out at 10k scale |
| C2 | Critical | Rate limiting | `RateLimitEvent`/`UsageEvent` grow forever, zero pruning cron exists anywhere in the repo |
| C3 | Critical | Caching / DB | Main opportunities browse page: no pagination (`take`), not cached, unlike the homepage |
| H1 | High | Connection pooling | No visible `connection_limit` tuning for Prisma+serverless+PgBouncer; verify via env vars |
| H2 | High | Indexing | Composite filter combos on `/app/opportunities` not covered by a single composite index |
| H3 | High | AI throughput | No per-provider timeout in `src/lib/ai.ts`'s fallback chain — a slow primary blocks failover |
| H4 | High | AI cost control | PREMIUM/ADMIN have literally zero usage ceiling; usage checks scan rows instead of counting |
| H5 | High | Polling | `HelpWidget` 3s poll is the one truly proportional to 10k users; admin polling scoped to staff headcount |
| M1 | Medium | Embeddings | Backfill is serial/throttled by design — fine for cron, risky if ever called inline |
| M2 | Medium | Notifications | Instant-subscriber email fan-out has no concurrency cap |
| M3 | Medium | File uploads | Uploads transit the serverless function body instead of direct-to-Supabase |
| M4 | Medium | Crons | No confirmed idempotency guard against overlapping scheduled + manual crawl triggers |
| L1 | Low | Rate limiting | `x-forwarded-for` trusted without an explicit proxy allowlist |
| L2 | Low | Frontend | Raw `<img>` tags remain alongside `next/image` in ~8 files |
| L3 | Low | Bundle size | No obvious dependency bloat by inspection; couldn't run a real build in this environment |

**Top 3 to act on first if this were a fix pass:** C3 (opportunities page pagination + caching — the
highest-traffic, least-protected page in the app), C2 (add a pruning cron for `RateLimitEvent`/
`UsageEvent` and switch usage checks to `count()`), C1 (batch the digest cron instead of one query per
subscriber).
