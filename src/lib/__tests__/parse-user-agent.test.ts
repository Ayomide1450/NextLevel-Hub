import { describe, it, expect } from "vitest";
import { describeUserAgent } from "@/lib/parse-user-agent";

describe("describeUserAgent", () => {
  it("returns a placeholder for null/undefined/empty input", () => {
    expect(describeUserAgent(null)).toBe("Unknown device");
    expect(describeUserAgent(undefined)).toBe("Unknown device");
    expect(describeUserAgent("")).toBe("Unknown device");
  });

  it("identifies Chrome on Windows", () => {
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36")).toBe("Chrome on Windows");
  });

  it("identifies Safari on macOS", () => {
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15")).toBe("Safari on macOS");
  });

  it("identifies Safari on iOS, not confused with macOS", () => {
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1")).toBe("Safari on iOS");
  });

  it("identifies Chrome on Android", () => {
    expect(describeUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
  });

  it("identifies Edge, not confused with Chrome (both share a Chrome/ token)", () => {
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0")).toBe("Edge on Windows");
  });

  it("falls back to Unknown browser/OS for an unrecognized UA", () => {
    expect(describeUserAgent("SomeCustomClient/1.0")).toBe("Unknown browser on Unknown OS");
  });
});
