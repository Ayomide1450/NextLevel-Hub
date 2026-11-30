import dns from "node:dns/promises";
import net from "node:net";

/**
 * SSRF guard for any URL this app will either fetch itself (crawler
 * dispatch, source config) or store as a value another admin/user will
 * eventually click (an AI-extracted applyUrl) — used by the opportunity
 * aggregation pipeline (OpportunitySource CRUD, the crawl extraction step
 * in src/lib/crawl-queue.ts). Two
 * checks: the URL must be well-formed http(s), and — since a hostname can
 * resolve to a private/loopback address even when the string itself looks
 * public (DNS rebinding, or an admin pasting "http://localhost:3000/…" by
 * mistake) — every resolved IP must be public. Resolution failures are
 * treated as invalid rather than allowed through.
 */
export type UrlValidationResult = { ok: true } | { ok: false; reason: string };

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (carrier-grade NAT)
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1") return true; // loopback
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true; // link-local / unique-local
    if (lower.startsWith("::ffff:")) {
      // IPv4-mapped IPv6 — re-check the embedded IPv4 address
      const mapped = lower.replace("::ffff:", "");
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }
  return true; // not a recognizable IP literal at all — treat as unsafe rather than guess
}

export async function validateExternalUrl(url: string): Promise<UrlValidationResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "Not a valid URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "Only http:// and https:// URLs are allowed." };
  }

  const hostname = parsed.hostname;
  if (hostname === "localhost") return { ok: false, reason: "Localhost is not allowed." };

  // A literal IP in the URL itself — check it directly, no DNS needed.
  if (net.isIP(hostname)) {
    return isPrivateOrReservedIp(hostname)
      ? { ok: false, reason: "That address points to a private/internal network." }
      : { ok: true };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0) return { ok: false, reason: "Could not resolve that hostname." };
    if (records.some((r) => isPrivateOrReservedIp(r.address))) {
      return { ok: false, reason: "That hostname resolves to a private/internal network." };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not resolve that hostname." };
  }
}
