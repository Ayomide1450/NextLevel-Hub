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

import { deleteInterviewSession } from "@/lib/interview-deletion";

describe("deleteInterviewSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTurnDeleteMany.mockResolvedValue({ count: 2 });
    mockInviteUpdateMany.mockResolvedValue({ count: 1 });
    mockSessionUpdate.mockResolvedValue({});
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
    mockDeleteVideos.mockResolvedValue(undefined);
  });

  it("does nothing for a missing or already deleted session", async () => {
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "s1", status: "DELETED", turns: [] });

    expect(await deleteInterviewSession("s1")).toBe(false);
    expect(await deleteInterviewSession("s1")).toBe(false);
    expect(mockDeleteVideos).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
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
    expect(mockInviteUpdateMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      data: { status: "REVOKED" },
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
