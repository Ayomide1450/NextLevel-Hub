import { useEffect, useRef } from "react";

/**
 * Shared polling helper for this app's many setInterval-based "any new
 * data?" loops (chat, tasks, notifications, live chat — see CLAUDE.md's
 * notes on why this app is polling-based rather than realtime). Pauses the
 * interval entirely while the tab is hidden/backgrounded and re-polls once
 * immediately when it becomes visible again, rather than firing on a timer
 * no one can see the result of.
 *
 * Added after a Vercel Fluid Active CPU usage alert (81% of the Hobby
 * plan's included quota) — every admin who leaves a Team Chat/Live Chat/
 * dashboard tab open in a background tab all day was generating continuous
 * serverless invocations for zero visible benefit, 24/7, across every
 * poller in the app. This is the highest-leverage fix: no behavior change
 * at all while a tab is actually being looked at, and skips the vast
 * majority of invocations while it isn't.
 */
export function usePolling(callback: () => void, intervalMs: number, enabled = true): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (!enabled) return;

    let interval: ReturnType<typeof setInterval> | null = null;

    const start = () => {
      if (interval) return;
      interval = setInterval(() => callbackRef.current(), intervalMs);
    };
    const stop = () => {
      if (!interval) return;
      clearInterval(interval);
      interval = null;
    };

    function handleVisibilityChange() {
      if (document.hidden) {
        stop();
      } else {
        callbackRef.current(); // catch up immediately on regaining focus, don't wait for the next tick
        start();
      }
    }

    if (!document.hidden) {
      callbackRef.current(); // match the old immediate-poll-then-interval pattern every call site used
      start();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [intervalMs, enabled]);
}
