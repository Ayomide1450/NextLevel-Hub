import NextAuth from "next-auth";
import type { NextAuthConfig } from "next-auth";
import { prisma } from "@/lib/prisma";

/**
 * The Edge-safe subset of the full auth config in src/auth.ts — no
 * Credentials providers here, since their authorize() functions pull in
 * bcryptjs and Node's crypto module (via device-trust.ts), neither of
 * which run in the Edge Runtime that middleware.ts executes in.
 *
 * This is purely additive: nothing in src/auth.ts changes, removes, or
 * duplicates logic differently — it imports and spreads THIS object, then
 * adds the full provider list (OAuth + Credentials) on top. This file
 * exists so middleware can get its own lightweight `auth()` without ever
 * bundling bcrypt/crypto into the Edge bundle.
 *
 * session/pages/jwt/session below are copied verbatim from src/auth.ts —
 * keep them in sync if either changes.
 */
// next-auth v5 resolves EVERY relative redirect (middleware login/callback
// bounces, signOut()'s callbackUrl) by calling reqWithEnvURL() internally
// (node_modules/next-auth/lib/env.js, invoked from lib/index.js in both the
// middleware wrapper's handleAuth() and the /api/auth/* route handler) —
// and that function UNCONDITIONALLY overwrites the incoming request's
// origin with `process.env.AUTH_URL ?? process.env.NEXTAUTH_URL` whenever
// either is set, regardless of trustHost. NEXTAUTH_URL is one Vercel value
// shared by Production AND Preview (also read directly by payments/email/
// sitemap code elsewhere in this app, so it can't just be removed), which
// meant every preview deployment's login/logout silently redirected to
// production. AUTH_URL takes priority over NEXTAUTH_URL in that lookup and
// isn't read anywhere else in this codebase, so computing it here — once,
// per cold start, from Vercel's own per-deployment env vars — fixes
// Auth.js's own URL resolution without touching NEXTAUTH_URL or any of its
// other consumers.
//
// VERCEL_URL is always the deployment's own *.vercel.app host, even in
// production, so production must stay hardcoded; only Preview/Development
// should follow a Vercel-provided URL. Prefer VERCEL_BRANCH_URL (stable
// per-branch, e.g. next-level-hub-git-dev-....vercel.app, unchanged across
// every push to that branch) over VERCEL_URL (a new host on every single
// deployment) specifically so Google/LinkedIn OAuth's authorized-redirect-
// URI can be registered ONCE against a URL that doesn't change — register
// https://<VERCEL_BRANCH_URL>/api/auth/callback/{google,linkedin} in each
// provider's console to make OAuth work on preview. Falls back to
// VERCEL_URL for any deployment not associated with a git branch. Wrapped
// in try/catch because Edge Runtime's process.env mutability isn't
// guaranteed — if this silently no-ops, trustHost below is the fallback
// that still trusts the real Host header.
if (!process.env.AUTH_URL) {
  try {
    if (process.env.VERCEL_ENV === "production") {
      process.env.AUTH_URL = "https://nextlevelhub.xyz";
    } else if (process.env.VERCEL_BRANCH_URL) {
      process.env.AUTH_URL = `https://${process.env.VERCEL_BRANCH_URL}`;
    } else if (process.env.VERCEL_URL) {
      process.env.AUTH_URL = `https://${process.env.VERCEL_URL}`;
    }
  } catch {
    // no-op — trustHost below covers this
  }
}

export const authConfig: NextAuthConfig = {
  // Fallback for the (normally unreachable, now that AUTH_URL is computed
  // above) case where AUTH_URL/NEXTAUTH_URL end up unset entirely — trusts
  // the request's real Host header instead of erroring. Also what makes
  // local dev (no Vercel env vars at all) work correctly.
  trustHost: true,
  // maxAge is a ceiling for total inactivity, not how long an active user
  // gets — SessionProviderWrapper polls /api/auth/session every few minutes
  // while a tab is open (see refetchInterval there), and any poll past
  // updateAge re-issues the JWT with a fresh expiry. That combination is
  // what keeps someone filling out a long form (or anything else that
  // doesn't itself trigger a session check) logged in for as long as the
  // tab stays open, while a genuinely abandoned session still expires.
  // Immediate forced logout (password change, "log out everywhere", admin
  // security actions) doesn't depend on this at all — it's enforced
  // separately via User.sessionVersion, checked in getVerifiedUserId().
  session: { strategy: "jwt", maxAge: 8 * 60 * 60, updateAge: 5 * 60 },
  pages: {
    signIn: "/login",
    newUser: "/app/onboarding",
  },
  providers: [], // intentionally empty — middleware only ever reads an existing JWT, never invokes a provider's authorize()
  callbacks: {
    async jwt({ token, user, account, trigger, session }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.accountType = account?.provider === "admin-credentials" ? "admin" : "user";
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion ?? 0;

        if (account?.provider && account.provider !== "credentials" && account.provider !== "admin-credentials") {
          await prisma.user.update({
            where: { id: (user as { id: string }).id },
            data: { emailVerified: new Date() },
          }).catch((err) => console.error("Failed to auto-verify OAuth sign-in:", err));
        }
      }
      if (trigger === "update" && session?.image) {
        token.picture = session.image;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        (session.user as { role?: string; accountType?: string; sessionVersion?: number }).role = token.role as string;
        (session.user as { role?: string; accountType?: string; sessionVersion?: number }).accountType = token.accountType as string;
        (session.user as { role?: string; accountType?: string; sessionVersion?: number }).sessionVersion = token.sessionVersion as number;
      }
      return session;
    },
  },
};

// Middleware-only, Edge-safe auth() — built from the config above with zero
// providers, so bcryptjs/crypto never enter the Edge bundle. Reads/decodes
// the existing JWT only; never invokes a provider's authorize().
export const { auth } = NextAuth(authConfig);
