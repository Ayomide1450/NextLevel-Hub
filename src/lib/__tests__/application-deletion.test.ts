import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  appFindUnique: vi.fn(),
  sessionFindMany: vi.fn(),
  inviteFindMany: vi.fn(),
  transaction: vi.fn(),
  deleteVideos: vi.fn(),
  deleteDocs: vi.fn(),
  logError: vi.fn(),
  turnDeleteMany: vi.fn(),
  answerDeleteMany: vi.fn(),
  messageDeleteMany: vi.fn(),
  sessionDeleteMany: vi.fn(),
  inviteDeleteMany: vi.fn(),
  appDelete: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    application: { findUnique: h.appFindUnique, delete: h.appDelete },
    interviewSession: { findMany: h.sessionFindMany, deleteMany: h.sessionDeleteMany },
    interviewInvite: { findMany: h.inviteFindMany, deleteMany: h.inviteDeleteMany },
    interviewTurn: { deleteMany: h.turnDeleteMany },
    screeningAnswer: { deleteMany: h.answerDeleteMany },
    applicationMessage: { deleteMany: h.messageDeleteMany },
    $transaction: h.transaction,
  },
}));
vi.mock("@/lib/supabase", () => ({
  deleteInterviewAnswerVideos: h.deleteVideos,
  deleteApplicationDocuments: h.deleteDocs,
}));
vi.mock("@/lib/error-log", () => ({ logError: h.logError }));

import { deleteApplicationCompletely } from "@/lib/application-deletion";

// Only three of the seven things attached to an Application cascade. The
// rest — the interview session and its video, screening answers, messages,
// the shim invite — survive a plain delete, detached, with the row that
// explained what they were now gone. That is worse than not deleting: the
// data is still there and is no longer attributable to anyone, so nobody
// can find it later to remove it.

describe("deleteApplicationCompletely", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.appFindUnique.mockResolvedValue({
      id: "app-1",
      user: { name: "Ada Lovelace", email: "ada@example.com" },
      documentRequests: [{ fileUrl: "docs/app-1/cv.pdf" }, { fileUrl: null }],
    });
    h.sessionFindMany.mockResolvedValue([
      { id: "sess-1", recordingPath: "vid/sess-1/full.webm", turns: [{ videoPath: "vid/sess-1/t0.webm" }, { videoPath: null }] },
    ]);
    h.inviteFindMany.mockResolvedValue([{ id: "inv-1" }]);
    // The transaction returns one result per operation, in order.
    h.transaction.mockResolvedValue([{ count: 2 }, { count: 3 }, { count: 4 }, { count: 1 }, { count: 1 }, {}]);
  });

  it("removes the interview video and the uploaded documents", async () => {
    await deleteApplicationCompletely("app-1");

    // Nulls filtered out — a null path would delete nothing and may error.
    expect(h.deleteVideos).toHaveBeenCalledWith(["vid/sess-1/t0.webm", "vid/sess-1/full.webm"]);
    expect(h.deleteDocs).toHaveBeenCalledWith(["docs/app-1/cv.pdf"]);
  });

  // Storage is emptied BEFORE the rows that point at it: a failure then
  // means "deleted late", whereas dropping pointers first orphans blobs in
  // the bucket with nothing left naming them.
  it("deletes storage before the rows", async () => {
    const order: string[] = [];
    h.deleteVideos.mockImplementation(async () => void order.push("storage"));
    h.transaction.mockImplementation(async () => {
      order.push("rows");
      return [{ count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, {}];
    });

    await deleteApplicationCompletely("app-1");

    expect(order).toEqual(["storage", "rows"]);
  });

  // A bucket failure must not leave the candidate's name in the pipeline —
  // that is the thing the recruiter actually asked to remove.
  it("still deletes the rows when storage cleanup fails", async () => {
    h.deleteVideos.mockRejectedValue(new Error("bucket down"));

    const result = await deleteApplicationCompletely("app-1");

    expect(result).not.toBeNull();
    expect(h.transaction).toHaveBeenCalled();
    expect(h.logError).toHaveBeenCalled();
  });

  // Sessions are found by applicationId BEFORE the delete nulls it (the FK
  // is SetNull) — afterwards there is no way to find them at all.
  it("looks up sessions before deleting, and removes their turns", async () => {
    await deleteApplicationCompletely("app-1");

    expect(h.sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { applicationId: "app-1" } })
    );
    expect(h.turnDeleteMany).toHaveBeenCalledWith({ where: { sessionId: { in: ["sess-1"] } } });
    expect(h.sessionDeleteMany).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
  });

  // applicationId on these is a plain string with no FK, so nothing removes
  // them automatically.
  it("removes the rows that have no cascade", async () => {
    await deleteApplicationCompletely("app-1");

    expect(h.answerDeleteMany).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
    expect(h.messageDeleteMany).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
    expect(h.inviteDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["inv-1"] } } });
  });

  it("reports what went, for the confirmation and the audit line", async () => {
    const result = await deleteApplicationCompletely("app-1");

    expect(result).toMatchObject({
      deleted: true,
      candidateName: "Ada Lovelace",
      removed: { interviewSessions: 1, interviewVideos: 2, documents: 1, invites: 1 },
    });
  });

  it("returns null for an application that is already gone", async () => {
    h.appFindUnique.mockResolvedValue(null);

    expect(await deleteApplicationCompletely("nope")).toBeNull();
    expect(h.transaction).not.toHaveBeenCalled();
  });
});
