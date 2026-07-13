# NextLevel Hub

AI-powered career & opportunity platform — discover, prepare for, and win scholarships, jobs, internships, grants, and fellowships.

## Stack
- Next.js 15 (App Router) + TypeScript + Tailwind CSS
- PostgreSQL + Prisma ORM (tested with Supabase)
- Auth.js (NextAuth v5) — email/password + Google + LinkedIn
- OpenAI API — Resume Analyzer, Cover Letter Generator, AI Career Coach
- Resend / Stripe / Paystack — scaffolded, not yet wired up

## What's real right now
- ✅ Signup/login/logout with a real database (Supabase/Postgres)
- ✅ Opportunities, Saved, Applications, Dashboard, Profile — all read/write real data
- ✅ AI Resume Analyzer, Cover Letter Generator, AI Career Coach — all call OpenAI for real and save results to your database
- ✅ Admin panel — manage opportunities (create/edit/delete) and users (change role), gated to `ADMIN` role only
- ⏳ Not yet wired up: real resume file upload/parsing (currently paste-text only), email verification, Stripe/Paystack billing, submissions queue, campaigns, reports

## Getting started

### 1. Install
```bash
npm install
```

### 2. Set up your database (Supabase)
Create a free project at [supabase.com](https://supabase.com) → Project Settings → Database →
copy the **Session pooler** connection string (not the direct connection — it often fails on
Windows/home networks due to IPv6).

### 3. Configure `.env`
```bash
copy .env.example .env
```
Fill in:
- `DATABASE_URL` — from step 2
- `NEXTAUTH_SECRET` — run `npx auth secret` to generate one
- `GROQ_API_KEY` — from [console.groq.com/keys](https://console.groq.com/keys) (required for AI features to work — without it they'll return a clear error instead of failing silently)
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
There's no self-serve way to become an admin (correctly, for security). After signing up:
1. Open `npx prisma studio` (opens a browser-based database editor)
2. Go to the `User` table, find your account
3. Change `role` from `USER` to `ADMIN`
4. Refresh the app — you now have access to `/admin`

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
1. Real resume file upload — wire up Supabase Storage + a PDF/DOCX text extraction library (e.g. `pdf-parse`, `mammoth`) so the Resume Analyzer works on uploaded files instead of pasted text
2. Email verification on signup (Resend)
3. Stripe/Paystack billing to actually gate Premium features
4. Admin: Submissions queue, Announcements, Campaigns, Reports (currently placeholder)
