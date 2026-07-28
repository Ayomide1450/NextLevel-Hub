import { describe, it, expect, beforeEach } from "vitest";
import { saveDraft, loadDraft, clearDraft } from "@/lib/form-draft";

// Vitest runs in the plain "node" environment (see vitest.config.ts) — no
// localStorage global exists there, so form-draft.ts's own try/catch would
// otherwise just silently no-op every call. A minimal in-memory mock lets
// these tests actually exercise the save/load/expire/clear logic.
function createLocalStorageMock() {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
}

beforeEach(() => {
  (globalThis as unknown as { localStorage: Storage }).localStorage = createLocalStorageMock() as unknown as Storage;
});

describe("form-draft", () => {
  it("round-trips saved data with resume defaulting to false", () => {
    saveDraft("test", { a: 1 });
    const draft = loadDraft<{ a: number }>("test");
    expect(draft?.data).toEqual({ a: 1 });
    expect(draft?.resume).toBe(false);
  });

  it("stores the resume flag when explicitly requested", () => {
    saveDraft("test", { a: 1 }, { resume: true });
    const draft = loadDraft<{ a: number }>("test");
    expect(draft?.resume).toBe(true);
  });

  it("returns null when nothing was ever saved for that key", () => {
    expect(loadDraft("missing")).toBeNull();
  });

  it("keeps separate keys independent", () => {
    saveDraft("new", { a: 1 });
    saveDraft("existing-id", { a: 2 });
    expect(loadDraft<{ a: number }>("new")?.data).toEqual({ a: 1 });
    expect(loadDraft<{ a: number }>("existing-id")?.data).toEqual({ a: 2 });
  });

  it("clears a saved draft", () => {
    saveDraft("test", { a: 1 });
    clearDraft("test");
    expect(loadDraft("test")).toBeNull();
  });

  it("treats a draft older than the TTL as gone", () => {
    saveDraft("test", { a: 1 });
    const raw = localStorage.getItem("nlh_draft_test")!;
    const parsed = JSON.parse(raw);
    parsed.savedAt = Date.now() - 25 * 60 * 60 * 1000; // 25h ago — past the 24h TTL
    localStorage.setItem("nlh_draft_test", JSON.stringify(parsed));
    expect(loadDraft("test")).toBeNull();
  });
});
