import { describe, it, expect } from "vitest";
import { canModerateChannel } from "@/lib/channel-access";
import type { Channel } from "@prisma/client";

const baseChannel: Channel = {
  id: "chan-1",
  slug: null,
  name: "Test Channel",
  topic: null,
  isCustom: true,
  isDm: false,
  minRank: null,
  createdById: "admin-owner",
  createdByName: "Owner Admin",
  archivedAt: null,
  createdAt: new Date(),
};

describe("canModerateChannel", () => {
  it("allows the channel's creator regardless of rank", () => {
    expect(canModerateChannel(baseChannel, { id: "admin-owner", role: "STAFF", name: "Owner Admin" })).toBe(true);
  });

  it("allows any MANAGER+ admin even if they didn't create the channel", () => {
    expect(canModerateChannel(baseChannel, { id: "someone-else", role: "MANAGER", name: "Other" })).toBe(true);
    expect(canModerateChannel(baseChannel, { id: "someone-else", role: "MASTER", name: "Other" })).toBe(true);
  });

  it("blocks a STAFF admin who isn't the creator", () => {
    expect(canModerateChannel(baseChannel, { id: "someone-else", role: "STAFF", name: "Other" })).toBe(false);
  });
});
