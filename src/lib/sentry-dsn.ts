// Sentry DSN parsing — used to compute the CSP connect-src origin dynamically
// (see src/proxy.ts) instead of hardcoding an ingest hostname that goes stale
// the moment the DSN changes (project rotation, org migration, etc.). Mirrors
// @sentry/core's own dsnFromString/getBaseApiEndpoint algorithm (checked
// directly against node_modules/@sentry/core/build/cjs/utils/dsn.js) so this
// never disagrees with what the SDK itself considers a valid DSN. No Node/
// Next imports: this is imported from src/proxy.ts, which runs in the Edge
// Runtime.
const DSN_REGEX = /^(?:(\w+):)\/\/(?:(\w+)(?::(\w+)?)?@)((?:\[[:.%\w]+\]|[\w.-]+))(?::(\d+))?\/(.+)/;

export interface ParsedDsn {
  origin: string; // e.g. "https://o123456.ingest.us.sentry.io"
  path: string; // "" normally; a subpath prefix for a reverse-proxied setup
  projectId: string;
}

export function parseDsn(dsn: string | undefined | null): ParsedDsn | null {
  if (!dsn) return null;
  const match = DSN_REGEX.exec(dsn);
  if (!match) return null;

  const [, protocol, , , host, port, lastPath] = match;
  if (protocol !== "http" && protocol !== "https") return null;

  let path = "";
  let projectIdRaw = lastPath;
  const segments = projectIdRaw.split("/");
  if (segments.length > 1) {
    path = segments.slice(0, -1).join("/");
    projectIdRaw = segments[segments.length - 1];
  }

  const projectIdMatch = projectIdRaw.match(/^\d+/);
  const projectId = projectIdMatch ? projectIdMatch[0] : "";
  if (!projectId) return null;

  return { origin: `${protocol}://${host}${port ? `:${port}` : ""}`, path, projectId };
}

/** The origin (scheme+host+port) events for this DSN are ingested at — for CSP allowlisting. */
export function parseDsnOrigin(dsn: string | undefined | null): string | null {
  return parseDsn(dsn)?.origin ?? null;
}
