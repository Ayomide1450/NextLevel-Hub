"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, ShieldAlert, VideoOff, Wifi } from "lucide-react";

// The realtime (conversational) interview surface — Gemini Live.
//
// Unlike VoiceInterviewPanel, there are no Record/Stop buttons: the
// candidate's microphone streams continuously, the model speaks back as
// audio, and either side can interrupt the other. That is the entire point
// of this component; if a button ever appears in the answer loop, something
// has gone wrong.
//
// The browser talks to Google DIRECTLY over a WebSocket. Our server only
// mints a short-lived, config-locked token (see /api/interviews/[id]/
// realtime-token) because a Live session lasts as long as the interview and
// a Vercel function caps at 300s — a server-side relay would die mid-call.
//
// Three things here are load-bearing and easy to break:
//   1. The setup frame must be the FIRST message and must match what the
//      token locked, so it is echoed verbatim from the server. We also wait
//      for setupComplete before sending any audio.
//   2. The connection dies at ~10 minutes regardless of session length, so
//      EVERY real interview reconnects at least once. That is handled with
//      the resumption handle, not treated as an error.
//   3. Audio is raw PCM: 16 kHz mono in, 24 kHz mono out. Not WebM, not
//      Opus — MediaRecorder output is not usable here.

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const MAX_RECONNECT_ATTEMPTS = 5;

type Phase = "starting" | "connecting" | "live" | "reconnecting" | "ending" | "failed";

type Props = {
  sessionId: string;
  roleTitle?: string | null;
  companyName?: string | null;
  onCompleted: () => void;
  /**
   * Called when realtime can't run at all — not configured, rate limited,
   * free-tier concurrency ceiling reached, or the socket never came up.
   * The parent then renders the turn-based interview instead. A candidate
   * must never be told to come back later.
   */
  onUnavailable: (reason: string) => void;
};

