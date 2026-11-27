import { describe, it, expect } from "vitest";
import { safeCallbackUrl, safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";

const token = "a".repeat(64);
const acceptPath = `/recruiter/team/accept/${token}`;

describe("safeCallbackUrl", () => {
  it("accepts same-origin paths and rejects external or protocol-relative URLs", () => {
    expect(safeCallbackUrl("/recruiter/dashboard", "/app/dashboard")).toBe("/recruiter/dashboard");
    expect(safeCallbackUrl("https://evil.com", "/app/dashboard")).toBe("/app/dashboard");
    expect(safeCallbackUrl("//evil.com", "/app/dashboard")).toBe("/app/dashboard");
  });
});

describe("safeTeamInviteCallbackUrl", () => {
  it("accepts an exact recruiter team invite accept path", () => {
    expect(safeTeamInviteCallbackUrl(acceptPath)).toBe(acceptPath);
  });

  it("rejects anything that is not a team invite accept path", () => {
    expect(safeTeamInviteCallbackUrl(null)).toBeNull();
    expect(safeTeamInviteCallbackUrl("/recruiter/dashboard")).toBeNull();
    expect(safeTeamInviteCallbackUrl("/admin/users")).toBeNull();
    expect(safeTeamInviteCallbackUrl("/recruiter/team/accept/short")).toBeNull();
    expect(safeTeamInviteCallbackUrl(`/recruiter/team/accept/${token}/extra`)).toBeNull();
    expect(safeTeamInviteCallbackUrl(`https://evil.com${acceptPath}`)).toBeNull();
  });
});
