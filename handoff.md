# Handoff

## 1. Goal

Add an internal admin messaging platform to the admin panel:

- Admins can communicate with each other (reports, status updates, handoffs) in a shared channel.
- Remove the customer-facing Help Assistant widget from the admin panel (it's meant for end users, not admins).
- Add an audible "ringing" alert so admins notice new team messages, similar to the existing Live Chat ring.
- Require every admin account to have a profile photo.

## 2. Current State

All code changes are written, typecheck/lint/test all pass, and the schema has already been pushed to the
shared dev database via `npx prisma db push` (additive only — new nullable columns + one new table, no
data loss). Committed and pushed to `origin/dev` as commit `37892e8` ("Add internal admin team chat,
required profile photos, and hide customer help widget from admin panel"), fast-forwarded cleanly on top
of the other Claude session's `85ef680` with no conflicts. Two unrelated untracked files present in the
working tree (`NextLevel-Hub-Production-Readiness-Report.pdf`, `NextLevel-Hub-Zoho-Reply-Template.html`)
were deliberately left out of the commit — they predate this work and aren't part of it.

Interactive browser verification of the login → team chat → ring → photo-gate flow is now **complete**
(this session). Full click-through, two-admin round trip, all passed — see section 7 below for details
and for a real root cause on the earlier browser-automation failures (it was never an app bug).

The local dev server started for this session's testing has been **stopped** again afterwards. The repo
was confirmed idle (no other node/dev-server processes, clean `git status`) before starting it this time,
so there was no cache-collision risk this round — but the general caution from the prior session (don't
run a second concurrent dev server against this checkout without checking) still stands.

## 3. Active files

New files:
- `src/app/admin/(dashboard)/profile/page.tsx` — admin profile page (server component)
- `src/app/admin/(dashboard)/profile/AdminProfileClient.tsx` — photo upload UI
- `src/app/admin/(dashboard)/team-chat/page.tsx` — Team Chat page
- `src/app/admin/(dashboard)/team-chat/TeamChatClient.tsx` — Team Chat UI (polling, send)
- `src/app/api/admin/profile/avatar/route.ts` — admin avatar upload endpoint
- `src/app/api/admin/messages/route.ts` — GET (list) / POST (send) shared channel
- `src/app/api/admin/messages/unread/route.ts` — lightweight unread count + latest, for the panel-wide badge/ring
- `src/app/api/admin/messages/read/route.ts` — advances the admin's read cursor
- `src/components/layout/AdminMessageBanner.tsx` — dismissible/mutable "new team message" banner

Modified files:
- `prisma/schema.prisma` — added `AdminUser.image`, `AdminUser.lastReadAdminMessageAt`, new `AdminMessage` model
- `src/lib/admin-session.ts` — `getVerifiedAdmin()` / `requireAdmin()` now also return `image`
- `src/app/admin/(dashboard)/layout.tsx` — passes `hasProfilePhoto` into the shell
- `src/components/layout/AdminShellClient.tsx` — photo-gate redirect, unread-message polling, ring-on-arrival, renders `AdminMessageBanner`
- `src/components/layout/AdminSidebar.tsx` — "Team Chat" nav item + unread badge, "My Profile" link
- `src/components/HelpWidget.tsx` — returns `null` when `pathname` starts with `/admin`
- `CLAUDE.md` — documents the new Internal admin team chat + profile-photo-required subsystems

Reference-only (not modified, but relevant precedent this work follows):
- `src/lib/ring-tone.ts` (`playRingTone()`, reused as-is)
- `src/lib/supabase.ts` (`uploadAvatar()`, reused as-is)
- `src/components/layout/IncomingCallBanner.tsx` (styling/pattern reused for `AdminMessageBanner`)
- `src/app/api/profile/avatar/route.ts` (pattern mirrored for the admin equivalent)

## 4. Changes made

1. **Schema**: `AdminUser.image String?` (profile photo URL), `AdminUser.lastReadAdminMessageAt DateTime?`
   (sliding read cursor, same pattern as `NotificationSubscription.lastSentAt`), and a new `AdminMessage`
   model (`senderId`/`senderName`/`senderRole` as plain columns, not a relation — same reasoning as
   `Opportunity.postedByAdminName`). Pushed with `npx prisma db push --skip-generate`, then
   `npx prisma generate`.
2. **Team Chat**: one shared channel, not per-admin DMs. Polling-based (3s on the page itself, 5s
   panel-wide for the unread count), matching the existing Live Chat/Support chat convention rather than
   introducing a realtime service.
3. **Ringing**: reused `playRingTone()` as-is. `AdminShellClient` rings when the unread count increases
   and the admin isn't already on `/admin/team-chat`; mutable independently of the Live Chat mute toggle.
4. **Profile photo gate**: `AdminShellClient` redirects (client-side, via `usePathname`/`router.replace`)
   any admin with `image: null` to `/admin/profile` and won't let them navigate elsewhere until they
   upload one. Enforced in the shell, not the DB — the column has to stay nullable for admins who haven't
   uploaded yet.
5. **HelpWidget hidden on `/admin/*`**: it's rendered globally in the root layout for every route (incl.
   admin), so the fix is inside the widget itself (`if (pathname?.startsWith("/admin")) return null;`)
   rather than touching the shared root layout.
6. **Docs**: added an "Internal admin team chat" section to `CLAUDE.md` following the existing
   documentation style (why, not just what).

## 5. Failed attempts

- **Interactive browser login verification (incomplete)**: created a temporary `WEB_MASTER` admin
  (`qa-test-admin@nextlevelhub.test`) to log in via Chrome automation and click through Team Chat / the
  ring / the photo gate. The login form's email field kept reverting to empty at the moment of submit
  (via both mouse click and Enter-key submission, across multiple fresh tabs), with no server-side
  redirect and no console error — looks like interference from something in that browser profile, not an
  app bug (confirmed separately via `curl`, which renders `/admin/login` correctly with no redirect).
  **The temporary test admin has already been deleted** — nothing was left behind. If you want to
  actually click through the flow, log in manually with a real admin account, or investigate the browser
  automation session further.
- **`http://localhost:3000/admin/login` intermittently redirected to `/login`**: turned out to be Chrome's
  own address-bar prediction/prerendering for this heavily-used browser profile (a background prefetch of
  `/app/dashboard`, a frequently-visited URL in this profile, got activated into the visible tab).
  Confirmed via `curl` (no redirect server-side) and by switching to `http://127.0.0.1:3000/...` (no
  prediction history for that host), which loaded correctly. Not a code issue — just use `127.0.0.1`
  instead of `localhost` if this recurs.
- **`git add -A` mistake**: briefly staged my changes together with the other Claude session's
  already-staged, unrelated files. Caught and reverted immediately with a scoped `git reset` before
  anything was committed — no lasting effect, but worth knowing this repo currently has another active
  session's work sitting in the index.

## 6. Next steps

1. ~~Log in as a real admin and manually click through...~~ **Done — see section 7.**
2. Decide whether Team Chat should stay a single shared channel or later grow into per-admin DMs — current
   implementation is deliberately the simpler "one channel for everyone" design.
3. Committed and pushed to `origin/dev` (`37892e8`, `553838b`) — open a PR into `main` when ready, per this
   repo's normal workflow. No new code changes this session, so nothing further to commit.
4. Confirm with whoever is running any other concurrent Claude session before starting another local dev
   server against this same checkout, to avoid a `.next` cache collision.

## 7. Interactive verification (this session)

Created two temporary admins via a one-off script (`AdminUser.upsert`, deleted afterward along with their
test messages — nothing left in the DB): `qa-verify-1` (WEB_MASTER, no photo, to test the gate) and
`qa-verify-2` (STAFF, pre-set placeholder photo). Ran the dev server, drove Chrome through the full flow,
and confirmed every piece works:

- **Photo gate**: fresh WEB_MASTER admin with `image: null` logging in is redirected client-side to
  `/admin/profile` from anywhere else in the panel; "You need a profile photo to continue" shown; after
  uploading (`POST /api/admin/profile/avatar`, real Supabase URL returned), the gate clears and `/admin`
  renders normally on next load.
- **Team Chat**: sent a message as admin1 (`Aug 3, 12:47 PM`), confirmed it renders with sender
  name/role. Logged in separately as admin2 — got the unread badge ("1") on the Team Chat nav item, and
  the `AdminMessageBanner` fired at the top ("New team message — QA Verify One: ..."). Clicking the
  banner's "View" button navigated to Team Chat, the message loaded, and the badge cleared (read cursor
  advanced). Admin2 replied; logged back in as admin1 and got the banner for admin2's reply immediately —
  confirms the sliding read-cursor and cross-admin notification both work correctly in both directions.
- **HelpWidget**: not re-checked directly this session (already covered by code review + the `pathname`
  check being trivially correct), but nothing in this session's testing contradicts it.

**Root cause of the previous session's browser-login failures (not an app bug):** reproduced the exact
symptom (email/password fields silently reverting to empty, native `GET` form submission instead of the
React-handled POST) on `http://127.0.0.1:3000`. Server logs showed why: `⚠ Blocked cross-origin request to
Next.js dev resource /_next/webpack-hmr from "127.0.0.1"` — Turbopack's dev client refuses HMR websocket
connections from `127.0.0.1` unless it's added to `allowedDevOrigins`, and losing that connection was
enough to make the login page's client-side form handling flaky/unhydrated-feeling (later clicks landed as
plain native submits). Switching to `http://localhost:3000` for all further navigation fixed it completely
— real React click handling, real `fetch` calls, no reverted fields, no reload loops. The earlier
`localhost` concern (Chrome address-bar prediction hijacking navigation) turned out to only apply to
*typing* a URL into the omnibox; it doesn't affect a browser-automation tool driving `navigate` directly.
**Recommendation for next time**: always drive this app's dev server via `localhost`, not `127.0.0.1`,
when doing interactive browser verification.
