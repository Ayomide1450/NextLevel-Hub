import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { uploadInterviewAnswerVideo, isStorageConfigured } from "@/lib/supabase";
import { FileValidationError } from "@/lib/file-signature";
import { logError } from "@/lib/error-log";

export const maxDuration = 60;

// POST /api/interviews/[id]/recording — multipart: "video", optional "durationMs"
//
// The realtime equivalent of /answer-video. The turn-based path records one
// clip per answer because its Record/Stop buttons give natural boundaries; a
// realtime conversation has none — candidate and AI talk continuously — so
// it uploads ONE recording for the whole session.
//
// Both shapes coexist deliberately. A report renders per-turn clips when it
// has them and the session recording otherwise, so every interview recorded
// before this existed keeps rendering exactly as it did.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  // Deliberately NOT gated on status === "IN_PROGRESS", unlike every other
  // interview write. This upload is the last thing the client does and it
  // races the /complete call that ends the session: a continuous recording
  // can only be finalised once the conversation is over. Rejecting a
  // COMPLETED session here would throw away the recording of every
  // interview that finished normally.
  if (session.status === "ABANDONED") {
    return NextResponse.json({ error: "This interview was abandoned." }, { status: 400 });
  }

  // Same rule as per-answer clips: only interviews a company actually
  // reviews get recorded. Nobody watches a practice session.
  if (!session.externalCandidateId && !session.requestedByRecruiterId) {
    return NextResponse.json({ error: "Recordings aren't kept for practice interviews." }, { status: 403 });
  }

  if (!isStorageConfigured()) {
    // Best-effort by contract — the client ignores this and the interview
    // still completes, just without a recording.
    return NextResponse.json({ error: "Video storage isn't configured." }, { status: 501 });
  }

  const { allowed } = await checkRateLimit(`interview-recording:${actorRateLimitKey(actor)}`, 10, 30 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many uploads too quickly." }, { status: 429 });

  const formData = await request.formData();
  const video = formData.get("video");
  const durationRaw = formData.get("durationMs");

  if (!(video instanceof File)) return NextResponse.json({ error: "No video provided." }, { status: 400 });

  try {
    // Reuses the per-answer uploader (same bucket, same size cap, same
    // magic-byte validation); turnIndex -1 just distinguishes the
    // whole-session file in the storage path.
    const { path, contentType } = await uploadInterviewAnswerVideo(id, -1, video);

    const durationMs = typeof durationRaw === "string" ? parseInt(durationRaw, 10) : NaN;
    await prisma.interviewSession.update({
      where: { id },
      data: {
        recordingPath: path,
        recordingContentType: contentType,
        recordingDurationMs: Number.isNaN(durationMs) ? null : durationMs,
      },
    });

    return NextResponse.json({ stored: true });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("Interview session recording upload error:", err);
    logError("api/interviews/recording", err);
    return NextResponse.json({ error: "Couldn't save that recording." }, { status: 502 });
  }
}
