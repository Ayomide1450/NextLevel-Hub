import { describe, it, expect } from "vitest";
import { readJsonResponse } from "@/lib/read-json-response";

function res(body: string, status = 200): Response {
  return new Response(body, { status });
}

describe("readJsonResponse", () => {
  it("parses a normal JSON body", async () => {
    const out = await readJsonResponse<{ sent: number }>(res('{"sent":3}', 201));

    expect(out).toMatchObject({ ok: true, status: 201, data: { sent: 3 } });
  });

  // A route's own error is still JSON, so it must come back as parsed data for
  // the caller to read `error` off — not be swallowed as a transport failure.
  it("parses an error body rather than treating it as a failure to read", async () => {
    const out = await readJsonResponse<{ error: string }>(res('{"error":"Add a candidate."}', 400));

    expect(out.ok).toBe(true);
    expect(out.ok && out.data.error).toBe("Add a candidate.");
  });

  // The reported bug: a batch of interview invites outlived the function's
  // limit, the platform answered with an HTML page, and `await res.json()`
  // threw "Unexpected token '<'" straight into the recruiter's face.
  it("does not throw on the HTML page a killed function returns", async () => {
    const out = await readJsonResponse(res("<!DOCTYPE html><html><body>504</body></html>", 504));

    expect(out.ok).toBe(false);
    expect(out.ok === false && out.message).not.toMatch(/token|JSON/i);
  });

  // The load-bearing distinction. A timed-out batch send has already created
  // and emailed some invites, because the loop commits per candidate. Calling
  // that a clean failure invites a full re-send and double-invites everyone
  // who got through.
  it("reports a timeout as possibly-partial, telling the user to check first", async () => {
    for (const status of [408, 502, 503, 504]) {
      const out = await readJsonResponse(res("<!DOCTYPE html>", status));

      expect(out.ok === false && out.partial).toBe(true);
      expect(out.ok === false && out.message).toMatch(/refresh/i);
    }
  });

  // A 200 whose body isn't JSON means the response was cut off mid-flight —
  // equally unsafe to call a failure, so res.ok must not be trusted here.
  it("treats a truncated 200 as possibly-partial too", async () => {
    const out = await readJsonResponse(res("<!DOCTYPE html>", 200));

    expect(out.ok === false && out.partial).toBe(true);
  });

  // A 404 or a 401 that somehow rendered HTML did no work, so saying nothing
  // was confirmed is both true and more useful than a vague warning.
  it("says nothing happened for a non-timeout status", async () => {
    const out = await readJsonResponse(res("<!DOCTYPE html>", 404));

    expect(out.ok === false && out.partial).toBe(false);
    expect(out.ok === false && out.message).toMatch(/Nothing was confirmed/);
  });

  it("handles a completely empty body", async () => {
    const out = await readJsonResponse(res("", 502));

    expect(out.ok).toBe(false);
  });
});
