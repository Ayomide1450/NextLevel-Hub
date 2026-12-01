import { describe, it, expect, beforeEach, vi } from "vitest";

const {
  mockFindUnique,
  mockTurnDeleteMany,
  mockInviteUpdateMany,
  mockSessionUpdate,
  mockTransaction,
  mockDeleteVideos,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockTurnDeleteMany: vi.fn(),
  mockInviteUpdateMany: vi.fn(),
  mockSessionUpdate: vi.fn(),
  mockTransaction: vi.fn(),
  mockDeleteVideos: vi.fn(),
}));

vi.mock("@prisma/client", () => ({ Prisma: { DbNull: "DB_NULL" } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewSession: { findUnique: mockFindUnique, update: mockSessionUpdate },
    interviewTurn: { deleteMany: mockTurnDeleteMany },
    interviewInvite: { updateMany: mockInviteUpdateMany },
    $transaction: mockTransaction,
  },
}));
vi.mock("@/lib/supabase", () => ({ deleteInterviewAnswerVideos: mockDeleteVideos }));

import {
  deleteInterviewSession,
  archiveInterviewSession,
  restoreInterviewSession,
} from "@/lib/interview-deletion";

describe("deleteInterviewSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTurnDeleteMany.mockResolvedValue({ count: 2 });
    mockInviteUpdateMany.mockResolvedValue({ count: 1 });
    mockSessionUpdate.mockResolvedValue({});
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
    mockDeleteVideos.mockResolvedValue(undefined);
  });

  it("does nothing for a missing or already purged session", async () => {
    // Already purged = status DELETED, report cleared, turns dropped — the
    // state the purge itself leaves behind. NOT merely "status is DELETED",
    // which the archive step also sets.
    mockFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "s1", status: "DELETED", report: null, turns: [] });

    expect(await deleteInterviewSession("s1")).toBe(false);
    expect(await deleteInterviewSession("s1")).toBe(false);
    expect(mockDeleteVideos).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("purges an archived interview whose status is already DELETED", async () => {
    // Regression: "Delete permanently" lives in the Deleted view, so the
    // earlier "Delete" has already set status to DELETED. That must not be
    // read as "already purged", or the irreversible delete never runs.
    mockFindUnique.mockResolvedValue({
      id: "s1",
      status: "DELETED",
      report: { subScores: {} },
      recordingPath: null,
      turns: [{ videoPath: "s1/turn-0.webm" }],
    });

    expect(await deleteInterviewSession("s1")).toBe(true);
    expect(mockDeleteVideos).toHaveBeenCalledWith(["s1/turn-0.webm"]);
    expect(mockTurnDeleteMany).toHaveBeenCalledWith({ where: { sessionId: "s1" } });
    expect(mockSessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "s1" } })
    );
  });

  it("deletes storage before clearing turns, report, and video pointers", async () => {
    mockFindUnique.mockResolvedValue({
      id: "s1",
      status: "COMPLETED",
      recordingPath: "s1/recording.webm",
      turns: [{ videoPath: "s1/turn-0.webm" }, { videoPath: null }],
    });

    expect(await deleteInterviewSession("s1")).toBe(true);

    expect(mockDeleteVideos).toHaveBeenCalledWith(["s1/turn-0.webm", "s1/recording.webm"]);
    expect(mockDeleteVideos.mock.invocationCallOrder[0]).toBeLessThan(mockTransaction.mock.invocationCallOrder[0]);
    expect(mockTurnDeleteMany).toHaveBeenCalledWith({ where: { sessionId: "s1" } });
    // deletedAt as well as the status flip: the recruiter's list is built
    // from invites, so flagging only the session is what left purged
    // interviews still showing there.
    expect(mockInviteUpdateMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      data: { status: "REVOKED", deletedAt: expect.any(Date) },
    });
    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: {
        status: "DELETED",
        deletedAt: expect.any(Date),
        report: "DB_NULL",
        overallScore: null,
        recordingPath: null,
        recordingContentType: null,
        recordingDurationMs: null,
      },
    });
  });
});

// "Delete" in the recruiter UI archives rather than purges, so the Deleted
// view is a real list you can restore from instead of a tombstone.
describe("archiveInterviewSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInviteUpdateMany.mockResolvedValue({ count: 1 });
    mockSessionUpdate.mockResolvedValue({});
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it("flags both the session and its invite, and keeps everything else", async () => {
    mockFindUnique.mockResolvedValue({ status: "COMPLETED" });

    expect(await archiveInterviewSession("s1", "recruiter-1")).toBe(true);

    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "DELETED", deletedAt: expect.any(Date) },
    });
    expect(mockInviteUpdateMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      data: { deletedAt: expect.any(Date), deletedBy: "recruiter-1" },
    });
    // The whole point: no storage deletion, no turn deletion, report intact.
    expect(mockDeleteVideos).not.toHaveBeenCalled();
    expect(mockTurnDeleteMany).not.toHaveBeenCalled();
  });

  it("is a no-op on a session that's already deleted", async () => {
    mockFindUnique.mockResolvedValue({ status: "DELETED" });
    expect(await archiveInterviewSession("s1", "recruiter-1")).toBe(false);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it("is a no-op on a session that doesn't exist", async () => {
    mockFindUnique.mockResolvedValue(null);
    expect(await archiveInterviewSession("nope", "recruiter-1")).toBe(false);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});

describe("restoreInterviewSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInviteUpdateMany.mockResolvedValue({ count: 1 });
    mockSessionUpdate.mockResolvedValue({});
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it("puts a completed interview back in the active list", async () => {
    mockFindUnique.mockResolvedValue({
      status: "DELETED",
      completedAt: new Date("2026-11-20T00:00:00.000Z"),
      report: { subScores: {} },
    });

    expect(await restoreInterviewSession("s1")).toBe(true);

    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { status: "COMPLETED", deletedAt: null },
    });
    expect(mockInviteUpdateMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      data: { deletedAt: null, deletedBy: null, status: "COMPLETED" },
    });
  });

  it("restores an interview abandoned mid-way to IN_PROGRESS, not COMPLETED", async () => {
    mockFindUnique.mockResolvedValue({ status: "DELETED", completedAt: null, report: { subScores: {} } });

    expect(await restoreInterviewSession("s1")).toBe(true);
    expect(mockSessionUpdate.mock.calls[0][0].data.status).toBe("IN_PROGRESS");
    expect(mockInviteUpdateMany.mock.calls[0][0].data.status).toBe("STARTED");
  });

  // A purge cleared the report and dropped the turns, so there is nothing
  // left to restore — putting the row back would just add an empty shell to
  // the active list.
  it("refuses to restore an interview that was permanently deleted", async () => {
    mockFindUnique.mockResolvedValue({ status: "DELETED", completedAt: new Date(), report: null });

    expect(await restoreInterviewSession("s1")).toBe(false);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it("is a no-op on a session that was never deleted", async () => {
    mockFindUnique.mockResolvedValue({ status: "COMPLETED", completedAt: new Date(), report: {} });
    expect(await restoreInterviewSession("s1")).toBe(false);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});
