import { NextResponse } from "next/server";
import { verifyAdminCredentials, TwoFactorRequired, InvalidTwoFactorCode, AccountLocked, AccountSuspended } from "@/lib/credentials-auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isIpBanned, recordFailedAuthAttempt } from "@/lib/ip-ban";
import { getDeviceIdFromCookieHeader } from "@/lib/device-trust";
import { computeAdminFingerprint, isAdminDeviceTrusted, isAnyAdminDeviceTrusted } from "@/lib/admin-device-trust";
import { isValidUnusedInvite } from "@/lib/admin-invite";
import { logError } from "@/lib/error-log";

// POST /api/admin/precheck-login — { email, password, code? }
// Same reasoning as the regular /api/auth/precheck-login: NextAuth's own
// signIn() always returns the generic "CredentialsSignin" error for any
// Credentials rejection, never a specific reason — this endpoint checks
// everything first and returns an explicit reason so the login page can
// show "enter your 2FA code" instead of a wrong-password-shaped error.
export async function POST(request: Request) {
  const ip = getClientIp(request);

  const ban = await isIpBanned(ip);
  if (ban.banned) return NextResponse.json({ ok: false, reason: "IP_BANNED", retryAfterMs: ban.retryAfterMs }, { status: 403 });

  const { allowed } = await checkRateLimit(`admin-login:${ip}`, 10, 5 * 60 * 1000);
  if (!allowed) return NextResponse.json({ ok: false, reason: "RATE_LIMITED" });

  const { email, password, code, inviteToken } = await request.json();
  if (!email || !password) return NextResponse.json({ ok: false, reason: "WRONG_CREDENTIALS" });

  try {
    const admin = await verifyAdminCredentials(email, password, code);
    if (!admin) {
      // Admin surface is higher-value than regular login, so it gets its own
      // failure-counter scope ("admin-login") — a spray against admin
      // accounts bans the IP independently of ordinary customer-login noise.
      await recordFailedAuthAttempt("admin-login", ip);
      return NextResponse.json({ ok: false, reason: "WRONG_CREDENTIALS" });
    }

    // Read-only mirror of authorize()'s real (consuming) check in
    // src/auth.ts — never calls consumeAdminInvite here, only the actual
    // login should ever burn the invite. Purely so the UI can show a
    // specific, honest reason instead of the generic wrong-credentials
    // message this endpoint exists to avoid in the first place.
    const cookieDeviceId = getDeviceIdFromCookieHeader(request.headers.get("cookie"));
    const userAgent = request.headers.get("user-agent") || "unknown";
    const fingerprint = cookieDeviceId ?? computeAdminFingerprint(ip, userAgent);
    const deviceOk =
      (await isAdminDeviceTrusted(admin.id, fingerprint)) ||
      (await isAnyAdminDeviceTrusted(fingerprint)) ||
      (inviteToken ? await isValidUnusedInvite(inviteToken) : false);
    if (!deviceOk) return NextResponse.json({ ok: false, reason: "DEVICE_NOT_AUTHORIZED" });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof TwoFactorRequired) return NextResponse.json({ ok: false, reason: "TWO_FACTOR_REQUIRED" });
    if (err instanceof InvalidTwoFactorCode) {
      await recordFailedAuthAttempt("admin-login", ip);
      return NextResponse.json({ ok: false, reason: "INVALID_TWO_FACTOR_CODE" });
    }
    if (err instanceof AccountLocked) {
      return NextResponse.json({ ok: false, reason: "ACCOUNT_LOCKED", retryAfterMs: err.retryAfterMs });
    }
    if (err instanceof AccountSuspended) return NextResponse.json({ ok: false, reason: "ACCOUNT_SUSPENDED" });
    console.error("Admin precheck-login error:", err);
    logError("api/admin/precheck-login", err);
    return NextResponse.json({ ok: false, reason: "WRONG_CREDENTIALS" });
  }
}
