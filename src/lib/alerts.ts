import { sendAlertEmail } from "@/lib/email";

// Throttling state lives in module-level memory, not the DB — simplest thing
// that works for a single long-running Node process (which is how this app
// actually runs, via `npm start`, not per-request serverless cold starts).
// Trade-off, clearly stated: a full process restart resets the throttle, so
// right after a deploy/restart you could get one alert sooner than the
// window suggests. Acceptable — the point is "don't spam every single error
// as a separate email," not perfect cross-restart precision.
const ALERT_THROTTLE_MS = 30 * 60 * 1000; // max one alert email per 30 minutes, per alert key
const lastSentAt = new Map<string, number>();

/**
 * Sends an alert email, but only if one with the same `key` hasn't been sent
 * within the throttle window. Use a stable key per *kind* of alert (e.g.
 * "db-unreachable", "high-error-rate") — not a unique key per event — or
 * every call just sends immediately since nothing ever repeats.
 */
export async function sendThrottledAlert(key: string, subject: string, bodyHtml: string): Promise<boolean> {
  const now = Date.now();
  const last = lastSentAt.get(key);
  if (last && now - last < ALERT_THROTTLE_MS) {
    return false; // suppressed — already alerted recently for this same thing
  }
  lastSentAt.set(key, now);
  await sendAlertEmail(subject, bodyHtml);
  return true;
}
