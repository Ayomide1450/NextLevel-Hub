import crypto from "crypto";

// Fast reputation check via VirusTotal's free API — looks up the file's
// SHA256 hash against VirusTotal's existing database (instant, no upload or
// wait involved). This catches known malware immediately. It does NOT run a
// full behavioral scan of a brand-new file — that's asynchronous on
// VirusTotal's side (can take 15-60+ seconds) and risks timing out a
// serverless function on a tight execution limit. Fails open (allows the
// upload through) if the API key isn't set or the request fails — matches
// the same pattern already used for Turnstile/CAPTCHA elsewhere in this app:
// an external dependency being down should never block a legitimate user.
export async function checkFileReputation(buffer: Buffer): Promise<{ safe: boolean; reason?: string }> {
  const apiKey = process.env.VIRUSTOTAL_API_KEY;
  if (!apiKey) return { safe: true }; // not configured — fail open, same as Turnstile

  const hash = crypto.createHash("sha256").update(buffer).digest("hex");

  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${hash}`, {
      headers: { "x-apikey": apiKey },
      signal: AbortSignal.timeout(5000), // never let this hang the upload — 5s max
    });

    if (res.status === 404) return { safe: true }; // VirusTotal has never seen this file — most legitimate documents fall here
    if (!res.ok) return { safe: true }; // API error — fail open, don't block a real user over a service hiccup

    const data = await res.json();
    const stats = data?.data?.attributes?.last_analysis_stats;
    const malicious = (stats?.malicious || 0) + (stats?.suspicious || 0);

    if (malicious > 0) {
      return { safe: false, reason: `Flagged by ${malicious} security vendor(s) on VirusTotal.` };
    }
    return { safe: true };
  } catch {
    return { safe: true }; // network error / timeout — fail open
  }
}
