# Baseline Migration Runbook (run ONCE against production)

## Why this exists

This repo has used `prisma db push` for every schema change until now — there
are no `prisma/migrations/` files tracking what's actually been applied to
production. `prisma/migrations/0_baseline/migration.sql` is a generated
snapshot of the schema **as it exists in the repo today**, meant to represent
"everything already applied to prod via `db push`." It must be marked as
already-applied in prod's `_prisma_migrations` tracking table **without
re-running its DDL** — the tables/columns/enums it creates already exist in
prod.

This is a one-time, metadata-only operation. It does not touch any table,
column, or row of real data. It only inserts one row into Prisma's internal
`_prisma_migrations` bookkeeping table.

## Who should run this

Someone with the production `DATABASE_URL`/`DIRECT_URL` credentials (or local
access to the same values used in `.github/workflows/prod-schema-push.yml`'s
`production-db` GitHub Environment secrets: `PROD_DATABASE_URL`,
`PROD_DIRECT_URL`). This sandbox does not have those credentials and did not
run any of the following against production.

## Before you start — read this

- `npx prisma migrate resolve --applied <name>` is **metadata-only**. It does
  not run the migration's `.sql` file. It just tells Prisma "treat this
  migration as already applied." This is why it's safe to run even though the
  underlying schema already exists in prod.
- **Sequencing matters.** This must run and succeed BEFORE
  `.github/workflows/prod-schema-push.yml` is allowed to run `prisma migrate
  deploy` against prod (this repo's CI has already been switched to
  `migrate deploy` as part of this same change — see below). If `migrate
  deploy` runs first, without the baseline resolved, it will try to execute
  `0_baseline/migration.sql`'s `CREATE TABLE`/`CREATE TYPE` statements against
  a database that already has those tables — the run will fail with
  "already exists" errors. That failure would NOT corrupt data (it's a
  transactional migration and Postgres will roll back the failed statement),
  but it would leave prod deploys blocked until this runbook is completed.
- Do this **before** merging/pushing anything that changes
  `prisma/migrations/**` to `main` after this baseline lands, so the very
  first `migrate deploy` run in CI sees a clean, already-resolved baseline.

## Steps

1. **Confirm you're targeting the right database.** Print (don't paste
   anywhere public) the host portion of your prod `DATABASE_URL`/`DIRECT_URL`
   and double check it's the real production Supabase project, not local dev
   or a staging copy.

2. **Pull the latest `dev`/`main` branch** so your local `prisma/migrations/`
   folder matches what's in this repo, including
   `prisma/migrations/0_baseline/migration.sql` and
   `prisma/migrations/migration_lock.toml`.

3. **Set environment variables for this one command only** (do not commit
   these anywhere, and clear your shell history / use a throwaway shell if
   your terminal history is synced anywhere):

   ```bash
   export DATABASE_URL="<PROD_DATABASE_URL value>"
   export DIRECT_URL="<PROD_DIRECT_URL value>"
   ```

   (On Windows PowerShell: `$env:DATABASE_URL = "..."`, `$env:DIRECT_URL = "..."`.)

4. **Run the resolve command** — this is the one command that matters:

   ```bash
   npx prisma migrate resolve --applied 0_baseline
   ```

5. **What success looks like:** Prisma prints something like:

   ```
   Migration 0_baseline marked as applied.
   ```

   and exits with code 0. No SQL was executed — verify this by checking (in
   the Supabase SQL Editor or `psql`) that the `_prisma_migrations` table now
   has exactly one row, `migration_name = '0_baseline'`, `finished_at` set,
   `rolled_back_at` NULL, and `applied_steps_count = 1`.

6. **Confirm no drift**: run

   ```bash
   npx prisma migrate diff --from-schema-datamodel prisma/schema.prisma --to-url "$DATABASE_URL" --script
   ```

   Expected output: nothing (empty diff), meaning the baseline migration file
   is a faithful match of what's actually in prod right now. If this prints
   real DDL statements, **stop** — it means the live schema and
   `prisma/schema.prisma` have drifted (e.g. someone ran a manual SQL change,
   or `schema.prisma` was edited without a matching `db push`/migration).
   Do not proceed to enabling `migrate deploy` in CI until this is resolved;
   report back what the diff shows instead of guessing.

7. **Only after step 6 comes back clean**, the switch to `prisma migrate
   deploy` in `.github/workflows/prod-schema-push.yml` (already made as part
   of this same change) is safe to rely on for the next schema change merged
   to `main`.

## Rollback note

Step 4 (`migrate resolve --applied`) only writes one row to
`_prisma_migrations`. If something looks wrong afterward and you want to
undo *only this bookkeeping row* (this does **not** undo any real schema —
there isn't any to undo, since no DDL ran):

```sql
DELETE FROM "_prisma_migrations" WHERE migration_name = '0_baseline';
```

Run this only if step 6's diff check or a subsequent `migrate deploy` run
surfaces a problem you need to back out of. This does not touch any
application table.

## Do this once per real environment

If there's a separate staging database that also needs real migration
history going forward, repeat steps 3-6 against that database's connection
strings too. Local dev databases don't need this — running `npx prisma
migrate dev` locally against a schema that doesn't yet have
`_prisma_migrations` will prompt you through the equivalent resolution
interactively the first time you use it, or you can run this same `resolve`
command locally if you'd rather do it non-interactively.
