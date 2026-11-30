import { describe, expect, it } from "vitest";
import { readApiJson } from "@/lib/api-response";

function htmlResponse(status: number): Response {
  return new Response("<!DOCTYPE html><html><body>Server Error</body></html>", {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function jsonResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "application/json" } });
}

describe("readApiJson", () => {
  it("returns parsed JSON from a real API response", async () => {
    await expect(readApiJson<{ ok: boolean }>(jsonResponse('{"ok":true}'))).resolves.toEqual({ ok: true });
  });

  it("never leaks a raw JSON parse error when the server returns HTML", async () => {
    await expect(readApiJson(htmlResponse(500))).rejects.toThrow("The interview service is temporarily unavailable");
  });

  it("turns an HTML 404 into an actionable message", async () => {
    await expect(readApiJson(htmlResponse(404))).rejects.toThrow("This link or interview could not be found");
  });

  it("turns an HTML 429 into an actionable message", async () => {
    await expect(readApiJson(htmlResponse(429))).rejects.toThrow("Too many requests");
  });

  it("handles a malformed JSON body without exposing the parser text", async () => {
    await expect(readApiJson(jsonResponse("<!DOCTYPE html>"))).rejects.toThrow("Something went wrong");
  });

  it("turns a generic JSON 401 into an actionable message", async () => {
    await expect(readApiJson(jsonResponse('{"error":"Unauthorized"}', 401))).rejects.toThrow("Your session has expired");
  });
});
