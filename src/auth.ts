import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import LinkedIn from "next-auth/providers/linkedin";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { verifyUserCredentials, verifyAdminCredentials, EmailNotVerified } from "@/lib/credentials-auth";

// Auth.js v5 masks any plain `throw new Error(...)` inside authorize() down to
// a generic "CredentialsSignin" code — it does NOT forward the message to the
// client. To surface a specific reason, you must throw a subclass of
// CredentialsSignin with a custom `code`.
class EmailNotVerifiedError extends CredentialsSignin {
  code = "EMAIL_NOT_VERIFIED";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // Default is 30 days — far too long for a platform handling personal data
  // and job applications. 8 hours means staying idle overnight (or for an
  // extended break) requires logging back in, without being annoying during
  // a normal active session.
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: {
    signIn: "/login",
    newUser: "/app/onboarding",
  },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: { params: { prompt: "select_account" } },
    }),
    LinkedIn({
      clientId: process.env.LINKEDIN_CLIENT_ID,
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
    }),
    // Regular customer login — checks the User table.
    Credentials({
      id: "credentials",
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        try {
          return await verifyUserCredentials(credentials.email as string, credentials.password as string);
        } catch (err) {
          if (err instanceof EmailNotVerified) throw new EmailNotVerifiedError();
          throw err;
        }
      },
    }),
    // Admin login — completely separate identity, checks the AdminUser table
    // instead of User. Deliberately different credentials from the customer
    // login: an admin does not need (and by default won't have) a regular
    // User account at all. Only reachable via /admin/login, which calls
    // signIn("admin-credentials", ...) explicitly — the regular /login page
    // never touches this provider.
    Credentials({
      id: "admin-credentials",
      name: "Admin Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        return await verifyAdminCredentials(credentials.email as string, credentials.password as string);
      },
    }),
  ],
  callbacks: {
    // Google/LinkedIn already verify the email on their end — mark it verified
    // in our DB on first OAuth sign-in so those users skip our own code-verification step.
    async signIn({ user, account }) {
      if (account?.provider && account.provider !== "credentials" && account.provider !== "admin-credentials" && user.email) {
        await prisma.user.update({
          where: { email: user.email },
          data: { emailVerified: new Date() },
        }).catch(() => {
          // Non-fatal — if this races with adapter user creation, the next sign-in will retry it.
        });
      }
      return true;
    },
    // Persist role + account type onto the JWT. accountType distinguishes an
    // AdminUser session (role: STAFF/MANAGER/MASTER) from a regular customer
    // session (role: USER/PREMIUM) — they're different tables entirely, so
    // this flag is how the rest of the app (middleware, admin pages) tells
    // them apart. Also handles client-triggered updates (via
    // useSession().update()) — used after an avatar upload so the topbar
    // reflects the new image without requiring a full re-login.
    async jwt({ token, user, account, trigger, session }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.accountType = account?.provider === "admin-credentials" ? "admin" : "user";
      }
      if (trigger === "update" && session?.image) {
        token.picture = session.image;
      }
      return token;
    },
    // Attach id + role + accountType to the session so the app can read it client-side.
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        (session.user as { role?: string; accountType?: string }).role = token.role as string;
        (session.user as { role?: string; accountType?: string }).accountType = token.accountType as string;
      }
      return session;
    },
  },
});
