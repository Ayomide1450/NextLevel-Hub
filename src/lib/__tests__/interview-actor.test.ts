import { describe, it, expect, vi, beforeEach } from "vitest";

const cookieStore = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { name, value: cookieStore.get(name) } : undefined),
  }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewSession: { findUnique: vi.fn() },
    interviewInvite: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: vi.fn() }));

vi.mock("@/lib/interview-invite", async () => {
  const actual = await vi.importActual<typeof import("@/lib/interview-invite")>("@/lib/interview-invite");
  return {
    CANDIDATE_SESSION_COOKIE: actual.CANDIDATE_SESSION_COOKIE,
    isInviteUsable: actual.isInviteUsable,
    resolveCandidateSession: vi.fn(),
  };
});

import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { resolveCandidateSession, CANDIDATE_SESSION_COOKIE } from "@/lib/interview-invite";
import { authorizeInterviewSession, actorRateLimitKey, interviewConfigFromSession } from "@/lib/interview-actor";

const mockedSession = prisma.interviewSession.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedInvite = prisma.interviewInvite.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUserId = getVerifiedUserId as unknown as ReturnType<typeof vi.fn>;
const mockedCandidate = resolveCandidateSession as unknown as ReturnType<typeof vi.fn>;

const FUTURE = new Date(Date.now() + 60_000);

/** A company-referred session: owned by an ExternalCandidate, userId null. */
function candidateSession(overrides: Record<string, unknown> = {}) {
  return { id: "sess-1", userId: null, externalCandidateId: "cand-1", status: "IN_PROGRESS", ...overrides };
}

/** A self-practice / recruiter-screening session: owned by a platform User. */
function userSession(overrides: Record<string, unknown> = {}) {
  return { id: "sess-2", userId: "user-1", externalCandidateId: null, status: "IN_PROGRESS", ...overrides };
}

function signedInAs(userId: string | null) {
  mockedUserId.mockResolvedValue(userId);
}

function holdingCandidateCookie(actor: { externalCandidateId: string; inviteId: string } | null) {
  if (actor) {
    cookieStore.set(CANDIDATE_SESSION_COOKIE, "raw-token");
    mockedCandidate.mockResolvedValue({ candidateSessionId: "cs-1", ...actor });
  } else {
    cookieStore.delete(CANDIDATE_SESSION_COOKIE);
    mockedCandidate.mockResolvedValue(null);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  cookieStore.clear();
  signedInAs(null);
  holdingCandidateCookie(null);
  mockedInvite.mockResolvedValue({ id: "inv-1", sessionId: "sess-1", status: "STARTED", expiresAt: FUTURE });
});

describe("authorizeInterviewSession — the regression this file exists for", () => {
  it("lets a candidate open their interview even while a platform user is signed in to the same browser", async () => {
    // THE BUG: an earlier version resolved the caller before looking at the
    // session and preferred a signed-in User over the candidate cookie. A
    // recruiter testing their own invite link in the browser they were
    // already logged into got a flat "Not found" straight after entering a
    // valid access code, because the session's userId is null.
    mockedSession.mockResolvedValue(candidateSession());
    signedInAs("recruiter-1");
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });

    const result = await authorizeInterviewSession("sess-1");

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.actor).toEqual({ kind: "candidate", externalCandidateId: "cand-1", inviteId: "inv-1" });
  });

  it("decides identity from the session, so a signed-in user is never consulted for a candidate session", async () => {
    mockedSession.mockResolvedValue(candidateSession());
    signedInAs("recruiter-1");
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });

    await authorizeInterviewSession("sess-1");
    expect(mockedUserId).not.toHaveBeenCalled();
  });
});

