# NextLevel Hub

AI-powered career & opportunity platform — discover, prepare for, and win scholarships, jobs, internships, grants, and fellowships.

## Stack
- Next.js 15 (App Router) + TypeScript + Tailwind CSS
- PostgreSQL + Prisma ORM (Supabase), with pgvector powering AI semantic search
- Auth.js (NextAuth v5) — email/password + Google + LinkedIn for customers, plus a fully separate admin credentials system
- Groq (primary) with automatic fallback to Gemini, OpenRouter, and Mistral — Resume Analyzer, Cover Letter Generator, AI Career Coach
- Amazon SES — fully wired for all transactional email, with Resend as an automatic fallback
- Paystack (NGN) and NOWPayments (crypto) — both fully wired for Premium billing. Stripe is not integrated.

## What's real right now
- ✅ Signup/login/logout with a real database (Supabase/Postgres), email verification, optional 2FA, new-device login verification, and account lockout
- ✅ Opportunities, Saved, Applications, Dashboard, Profile — all read/write real data, with AI semantic search on top of keyword search
- ✅ AI Resume Analyzer (paste-text), Resume Builder, Cover Letter Generator, AI Career Coach — all call a real AI provider and save results to your database
- ✅ A separate resume file upload flow (PDF/DOCX) with real text extraction — distinct from the paste-text Resume Analyzer above
- ✅ Premium billing via Paystack or NOWPayments — real checkout flows with webhook-verified grants
- ✅ Full three-tier admin panel (Staff/Manager/Master/Web Master — a completely separate identity from customer accounts, not a role on the User table) — opportunity management, user management, a recruiter-submissions review queue, campaigns, reports, audit log, and system health/ops dashboards
- ✅ Recruiter accounts — company verification (CAC document upload), job posting (internal or external application methods), applicant review, and interview scheduling
- ⏳ Not yet wired up: Stripe (the other two payment providers already cover checkout)

## Getting started

### 1. Install
```bash
npm install
```

### 2. Set up your database (Supabase)
Create a free project at [supabase.com](https://supabase.com) → Project Settings → Database.

- **Local dev (`DATABASE_URL`)** — copy the **Session pooler** connection string (not the direct
  connection — it often fails on Windows/home networks due to IPv6), and append
  `?connection_limit=20` to it. Session pooler's own default already leaves Prisma with a small
  pool (observed as low as `connection_limit: 5` in real error output) — fine for `next dev` alone,
  but a `next dev` server and a parallel Playwright-driven Prisma client (`npx playwright test`)
  contend for that same small pool and will intermittently throw `Timed out fetching a new
  connection from the connection pool` on real, otherwise-passing specs (confirmed root cause of
  `team-chat`/`session-replay-capture`'s local E2E flakiness — not a code bug). `20` is comfortably
  above what dev + a single-worker Playwright run needs concurrently.
- **Production/Vercel (`DATABASE_URL`)** — use the **Transaction pooler** string instead (port
  `6543`), with `?pgbouncer=true&connection_limit=1` appended. Vercel runs many concurrent
  serverless function instances, each opening its own Prisma connection pool; Session pooler mode
  hands each one a dedicated Postgres backend connection that stays reserved for the life of that
  pgbouncer session, so it exhausts Supabase's connection cap far faster under concurrent load than
  Transaction mode (which multiplexes many short-lived client connections onto a small number of
  real Postgres connections — exactly what a serverless deployment needs). `connection_limit=1`
  matters too: without it, Prisma opens several connections *per function instance* on top of
  pgbouncer's own pooling, which defeats the point. This is the most likely cause of the recurring
  "can't reach database server" errors seen on `/admin/ops` in production — confirm your production
  `DATABASE_URL` is actually on the Transaction pooler (port `6543`), not Session (port `5432`).
- **Migrations (`DIRECT_URL`)** — copy the **direct connection** string (port `5432`, no pooler) for
  both local dev and production. `prisma db push`/`generate` need a real, non-pooled connection.

### 3. Configure `.env`
```bash
copy .env.example .env
```
Fill in:
- `DATABASE_URL` — from step 2
- `NEXTAUTH_SECRET` — run `npx auth secret` to generate one
- `GROQ_API_KEY` — from [console.groq.com/keys](https://console.groq.com/keys) (required for AI features to work — without it they'll return a clear error instead of failing silently). The AI Voice Interview's spoken questions (`src/lib/text-to-speech.ts`, Groq's `playai-tts` model) need this same key, but PlayAI TTS specifically needs its terms accepted once per account in the Groq console (Playground → try any `playai-tts` voice) before this key can call it — until then, `generateSpeech()` throws and the interview transparently falls back to the browser's own built-in voice, it never breaks.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — optional, see below
- `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET` — optional, see below

### 4. Push the schema and seed sample data
```bash
npx prisma generate
npx prisma db push
npx prisma db seed
```
The seed script loads 8 real opportunities (Chevening, Google UX Internship, etc.) so the app isn't empty on first run.

### 5. Run it
```bash
npm run dev
```
Visit `http://localhost:3000`, sign up for a real account, and everything you do — saving
opportunities, tracking applications, generating a cover letter — writes to your actual database.

## Making yourself an admin
Admin accounts are a completely separate identity from customer accounts — not a role on the `User`
table (there's no `ADMIN` value in that enum at all), and not something you create by signing up. Run
the bootstrap script to create the first Master Admin:
```bash
npx tsx prisma/seed-admin.ts "Your Name" you@email.com "a-strong-password"
```
Then sign in at `/admin/login` with that email/password — separate from the regular `/login` page.
Every admin created after this can be added through `/admin/admins` instead, once at least one Master
exists.

## Setting up Google login (optional)
1. [console.cloud.google.com](https://console.cloud.google.com) → APIs & Services → Credentials → Create OAuth client ID → Web application
2. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`
3. Copy Client ID/Secret into `.env`

## Setting up LinkedIn login (optional)
1. [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps) → Create app
2. Auth tab → add redirect URL: `http://localhost:3000/api/auth/callback/linkedin`
3. Request the "Sign In with LinkedIn using OpenID Connect" product
4. Copy Client ID/Secret into `.env`

> Skipping Google/LinkedIn is fine — email/password signup works without them.

## Next steps
1. Stripe billing, if you want a third checkout option alongside the existing Paystack/NOWPayments
2. Feed the Resume Analyzer's paste-text flow from the separate PDF/DOCX upload-and-extract flow that already exists, so uploading a file also runs it through the analyzer directly instead of requiring a copy-paste step
