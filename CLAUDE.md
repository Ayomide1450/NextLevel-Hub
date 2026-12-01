# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

NextLevel Hub — a Next.js 15 (App Router) career/opportunity platform: discover, prepare for, and apply
to scholarships, jobs, internships, grants, and fellowships. Three distinct account types share the
codebase: regular users (customer-facing `/app/*`), recruiters (`/recruiter/*`), and staff admins
(`/admin/*`, a completely separate identity from customer accounts).

## Commands

```bash
npm run dev             # start dev server
npm run build            # production build
npm run lint              # next lint
npm run typecheck        # tsc --noEmit
npm run test               # vitest run (single run, CI mode)
npm run test:watch      # vitest watch mode
npx vitest run src/lib/__tests__/rate-limit.test.ts   # run a single test file
```

Database (Prisma + Postgres/Supabase):
```bash
npx prisma generate            # regenerate client after schema.prisma changes
npx prisma migrate dev          # local dev: creates a named migration file under prisma/migrations/ and applies it locally
npx prisma db push               # quick local prototyping ONLY (throwaway schema experiments) — never the path to prod anymore, see below
npx prisma db seed                # seed 8 sample opportunities (prisma/seed.js)
npx prisma studio                  # browser-based DB editor — also how you promote a user to ADMIN role or AdminUser row
```

There ARE now Prisma Migrate history files (`prisma/migrations/`) — production schema changes go through
Prisma Migrate, not `db push`. `prisma/migrations/0_baseline/` is a one-time snapshot of the schema as it
existed before this switch (see `prisma/BASELINE-MIGRATION-RUNBOOK.md` for the one-time step required
against prod before this took effect). Day-to-day: edit `prisma/schema.prisma`, then run `npx prisma
migrate dev --name <description>` to generate a reviewable `.sql` file under `prisma/migrations/<timestamp>_<name>/`
and apply it to your local dev DB — commit that file alongside your schema change. `npx prisma db push`
still works for quick, throwaway local experiments where you don't want a migration file yet, but it is
no longer what reaches production: `.github/workflows/prod-schema-push.yml` runs `prisma migrate deploy`
against prod on every push to `main` that touches `prisma/migrations/**` (not `schema.prisma` alone —
editing the schema without a corresponding migration file no longer does anything to prod). That workflow
also greps new migration `.sql` files for destructive patterns (`DROP TABLE`, `DROP COLUMN`, narrowing
`ALTER COLUMN ... TYPE`, `SET NOT NULL`) and fails the deploy unless the commit message contains
`[allow-destructive-migration]`.

Backups: Supabase's free tier has **no platform-level automated backups** (that's a Pro-tier-only
feature) — `.github/workflows/db-backup.yml` runs a daily `pg_dump` against prod and uploads it as a
GitHub Actions artifact (90-day cap, stopgap only) as the actual backup mechanism. See
`prisma/BACKUP-RESTORE-RUNBOOK.md` for how to restore from one, and how to test the restore path.

When editing `prisma/schema.prisma`, run `npx prisma generate` before typechecking or the client types
will be stale.

CI (`.github/workflows/build-check.yml`) runs lint, typecheck, and test as parallel jobs, then build only
if all three pass. Match that locally before pushing: `npm run lint && npm run typecheck && npm run test`.

## Architecture

### Three separate identity systems, one Auth.js instance

- **Customer accounts** — `User` model, `Role` enum (`USER` / `PREMIUM` / `RECRUITER`). Recruiter is a
  *role* on the same `User` row, not a separate account type — see the middleware note below on why that
  matters.
- **Admin accounts** — entirely separate `AdminUser` model, own login at `/admin/login`, own credentials
  provider (`admin-credentials`), and its own three/four-tier rank hierarchy (`AdminRole`: `STAFF` <
  `MANAGER` < `MASTER` < `WEB_MASTER`, see `src/lib/admin-roles.ts`). An admin does not need, and by
  default won't have, a `User` row at all.
- Both identities flow through the *same* NextAuth instance (`src/auth.ts`), distinguished at the JWT
  level by `token.accountType` (`"admin"` vs `"user"`), set based on which Credentials provider fired.

`src/auth.config.ts` vs `src/auth.ts`: the config file holds only the Edge-safe subset (JWT/session
callbacks, zero providers) because `proxy.ts` runs in the Edge Runtime and can't bundle
bcryptjs/Node crypto. `src/auth.ts` spreads that config and adds the full provider list (Google,
LinkedIn, two Credentials providers, plus duplicate `google-login`/`linkedin-login` provider IDs used
only by the login page — Auth.js's `signIn` callback can't tell which *page* triggered a sign-in, so
distinguishing "let Google create a new account from signup, but not from login" requires registering
the provider twice under different IDs). If you touch the `jwt`/`session` callbacks or the `pages`/
`session` config, keep both files in sync — they're copied verbatim by design, not shared by import.

