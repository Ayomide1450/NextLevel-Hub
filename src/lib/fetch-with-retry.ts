/**
 * Fetch wrapper that automatically retries on transient failures — network
 * errors, timeouts, and 502/503/504 (the "temporarily unavailable" class of
 * server error, as opposed to a genuine 400/401/404 which retrying won't fix).
 * Uses exponential backoff (300ms, 600ms, 1200ms) so a brief blip gets a real
 * chance to clear before giving up.
 */
export async function fetchWithRetry(
  url: string,
  options?: RequestInit,
  opts?: { retries?: number; onRetry?: (attempt: number) => void }
): Promise<Response> {
  const retries = opts?.retries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);
      // Only retry server-side "temporarily unavailable" statuses — a 404 or
      // 401 retrying won't ever succeed, so don't waste time on those.
      if ([502, 503, 504].includes(res.status) && attempt < retries) {
        opts?.onRetry?.(attempt + 1);
        await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      // A thrown fetch error is a genuine network failure (offline, DNS, etc.)
      lastError = err;
      if (attempt < retries) {
        opts?.onRetry?.(attempt + 1);
        await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed after retries.");
}
