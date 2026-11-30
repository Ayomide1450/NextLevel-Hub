import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  PENDING_EXTERNAL_APPLY_KEY,
  MAX_LATER_SKIPS,
  markPendingExternalApply,
  readPendingExternalApply,
  clearPendingExternalApply,
  readLaterSkips,
  bumpLaterSkips,
  resetLaterSkips,
  startExternalApply,
} from "@/lib/external-apply-prompt";

// Minimal in-memory Storage stand-ins — vitest runs in the node environment
// (no jsdom), and these helpers deliberately guard every access in
// try/catch, so both the "storage works" and "storage missing" paths are
// exercisable by simply installing/removing the globals.
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

const globalAny = globalThis as Record<string, unknown>;

describe("external-apply-prompt — sessionStorage marker", () => {
  beforeEach(() => {
    globalAny.sessionStorage = memoryStorage();
  });
  afterEach(() => {
    delete globalAny.sessionStorage;
  });

  it("round-trips the application id through mark/read/clear", () => {
    expect(readPendingExternalApply()).toBeNull();
    markPendingExternalApply("app_123");
    expect(readPendingExternalApply()).toBe("app_123");
    expect(sessionStorage.getItem(PENDING_EXTERNAL_APPLY_KEY)).toBe("app_123");
    clearPendingExternalApply();
    expect(readPendingExternalApply()).toBeNull();
  });

  it("never throws when storage is unavailable (private mode)", () => {
    delete globalAny.sessionStorage;
    expect(() => markPendingExternalApply("app_123")).not.toThrow();
    expect(readPendingExternalApply()).toBeNull();
    expect(() => clearPendingExternalApply()).not.toThrow();
  });
});

describe("external-apply-prompt — later-skip throttling", () => {
  beforeEach(() => {
    globalAny.localStorage = memoryStorage();
  });
  afterEach(() => {
    delete globalAny.localStorage;
  });

  it("counts skips and caps at MAX_LATER_SKIPS", () => {
    expect(readLaterSkips()).toBe(0);
    expect(bumpLaterSkips()).toBe(1);
    expect(bumpLaterSkips()).toBe(2);
    expect(bumpLaterSkips()).toBe(MAX_LATER_SKIPS);
    expect(bumpLaterSkips()).toBe(MAX_LATER_SKIPS);
    expect(readLaterSkips()).toBe(MAX_LATER_SKIPS);
  });

  it("resets to zero when a real answer arrives", () => {
    bumpLaterSkips();
    bumpLaterSkips();
    resetLaterSkips();
    expect(readLaterSkips()).toBe(0);
  });

  it("degrades to 0 (aggressive prompt) when storage is unavailable", () => {
    delete globalAny.localStorage;
    expect(readLaterSkips()).toBe(0);
    expect(() => bumpLaterSkips()).not.toThrow();
  });
});

describe("startExternalApply", () => {
  const onUnauthorized = vi.fn();
  let fetchMock: ReturnType<typeof vi.fn>;
  let openMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    onUnauthorized.mockClear();
    globalAny.sessionStorage = memoryStorage();
    openMock = vi.fn();
    globalAny.window = { open: openMock };
    fetchMock = vi.fn((url: string) => {
      if (url === "/api/applications") {
        return Promise.resolve({ status: 201, json: () => Promise.resolve({ id: "app_1" }) });
      }
      return Promise.resolve({ status: 200, json: () => Promise.resolve({}) });
    });
    globalAny.fetch = fetchMock;
  });

  afterEach(() => {
    delete globalAny.window;
    delete globalAny.fetch;
    delete globalAny.sessionStorage;
  });

  it("creates/ finds the tracker row, arms both prompt triggers, and opens the external page", async () => {
    const result = await startExternalApply({
      opportunityId: "opp_1",
      applyUrl: "https://example.org/apply",
      onUnauthorized,
    });

    expect(result).toEqual({ outcome: "opened", alreadyTracked: false });
    expect(onUnauthorized).not.toHaveBeenCalled();
    // The row must exist BEFORE the prompt arms — the DB timestamp and the
    // tab-local marker both key off its id.
    expect(fetchMock.mock.calls.some(([u]) => u === "/api/applications")).toBe(true);
    expect(fetchMock.mock.calls.some(([u]) => u === "/api/applications/app_1/external-click")).toBe(true);
    expect(fetchMock.mock.calls.some(([u]) => u === "/api/opportunities/opp_1/outbound-click")).toBe(true);
    expect(readPendingExternalApply()).toBe("app_1");
    expect(openMock).toHaveBeenCalledWith("https://example.org/apply", "_blank");
  });

  it("reports alreadyTracked for a repeat visit and still arms the prompt", async () => {
    fetchMock = vi.fn((url: string) => {
      if (url === "/api/applications") {
        return Promise.resolve({ status: 200, json: () => Promise.resolve({ id: "app_1", alreadyTracked: true }) });
      }
      return Promise.resolve({ status: 200, json: () => Promise.resolve({}) });
    });
    globalAny.fetch = fetchMock;

    const result = await startExternalApply({
      opportunityId: "opp_1",
      applyUrl: "https://example.org/apply",
      onUnauthorized,
    });

    expect(result).toEqual({ outcome: "opened", alreadyTracked: true });
    expect(readPendingExternalApply()).toBe("app_1");
    expect(openMock).toHaveBeenCalled();
  });

  it("redirects to login and opens nothing when unauthenticated", async () => {
    fetchMock = vi.fn(() => Promise.resolve({ status: 401, json: () => Promise.resolve({ error: "Unauthorized" }) }));
    globalAny.fetch = fetchMock;

    const result = await startExternalApply({
      opportunityId: "opp_1",
      applyUrl: "https://example.org/apply",
      onUnauthorized,
    });

    expect(result).toEqual({ outcome: "unauthorized" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(openMock).not.toHaveBeenCalled();
    expect(readPendingExternalApply()).toBeNull();
  });

  it("does not open a window when the opportunity has no applyUrl", async () => {
    const result = await startExternalApply({
      opportunityId: "opp_1",
      applyUrl: null,
      onUnauthorized,
    });

    expect(result).toEqual({ outcome: "no-url" });
    expect(openMock).not.toHaveBeenCalled();
  });
});
