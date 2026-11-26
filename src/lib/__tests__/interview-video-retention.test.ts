import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewTurn: { findMany: vi.fn(), updateMany: vi.fn() },
    // Realtime interviews store one continuous recording on the session row
    // instead of per-turn clips, so the sweep covers both.
    interviewSession: { findMany: vi.fn(), updateMany: vi.fn() },
  },
}));

vi.mock("@/lib/supabase", () => ({
  deleteInterviewAnswerVideos: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { deleteInterviewAnswerVideos } from "@/lib/supabase";
import {
  sweepExpiredInterviewVideos,
  INTERVIEW_VIDEO_RETENTION_MS,
} from "@/lib/interview-video-retention";

const mockedFindMany = prisma.interviewTurn.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedUpdateMany = prisma.interviewTurn.updateMany as unknown as ReturnType<typeof vi.fn>;
const mockedSessionFindMany = prisma.interviewSession.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedSessionUpdateMany = prisma.interviewSession.updateMany as unknown as ReturnType<typeof vi.fn>;
const mockedDelete = deleteInterviewAnswerVideos as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-11-26T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockedUpdateMany.mockResolvedValue({ count: 0 });
  mockedSessionUpdateMany.mockResolvedValue({ count: 0 });
  // Default: no expired realtime recordings, so the existing per-turn
  // cases below stay about per-turn behaviour only.
  mockedSessionFindMany.mockResolvedValue([]);
  mockedDelete.mockResolvedValue(undefined);
});

describe("sweepExpiredInterviewVideos — nothing to do", () => {
  it("is a no-op when no videos have expired", async () => {
    mockedFindMany.mockResolvedValue([]);
    const result = await sweepExpiredInterviewVideos(NOW);

    expect(result).toEqual({ cleared: 0, clearedSessions: 0, deleted: 0, more: false });
    // Must not call Supabase with an empty list, and must not issue a
    // pointless updateMany against no rows.
    expect(mockedDelete).not.toHaveBeenCalled();
    expect(mockedUpdateMany).not.toHaveBeenCalled();
  });
});

describe("sweepExpiredInterviewVideos — query shape", () => {
  it("only considers turns that still have a stored video", async () => {
    mockedFindMany.mockResolvedValue([]);
    await sweepExpiredInterviewVideos(NOW);

    const where = mockedFindMany.mock.calls[0][0].where;
    expect(where.videoPath).toEqual({ not: null });
  });

  it("ages a finished interview from completedAt and an abandoned one from startedAt", async () => {
    // The second arm matters: completedAt is null forever on an abandoned
    // interview, so without it those would be the one category that never
    // expires — the opposite of what's wanted.
    mockedFindMany.mockResolvedValue([]);
    await sweepExpiredInterviewVideos(NOW);

    const cutoff = new Date(NOW.getTime() - INTERVIEW_VIDEO_RETENTION_MS);
    const or = mockedFindMany.mock.calls[0][0].where.session.OR;

    expect(or).toEqual([
      { completedAt: { lt: cutoff } },
      { completedAt: null, startedAt: { lt: cutoff } },
    ]);
  });

  it("drains oldest-first and takes a bounded bite", async () => {
    mockedFindMany.mockResolvedValue([]);
    await sweepExpiredInterviewVideos(NOW);

    const args = mockedFindMany.mock.calls[0][0];
    expect(args.orderBy).toEqual({ createdAt: "asc" });
    expect(args.take).toBeGreaterThan(0);
    expect(args.take).toBeLessThanOrEqual(500);
  });

  it("uses a retention window longer than any realistic hiring cycle", () => {
    const days = INTERVIEW_VIDEO_RETENTION_MS / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThanOrEqual(90);
    expect(days).toBeLessThanOrEqual(365);
  });
});

describe("sweepExpiredInterviewVideos — deletion", () => {
  const turns = [
    { id: "t1", videoPath: "sess-1/turn-0-aaa.webm" },
    { id: "t2", videoPath: "sess-1/turn-1-bbb.webm" },
  ];

  it("deletes the blobs and clears the pointers", async () => {
    mockedFindMany.mockResolvedValue(turns);
    const result = await sweepExpiredInterviewVideos(NOW);

    expect(mockedDelete).toHaveBeenCalledWith(["sess-1/turn-0-aaa.webm", "sess-1/turn-1-bbb.webm"]);
    expect(mockedUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t1", "t2"] } },
      data: { videoPath: null, videoContentType: null },
    });
    expect(result).toEqual({ cleared: 2, clearedSessions: 0, deleted: 2, more: false });
  });

  it("deletes from storage BEFORE clearing the pointers", async () => {
    // Order is the whole safety property. Clearing first and then failing
    // would orphan the blob in the bucket with nothing pointing at it —
    // unrecoverable without manually listing the bucket, and exactly the
    // leak this function exists to prevent.
    const order: string[] = [];
    mockedFindMany.mockResolvedValue(turns);
    mockedDelete.mockImplementation(async () => {
      order.push("storage");
    });
    mockedUpdateMany.mockImplementation(async () => {
      order.push("db");
      return { count: 2 };
    });

    await sweepExpiredInterviewVideos(NOW);
    expect(order).toEqual(["storage", "db"]);
  });

  it("leaves the pointers intact when storage deletion fails, so the next run retries", async () => {
    mockedFindMany.mockResolvedValue(turns);
    mockedDelete.mockRejectedValue(new Error("supabase down"));

    await expect(sweepExpiredInterviewVideos(NOW)).rejects.toThrow("supabase down");
    expect(mockedUpdateMany).not.toHaveBeenCalled();
  });

  it("never deletes the transcript, scores, or the interview itself", async () => {
    // An expired interview must degrade to "transcript and scores,
    // recordings expired" — not to nothing. Guards against someone later
    // "tidying up" by deleting session/turn rows outright.
    mockedFindMany.mockResolvedValue(turns);
    await sweepExpiredInterviewVideos(NOW);

    const data = mockedUpdateMany.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(["videoContentType", "videoPath"]);
    expect(data).not.toHaveProperty("answerText");
    // Kept deliberately, so the report can say a recording existed and expired.
    expect(data).not.toHaveProperty("videoDurationMs");
    expect(prisma.interviewTurn).not.toHaveProperty("deleteMany");
  });

  it("tolerates a null videoPath slipping through without passing null to storage", async () => {
    mockedFindMany.mockResolvedValue([{ id: "t1", videoPath: null }, { id: "t2", videoPath: "p.webm" }]);
    const result = await sweepExpiredInterviewVideos(NOW);

    expect(mockedDelete).toHaveBeenCalledWith(["p.webm"]);
    expect(result.cleared).toBe(2);
    expect(result.deleted).toBe(1);
  });
});

