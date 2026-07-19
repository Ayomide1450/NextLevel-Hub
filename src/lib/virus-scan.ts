import crypto from "crypto";

// Two-provider fallback chain, same reasoning as the AI provider fallback in
// lib/ai.ts: try the fast option first, fall back to a second real provider
// if it's unavailable, only fail open (allow the upload through) if BOTH
// are unreachable/unconfigured. Neither call is allowed to hang the upload
// request — both are time-boxed.
//
// 1) VirusTotal — instant hash-reputation lookup (no upload, catches
//    already-known malware immediately). Free tier: 500/day, 4/min.
// 2) Cloudmersive — an actual content scan of the file bytes, used only
//    when VirusTotal itself isn't configured or fails to respond. This is
//    a genuine second opinion, not just a repeat of the same check — it
//    inspects the real file, so it can catch something brand-new that
//    VirusTotal has never seen before too.
//
// Keys (both free-tier):
//   VIRUSTOTAL_API_KEY    https://www.virustotal.com/gui/my-apikey
//   CLOUDMERSIVE_API_KEY  https://account.cloudmersive.com/keys

async function checkViaVirusTotal(buffer: Buffer): Promise<{ safe: boolean; reason?: string } | null> {
  const apiKey = process.env.VIRUSTOTAL_API_KEY;
  if (!apiKey) return null; // not configured — try the next provider, not a "safe" verdict

  const hash = crypto.createHash("sha256").update(buffer).digest("hex");

  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${hash}`, {
      headers: { "x-apikey": apiKey },
      signal: AbortSignal.timeout(5000),
    });

    if (res.status === 404) return { safe: true }; // never seen before — most legitimate documents land here
    if (!res.ok) return null; // API error — let the fallback provider try instead of assuming safe

    const data = await res.json();
    const stats = data?.data?.attributes?.last_analysis_stats;
    const malicious = (stats?.malicious || 0) + (stats?.suspicious || 0);

    if (malicious > 0) return { safe: false, reason: `Flagged by ${malicious} security vendor(s) on VirusTotal.` };
    return { safe: true };
  } catch {
    return null; // timeout/network error — let the fallback provider try
  }
}

async function checkViaCloudmersive(buffer: Buffer, filename: string): Promise<{ safe: boolean; reason?: string } | null> {
  const apiKey = process.env.CLOUDMERSIVE_API_KEY;
  if (!apiKey) return null; // not configured — nothing left to try after this

  try {
    const formData = new FormData();
    formData.append("inputFile", new Blob([new Uint8Array(buffer)]), filename);

    const res = await fetch("https://api.cloudmersive.com/virus/scan/file", {
      method: "POST",
      headers: { "Apikey": apiKey },
      body: formData,
      signal: AbortSignal.timeout(8000), // a real content scan, given a bit more headroom than the VT hash lookup
    });

    if (!res.ok) return null; // API error — nothing left to fall back to, caller fails open

    const data = await res.json();
    if (data.CleanResult === false) {
      const names = (data.FoundViruses || []).map((v: { VirusName?: string }) => v.VirusName).filter(Boolean).join(", ");
      return { safe: false, reason: names ? `Flagged as ${names} by Cloudmersive.` : "Flagged by Cloudmersive." };
    }
    return { safe: true };
  } catch {
    return null;
  }
}

export async function checkFileReputation(buffer: Buffer, filename = "upload"): Promise<{ safe: boolean; reason?: string }> {
  const vtResult = await checkViaVirusTotal(buffer);
  if (vtResult !== null) return vtResult;

  const cloudmersiveResult = await checkViaCloudmersive(buffer, filename);
  if (cloudmersiveResult !== null) return cloudmersiveResult;

  // Neither provider configured, or both unreachable — fail open rather
  // than block a legitimate user over an external dependency being down,
  // same principle as Turnstile/CAPTCHA elsewhere in this app.
  return { safe: true };
}
