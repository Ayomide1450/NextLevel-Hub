"use client";
import { useEffect, useRef, useState } from "react";
import { record } from "rrweb";
import type { eventWithTime } from "@rrweb/types";
import { getStoredConsent, CONSENT_CHANGED_EVENT } from "@/lib/cookie-consent";

// Custom, self-hosted session replay — deliberately NOT always-on. rrweb
// records continuously into a capped in-memory ring buffer that is only
// ever uploaded (to /api/session-replay) when something actually goes
// wrong: an uncaught JS error/rejection, or a rage-click. Most sessions
// never trigger either, so nothing is ever stored for them — this is what
// keeps storage bounded to problem sessions instead of growing forever with
// every visit (see prisma/schema.prisma SessionReplay for the retention
// story). maskAllInputs means no typed field VALUE is ever captured, in any
// input, anywhere — only that a field was interacted with.
const MAX_BUFFER_EVENTS = 3000;
const RAGE_CLICK_WINDOW_MS = 1500;
const RAGE_CLICK_THRESHOLD = 4;

function describeElement(el: EventTarget | null): string {
  if (!(el instanceof HTMLElement)) return "unknown";
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : "";
  const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : "";
  return `${tag}${id}${cls}`;
}

export default function SessionReplayRecorder() {
  // Starts already-true only if a prior visit accepted the cookie banner;
  // otherwise this component does nothing at all until CONSENT_CHANGED_EVENT
  // fires "accepted" — no rrweb recording, no listeners, no requests.
  const [consented, setConsented] = useState(() => getStoredConsent() === "accepted");
  const bufferRef = useRef<eventWithTime[]>([]);
  const sessionLabelRef = useRef<string>(crypto.randomUUID());
  const uploadedRef = useRef(false);
  const startedAtRef = useRef(Date.now());
  const recentClicksRef = useRef<{ target: string; time: number }[]>([]);

  useEffect(() => {
    function onConsentChanged(event: Event) {
      const detail = (event as CustomEvent<"accepted" | "rejected">).detail;
      setConsented(detail === "accepted");
    }
    window.addEventListener(CONSENT_CHANGED_EVENT, onConsentChanged);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onConsentChanged);
  }, []);

  useEffect(() => {
    if (!consented) return;

    function upload(trigger: "ERROR" | "RAGE_CLICK", errorMessage?: string) {
      // Only one capture per pageview — once something's gone wrong and been
      // flagged, re-triggering on the same page doesn't add new information
      // worth a second upload.
      if (uploadedRef.current) return;
      uploadedRef.current = true;

      const events = bufferRef.current;
      if (events.length === 0) return;

      const payload = JSON.stringify({
        sessionLabel: sessionLabelRef.current,
        pageUrl: window.location.href,
        trigger,
        durationMs: Date.now() - startedAtRef.current,
        errorMessage,
        events,
      });

      const blob = new Blob([payload], { type: "application/json" });
      const sent = navigator.sendBeacon?.("/api/session-replay", blob);
      if (!sent) {
        fetch("/api/session-replay", { method: "POST", body: payload, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
      }
    }

    const stopRecording = record({
      emit(event) {
        const buf = bufferRef.current;
        buf.push(event as eventWithTime);
        if (buf.length > MAX_BUFFER_EVENTS) buf.shift();
      },
      maskAllInputs: true,
      // maskAllInputs only covers form control values (input/textarea/select)
      // — it does NOT mask contentEditable regions like the admin panel's
      // rich-text reply editor, which can contain pasted customer PII/dispute
      // details. Mask any contentEditable text content too.
      maskTextSelector: "[contenteditable]",
      checkoutEveryNms: 15000,
    });

    function onError(event: ErrorEvent) {
      upload("ERROR", event.message);
    }
    function onRejection(event: PromiseRejectionEvent) {
      upload("ERROR", String(event.reason));
    }
    function onClick(event: MouseEvent) {
      const target = describeElement(event.target);
      const now = Date.now();
      const clicks = recentClicksRef.current;
      clicks.push({ target, time: now });
      while (clicks.length && now - clicks[0].time > RAGE_CLICK_WINDOW_MS) clicks.shift();

      const sameTargetCount = clicks.filter((c) => c.target === target).length;
      if (sameTargetCount >= RAGE_CLICK_THRESHOLD) {
        recentClicksRef.current = []; // reset so this doesn't immediately re-fire on the next click
        fetch("/api/rage-click", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageUrl: window.location.href, selector: target, clickCount: sameTargetCount }),
          keepalive: true,
        }).catch(() => {});
        upload("RAGE_CLICK");
      }
    }

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("click", onClick, true);

    return () => {
      stopRecording?.();
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("click", onClick, true);
    };
  }, [consented]);

  return null;
}