describe("sweepExpiredInterviewVideos — backlog", () => {
  it("reports more:true when it hit the per-run cap", async () => {
    const take = 200;
    mockedFindMany.mockResolvedValue(
      Array.from({ length: take }, (_, i) => ({ id: `t${i}`, videoPath: `p${i}.webm` }))
    );

    const result = await sweepExpiredInterviewVideos(NOW);
    expect(result.cleared).toBe(take);
    expect(result.more).toBe(true);
  });

  it("reports more:false on a partial batch", async () => {
    mockedFindMany.mockResolvedValue([{ id: "t1", videoPath: "p.webm" }]);
    expect((await sweepExpiredInterviewVideos(NOW)).more).toBe(false);
  });
});

describe("sweepExpiredInterviewVideos — realtime session recordings", () => {
  // Realtime interviews have no per-turn clips: candidate and AI talk
  // continuously, so one recording is stored on the session row. Sweeping
  // only InterviewTurn would leave every realtime recording in the bucket
  // forever — the exact leak this module exists to prevent.

  it("deletes an expired session recording and clears its pointer", async () => {
    mockedFindMany.mockResolvedValue([]);
    mockedSessionFindMany.mockResolvedValue([{ id: "s1", recordingPath: "s1/turn--1-xyz.webm" }]);

    const result = await sweepExpiredInterviewVideos(NOW);

    expect(mockedDelete).toHaveBeenCalledWith(["s1/turn--1-xyz.webm"]);
    expect(mockedSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1"] } },
      data: { recordingPath: null, recordingContentType: null },
    });
    expect(result).toEqual({ cleared: 0, clearedSessions: 1, deleted: 1, more: false });
  });

  it("ages realtime sessions by the same completed-or-started rule", async () => {
    mockedFindMany.mockResolvedValue([]);
    mockedSessionFindMany.mockResolvedValue([]);
    await sweepExpiredInterviewVideos(NOW);

    const cutoff = new Date(NOW.getTime() - INTERVIEW_VIDEO_RETENTION_MS);
    const where = mockedSessionFindMany.mock.calls[0][0].where;
    expect(where.recordingPath).toEqual({ not: null });
    expect(where.OR).toEqual([
      { completedAt: { lt: cutoff } },
      { completedAt: null, startedAt: { lt: cutoff } },
    ]);
  });

  it("keeps recordingDurationMs so the report can say the recording expired", async () => {
    // Same asymmetry as videoDurationMs on the turn-based path: without it
    // an expired recording is indistinguishable from one never captured,
    // which reads as a bug and sends a recruiter chasing nothing.
    mockedFindMany.mockResolvedValue([]);
    mockedSessionFindMany.mockResolvedValue([{ id: "s1", recordingPath: "p.webm" }]);
    await sweepExpiredInterviewVideos(NOW);

    const data = mockedSessionUpdateMany.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(["recordingContentType", "recordingPath"]);
    expect(data).not.toHaveProperty("recordingDurationMs");
    expect(data).not.toHaveProperty("report");
    expect(data).not.toHaveProperty("overallScore");
  });

  it("deletes both kinds in one storage call when both have expired", async () => {
    mockedFindMany.mockResolvedValue([{ id: "t1", videoPath: "turn.webm" }]);
    mockedSessionFindMany.mockResolvedValue([{ id: "s1", recordingPath: "session.webm" }]);

    const result = await sweepExpiredInterviewVideos(NOW);

    expect(mockedDelete).toHaveBeenCalledTimes(1);
    expect(mockedDelete).toHaveBeenCalledWith(["turn.webm", "session.webm"]);
    expect(result).toEqual({ cleared: 1, clearedSessions: 1, deleted: 2, more: false });
  });

  it("does not touch session rows when only turn clips expired", async () => {
    mockedFindMany.mockResolvedValue([{ id: "t1", videoPath: "turn.webm" }]);
    mockedSessionFindMany.mockResolvedValue([]);
    await sweepExpiredInterviewVideos(NOW);
    expect(mockedSessionUpdateMany).not.toHaveBeenCalled();
  });
});
