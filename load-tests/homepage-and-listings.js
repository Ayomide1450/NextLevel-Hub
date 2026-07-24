import http from "k6/http";
import { check, sleep } from "k6";
import { Rate } from "k6/metrics";

// A load test against the site's real public pages only — homepage, the
// public opportunities listing, and a real opportunity detail page. Never
// hits login/signup/payment endpoints: those would either create spam
// data on every iteration or immediately trip the rate limiting we added
// earlier in this project, which would make the results meaningless (you'd
// be measuring your own rate limiter kicking in, not real page performance).
//
// Run with a specific virtual-user count via the VUS/DURATION env vars —
// one script, five scenarios, rather than five near-duplicate files:
//
//   k6 run -e VUS=50   -e DURATION=2m load-tests/homepage-and-listings.js
//   k6 run -e VUS=100  -e DURATION=3m load-tests/homepage-and-listings.js
//   k6 run -e VUS=500  -e DURATION=3m load-tests/homepage-and-listings.js
//   k6 run -e VUS=1000 -e DURATION=5m load-tests/homepage-and-listings.js
//   k6 run -e VUS=5000 -e DURATION=5m load-tests/homepage-and-listings.js
//
// Start with 50 and work up — there is no reason to run the 5000-VU
// scenario first if the site is already struggling at 100.

const BASE_URL = __ENV.BASE_URL || "https://www.nextlevelhub.xyz";
const errorRate = new Rate("errors");

// A real opportunity ID to hit the detail page with. Swap this for a
// current one from your database before running — a hardcoded ID from
// today will eventually 404 once that listing is deleted or expires.
const SAMPLE_OPPORTUNITY_ID = __ENV.SAMPLE_OPPORTUNITY_ID || "";

export const options = {
  // stages alone define both the ramp shape and the total duration —
  // setting a separate top-level `duration` (or `vus`) alongside stages is
  // not allowed by k6 and was the exact cause of the error you just hit.
  stages: [
    { duration: "20%", target: Number(__ENV.VUS) || 50 },
    { duration: "70%", target: Number(__ENV.VUS) || 50 },
    { duration: "10%", target: 0 },
  ].map((s, i, arr) => {
    // Convert the percentage placeholders above into real durations based
    // on the requested total DURATION, so the ramp scales with test length.
    const totalSeconds = parseDuration(__ENV.DURATION || "2m");
    const pct = i === 0 ? 0.2 : i === 1 ? 0.7 : 0.1;
    return { duration: `${Math.max(1, Math.round(totalSeconds * pct))}s`, target: s.target };
  }),
  thresholds: {
    http_req_duration: ["p(95)<2000"], // 95% of requests should complete under 2s — a generous but real bar for a page that hits the DB
    errors: ["rate<0.05"], // fewer than 5% of requests should fail/error — some failures under heavy load are expected, a flood is not
  },
};

function parseDuration(d) {
  const match = /^(\d+)(s|m|h)$/.exec(d);
  if (!match) return 120;
  const n = Number(match[1]);
  return match[2] === "h" ? n * 3600 : match[2] === "m" ? n * 60 : n;
}

export default function () {
  // Homepage — the highest-traffic page, and the one we just added Redis
  // caching to. This is exactly the page that fix should show up on.
  const home = http.get(BASE_URL);
  const homeOk = check(home, { "homepage status 200": (r) => r.status === 200 });
  errorRate.add(!homeOk);

  sleep(1); // rough "reading the page" pause, not an instant next click

  // Public opportunities listing — the second cached page.
  const listing = http.get(`${BASE_URL}/opportunities`);
  const listingOk = check(listing, { "listing status 200": (r) => r.status === 200 });
  errorRate.add(!listingOk);

  sleep(1);

  // A real opportunity detail page, if one was provided — this hits the
  // database directly (not cached), so it's the most honest test of raw
  // DB performance under load, including the indexes added earlier.
  if (SAMPLE_OPPORTUNITY_ID) {
    const detail = http.get(`${BASE_URL}/opportunities/${SAMPLE_OPPORTUNITY_ID}`);
    const detailOk = check(detail, { "detail status 200": (r) => r.status === 200 });
    errorRate.add(!detailOk);
  }

  sleep(1);
}
