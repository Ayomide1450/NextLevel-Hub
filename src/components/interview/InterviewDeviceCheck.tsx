"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Mic, Sun, UserCheck, ShieldAlert, Loader2, CheckCircle2 } from "lucide-react";
import { unlockAudioPlayback } from "@/lib/audio-unlock";

// Pre-flight device check, shown BEFORE the interview starts — the step
// micro1/Mercor run and we didn't have.
//
// It exists for three reasons, in order of how much they matter:
//   1. A candidate who discovers their mic is muted, their camera is
//      covered, or their room is too dark discovers it DURING a recorded
//      interview they only get one shot at. That's unfair, and the company
//      gets an unusable recording.
//   2. Browsers only reliably grant camera/mic access off a real user
//      gesture, so something has to be clicked before a live session can
//      start. Better that click buys the candidate a working setup than
//      just being a speed bump.
//   3. It sets expectations honestly: stay in frame, look at the camera,
//      find a quiet room — said once, up front, rather than implied by an
//      integrity flag on a report they never see.
//
// Deliberately NOT a gate on anything subjective. Camera and microphone are
// hard requirements because the interview is recorded. Face framing and
// lighting are ADVISORY only — webcams and skin tones vary, lighting
// heuristics are crude, and blocking someone from a job interview over a
// brightness threshold would be indefensible.

type Props = {
  roleTitle?: string | null;
  companyName?: string | null;
  onReady: (stream: MediaStream | null) => void;
};

// Below this the mic is almost certainly muted or the wrong device. Set
// low on purpose — a quiet speaker must still pass.
const MIC_ACTIVE_THRESHOLD = 0.02;
// Crude average-luminance floor. Advisory only; see the note above.
const DARK_FRAME_THRESHOLD = 55;

type FaceDetectorLike = { detect(source: CanvasImageSource): Promise<unknown[]> };
type FaceDetectorCtor = new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorLike;

function getFaceDetector(): FaceDetectorLike | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { FaceDetector?: FaceDetectorCtor }).FaceDetector;
  if (!ctor) return null;
  try {
    return new ctor({ fastMode: true, maxDetectedFaces: 2 });
  } catch {
    return null;
  }
}

