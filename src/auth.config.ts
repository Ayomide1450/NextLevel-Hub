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
  session: { strategy: "jwt", maxAge: 5 * 60, updateAge: 2 * 60 },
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
