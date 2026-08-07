"use client";
import { useCallback, useEffect, useRef } from "react";
import { isNearBottom } from "@/lib/scroll-position";

const DEFAULT_THRESHOLD_PX = 100;

/**
 * Keeps a polled/scrollable message list pinned to the bottom on new content, without yanking the
 * user back down if they've deliberately scrolled up to read history — every chat/message surface in
 * this app polls every 3-4s and replaces its message array wholesale, which previously re-fired a
 * bare `scrollIntoView` effect on every tick regardless of where the user had scrolled to. That's the
 * "scrolling up snaps back down" bug this hook fixes, in one place instead of five copies of it.
 *
 * `key` identifies which conversation/thread is showing (channel id, application id, active
 * conversation id, ...) — whenever it changes, the hook resets to "always scroll to bottom", matching
 * the expectation that opening a fresh thread always lands at the newest message regardless of where a
 * previous thread was scrolled. Pass a stable value (e.g. `undefined`) for single-thread surfaces.
 *
 * Wire-up:
 *   const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } =
 *     useStickToBottom(channel.id);
 *
 *   <div ref={containerRef} onScroll={handleScroll} className="overflow-y-auto ...">
 *     ...messages...
 *     <div ref={bottomRef} />
 *   </div>
 *
 *   useEffect(() => { scrollToBottomIfNeeded(); }, [messages, scrollToBottomIfNeeded]);
 *
 *   // Immediately before (no `await` in between) the setState call that appends the CURRENT user's
 *   // own outgoing message/action:
 *   notifyOwnAction();
 *   setMessages((prev) => [...prev, newMessage]);
 */
export function useStickToBottom<T extends HTMLElement = HTMLDivElement>(key: unknown, options?: { thresholdPx?: number }) {
  const threshold = options?.thresholdPx ?? DEFAULT_THRESHOLD_PX;
  const containerRef = useRef<T | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  // Refs, not state — tracking scroll position shouldn't itself trigger a re-render.
  const isNearBottomRef = useRef(true); // assume bottom until an onScroll proves otherwise
  const forceNextScrollRef = useRef(true); // true on mount so the first load always scrolls

  // Ref writes must happen outside render (an inline "if changed, reset" check during render trips
  // react-hooks/refs) — an effect keyed on `key` is the correct place for this reset, and since these
  // refs only gate the *next* scroll call rather than anything rendered, running after paint is fine.
  useEffect(() => {
    isNearBottomRef.current = true;
    forceNextScrollRef.current = true;
  }, [key]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    isNearBottomRef.current = isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight, threshold);
  }, [threshold]);

  // Call this synchronously, with no `await` between it and the setState that appends the user's own
  // message — two synchronous statements can't be interleaved by an in-flight poll's callback, but an
  // `await` in between would let a poll response land in the gap and consume this one-shot flag.
  const notifyOwnAction = useCallback(() => {
    forceNextScrollRef.current = true;
  }, []);

  const scrollToBottomIfNeeded = useCallback((behavior: ScrollBehavior = "smooth") => {
    const shouldScroll = isNearBottomRef.current || forceNextScrollRef.current;
    forceNextScrollRef.current = false;
    if (shouldScroll) bottomRef.current?.scrollIntoView({ behavior });
  }, []);

  return { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded };
}
