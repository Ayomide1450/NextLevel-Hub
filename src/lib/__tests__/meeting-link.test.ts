import { describe, it, expect } from "vitest";
import {
  validateMeetingUrl,
  meetingProviderLabel,
  hasWaitingRoom,
  MAX_MEETING_URL_LENGTH,
} from "@/lib/meeting-link";

describe("validateMeetingUrl", () => {
  it("accepts a Google Meet link", () => {
    const out = validateMeetingUrl("https://meet.google.com/abc-defg-hij");

    expect(out).toMatchObject({ ok: true, provider: "Google Meet" });
  });

  it("accepts Zoom and Teams links, including their query strings", () => {
    expect(validateMeetingUrl("https://us02web.zoom.us/j/1234567890?pwd=abc")).toMatchObject({
      ok: true,
      provider: "Zoom",
    });
    expect(
      validateMeetingUrl("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc")
    ).toMatchObject({ ok: true, provider: "Microsoft Teams" });
  });

  // Deliberately not an allowlist — rejecting an unfamiliar provider would
  // read as "your link is wrong" to someone whose link is fine.
  it("accepts an unfamiliar https provider", () => {
    const out = validateMeetingUrl("https://vc.some-university.edu/room/4821");

    expect(out).toMatchObject({ ok: true, provider: "video call" });
  });

  it("trims surrounding whitespace and normalises the spelling", () => {
    const out = validateMeetingUrl("  https://meet.google.com/abc-defg-hij  ");

    expect(out.ok && out.url).toBe("https://meet.google.com/abc-defg-hij");
  });

  // THE one that matters: this string is rendered into an href on a page
  // shown to a candidate, so a script URL must never survive validation.
  it("refuses javascript: and data: URLs", () => {
    expect(validateMeetingUrl("javascript:alert(1)")).toMatchObject({
      ok: false,
      reason: "NOT_A_URL",
    });
    expect(validateMeetingUrl("data:text/html,<script>alert(1)</script>")).toMatchObject({
      ok: false,
      reason: "NOT_A_URL",
    });
  });

  it("refuses plain http, and says so specifically", () => {
    expect(validateMeetingUrl("http://meet.google.com/abc")).toMatchObject({
      ok: false,
      reason: "NOT_HTTPS",
    });
  });

  it("refuses embedded credentials", () => {
    expect(validateMeetingUrl("https://user:pw@meet.google.com/abc")).toMatchObject({
      ok: false,
      reason: "HAS_CREDENTIALS",
    });
  });

  // Not an SSRF guard — we never fetch this. It catches a link that cannot
  // work for the person on the other side, which would otherwise surface as a
  // candidate staring at a connection error minutes before their interview.
  it("refuses hosts that only resolve on the recruiter's own network", () => {
    for (const url of [
      "https://localhost:3000/room",
      "https://127.0.0.1/room",
      "https://192.168.1.50/room",
      "https://10.0.0.4/room",
      "https://172.16.5.5/room",
      "https://meetings/room",
      "https://pbx.local/room",
    ]) {
      expect(validateMeetingUrl(url), url).toMatchObject({ ok: false, reason: "LOCAL_HOST" });
    }
  });

  it("refuses empty, non-string and over-long input", () => {
    expect(validateMeetingUrl("")).toMatchObject({ ok: false, reason: "NOT_A_URL" });
    expect(validateMeetingUrl("   ")).toMatchObject({ ok: false, reason: "NOT_A_URL" });
    expect(validateMeetingUrl(null)).toMatchObject({ ok: false, reason: "NOT_A_URL" });
    expect(validateMeetingUrl(42)).toMatchObject({ ok: false, reason: "NOT_A_URL" });
    expect(
      validateMeetingUrl(`https://meet.google.com/${"x".repeat(MAX_MEETING_URL_LENGTH)}`)
    ).toMatchObject({ ok: false, reason: "TOO_LONG" });
  });

  it("refuses a bare room code rather than guessing a host for it", () => {
    expect(validateMeetingUrl("abc-defg-hij")).toMatchObject({ ok: false, reason: "NOT_A_URL" });
    expect(validateMeetingUrl("meet.google.com/abc-defg-hij")).toMatchObject({
      ok: false,
      reason: "NOT_A_URL",
    });
  });
});

describe("meetingProviderLabel", () => {
  it("matches subdomains, not just the bare host", () => {
    expect(meetingProviderLabel("https://us02web.zoom.us/j/123")).toBe("Zoom");
  });

  // A label is cosmetic, so an unknown host gets the generic word rather than
  // a hostname the candidate would have to parse.
  it("falls back to a generic label it is always safe to show", () => {
    expect(meetingProviderLabel("https://eu-01.vc.example.net/r/9")).toBe("video call");
    expect(meetingProviderLabel("not a url")).toBe("video call");
  });

  it("does not let one provider's suffix swallow another's", () => {
    expect(meetingProviderLabel("https://teams.microsoft.com/l/x")).toBe("Microsoft Teams");
    expect(meetingProviderLabel("https://meet.google.com/x")).toBe("Google Meet");
  });

  // `endsWith` on a bare suffix would match `evilzoom.us`, so matching is
  // anchored on a dot boundary or the whole host.
  it("does not match a lookalike host that merely ends with the suffix", () => {
    expect(meetingProviderLabel("https://notzoom.us/j/1")).toBe("video call");
    expect(meetingProviderLabel("https://fakemeet.google.com.evil.test/x")).toBe("video call");
  });
});

describe("hasWaitingRoom", () => {
  // Conservative on purpose: telling an interviewer to watch for an arrival
  // that needs no admitting costs nothing, and the reverse costs a candidate
  // their interview.
  it("assumes an unknown provider holds guests", () => {
    expect(hasWaitingRoom("https://vc.example.net/r/1")).toBe(true);
    expect(hasWaitingRoom("https://meet.google.com/abc")).toBe(true);
  });

  it("knows Jitsi lets people straight in", () => {
    expect(hasWaitingRoom("https://meet.jit.si/SomeRoom")).toBe(false);
  });
});
