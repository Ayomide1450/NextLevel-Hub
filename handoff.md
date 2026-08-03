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

Interactive browser verification of the login → team chat → ring → photo-gate flow was **not** completed
(see Failed Attempts below). Everything else (server behavior, page rendering, gating logic) was verified
via `curl`, direct HTML inspection, and code review.

The local dev server that was running for testing has been **stopped** — a second Claude session was
found to be actively working in this same repo directory with its own dev server running concurrently,
and the two were racing on the same `.next` build cache (corrupted a generated, gitignored types file —
harmless, but confirms real collision risk). Don't run a dev server here without checking whether that
other session still has one up.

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

1. Log in as a real admin and manually click through: the `/admin/profile` redirect gate for a fresh
   admin with no photo, uploading a photo, Team Chat send/receive between two admin sessions, and the
   ring/badge/banner firing on a new message.
2. Decide whether Team Chat should stay a single shared channel or later grow into per-admin DMs — current
   implementation is deliberately the simpler "one channel for everyone" design.
3. Committed and pushed to `origin/dev` (`37892e8`) — open a PR into `main` when ready, per this repo's
   normal workflow.
4. Confirm with whoever is running the other concurrent Claude session before starting another local dev
   server against this same checkout, to avoid another `.next` cache collision.
