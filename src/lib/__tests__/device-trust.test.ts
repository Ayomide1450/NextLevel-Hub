import { describe, it, expect } from "vitest";
import { getDeviceIdFromCookieHeader } from "@/lib/device-trust";

describe("getDeviceIdFromCookieHeader", () => {
  it("extracts the device id when it's the only cookie", () => {
    expect(getDeviceIdFromCookieHeader("nlh_device_id=abc123")).toBe("abc123");
  });

  it("extracts the device id from among several cookies", () => {
    expect(getDeviceIdFromCookieHeader("session=xyz; nlh_device_id=abc123; other=1")).toBe("abc123");
  });

  it("extracts it when it's the last cookie in the header", () => {
    expect(getDeviceIdFromCookieHeader("session=xyz; nlh_device_id=abc123")).toBe("abc123");
  });

  it("returns null when the cookie header is missing entirely", () => {
    expect(getDeviceIdFromCookieHeader(null)).toBeNull();
  });

  it("returns null when other cookies exist but not this one", () => {
    expect(getDeviceIdFromCookieHeader("session=xyz; other=1")).toBeNull();
  });

  it("decodes a URL-encoded value", () => {
    expect(getDeviceIdFromCookieHeader("nlh_device_id=abc%2F123")).toBe("abc/123");
  });

  it("does not false-match a cookie whose name merely ends with the target name", () => {
    // e.g. "other_nlh_device_id=wrong" must not be mistaken for "nlh_device_id"
    expect(getDeviceIdFromCookieHeader("other_nlh_device_id=wrong")).toBeNull();
  });
});
