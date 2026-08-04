import { describe, it, expect } from "vitest";
import { parseDsn, parseDsnOrigin } from "@/lib/sentry-dsn";

describe("parseDsn", () => {
  it("parses a standard DSN with no path prefix", () => {
    expect(parseDsn("https://abc123@o123456.ingest.us.sentry.io/1")).toEqual({
      origin: "https://o123456.ingest.us.sentry.io",
      path: "",
      projectId: "1",
    });
  });

  it("parses a DSN with a port", () => {
    expect(parseDsn("https://abc123@sentry.example.com:8443/1")).toEqual({
      origin: "https://sentry.example.com:8443",
      path: "",
      projectId: "1",
    });
  });

  it("parses a DSN with a secret key segment (legacy DSN format)", () => {
    expect(parseDsn("https://abc123:secret@sentry.example.com/1")).toEqual({
      origin: "https://sentry.example.com",
      path: "",
      projectId: "1",
    });
  });

  it("parses a DSN whose instance is reverse-proxied under a subpath", () => {
    expect(parseDsn("https://abc123@example.com/sentry/1")).toEqual({
      origin: "https://example.com",
      path: "sentry",
      projectId: "1",
    });
  });

  it("allows plain http (local/internal network)", () => {
    expect(parseDsn("http://abc123@localhost:8000/1")).toEqual({
      origin: "http://localhost:8000",
      path: "",
      projectId: "1",
    });
  });

  it("truncates a project id with a non-numeric suffix at its leading digit run, matching the SDK's own parser", () => {
    // @sentry/core's dsnFromString does the same truncation via /^\d+/.
    expect(parseDsn("https://abc123@sentry.example.com/1x")).toEqual({
      origin: "https://sentry.example.com",
      path: "",
      projectId: "1",
    });
  });

  it("returns null for a DSN with a trailing slash after the project id", () => {
    // Verified against @sentry/core's actual dsnFromString: a trailing slash
    // makes the final path segment empty, which fails its own truthiness
    // check and produces an invalid DSN there too — this isn't a gap
    // relative to the real SDK, it's matching its behavior exactly.
    expect(parseDsn("https://abc123@sentry.example.com/1/")).toBeNull();
  });

  it("returns null for a non-numeric project id", () => {
    expect(parseDsn("https://abc123@sentry.example.com/not-a-number")).toBeNull();
  });

  it("returns null for an unsupported protocol", () => {
    expect(parseDsn("ftp://abc123@sentry.example.com/1")).toBeNull();
  });

  it("returns null for a DSN missing the public key/@ segment", () => {
    expect(parseDsn("https://sentry.example.com/1")).toBeNull();
  });

  it("returns null for a DSN with no project id path", () => {
    expect(parseDsn("https://abc123@sentry.example.com")).toBeNull();
  });

  it("returns null for garbage input", () => {
    expect(parseDsn("not-a-dsn-at-all")).toBeNull();
  });

  it("returns null for empty, null, or undefined input", () => {
    expect(parseDsn("")).toBeNull();
    expect(parseDsn(null)).toBeNull();
    expect(parseDsn(undefined)).toBeNull();
  });
});

describe("parseDsnOrigin", () => {
  it("returns just the origin for a valid DSN", () => {
    expect(parseDsnOrigin("https://abc123@o123456.ingest.us.sentry.io/1")).toBe("https://o123456.ingest.us.sentry.io");
  });

  it("returns null for an invalid DSN", () => {
    expect(parseDsnOrigin("garbage")).toBeNull();
  });

  it("returns null when unset", () => {
    expect(parseDsnOrigin(undefined)).toBeNull();
  });
});
