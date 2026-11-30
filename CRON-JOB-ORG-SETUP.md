# cron-job.org setup (one-time, replaces health-check.yml)

## Why

The hourly pinger that wakes `/api/cron/synthetic-checks` used to be
`.github/workflows/health-check.yml` (GitHub Actions cron). It was deleted
because GitHub Actions minutes are the exact resource whose silent
exhaustion previously killed the nightly crawler for 9 nights (see
`handoff.md`) — every remaining scheduled workflow should be the minimum
necessary. The pinger itself still matters: the same route runs the daily
health checks, all the backfills, **and** the scheduled opportunity crawl
(`src/lib/scheduled-crawl.ts`), so an hourly wake-up is what makes "due"
sources get picked up within an hour of becoming due instead of waiting
for the daily 06:00 UTC Vercel cron.

`cron-job.org`'s free tier runs HTTP GETs hourly at no cost and consumes
zero GitHub minutes.

## One-time setup

1. Create a free account at <https://cron-job.org> (confirm the email).
2. Click **Create cronjob** and fill in:
   - **URL**: `https://<your-production-domain>/api/cron/synthetic-checks`
   - **Schedule**: hourly → **Minutes**: `0` (fires at the top of every hour)
   - **Timezone**: UTC (or any — the app only cares about cadence, not wall time)
3. Under **Advanced settings → Request headers**, add:
   - **Name**: `Authorization`
   - **Value**: `Bearer <CRON_SECRET>`
   where `<CRON_SECRET>` is the same value set as the `CRON_SECRET` env var
   in Vercel (the route rejects the request without it — same contract the
   deleted GitHub workflow used, see `src/app/api/cron/synthetic-checks/route.ts`).
4. Save. cron-job.org shows a manual **Run now** button — use it once and
   then check `/admin/ops` (or the route's JSON response) to confirm the
   ping authenticated and `scheduledCrawl` appears in the payload.
5. Optional but recommended: enable the job's failure notifications (email)
   so a broken URL/secret is noticed. The route's own alert emails only
   fire for failed *page* checks, not for a 401 on the ping itself.

## What the hourly ping does (and doesn't) cost

- Runs the 6 page health checks + up to 7 piggybacked blocks (embedding
  backfill, image rehost, payment reconcile, replay cleanup, error
  auto-resolve, match-score backfill, event pruning, scheduled crawl).
- The scheduled crawl has its own 22s budget and only does work when a
  source is actually due (`lastCrawledAt + crawlFrequencyHours`), so most
  hourly pings are cheap no-ops for it.
- Total GitHub Actions scheduled workflows after this change: **1**
  (`db-backup.yml`, daily).

## Reverting

If you ever want the ping back on GitHub Actions instead, recreate a
workflow equivalent to the deleted `health-check.yml`:

```yaml
name: Frequent health check
on:
  schedule:
    - cron: "0 * * * *"
  workflow_dispatch: {}
jobs:
  ping:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Ping synthetic-checks endpoint
        run: |
          curl -sf --max-time 60 \
            -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" \
            "${{ secrets.APP_URL }}/api/cron/synthetic-checks"
```

…and delete the cron-job.org job in the same change.
