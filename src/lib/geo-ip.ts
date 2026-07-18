// Free IP geolocation via ip-api.com — no API key needed for non-commercial
// use (their stated free-tier terms), plain fetch, no SDK. Used only to spot
// a genuinely surprising change (a trusted device suddenly logging in from a
// different country), never to block a login outright — IP-based decisions
// already caused a real lockout incident earlier in this project, so this is
// deliberately notify-only.
export async function lookupCountry(ip: string): Promise<string | null> {
  if (!ip || ip === "unknown" || ip.startsWith("127.") || ip.startsWith("::1")) return null;
  try {
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=status,country`, {
      signal: AbortSignal.timeout(3000), // never let a slow geo lookup hold up someone's login
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.status === "success" ? data.country : null;
  } catch {
    return null; // fail silently — this is a nice-to-have signal, not a security gate
  }
}