describe("authorizeInterviewSession — candidate sessions", () => {
  it("401s with no candidate cookie, even for a signed-in user", async () => {
    mockedSession.mockResolvedValue(candidateSession());
    signedInAs("recruiter-1");

    expect(await authorizeInterviewSession("sess-1")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("404s when the cookie belongs to a different candidate", async () => {
    mockedSession.mockResolvedValue(candidateSession());
    holdingCandidateCookie({ externalCandidateId: "someone-else", inviteId: "inv-1" });

    expect(await authorizeInterviewSession("sess-1")).toEqual({ ok: false, status: 404, error: "Not found" });
  });

  it("404s when the cookie's invite points at a different session", async () => {
    // A candidate invited twice by two companies must not be able to use
    // the second (live) cookie to reopen the first company's interview.
    mockedSession.mockResolvedValue(candidateSession());
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-2" });
    mockedInvite.mockResolvedValue({ id: "inv-2", sessionId: "some-other-session", status: "STARTED", expiresAt: FUTURE });

    expect(await authorizeInterviewSession("sess-1")).toEqual({ ok: false, status: 404, error: "Not found" });
  });

  it("403s on a revoked invite, so a revoke takes effect on the next request", async () => {
    mockedSession.mockResolvedValue(candidateSession());
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });
    mockedInvite.mockResolvedValue({ id: "inv-1", sessionId: "sess-1", status: "REVOKED", expiresAt: FUTURE });

    const result = await authorizeInterviewSession("sess-1");
    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it("403s on an expired invite", async () => {
    mockedSession.mockResolvedValue(candidateSession());
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });
    mockedInvite.mockResolvedValue({
      id: "inv-1",
      sessionId: "sess-1",
      status: "STARTED",
      expiresAt: new Date(Date.now() - 1),
    });

    expect((await authorizeInterviewSession("sess-1")).ok).toBe(false);
  });

  it("lets a candidate delete a completed interview from their invite", async () => {
    mockedSession.mockResolvedValue(candidateSession({ status: "COMPLETED" }));
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });
    mockedInvite.mockResolvedValue({ id: "inv-1", sessionId: "sess-1", status: "COMPLETED", expiresAt: new Date(Date.now() - 1) });

    const result = await authorizeInterviewSession("sess-1", { forDeletion: true });

    expect(result.ok).toBe(true);
    expect((await authorizeInterviewSession("sess-1")).ok).toBe(false);
  });

  it("lets a candidate re-open a completed interview for reading, but not for turns", async () => {
    mockedSession.mockResolvedValue(candidateSession({ status: "COMPLETED" }));
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });
    mockedInvite.mockResolvedValue({ id: "inv-1", sessionId: "sess-1", status: "COMPLETED", expiresAt: new Date(Date.now() - 1) });

    expect((await authorizeInterviewSession("sess-1", { forRead: true })).ok).toBe(true);
    expect((await authorizeInterviewSession("sess-1")).ok).toBe(false);
  });

  it("does not let forRead reopen a revoked invite", async () => {
    mockedSession.mockResolvedValue(candidateSession({ status: "COMPLETED" }));
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });
    mockedInvite.mockResolvedValue({ id: "inv-1", sessionId: "sess-1", status: "REVOKED", expiresAt: FUTURE });

    expect(await authorizeInterviewSession("sess-1", { forRead: true })).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses a deleted session before any identity branch", async () => {
    mockedSession.mockResolvedValue(candidateSession({ status: "DELETED" }));
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });

    const result = await authorizeInterviewSession("sess-1", { forDeletion: true });

    expect(result).toEqual({ ok: false, status: 404, error: "Not found" });
  });
});

describe("authorizeInterviewSession — user sessions", () => {
  it("lets the owning user in", async () => {
    mockedSession.mockResolvedValue(userSession());
    signedInAs("user-1");

    const result = await authorizeInterviewSession("sess-2");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.actor).toEqual({ kind: "user", userId: "user-1" });
  });

  it("404s for a different signed-in user", async () => {
    mockedSession.mockResolvedValue(userSession());
    signedInAs("user-999");

    expect(await authorizeInterviewSession("sess-2")).toEqual({ ok: false, status: 404, error: "Not found" });
  });

  it("401s when nobody is signed in", async () => {
    mockedSession.mockResolvedValue(userSession());

    expect(await authorizeInterviewSession("sess-2")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("does NOT let a candidate cookie open a platform user's session", async () => {
    // The mirror image of the regression above — the fix must be tight in
    // both directions, not just the one that was broken.
    mockedSession.mockResolvedValue(userSession());
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });

    expect(await authorizeInterviewSession("sess-2")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("refuses a deleted session even for its owner", async () => {
    mockedSession.mockResolvedValue(userSession({ status: "DELETED" }));
    signedInAs("user-1");

    expect(await authorizeInterviewSession("sess-2", { forDeletion: true })).toEqual({
      ok: false,
      status: 404,
      error: "Not found",
    });
  });
});

describe("authorizeInterviewSession — malformed rows", () => {
  it("404s a missing session", async () => {
    mockedSession.mockResolvedValue(null);
    expect(await authorizeInterviewSession("nope")).toEqual({ ok: false, status: 404, error: "Not found" });
  });

  it("refuses a session with neither owner set, rather than falling through", async () => {
    mockedSession.mockResolvedValue({ id: "sess-3", userId: null, externalCandidateId: null });
    signedInAs("user-1");
    holdingCandidateCookie({ externalCandidateId: "cand-1", inviteId: "inv-1" });

    expect(await authorizeInterviewSession("sess-3")).toEqual({ ok: false, status: 404, error: "Not found" });
  });
});

describe("actorRateLimitKey", () => {
  it("namespaces candidates so they can't share a bucket with users", async () => {
    expect(actorRateLimitKey({ kind: "user", userId: "abc" })).toBe("abc");
    expect(actorRateLimitKey({ kind: "candidate", externalCandidateId: "abc", inviteId: "i" })).toBe("cand:abc");
  });
});

describe("interviewConfigFromSession", () => {
  it("carries jobDescription through, which four routes used to drop", async () => {
    const config = interviewConfigFromSession({
      type: "CUSTOM_FROM_JD",
      role: "Nurse",
      industry: null,
      experienceLevel: "senior",
      difficulty: "hard",
      targetQuestions: 6,
      jobDescription: "Must hold an RN licence.",
    } as Parameters<typeof interviewConfigFromSession>[0]);

    expect(config.jobDescription).toBe("Must hold an RN licence.");
    expect(config.type).toBe("CUSTOM_FROM_JD");
  });
});
