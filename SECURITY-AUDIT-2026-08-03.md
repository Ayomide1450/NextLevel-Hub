# NextLevel Hub — Security Audit Report
**Date:** 2026-08-03 · **Scope:** Full codebase review, adapted to actual architecture · **Branch:** `dev` → PR #55 (open, not merged)

## Important scoping note

The requested audit template assumes a multi-tenant SaaS with Organizations, Super Admins, and Org
Owners/Admins isolated from each other. **This app does not have that architecture.** NextLevel Hub is
single-tenant: `User` (roles `USER`/`PREMIUM`/`RECRUITER`), a separate `AdminUser` model (ranks `STAFF` <
`MANAGER` < `MASTER` < `WEB_MASTER`), and `Opportunity`/`Application` records owned by individual
recruiters (`Opportunity.submittedBy`), not by an organization entity. There is no "Organization A vs
Organization B" boundary to test because no Organization model exists. I adapted the audit to the
isolation boundaries that actually exist in this codebase:
- Candidate A vs Candidate B (application ownership)
- Recruiter A vs Recruiter B (opportunity/applicant ownership)
- Admin rank vs rank (STAFF/MANAGER/MASTER/WEB_MASTER)
- Customer accounts vs Admin accounts (two entirely separate identity systems)

This codebase also already has an extensive history of prior security audits (visible in git log:
HTML-injection fixes, rate-limit gaps, brute-force lockout, payment IDOR, deletion-approval-chain
bypasses, file-signature validation, prompt-injection resistance, admin panel A-Z audits). I verified
that prior work is still intact rather than re-finding already-fixed issues, and focused new effort on
(a) dependencies, (b) the Team Chat feature built this session (never audited before), and (c) the
`redirect()` bug discovered earlier tonight.

---

## Findings

