import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import LinkedIn from "next-auth/providers/linkedin";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { verifyUserCredentials, verifyAdminCredentials, EmailNotVerified, TwoFactorRequired } from "@/lib/credentials-auth";
import { computeFingerprint, getDeviceIdFromCookieHeader, isDeviceTrusted, trustDevice, sendDeviceVerificationCode, verifyDeviceCode, sendNewDeviceLoginNotice } from "@/lib/device-trust";
import { computeAdminFingerprint, isAnyAdminDeviceTrusted, isAdminDeviceTrusted, trustAdminDevice } from "@/lib/admin-device-trust";
import { consumeAdminInvite } from "@/lib/admin-invite";
import { isIpBanned, recordFailedAuthAttempt } from "@/lib/ip-ban";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { authConfig } from "@/auth.config";

// Separate key from precheck-login's own `login:{ip}`/`admin-login:{ip}`
// limiter (not shared) — a normal browser flow calls the precheck endpoint
// AND then triggers this authorize() for the same attempt, so sharing a key
// would count every real login twice against the same budget. This is a
// backstop for whoever calls signIn()/POSTs the NextAuth callback directly,
// skipping precheck entirely — same generous tuning, independent bucket.
const AUTHORIZE_RATE_LIMIT = 10;
const AUTHORIZE_RATE_WINDOW_MS = 5 * 60 * 1000;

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
class IpBannedError extends CredentialsSignin {
  code = "IP_BANNED";
}
// The real security boundary for the /admin/login invite gate (see that
// page's own comment) — that page-level check is a convenience, this is
// what actually stops someone from completing a login by calling
// signIn()/the NextAuth callback directly and skipping the page entirely.
class AdminDeviceNotAuthorizedError extends CredentialsSignin {
  code = "ADMIN_DEVICE_NOT_AUTHORIZED";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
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

        // Defense-in-depth backstop: the normal browser flow already gets
        // checked (and any failure recorded) by /api/auth/precheck-login
        // before this ever runs. This check exists for whoever calls
        // signIn("credentials", ...) or POSTs the NextAuth callback directly,
        // skipping that endpoint entirely.
        const ip = getClientIp(request);
        const ban = await isIpBanned(ip);
        if (ban.banned) throw new IpBannedError();
        const { allowed } = await checkRateLimit(`login-authorize:${ip}`, AUTHORIZE_RATE_LIMIT, AUTHORIZE_RATE_WINDOW_MS);
        if (!allowed) throw new IpBannedError(); // reuses the same client-facing "try again later" messaging as an IP ban

        let user;
        try {
          user = await verifyUserCredentials(credentials.email as string, credentials.password as string, credentials.twoFactorCode as string | undefined);
        } catch (err) {
          if (err instanceof EmailNotVerified) throw new EmailNotVerifiedError();
          throw err;
        }
        if (!user) {
          await recordFailedAuthAttempt("login", ip);
          return null;
        }

