import { describe, it, expect } from "vitest";

describe("sendInterviewCompletedEmail copy", () => {
  // This email is sent the moment the RECORDED interview finishes, which is
  // always before any live final interview exists. It previously read as an
  // end-of-process message — "Interview Completed – Thank You", "now under
  // review", "Only shortlisted candidates will be contacted directly" — so a
  // candidate who had just booked a final interview received what looked like
  // a polite close-out, and one being actively progressed was told they might
  // never hear back.
  //
  // Asserted against the source text rather than a rendered send, because the
  // failure mode is someone editing this copy back toward finality without
  // realising a later stage exists.
  it("never claims the process is over", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("src/lib/email.ts", "utf8");
    const start = src.indexOf("export async function sendInterviewCompletedEmail");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("\nexport async function", start + 10));

    // The specific phrases that made it read as a rejection-or-silence notice.
    expect(body).not.toMatch(/Only shortlisted candidates/i);
    expect(body).not.toMatch(/\d+\s*business days/i);
    expect(body).not.toMatch(/Interview Completed\s*[–-]\s*Thank You/i);
  });

  // It must name WHICH interview. Unqualified "your interview is complete"
  // collides with the final-interview stage, where the candidate has an
  // upcoming interview that is emphatically not complete.
  it("says which interview it is talking about", async () => {
    const fs = await import("node:fs/promises");
    const src = await fs.readFile("src/lib/email.ts", "utf8");
    const start = src.indexOf("export async function sendInterviewCompletedEmail");
    const body = src.slice(start, src.indexOf("\nexport async function", start + 10));

    expect(body).toMatch(/recorded interview/i);
    // And says plainly that more may follow.
    expect(body).toMatch(/not the end of the process/i);
  });
});