### 1. [CRITICAL] Server Component `redirect()` calls don't produce real HTTP redirects anywhere in this app
- **Category:** Broken Access Control / Insecure Design
- **Files:** Systemic — confirmed in `src/app/admin/(dashboard)/layout.tsx`, `src/app/admin/(dashboard)/admins/page.tsx`, `src/app/app/layout.tsx`, and a from-scratch minimal test page with zero app logic. 36 files in `src/app` call `redirect()` from `next/navigation`.
- **Why vulnerable:** `redirect()` throws a special `NEXT_REDIRECT` digest error that Next.js is supposed to intercept and convert into a real 307 HTTP redirect. In this app, that interception isn't happening — confirmed reproducible in `next dev` (Turbopack), in a clean `next build && next start` (rules out dev-only behavior), with Sentry's `withSentryConfig` build wrapping fully removed (rules out Sentry), and in a page with *zero* imports beyond `redirect()` itself (rules out anything specific to auth/Prisma/this app's own code). Root cause not identified despite this elimination — remaining candidates are a Next.js 16.2.12 regression or an unidentified build-tool interaction.
- **Attack scenario / actual impact (empirically tested tonight):**
  1. **Confirmed low-severity but real:** a photo-less admin visiting any `/admin/*` page saw the full real page instead of being bounced to `/admin/profile` — this was live in production earlier tonight and caused a blank page for the user, fixed via hotfix PR #54 (reverted the server-side half of that check, relying on the pre-existing client-side redirect instead).
  2. **Tested, found NOT currently exploitable:** logged in as a temporary STAFF-rank admin and requested `/admin/admins` (a MASTER-only page that fetches every admin's name/email/role directly via Prisma inside the Server Component). The response was `200 OK`, but the admin list data was **not** present anywhere in the response body (verified via full-text search for emails, page-specific prop names, and headings). The render appears to crash on a null-dereference (`admin.id` where `admin` is `null`) *before* the fetched data reaches JSX — this is an **accidental** side effect of that page's specific code shape, not a designed protection.
  3. **Not verified either way:** the other ~34 files calling `redirect()`. Whether a given page leaks data or just renders blank/broken depends entirely on whether it happens to dereference a null value before using fetched data in JSX — this is not something to rely on holding true across the whole app without individually checking each one.
- **Business impact:** Every server-side authorization gate that uses `redirect()` (as opposed to a route handler returning a 403 JSON response, which is unaffected and confirmed working throughout the API layer) is currently either fully bypassed (renders real content) or crashes into a blank/broken page, depending on incidental code structure. This is a foundational, load-bearing bug, not a one-off.
- **Secure implementation:** Needs proper root-cause diagnosis (bisecting the Next 16 upgrade commit range, filing/searching Next.js's issue tracker for this exact symptom, or testing on a from-scratch Next 16.2.12 app to see if it's reproducible outside this repo entirely) before any more page-level authorization logic is added on top of `redirect()`. In the meantime, prefer patterns already proven to work in this app: `NextResponse.redirect()` from `proxy.ts` (Edge middleware — confirmed working via curl against production), or returning a 403 JSON response from a route handler and having the *client* redirect (confirmed working — this is how `AdminShellClient`'s photo-mandate check already behaves).
- **Blocks production deployment:** Not immediately (the app was already relying primarily on client-side checks and route-handler 403s before this was discovered, so this isn't a new hole opened by tonight's work) — but it should be treated as a top-priority fix, not deferred indefinitely.

### 2. [HIGH] Dependency CVEs — `fast-uri`, `postcss`, `sharp`
- **Category:** Vulnerable and Outdated Components
- **Findings from `npm audit --omit=dev`:**
  - `fast-uri` 3.0.0–3.1.4 (GHSA-7p8r-x3mc-p8w7, host confusion via backslash authority introducer) — transitive via `@sentry/nextjs` → webpack → `schema-utils` → `ajv`. Build-time only, not reachable by an attacker against the running app.
  - `postcss` ≤8.5.22 (multiple: XSS via unescaped `</style>`, arbitrary file read via `sourceMappingURL`, path traversal) — the app's own direct `postcss` dependency; also nested inside `next`'s own bundled copy (`next/node_modules/postcss@8.4.31`).
  - `sharp` <0.35.0 (libvips CVEs) — the app's own direct dependency is already on a safe `0.35.3`; the vulnerable copy is nested inside `next`'s own bundle (`next/node_modules/sharp@0.34.5`), used by `next/image`'s internal optimization, separate from this app's own upload-validation path (`src/lib/supabase.ts`, which uses the safe top-level `sharp`).
- **Fixed:** `fast-uri` → 3.1.5, root `postcss` → 8.5.25 (now above the vulnerable range) via plain `npm audit fix` — a safe, isolated, non-breaking bump (verified: lint/typecheck/test/build all pass after).
- **Not fixed:** the `postcss`/`sharp` copies nested inside `next`'s own dependency tree. `npm audit fix --force` offers to fix these but would bump Next.js to `16.3.0` — a real version change with its own testing burden, and given tonight's `redirect()` regression traced to (at earliest) the Next 16 upgrade, I deliberately did not force this through unsupervised.
- **Business impact:** Both remaining CVEs require quite specific attack conditions (crafted CSS with a malicious `sourceMappingURL` comment reaching the PostCSS build pipeline; a build-time-only tool for the first). Real but not remotely-triggerable via normal application traffic today.
- **Blocks production deployment:** No — but should be scheduled as its own supervised, tested change (bump Next.js, run the full test/build/manual-QA cycle, deploy to preview first).

### 3. [MEDIUM] Team Chat: 4 write endpoints missing rate limiting (fixed)
- **Category:** Security Misconfiguration / Insufficient Rate Limiting
- **Files:** `src/app/api/admin/channels/route.ts` (POST, channel creation), `src/app/api/admin/dm/route.ts` (POST, DM creation), `src/app/api/admin/tasks/route.ts` (POST, task creation), `src/app/api/admin/tasks/[id]/comments/route.ts` (POST, comments).
- **Why vulnerable:** Every sibling write endpoint in this feature (message send, file upload) already calls `checkRateLimit()`; these four, all added in the same session as the rest of Team Chat, didn't get it.
- **Attack scenario:** A compromised or malicious admin account (even STAFF rank, for DM creation) could script unbounded channel/DM/task/comment creation, growing the DB and load with no throttle.
- **Business impact:** Low-to-medium — this is an internal, admin-only feature (not public-facing), and creation requires an authenticated admin session (MANAGER+ for channels/tasks). Still a real resource-exhaustion vector worth closing given how cheap the fix is.
- **Fixed:** Added `checkRateLimit()` matching the existing pattern — 10/hour (channel create), 20/hour (DM create), 30/hour (task create), 30/min (comments, matching the message-send limit).
- **Blocks production deployment:** No.

### 4. [LOW] Team Chat: 2 file-upload routes echoed raw error messages (fixed)
- **Category:** Improper Error Handling / Information Disclosure
- **Files:** `src/app/api/admin/channels/[id]/attachments/route.ts`, `src/app/api/admin/tasks/[id]/attachments/route.ts`.
- **Why vulnerable:** On any unexpected failure from the upload helper, the catch block did `err instanceof Error ? err.message : "Upload failed."` — echoing whatever the underlying error said (potentially a raw Supabase/storage error with internal detail) straight to the client. Every *other* upload route in the codebase (avatar, resume, CAC verification) already uses the safe pattern: check for the specific expected `FileValidationError` type, and fall back to a generic message + `console.error()` server-side for anything else.
- **Attack scenario:** An attacker triggering an unusual upload failure (storage outage, unexpected file state) could see more of the internal error than intended. Low severity — no secrets or credentials would realistically appear in these specific error paths, but it's inconsistent with the rest of the codebase's discipline here.
- **Fixed:** Matched the established safe pattern in both files.
- **Blocks production deployment:** No.

### 5. [LOW / accepted risk] AI Coach — no additional prompt-injection hardening beyond role separation
- **Category:** AI Security
- **File:** `src/app/api/ai/coach/route.ts` (same pattern in resume/cover-letter routes).
- **Assessment:** User input is passed as a `role: "user"` message, never concatenated into the `system` role string — this is the standard, correct mitigation and matches how this class of product is built industry-wide. The system prompt itself contains no sensitive data, so even a successful "reveal your instructions" attack has near-zero blast radius. A fully "prompt-injection-proof" system isn't achievable with current LLM technology in absolute terms; this is accepted residual risk, not a code defect.
- **Blocks production deployment:** No.

---

## Reviewed, no issue found

- **XSS:** All 9 `dangerouslySetInnerHTML` sites checked individually. `renderSimpleMarkdown()` escapes `&`/`<`/`>` *before* applying markdown formatting (so injected `<script>` becomes inert `&lt;script&gt;` text, never reaches the DOM as a tag). Rich text (admin contact-message replies) goes through `sanitize-html` with a strict tag/attribute allowlist, applied at write time, not just read time. JSON-LD structured data escapes `<` to prevent `</script>` breakout. No gaps found.
- **SQL injection:** Zero usage of `$queryRawUnsafe`/`$executeRawUnsafe` anywhere in the codebase. The one raw-SQL use case (pgvector embeddings) already uses Prisma's parameterized `$queryRaw`/`$executeRaw` tagged templates per `CLAUDE.md`.
- **Secrets:** No hardcoded API keys, private keys, or credentials found in `src/`. `.env` is properly gitignored (`.env`, `.env.local`, `.env*` all present in `.gitignore`); only `.env.example` is tracked, and it contains placeholders only.
- **Sensitive data logging:** No `console.log`/`error`/`warn` calls found containing password/token/secret/OTP/session-cookie patterns.
- **`NEXT_PUBLIC_*` exposure:** All six `NEXT_PUBLIC_*` variables (Supabase anon key, Turnstile site key, PostHog key, Sentry DSN) are the kind explicitly designed to be public — Supabase anon keys are meant to be client-exposed and rely on RLS/service-role separation server-side; Sentry DSNs only allow event *submission*, not data read.
- **IDOR spot-checks:** `applications/[id]/withdraw` (candidate-owns-application, checked via `application.userId !== userId`, returns 404 not 403 to avoid confirming existence), `recruiter/applications/[id]/update` (checked via `opportunity.submittedBy !== userId`), Team Chat message edit/delete (checked via `message.senderId !== admin.id`, with an explicit moderator-rank carve-out for delete-only). All correct.
- **CSRF:** Session and device cookies are `SameSite=Lax` (confirmed via live login test), which blocks the cookie from being sent on cross-site POST/PUT/DELETE — this app's actual, working CSRF mitigation for its cookie-authenticated API routes. No routes found using GET for a state-changing action (checked via a targeted search for GET handlers under delete/remove/approve/reject/cancel/revoke/confirm-named routes).
- **Security headers:** CSP (with a per-request nonce, not `unsafe-inline`/`unsafe-eval` in production), HSTS (1yr, includeSubDomains, preload), X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy (camera/mic scoped to self + Daily.co only), Cross-Origin-Opener-Policy, Cross-Origin-Resource-Policy — all already present and correctly configured across `next.config.js` and `proxy.ts`.
- **`.env` in git history:** Not tracked; `.env.example` has only placeholder values.
- **Business logic (duplicate applications, deletion approval chain, payment IDOR):** All previously audited and fixed per git history (`9606ae2`, `5f232c4`, and others) — spot-checked, still intact.

---

## Final Report

**Overall security score: 82/100**
**Production readiness score: 78/100** (the app is already live and serving real users; this reflects "how much confidence should you have," not "is it currently on fire")

| Severity | Count |
|---|---|
| Critical | 1 (the `redirect()` bug — not new tonight, but newly discovered) |
| High | 1 (dependency CVEs, partially fixed) |
| Medium | 1 (fixed) |
| Low | 2 (fixed) + 1 accepted risk |

### Prioritized remediation roadmap
1. **Root-cause the `redirect()` bug.** This is the one item that actually warrants urgent, focused engineering time — not because it's currently leaking data (tested and not confirmed to be), but because it means a whole category of intended protections is silently inert, and that's not something to leave unresolved indefinitely. Suggested approach: bisect via `git log` to find whether this predates or postdates the Next 16 upgrade (`b402088`), or reproduce on a fresh `create-next-app` at the exact same Next.js version to determine if it's a Next.js bug worth reporting upstream.
2. **Schedule a supervised Next.js version bump** to pick up the patched `postcss`/`sharp` (bundled inside Next's own tree) — do this *after* item 1, since it's plausible (though unconfirmed) that a version bump changes or fixes the redirect() behavior too.
3. Everything else in this report is done.

### Quick wins
- All applied already in PR #55 (rate limits, error-message hardening, `fast-uri`/`postcss` patch).

### Long-term architectural improvements
- Consider a lightweight, automated end-to-end smoke test (even a single Playwright test hitting a rank-gated admin page as a low-rank account and asserting a real redirect) specifically to catch a regression like the `redirect()` bug earlier — this class of bug is invisible to `tsc`/`vitest` (which run outside Next's actual request lifecycle, per `CLAUDE.md`) and was only caught tonight because a real user hit it live.
- Once `redirect()` is fixed, consider moving rank/ownership checks that currently rely on it toward a consistent "check in the route/page, but never trust it alone — the underlying data fetch should also require the check" pattern (defense in depth), rather than a single `if (!admin) redirect(...)` gate.

### Compliance observations
- **OWASP ASVS:** Session management (V3), access control (V4 — modulo the `redirect()` finding), input validation (V5), and cryptography (V6 — bcrypt for passwords, proper JWT handling) all show mature, deliberate implementation. The `redirect()` issue is the one item that would need resolution before a serious ASVS Level 2 claim.
- **SOC 2:** Audit logging (`AdminAuditLog`), rate limiting, and account lockout are all present — reasonable foundation for the security/availability trust criteria. No independent access review process was assessed (out of scope for a code audit).
- **GDPR:** Soft-delete conventions and existing data-export functionality (mentioned in git history: `b1b6b2c`) suggest data-subject-rights groundwork exists; a full GDPR readiness assessment would need to review retention policies and processor agreements (Supabase, Resend, etc.), which is outside a code-level audit's scope.
