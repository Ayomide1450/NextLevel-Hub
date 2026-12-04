/**
 * A meeting link the COMPANY supplies for a final interview — Google Meet,
 * Zoom, Teams — used INSTEAD of the built-in video room.
 *
 * ## Why this exists
 *
 * The built-in room (Daily.co, see `src/lib/daily.ts`) is embedded in our own
 * page and needs no account from either side, which is the right default. But
 * it costs money past a free tier whose ceiling is a handful of live rooms,
 * and most interviewers already have a meeting link they use every day. A
 * Google Meet link created from an ordinary free Google account does not
 * expire and has no time limit on a two-person call, which is what a final
 * interview is. So a company that wants to spend nothing can bring its own.
 *
 * ## One link covers every offered time
 *
 * This is the thing that makes the feature small. The recruiter offers several
 * times before knowing which one the candidate will pick, so a per-slot link
 * would have to be created after booking — which would mean OAuth into the
 * interviewer's Google account. It isn't necessary: a Meet/Zoom/Teams room URL
 * is reusable, so the same link works whichever time is chosen. Only the
 * *time* varies, and the candidate's page and emails already carry that.
 *
 * The cost of reusability is that the link is a standing door. That is handled
 * where it matters rather than here: the link is shown only inside the join
 * window (`joinWindowFor`), and never put in an email, so the candidate never
 * holds a credential they could use next week or forward to someone else.
 *
 * ## Any https host, not an allowlist
 *
 * Deliberate. An allowlist of the three big providers would reject Webex,
 * Whereby, Jitsi, a self-hosted room, and whatever replaces them — and the
 * failure would read as "your link is wrong" to someone whose link is fine.
 * The real hazards are narrower than "unknown provider" and are each checked
 * below: a non-https scheme (`javascript:` is the one that matters, since this
 * string ends up in an href), credentials embedded in the URL, and a host that
 * only resolves on the recruiter's own machine. Provider *recognition* is a
 * separate, cosmetic concern — see `meetingProviderLabel`.
 *
 * Framework-free so a plain Node test can pin the rules, same as
 * `final-interview-slots.ts` and `assessment-timer.ts`.
 */

/** Generous, but bounded — real meeting URLs carry tokens and query strings. */
export const MAX_MEETING_URL_LENGTH = 600;

export type MeetingLinkRefusal =
  | "NOT_A_URL"
  | "NOT_HTTPS"
  | "HAS_CREDENTIALS"
  | "LOCAL_HOST"
  | "TOO_LONG";

export type MeetingLinkResult =
  | { ok: true; url: string; provider: string }
  | { ok: false; reason: MeetingLinkRefusal };

/** Shown to the recruiter verbatim, so each one names the fix. */
export const MEETING_LINK_REFUSALS: Record<MeetingLinkRefusal, string> = {
  NOT_A_URL:
    "That doesn't look like a meeting link. Paste the whole thing, starting with https:// — for Google Meet it looks like https://meet.google.com/abc-defg-hij",
  NOT_HTTPS: "A meeting link has to start with https:// — paste the whole link from your browser.",
  HAS_CREDENTIALS:
    "That link has a username or password in it, which won't work for your candidate. Paste the plain meeting link instead.",
  LOCAL_HOST:
    "That link only works on your own computer, so your candidate couldn't open it. Paste the link your meeting app gives you to share.",
  TOO_LONG: `That link is longer than ${MAX_MEETING_URL_LENGTH} characters. Paste just the meeting link, without anything after it.`,
};

/**
 * Hosts that resolve to the recruiter's own machine or their office LAN. We
 * never *fetch* this URL, so this is not an SSRF guard (that's
 * `validate-external-url.ts`) — it catches a link that simply cannot work for
 * the person on the other side, which otherwise surfaces as a candidate
 * staring at a connection error two minutes before their interview.
 */
function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "[::1]" || host === "::1") return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  // Dotless hosts are intranet names ("meetings", "pbx"), never public rooms.
  if (!host.includes(".") && !host.startsWith("[")) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  return false;
}

/**
 * Validates and normalises a pasted meeting link.
 *
 * Returns the URL as the parser serialised it rather than as it was typed, so
 * a stray trailing space or a missing path slash can't produce two spellings
 * of the same room in the database.
 */
export function validateMeetingUrl(raw: unknown): MeetingLinkResult {
  if (typeof raw !== "string") return { ok: false, reason: "NOT_A_URL" };

  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "NOT_A_URL" };
  if (trimmed.length > MAX_MEETING_URL_LENGTH) return { ok: false, reason: "TOO_LONG" };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "NOT_A_URL" };
  }

  // Checked before anything else about the URL: this string is rendered into
  // an href, so `javascript:` and `data:` are the hazard that actually bites.
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: parsed.protocol === "http:" ? "NOT_HTTPS" : "NOT_A_URL" };
  }
  if (parsed.username || parsed.password) return { ok: false, reason: "HAS_CREDENTIALS" };
  if (!parsed.hostname) return { ok: false, reason: "NOT_A_URL" };
  if (isLocalHost(parsed.hostname)) return { ok: false, reason: "LOCAL_HOST" };

  return { ok: true, url: parsed.toString(), provider: meetingProviderLabel(parsed.toString()) };
}

/** Longest-suffix-first, so `teams.microsoft.com` isn't read as Skype etc. */
const PROVIDERS: Array<{ suffix: string; label: string }> = [
  { suffix: "meet.google.com", label: "Google Meet" },
  { suffix: "teams.microsoft.com", label: "Microsoft Teams" },
  { suffix: "teams.live.com", label: "Microsoft Teams" },
  { suffix: "zoom.us", label: "Zoom" },
  { suffix: "zoomgov.com", label: "Zoom" },
  { suffix: "webex.com", label: "Webex" },
  { suffix: "whereby.com", label: "Whereby" },
  { suffix: "meet.jit.si", label: "Jitsi Meet" },
  { suffix: "skype.com", label: "Skype" },
  { suffix: "chime.aws", label: "Amazon Chime" },
  { suffix: "around.co", label: "Around" },
  { suffix: "gather.town", label: "Gather" },
];

/**
 * A human name for the link, used only in copy ("Google Meet opens in a new
 * tab"). Unknown hosts fall back to the generic word rather than to the bare
 * hostname — a candidate does not need to read `eu-01.vc.example.net`, and a
 * wrong-looking label is worse than no label.
 */
export function meetingProviderLabel(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "video call";
  }
  for (const { suffix, label } of PROVIDERS) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return label;
  }
  return "video call";
}

/**
 * Does this provider make the host admit arrivals by hand?
 *
 * Worth saying out loud on the recruiter's side, because it is the one way
 * bringing your own link is materially worse than the built-in room: the
 * candidate clicks Join on time, lands in a waiting room, and sits there
 * invisibly until the interviewer notices. Reported as a plain fact rather
 * than a warning, since for most interviewers it is simply how their normal
 * meetings already work.
 *
 * Conservative — an unknown provider is assumed to have a waiting room,
 * because telling someone to watch for an arrival that never needs admitting
 * costs nothing, and the reverse costs a candidate their interview.
 */
export function hasWaitingRoom(url: string): boolean {
  return meetingProviderLabel(url) !== "Jitsi Meet";
}
