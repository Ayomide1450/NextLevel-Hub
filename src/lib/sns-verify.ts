import { createVerify } from "crypto";

// Verifies an Amazon SNS message signature.
//
// SES reports delivery, bounce and complaint events by publishing to SNS,
// which POSTs plain JSON to an endpoint with no shared secret and no bearer
// token — the signature IS the authentication. An endpoint that skips this
// check is a public API for marking any email as bounced, which would make a
// recruiter stop chasing a candidate who received everything fine.
//
// Written here rather than pulled in as a dependency because the whole scheme
// is three documented steps (build the canonical string, fetch the signing
// certificate, verify RSA) and one of them — validating the certificate URL
// before fetching it — is the step a careless implementation skips, turning
// the verifier itself into an SSRF.

export type SnsMessage = {
  Type?: string;
  MessageId?: string;
  TopicArn?: string;
  Subject?: string;
  Message?: string;
  Timestamp?: string;
  SignatureVersion?: string;
  Signature?: string;
  SigningCertURL?: string;
  SigningCertUrl?: string;
  SubscribeURL?: string;
  Token?: string;
};

// The exact fields, in the exact order, that AWS signs. Order is part of the
// spec, not a convenience — a different order produces a different digest.
const SIGNED_FIELDS: Record<string, string[]> = {
  Notification: ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"],
  SubscriptionConfirmation: ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"],
  UnsubscribeConfirmation: ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"],
};

export function buildCanonicalString(message: SnsMessage): string | null {
  const fields = SIGNED_FIELDS[message.Type ?? ""];
  if (!fields) return null;

  const parts: string[] = [];
  for (const field of fields) {
    const value = (message as Record<string, unknown>)[field];
    // Subject is the only optional one, and is omitted entirely rather than
    // included as empty when absent.
    if (value === undefined || value === null) continue;
    parts.push(field, String(value));
  }
  return parts.join("\n") + "\n";
}

/**
 * The certificate URL must be an AWS-controlled HTTPS host before we fetch
 * it. Without this check an attacker supplies their own SigningCertURL, we
 * fetch their certificate, their signature verifies against it, and the
 * verification is theatre — while also handing them an SSRF into whatever
 * our function can reach.
 *
 * Matched on a true suffix of the hostname (`.amazonaws.com`), never
 * `includes`, so `amazonaws.com.evil.net` fails.
 */
export function isValidSigningCertUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (host !== "amazonaws.com" && !host.endsWith(".amazonaws.com")) return false;
  // SNS certificates are always .pem under /SimpleNotificationService-*.
  if (!url.pathname.endsWith(".pem")) return false;
  return true;
}

// Certificates rotate rarely and every event in a batch carries the same URL,
// so caching avoids an outbound fetch per webhook. Keyed by URL, so a rotation
// to a new URL is picked up immediately rather than serving a stale cert.
const certCache = new Map<string, string>();

async function fetchCertificate(url: string): Promise<string | null> {
  const cached = certCache.get(url);
  if (cached) return cached;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const pem = await res.text();
    if (!pem.includes("BEGIN CERTIFICATE")) return null;
    certCache.set(url, pem);
    return pem;
  } catch {
    return null;
  }
}

/** Test seam — lets the signature logic be exercised without network access. */
export function __setCachedCertificate(url: string, pem: string): void {
  certCache.set(url, pem);
}

export function __clearCertificateCache(): void {
  certCache.clear();
}

export async function verifySnsSignature(message: SnsMessage): Promise<boolean> {
  const canonical = buildCanonicalString(message);
  if (!canonical || !message.Signature) return false;

  const certUrl = message.SigningCertURL ?? message.SigningCertUrl;
  if (!certUrl || !isValidSigningCertUrl(certUrl)) return false;

  // SignatureVersion 1 is RSA-SHA1, 2 is RSA-SHA256. Both are in use; an
  // unknown version is rejected rather than guessed at.
  const algorithm =
    message.SignatureVersion === "2" ? "RSA-SHA256" : message.SignatureVersion === "1" ? "RSA-SHA1" : null;
  if (!algorithm) return false;

  const pem = await fetchCertificate(certUrl);
  if (!pem) return false;

  try {
    const verifier = createVerify(algorithm);
    verifier.update(canonical, "utf8");
    return verifier.verify(pem, message.Signature, "base64");
  } catch {
    return false;
  }
}
