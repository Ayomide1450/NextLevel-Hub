/**
 * Reads a JSON response without exploding when the body isn't JSON.
 *
 * Every route handler in this app returns JSON, including for its own errors —
 * so a non-JSON body never comes from application code. It comes from the
 * platform: a function that hit `maxDuration` and was killed, a cold-start
 * failure, or an edge-level error. Vercel answers those with an HTML page.
 *
 * `await res.json()` on that HTML throws `Unexpected token '<', "<!DOCTYPE "...
 * is not valid JSON`, which is what the recruiter actually saw when a batch of
 * interview invites timed out mid-send. That message is worse than unhelpful:
 * it describes a parser, names no action, and gives no hint that the request
 * may have partly succeeded.
 *
 * `partial` is the important part of the return value. A batch send that timed
 * out has already created and emailed SOME invites — the loop is sequential and
 * each candidate is committed as it goes. Telling the recruiter "it failed"
 * would invite them to send the whole list again and double-invite everyone
 * who did get through. So a non-JSON body is reported as an unknown outcome
 * that must be checked, never as a clean failure.
 */
export type JsonResponseResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; data: null; message: string; partial: boolean };

/** Platform timeouts and gateway errors, where work may already have happened. */
const PARTIAL_STATUSES = new Set([408, 502, 503, 504]);

export async function readJsonResponse<T>(res: Response): Promise<JsonResponseResult<T>> {
  const text = await res.text().catch(() => "");

  try {
    return { ok: true, status: res.status, data: JSON.parse(text) as T };
  } catch {
    // Not JSON, so this is a platform-level failure rather than a route's own
    // error shape. 200-with-HTML is possible too (a killed streaming
    // response), so don't trust res.ok here.
    const partial = PARTIAL_STATUSES.has(res.status) || res.status === 200;
    return {
      ok: false,
      status: res.status,
      data: null,
      message: partial
        ? "The server took too long to answer, so some of this may already have gone through. Refresh before trying again — otherwise you risk doing it twice."
        : `The server returned an unexpected response (${res.status}). Nothing was confirmed.`,
      partial,
    };
  }
}