        // Device verification is a bonus security layer, not the gate to your
        // account — it must NEVER be able to fully lock out a legitimate,
        // correct-password login. Wrapped so that any failure in this block
        // (a migration not yet applied, a DB hiccup, or IP address volatility
        // from Vercel's edge network / mobile carriers producing a different
        // fingerprint between requests) fails OPEN: log it, skip the check,
        // let the real credentials through. Better to occasionally skip an
        // extra check than to ever brick someone's own account.
        try {
          // Primary: the stable cookie proxy.ts assigns on every visit —
          // survives IP/network changes entirely. Fallback: the old IP+UA
          // hash, only for the rare case the cookie didn't make it through
          // (e.g. a client blocking cookies) — still wrapped in the fail-open
          // handling below either way.
          const cookieDeviceId = getDeviceIdFromCookieHeader(request.headers.get("cookie"));
          const ip = getClientIp(request);
          const userAgent = request.headers.get("user-agent") || "unknown";
          const fingerprint = cookieDeviceId ?? computeFingerprint(ip, userAgent);

          if (await isDeviceTrusted(user.id, fingerprint)) {
            await trustDevice(user.id, fingerprint, { ip, userAgent }); // refresh the 60-day trust window
            return user;
          }

          const submittedCode = credentials.code as string | undefined;
          if (submittedCode) {
            const valid = await verifyDeviceCode(user.id, fingerprint, submittedCode);
            if (!valid) throw new InvalidDeviceCodeError();
            await trustDevice(user.id, fingerprint, { ip, userAgent });
            // This device just passed verification for the first time —
            // the verification-code email already asked "is this you?"
            // before granting access; this is the separate after-the-fact
            // notice that it succeeded, so a user who didn't request the
            // code still finds out a device just got in.
            sendNewDeviceLoginNotice(user.email, { ip, userAgent }); // fire-and-forget; already handles its own errors internally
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
        // Not shown on any form — forwarded silently by AdminLoginFormClient
        // from the ?invite= URL param it was reached with, if any. See
        // /admin/login/page.tsx for the gate this closes the loop on.
        inviteToken: { label: "Invite Token", type: "text" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;

        const ip = getClientIp(request);
        const ban = await isIpBanned(ip);
        if (ban.banned) throw new IpBannedError();
        const { allowed } = await checkRateLimit(`admin-login-authorize:${ip}`, AUTHORIZE_RATE_LIMIT, AUTHORIZE_RATE_WINDOW_MS);
        if (!allowed) throw new IpBannedError();

        try {
          const admin = await verifyAdminCredentials(credentials.email as string, credentials.password as string, credentials.code as string | undefined);
          if (!admin) {
            await recordFailedAuthAttempt("admin-login", ip);
            return admin;
          }

          // Real security boundary for the /admin/login invite gate — see
          // that page's own comment. Deliberately fail-CLOSED (unlike the
          // customer new-device flow below, which fails open on error) —
          // this is the actual access-control decision, not a nice-to-have
          // signal, and a bug here should never silently degrade into
          // "let anyone in."
          const cookieDeviceId = getDeviceIdFromCookieHeader(request.headers.get("cookie"));
          const userAgent = request.headers.get("user-agent") || "unknown";
          const fingerprint = cookieDeviceId ?? computeAdminFingerprint(ip, userAgent);
          const inviteToken = credentials.inviteToken as string | undefined;

          const alreadyTrusted = await isAdminDeviceTrusted(admin.id, fingerprint);
          if (alreadyTrusted) {
            await trustAdminDevice(admin.id, fingerprint, { ip, userAgent }); // refresh the 60-day window
          } else {
            const invited = inviteToken ? await consumeAdminInvite(inviteToken, admin.email) : false;
            if (invited) {
              await trustAdminDevice(admin.id, fingerprint, { ip, userAgent });
            } else {
              // Last resort: some OTHER admin's device is trusted for this
              // exact browser (the page-level gate only checks "any admin",
              // not "this admin" — see isAnyAdminDeviceTrusted). Shared
              // machines are a real, legitimate case (an office computer two
              // admins both use); this specific admin still hasn't
              // individually consumed an invite on it, so it gets recorded
              // for them too rather than rejected outright.
              const anyTrusted = await isAnyAdminDeviceTrusted(fingerprint);
              if (anyTrusted) {
                await trustAdminDevice(admin.id, fingerprint, { ip, userAgent });
              } else {
                throw new AdminDeviceNotAuthorizedError();
              }
            }
          }

          return admin;
        } catch (err) {
          if (err instanceof AdminDeviceNotAuthorizedError) throw err;
          // TwoFactorRequired/InvalidTwoFactorCode both land here — the
          // precheck-login endpoint is what gives the UI a specific reason;
          // this is just the real enforcement backstop. TwoFactorRequired
          // means the password was actually correct (just no code yet), so
          // it must NOT count as a failed attempt — only a wrong/missing
          // password or a wrong 2FA code should.
          if (!(err instanceof TwoFactorRequired)) await recordFailedAuthAttempt("admin-login", ip);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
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
  },
});
