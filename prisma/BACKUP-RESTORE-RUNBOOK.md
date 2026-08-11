# Backup & Restore Runbook

## Context — why this exists

Supabase's **free tier has no platform-level automated backups** (point-in-time
recovery / daily backups are a Pro-tier-only feature). Before
`.github/workflows/db-backup.yml` existed, there was no backup of this
database anywhere. That workflow now runs a `pg_dump` every night and stores
it as a GitHub Actions artifact — but this is explicitly a **stopgap**, not a
finished disaster-recovery story:

- GitHub Actions artifacts expire after 90 days (this repo's configured
  retention) and are tied to the repo — if the repo is ever deleted or
  transferred, the backups go with it.
- There is no off-site copy independent of GitHub today.

Follow-up options once this matters more (not built yet):
- Upgrade to Supabase Pro for real automated backups with longer retention.
- Extend the `pg_dump` step in `db-backup.yml` to also push the dump to a
  free-tier off-site location — Cloudflare R2's free tier is a reasonable
  target — as a second copy independent of GitHub.

## Per the migration-readiness audit's finding: **no restore has ever been
tested.** Do a test restore against a scratch database before relying on
this. Steps for that are below — do this once, soon, not "eventually."

## How to download a backup artifact

1. Go to the repo's **Actions** tab → **Nightly database backup** workflow →
   pick a successful run (or trigger one manually via **Run workflow** /
   `workflow_dispatch` if you want a fresh one right now).
2. Scroll to the **Artifacts** section of that run's summary page.
3. Download `db-backup-<date>` — it's a zip containing one file,
   `db-backup-<date>.sql.gz`.
4. Unzip it locally: you'll get `db-backup-<date>.sql.gz` (a gzip-compressed
   plain-SQL `pg_dump` output).

## How to restore

**Never restore directly into production to "test" something.** Restore into
a scratch/local Postgres database first (see the test-restore section below).
If you ever do need to restore into production for real (actual data-loss
incident), get a second person to confirm the target connection string before
running anything.

```bash
gunzip -c db-backup-<date>.sql.gz | psql "<target-database-connection-string>"
```

Notes:
- The dump was created with `pg_dump ... --no-owner --no-privileges`, so it
  doesn't try to reassign ownership/grants to roles that may not exist on the
  target database — it'll just use whatever role you connect as.
- This is a **plain SQL dump** (`pg_dump`'s default format, piped through
  `gzip`), not a custom-format (`-Fc`) dump — restore with `psql`, not
  `pg_restore`.
- If the target database is not empty, expect `CREATE TABLE`/`CREATE TYPE`
  statements to fail with "already exists" errors. Restore into an empty
  database (a fresh scratch DB, or a database you've explicitly dropped and
  recreated) for a clean restore.
- The `vector` extension (`pgvector`) must be installable on the target
  Postgres instance — the dump includes `CREATE EXTENSION IF NOT EXISTS
  "vector"`, which will fail if the target host doesn't have pgvector
  available at all (most managed Postgres with pgvector support, including a
  fresh Supabase project, do).

## Test restore procedure (do this once before relying on this backup story)

1. **Do not use production or the shared dev database for this.** Spin up a
   disposable Postgres instance — a local Postgres via Docker
   (`docker run --rm -e POSTGRES_PASSWORD=test -p 5433:5432 pgvector/pgvector:pg16`
   is a reasonable one-liner, since it already bundles the `vector`
   extension), or a brand-new scratch Supabase project if you'd rather test
   against the real platform.
2. Download a real backup artifact per the steps above.
3. Restore it into the scratch database:
   ```bash
   gunzip -c db-backup-<date>.sql.gz | psql "postgresql://postgres:test@localhost:5433/postgres"
   ```
4. Confirm it actually worked — don't just check for a zero exit code, spot
   check real data:
   ```bash
   psql "postgresql://postgres:test@localhost:5433/postgres" -c 'SELECT COUNT(*) FROM "Opportunity";'
   psql "postgresql://postgres:test@localhost:5433/postgres" -c 'SELECT COUNT(*) FROM "User";'
   ```
   Compare the counts against what you'd expect from production (roughly —
   exact match depends on how much time passed between the dump and this
   check).
5. If this repo's `prisma/check-integrity.ts` (or equivalent) script can run
   against an arbitrary `DATABASE_URL`, consider running it against the
   scratch database too, as an extra sanity check beyond row counts.
6. Record the outcome somewhere durable (this file, a comment on the relevant
   tracking issue, wherever the team actually looks) — date tested, what
   worked, what didn't, so "we tested a restore once" isn't itself tribal
   knowledge.

## What this backup does NOT cover

- **Supabase Storage buckets** (`resumes`, `avatars`, `application-documents`,
  `team-chat-files`) are not included in this `pg_dump` — it's a database-only
  backup. A resume/avatar/attachment file itself lives in Supabase Storage,
  not in Postgres; only the metadata referencing it (path/URL) is captured
  here. If full disaster recovery matters, a separate bucket-export step
  would be needed — not built as part of this change.
- Point-in-time recovery (recovering to an arbitrary timestamp, not just
  "as of last night's 4am UTC dump") is not available on this plan. The
  worst-case data-loss window with this setup is up to ~24 hours (time since
  the last successful nightly dump).
