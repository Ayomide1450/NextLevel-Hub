"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { Mic, Square, ShieldAlert, Volume2, VideoOff } from "lucide-react";
import { unlockAudioPlayback } from "@/lib/audio-unlock";
import { readApiJson } from "@/lib/api-response";
import ReportIssueButton from "@/components/interview/ReportIssueButton";
import { shortAnswerReason, candidateShortAnswerPrompt } from "@/lib/short-answer";

type PanelState = "idle" | "recording" | "transcribing" | "reviewing" | "thinking" | "speaking" | "ending";
type VideoUploadState = "idle" | "uploading" | "saved" | "failed";
type PendingVideoUpload = { blob: Blob; forTurnIndex: number; durationMs: number; extension: string };

type Props = {
  sessionId: string;
  initialTurnIndex: number;
  initialQuestion: string;
  onCompleted: () => void;
  /**
   * Turns on camera self-view, per-answer video recording, and integrity
   * signals — i.e. the company-referred/screening interview experience.
   *
   * Defaults to false so plain self-practice (/app/interviews/[id]) stays
   * exactly as it was: audio-only, nothing recorded beyond the transcript,
   * no monitoring. There is nobody to show a practice video to, and
   * monitoring someone's private practice would be surveillance with no
   * reader.
   */
  recordVideo?: boolean;
  initialStream?: MediaStream | null;
};

const MAX_RECORDING_MS = 3 * 60 * 1000; // safety net so a forgotten open mic doesn't run forever
// How long completing the interview waits on the final answer's video
// upload before giving up on it. Long enough for a clip on a slow mobile
// connection, short enough that nobody thinks the page has hung.
const FINAL_VIDEO_UPLOAD_GRACE_MS = 20_000;
const FACE_CHECK_INTERVAL_MS = 1000;

// Picks the first MediaRecorder MIME type this browser actually supports —
// Safari's webm support is inconsistent, so this can't be hardcoded.
function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

// Same idea for the video track. Ordered webm-first (Chrome/Firefox) with
// mp4 as the Safari/iOS fallback — these are exactly the two base types
// uploadInterviewAnswerVideo() allowlists and magic-byte checks server-side.
function pickSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

// The Shape Detection API isn't in TypeScript's DOM lib and isn't
// standardised — Chromium-only today. Declared minimally here rather than
// pulled in as a dependency, and every use is behind a capability check:
// `faceMonitoringSupported` is reported to the server as false when this is
// absent, so the report says presence wasn't monitored instead of implying
// a clean result (see interview-integrity.ts).
type FaceDetectorLike = { detect(source: CanvasImageSource): Promise<unknown[]> };
type FaceDetectorCtor = new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorLike;

function getFaceDetector(): FaceDetectorLike | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { FaceDetector?: FaceDetectorCtor }).FaceDetector;
  if (!ctor) return null;
  try {
    return new ctor({ fastMode: true, maxDetectedFaces: 5 });
  } catch {
    return null;
  }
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

