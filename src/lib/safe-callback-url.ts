// Middleware and the payment-callback page both hand a `callbackUrl` query
// param back to these login pages so users land where they were headed
// after signing in. That param is fully attacker-controlled (anyone can
// link to /login?callbackUrl=https://evil.com) — router.push()'ing it
// unvalidated is an open redirect. Only ever accept a same-origin path:
// must start with exactly one "/", never "//" (protocol-relative, still
// external) or a scheme.
export function safeCallbackUrl(raw: string | null, fallback: string): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}

const TEAM_INVITE_PATH = /^\/recruiter\/team\/accept\/[a-f0-9]{64}$/;

export function safeTeamInviteCallbackUrl(raw: string | null | undefined): string | null {
  if (!raw || !TEAM_INVITE_PATH.test(raw)) return null;
  return raw;
}
