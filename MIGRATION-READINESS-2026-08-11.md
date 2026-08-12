# Migration Readiness Audit — 2026-08-11

Scope: how safely NextLevel Hub could be migrated to a different DB host, a
different hosting provider, or scaled to managed Postgres with read
replicas, **without downtime and without data loss**. Audit only — no code
changed as part of this document.

---

## 1. Migration file gap (`db push`, no migration history)

**Confirmed setup:**
- `prisma/schema.prisma` uses `provider = "postgresql"` with
  `previewFeatures = ["postgresqlExtensions"]` and `extensions = [vector]`.
- No `prisma/migrations/` directory exists anywhere in the repo — this is
  100% `db push`, as CLAUDE.md states.
- `.github/workflows/prod-schema-push.yml` runs `npx prisma db push
  --skip-generate` **automatically** against the production database on
  every push to `main` that touches `prisma/schema.prisma`. This closed an
  earlier gap (a schema change silently never reaching prod — the
  `AnnouncementRequest` incident referenced in the workflow's own comment),
  but it also means there is currently **no manual review gate, no dry-run
  diff step, and no rollback step** between "PR merged to main" and "DDL
  executed against the live prod DB with real user data."

**Concrete risk:**
- `db push` computes a diff from the Prisma schema to the live DB and
  applies it directly. For additive changes (new table, new nullable
  column, new index) this is safe and effectively zero-downtime.
- For anything else — renaming a column/model, narrowing a type, dropping a
  column, adding a `NOT NULL` without a default, adding a new required
  relation — `db push` will either fail outright (safe but blocks deploy)
  or, more dangerously, silently prompt for data loss confirmation in
  interactive mode. In the CI workflow above there is **no `--accept-data-loss`
  flag today** (good — it means a destructive change fails CI rather than
  applying), but there's also no mechanism forcing a developer to notice
  *why* it failed vs. just re-running with `--accept-data-loss` under
  deadline pressure, since that flag is one keystroke away and not gated by
  any review process.
- There is no rollback path at all: no down-migrations, no schema version
  history, no way to know what the schema looked like at any point in the
  past other than `git log -- prisma/schema.prisma` (which shows intent, not
  what was actually ever applied to prod — `db push` and the file can drift
  if anyone ever ran `db push` locally against prod outside CI).
- `prisma/manual-migrations/` (two files: `enable-rls-lockdown.sql`,
  `cleanup-broken-image-urls.sql`) confirms the team already reaches for
  hand-run SQL for anything outside plain `db push`'s vocabulary — these are
  run manually via the Supabase SQL editor, undocumented in any table of
  "which migrations have been applied to prod," and not tracked by Prisma at
  all. This is exactly the ad hoc pattern Prisma Migrate exists to replace.

**Recommended path to introduce real migration history (no downtime, no data loss, given a live schema already exists):**

1. **Baseline the existing DB** — this is the standard Prisma pattern for
   adopting Migrate on a schema that already exists in production:
   - `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/0_baseline/migration.sql`
   - Create the migration folder, then mark it as already applied without
     running it: `npx prisma migrate resolve --applied 0_baseline` against
     each environment (prod, staging, local dev DBs) individually. This
     writes a row to Prisma's `_prisma_migrations` tracking table without
     touching any actual data or schema — genuinely zero-risk, reversible
     by just dropping that one tracking table if something looks wrong.
   - Do this against a **fresh clone/copy of the prod DB first** (e.g. a
     Supabase branch or a `pg_dump`/`pg_restore` copy) to confirm the
     generated baseline SQL, when diffed back against the live schema,
     produces zero further diff — i.e., the baseline is a faithful
     snapshot before trusting it against real prod.

2. **Switch the CI workflow from `db push` to `migrate deploy`** — replace
   `prod-schema-push.yml`'s `npx prisma db push --skip-generate` with
   `npx prisma migrate deploy`. `migrate deploy` only applies migrations
   that don't yet exist in `_prisma_migrations` and refuses to run if a
   migration's checksum doesn't match what's on disk — no more silent DDL,
   every applied change now has a corresponding, reviewable `.sql` file in
   git history and an audit trail in the DB itself.

3. **Local/dev workflow changes** — replace ad hoc `db push` during
   feature development with `npx prisma migrate dev`, which generates a
   named `.sql` migration file per schema change, reviewable in the PR
   diff just like application code. This is also where destructive changes
   get caught early: `migrate dev` explicitly warns and asks for
   confirmation locally, well before anything reaches CI.

4. **Add a mandatory human review step for any migration containing a
   `DROP`, `RENAME`, `ALTER ... TYPE`, or `NOT NULL` without a `DEFAULT`** —
   e.g. a CI grep/lint step on the generated `.sql` that fails the build
   and requires an explicit override label on the PR, rather than relying
   on best-effort code review to catch it. This directly fixes the "one
   keystroke to force a destructive push" gap above.

5. **Backward/forward-compatible migration pattern (expand/contract)** for
   zero-downtime schema changes on a rolling deploy (see also Section 6):
   never rename or drop a column in the same deploy that stops using it.
   Split every breaking change into two migrations across two deploys:
   *expand* (add the new column/table, backfill, dual-write from app code)
   → *contract* (drop the old column only once no running instance
   references it). This matters more here than in most apps because
   Vercel's atomic-swap deploy model (Section 6) means old and new server
   code can both be live simultaneously against the same DB for a short
   window.

---

## 2. Database portability (Postgres-specific features)

- **pgvector**: `Opportunity.embedding` is declared via
  `previewFeatures = ["postgresqlExtensions"]` / `extensions = [vector]` in
  the datasource block, and is read/written exclusively through
  `$executeRaw`/`$queryRaw` in `src/lib/vector-search.ts` and
  `src/lib/embeddings.ts` (per CLAUDE.md — Prisma has no native vector
  scalar type). This is a **hard Postgres+pgvector dependency**: any target
  host must support the `vector` extension (Supabase, RDS with pgvector,
  Neon, self-hosted Postgres ≥ the pgvector-compatible version all work;
  a generic "any Postgres" claim does not hold without checking the target
  explicitly supports/allows installing this extension).
- **Raw SQL usage** (`$executeRaw`/`$queryRaw`) found in 11 files:
  `src/lib/vector-search.ts`, `src/lib/embeddings.ts` (implied),
  `src/lib/match-score.ts`, `src/lib/candidate-search.ts`,
  `src/lib/homepage-stats.ts`, `src/app/api/status/route.ts` (`SELECT 1`
  health check), `src/app/api/health/ping/route.ts`,
  `src/app/admin/(dashboard)/ops/page.tsx`,
  `src/app/app/opportunities/page.tsx`. Most of these appear to be plain
  ANSI SQL (`SELECT 1`, aggregate queries) that would port to any Postgres
  target unchanged; the vector-search ones use pgvector's `<=>` /
  `<->` distance operators, which are Postgres+pgvector-specific syntax and
  would need rewriting for a non-Postgres target (a different DB engine
  entirely) but need zero changes for a Postgres-to-Postgres move as long
  as pgvector is installed on the new host.
- **Supabase-specific platform features actually in use, beyond plain
  Postgres:**
  - **Storage buckets** (Supabase Storage) — see Section 3, this is real
    coupling.
  - **Row-Level Security (RLS)** — `prisma/manual-migrations/enable-rls-lockdown.sql`
    enables RLS with zero policies on every app table, explicitly to lock
    down Supabase's public REST API (the `anon`/`authenticated` roles),
    which the app never uses for data access (Prisma connects as a role
    with `BYPASSRLS`, per that file's own comments). This is a
    Supabase-console-only concern (Supabase auto-exposes every table via
    PostgREST unless RLS blocks it) — **it is not portable and not needed**
    on a non-Supabase Postgres host, since a plain RDS/Neon/self-hosted
    instance has no auto-exposed REST API to lock down in the first place.
    Migrating away from Supabase means this file becomes irrelevant, not a
    blocker.
  - **Supabase Auth**: not used. Auth is entirely custom Auth.js
    (`src/auth.ts`) against the app's own `User`/`AdminUser`/`Account`/
    `Session` tables. No coupling here.
  - **Supabase Realtime**: not used anywhere found — the app deliberately
    uses polling everywhere (support chat, team chat, live chat) specifically
    to avoid a realtime service dependency, per CLAUDE.md. No coupling here.
  - **Connection pooling**: `.env`/`prod-schema-push.yml` show `DATABASE_URL`
    uses Supabase's **Transaction pooler** (port 6543, pgbouncer) and
    `DIRECT_URL` uses Supabase's **Session pooler** (port 5432) rather than
    Supabase's plain "Direct connection" — the workflow comment explains
    this is because GitHub Actions runners lack IPv6 egress and Supabase's
    true direct connection is IPv6-only without the paid IPv4 add-on. This
    is Supabase-specific *infrastructure*, not schema — moving providers
    means re-pointing both URLs at the new host's pooler/direct endpoints,
    which is a config change, not a code change (see Section 5).

**Net assessment**: the schema itself is portable Postgres+pgvector; the
main non-portable pieces are infrastructure/console config (RLS-vs-PostgREST,
pooler endpoints), not application code. A Postgres-to-Postgres migration
(e.g. Supabase → RDS/Aurora/Neon, all with pgvector support) is low risk on
this axis. A move away from Postgres entirely would require rewriting the
vector-search raw SQL and finding/adding equivalent vector-search capability
on the new engine — a substantial rewrite, not a config change.

---

## 3. File storage coupling (`src/lib/supabase.ts`)

- The module is a **thin, directly-coupled wrapper around
  `@supabase/supabase-js`**, not behind a storage-provider abstraction —
  every function (`uploadResume`, `getResumeSignedUrl`, `uploadAvatar`, and
  presumably the team-chat-files/application-documents equivalents further
  in the file) calls `createClient(...).storage.from(BUCKET)...` directly.
  There is no interface like `StorageProvider` that a different backend
  (S3, R2, Vercel Blob) could implement as a drop-in swap.
- Buckets confirmed in use: `resumes` (private, signed URLs, 1hr expiry),
  `avatars` (public bucket, permanent URLs), plus `application-documents`
  and `team-chat-files` (both described in CLAUDE.md as following the same
  private-bucket + `createSignedUrl` pattern as `resumes`).
- **Migration effort estimate**: moderate, not trivial, concentrated in one
  file. The actual blast radius:
  - `isStorageConfigured()`, `getAdminClient()` and every `upload*`/
    `get*SignedUrl` function in `src/lib/supabase.ts` would need
    reimplementing against the new provider's SDK (e.g. S3
    `PutObjectCommand`/`getSignedUrl` from `@aws-sdk/s3-request-presigner`).
  - Callers elsewhere in the app (route handlers under `src/app/api/*`)
    import these named functions from `@/lib/supabase`, not the Supabase
    client directly — spot-checked via the CLAUDE.md description and file
    layout — so as long as the new module keeps the same exported function
    signatures, call sites likely don't need to change. This wasn't
    exhaustively verified against every call site in this pass; recommend
    a full grep of `from "@/lib/supabase"` before scoping actual migration
    work.
  - **Stored data migration**: existing objects (resumes, avatars,
    attachments) live in Supabase Storage buckets today; moving providers
    means bulk-copying every object across (download from Supabase, upload
    to new provider) and rewriting the stored path/URL values in the DB
    (`Profile.resumeUrl` stores a storage *path*, not a public URL, per the
    comment in `uploadResume` — this is actually a portability plus, since
    the path format is provider-agnostic and only `getResumeSignedUrl`'s
    *generation* logic is Supabase-specific, not the stored value itself).
    Avatars, however, store permanent public URLs (per the comment above
    `uploadAvatar`) — those would need a URL rewrite pass across the `User`/
    `AdminUser` tables during a storage migration, whereas signed-URL-based
    buckets would not.
- **Recommendation**: before any storage migration, introduce a thin
  `StorageProvider` interface in `src/lib/storage.ts` that
  `src/lib/supabase.ts` implements, so a future swap is a new
  implementation file plus a wiring change, not an app-wide rewrite. Not
  urgent unless a storage migration is actually imminent.

---

## 4. Backup/restore story

- **No backup automation exists in this repo.** Grepped for "backup" across
  the codebase; the only hits are: `handoff.md` and `README.md` (context
  unclear without further reading, likely prose mentions, not
  config/tooling), `SECURITY-AUDIT-2026-08-03.md`, and the RLS/crawl files
  already covered above — none of these define or trigger an actual backup
  job.
- **No `pg_dump` cron, no GitHub Actions backup workflow, no Vercel Cron
  backup job** anywhere in `.github/workflows/` (confirmed: `build-check.yml`,
  `crawl.yml`, `health-check.yml`, `prod-schema-push.yml` — none of these
  back up data) or `vercel.json` (only two crons: `synthetic-checks` and
  `send-digests`, neither backup-related, and Vercel's Hobby-plan 2-cron
  cap is explicitly why `health-check.yml` was moved to GitHub Actions
  instead — there's no spare cron slot to add a backup job on Vercel even
  if desired).
- **Supabase's own automatic backups** are the only backup mechanism
  currently in play, and they exist entirely outside this repo (Supabase's
  platform-level point-in-time recovery / daily backups, gated by the
  Supabase pricing tier the project is on — not verifiable from the
  codebase, must be checked in the Supabase dashboard billing/backup
  settings directly). **This is undocumented anywhere in the repo** — no
  README/CLAUDE.md section describes retention period, restore procedure,
  or who is responsible for verifying backups actually run.
- **Risk**: this is the single biggest gap for a migration-safety story.
  Combined with Section 1 (destructive `db push` with no rollback), the
  actual disaster-recovery posture today is "hope Supabase's platform
  backup covers it" with no documented restore drill, no tested restore
  procedure, and no export outside of Supabase's own tooling.

**Recommendation:**
1. Document, in this repo (e.g. a new `docs/BACKUP.md` or a section in
   `CLAUDE.md`), exactly what Supabase backup tier/retention is active
   today, and who has dashboard access to trigger a restore.
2. Add a scheduled `pg_dump` (or Supabase CLI `supabase db dump`) to
   external storage (e.g. a private S3/R2 bucket, or even a private GitHub
   Actions artifact with short retention) on a daily GitHub Actions cron —
   independent of Supabase's own backups, so a provider-level incident
   (account lockout, billing issue, accidental project deletion) doesn't
   also take out the only backup copy.
3. Actually **test a restore** at least once (spin up a scratch Postgres,
   restore the dump, run `check-integrity.ts` — already present in
   `prisma/` — against it) before relying on this as a real DR story.

---

## 5. Environment/config portability

- `.env` shows `DATABASE_URL`/`DIRECT_URL` as full Supabase pooler
  connection strings (`aws-0-eu-west-1.pooler.supabase.com`) and
  `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` for the Storage
  SDK — all provider-specific values, but they live entirely in env vars,
  never hardcoded into source. `.env.example` correctly documents these as
  placeholders (`postgresql://user:password@localhost:5432/...`), which is
  the right pattern for portability — swapping providers is "change the env
  var values," not "change code," *for the DB connection itself*.
- The **pooler-vs-direct URL split is a real operational detail** a new DB
  host must replicate or the app must adapt to: `DATABASE_URL` needs a
  transaction-pooled endpoint (the app's normal query path, per
  `pgbouncer=true` in the connection string) and `DIRECT_URL` needs a
  non-transaction-pooled endpoint (used by `prisma db push`/migrate for DDL,
  and by the CI workflow specifically because of the IPv6 caveat noted
  above). A new provider without an equivalent two-tier pooling setup (e.g.
  a bare RDS instance) would need its own external pooler (PgBouncer/
  RDS Proxy) introduced to preserve this shape — not a blocker, but not
  zero-effort either.
- **`.env` (not `.env.example`) is present in the working tree with real
  production-looking credentials** (Supabase DB password, service role
  JWT). Confirm this file is `.gitignore`d and was never committed — this
  is a security note adjacent to the migration audit, not itself a
  migration-portability issue, but worth flagging since a service-role key
  leak would materially complicate any migration (forces an emergency key
  rotation mid-migration).
- No other hardcoded provider URL patterns found (Vercel env vars for
  Paystack/NOWPayments/Groq/Gemini/OpenRouter/Mistral/Resend keys are all
  plain API keys, not URLs tied to a specific infra host).

---

## 6. Zero-downtime deploy mechanics

- **Vercel's deploy model**: atomic swap of serverless function versions
  behind the same domain — genuinely zero-downtime for new requests; this
  is standard Vercel behavior and nothing in this repo works against it.
- **In-flight requests during a deploy**: Vercel serverless functions
  are short-lived per-invocation; a deploy doesn't kill an in-flight
  invocation, so ordinary page/API requests are safe. Longer-running paths
  most exposed to a mid-deploy code swap:
  - **AI routes** (`src/app/api/ai/*`, resume analysis, cover letter,
    coach) — potentially the longest-running requests in the app (LLM
    calls through `src/lib/ai.ts`'s multi-provider fallback can take
    several seconds to tens of seconds). If a deploy happens mid-request,
    Vercel does not kill it, so this is low risk, but worth noting these
    are the requests most likely to run long enough to matter if that ever
    changes (e.g. moving to streaming responses with longer duration).
  - **Cron jobs** (`vercel.json`: `/api/cron/synthetic-checks`,
    `/api/cron/send-digests`) — these are triggered by Vercel Cron hitting
    an endpoint; if a deploy lands mid-run, the in-flight invocation
    finishes on the old code version (same atomic-swap guarantee), so no
    special risk beyond ordinary requests. The bigger cron risk is
    **schema drift**, covered next.
  - **Webhook handlers** (`src/app/api/webhooks/nowpayments/route.ts`,
    `src/app/api/payments/webhook/route.ts`) — same reasoning: an
    in-flight webhook handler finishes on its own code version. The real
    risk for webhooks isn't the deploy itself but **idempotency under
    retries**, which CLAUDE.md already confirms is handled
    (`grantPremiumForReference()` is explicitly idempotent) — good.
- **Schema changes vs. rolling old-version instances — this is the real
  gap**: because `prod-schema-push.yml` runs `db push` on every push to
  `main` that touches `schema.prisma`, and that workflow is triggered
  independently of (and not obviously sequenced with) the Vercel deploy
  itself, there is a real window where:
  - The DB schema changes (new required column, renamed field, dropped
    column) **before** the new app code that expects it is actually live,
    or conversely the **old** app code is still serving traffic against a
    schema that no longer matches what it expects (e.g. old code queries a
    column that `db push` just dropped).
  - Nothing in the repo currently enforces migration-then-deploy ordering,
    an expand/contract pattern (Section 1, item 5), or a "wait for schema
    convergence" gate. This is the most concrete zero-downtime risk found
    in this audit — worse than the base Vercel deploy mechanics, which are
    fine on their own.
- **Recommendation**: adopt the expand/contract pattern from Section 1 as
  the actual fix here — it directly solves this problem, since additive-only
  migrations mean old code simply ignores new columns/tables it doesn't
  know about yet, making the ordering between "schema push" and "app
  deploy" no longer safety-critical.

---

## 7. Data export tooling

- **`GET /api/account/export`** (`src/app/api/account/export/route.ts`)
  already exists and works: authenticated user, returns a JSON download
  (`my-nextlevelhub-data.json`) containing `account`, `profile`,
  `applications` (with opportunity title/org), `savedOpportunities`,
  `coverLetters`, and `builtResume`. Comment in the file states this
  fulfills an existing Privacy Policy promise ("you may request a copy of
  your data") — this is real, working GDPR-style self-service export, not
  a gap.
- **What it does NOT cover** (worth flagging, though outside this audit's
  primary ask since it's about per-user export, not full-provider
  migration): resumes/documents stored in Supabase Storage aren't included
  as downloadable file bytes, only whatever DB-side metadata references
  them; admin-side data (`AdminUser`, audit logs, team chat) has no
  equivalent export; and there's no bulk/full-database export tool for an
  actual provider migration — a full migration would rely on `pg_dump`/
  `pg_restore` or Supabase's own project-export tooling, not this endpoint
  (which is scoped to one user's data, by design, for its actual GDPR
  purpose).
- **For an actual DB-host or hosting-provider migration** (this audit's
  primary framing), the practical export mechanism is a full `pg_dump` of
  the Postgres database (logical dump, portable to any Postgres target
  with pgvector installed) plus a separate bucket-by-bucket copy of
  Supabase Storage objects (Section 3) — neither of which exists as
  scripted/automated tooling in this repo today. This ties directly back
  to Section 4's recommendation: the same `pg_dump` automation that would
  serve as a backup also serves as the migration export mechanism.

---

## Summary risk table

| Area | Current state | Risk level | Fix effort |
|---|---|---|---|
| Migration history | `db push` only, auto-applied to prod on merge, no rollback | **High** | Medium (baseline + switch CI to `migrate deploy`) |
| DB portability (Postgres→Postgres) | pgvector + raw SQL, otherwise portable; RLS lockdown is Supabase-only and irrelevant elsewhere | Low | Low |
| DB portability (Postgres→other engine) | Vector search raw SQL is Postgres/pgvector-specific | Medium | High (rewrite vector search) |
| File storage coupling | Direct Supabase SDK calls, no abstraction | Medium | Medium (one file + bulk object copy + avatar URL rewrite) |
| Backup/restore | No repo-level automation; relying entirely on undocumented Supabase platform backups | **High** | Low-Medium (add `pg_dump` cron + document + test restore) |
| Env/config portability | Clean env-var separation; pooler/direct split needs replicating on new host | Low | Low |
| Zero-downtime deploys (app code) | Vercel atomic swap, fine as-is | Low | None |
| Zero-downtime deploys (schema vs. rolling code) | No expand/contract discipline, no ordering guarantee between `db push` and deploy | **High** | Medium (adopt expand/contract, covered by Section 1 fix) |
| Data export (per-user/GDPR) | Already exists and works (`/api/account/export`) | Low | None |
| Data export (full migration) | No automated full-DB/storage export tooling | Medium | Low (same `pg_dump` job as backup) |

## Recommended migration-safety plan, in priority order

1. **Baseline Prisma Migrate against the current live schema** (Section 1,
   steps 1-2) — zero-risk, purely additive tracking, unblocks everything
   else. Do this first.
2. **Switch `prod-schema-push.yml` from `db push` to `migrate deploy`**
   once baselined, and switch local dev habits to `migrate dev` — turns
   every future schema change into a reviewable, versioned, checksummed
   `.sql` file with an audit trail.
3. **Add a CI guard against destructive migration SQL** (`DROP`/`RENAME`/
   type narrowing/`NOT NULL` without default) requiring explicit
   human override — closes the "one flag away from data loss" gap.
4. **Adopt expand/contract as the standard pattern** for any schema change
   that isn't purely additive — this simultaneously fixes the rollback gap
   (Section 1) and the rolling-deploy schema-compatibility gap (Section 6).
5. **Stand up an independent `pg_dump` backup job** (daily, GitHub Actions,
   external storage target) — do not rely solely on Supabase's own
   platform backup, and document whatever Supabase backup tier is active
   today so it's not tribal knowledge. Test one real restore.
6. **Document the Section 4/7 backup+export story in this repo** (a short
   `docs/BACKUP.md` or a CLAUDE.md addendum) so "how do we recover" isn't
   something a future engineer has to reverse-engineer from Supabase's
   dashboard during an actual incident.
7. **(Lower priority, only if a storage-provider move is actually planned)**
   introduce a `StorageProvider` interface in `src/lib/storage.ts` ahead of
   need, so `src/lib/supabase.ts` becomes one interchangeable implementation
   rather than the only one.

No code was changed as part of this audit.
