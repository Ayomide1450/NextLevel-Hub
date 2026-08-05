import { describe, it, expect } from "vitest";
import { refCode } from "@/lib/format";

describe("refCode", () => {
  it("always returns an 8-character uppercase alphanumeric code", () => {
    for (const id of ["commonwealth-scholarship", "cmsfzhim70003emuxxg5rk2nq", "a", ""]) {
      const code = refCode(id);
      expect(code).toHaveLength(8);
      expect(code).toMatch(/^[A-Z0-9]{8}$/);
    }
  });

  it("is deterministic for the same id", () => {
    expect(refCode("daad-scholarship")).toBe(refCode("daad-scholarship"));
  });

  it("does not just echo the start of a human-readable slug (the bug it fixes)", () => {
    // Slicing the raw id used to render truncated words like "COMMONWE" —
    // hashing first must not reproduce that.
    expect(refCode("commonwealth-scholarship")).not.toBe("COMMONWE");
    expect(refCode("daad-scholarship")).not.toBe("DAAD-SCH");
  });

  it("produces different codes for different ids", () => {
    expect(refCode("commonwealth-scholarship")).not.toBe(refCode("daad-scholarship"));
  });
});