export default function InterviewDeviceCheck({ roleTitle, companyName, onReady }: Props) {
  const [permissionError, setPermissionError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micEverActive, setMicEverActive] = useState(false);
  const [faceState, setFaceState] = useState<"unknown" | "none" | "one" | "many">("unknown");
  const [lightingOk, setLightingOk] = useState<boolean | null>(null);
  const [starting, setStarting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectorRef = useRef<FaceDetectorLike | null>(null);
  const frameTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handedOffRef = useRef(false);

  const stopAnalysis = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (frameTimerRef.current) clearInterval(frameTimerRef.current);
    frameTimerRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }, []);

  const teardown = useCallback(
    (releaseDevices = true) => {
      stopAnalysis();
      if (releaseDevices) {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    },
    [stopAnalysis]
  );

  useEffect(() => {
    let cancelled = false;
    const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      queueMicrotask(() => {
        if (!cancelled) {
          setPermissionError(
            "This browser can't access your microphone. Use a current browser over HTTPS and allow microphone access for this site, then reload this page."
          );
        }
      });
      return;
    }

    try {
      mediaDevices
        .getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        })
        .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setCameraOn(stream.getVideoTracks().some((t) => t.readyState === "live"));

        // Live mic meter. This is the single most reassuring thing on the
        // screen — a moving bar proves the right device is selected in a
        // way no amount of copy does.
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            peak = Math.max(peak, Math.abs(data[i] / 128 - 1));
          }
          setMicLevel(peak);
          if (peak > MIC_ACTIVE_THRESHOLD) setMicEverActive(true);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);

        detectorRef.current = getFaceDetector();

        // Frame sampling for face + lighting. Once a second is plenty for
        // an advisory hint and keeps this off the main thread's back.
        frameTimerRef.current = setInterval(async () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.videoWidth === 0) return;

          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const c = canvas.getContext("2d", { willReadFrequently: true });
          if (!c) return;
          c.drawImage(video, 0, 0, canvas.width, canvas.height);

          try {
            const { data: px } = c.getImageData(0, 0, canvas.width, canvas.height);
            let sum = 0;
            // Every 40th pixel — a brightness average doesn't need all of them.
            for (let i = 0; i < px.length; i += 160) {
              sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
            }
            setLightingOk(sum / (px.length / 160) >= DARK_FRAME_THRESHOLD);
          } catch {
            // Canvas read can throw on some privacy configurations — a
            // lighting hint is never worth breaking the check over.
          }

          const detector = detectorRef.current;
          if (!detector) return;
          try {
            const faces = await detector.detect(canvas);
            setFaceState(faces.length === 0 ? "none" : faces.length === 1 ? "one" : "many");
          } catch {
            // Detection failed for this frame only.
          }
        }, 1000);
      })
        .catch(() => {
          if (!cancelled) {
            setPermissionError(
              "We couldn't access your camera and microphone. The microphone is required for your answer; if the camera is the problem, you can continue without it."
            );
          }
        });
    } catch {
      queueMicrotask(() => {
        if (!cancelled) {
          setPermissionError(
            "This browser blocked your microphone or camera. Allow microphone access for this site, then reload this page."
          );
        }
      });
    }

    return () => {
      cancelled = true;
      teardown(!handedOffRef.current);
    };
  }, [teardown]);

  function begin() {
    setStarting(true);
    unlockAudioPlayback();
    handedOffRef.current = true;
    stopAnalysis();
    onReady(streamRef.current);
  }

  if (permissionError) {
    return (
      <div className="bg-white border border-coral/30 rounded-2xl p-7">
        <div className="flex items-start gap-3">
          <ShieldAlert size={20} className="text-coral shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-lg text-ink font-semibold mb-1.5">Camera or microphone isn&apos;t available</h3>
            <p className="text-sm text-ink/70 leading-relaxed mb-4">{permissionError}</p>
            <div className="flex items-center gap-3 flex-wrap">
              <button
                onClick={() => {
                  handedOffRef.current = true;
                  onReady(null);
                }}
                className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl"
              >
                Continue without camera
              </button>
              <button
                onClick={() => window.location.reload()}
                className="font-semibold text-sm text-ink/70 hover:text-ink"
              >
                Reload and try again
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const ready = cameraOn && micEverActive;

  return (
    <div className="bg-white border border-line rounded-2xl p-6">
      <h2 className="font-display text-xl text-ink font-semibold mb-1">Let&apos;s check your setup</h2>
      <p className="text-sm text-ink/60 mb-5">
        {roleTitle && companyName
          ? `Before your ${roleTitle} interview with ${companyName}.`
          : "A quick check before your interview begins."}
      </p>

      <div className="relative rounded-xl overflow-hidden bg-ink/90 aspect-video mb-5">
        <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
        <canvas ref={canvasRef} className="hidden" />
        {!cameraOn && (
          <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm">
            <Loader2 size={15} className="animate-spin mr-2" /> Starting your camera...
          </div>
        )}
      </div>

      <div className="space-y-3 mb-5">
        <CheckRow
          icon={<Camera size={15} />}
          label="Camera"
          ok={cameraOn}
          okText="Working — you should see yourself above"
          pendingText="Waiting for your camera..."
          required
        />

        <div className="flex items-start gap-3">
          <span className={`shrink-0 mt-0.5 ${micEverActive ? "text-sage" : "text-ink/30"}`}>
            <Mic size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Microphone</p>
            <p className="text-xs text-ink/55 mb-1.5">
              {micEverActive ? "Working — we can hear you" : "Say something to test your microphone"}
            </p>
            <div className="h-1.5 bg-ink/8 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${micEverActive ? "bg-sage" : "bg-gold"}`}
                style={{ width: `${Math.min(100, micLevel * 400)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Advisory only — never blocks. Shown once detection has actually
            produced a result, which also means it's silently absent on
            browsers without FaceDetector rather than sitting there
            permanently unhappy. (Keyed off state, not the detector ref —
            reading a ref during render is both a lint error and a real
            source of stale UI.) */}
        {faceState !== "unknown" && (
          <CheckRow
            icon={<UserCheck size={15} />}
            label="Face in frame"
            ok={faceState === "one"}
            okText="You're centred and visible"
            pendingText={
              faceState === "many"
                ? "More than one face is visible — make sure you're alone"
                : "Move so your face is fully in frame"
            }
          />
        )}

        <CheckRow
          icon={<Sun size={15} />}
          label="Lighting"
          ok={lightingOk === true}
          okText="Bright enough"
          pendingText="It looks dark — face a window or turn on a light"
        />
      </div>

      <div className="bg-muted rounded-xl px-4 py-3 mb-5">
        <p className="text-xs text-ink/65 leading-relaxed">
          <strong className="text-ink">During the interview:</strong> look at the camera, stay in frame, and keep
          this tab open. The interviewer speaks to you out loud — you can answer naturally and interrupt at any
          time. Everything is recorded and shared with {companyName ?? "the company"}.
        </p>
      </div>

      <button
        onClick={begin}
        disabled={!ready || starting}
        className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3.5 rounded-xl disabled:opacity-50"
      >
        {starting && <Loader2 size={15} className="animate-spin" />}
        {starting ? "Starting..." : ready ? "I'm ready — begin interview" : "Waiting for camera and microphone"}
      </button>

      {!ready && !permissionError && (
        <p className="text-xs text-ink/45 text-center mt-2.5">
          {cameraOn ? "Say something so we know your microphone works." : "Allow camera and microphone access to continue."}
        </p>
      )}
    </div>
  );
}

function CheckRow({
  icon,
  label,
  ok,
  okText,
  pendingText,
  required,
}: {
  icon: React.ReactNode;
  label: string;
  ok: boolean;
  okText: string;
  pendingText: string;
  required?: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className={`shrink-0 mt-0.5 ${ok ? "text-sage" : "text-ink/30"}`}>{ok ? <CheckCircle2 size={15} /> : icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          {label}
          {required && <span className="text-coral ml-0.5">*</span>}
        </p>
        <p className="text-xs text-ink/55">{ok ? okText : pendingText}</p>
      </div>
    </div>
  );
}
