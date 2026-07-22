import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import LinkedIn from "next-auth/providers/linkedin";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { verifyUserCredentials, verifyAdminCredentials, EmailNotVerified } from "@/lib/credentials-auth";
import { computeFingerprint, getDeviceIdFromCookieHeader, isDeviceTrusted, trustDevice, sendDeviceVerificationCode, verifyDeviceCode } from "@/lib/device-trust";

// Auth.js v5 masks any plain `throw new Error(...)` inside authorize() down to
// a generic "CredentialsSignin" code — it does NOT forward the message to the
// client. To surface a specific reason, you must throw a subclass of
// CredentialsSignin with a custom `code`.
class EmailNotVerifiedError extends CredentialsSignin {
  code = "EMAIL_NOT_VERIFIED";
}
class NewDeviceCodeSentError extends CredentialsSignin {
  code = "NEW_DEVICE_CODE_SENT";
}
class InvalidDeviceCodeError extends CredentialsSignin {
  code = "INVALID_DEVICE_CODE";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // Explicit choice: 5-minute idle timeout. Any page visit within a 5-minute
  // window extends it (updateAge below); stop entirely for 5 minutes and the
  // next click anywhere sends you back to login. This is deliberately
  // aggressive — most sites use hours to days — chosen here specifically for
  // tighter security at the cost of needing to log back in often during any
  // pause in activity.
  session: { strategy: "jwt", maxAge: 5 * 60, updateAge: 2 * 60 },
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
    // Same providers, distinct IDs, used ONLY by the login page's buttons.
    // Auth.js's signIn callback has no visibility into which page/button
    // triggered a sign-in (only user/account/profile — confirmed against the
    // actual type definitions rather than assumed) — so "let Google create a
    // new account from signup, but not from login" can't be done with an
    // if-check inside one shared callback. Registering the same provider
    // twice under different IDs is what makes the two contexts distinguishable
    // at all, and it's additive — the plain "google"/"linkedin" IDs above are
    // untouched and still used by every signup entry point exactly as before.
    Google({
      id: "google-login",
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: { params: { prompt: "select_account" } },
    }),
    LinkedIn({
      id: "linkedin-login",
      clientId: process.env.LINKEDIN_CLIENT_ID,
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
    }),
    // Regular customer login — checks the User table. Also runs new-device
    // verification: an unrecognized (IP + browser) combination pauses login
    // and emails a code instead of completing the sign-in — see
    // src/lib/device-trust.ts. Scoped to credentials login only; Google/
    // LinkedIn already run their own device/security checks on their end.
    Credentials({
      id: "credentials",
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        code: { label: "Verification code", type: "text" },
        twoFactorCode: { label: "2FA code", type: "text" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;

        let user;
        try {
          user = await verifyUserCredentials(credentials.email as string, credentials.password as string, credentials.twoFactorCode as string | undefined);
        } catch (err) {
          if (err instanceof EmailNotVerified) throw new EmailNotVerifiedError();
          throw err;
        }
        if (!user) return null;

        // Device verification is a bonus security layer, not the gate to your
        // account — it must NEVER be able to fully lock out a legitimate,
        // correct-password login. Wrapped so that any failure in this block
        // (a migration not yet applied, a DB hiccup, or IP address volatility
        // from Vercel's edge network / mobile carriers producing a different
        // fingerprint between requests) fails OPEN: log it, skip the check,
        // let the real credentials through. Better to occasionally skip an
        // extra check than to ever brick someone's own account.
        try {
          // Primary: the stable cookie middleware.ts assigns on every visit —
          // survives IP/network changes entirely. Fallback: the old IP+UA
          // hash, only for the rare case the cookie didn't make it through
          // (e.g. a client blocking cookies) — still wrapped in the fail-open
          // handling below either way.
          const cookieDeviceId = getDeviceIdFromCookieHeader(request.headers.get("cookie"));
          const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
          const userAgent = request.headers.get("user-agent") || "unknown";
          const fingerprint = cookieDeviceId ?? computeFingerprint(ip, userAgent);

          if (await isDeviceTrusted(user.id, fingerprint)) {
            await trustDevice(user.id, fingerprint); // refresh the 60-day trust window
            return user;
          }

          const submittedCode = credentials.code as string | undefined;
          if (submittedCode) {
            const valid = await verifyDeviceCode(user.id, fingerprint, submittedCode);
            if (!valid) throw new InvalidDeviceCodeError();
            await trustDevice(user.id, fingerprint);
            return user;
          }

          // First attempt from this device — pause here and email a code instead
          // of completing the login. The client sees this specific error code
          // and re-submits the SAME email/password plus the code in one more
          // signIn() call, which takes the branch above.
          await sendDeviceVerificationCode(user.id, fingerprint, user.email);
          throw new NewDeviceCodeSentError();
        } catch (err) {
          // Re-throw our OWN intentional flow-control errors (these are the
          // actual feature working as designed) — only swallow genuine
          // infrastructure failures.
          if (err instanceof NewDeviceCodeSentError || err instanceof InvalidDeviceCodeError) throw err;
          console.error("Device-trust check failed, allowing login through:", err);
          return user;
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
        code: { label: "2FA Code", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        try {
          return await verifyAdminCredentials(credentials.email as string, credentials.password as string, credentials.code as string | undefined);
        } catch {
          // TwoFactorRequired/InvalidTwoFactorCode both land here — the
          // precheck-login endpoint is what gives the UI a specific reason;
          // this is just the real enforcement backstop.
          return null;
        }
      },
    }),
  ],
  callbacks: {
    // Google/LinkedIn already verify the email on their end — mark it verified
    // in our DB on first OAuth sign-in so those users skip our own code-verification step.
    async signIn({ user, account }) {
      const isLoginOnlyVariant = account?.provider === "google-login" || account?.provider === "linkedin-login";

      if (isLoginOnlyVariant && user.email) {
        const existing = await prisma.user.findUnique({ where: { email: user.email } });
        if (!existing) {
          // No account with this email — redirect to signup instead of
          // silently creating one. The regular "google"/"linkedin" IDs
          // (used by every signup entry point) are completely unaffected —
          // this only ever blocks the login page's specific buttons.
          return "/signup?noAccount=1";
        }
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
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion ?? 0;

        // Google/LinkedIn already verify the email on their end — mark it
        // verified in our DB on first OAuth sign-in, so those users skip our
        // own code-verification step. Done here (jwt callback), not in
        // signIn, specifically because `user` here is guaranteed to already
        // exist in the DB — the Prisma Adapter creates the row before this
        // callback runs. Doing this in signIn instead raced the adapter's
        // own user-creation for a brand-new account and silently failed,
        // leaving genuine Google signups stuck permanently unverified.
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
    // Attach id + role + accountType to the session so the app can read it client-side.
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
});
