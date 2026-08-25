import { describe, it, expect } from "vitest";
import { markdownResponse } from "@/lib/markdown-response";

describe("markdownResponse", () => {
  it("sets Content-Type to text/markdown with a charset", () => {
    const res = markdownResponse("# Hello");
    expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
  });

  it("varies on Accept and Accept-Encoding — required for correct CDN caching of the negotiated variant", () => {
    const res = markdownResponse("# Hello");
    expect(res.headers.get("Vary")).toBe("Accept, Accept-Encoding");
  });

  it("defaults to a 200 status", async () => {
    const res = markdownResponse("# Hello");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("# Hello");
  });

  it("supports a custom status, e.g. 404 for a not-found resource", () => {
    const res = markdownResponse("# Not found", 404);
    expect(res.status).toBe(404);
  });
});
