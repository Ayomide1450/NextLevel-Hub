"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { Mic, Square, ShieldAlert, Volume2 } from "lucide-react";

type PanelState = "idle" | "recording" | "transcribing" | "reviewing" | "thinking" | "speaking" | "ending";

type Props = {
  sessionId: string;
  initialTurnIndex: number;
  initialQuestion: string;
  onCompleted: () => void;
};

const MAX_RECORDING_MS = 3 * 60 * 1000; // safety net so a forgotten open mic doesn't run forever

// Picks the first MediaRecorder MIME type this browser actually supports —
// Safari's webm support is inconsistent, so this can't be hardcoded.
function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

// fetch() throws a plain TypeError specifically when the request itself
// never completed (dropped connection, DNS failure, offline) — distinct
// from the app's own `throw new Error(data.error)` for a real HTTP error
// response, which is already a friendly, server-authored message. Browsers
// each word the network-failure TypeError differently and unhelpfully
// (Chrome: "Failed to fetch", Safari/iOS WebKit: "Load failed", Firefox:
// "NetworkError when attempting to fetch..."), and this component used to
// show that raw text verbatim — confusing on its own, and easy to mistake
// for an audio/recording problem when it's actually just a dropped
// connection (mobile networks, a backgrounded tab mid-upload) at the point
// of uploading the recorded answer.
function friendlyErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof TypeError) {
    return "Your connection dropped before this could finish — check your signal and try again.";
  }
  return err instanceof Error ? err.message : fallback;
}

// One silent retry on a network-level failure (see friendlyErrorMessage
// above) before surfacing anything to the user — most of these are a
// transient mobile-signal blip, not a real outage, and for the transcribe
// call in particular the alternative is making someone re-record a whole
// answer over a hiccup that would have cleared up half a second later.
// Does NOT retry on a real HTTP error response (4xx/5xx) — only on fetch()
// itself throwing, which is the network-never-completed case.
async function fetchWithRetry(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if (!(err instanceof TypeError)) throw err;
    await new Promise((r) => setTimeout(r, 1000));
    return fetch(input, init);
  }
}

