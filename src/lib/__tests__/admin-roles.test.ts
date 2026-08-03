import { describe, it, expect } from "vitest";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";

describe("hasAdminRank", () => {
  it("allows a role to act at its own rank", () => {
    expect(hasAdminRank("STAFF", "STAFF")).toBe(true);
    expect(hasAdminRank("MANAGER", "MANAGER")).toBe(true);
    expect(hasAdminRank("MASTER", "MASTER")).toBe(true);
  });

  it("allows a senior role to act at a junior rank", () => {
    expect(hasAdminRank("MANAGER", "STAFF")).toBe(true);
    expect(hasAdminRank("MASTER", "STAFF")).toBe(true);
    expect(hasAdminRank("MASTER", "MANAGER")).toBe(true);
  });

  it("blocks a junior role from acting at a senior rank", () => {
    expect(hasAdminRank("STAFF", "MANAGER")).toBe(false);
    expect(hasAdminRank("STAFF", "MASTER")).toBe(false);
    expect(hasAdminRank("MANAGER", "MASTER")).toBe(false);
  });

  it("rejects missing, empty, or invalid role values", () => {
    expect(hasAdminRank(undefined, "STAFF")).toBe(false);
    expect(hasAdminRank(null, "STAFF")).toBe(false);
    expect(hasAdminRank("", "STAFF")).toBe(false);
    expect(hasAdminRank("NOT_A_REAL_ROLE", "STAFF")).toBe(false);
    // Case matters — this catches a regression where "staff" (lowercase, e.g.
    // from an un-normalized form input) would silently fail every check.
    expect(hasAdminRank("staff", "STAFF")).toBe(false);
  });
});

describe("resolveDisplayName", () => {
  it("prefers the display name when one is set", () => {
    expect(resolveDisplayName({ name: "Samuel Okonkwo", displayName: "Sam" })).toBe("Sam");
  });

  it("falls back to the full name when displayName is null, undefined, or blank", () => {
    expect(resolveDisplayName({ name: "Samuel Okonkwo", displayName: null })).toBe("Samuel Okonkwo");
    expect(resolveDisplayName({ name: "Samuel Okonkwo" })).toBe("Samuel Okonkwo");
    expect(resolveDisplayName({ name: "Samuel Okonkwo", displayName: "   " })).toBe("Samuel Okonkwo");
  });
});
