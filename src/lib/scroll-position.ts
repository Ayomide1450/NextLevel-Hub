// Pure threshold arithmetic backing `useStickToBottom` (src/hooks/useStickToBottom.ts) — kept
// framework/DOM-free on purpose so it's unit-testable under this project's `environment: "node"`
// Vitest config (no jsdom/testing-library configured here). The hook itself reads the real
// scrollHeight/scrollTop/clientHeight off a DOM element and hands the three numbers to this function.
export function isNearBottom(scrollHeight: number, scrollTop: number, clientHeight: number, thresholdPx: number) {
  return scrollHeight - scrollTop - clientHeight < thresholdPx;
}