export default function VoiceInterviewPanel({ sessionId, initialTurnIndex, initialQuestion, onCompleted }: Props) {
  const [state, setState] = useState<PanelState>("speaking");
  const [turnIndex, setTurnIndex] = useState(initialTurnIndex);
  const [question, setQuestion] = useState(initialQuestion);
  const [lastTranscript, setLastTranscript] = useState("");
  const [error, setError] = useState("");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [endConfirming, setEndConfirming] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const speakFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Plays a browser-synthesized fallback voice — used only when the real
  // AI voice (Groq Orpheus TTS, below) is unconfigured or its request
  // fails. Kept as a distinct function so speakAi() below can call it
  // directly instead of duplicating the browser-TTS setup.
  const speakBrowser = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      // No TTS support at all (very old browser) — skip straight to idle so
      // the user can still read the question and record their answer.
      setState("idle");
      setError("This browser can't read questions aloud — read the question above, then record your answer when ready.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;

    let settled = false;
    const finish = (failed: boolean) => {
      if (settled) return;
      settled = true;
      if (speakFallbackRef.current) clearTimeout(speakFallbackRef.current);
      speakFallbackRef.current = null;
      setState("idle");
      if (failed) {
        setError('Couldn’t play the question aloud — read it above, or tap "Play Question" to try again.');
      }
    };
    utterance.onend = () => finish(false);
    utterance.onerror = () => finish(true); // a TTS failure must never strand the user in "speaking"

    window.speechSynthesis.cancel(); // clear any queued utterance before speaking the new one
    window.speechSynthesis.speak(utterance);

    // Browsers that block speechSynthesis without a real user gesture (most
    // commonly the very first question, which fires from a mount effect
    // rather than a click) sometimes never fire onend OR onerror at all —
    // without this, the user is stuck on "Speaking..." forever with no
    // Record button and no explanation. This guarantees they land back in a
    // usable state within a few seconds either way.
    speakFallbackRef.current = setTimeout(() => finish(true), 6000);
  }, []);

  // Plays the question with a real AI voice (Groq Orpheus TTS, chosen at
  // interview creation) fetched from /api/interviews/[id]/speak, falling
  // back to the browser's built-in speechSynthesis on any failure —
  // unconfigured server, rate limit, network error, or Groq itself being
  // down. This mirrors the fail-open pattern used throughout this app: a
  // degraded voice, never a stuck or broken interview.
  const speak = useCallback(
    (text: string, forTurnIndex: number) => {
      setState("speaking");
      setError("");

      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }

      fetch(`/api/interviews/${sessionId}/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnIndex: forTurnIndex }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`speak ${res.status}`);
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audioElRef.current = audio;
          audio.onended = () => {
            URL.revokeObjectURL(url);
            setState("idle");
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            speakBrowser(text); // real voice failed to play — fall back rather than strand the user
          };
          await audio.play();
        })
        .catch(() => {
          // Covers: TTS not configured (501), rate-limited (429), Groq
          // error (502), or the fetch itself never completing — all
          // degrade to the same free browser-voice fallback.
          speakBrowser(text);
        });
    },
    [sessionId, speakBrowser]
  );

  // Best-effort: speak the opening question on mount. Browsers commonly
  // block the *fallback* browser speechSynthesis here because there's no
  // user gesture behind a mount effect (especially Safari/iOS) — the real
  // AI-voice path plays via a normal <audio> element, which isn't subject
  // to that restriction, so this works reliably even on mount. The "Play
  // Question" button below still exists as a manual retry either way.
  useEffect(() => {
    speak(initialQuestion, initialTurnIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only ever run once, for the opening question
  }, []);

  function drawWaveform() {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(data);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#F0A202"; // gold — matches the app's accent color
    ctx.beginPath();
    const sliceWidth = canvas.width / data.length;
    let x = 0;
    for (let i = 0; i < data.length; i++) {
      const v = data[i] / 128.0;
      const y = (v * canvas.height) / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      x += sliceWidth;
    }
    ctx.stroke();

    rafRef.current = requestAnimationFrame(drawWaveform);
  }

  function teardownAudioViz() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    analyserRef.current = null;
  }

  async function startRecording() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      rafRef.current = requestAnimationFrame(drawWaveform);

      const mimeType = pickSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = handleRecordingStopped;
      mediaRecorderRef.current = recorder;
      recorder.start();

      setState("recording");
      setRecordingSeconds(0);
      tickTimerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
      maxDurationTimerRef.current = setTimeout(() => stopRecording(), MAX_RECORDING_MS);
    } catch {
      setError("Couldn't access your microphone — check your browser's permission for this site and try again.");
      setState("idle");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (maxDurationTimerRef.current) clearTimeout(maxDurationTimerRef.current);
    if (tickTimerRef.current) clearInterval(tickTimerRef.current);
    teardownAudioViz();
  }

  async function handleRecordingStopped() {
    setState("transcribing");
    const mimeType = mediaRecorderRef.current?.mimeType || "audio/webm";
    const blob = new Blob(chunksRef.current, { type: mimeType });
    // Filename extension follows the actual recorded codec instead of being
    // hardcoded to .webm — Safari records audio/mp4, and some multipart/
    // format-sniffing paths trust the filename over the Blob's own type.
    const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : "webm";

    try {
      const formData = new FormData();
      formData.append("audio", blob, `answer.${extension}`);
      formData.append("turnIndex", String(turnIndex));

      const res = await fetchWithRetry(`/api/interviews/${sessionId}/transcribe`, { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transcription failed.");

      // Don't auto-advance — let the user read back what was transcribed
      // and either submit it or re-record before the AI moves on. The
      // transcribe route unconditionally overwrites this turn's answerText,
      // so re-recording the same (still-unanswered-to-the-AI) turn is safe.
      setLastTranscript(data.transcript);
      setState("reviewing");
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong transcribing your answer."));
      setState("idle");
    }
  }

  function redoAnswer() {
    setError("");
    setLastTranscript("");
    setState("idle");
  }

  async function askNext() {
    setState("thinking");
    try {
      const res = await fetchWithRetry(`/api/interviews/${sessionId}/next`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnIndex }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");

      if (data.done) {
        await completeInterview();
        return;
      }

      setTurnIndex(data.turnIndex);
      setQuestion(data.question);
      setLastTranscript("");
      speak(data.question, data.turnIndex);
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong getting the next question."));
      setState("idle");
    }
  }

  async function completeInterview() {
    setState("ending");
    try {
      const res = await fetchWithRetry(`/api/interviews/${sessionId}/complete`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't generate your report.");
      onCompleted();
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong generating your report."));
      setState("idle");
    }
  }

  useEffect(() => {
    // Tear down any live mic stream / audio context / speech synthesis if
    // the user navigates away mid-interview.
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      teardownAudioViz();
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      audioElRef.current?.pause();
    };
  }, []);

  const minutes = Math.floor(recordingSeconds / 60);
  const seconds = recordingSeconds % 60;

  return (
    <div className="bg-white border border-line rounded-2xl p-7">
      <div className="flex items-center justify-between mb-5">
        <span className="font-mono text-xs uppercase tracking-wide text-ink/40">Question {turnIndex + 1}</span>
        {state === "speaking" && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-gold-deep">
            <Volume2 size={13} className="animate-pulse2" /> Speaking...
          </span>
        )}
      </div>

      <div className="flex items-start justify-between gap-3 mb-6">
        <p className="font-display text-xl text-ink font-semibold leading-snug">{question}</p>
        {/* Manual, gesture-backed fallback — auto-playing TTS on page load is
            frequently blocked by browsers (Safari/iOS especially), so this
            is the one reliable way to hear the question. Available whenever
            we're not already mid-speech/mid-recording. */}
        {(state === "idle" || state === "reviewing") && (
          <button
            onClick={() => speak(question, turnIndex)}
            title="Play question aloud"
            className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 hover:text-ink/80 shrink-0 border border-line-2 rounded-lg px-2.5 py-1.5"
          >
            <Volume2 size={13} /> Play Question
          </button>
        )}
      </div>

      {lastTranscript && state !== "idle" && state !== "recording" && (
        <div className="bg-muted rounded-xl px-4 py-3 mb-5 text-sm text-ink/70">
          <span className="font-semibold text-ink/50 text-xs uppercase tracking-wide block mb-1">You said</span>
          {lastTranscript}
        </div>
      )}

      <canvas
        ref={canvasRef}
        width={520}
        height={64}
        className={`w-full h-16 rounded-xl bg-ink/5 mb-5 ${state === "recording" ? "" : "opacity-30"}`}
      />

      {error && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          {state === "idle" && (
            <button
              onClick={startRecording}
              className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl"
            >
              <Mic size={16} /> Record Answer
            </button>
          )}
          {state === "recording" && (
            <button
              onClick={stopRecording}
              className="flex items-center gap-2 bg-coral text-white font-semibold text-sm px-6 py-3 rounded-xl"
            >
              <Square size={14} /> Stop ({minutes}:{seconds.toString().padStart(2, "0")})
            </button>
          )}
          {state === "reviewing" && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={askNext}
                className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl"
              >
                Submit Answer
              </button>
              <button
                onClick={redoAnswer}
                className="flex items-center gap-2 border border-line-2 text-ink font-semibold text-sm px-5 py-3 rounded-xl"
              >
                <Mic size={15} /> Re-record
              </button>
            </div>
          )}
          {(state === "transcribing" || state === "thinking" || state === "ending") && (
            <span className="text-sm text-ink/50 px-2">
              {state === "transcribing" && "Transcribing your answer..."}
              {state === "thinking" && "Thinking of the next question..."}
              {state === "ending" && "Generating your report..."}
            </span>
          )}
          {state === "speaking" && <span className="text-sm text-ink/50 px-2">Listen to the question...</span>}
        </div>

        {(state === "idle" || state === "recording") && (
          <div>
            {endConfirming ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-ink/60">End interview now?</span>
                <button onClick={completeInterview} className="font-semibold text-coral">
                  Yes, end it
                </button>
                <button onClick={() => setEndConfirming(false)} className="text-ink/40">
                  Cancel
                </button>
              </div>
            ) : (
              <button onClick={() => setEndConfirming(true)} className="text-xs font-semibold text-ink/40 hover:text-ink/60">
                End Interview
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
