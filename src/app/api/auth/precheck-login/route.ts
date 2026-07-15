import { NextResponse } from "next/server";
import { verifyUserCredentials, EmailNotVerified } from "@/lib/credentials-auth";
import { getDeviceIdFromCookieHeader, computeFingerprint, isDeviceTrusted, trustDevice, sendDeviceVerificationCode, verifyDeviceCode } from "@/lib/device-trust";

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

  let user;
  try {
    user = await verifyUserCredentials(email, password);
  } catch (err) {
    if (err instanceof EmailNotVerified) return NextResponse.json({ ok: false, reason: "EMAIL_NOT_VERIFIED" });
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
      return NextResponse.json({ ok: true });
    }

    if (code) {
      const valid = await verifyDeviceCode(user.id, fingerprint, code);
      if (!valid) return NextResponse.json({ ok: false, reason: "INVALID_DEVICE_CODE" });
      await trustDevice(user.id, fingerprint);
      return NextResponse.json({ ok: true });
    }

    await sendDeviceVerificationCode(user.id, fingerprint, user.email);
    return NextResponse.json({ ok: false, reason: "NEW_DEVICE_CODE_SENT" });
  } catch (err) {
    console.error("Device-trust precheck failed, allowing login through:", err);
    return NextResponse.json({ ok: true });
  }
}
