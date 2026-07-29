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
export const authConfig: NextAuthConfig = {
  // Without this, Auth.js resolves any relative redirect (signIn/signOut
  // callbackUrls, the authorized-page bounce) against NEXTAUTH_URL instead
  // of the actual incoming request's host. NEXTAUTH_URL is pinned to the
  // production domain for both Preview and Production in Vercel — so every
  // preview deployment's login/logout was silently redirecting users over
  // to production instead of staying on the preview. Auth.js is documented
  // to auto-enable this on Vercel, but that auto-detection isn't reliably
  // kicking in on this beta version — setting it explicitly is the
  // officially recommended fix.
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
