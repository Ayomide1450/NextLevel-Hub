import { describe, it, expect } from "vitest";
import { CSP_CONNECT_ORIGINS, parseOriginOrNull } from "@/lib/csp-connect-origins";
import { REALTIME_WS_URL } from "@/lib/realtime-interview";

describe("CSP connect-src allowlist", () => {
  it("allows the Gemini Live socket the realtime interview actually opens", () => {
    // The regression this pins: the browser connects straight to Google (no
    // server-side relay is possible for a session that outlives a 300s
    // function), so if this origin is missing the interview dies at
    // "connecting" with a CSP violation and nothing server-side notices.
    const origin = new URL(REALTIME_WS_URL).origin.replace(/^https:/, "wss:");
    expect(CSP_CONNECT_ORIGINS).toContain(origin);
  });

  it("allows Turnstile's challenge endpoint, not just its script", () => {
    expect(CSP_CONNECT_ORIGINS).toContain("https://challenges.cloudflare.com");
  });

  it("contains only well-formed, scheme-qualified origins with no paths", () => {
    // A path or trailing slash in a connect-src source is a common and
    // near-invisible mistake: it still parses, but narrows matching.
    for (const origin of CSP_CONNECT_ORIGINS) {
      expect(origin).toMatch(/^(https|wss):\/\/[^/]+$/);
      expect(new URL(origin).origin).toBe(origin);
    }
  });

  it("has no duplicate entries", () => {
    expect(new Set(CSP_CONNECT_ORIGINS).size).toBe(CSP_CONNECT_ORIGINS.length);
  });
});

describe("parseOriginOrNull", () => {
  it("reduces a configured service URL to a bare origin", () => {
    expect(parseOriginOrNull("https://abc123.supabase.co")).toBe("https://abc123.supabase.co");
    expect(parseOriginOrNull("https://abc123.supabase.co/")).toBe("https://abc123.supabase.co");
    expect(parseOriginOrNull("https://abc123.supabase.co/storage/v1/object")).toBe(
      "https://abc123.supabase.co"
    );
  });

  it("returns null instead of throwing on unset or malformed input", () => {
    // This runs on every request in the Edge runtime — a bad env var must cost
    // one blocked media player, never every page on the site.
    for (const bad of [undefined, null, "", "not a url", "://nope"]) {
      expect(parseOriginOrNull(bad)).toBeNull();
    }
  });
});
