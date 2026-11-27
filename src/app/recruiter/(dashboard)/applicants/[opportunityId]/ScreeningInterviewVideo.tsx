"use client";
import { useState } from "react";
import { Video } from "lucide-react";

type Turn = {
  turnIndex: number;
  questionText: string;
  videoUrl: string | null;
  videoDurationMs: number | null;
};

type VideoData = {
  status: string;
  role: string;
  company: string;
  recordingUrl: string | null;
  recordingDurationMs: number | null;
  turns: Turn[];
};

export default function ScreeningInterviewVideo({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<VideoData | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/recruiter/interview-sessions/${sessionId}/video`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load the recording.");
      setData(body as VideoData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load the recording.");
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    await load();
  }

  return (
    <div className="bg-white border border-line rounded-xl p-3.5 mb-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wide text-ink/40">
          <Video size={12} className="text-teal" /> Interview video
        </span>
        <button onClick={toggle} disabled={loading} className="text-[11px] font-semibold text-teal hover:text-teal-light disabled:opacity-50">
          {loading ? "Loading..." : open ? "Hide video" : "Watch recording"}
        </button>
      </div>

      {error && <p className="text-[11px] text-coral mt-2">{error}</p>}

      {open && data && (
        <div className="mt-3 space-y-4">
          <p className="text-[10px] text-ink/40">
            Video is the primary record — the transcript is machine-generated and can misread names or technical terms.
          </p>

          {data.recordingUrl && (
            <video src={data.recordingUrl} controls preload="metadata" className="w-full rounded-xl bg-ink/90 aspect-video" />
          )}
          {!data.recordingUrl && data.recordingDurationMs && (
            <p className="text-[11px] text-ink/50 bg-muted rounded-lg px-3 py-2">
              The {Math.round(data.recordingDurationMs / 60000)}-minute recording passed its retention period and was deleted.
            </p>
          )}

          {data.turns.map((turn) => (
            <div key={turn.turnIndex}>
              <p className="font-mono text-[10px] uppercase tracking-wide text-ink/40 mb-1.5">
                Question {turn.turnIndex + 1}
              </p>
              {turn.videoUrl ? (
                <video src={turn.videoUrl} controls preload="metadata" className="w-full rounded-xl bg-ink/90 aspect-video" />
              ) : turn.videoDurationMs ? (
                <p className="text-[11px] text-ink/50 bg-muted rounded-lg px-3 py-2">
                  The {Math.round(turn.videoDurationMs / 1000)}s clip for this answer passed its retention period and was deleted.
                </p>
              ) : !data.recordingUrl && !data.recordingDurationMs ? (
                <p className="text-[11px] text-ink/40 bg-muted rounded-lg px-3 py-2">No video was saved for this answer.</p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
