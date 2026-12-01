"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Client-side integrity monitoring for a timed assessment.
//
// Lifted out of the runner component so the counters and the UI are separable
// and the component stays readable — the same signals VoiceInterviewPanel
// collects for an interview, adapted to a written test.
//
// Two honest caveats, both already recorded in CLAUDE.md for the interview
// and equally true here:
//
//   - This is CLIENT-REPORTED and therefore defeatable by a modified client.
//     Accepted, because none of it is observable server-side without a native
//     proctoring agent. The server takes the MAX against what it already
//     stored, so a later request cannot reset a counter to zero.
//   - Face detection uses the Chromium-only FaceDetector Shape Detection
//     API. When it is absent we report `faceMonitoringSupported: false` so
//     the report says presence wasn't monitored, rather than rendering a
//     clean, reassuring result from missing data.

// The Shape Detection API isn't in TypeScript's DOM lib and isn't
// standardised. Declared minimally rather than pulled in as a dependency,
// and every use sits behind the capability check in getFaceDetector.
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

// Every 2 seconds. Frequent enough that a 10-second absence registers with
// room to spare, infrequent enough not to compete with the candidate's own
// work for the main thread — they are typing code in the same tab.
const FACE_CHECK_INTERVAL_MS = 2_000;

export type IntegrityCounters = {
  tabSwitchCount: number;
  pasteCount: number;
  noFaceMs: number;
  multiFaceMs: number;
  faceMonitoringSupported: boolean;
};

export type AssessmentIntegrity = {
  /** Totals since the attempt started. */
  read: () => IntegrityCounters;
  /** Begins face monitoring against a live video element. No-op without one. */
  startFaceMonitoring: (video: HTMLVideoElement, canvas: HTMLCanvasElement) => void;
  stopFaceMonitoring: () => void;
  /** Whether this browser can do presence monitoring at all. */
  faceMonitoringAvailable: boolean;
};

/**
 * Collects integrity signals for the duration of an attempt.
 *
 * Counters are cumulative across the whole attempt and are attributed to
 * whichever question was on screen when they were read — the runner sends
 * per-question deltas, so the division of a tab switch between questions is
 * approximate by nature. That imprecision is fine and is reflected in the
 * report's wording, which only ever says what was observed and on roughly
 * which questions.
 */
export function useAssessmentIntegrity(active: boolean): AssessmentIntegrity {
  const tabSwitchRef = useRef(0);
  const pasteRef = useRef(0);
  const noFaceMsRef = useRef(0);
  const multiFaceMsRef = useRef(0);

  const detectorRef = useRef<FaceDetectorLike | null>(null);
  const faceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // STATE, not a ref, even though it is written once and never changes.
  //
  // The detector can only be constructed on the client, so this is resolved
  // in an effect — which means the first render always sees "unsupported".
  // Held in a ref, that answer would never reach the UI: the landing page
  // would tell every candidate their browser can't monitor presence, and the
  // camera prompt would never appear even in Chromium. State makes the
  // correction re-render. (A ref here is also what the lint rule against
  // reading refs during render is pointing at.)
  const [faceMonitoringAvailable, setFaceMonitoringAvailable] = useState(false);

  // Resolved once, on mount: constructing a FaceDetector is cheap, but its
  // absence is the thing we report, and that answer cannot change
  // mid-attempt.
  useEffect(() => {
    detectorRef.current = getFaceDetector();
    setFaceMonitoringAvailable(detectorRef.current !== null);
  }, []);

  useEffect(() => {
    if (!active) return;

    const onPaste = () => {
      pasteRef.current += 1;
    };
    // Both blur and visibilitychange, because they catch different things:
    // blur fires on an alt-tab to another window, visibilitychange on a tab
    // switch within the same window. Counting both means a candidate who
    // does one of each registers two, which is correct — and a browser that
    // fires both for a single action over-counts slightly, which is why the
    // threshold in assessment-integrity.ts is forgiving rather than 1.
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
  }, [active]);

  const stopFaceMonitoring = useCallback(() => {
    if (faceTimerRef.current) clearInterval(faceTimerRef.current);
    faceTimerRef.current = null;
  }, []);

  const startFaceMonitoring = useCallback(
    (video: HTMLVideoElement, canvas: HTMLCanvasElement) => {
      const detector = detectorRef.current;
      if (!detector || faceTimerRef.current) return;

      // `busy` guards against overlapping detections: detect() on a large
      // frame can take longer than the interval, and queueing them would
      // both double-count the elapsed time and starve the candidate's tab.
      let busy = false;

      faceTimerRef.current = setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          if (video.videoWidth === 0) return;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          const faces = await detector.detect(canvas);
          if (faces.length === 0) noFaceMsRef.current += FACE_CHECK_INTERVAL_MS;
          else if (faces.length > 1) multiFaceMsRef.current += FACE_CHECK_INTERVAL_MS;
        } catch {
          // This frame only. A failed detection contributes nothing rather
          // than counting as an absence — a decoder hiccup is not an
          // observation about the candidate.
        } finally {
          busy = false;
        }
      }, FACE_CHECK_INTERVAL_MS);
    },
    []
  );

  useEffect(() => stopFaceMonitoring, [stopFaceMonitoring]);

  const read = useCallback(
    (): IntegrityCounters => ({
      tabSwitchCount: tabSwitchRef.current,
      pasteCount: pasteRef.current,
      noFaceMs: noFaceMsRef.current,
      multiFaceMs: multiFaceMsRef.current,
      // Read from the detector itself rather than from state, so a save
      // that fires before React has re-rendered still reports the truth —
      // the server MAXes this to true and never back to false, so the first
      // accurate report wins permanently.
      faceMonitoringSupported: detectorRef.current !== null,
    }),
    []
  );

  return { read, startFaceMonitoring, stopFaceMonitoring, faceMonitoringAvailable };
}

export { FACE_CHECK_INTERVAL_MS };
