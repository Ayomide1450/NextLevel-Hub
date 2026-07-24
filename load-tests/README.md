# Load testing

## Install k6

k6 is a standalone binary, not an npm package — install it separately:

- **Windows**: `winget install k6` (or download from https://k6.io/docs/get-started/installation/)
- **Mac**: `brew install k6`
- **Linux**: see https://k6.io/docs/get-started/installation/

## Before running anything

Open `homepage-and-listings.js` and set `SAMPLE_OPPORTUNITY_ID` to a real, currently-published opportunity ID from your database (or pass it via `-e SAMPLE_OPPORTUNITY_ID=...` on the command line). Without it, the script only tests the homepage and listing page, skipping the opportunity detail page.

## Running each scenario

Start small and work up — there's no reason to run the 5,000-user scenario first if the site already struggles at 100.

```bash
k6 run -e VUS=50   -e DURATION=2m load-tests/homepage-and-listings.js
k6 run -e VUS=100  -e DURATION=3m load-tests/homepage-and-listings.js
k6 run -e VUS=500  -e DURATION=3m load-tests/homepage-and-listings.js
k6 run -e VUS=1000 -e DURATION=5m load-tests/homepage-and-listings.js
k6 run -e VUS=5000 -e DURATION=5m load-tests/homepage-and-listings.js
```

Add `-e SAMPLE_OPPORTUNITY_ID=cmxxxxxxxxx` to any of these to include the detail-page test.

**A real warning about the higher numbers**: 1000–5000 concurrent virtual users is a genuinely large amount of simultaneous traffic. Running this against your live production site could actually degrade it for real visitors while the test runs, or run up unexpected cost on Vercel/Supabase if either bills by usage. Consider running the higher-VU scenarios during low-traffic hours, or against a staging/preview deployment instead of production if you have one.

## How to interpret the results

k6 prints a summary at the end of each run. The numbers that actually matter:

- **`http_req_duration` (p95)** — 95% of requests finished under this time. This is more honest than the average, since one slow request can hide behind many fast ones in an average but not in a p95. We set a threshold of 2000ms (2s) — if p95 crosses that, the script itself will report the run as **FAILED** even if every request eventually returned something.
- **`http_req_failed`** — the percentage of requests that errored or timed out entirely. A handful under heavy load isn't necessarily alarming; a rate climbing past ~5% means the site is genuinely buckling, not just slowing down.
- **`checks`** — the pass rate of the `status 200` assertions in the script. If this drops noticeably as VUs increase, that's your actual breaking point — the specific VU count where the site stops reliably responding at all, not just responding slowly.

**What "finding your breaking point" actually looks like**: run the scenarios in order. At some VU count, you'll see `http_req_duration` p95 climb sharply and/or `checks`/`http_req_failed` start failing meaningfully — that transition point, not any single number, is your actual current capacity. Everything below it is headroom; everything above it is where real users would start seeing errors or unacceptable load times.