`src/proxy.ts` (renamed from `middleware.ts` — Next.js 16's naming convention, same Edge Runtime behavior)
is the single access-control chokepoint for `/app/*`, `/admin/*`, `/recruiter/*`. It
also assigns a long-lived device-id cookie (`nlh_device_id`) on every non-API page visit, and enforces
maintenance mode (`MAINTENANCE_MODE=true` env var). A `Role: RECRUITER` user hitting `/app/*` gets
redirected to `/recruiter/dashboard` — this exists specifically because recruiter is a role on the same
`User` row as a normal account, so without this check a recruiter could reach `/app/settings` and delete
the account that their recruiter identity also lives on.

### Device-trust / new-device verification

Credentials login (email/password only — OAuth providers do their own device checks) runs an extra
device-recognition step in `src/auth.ts`'s `authorize()`: an unrecognized device pauses login and emails
a 6-digit code (`src/lib/device-trust.ts`, `TrustedDevice` / `LoginVerificationCode` models) instead of
completing sign-in immediately. This is deliberately fail-open — any error in that path (DB hiccup,
missing migration, IP volatility) logs and lets the real credentials through rather than ever bricking a
legitimate login. Device identity is a stable cookie assigned by middleware, not an IP/user-agent hash
— IP hashing was tried first and caused a real lockout on Vercel's edge network / mobile carriers, where
the same device can report a different IP between requests.

### AI abstraction with automatic multi-provider fallback

`src/lib/ai.ts` is the single entry point every AI feature (Resume Analyzer, Cover Letter Generator, AI
Coach) must go through — never call a provider SDK/API directly from a route. Provider order: Groq
(primary) → Gemini → Cerebras → Cloudflare Workers AI → OpenRouter → Mistral, each skipped if its API key
isn't set, and reorderable at runtime via the `AI_PROVIDER_ORDER` env var (comma-separated names) so a
provider that starts returning degraded output can be demoted from the dashboard without a deploy. Add a
key, get automatic fallback, zero code changes elsewhere.

**Six providers is the shallow half of surviving an outage or an exhausted free tier.** Three things do
more. (1) **Transient failures are retried on the same provider** with jittered backoff, honouring
`Retry-After`; only permanent errors (bad key, renamed model, 400) fall straight through. An earlier
version treated a 429 as a dead provider and burned the whole chain on a one-second blip. Jitter matters
because Vercel runs concurrent instances that would otherwise retry in lockstep and re-trip the same
limit. (2) **No AI call belongs on a user's critical path** — architectural, not in this file; the
assessment battery is the worked example, with three of four sections served from repo banks so a provider
outage cannot touch a candidate sitting a test. (3) **A total failure is legible**: the thrown error
carries every provider's message, because the failure most likely to hide is five providers silently
404ing on renamed models while everything quietly lands on the sixth — which has happened (see handoff
Round 35). `generateJson` also strips a leading ```json fence, since the smaller free-tier models honour
JSON mode inconsistently and a SyntaxError on otherwise-perfect JSON is self-inflicted.

**Every `generateJson` caller must put the literal word "json" somewhere in its messages.** Groq returns
HTTP 400 without it, and because several callers are fire-and-forget the only symptom is a feature that
silently never produces anything — which shipped once (`buildRubricPrompt`, pinned by a regression test).

Two entry points: `generateChatReply()` (plain text) and
`generateJson<T>()` (JSON-mode, caller validates the parsed shape). Despite the README/package.json
mentioning OpenAI, the app does **not** use OpenAI — Groq is the real primary provider.

Embeddings (`src/lib/embeddings.ts`) are a separate concern from chat, backed by Gemini's
`gemini-embedding-001` at 768 dimensions — Prisma has no native vector scalar, so `Opportunity.embedding`
(a pgvector column) is read/written only via `$executeRaw`/`$queryRaw`, never through the normal Prisma
client API. See `src/lib/vector-search.ts` for how it's queried.

### Opportunity deletion approval chain

Opportunities are never hard-deleted by non-MASTER admins. `STAFF` requests a deletion → `MANAGER`
recommends it upward → `MASTER`/`WEB_MASTER` gives final approval. Tracked via plain string columns on
`Opportunity` (`deletionRequestedBy`, `deletionRecommendedBy`, etc.) rather than a relation to
`AdminUser`, so admin accounts can be rotated/deleted without cascading into opportunity history. The
same checks-and-balances pattern shows up again in `SecurityActionRequest` (STAFF/MANAGER can't
unilaterally suspend/force-reset/logout a user — only MASTER+ can act immediately, everyone else must
request and get sign-off).

### Rate limiting and usage metering

Both are DB-backed (`RateLimitEvent`, `UsageEvent` models), not in-memory — required because Vercel runs
multiple concurrent serverless instances that don't share memory. `src/lib/rate-limit.ts`'s
`checkRateLimit()` uses a sliding window: it counts rows in the trailing window rather than a
midnight-resetting counter, so there's no cron needed to "reset" anything. `UsageEvent` (one row per
billable AI action — `RESUME_ANALYSIS` / `COACH_MESSAGE` / `COVER_LETTER`) works the same way and is what
gates free-tier usage limits per `src/lib/usage.ts`.

### Payments and premium

Two independent providers — Paystack (NGN) and NOWPayments (crypto/USD) — both funnel into the same
`grantPremiumForReference()` in `src/lib/premium.ts`, which is idempotent and extends (not replaces)
`User.premiumUntil` based on the purchased tier's duration (`src/lib/pricing.ts`). Each provider verifies
success its own way (webhook is authoritative; the callback page redirect is best-effort UX) before
calling the shared grant function. Stripe is not integrated and has no environment variable placeholder.

### Content pipeline: scheduled crawl → AI extraction → review (or auto-publish)

The pipeline lives entirely inside the Next.js app — no Python, no GitHub Actions (the original
`scripts/crawl.py` + `.github/workflows/crawl.yml` nightly crawler was deleted after GitHub's free-minute
quota silently starved it for 9 nights and 17 published listings' deadlines quietly expired; see
`handoff.md`). Sources are admin-managed `OpportunitySource` rows (`prisma/seed-opportunity-sources.ts`
does the one-time import; `/admin/opportunity-sources` is the UI).

**Scheduled acquisition** (`src/lib/scheduled-crawl.ts`'s `runDueSourceCrawl()`): piggybacks as the LAST
step of the daily `synthetic-checks` Vercel cron (`src/app/api/cron/synthetic-checks/route.ts` — Vercel
Hobby caps the project at 2 cron jobs and both slots are taken, so it can't have its own entry). The same
route is also pinged hourly by an external cron-job.org health-check (one-time setup in
`CRON-JOB-ORG-SETUP.md`, replacing the deleted `.github/workflows/health-check.yml` so zero GitHub
Actions minutes are spent), so a source is picked up within an hour of becoming due — due-ness is
computed per source from `lastCrawledAt + crawlFrequencyHours`, oldest-first, max 4 sources per run, under
a hard 22s budget shared with the rest of that route. `method: "RSS"` sources fetch the feed and crawl up
to 2 *new* item pages per run (items already fetched within the source's frequency window are skipped);
`method: "HTML"` (and any future method) fetches the page itself via `src/lib/crawl-fetch.ts`
(SSRF-validated fetch → Readability → turndown → capped markdown). Failures still bump `lastCrawledAt`
(a dead source shouldn't eat every budget slot) and land in `CrawlRun`.

**Extraction / dedup / change detection** (`src/lib/crawl-queue.ts`'s `processOneRawCrawlResult()`,
shared by the scheduled crawl and the ad-hoc "Crawl a URL now" button → `src/lib/adhoc-crawl.ts`):
markdown → `generateJson` AI extraction (never invent a fact; genuinely AI-extracted `applyUrl` passes
`src/lib/validate-external-url.ts`'s SSRF guard) → sha256 `RawCrawlResult.contentHash` no-op if unchanged
→ `src/lib/opportunity-dedup.ts`'s `findMatchingOpportunity()` (exact URL, then Jaccard title similarity
within the same organization) → new listing or in-place draft update; a changed *published* opportunity
writes `OpportunityChange` rows + `hasPendingSourceChanges: true` instead (live fields untouched until an
admin applies/dismisses via `SourceChangesPanel`). `freshness: "UNCLEAR"` → `Opportunity.freshnessFlag`
badge on `/admin/opportunities`; `freshness: "EXPIRED"` is never imported. Every step logs a `CrawlRun`
(`phase: "FETCH"` for the source loop, `"EXTRACT"` for what the AI pipeline did) powering
`/admin/crawler-monitoring` (MANAGER+).

**Auto-publish gate** (trusted sources only): a source with `autoPublish: true` publishes straight to
`PUBLISHED` — *only* when every check passes: freshness `CURRENT`, deadline not past, `applyUrl` present
and validated, dedup clean, and the existing row's status is `AI_DRAFT`/`PENDING` (never `REJECTED`).
Everything else lands in the `AI_DRAFT` review queue as always. On publish (auto or manual via
`POST /api/admin/opportunities/[id]/review`) the app fires `updateOpportunityEmbedding`,
`notifyInstantSubscribers`, and featured/trending cache invalidation. Ad-hoc crawls never auto-publish.
Review UI is the existing `/admin/opportunities` list + edit page (`ImportReviewPanel`, Publish/Reject) —
deliberately not a separate page.

### AI Interview: self-practice, recruiter screening, and company-referred candidates

`src/lib/voice-interview-ai.ts` is the engine for all three, and is deliberately **stateless** — Vercel
functions share no memory, so every call is handed the full turn history reloaded from Postgres;
`InterviewSession`/`InterviewTurn` rows are the only state. One prompt builder per `InterviewType` in
`PROMPT_BUILDERS`; only `HR` and `CUSTOM_FROM_JD` have one, every other enum member is declared but
unsupported (the exported functions throw a clear error). Adding interview type #3 means one entry in
that map and nothing else. Questions are spoken via Groq Orpheus TTS (`/speak`, falls back to browser
`speechSynthesis` on any failure), answers transcribed via Groq Whisper (`/transcribe`).

Three flavours, distinguished entirely by which columns on `InterviewSession` are set:
- **Self-practice** — `userId` only. Audio-only, charges the candidate's weekly `VOICE_INTERVIEW` quota.
- **Recruiter screening** — `userId` + `applicationId` + `requestedByRecruiterId`. The candidate applied
  to a posting here. Does *not* charge their practice quota.
- **Company-referred** — `externalCandidateId` + an `InterviewInvite`, no `userId` at all. For companies
  that recruit off-platform (LinkedIn) and want only the interview step.

**`InterviewSession.userId` is nullable**, and exactly one of `userId`/`externalCandidateId` is set —
enforced in `src/lib/interview-actor.ts`, not by a DB constraint (Prisma can't express a CHECK). Every
interview route calls `authorizeInterviewSession(id)` from that module rather than doing its own
ownership check; there are seven of them.

That function decides **which identity to check from what the session is**, never from whichever login
happens to be in the browser. Getting this backwards was a real, user-reported bug: an earlier version
resolved the caller first and preferred a signed-in platform `User` over the candidate cookie, so a
recruiter testing their own invite link in the browser they were already logged into hit a flat "Not
found" immediately after entering a valid code — identified as a User, then checked against a session
whose `userId` is null. Branching on the session removes the precedence question entirely and is tighter
in both directions (a candidate cookie can't open a user's session either). See
`src/lib/__tests__/interview-actor.test.ts`, which pins both directions.

**Company-referred candidates have no `User` row and never touch NextAuth.** `InterviewInvite` carries a
32-byte token plus a sha256'd 6-digit code; `CandidateSession` is an opaque `nlh_candidate_sid` cookie
pointing at a DB row. The emailed link carries the code as `?c=`, so the candidate presses one button and
is in — clicking a link from that inbox is already proof they control it, which is all a separately-typed
code established. Typing the code is the fallback for when an email client mangles the URL. That landing
button is also load-bearing technically: browsers only reliably grant camera access off a real user
gesture, so the interview cannot start itself on page load. Both the create and resend routes must build
the URL with `?c=` — a resent link without it silently drops the candidate back to typing a code.
`useSearchParams` on that page forces a `<Suspense>` boundary or the build fails.

Invites are **batched**: one shared role title + JD + settings, up to 25 candidates per request, each
getting their own invite row, token, code, and email. Sends are sequential (concurrent sends trip the
email provider's own rate limit), the rate limit is charged **per invite inside the loop** rather than per
request (`checkRateLimit` writes one row per call, so a batched request would otherwise cost one unit no
matter how many emails it sent — a `cost` param was deliberately NOT added to that shared primitive), and
the response is a per-candidate result array —
`SENT`/`ALREADY_INVITED`/`DUPLICATE`/`INVALID`/`EMAIL_FAILED`/`RATE_LIMITED`/`FAILED` — so one bad row
never sinks the batch. The route still accepts the old single-candidate `candidateName`/`candidateEmail`
shape. A third
Credentials provider was deliberately *not* added — that would drag the whole customer session/middleware
surface along for an identity that must never reach `/app/*`. Candidate pages live at
`/interview/invite/[token]` and `/interview/live/[id]`, outside every gated subtree. Invite creation
requires `profile.companyVerified` — stricter than posting a job, because this endpoint emails a stranger
and asks them to sit in front of their webcam. The role comes from a free-text title + pasted JD
(`CUSTOM_FROM_JD`), never an `Opportunity` row: the company may never have posted the role here.

**Video and integrity signals are only captured for interviews a company reviews** (`externalCandidateId`
or `requestedByRecruiterId` set) — self-practice stays audio-only, since there's nobody to show a video to.
One video clip per answer goes to the private `interview-videos` Supabase bucket, read back only through a
freshly-signed URL. `VoiceInterviewPanel` takes a `recordVideo` prop (default false) and runs **two**
MediaRecorders when it's on: an audio-only one for Whisper (the critical path) and a full video one for
evidence (fire-and-forget, must never block the next question).

**Interview videos expire after 180 days** — `src/lib/interview-video-retention.ts`'s
`sweepExpiredInterviewVideos()`, piggybacked on the same daily `synthetic-checks` cron that already sweeps
expired `SessionReplay` blobs (no free cron slot for its own entry). Only the video blobs and their
pointers go; the transcript, scores, and report are kept, so an old interview degrades to "transcript and
scores, recordings expired" rather than to nothing. `videoDurationMs` is deliberately NOT cleared — that's
what lets the report say a recording existed and expired instead of implying one was never captured, which
would read as a capture bug. Storage deletion happens *before* the DB update on purpose: a failure then
means "deleted late" and the next run retries, whereas clearing pointers first would orphan blobs in the
bucket with nothing left pointing at them. Interviews abandoned mid-way are aged from `startedAt`, since
`completedAt` is null on those forever and they'd otherwise never expire.

**Realtime path (in progress — server half only).** `src/lib/realtime-interview.ts` + the
`realtime-token` and `turns` routes are the start of replacing the button-driven turn loop with a
streaming Gemini Live conversation; see `AI-INTERVIEW-V2-PLAN.md` for the full plan and the research
behind it. Four things to know before touching it:
- **This is the one sanctioned exception to "all AI goes through `src/lib/ai.ts`."** That module is
  text-in/text-out with a Groq→Gemini→OpenRouter→Mistral chain; a bidirectional audio session cannot fit
  that interface. Don't "fix" it by routing audio through `generateChatReply`.
- **The browser connects to Google directly.** A Live session lasts as long as the interview and a Vercel
  function caps at 300s, so a server-side relay would die mid-interview. The server only mints a
  short-lived ephemeral token; audio never touches our infrastructure.
- **The whole session config is baked into that token server-side** (model, voice, system prompt). The
  client sends no configuration. Otherwise a candidate holding a valid token could open a session with
  their own instructions and produce a real-looking transcript of an interview that never happened.
- **Token-mint failure is not an error.** Every failure path returns HTTP 200 `{ realtime: false }` and
  the client falls back to the turn-based interview. On the free tier the concurrency ceiling means
  "someone else is interviewing right now" is an ordinary outcome. The prompt is shared via
  `buildInterviewSystemPrompt`, never forked, so both paths ask the same interview.

**Realtime client** (`RealtimeInterviewRoom.tsx`): no Record/Stop buttons — the mic streams continuously,
the model speaks back, and either side can interrupt. Four things are load-bearing: the setup frame must be
first and must exactly echo what the token locked (the server returns it for this reason); the client sends
one kickoff message so the interviewer opens rather than both sides waiting in silence, guarded so a
reconnect doesn't restart the interview; the connection dies at ~10 min regardless of session length so
reconnect-via-resumption-handle is normal, not an error; and audio is raw PCM (16 kHz in, 24 kHz out), not
MediaRecorder output. Realtime produces ONE continuous recording on `InterviewSession.recordingPath`
instead of per-turn clips — a conversation has no answer boundaries — and the report renders per-turn clips
when present, the session recording otherwise. The retention sweep covers both.

**Both halves of the realtime path are gated by this app's own CSP** (`buildCspHeader` in
`src/proxy.ts`) and both were blocked on first real use. The Live socket origin
(`wss://generativelanguage.googleapis.com`) must be in `connect-src` — that list lives in
`src/lib/csp-connect-origins.ts` so a plain Node test can pin it against `REALTIME_WS_URL`; add new
origins there, not in `proxy.ts`. And the PCM capture worklet is a static asset
(`public/pcm-capture-worklet.js`) rather than a runtime-built Blob URL because
`AudioWorklet.addModule()` is gated by `script-src`, which doesn't allow `blob:` — don't inline it back
without weakening `script-src`, which isn't worth it for one feature.

**Candidate invites expire in 48 hours**, stated verbatim in the invite email — if `INVITE_TTL_MS` in
`interview-invite.ts` changes, that copy must change with it. Resend issues a fresh code *and* a fresh 48
hours, which is the intended recovery path for someone invited on a Friday evening. A candidate also gets
a completion email on finishing, which deliberately says nothing about their score.

**Recruiter teams** (`src/lib/recruiter-team.ts`): a verified recruiter can invite colleagues into their
workspace to read candidate reports. A flat owner→member list, NOT an Organisation model — a real org
entity would mean migrating every recruiter, every `Opportunity.submittedBy`, and the verification flow.
Members **inherit the owner's company verification** (checking their own profile would block every
teammate by definition), only the owner can add people, and the invited email must match the accepting
account so a forwarded link grants nothing. Interview routes filter on
`recruiterId: { in: visibleRecruiterIds }` from `getTeamContext()` rather than each route knowing teams
exist — that's what stops one of them being forgotten and leaking another company's reports. Candidate
de-duplication is team-wide for the same reason.

`src/lib/interview-integrity.ts` turns per-answer counters into report flags, and the governing rule is
that **every signal has an innocent explanation** — thresholds are forgiving, wording is purely
observational, and there is intentionally no `cheated` boolean. `clean` is only true when monitoring
actually worked: an unmonitored interview and a clean one must never render identically. Two limitations
are deliberate and must stay visible in the UI: face detection uses the Chromium-only `FaceDetector`
Shape Detection API (capability-gated via `faceMonitoringSupported`; tab-switch/paste work everywhere),
and the signals are client-reported and therefore defeatable by a modified client — accepted, because
none of it is observable server-side without a native proctoring agent.

### Role-specific timed assessments

The stage after the AI interview. Two shapes share `CandidateAssessment`, split by `kind`:
`TAKE_HOME` (a brief the recruiter writes, answered in text/a file, scored by a human) and
`LIVE_TIMED` (a structured, timed, role-specific test taken in the browser). They share one model
because the invite relation, the candidate's token, the reminder contract and the score columns are all
identical — only the `kind`-specific columns differ, and those are nullable.

**A `LIVE_TIMED` assessment is a FOUR-SECTION BATTERY, not a single test** (`src/lib/assessment-sections.ts`):
English & verbal reasoning → quantitative reasoning → a work-style questionnaire → the role-specific
section, in that fixed order. Roughly 64 items in about 60 minutes. Role last because it is the section
the hiring decision rests on, so the aptitude sections must not eat the attention brought to it; the
work-style section sits third as a deliberate break from being tested. A recruiter can switch sections
off, but **not `ROLE`** — refused at the route, since a battery without it is a generic aptitude test
with the company's name on it.

**Only the ROLE section is AI-generated.** The other three are role-independent by definition ("which
sentence is grammatically correct" is the same question whether the job is nursing or Node.js), so they
come from fixed curated banks in the repo — `assessment-bank-english.ts` (22 items, 12 drawn),
`-quantitative.ts` (21 items, 12 drawn), `-personality.ts` (40 items, 30 drawn). That is not a
cost-saving: **it means nothing on the candidate's critical path calls an AI provider at all.**
Generation happens once, recruiter-side, before anything is sent, where a failure is a retry button
rather than a broken test. Curated items are also simply better here — a model writes plausible-looking
comprehension items with two defensible answers, and a candidate loses a mark to a question that was
broken rather than hard.

**Bank papers are drawn deterministically, seeded on the TEMPLATE id** (`drawPaper` in
`assessment-bank.ts`). So every candidate for one role sits the identical paper (which is what makes
comparing them legitimate), two different roles get different papers (so a leaked paper from one company
isn't another's), and a recruiter's preview is exactly what gets sent. A fixed bank *will* leak
eventually; that's an accepted trade, documented in the module header, and mitigated by the role section
being genuinely unique per template. **Options are shuffled at draw time** and the answer key remapped —
not a nicety: the first draft of the English bank was authored with every correct answer at index 0,
which is a free 100% for anyone who notices, and no amount of care while editing a 60-item file
reliably prevents it. `validateBank` additionally rejects positional options ("all of the above"), run
by a test rather than at runtime since banks are static content.

**Each section has its own clock** (`sectionEndsAt`, `sectionIndex`, and a `sectionsJson` snapshot on
`CandidateAssessment`). One clock across the whole battery lets a candidate spend forty of forty-five
minutes on English and never reach the role questions — producing a report that says nothing about them
and reads like a failure. A section's deadline is stamped when the candidate *enters* it, via an explicit
`POST /api/assessments/[token]/section`, so reading the next section's intro card is free. `attemptEndsAt`
survives as a deliberately loose whole-battery backstop (`+20 min` of slack) whose only job is to stop an
abandoned attempt sitting open forever. Accommodation extra time is distributed **proportionally** across
sections, last section absorbing the rounding remainder so the clocks sum to exactly what the invite email
promised. A section running out **advances**; only the last one submits. `saveAnswer` checks both the
section clock *and* that the question belongs to the current section — without the second check a
candidate could keep answering English from the role section and take its allowance twice.

**Timings come from published aptitude-battery norms, not round numbers**, and `assessment-sections.test.ts`
pins the per-item seconds so retiming a section has to be justified: verbal 30–75s/item, numerical 45–90s
(slower because each item means reading a table first). Personality inventories are conventionally
*untimed* — we can't leave a section untimed inside a server-enforced battery, so the allowance is
generous instead.

**The work-style section is a Big Five profile and is NEVER scored** (`src/lib/assessment-personality.ts`,
item type `LIKERT_5`, scoring mode `TRAIT`). Nothing returns points; there is no total, no percentage and
no overall personality number. The enforcement point is `scoredQuestionsOnly`, called at the top of
`summarizeAssessmentScore` and `suggestRubricScores` rather than trusted from callers — because
`question.points > 0 ? question.points : POINTS_PER_ITEM` appears in two places and a trait item is stored
with `points: 0`, so one that leaked in wouldn't merely be counted, it'd be counted as worth ten marks and
inflate every maximum by 300. The recruiter's override route excludes them for the same reason, and
`toCandidateQuestion` withholds `traitKey` because it is the answer key to the profile in all but name.
Three further rules: **reverse keying is balanced by the blueprint** (three forward + three reverse per
trait, so a yes-to-everything response set lands at the midpoint instead of scoring maximally on all five
— the headline test in `assessment-personality.test.ts`); **a trait with fewer than four answers reports
nothing**, since a mean of two answers renders as authoritatively as a mean of six; and **the output
carries its own caveat**, because these items have no normative sample, so a band is a position against
the scale's midpoint and emphatically not a percentile. Band descriptions are written to be unreadable as
good-or-bad (low agreeableness is "direct, holds a position", not "difficult"), and each trait ships the
interview question it earns you — that's the actual product, a better next conversation rather than a
verdict. **No item may function as a health inquiry**: published neuroticism scales ask about low mood and
panic, which attached to a job application are disability-related questions; every stability item here is
a reaction to a *work* situation instead, and the scale is named Emotional Stability keyed so higher is
calmer rather than Neuroticism keyed so higher is worse. Personality items are also **excluded from the
integrity signals** — the fast-answer signal fires at five seconds and three seconds is an honest time to
tick a Likert box, so including them would flag essentially every candidate.

**Candidates never see marks.** `toCandidateQuestion` does not send `points` (nor `skill`), reversing an
earlier decision whose reasoning was "a candidate is entitled to know what a question is worth" — true
only if they ever see a result, and this product never shows them one. Given that, per-item marks imply a
self-assessment that never arrives and publish the test's weighting; the one legitimate use ("spend longer
on the 20-mark question") doesn't apply when every item is worth the same.

**The question set is a reusable `AssessmentTemplate`, copied onto each candidate's assessment at send
time.** Both halves matter. Shared, so every candidate for a role sits the *same* test — comparing
people on different questions isn't a comparison, and "each applicant got a different AI-generated
test" is indefensible if a rejection is ever challenged. Copied, so a candidate's paper can't change
underneath them while the recruiter edits the template for the next one. `AssessmentQuestion` is owned
by EITHER a template or an assessment, exactly one, enforced in `src/lib/assessment-questions.ts` and
tested rather than by a DB constraint — the same arrangement, for the same reason, as
`InterviewSession.userId`/`externalCandidateId`.

**`src/lib/assessment-roles.ts` is the content strategy for the ROLE section and the only place it
lives.** 16 role families, each declaring a FIXED 10-item mix drawn from exactly seven item types and a
competency list. The AI is told which types to produce; it cannot invent an eighth or decide a sales role
wants a coding question. It is also told, explicitly, that it is writing one section of four and must not
produce reading-comprehension, arithmetic or personality questions — those are covered by the banks.
Zero Next/Prisma imports, so client components and plain-Node tests both import it — same constraint as
`admin-roles.ts` and `interview-stage.ts`. `CODE_SPOT_BUG` is deliberately **objective** (snippet + four
candidate diagnoses, one correct) rather than free text: it tests the same thing without resting a real
person's job on a model's reading of their prose.

**Generation goes through `src/lib/ai.ts`'s `generateJson` like every other AI feature** (this is NOT
the realtime-socket exception) and produces a **draft**. `AssessmentTemplate.reviewedAt` gates
everything: both the send route and the public-link route refuse an unreviewed template. That is the
single enforcement point for the whole "AI writes, human approves" model — without it, generation and
sending collapse into one step and nobody ever reads what went to a stranger.

**The server owns the clock** (`src/lib/assessment-timer.ts`, framework-free so the rule is testable).
`attemptEndsAt` is persisted at start rather than recomputed, so granting extra time can't retroactively
shorten a running attempt. The 12-second grace applies ONLY to *saving* an answer already written, never
to serving a new question — otherwise the grace becomes an extension of the test. Questions are served
only while the attempt is running; a `GET` before start returns none, because otherwise fetching the
landing page is a free untimed preview of the whole paper. `startAttempt` is idempotent via a
conditional `updateMany` on `startedAt: null`, so a refresh returns the same deadline rather than a
fresh one (which would be unlimited time). The client countdown is display only and re-syncs from the
server on every autosave.

**`finalizeAttempt`'s write must stay set-based — nothing inside that transaction may be per-question.**
It originally upserted one answer row per question in a sequential loop, which fit inside Prisma's 5s
default transaction timeout at 7 questions and blew it at 64: every candidate who finished a full
battery got a 500 (`P2028`) at submit, with no way through and no retake. It is now one `createMany`
for missing rows plus `updateMany` grouped by distinct mark, so the statement count is bounded by the
number of distinct marks rather than by the paper's length, with a 20s timeout as headroom. This is
the last write of a test a real person has already sat, so it is also the worst place in the app for a
slow connection to lose. Two things follow: a growing battery must not make this slower, and the same
hazard applies to any future per-answer work (re-scoring, re-flagging) tempted into the same
transaction. A unit test can't pin this without mocking Prisma and then testing the mock — the rule
lives in a comment on the transaction and here.

**Scoring is three distinguishable layers, never one column**: deterministic `pointsAwarded` (MCQ /
spot-the-bug), an `aiScore` *suggestion* against the question's stored rubric, and an `overrideScore`
with the reviewer's id on it. Precedence is override → auto → AI, with the AI last because it is the
only one nothing has verified. `CandidateAssessment.score` is written **only** by a human — the question
"how did this candidate end up with 48?" has to stay answerable months later, including when the answer
is "the model said 6 and the reviewer made it 9". Null from the auto-scorer means "not auto-scorable",
never "wrong"; collapsing those two would render an unreviewed written answer as a failed one.
MCQ_MULTI partial credit subtracts a penalty for wrong picks (otherwise "select everything" is a free
full mark) but floors at zero (negative marking measures risk appetite, not knowledge).

**`src/lib/assessment-integrity.ts` is a deliberate sibling of `interview-integrity.ts`, not a reuse.**
Same governing rule — every signal has an innocent explanation, so no `cheated` boolean, forgiving
thresholds, purely observational wording — but a written test is a paste-heavy medium (so the paste
threshold is 3, not any-paste), it has a clock (so "answered in 4 seconds *and* correctly, repeatedly"
exists as a signal), and it has correct answers. `RAN_OUT_OF_TIME` is in there to **protect** the
candidate: without it, the fairest explanation for an unfinished test is indistinguishable from the
least fair conclusion about them. `clean` is only true when monitoring actually worked, and the
recruiter's report renders clean / flagged / unmonitored as three distinct states.

**Candidates reach an assessment two ways.** A recruiter-issued invite (emailed token), or a shared
`AssessmentPublicLink` pasted into a job post, where the candidate self-registers with their name and
the email they applied with. The public link is its own model rather than a flag precisely because the
identity it produces is **self-asserted** — nobody proved they control that address. That fact is
recorded, not hidden: `CandidateAssessment.publicLinkId` is set, the list and report both say
"self-registered", and a `SELF_REGISTERED` event goes in the trail. Registration still creates an
ordinary `InterviewInvite` at stage `ASSESSMENT`, so these candidates land in the same pipeline, stages
and event trail as everyone else — the link is an entry point, not a parallel system. A public link
**must** carry a use cap or an expiry, refused at creation *and* on update (or the rule is bypassed by
unbounding a bounded link): unbounded, it is an unauthenticated endpoint that writes rows and sends
email, left open long after the role is filled.

Accommodation extra time is a **separate column** from the standard duration, so the report shows both
numbers — "everyone got 30 minutes, this candidate was granted 40" is the defensible record, "this
candidate got 40" is not. Candidate pages (`/assessment/[token]`, `/assessment/apply/[token]`) live
outside every gated subtree, and `/assessment` is exempt from maintenance mode in `src/proxy.ts` for the
same reason `/interview` is, only more so: the deadline runs server-side regardless of what the
candidate can reach, so a lockout mid-attempt doesn't pause the test, it burns it with no retake.

### Notifications

Two distinct systems: `Campaign` (targeted/scheduled outreach to matching users, sent as in-app
`Notification` rows) vs. announcements (broadcast to everyone immediately). Digest emails run off
`NotificationSubscription.lastSentAt` as a sliding cursor via the `/api/cron/send-digests` Vercel Cron job
(see `vercel.json`) — "new" opportunities are just "created after the cursor," no separate tracking
needed. Default frequency is `WEEKLY` given Resend's 100/day free-tier cap; daily/instant are opt-in.

**Delivery confirmation** (`src/lib/email-delivery.ts`): `EmailLog.status` only ever recorded that the
provider *accepted* the send — which is equally true of an accepted send to a typo'd address that reached
nobody. `EmailLog.deliveryStatus` is what the provider later *said happened*, written by webhooks at
`/api/webhooks/email/resend` (Svix-signed) and `/api/webhooks/email/ses` (SNS-signed via
`src/lib/sns-verify.ts`). Four states only: `DELIVERED` / `BOUNCED` / `COMPLAINED` / `DEFERRED`, ranked so
a late out-of-order webhook can't downgrade what's already known. **Null means "not confirmed", never "not
delivered"** — webhooks may not be configured at all, and the UI must keep those distinct or a recruiter
chases someone who already has the email. There is deliberately **no `OPENED`**: it needs a tracking
pixel, most clients block it, and a false "not opened" is worse than no signal. Both endpoints refuse
unsigned requests rather than failing open — an unverified one is a public API for marking any email
bounced. One-time provider setup is in `EMAIL-DELIVERY-SETUP.md`.

### Candidate-reported interview problems

`InterviewIssueReport` + `POST /api/interviews/[id]/report-issue` let the person *sitting* the interview
say something broke, from inside the interview screen (`ReportIssueButton`, mounted in
`VoiceInterviewPanel` and on the finished screen). Candidates have no account, no support chat, and no
reply path except the invite email's Reply-To, so the real alternatives were "email a stranger and wait"
or "abandon it" — both of which reach the company as *a candidate who didn't finish*, with the integrity
report then reading that abandonment as a signal about the candidate. That's exactly backwards when the
cause was our own TTS falling over. Accepted **after** completion too, because the most useful report
("the last question never played and I had to guess") only occurs to someone once they're done. Rendered
*above* the scores and integrity panel on the recruiter's report page, for the same reason.

### Support chat

Polling-based (client asks "any new messages?" on an interval), not a third-party realtime service —
deliberate, to avoid a new signup/API key/cost. `SupportConversation` / `SupportMessage` for
customer-to-admin support; `ApplicationMessage` is the analogous but separate thread scoped to one
recruiter/candidate application (not general chat).

### Internal admin team chat platform

`/admin/team-chat` is a real multi-channel/DM chat platform (`Channel`, `ChannelMember`,
`ChannelMessage`, `ChannelMessageReaction`, `ChannelAttachment`, `AdminTask`/`AdminTaskComment` in
`prisma/schema.prisma`) — it replaced an earlier single-shared-channel scaffold (`AdminMessage`) via a
clean-cutover schema change rather than a data migration, since only test messages existed at the time.
Distinct from the customer-facing support chat above. Same polling-based pattern as everywhere else in
this app, no realtime service: every client component (`ChannelView.tsx`, `ThreadPanel.tsx`) does
full-list GET + POST-append on a `setInterval`.

**Channel structure follows rank, not invented departments** — this app has no department concept
anywhere. Five built-in channels are seeded via `prisma/seed-team-chat-channels.ts` (`general`,
`announcements`, `managers`, `masters`, `web-master`), gated by `Channel.minRank` and `hasAdminRank()`
exactly like every other rank check in the app; `announcements` is read-for-everyone but
post-for-Manager+ only (route-level gate in `POST /api/admin/channels/[id]/messages`, mirroring the
existing Announcement broadcast feature's rank gate). MANAGER+ can also create arbitrary custom channels
and DMs (`isCustom`/`isDm` on `Channel`), which are gated purely by an explicit `ChannelMember` row rather
than rank — there is no rank that grants access to a private channel/DM someone wasn't invited into. See
`src/lib/channel-access.ts` for the single shared visibility check (`getAccessibleChannel`) every
channel/message/attachment/task route calls.

Threads are just `ChannelMessage` rows with `parentMessageId` set (a self-relation, no separate model);
reactions are one row per `(messageId, adminId, emoji)` rather than a JSON blob, so toggling is a plain
upsert/delete instead of a read-modify-write race. Messages are soft-deleted (`deletedAt`, content
blanked) — anyone can delete their own, MANAGER+ can delete anyone's (audit-logged via
`logAdminAction`), matching this app's no-hard-delete convention elsewhere. Files (images/video/PDF/
Word/Excel, 25MB cap) go through a new `team-chat-files` Supabase bucket (`uploadTeamChatFile` in
`src/lib/supabase.ts`, following the same private-bucket-plus-signed-URL shape as
`application-documents`), validated through the existing `matchesDeclaredType` + `checkFileReputation`
chain. `AdminTask` is a lightweight action-item tracker (TODO/IN_PROGRESS/WAITING_REVIEW/COMPLETED/
CANCELLED) that reuses the same `ChannelAttachment` model for its own attachments — MANAGER+ create and
assign, the assignee can only change `status` on their own task.

Unread state is a per-`ChannelMember.lastReadAt` sliding cursor (replacing the old single
`AdminUser.lastReadAdminMessageAt` column) — same "created after the cursor" trick digest emails use, just
keyed per channel instead of one column on the admin row. `AdminShellClient` polls the aggregate
`/api/admin/channels/unread` panel-wide (not just on the team-chat page) so a sidebar badge and an audible
ring (`src/lib/ring-tone.ts`, the same synthesized tone Live Chat uses) fire once per channel that gets a
new message while the admin isn't actively viewing it, regardless of which admin page is open. `HelpWidget`
(the customer help assistant) is explicitly hidden on `/admin/*` routes — it's rendered from the root
layout for every route, but admins use Team Chat instead.

**Explicitly out of scope for now** (see the handoff/plan history for the full reasoning): voice/video
calls, screen sharing, and meeting recording — if built, these should be a third-party embed (Daily.co/
LiveKit/Jitsi) rather than in-house WebRTC, since this app has zero realtime media infrastructure today.
AI features (summaries, smart search, draft replies, translation) should route through `src/lib/ai.ts`'s
existing multi-provider fallback when built. Meeting scheduling/calendar, admin-specific device/session
management (`TrustedDevice`/`LoginVerificationCode` are hard-FK'd to `User` only today, not polymorphic),
and file version history are all undesigned greenfield work, not partially-built gaps.

Every admin account now requires a profile photo (`AdminUser.image`, uploaded via
`/api/admin/profile/avatar` into the same Supabase `avatars` bucket `uploadAvatar()` already serves for
customer accounts). `AdminShellClient` redirects any admin without one to `/admin/profile` until they set
one — enforced client-side in the shell, not the DB, since the column has to stay nullable for admins who
haven't uploaded yet.

### Directory map

- `src/app/(auth)/*` — public login/signup/password-reset pages
- `src/app/app/*` — customer-facing authenticated app (dashboard, opportunities, resume, cover letters,
  applications, coach)
- `src/app/admin/(dashboard)/*` — admin panel, gated by `AdminRole` rank checks
- `src/app/recruiter/(dashboard)/*` — recruiter panel (post jobs, review applicants, analytics)
- `src/app/interview/*`, `src/app/assessment/*` — candidate-facing pages for people with **no account**.
  Outside every gated subtree on purpose (see `src/proxy.ts`), authenticated by a token in the URL
  and/or the `nlh_candidate_sid` cookie — never by NextAuth
- `src/app/api/*` — route handlers, mirrors the three zones above (`api/admin/*`, `api/recruiter/*`,
  plus shared `api/opportunities/*`, `api/ai/*`, `api/payments/*`, `api/cron/*`)
- `src/lib/*` — all business logic and integrations; routes should stay thin and delegate here
- `prisma/schema.prisma` — single source of truth for the data model; read the inline comments before
  changing a model, most non-obvious columns (denormalized fields, plain-string admin references, soft
  deletes) have a "why" documented right above them
- `scripts/` — standalone Python crawler, runs outside the Next.js app entirely

## Conventions worth knowing before editing

- Path alias `@/*` → `src/*` (configured in both `tsconfig.json` and `vitest.config.ts` — the latter uses
  a manual alias instead of `vite-tsconfig-paths`, which breaks on Windows).
- Soft deletes: `Opportunity.deletedAt` + `status` flip, never a hard delete from user-facing code —
  existing `status: "PUBLISHED"` filters already exclude these.
- Denormalization is intentional in several places (`postedByAdminName`, `adminName` on audit logs,
  `AdminAuditLog`) specifically so attribution survives an admin account being deleted later — don't
  "normalize" these into relations.
- Tests live beside what they test in `src/lib/__tests__/`, run under plain Node via Vitest (not
  Next.js's runtime) — keep files like `admin-roles.ts` free of Next/Prisma imports if they're imported
  by both client components and tests.
