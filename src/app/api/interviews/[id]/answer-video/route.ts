import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { uploadInterviewAnswerVideo, isStorageConfigured } from "@/lib/supabase";
import { FileValidationError } from "@/lib/file-signature";
import { logError } from "@/lib/error-log";

export const maxDuration = 60;

// POST /api/interviews/[id]/answer-video — multipart form: "video" (the
// recorded clip for one answer), "turnIndex", optional "durationMs".
//
// Separate from /transcribe rather than bolted onto it, for two reasons.
// The transcript is on the critical path — the interview literally cannot
// continue until the answer is transcribed — whereas the video is evidence
// for the company to review later, so a slow or failed video upload must
// never block the next question. And the audio clip sent for transcription
// is a different, much smaller artifact than the video kept for review;
// combining them would mean paying to ship a 30MB video to Groq Whisper.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  // Video is only stored for interviews that an actual company will
  // review: a company-referred candidate (externalCandidateId) or a
  // recruiter-requested screening of a platform user
  // (requestedByRecruiterId). Plain self-practice stays audio-only — the
  // candidate is the only audience for their own practice report, so there
  // is nobody to show a video to and no reason to pay to store one.
  const isReviewedInterview = Boolean(session.externalCandidateId || session.requestedByRecruiterId);
  if (!isReviewedInterview) {
    return NextResponse.json({ error: "Video isn't recorded for practice interviews." }, { status: 403 });
  }

  if (!isStorageConfigured()) {
    // 501, and the client treats this endpoint as best-effort — an
    // interview must still be completable with no storage configured, just
    // without the video evidence.
    return NextResponse.json({ error: "Video storage isn't configured." }, { status: 501 });
  }

  // Looser than the shared interview-turn bucket: one upload per answer
  // plus retries, and a 429 here would discard a recording the candidate
  // can't produce again.
  const { allowed } = await checkRateLimit(`interview-video:${actorRateLimitKey(actor)}`, 40, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many uploads too quickly — please slow down." }, { status: 429 });

  const formData = await request.formData();
  const video = formData.get("video");
  const turnIndexRaw = formData.get("turnIndex");
  const durationRaw = formData.get("durationMs");
  const turnIndex = typeof turnIndexRaw === "string" ? parseInt(turnIndexRaw, 10) : NaN;

  if (!(video instanceof File)) return NextResponse.json({ error: "No video provided." }, { status: 400 });
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });

  const turn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!turn) return NextResponse.json({ error: "That question doesn't exist on this interview." }, { status: 404 });

  // Re-recording an answer is allowed (the panel offers it before the
  // answer is submitted), so the second upload wins. The first blob is
  // deliberately left orphaned in the bucket rather than deleted inline —
  // a delete here would be a second network round-trip on the critical
  // path of a retry, and these are swept by session prefix when the
  // retention job runs.
  try {
    const { path, contentType } = await uploadInterviewAnswerVideo(id, turnIndex, video);

    const durationMs = typeof durationRaw === "string" ? parseInt(durationRaw, 10) : NaN;
    await prisma.interviewTurn.update({
      where: { id: turn.id },
      data: {
        videoPath: path,
        videoContentType: contentType,
        videoDurationMs: Number.isNaN(durationMs) ? null : durationMs,
      },
    });

    return NextResponse.json({ stored: true });
  } catch (err) {
    // A rejected file is the caller's fault and has a real reason worth
    // showing; anything else is infra and gets the generic message. Same
    // split the other upload routes use.
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("Interview answer video upload error:", err);
    logError("api/interviews/answer-video", err);
    return NextResponse.json({ error: "Couldn't save that recording." }, { status: 502 });
  }
}
