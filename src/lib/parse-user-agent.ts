/**
 * Minimal, dependency-free "Browser on OS" label for display purposes only
 * (e.g. the Settings "trusted devices" list) — not meant to be exhaustive or
 * used for any actual browser-capability detection. Order matters: Edge and
 * Opera both contain "Chrome" in their UA string, so they must be checked
 * before the generic Chrome match, same idea for iOS/Android before generic
 * OS matches.
 */
export function describeUserAgent(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown device";

  let browser = "Unknown browser";
  if (/Edg\//.test(userAgent)) browser = "Edge";
  else if (/OPR\//.test(userAgent)) browser = "Opera";
  else if (/Chrome\//.test(userAgent)) browser = "Chrome";
  else if (/Firefox\//.test(userAgent)) browser = "Firefox";
  else if (/Safari\//.test(userAgent)) browser = "Safari";

  let os = "Unknown OS";
  if (/iPhone|iPad|iPod/.test(userAgent)) os = "iOS";
  else if (/Android/.test(userAgent)) os = "Android";
  else if (/Windows/.test(userAgent)) os = "Windows";
  else if (/Mac OS X/.test(userAgent)) os = "macOS";
  else if (/Linux/.test(userAgent)) os = "Linux";

  return `${browser} on ${os}`;
}