export default function VoiceInterviewPanel({
  sessionId,
  initialTurnIndex,
  initialQuestion,
  onCompleted,
  recordVideo = false,
  initialStream = null,
}: Props) {
  const [state, setState] = useState<PanelState>("speaking");
  const [turnIndex, setTurnIndex] = useState(initialTurnIndex);
  const [question, setQuestion] = useState(initialQuestion);
  const [lastTranscript, setLastTranscript] = useState("");
  // How long the recording being reviewed was, so the short-answer warning
  // can quote it. Set on stop, cleared on redo.
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [typedAnswer, setTypedAnswer] = useState("");
  const [typedFallback, setTypedFallback] = useState(false);
  const [typedSaving, setTypedSaving] = useState(false);
  const [error, setError] = useState("");
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [endConfirming, setEndConfirming] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [videoUploadState, setVideoUploadState] = useState<VideoUploadState>("idle");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioBlobRef = useRef<Blob | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Second recorder, fed the full video+audio stream, running alongside the
  // audio-only one above. Two recorders rather than one, because the two
  // artifacts have different jobs: the audio clip goes to Groq Whisper and
  // is on the interview's critical path, while the video is evidence for
  // the company to watch later. Sending one video blob to both would mean
  // paying to ship tens of megabytes to a transcription API, and would hit
  // the transcribe route's audio-only format allowlist.
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<Blob[]>([]);
  const selfViewRef = useRef<HTMLVideoElement | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const speakFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiSpeakTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const videoUploadPromiseRef = useRef<Promise<boolean> | null>(null);
  const videoStopPromiseRef = useRef<Promise<void> | null>(null);
  const resolveVideoStopRef = useRef<(() => void) | null>(null);
  const recordingStartedAtRef = useRef(0);
  const pendingVideoRef = useRef<PendingVideoUpload | null>(null);

  // --- Integrity accumulators, reset after each answer is reported ---
  // Refs, not state: these are incremented from event listeners and timers
  // that must not re-render the interview UI, and a re-render mid-recording
  // would be visible jitter for no reason.
  const tabSwitchRef = useRef(0);
  const pasteRef = useRef(0);
  const noFaceMsRef = useRef(0);
  const multiFaceMsRef = useRef(0);
  const faceDetectorRef = useRef<FaceDetectorLike | null>(null);
  const faceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const faceDetectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isRecordingRef = useRef(false);

  // Plays a browser-synthesized fallback voice — used only when the real
  // AI voice (Groq/Gemini TTS, below) is unconfigured or its requests fail.
  // Kept as a distinct function so speak() below can call it directly
  // instead of duplicating the browser-TTS setup.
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
      if (aiSpeakTimeoutRef.current) clearTimeout(aiSpeakTimeoutRef.current);
      aiSpeakTimeoutRef.current = null;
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
    speakFallbackRef.current = setTimeout(() => finish(true), Math.max(6000, text.length * 90));
  }, []);

  // Plays the question with a real AI voice (Groq Orpheus, with a Gemini
  // fallback, chosen at interview creation) fetched from
  // /api/interviews/[id]/speak, falling back to the browser's built-in
  // speechSynthesis on any failure — unconfigured server, rate limit,
  // network error, or both providers being down. This mirrors the fail-open
  // pattern used throughout this app: a degraded voice, never a stuck or
  // broken interview.
  const speak = useCallback(
    (text: string, forTurnIndex: number) => {
      unlockAudioPlayback();
      setState("speaking");
      setError("");
      setAutoplayBlocked(false);

      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }
      if (speakFallbackRef.current) clearTimeout(speakFallbackRef.current);
      speakFallbackRef.current = null;
      if (aiSpeakTimeoutRef.current) clearTimeout(aiSpeakTimeoutRef.current);
      aiSpeakTimeoutRef.current = null;

      let finished = false;
      const finish = (failed: boolean, blocked = false) => {
        if (finished) return;
        finished = true;
        if (aiSpeakTimeoutRef.current) clearTimeout(aiSpeakTimeoutRef.current);
        aiSpeakTimeoutRef.current = null;
        if (blocked) {
          setState("idle");
          setAutoplayBlocked(true);
          return;
        }
        if (failed) {
          speakBrowser(text);
          return;
        }
        setState("idle");
      };

      fetchWithRetry(`/api/interviews/${sessionId}/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnIndex: forTurnIndex }),
        signal: AbortSignal.timeout(20_000),
      })
        .then(async (res) => {
          if (finished) return;
          if (!res.ok) throw new Error(`speak ${res.status}`);
          const blob = await res.blob();
          if (finished) return;

          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audioElRef.current = audio;
          audio.onended = () => {
            URL.revokeObjectURL(url);
            if (audioElRef.current === audio) audioElRef.current = null;
            finish(false);
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            if (audioElRef.current === audio) audioElRef.current = null;
            finish(true);
          };
          aiSpeakTimeoutRef.current = setTimeout(() => {
            audio.pause();
            finish(true);
          }, Math.max(8000, text.length * 90));
          await audio.play();
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "NotAllowedError") {
            finish(false, true);
            return;
          }
          finish(true);
        });
    },
    [sessionId, speakBrowser]
  );

  // --- Camera: acquired ONCE for the whole interview, not per answer ---
  // The candidate is on camera continuously, including while the AI is
  // asking its question, which is the entire point of a video interview
  // (and what the per-answer getUserMedia the audio-only flow used can't
  // do — it would re-prompt and flash the camera light on every turn).
  useEffect(() => {
    if (!recordVideo) return;

    let cancelled = false;
    let acquired: MediaStream | null = null;

    const attachStream = (stream: MediaStream) => {
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      acquired = stream;
      streamRef.current = stream;
      if (selfViewRef.current) {
        selfViewRef.current.srcObject = stream;
        selfViewRef.current.play().catch(() => {});
      }
      faceDetectorRef.current = getFaceDetector();
      setCameraReady(true);
    };

    // The handed-off stream is only usable if its tracks are still live.
    // React Strict Mode runs this effect twice in dev, and the cleanup
    // between the two runs stops whatever was attached — including a stream
    // this component was given rather than acquired. Re-acquiring on a dead
    // handoff is what keeps that from leaving a black self-view and a
    // silent mic (an ended track still records, it just produces nothing).
    // getUserMedia doesn't re-prompt here: permission was already granted
    // in the device check.
    const handoffIsLive = Boolean(initialStream?.getTracks().some((t) => t.readyState === "live"));

    if (initialStream && handoffIsLive) {
      attachStream(initialStream);
    } else {
      const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
      if (!mediaDevices?.getUserMedia) {
        queueMicrotask(() => {
          if (!cancelled) {
            setCameraError(
              "This browser can't access your camera or microphone. Use a current browser over HTTPS, then reload this page."
            );
          }
        });
        return;
      }
      try {
        mediaDevices
          .getUserMedia({
            audio: true,
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
          })
          .then(attachStream)
          .catch(() => {
            if (cancelled) return;
            setCameraError(
              "We couldn't access your camera and microphone. This interview is recorded, so both need to be on — allow access for this site in your browser, then reload this page."
            );
          });
      } catch {
        queueMicrotask(() => {
          if (!cancelled) {
            setCameraError(
              "This browser blocked camera or microphone access. Allow both for this site, then reload this page."
            );
          }
        });
      }
    }

    return () => {
      cancelled = true;
      acquired?.getTracks().forEach((t) => t.stop());
    };
  }, [recordVideo, initialStream]);

  // --- Integrity listeners, live for the whole interview ---
  // Attached once rather than per recording: a paste or a tab-switch in the
  // gap between questions (while the AI is speaking, say) is exactly as
  // relevant as one mid-answer, and only counted against whichever answer
  // is current. Both are attributed to the turn that's open when they fire.
  useEffect(() => {
    if (!recordVideo) return;

    const onPaste = () => {
      pasteRef.current += 1;
    };
    const onBlur = () => {
      tabSwitchRef.current += 1;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") tabSwitchRef.current += 1;
    };

    document.addEventListener("paste", onPaste);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("paste", onPaste);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [recordVideo]);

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

  // Samples the self-view a frame at a time and accumulates how long zero
  // or multiple faces were visible. Every failure mode here is silent and
  // non-blocking: no detector, a decode error, a dropped frame — none of it
  // may interrupt an interview, and all of it simply means this answer
  // contributes no face data.
  function startFaceMonitoring() {
    const detector = faceDetectorRef.current;
    const video = selfViewRef.current;
    if (!detector || !video) return;

    let busy = false;
    faceTimerRef.current = setInterval(async () => {
      if (busy || !isRecordingRef.current) return;
      busy = true;
      try {
        const canvas = faceDetectCanvasRef.current;
        if (!canvas || video.videoWidth === 0) return;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const faces = await detector.detect(canvas);
        if (faces.length === 0) noFaceMsRef.current += FACE_CHECK_INTERVAL_MS;
        else if (faces.length > 1) multiFaceMsRef.current += FACE_CHECK_INTERVAL_MS;
      } catch {
        // Detection failed for this frame only — contributes nothing.
      } finally {
        busy = false;
      }
    }, FACE_CHECK_INTERVAL_MS);
  }

  function stopFaceMonitoring() {
    if (faceTimerRef.current) clearInterval(faceTimerRef.current);
    faceTimerRef.current = null;
  }

  /**
   * Ships this answer's integrity counters and resets them for the next
   * one. Fire-and-forget and fully swallowed: a failure here must never
   * cost the candidate their answer or block the next question. The
   * consequence of a dropped report is a slightly less complete set of
   * flags on the company's report, which is the right thing to trade away.
   */
  async function reportIntegrity(forTurnIndex: number): Promise<void> {
    const payload = {
      turnIndex: forTurnIndex,
      tabSwitchCount: tabSwitchRef.current,
      pasteCount: pasteRef.current,
      noFaceMs: noFaceMsRef.current,
      multiFaceMs: multiFaceMsRef.current,
      faceMonitoringSupported: faceDetectorRef.current !== null,
    };

    tabSwitchRef.current = 0;
    pasteRef.current = 0;
    noFaceMsRef.current = 0;
    multiFaceMsRef.current = 0;

    try {
      await fetchWithRetry(`/api/interviews/${sessionId}/integrity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      console.error("Integrity report failed for turn", forTurnIndex);
    }
  }

  function uploadPendingVideo(): Promise<boolean> {
    const pending = pendingVideoRef.current;
    if (!pending) return Promise.resolve(false);

    setVideoUploadState("uploading");
    const attempt = (async () => {
      try {
        const formData = new FormData();
        formData.append("video", pending.blob, `answer-${pending.forTurnIndex}.${pending.extension}`);
        formData.append("turnIndex", String(pending.forTurnIndex));
        formData.append("durationMs", String(pending.durationMs));

        const res = await fetchWithRetry(`/api/interviews/${sessionId}/answer-video`, {
          method: "POST",
          body: formData,
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) {
          let message = "Couldn't save that recording.";
          try {
            const data = await readApiJson<{ error?: string }>(res);
            if (typeof data.error === "string") message = data.error;
          } catch {
            console.error("Couldn't save that recording.");
          }
          throw new Error(message);
        }

        setVideoUploadState("saved");
        pendingVideoRef.current = null;
        return true;
      } catch (err) {
        console.error("Answer video upload failed:", err);
        setVideoUploadState("failed");
        return false;
      }
    })();
    videoUploadPromiseRef.current = attempt;
    return attempt;
  }

  async function uploadAnswerVideo(forTurnIndex: number, durationMs: number): Promise<boolean> {
    const chunks = videoChunksRef.current;
    videoChunksRef.current = [];
    if (chunks.length === 0) {
      setVideoUploadState("failed");
      return false;
    }

    const mimeType = videoRecorderRef.current?.mimeType || "video/webm";
    const blob = new Blob(chunks, { type: mimeType });
    const extension = mimeType.includes("mp4") ? "mp4" : "webm";

    pendingVideoRef.current = { blob, forTurnIndex, durationMs, extension };
    return uploadPendingVideo();
  }

  async function startRecording() {
    setError("");
    setVideoUploadState("idle");
    videoUploadPromiseRef.current = null;
    videoStopPromiseRef.current = null;
    resolveVideoStopRef.current = null;
    pendingVideoRef.current = null;
    recordingStartedAtRef.current = Date.now();
    try {
      // With video on, the stream was already acquired once for the whole
      // interview (see the camera effect) — reuse it rather than
      // re-prompting. Audio-only practice keeps its original per-answer
      // acquisition, which is what makes the mic indicator honest there:
      // the mic is live only while actually recording.
      // Re-acquired if the held stream has no live audio track: a stopped
      // or revoked track still feeds MediaRecorder happily and produces an
      // empty blob, which surfaces to the candidate as "couldn't hear
      // anything" with no way to recover.
      let stream = streamRef.current;
      if (stream && !stream.getAudioTracks().some((t) => t.readyState === "live")) {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        stream = null;
      }
      if (!stream) {
        const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
        if (!mediaDevices?.getUserMedia) throw new Error("No media devices available.");
        if (recordVideo) {
          try {
            stream = await mediaDevices.getUserMedia({
              audio: true,
              video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
            });
          } catch {
            stream = await mediaDevices.getUserMedia({ audio: true });
          }
        } else {
          stream = await mediaDevices.getUserMedia({ audio: true });
        }
        streamRef.current = stream;
        // Rebind the self-view: on a re-acquire it's still pointing at the
        // old, now-stopped stream, which renders as a frozen last frame.
        if (recordVideo && selfViewRef.current && stream.getVideoTracks().length > 0) {
          selfViewRef.current.srcObject = stream;
          selfViewRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      }

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      rafRef.current = requestAnimationFrame(drawWaveform);

      // The transcription recorder is fed an audio-ONLY stream built from
      // the shared stream's audio track, so its output stays a plain
      // audio/webm the transcribe route accepts — handing it the full
      // video stream would produce a video container and get rejected.
      const audioTracks = stream.getAudioTracks();
      const audioOnlyStream = recordVideo && audioTracks.length > 0 ? new MediaStream(audioTracks) : stream;

      const mimeType = pickSupportedMimeType();
      const recorder = new MediaRecorder(audioOnlyStream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = handleRecordingStopped;
      mediaRecorderRef.current = recorder;
      recorder.start();

      if (recordVideo) {
        const videoMime = pickSupportedVideoMimeType();
        const videoRecorder = new MediaRecorder(stream, {
          ...(videoMime ? { mimeType: videoMime } : {}),
          // Low on purpose. A talking head doesn't need more, and a
          // candidate on mobile data has to actually finish the upload.
          videoBitsPerSecond: 500_000,
          audioBitsPerSecond: 64_000,
        });
        videoChunksRef.current = [];
        videoRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) videoChunksRef.current.push(e.data);
        };
        videoRecorder.onstop = () => {
          resolveVideoStopRef.current?.();
          resolveVideoStopRef.current = null;
          videoStopPromiseRef.current = null;
        };
        videoRecorderRef.current = videoRecorder;
        videoRecorder.start();

        isRecordingRef.current = true;
        startFaceMonitoring();
      }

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

    if (recordVideo) {
      isRecordingRef.current = false;
      stopFaceMonitoring();
      if (videoRecorderRef.current && videoRecorderRef.current.state !== "inactive") {
        videoStopPromiseRef.current = new Promise<void>((resolve) => {
          resolveVideoStopRef.current = resolve;
        });
        videoRecorderRef.current.stop();
      }
      // The camera stays live between questions — the candidate remains on
      // camera for the whole interview, so the tracks are stopped only on
      // unmount, not here.
    } else {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (maxDurationTimerRef.current) clearTimeout(maxDurationTimerRef.current);
    if (tickTimerRef.current) clearInterval(tickTimerRef.current);
    teardownAudioViz();
  }

  async function submitAudioTranscription(blob: Blob, forTurnIndex: number) {
    audioBlobRef.current = blob;
    setState("transcribing");
    try {
      const mimeType = blob.type || "audio/webm";
      const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : "webm";
      const formData = new FormData();
      formData.append("audio", blob, `answer.${extension}`);
      formData.append("turnIndex", String(forTurnIndex));

      const res = await fetchWithRetry(`/api/interviews/${sessionId}/transcribe`, { method: "POST", body: formData });
      const data = await readApiJson<{ transcript?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || "Transcription failed.");
      if (typeof data.transcript !== "string") throw new Error("Couldn't hear anything in that recording — please try again.");

      setLastTranscript(data.transcript);
      setTypedFallback(false);
      setTypedAnswer("");
      setError("");
      setState("reviewing");
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong transcribing your answer."));
      setTypedFallback(true);
      setState("idle");
    }
  }

  async function handleRecordingStopped() {
    const mimeType = mediaRecorderRef.current?.mimeType || "audio/webm";
    const blob = new Blob(chunksRef.current, { type: mimeType });
    const durationMs = recordingStartedAtRef.current ? Date.now() - recordingStartedAtRef.current : recordingSeconds * 1000;
    setLastDurationMs(durationMs);

    if (recordVideo) {
      const stopped = videoStopPromiseRef.current;
      if (stopped) await stopped;
      videoUploadPromiseRef.current = uploadAnswerVideo(turnIndex, durationMs);
    }

    await submitAudioTranscription(blob, turnIndex);
  }

  function retryTranscription() {
    const blob = audioBlobRef.current;
    if (!blob) return;
    setError("");
    void submitAudioTranscription(blob, turnIndex);
  }

  async function saveTypedAnswer() {
    if (!typedAnswer.trim() || typedSaving) return;
    setTypedSaving(true);
    setError("");
    try {
      const res = await fetchWithRetry(`/api/interviews/${sessionId}/answer-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnIndex, text: typedAnswer.trim() }),
      });
      const data = await readApiJson<{ answerText?: string; error?: string }>(res);
      if (!res.ok || typeof data.answerText !== "string") throw new Error(data.error || "Couldn't save your answer.");
      setLastTranscript(data.answerText);
      // Typed answers have no recording, so the duration test must not fire
      // on them — a short typed answer is a choice, not a fault.
      setLastDurationMs(null);
      setTypedFallback(false);
      setState("reviewing");
    } catch (err) {
      setError(friendlyErrorMessage(err, "Couldn't save your typed answer."));
    } finally {
      setTypedSaving(false);
    }
  }

  function redoAnswer() {
    setError("");
    setLastTranscript("");
    setLastDurationMs(null);
    setTypedAnswer("");
    setTypedFallback(false);
    setVideoUploadState("idle");
    audioBlobRef.current = null;
    videoUploadPromiseRef.current = null;
    pendingVideoRef.current = null;
    setState("idle");
  }

  async function askNext() {
    // Reported here rather than when recording stops, so a re-recorded
    // answer doesn't submit two reports for the same turn. (The route
    // increments rather than overwrites, specifically so a candidate can't
    // erase a flag by re-recording — but there's no reason to double-count
    // the clean case.)
    if (recordVideo) {
      await reportIntegrity(turnIndex);
      const upload = videoUploadPromiseRef.current;
      if (upload) void upload;
    }

    setState("thinking");
    try {
      const res = await fetchWithRetry(`/api/interviews/${sessionId}/next`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnIndex }),
      });
      const data = await readApiJson<{ done: boolean; question?: string; turnIndex?: number; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || "Something went wrong.");

      if (data.done) {
        await completeInterview();
        return;
      }

      if (typeof data.question !== "string" || typeof data.turnIndex !== "number") {
        throw new Error("Something went wrong getting the next question.");
      }
      setTurnIndex(data.turnIndex);
      setQuestion(data.question);
      setLastTranscript("");
      setTypedAnswer("");
      setTypedFallback(false);
      audioBlobRef.current = null;
      speak(data.question, data.turnIndex);
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong getting the next question."));
      setState("idle");
    }
  }

  // Every answer's clip uploads fire-and-forget so it never blocks the next
  // question — but "complete" is the moment the candidate is told they're
  // done and closes the tab, and an in-flight upload dies with the page.
  // So the LAST clip, and only it, is waited on here. Bounded and
  // never-throwing: on a slow connection or a failed upload the interview
  // still completes, and the report already renders "recording didn't
  // save" for that turn rather than claiming one exists.
  async function settlePendingVideoUpload() {
    const upload = videoUploadPromiseRef.current;
    if (!upload) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        upload,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, FINAL_VIDEO_UPLOAD_GRACE_MS);
        }),
      ]);
    } catch {
      // uploadPendingVideo already surfaced the failure in the UI.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function completeInterview() {
    setState("ending");
    if (recordVideo) await settlePendingVideoUpload();
    try {
      const res = await fetchWithRetry(`/api/interviews/${sessionId}/complete`, { method: "POST" });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || "Couldn't generate your report.");
      onCompleted();
    } catch (err) {
      setError(friendlyErrorMessage(err, "Something went wrong generating your report."));
      setState("idle");
    }
  }

  useEffect(() => {
    // Tear down any live mic/camera stream, audio context, face monitoring,
    // and speech synthesis if the user navigates away mid-interview.
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      teardownAudioViz();
      stopFaceMonitoring();
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      audioElRef.current?.pause();
      if (speakFallbackRef.current) clearTimeout(speakFallbackRef.current);
      if (aiSpeakTimeoutRef.current) clearTimeout(aiSpeakTimeoutRef.current);
    };
  }, []);

  const minutes = Math.floor(recordingSeconds / 60);
  const seconds = recordingSeconds % 60;

  // Shared with the recruiter's report flag (src/lib/short-answer.ts) rather
  // than re-implemented, so the warning the candidate saw and the flag the
  // company reads can never disagree about what counts as too short.
  const shortReason =
    state === "reviewing"
      ? shortAnswerReason({ durationMs: lastDurationMs, answerText: lastTranscript })
      : null;
  const shortWarning = shortReason
    ? candidateShortAnswerPrompt(shortReason, lastDurationMs)
    : null;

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

      {recordVideo && cameraError && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-5">
          <VideoOff size={15} className="shrink-0 mt-0.5" />
          <span>Camera unavailable — continuing with audio only. {cameraError}</span>
        </div>
      )}

      {recordVideo && (
        <div className="relative mb-6 rounded-xl overflow-hidden bg-ink/90 aspect-video">
          <video
            ref={selfViewRef}
            autoPlay
            playsInline
            muted /* muted is mandatory, not cosmetic: an unmuted self-view feeds the mic back into the speakers */
            className="w-full h-full object-cover scale-x-[-1]" /* mirrored, like every video-call self-view */
          />
          {/* Offscreen scratch canvas the face detector samples into — never shown. */}
          <canvas ref={faceDetectCanvasRef} className="hidden" />

          {!cameraReady && (
            <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm">
              {cameraError ? "Camera unavailable — audio only" : "Starting your camera..."}
            </div>
          )}

          {state === "recording" && (
            <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-coral text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse2" />
              Recording
            </div>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-3 mb-6">
        <p className="font-display text-xl text-ink font-semibold leading-snug">{question}</p>
        {/* Manual, gesture-backed fallback — auto-playing TTS on page load is
            frequently blocked by browsers (Safari/iOS especially), so this
            is the one reliable way to hear the question. Available whenever
            we're not already mid-speech/mid-recording. */}
        {(state === "idle" || state === "reviewing") && (
          <button
            onClick={() => {
              unlockAudioPlayback();
              speak(question, turnIndex);
            }}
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

      {/* A two-second answer is almost never "I had nothing to say" — it is a
          microphone that was never granted, a Stop hit by accident, or a
          candidate who hadn't realised it was recording. Shown HERE, while
          Re-record is still on screen, because this is the only moment it can
          be fixed: after Submit the answer is what they are scored on.
          A warning, never a block. If they meant it, Submit still works —
          refusing a short answer would trap anyone whose honest answer is
          short, and this is a stranger's job interview, not a form. */}
      {state === "reviewing" && shortWarning && (
        <div className="flex items-start gap-2 text-gold-deep bg-gold/10 border border-gold/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          <span>{shortWarning}</span>
        </div>
      )}

      {recordVideo && videoUploadState !== "idle" && (
        <div className="flex items-center justify-between gap-3 text-xs mb-4">
          <span className={videoUploadState === "failed" ? "text-coral" : "text-ink/50"}>
            {videoUploadState === "uploading" && "Saving video..."}
            {videoUploadState === "saved" && "Video saved."}
            {videoUploadState === "failed" && "Video didn't save — your answer can still be submitted."}
          </span>
          {videoUploadState === "failed" && (
            <button onClick={() => void uploadPendingVideo()} className="font-semibold text-ink/70 hover:text-ink">
              Retry video upload
            </button>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        width={520}
        height={64}
        className={`w-full h-16 rounded-xl bg-ink/5 mb-5 ${state === "recording" ? "" : "opacity-30"}`}
      />

      {/* Autoplay getting blocked isn't an error the candidate caused or can
          read their way out of — it needs one tap. It used to surface as a
          red error banner pointing at the faint tertiary "Play Question"
          link, which is easy to miss when you're sitting in front of a
          webcam waiting for a question that never comes. Prominent primary
          action instead, and the tap itself grants the activation the rest
          of the interview's audio needs. */}
      {autoplayBlocked && (
        <div className="bg-gold/10 border border-gold/40 rounded-xl px-4 py-3.5 mb-4">
          <p className="text-sm text-ink/80 mb-2.5">
            Your browser needs one tap before it will play audio. The question is written above — tap below to
            hear it.
          </p>
          <button
            onClick={() => {
              unlockAudioPlayback();
              setAutoplayBlocked(false);
              speak(question, turnIndex);
            }}
            className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl"
          >
            <Volume2 size={15} /> Play question
          </button>
        </div>
      )}

      {error && !autoplayBlocked && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      {typedFallback && state === "idle" && (
        <div className="bg-muted rounded-xl px-4 py-3 mb-4">
          <p className="text-sm text-ink/70 mb-2">
            Transcription didn&apos;t work. Type your answer below, or retry the audio you just recorded.
          </p>
          <textarea
            value={typedAnswer}
            onChange={(e) => setTypedAnswer(e.target.value)}
            maxLength={8000}
            rows={4}
            placeholder="Type your answer here"
            className="w-full rounded-lg border border-line-2 bg-white px-3 py-2 text-sm text-ink mb-2"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={() => void saveTypedAnswer()}
              disabled={!typedAnswer.trim() || typedSaving}
              className="bg-gold text-ink font-semibold text-sm px-4 py-2 rounded-lg disabled:opacity-50"
            >
              {typedSaving ? "Saving..." : "Use typed answer"}
            </button>
            {audioBlobRef.current && (
              <button onClick={retryTranscription} className="font-semibold text-sm text-ink/70 hover:text-ink">
                Retry transcription
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          {state === "idle" && (
            <button
              onClick={startRecording}
              disabled={recordVideo && !cameraReady && !cameraError}
              className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-50"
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

        {state === "idle" && (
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

      {/* Always reachable, in every state. The states where something is most
          likely to be broken — mid-recording, stuck on "transcribing" — are
          exactly the ones a state-gated button would hide it in. */}
      <div className="mt-5 pt-4 border-t border-line flex justify-center">
        <ReportIssueButton sessionId={sessionId} turnIndex={turnIndex} />
      </div>
    </div>
  );
}