/** Raw PCM16 → base64, which is how the Live API wants audio chunks. */
function pcmToBase64(samples: Float32Array): string {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    // Clamp before scaling: values slightly outside [-1, 1] wrap around
    // into loud noise rather than clipping cleanly.
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = "";
  // Chunked: String.fromCharCode(...bytes) blows the call stack on a
  // buffer of any real size.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** base64 PCM16 → Float32, for playback through Web Audio. */
function base64ToPcm(b64: string): Float32Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

// Minimal capture worklet, built at runtime rather than shipped as a file in
// public/ — it keeps this component self-contained and avoids a static asset
// that only one feature uses.
const CAPTURE_WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

export default function RealtimeInterviewRoom({
  sessionId,
  roleTitle,
  companyName,
  onCompleted,
  onUnavailable,
}: Props) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [caption, setCaption] = useState("");
  const [endConfirming, setEndConfirming] = useState(false);

  const selfViewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const resumeHandleRef = useRef<string | null>(null);
  const reconnectsRef = useRef(0);
  const endedRef = useRef(false);
  /** True once the interviewer has been asked to open — see setupComplete. */
  const openedRef = useRef(false);

  const captureCtxRef = useRef<AudioContext | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  // Absolute time (in playback-context seconds) that the last queued chunk
  // finishes. Chunks are scheduled back-to-back against this rather than
  // played on arrival, which is what stops the AI's voice stuttering.
  const playheadRef = useRef(0);
  const playingSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  // Set when recording actually starts, not at render — both because
  // calling Date.now() during render is impure, and because the duration
  // we report should measure the recording, not the component's lifetime.
  const startedAtRef = useRef(0);
  /**
   * Self-reference for reconnection. `connect` schedules another `connect`
   * from inside its own onclose handler, which it cannot name directly
   * without reading the binding before it's initialised.
   */
  const connectRef = useRef<((wsUrl: string, token: string, setup: unknown) => Promise<void>) | null>(null);

  // Transcript accumulation. The Live API streams both sides as partial
  // text, so a "turn" is only complete when the server says turnComplete.
  const turnIndexRef = useRef(0);
  const questionRef = useRef("");
  const answerRef = useRef("");
  const pendingTurnsRef = useRef<{ turnIndex: number; questionText: string; answerText: string | null }[]>([]);

  // Integrity: tab-switch and paste only on this path. Face presence is
  // deliberately not duplicated from VoiceInterviewPanel's Chromium-only
  // FaceDetector — Phase 3 replaces that with a bundled cross-browser model
  // and this path picks it up then. See AI-INTERVIEW-V2-PLAN.md.
  const tabSwitchRef = useRef(0);
  const pasteRef = useRef(0);

  const flushTurns = useCallback(
    (keepalive = false) => {
      const turns = pendingTurnsRef.current;
      if (turns.length === 0) return;
      pendingTurnsRef.current = [];

      fetch(`/api/interviews/${sessionId}/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turns }),
        keepalive,
      }).catch(() => {
        // Transcript persistence is best-effort — losing a turn must never
        // interrupt a live conversation. The recording remains the primary
        // record either way.
      });
    },
    [sessionId]
  );

  const stopPlayback = useCallback(() => {
    for (const src of playingSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already finished — nothing to stop.
      }
    }
    playingSourcesRef.current = [];
    playheadRef.current = 0;
    setAiSpeaking(false);
  }, []);

  const playChunk = useCallback((pcm: Float32Array) => {
    const ctx = playbackCtxRef.current;
    if (!ctx) return;

    const buffer = ctx.createBuffer(1, pcm.length, OUTPUT_SAMPLE_RATE);
    // set() rather than copyToChannel(): TS types copyToChannel as
    // requiring Float32Array<ArrayBuffer>, which a Float32Array built from
    // a generic ArrayBufferLike doesn't satisfy. Writing into the channel's
    // own backing array sidesteps the mismatch and does the same thing.
    buffer.getChannelData(0).set(pcm);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, playheadRef.current);
    source.start(startAt);
    playheadRef.current = startAt + buffer.duration;

    playingSourcesRef.current.push(source);
    source.onended = () => {
      playingSourcesRef.current = playingSourcesRef.current.filter((s) => s !== source);
      if (playingSourcesRef.current.length === 0) setAiSpeaking(false);
    };
    setAiSpeaking(true);
  }, []);

  const handleServerMessage = useCallback(
    (raw: string) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      if ("setupComplete" in msg) {
        setPhase("live");
        reconnectsRef.current = 0;

        // Nudge the interviewer to open. Without this both sides sit in
        // silence waiting for the other: the model only speaks in response
        // to input, and the candidate is expecting to be asked something.
        //
        // Guarded to the first connection only — sending it again after a
        // reconnect would make the interviewer restart with a fresh opening
        // question halfway through, wiping out the thread of the
        // conversation it just resumed.
        if (!openedRef.current) {
          openedRef.current = true;
          wsRef.current?.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: "user", parts: [{ text: "Begin the interview with your first question." }] }],
                turnComplete: true,
              },
            })
          );
        }
        return;
      }

      // The handle to reconnect with. Stored on every update — the server
      // rotates it, and reconnecting with a stale one loses the conversation.
      const resumption = msg.sessionResumptionUpdate as { newHandle?: string; resumable?: boolean } | undefined;
      if (resumption?.newHandle) resumeHandleRef.current = resumption.newHandle;

      const content = msg.serverContent as Record<string, unknown> | undefined;
      if (!content) return;

      // Barge-in: the candidate started talking over the model. Drop every
      // queued chunk immediately — continuing to speak over someone who
      // interrupted you is the single most robotic thing a voice agent does.
      if (content.interrupted) {
        stopPlayback();
        return;
      }

      const modelTurn = content.modelTurn as { parts?: { inlineData?: { data?: string } }[] } | undefined;
      for (const part of modelTurn?.parts ?? []) {
        if (part.inlineData?.data) playChunk(base64ToPcm(part.inlineData.data));
      }

      const outputTx = content.outputTranscription as { text?: string } | undefined;
      if (outputTx?.text) {
        questionRef.current += outputTx.text;
        setCaption(questionRef.current.slice(-240));
      }

      const inputTx = content.inputTranscription as { text?: string } | undefined;
      if (inputTx?.text) answerRef.current += inputTx.text;

      if (content.turnComplete) {
        const questionText = questionRef.current.trim();
        const answerText = answerRef.current.trim();
        if (questionText) {
          pendingTurnsRef.current.push({
            turnIndex: turnIndexRef.current,
            questionText,
            answerText: answerText || null,
          });
          turnIndexRef.current += 1;
          flushTurns();
        }
        questionRef.current = "";
        answerRef.current = "";
      }
    },
    [flushTurns, playChunk, stopPlayback]
  );

  const connect = useCallback(
    async (wsUrl: string, token: string, setup: unknown) => {
      const url = `${wsUrl}?access_token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        // Always first, always an exact echo of what the token locked.
        // Resuming adds the handle so the model keeps the conversation.
        const payload: Record<string, unknown> = { setup: { ...(setup as object) } };
        if (resumeHandleRef.current) {
          (payload.setup as Record<string, unknown>).sessionResumption = { handle: resumeHandleRef.current };
        }
        ws.send(JSON.stringify(payload));
      };

      ws.onmessage = async (event) => {
        // Frames arrive as Blob in browsers, string in some environments.
        const text = typeof event.data === "string" ? event.data : await (event.data as Blob).text();
        handleServerMessage(text);
      };

      ws.onerror = () => {
        // onclose always follows; reconnect logic lives there so it isn't
        // duplicated or run twice.
      };

      ws.onclose = () => {
        if (endedRef.current) return;

        // Expected, not exceptional: the connection dies at ~10 minutes
        // regardless of how long the session is allowed to run.
        if (reconnectsRef.current < MAX_RECONNECT_ATTEMPTS && resumeHandleRef.current) {
          reconnectsRef.current += 1;
          setPhase("reconnecting");
          // Small backoff so a hard failure doesn't spin.
          setTimeout(() => {
            if (!endedRef.current) void connectRef.current?.(wsUrl, token, setup);
          }, 600 * reconnectsRef.current);
          return;
        }

        setPhase("failed");
        setError(
          "The connection to the interviewer dropped and couldn't be restored. Your answers so far have been saved."
        );
      };
    },
    [handleServerMessage]
  );

  // Keeps the self-reference used by onclose pointing at the current
  // closure, so a reconnect never runs a stale one.
  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  const startMicStreaming = useCallback(async (stream: MediaStream) => {
    // Asking for 16 kHz directly lets the browser resample, rather than
    // doing it by hand in JS — the Live API requires exactly this rate.
    const ctx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
    captureCtxRef.current = ctx;

    const blobUrl = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: "application/javascript" }));
    workletUrlRef.current = blobUrl;
    await ctx.audioWorklet.addModule(blobUrl);

    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "pcm-capture");
    node.port.onmessage = (e) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: { data: pcmToBase64(e.data as Float32Array), mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}` },
          },
        })
      );
    };
    source.connect(node);
    // Not connected to destination on purpose — routing the mic to the
    // speakers would feed the candidate's own voice back at them.
  }, []);

  const finish = useCallback(async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    setPhase("ending");

    wsRef.current?.close();
    stopPlayback();
    flushTurns(true);

    // Integrity counters, posted once for the whole conversation. There are
    // no per-answer boundaries on this path, so they attribute to the last
    // completed turn.
    fetch(`/api/interviews/${sessionId}/integrity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        turnIndex: Math.max(0, turnIndexRef.current - 1),
        tabSwitchCount: tabSwitchRef.current,
        pasteCount: pasteRef.current,
        faceMonitoringSupported: false,
      }),
      keepalive: true,
    }).catch(() => {});

    // Stop the recorder and wait for its final chunk before uploading —
    // onstop fires after the last dataavailable, so uploading earlier
    // truncates the recording.
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.stop();
      });

      const chunks = recordedChunksRef.current;
      if (chunks.length > 0) {
        const mimeType = recorder.mimeType || "video/webm";
        const blob = new Blob(chunks, { type: mimeType });
        const form = new FormData();
        form.append("video", blob, `interview.${mimeType.includes("mp4") ? "mp4" : "webm"}`);
        form.append("durationMs", String(Date.now() - startedAtRef.current));
        // Awaited: unlike per-answer clips this is the ONLY recording of the
        // interview, so it's worth the wait before the report is generated.
        await fetch(`/api/interviews/${sessionId}/recording`, { method: "POST", body: form }).catch(() => {});
      }
    }

    streamRef.current?.getTracks().forEach((t) => t.stop());

    try {
      const res = await fetch(`/api/interviews/${sessionId}/complete`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't generate the report.");
      }
      onCompleted();
    } catch (err) {
      setPhase("failed");
      setError(err instanceof Error ? err.message : "Something went wrong finishing your interview.");
    }
  }, [flushTurns, onCompleted, sessionId, stopPlayback]);

  // --- Boot: camera, token, socket. Runs once. ---
  useEffect(() => {
    let cancelled = false;

    (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        });
      } catch {
        if (!cancelled) {
          setCameraError(
            "We couldn't access your camera and microphone. This interview is recorded, so both need to be on — allow access for this site in your browser, then reload this page."
          );
          setPhase("failed");
        }
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (selfViewRef.current) {
        selfViewRef.current.srcObject = stream;
        selfViewRef.current.play().catch(() => {});
      }

      // One continuous recording for the whole conversation — a realtime
      // interview has no per-answer boundaries to slice on.
      try {
        const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 500_000, audioBitsPerSecond: 64_000 });
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorderRef.current = recorder;
        startedAtRef.current = Date.now();
        // Timeslice so chunks land periodically rather than only at stop —
        // if the tab dies mid-interview we still hold most of the video.
        recorder.start(5000);
      } catch {
        // Recording is best-effort; the interview itself must still run.
      }

      setPhase("connecting");

      let payload: {
        realtime?: boolean;
        reason?: string;
        token?: string;
        wsUrl?: string;
        setup?: unknown;
        error?: string;
      };
      try {
        const res = await fetch(`/api/interviews/${sessionId}/realtime-token`, { method: "POST" });
        payload = await res.json();
        if (!res.ok) throw new Error(payload.error || "Couldn't start the interview.");
      } catch {
        if (!cancelled) onUnavailable("TOKEN_FETCH_FAILED");
        return;
      }

      if (cancelled) return;

      if (!payload.realtime || !payload.token || !payload.wsUrl || !payload.setup) {
        // Not configured, rate limited, concurrency ceiling, or Gemini
        // down — all the same to the candidate: they get the turn-based
        // interview instead of an error.
        onUnavailable(payload.reason ?? "UNAVAILABLE");
        return;
      }

      playbackCtxRef.current = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });

      await connect(payload.wsUrl, payload.token, payload.setup);
      if (!cancelled) await startMicStreaming(stream);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boots once for this session
  }, []);

  // Integrity listeners, live for the whole conversation.
  useEffect(() => {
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
  }, []);

  // Teardown on unmount — a live mic, an open socket, and a running audio
  // context all survive navigation otherwise.
  useEffect(() => {
    return () => {
      endedRef.current = true;
      wsRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      captureCtxRef.current?.close().catch(() => {});
      playbackCtxRef.current?.close().catch(() => {});
      if (workletUrlRef.current) URL.revokeObjectURL(workletUrlRef.current);
    };
  }, []);

  if (cameraError) {
    return (
      <div className="bg-white border border-coral/30 rounded-2xl p-7">
        <div className="flex items-start gap-3">
          <VideoOff size={20} className="text-coral shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-lg text-ink font-semibold mb-1.5">Camera and microphone required</h3>
            <p className="text-sm text-ink/70 leading-relaxed mb-4">{cameraError}</p>
            <button
              onClick={() => window.location.reload()}
              className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl"
            >
              Reload and try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6">
      <div className="relative rounded-xl overflow-hidden bg-ink/90 aspect-video mb-5">
        <video ref={selfViewRef} autoPlay playsInline muted className="w-full h-full object-cover scale-x-[-1]" />

        {(phase === "starting" || phase === "connecting") && (
          <div className="absolute inset-0 flex items-center justify-center bg-ink/60">
            <span className="flex items-center gap-2 text-white/85 text-sm">
              <Loader2 size={15} className="animate-spin" />
              {phase === "starting" ? "Starting your camera..." : "Connecting to your interviewer..."}
            </span>
          </div>
        )}

        {phase === "reconnecting" && (
          <div className="absolute inset-0 flex items-center justify-center bg-ink/60">
            <span className="flex items-center gap-2 text-white/85 text-sm">
              <Wifi size={15} className="animate-pulse2" /> Reconnecting — stay on this page
            </span>
          </div>
        )}

        {phase === "live" && (
          <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-coral text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg">
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse2" /> Recording
          </div>
        )}

        {phase === "live" && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center gap-2">
            <span
              className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg ${
                aiSpeaking ? "bg-gold text-ink" : "bg-white/15 text-white/80"
              }`}
            >
              <Mic size={12} /> {aiSpeaking ? "Interviewer speaking" : "Listening"}
            </span>
          </div>
        )}
      </div>

      {phase === "live" && caption && (
        <div className="bg-muted rounded-xl px-4 py-3 mb-5">
          <span className="font-semibold text-ink/45 text-xs uppercase tracking-wide block mb-1">Interviewer</span>
          <p className="text-sm text-ink/80 leading-relaxed">{caption}</p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-ink/60">
          {phase === "live" && "Just talk — the interviewer can hear you, and you can interrupt at any time."}
          {phase === "ending" && "Wrapping up and saving your interview..."}
          {phase === "failed" && "This interview has stopped."}
          {(phase === "starting" || phase === "connecting") &&
            (roleTitle && companyName ? `${roleTitle} · ${companyName}` : "Getting ready...")}
        </p>

        {(phase === "live" || phase === "reconnecting") && (
          <div>
            {endConfirming ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-ink/60">End interview now?</span>
                <button onClick={() => void finish()} className="font-semibold text-coral">
                  Yes, end it
                </button>
                <button onClick={() => setEndConfirming(false)} className="text-ink/40">
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setEndConfirming(true)}
                className="text-xs font-semibold text-ink/40 hover:text-ink/60"
              >
                End Interview
              </button>
            )}
          </div>
        )}

        {phase === "ending" && <Loader2 size={16} className="animate-spin text-ink/40" />}
      </div>
    </div>
  );
}
