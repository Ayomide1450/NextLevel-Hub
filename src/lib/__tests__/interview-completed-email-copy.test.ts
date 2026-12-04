import { describe, it, expect } from "vitest";

async function emailBody(): Promise<string> {
  const fs = await import("node:fs/promises");
  const src = await fs.readFile("src/lib/email.ts", "utf8");
  const start = src.indexOf("export async function sendInterviewCompletedEmail");
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, src.indexOf("\nexport async function", start + 10));
}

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
    const body = await emailBody();

    // The specific phrases that made it read as a rejection-or-silence notice.
    expect(body).not.toMatch(/Only shortlisted candidates/i);
    expect(body).not.toMatch(/\d+\s*business days/i);
    expect(body).not.toMatch(/Interview Completed\s*[–-]\s*Thank You/i);
  });

  // It must name WHICH interview. Unqualified "your interview is complete"
  // collides with the final-interview stage, where the candidate has an
  // upcoming interview that is emphatically not complete.
  it("says which interview it is talking about", async () => {
    const body = await emailBody();

    expect(body).toMatch(/recorded interview/i);
    // And says plainly that more may follow.
    expect(body).toMatch(/not the end of the process/i);
  });
});

describe("sendInterviewCompletedEmail — ending early", () => {
  // Reported from production: a candidate ended the recorded interview after
  // answering 1 of 2 questions, and was told "it came through successfully
  // and there is nothing further for you to do." It had not, and there was.
  //
  // Ending early and finishing are different events, and this email is the
  // only thing either of them sends — so it has to tell them apart, while the
  // candidate can still do something about it.
  it("distinguishes ending early from finishing", async () => {
    const body = await emailBody();

    expect(body).toContain("endedEarly");
    expect(body).toContain("answeredCount");
    expect(body).toContain("targetQuestions");
  });

  it("offers a way back rather than just reporting the shortfall", async () => {
    const body = await emailBody();

    expect(body).toMatch(/did not mean to stop there/i);
    expect(body).toMatch(/another go/i);
  });

  // A full interview must not pick up the caveat — it would read as an
  // accusation of having rushed.
  it("keeps the shortfall wording behind the endedEarly condition", async () => {
    const body = await emailBody();
    const caveat = body.indexOf("did not mean to stop there");
    const guard = body.lastIndexOf("endedEarly", caveat);

    expect(guard).toBeGreaterThan(-1);
    expect(caveat - guard).toBeLessThan(400);
  });
});

describe("sendInterviewCompletedEmail — an already-booked live interview", () => {
  // The other half of the same report. A candidate holding a Saturday booking
  // read this email as "your Saturday interview has been recorded and is
  // under review". Two interviews exist at that moment, and a message naming
  // only one of them gets read as being about the other.
  it("reassures the candidate that a booked interview still goes ahead", async () => {
    const body = await emailBody();

    expect(body).toContain("scheduledFinalInterviewAt");
    expect(body).toMatch(/does not affect the interview you have booked/i);
    expect(body).toMatch(/still goes ahead/i);
  });
});

describe("the complete route supplies all of it", () => {
  // Without this the parameters above are decoration and the reported bugs
  // are unchanged.
  it("passes the answered count, the target, and any booking", async () => {
    const fs = await import("node:fs/promises");
    const route = await fs.readFile("src/app/api/interviews/[id]/complete/route.ts", "utf8");

    expect(route).toContain("answeredCount: answeredTurns.length");
    expect(route).toContain("targetQuestions: invite.targetQuestions");
    expect(route).toContain("scheduledFinalInterviewAt");
    // The booking must be one that is actually still on, not any row.
    expect(route).toContain('status: "SCHEDULED"');
  });
});
