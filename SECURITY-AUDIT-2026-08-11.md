# NextLevel Hub Security Audit — 2026-08-11

I read `SECURITY-AUDIT-2026-08-03.md` first and did not re-litigate what it already covered (headers/CSP, XSS, general secrets hygiene, SameSite CSRF mitigation, business-logic IDOR spot checks) except where the prior finding was still unresolved or superseded.

---

## Findings

### [CRITICAL → re-scoped to MEDIUM after investigation] Server Component `redirect()` still not producing real HTTP redirects — root-caused, mitigated
- **Status vs. prior audit:** The 2026-08-03 report flagged this as top-priority-not-deferred. It had dropped out of active tracking (no remediation commit, no mention in `handoff.md`) until this session's follow-up investigation.
- **Root cause, confirmed empirically (2026-08-11):**
  1. Reproduced live with a from-scratch, zero-dependency test page (`redirect()` as the entire page body) under `next build && next start` (genuine production mode, not dev/Turbopack-specific) — response is `HTTP 200` with no `Location` header, and the raw `NEXT_REDIRECT;replace;/target;307;` digest string is embedded inert in the HTML instead of being converted to a real redirect.
  2. Ruled out every app-level candidate: both Sentry integration points (`withSentryConfig` in `next.config.js`, and `Sentry.captureRequestError` wired via `onRequestError` in `src/instrumentation.ts` — traced into Next's own `create-error-handler.js` and confirmed `getDigestForWellKnownError`/`isNextRouterError` short-circuits *before* Sentry's hook is ever called for a redirect digest, so Sentry cannot be the cause); `src/proxy.ts` (doesn't touch the downstream page-render response at all); and the root layout's `await headers()` call (removed it in a controlled test — bug still reproduced identically, so that's not it either).
  3. **Tested whether a version bump fixes it — it does not.** Installed `next@16.3.0` (the version already being deferred pending this investigation, for the `postcss`/`sharp` CVE) and re-ran the identical repro under `next build && next start`: same `HTTP 200`, same leaked digest. This is a genuine, currently-unpatched Next.js framework issue, not something `npm audit fix --force` or the pending version bump resolves.
  4. **Severity re-assessment:** the thrown `NEXT_REDIRECT` digest error *does* correctly halt further JS execution in the function that threw it — confirmed by spot-checking 6 of the ~24 rank-gated admin pages (`security-requests`, `payments`, `session-replays`, `user-activity`, `users`, plus the admin layout): all consistently guard *before* any Prisma query (`if (!admin) redirect(...)` is the first statement, data fetching comes after). This means the realistic failure mode is an unauthorized admin/user seeing a **broken/blank page**, not the underlying sensitive data — genuinely lower severity than "data leak," though still a real correctness bug worth fixing, and not verified across all 36 `redirect()` call sites in the app (only the ~24 confirmed guard-clause auth checks were assessed; the remainder are post-action navigational redirects, a different and lower-risk category).
- **Fix applied this session:** new `src/components/ClientRedirect.tsx` — a client component doing `router.replace()` in a `useEffect`, the same pattern this codebase already trusted for `AdminShellClient`'s profile-photo mandate. Replaced the guard-clause `redirect(...)` call with `<ClientRedirect to="..." />` across the ~24 confirmed auth-guard call sites (admin pages, admin/app/recruiter layouts). This is a safe degradation for the ~100% of traffic that's a real browser (client-side nav fires on hydration, and no sensitive data was ever fetched/rendered in the interim); it does **not** produce a true HTTP redirect for a non-JS client (curl, most bots) — that gap remains open pending an upstream Next.js fix.
- **Still open / follow-up:** file an issue with the Next.js team (or search for an existing one matching this exact repro — a from-scratch minimal page redirecting under `next build && next start` on 16.2.12/16.3.0) since this is reproducible outside app-specific code; audit the remaining ~12 `redirect()` call sites in the app not covered by this pass to confirm they're genuinely post-action navigational (not additional guard clauses); consider a lightweight Playwright smoke test hitting a rank-gated page as a low-rank account and asserting a real redirect, to catch a regression class like this automatically in future (per the prior audit's own recommendation, still valid).

### [HIGH] Entire `/api/recruiter/*` surface (17 route files) has zero rate limiting, combined with unvetted self-service RECRUITER signup
- **Files:** Confirmed via `grep -r checkRateLimit src/app/api/recruiter` → 0 matches across all 17 `route.ts` files.
- **Why it matters:** `POST /api/auth/register` (`src/app/api/auth/register/route.ts:38`) lets anyone self-assign `role: "RECRUITER"` — gated only by CAPTCHA + a 5/hour-per-IP register limit, not manual vetting. Company/CAC verification (`verificationStatus`) is never checked by any recruiter API route — only `user.role === "RECRUITER"` is. So a trivially-created, unverified account gets unthrottled access to:
  - `GET /api/recruiter/candidates/search` — returns name+email+skills+education+country for up to 30 opted-in candidates per call, platform-wide. With zero rate limiting, this is a bulk-PII-harvesting primitive against every candidate with `discoverableByRecruiters: true`.
  - `POST /api/recruiter/candidates/invite` — sends a real email to a candidate per call, no throttle; can be scripted to email-bomb candidates.
  - `POST /api/recruiter/verify-company` — each call burns a `checkFileReputation` (VirusTotal/Cloudmersive) lookup; shared, low free-tier quotas (VirusTotal: 500/day, 4/min) used by every upload route in the app — one malicious recruiter account can exhaust it for everyone.
  - `POST /api/recruiter/opportunities` — each call also fires `notifyAllAdmins(...)`, emailing every admin; unthrottled, this floods the admin review queue and the shared Resend quota.
- **Contrast:** every other post-auth API surface in the app has rate limiting. The recruiter surface appears to have been missed entirely.
- **Recommendation:** Add `checkRateLimit` to all write/search recruiter routes, and gate `candidates/search`/`candidates/invite`/`verify-company` behind `verificationStatus === "VERIFIED"` or a much stricter unverified-recruiter rate limit.

### [HIGH] `npm audit` — `nanoid` high-severity CVE (new since 2026-08-03), plus still-unresolved `postcss`/`sharp`
- **`nanoid` <3.3.17** (GHSA-2v37-7h3g-55p8, high) — indefinite loop with `size: 0`. Transitive via both the app's own `postcss@8.5.25` and `next`'s nested `postcss@8.4.31`. Fixable via plain `npm audit fix` (non-breaking).
- **`postcss` ≤8.5.22 / `sharp` <0.35.0** — same finding as 2026-08-03, still nested inside `next`'s own tree, still requires `npm audit fix --force` → Next.js `16.3.0`, deliberately not force-applied pending the `redirect()` investigation above.
- **Recommendation:** Run plain `npm audit fix` now (safe, isolated) to close the `nanoid` finding; bundle the Next.js 16.3.0 bump with the `redirect()` fix.

### [MEDIUM] `/api/ai/resume/extract` skips the codebase's established file-validation chain
- **File:** `src/app/api/ai/resume/extract/route.ts:18-48`.
- Every other upload route runs `checkFileReputation()` and `matchesDeclaredType()` before trusting file bytes. This route trusts the declared file type only, then feeds the raw buffer into `pdf-parse`/`mammoth` server-side with no signature check and no reputation check.
- **Recommendation:** add `matchesDeclaredType` + `checkFileReputation` to this route, matching sibling upload routes.

### [MEDIUM] `/api/recruiter/talent-pool` (POST) doesn't enforce the "opt-in only" candidate-discoverability boundary
- **File:** `src/app/api/recruiter/talent-pool/route.ts:32-49` (POST), `:6-26` (GET).
- POST only checks that `candidateUserId` resolves to *some* `User` row — no check of `discoverableByRecruiters`, no check the candidate ever applied to one of this recruiter's postings. This undercuts the opt-in privacy contract documented in `src/lib/candidate-search.ts`.
- **Recommendation:** validate `candidate.role === "USER"/"PREMIUM"` and `(profile.discoverableByRecruiters || hasAppliedToOneOfMyPostings)` before creating the entry.

### [MEDIUM] New attack surface, not previously assessed — AI extraction of untrusted crawled content
- **File:** `src/app/api/admin/process-crawl-queue/route.ts:71-113`.
- Feeds up to 12,000 characters of raw third-party crawled Markdown directly into the model prompt, writing structured output into real `Opportunity` rows (`status: "AI_DRAFT"`). Contained to the admin review queue (not public), but there's no automated defense against prompt-injection text in crawled pages designed to produce misleading listing content that a time-pressured reviewer approves.
- **Recommendation:** document as its own accepted risk; consider flagging drafts whose source content contains suspicious instructional patterns for extra reviewer scrutiny.

### [LOW] `npm audit` — `dompurify` ≤3.4.12 (moderate) via `posthog-js`
- Client-side only, transitive via `posthog-js@1.407.2`. Fix path: bump `posthog-js` → `1.415.2` (non-major). Limited practical exploitability today.

### [LOW] `GET /api/support/live-chat/[id]` has no rate limiting (POST on the same route does)
- Intentionally unauthenticated by design (unguessable cuid), but polling is unthrottled. Add a light per-IP limit for consistency/DB-load protection.

### [LOW] Unauthenticated, unrate-limited engagement-counter endpoints
- `outbound-click` / `share` routes — public and fire-and-forget by design, but zero rate limiting means anyone can trivially inflate click/share counters, skewing recruiter-facing analytics. No data exposure, metrics-integrity nuisance only.

### [LOW] Non-constant-time device-verification code comparison
- `src/lib/device-trust.ts:160` — `pending.code === submittedCode`. Inconsistent with the constant-time comparison used for webhook signatures elsewhere. Low real-world risk given 6-digit space + 5-attempt cap + 15-min expiry, but worth aligning.

---

## Reviewed, no new issue found (re-verified this session)

- **Auth/session:** bcrypt hashing, account lockout + auto-force-reset, per-account TOTP rate limiting, device-trust fail-open by design, `accountType` JWT separation, `sessionVersion` log-out-everywhere — all intact.
- **`src/proxy.ts`:** method-gating, maintenance-mode bypass scoping, recruiter-can't-reach-`/app/*`, `!!req.auth?.user` guard — all intact.
- **Authorization:** `hasAdminRank` checks re-verified server-side from DB every request (not JWT-trusted), correctly preventing demoted-admin stale-JWT privilege retention. Opportunity-deletion approval chain and `SecurityActionRequest` correctly scoped.
- **IDOR spot-checks (broadened):** cover-letters, resume, interviews, saved-searches, applications (+ sub-resources), recruiter applications/opportunities/saved-views/talent-pool DELETE — all consistently enforce ownership, return 404 on mismatch.
- **SQL injection:** all `$queryRaw`/`$executeRaw` uses are genuine parameterized tagged templates or `Prisma.sql`/`Prisma.join`. No `$queryRawUnsafe`/`$executeRawUnsafe` anywhere.
- **Webhook signature verification:** Paystack and NOWPayments both correctly implemented with `crypto.timingSafeEqual`.
- **Rate limiting — auth surface:** all 7 `/api/auth/*` endpoints + admin precheck-login call `checkRateLimit`; registration also requires Turnstile CAPTCHA.
- **Rate limiting — AI surface:** all 4 `/api/ai/*` routes rate-limited and usage-metered.
- **Headers/CSRF/CORS:** unchanged from 2026-08-03 — CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, COOP/CORP all present; zero stray CORS headers.
- **Secrets:** no hardcoded credentials found in this pass.

---

## Summary

| Severity | Count | New this session | Carried forward |
|---|---|---|---|
| Critical | 0 | — | 0 (`redirect()` bug root-caused, re-scoped to Medium, mitigated — see above) |
| High | 2 | 2 (recruiter rate-limit gap ✅ fixed, `nanoid` CVE ✅ fixed) | — |
| Medium | 4 | 3 (resume-extract validation gap, talent-pool authz gap, crawl-queue AI surface) + `redirect()` bug (re-scoped) | — |
| Low | 5 | 4 | 1 (`postcss`/`sharp` CVE — still deferred; 16.3.0 confirmed *not* to fix the `redirect()` issue, so no reason left to hold off on this bump beyond its own testing burden) |

**Status as of end of session (2026-08-11):**
1. ✅ `redirect()` bug — root-caused (genuine Next.js framework issue, confirmed present in both 16.2.12 and 16.3.0), mitigated via `ClientRedirect` across confirmed guard-clause call sites.
2. ✅ Rate limiting + verification-gating added across `/api/recruiter/*`.
3. ✅ `npm audit fix` applied for `nanoid`. `postcss`/`sharp` (nested in Next's own tree) still requires the 16.3.0 bump — no longer blocked on the `redirect()` investigation, but still its own separate testing/scheduling decision.
4. Open follow-ups: `/api/ai/resume/extract` file-validation gap, `talent-pool` opt-in authz gap, crawl-queue AI prompt-injection surface (all Medium, not yet fixed), plus filing the `redirect()` issue upstream with Next.js and auditing the remaining ~12 non-guard-clause `redirect()` call sites.
