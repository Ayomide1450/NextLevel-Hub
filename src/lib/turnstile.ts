/**
 * Verifies a Cloudflare Turnstile CAPTCHA token server-side. Never trust a
 * token's mere presence — it must be verified against Cloudflare's API on
 * every submission, since a client could otherwise just send junk.
 *
 * Returns true (allows the request through) if TURNSTILE_SECRET_KEY isn't
 * set at all — this keeps local dev and any environment without a key
 * working without CAPTCHA, rather than hard-blocking every signup. Once the
 * key is set in an environment, verification becomes real and enforced.
 */
export async function verifyTurnstile(token: string | undefined, remoteIp: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true; // not configured — don't block signups over it

  if (!token) return false;

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: remoteIp }),
    });
    const data = await res.json();
    return data.success === true;
  } catch (err) {
    console.error("Turnstile verification request failed:", err);
    return false; // a verification-service outage should not silently let bots through
  }
}
