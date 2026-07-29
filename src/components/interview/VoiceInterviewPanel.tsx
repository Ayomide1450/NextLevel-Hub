"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { Mic, Square, ShieldAlert, Volume2 } from "lucide-react";

type PanelState = "idle" | "recording" | "transcribing" | "thinking" | "speaking" | "ending";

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

  const speak = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      // No TTS support at all (very old browser) — skip straight to idle so
      // the user can still read the question and record their answer.
      setState("idle");
      return;
    }
    setState("speaking");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    const goIdle = () => setState("idle");
    utterance.onend = goIdle;
    utterance.onerror = goIdle; // a TTS failure must never strand the user in "speaking"
    window.speechSynthesis.cancel(); // clear any queued utterance before speaking the new one
    window.speechSynthesis.speak(utterance);
  }, []);

  // Speak the opening question once, on mount.
  useEffect(() => {
    speak(initialQuestion);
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

    try {
      const formData = new FormData();
      formData.append("audio", blob, "answer.webm");
      formData.append("turnIndex", String(turnIndex));

      const res = await fetch(`/api/interviews/${sessionId}/transcribe`, { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transcription failed.");

      setLastTranscript(data.transcript);
      await askNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong transcribing your answer.");
      setState("idle");
    }
  }

  async function askNext() {
    setState("thinking");
    try {
      const res = await fetch(`/api/interviews/${sessionId}/next`, {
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
      speak(data.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong getting the next question.");
      setState("idle");
    }
  }

  async function completeInterview() {
    setState("ending");
    try {
      const res = await fetch(`/api/interviews/${sessionId}/complete`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't generate your report.");
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong generating your report.");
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

      <p className="font-display text-xl text-ink font-semibold leading-snug mb-6">{question}</p>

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
