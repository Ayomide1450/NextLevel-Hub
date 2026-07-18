import { NextResponse } from "next/server";
import { verifyUserCredentials, EmailNotVerified, AccountLocked, AccountSuspended, PasswordResetRequired } from "@/lib/credentials-auth";
import { getDeviceIdFromCookieHeader, computeFingerprint, isDeviceTrusted, trustDevice, sendDeviceVerificationCode, verifyDeviceCode } from "@/lib/device-trust";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { lookupCountry } from "@/lib/geo-ip";
import { prisma } from "@/lib/prisma";

const LOGIN_RATE_LIMIT = 10; // per IP, per window — generous, since account-level lockout is the real protection
const LOGIN_RATE_WINDOW_MS = 5 * 60 * 1000;

// POST /api/auth/precheck-login — { email, password, code? }
//
// Why this exists: NextAuth's client-side signIn("credentials", {redirect:false})
// does NOT expose the specific reason for a rejection — result.error is always
// the generic string "CredentialsSignin" no matter what subclass of
// CredentialsSignin the server actually threw. That only gets surfaced
// through a real browser redirect (the ?error= URL param), which OAuth
// naturally uses but a JSON-based credentials flow does not. This was a real
// bug: every attempt to show "please verify your email" or "enter your
// device code" was silently falling back to a generic "wrong password"
// message instead, confirmed by directly inspecting the raw signIn() result.
//
// Fix: do all the actual reason-producing logic here, in a plain endpoint we
// fully control the JSON shape of. Only once this says { ok: true } does the
// client call the real signIn() — at that point authorize() re-checks the
// same things and will simply succeed, since nothing has changed since this
// precheck. authorize() keeps its own full logic too (unchanged) as a
// defense-in-depth safety net for anyone calling signIn directly.
export async function POST(request: Request) {
  const { email, password, code } = await request.json();
  if (!email || !password) {
    return NextResponse.json({ ok: false, reason: "MISSING_FIELDS" }, { status: 400 });
  }

  // IP-level rate limit as a second layer alongside the account-level lockout
  // below — this catches an attacker spraying many different email addresses
  // from one IP, which per-account lockout alone wouldn't catch.
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`login:${ip}`, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json({ ok: false, reason: "RATE_LIMITED" }, { status: 429 });
  }

  let user;
  try {
    user = await verifyUserCredentials(email, password);
  } catch (err) {
    if (err instanceof EmailNotVerified) return NextResponse.json({ ok: false, reason: "EMAIL_NOT_VERIFIED" });
    if (err instanceof AccountSuspended) return NextResponse.json({ ok: false, reason: "ACCOUNT_SUSPENDED" });
    if (err instanceof PasswordResetRequired) return NextResponse.json({ ok: false, reason: "PASSWORD_RESET_REQUIRED" });
    if (err instanceof AccountLocked) {
      return NextResponse.json({ ok: false, reason: "ACCOUNT_LOCKED", retryAfterMs: err.retryAfterMs });
    }
    throw err;
  }
  if (!user) return NextResponse.json({ ok: false, reason: "WRONG_CREDENTIALS" });

  // Device trust — same fail-open principle as auth.ts: any error in this
  // block should let the login through rather than block it.
  try {
    const cookieDeviceId = getDeviceIdFromCookieHeader(request.headers.get("cookie"));
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const userAgent = request.headers.get("user-agent") || "unknown";
    const fingerprint = cookieDeviceId ?? computeFingerprint(ip, userAgent);

    if (await isDeviceTrusted(user.id, fingerprint)) {
      await trustDevice(user.id, fingerprint);
      checkGeoAnomaly(user.id, user.email, fingerprint, ip).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    if (code) {
      const valid = await verifyDeviceCode(user.id, fingerprint, code);
      if (!valid) return NextResponse.json({ ok: false, reason: "INVALID_DEVICE_CODE" });
      await trustDevice(user.id, fingerprint);
      sendEmail(
        user.email,
        "New device added to your account",
        `<p>A new device/browser was just verified and added to your trusted devices.</p>
         <p><strong>User agent:</strong> ${userAgent}</p>
         <p>If this wasn't you, change your password immediately and contact support.</p>`
      ).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    await sendDeviceVerificationCode(user.id, fingerprint, user.email);
    return NextResponse.json({ ok: false, reason: "NEW_DEVICE_CODE_SENT" });
  } catch (err) {
    console.error("Device-trust precheck failed, allowing login through:", err);
    return NextResponse.json({ ok: true });
  }
}

// Notify-only, never blocks — a trusted device's cookie can still be stolen
// or synced across a VPN, so this is a genuinely useful extra signal even
// though the fingerprint itself checked out. Compares against the last
// country seen for this exact device, not the user's whole history, so
// someone who travels a lot with the same laptop won't get flagged on every
// trip after the first one.
async function checkGeoAnomaly(userId: string, email: string, fingerprint: string, ip: string): Promise<void> {
  const country = await lookupCountry(ip);
  if (!country) return;

  const device = await prisma.trustedDevice.findUnique({ where: { userId_fingerprint: { userId, fingerprint } } });
  if (!device) return;

  if (device.lastCountry && device.lastCountry !== country) {
    sendEmail(
      email,
      "New sign-in location detected",
      `<p>Your account was just signed into from <strong>${country}</strong> — different from where this device usually signs in (<strong>${device.lastCountry}</strong>).</p>
       <p>If this was you (e.g. traveling), no action needed. If it wasn't, change your password and log out of all devices from Settings.</p>`
    ).catch(() => {});
  }

  await prisma.trustedDevice.update({ where: { userId_fingerprint: { userId, fingerprint } }, data: { lastCountry: country } });
}
