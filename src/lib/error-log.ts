import { prisma } from "@/lib/prisma";
import { sendThrottledAlert } from "@/lib/alerts";
import { analyzeIssue } from "@/lib/ops-ai-analysis";

/**
 * Fire-and-forget error logging for the admin Operations page. Deliberately
 * never throws — if the DB write itself fails (e.g. the DB is down, which is
 * exactly when you'd most want this to not also crash the request), it just
 * logs to console and moves on. Call this from a route's catch block
 * alongside (not instead of) console.error, e.g.:
 *
 *   } catch (err) {
 *     console.error("Resume analysis error:", err);
 *     logError("api/ai/resume", err);
 *     return NextResponse.json({ error: ... }, { status: 502 });
 *   }
 */
export async function logError(source: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack ?? null : null;

  try {
    await prisma.errorLog.create({ data: { source, message, stack } });

    // AI root-cause/fix analysis, same helper the synthetic-check alert and
    // the Operations dashboard use — so "an error happened" alerts carry the
    // same specific, non-guesswork triage instead of just the raw message.
    // analyzeIssue() never throws (returns null if AI isn't configured or the
    // call fails), so this can't turn a logging failure into an alert failure.
    const analysis = await analyzeIssue(
      `Error from source "${source}": ${message}${stack ? `\nStack: ${stack.slice(0, 500)}` : ""}`
    );

    // Throttled per SOURCE, not globally — a shared key here would mean a
    // routine error in one route (e.g. an AI rate limit) could silently
    // suppress the alert for an unrelated, more urgent one (e.g. a payment
    // webhook failing) for up to 30 minutes just because it happened first.
    // Repeats of the SAME source still only alert once per window; a
    // genuinely different problem elsewhere always gets its own email.
    await sendThrottledAlert(
      `new-error:${source}`,
      `New error in ${source}`,
      `<p><strong>${source}</strong>: ${message}</p>
       ${analysis ? `
         <p><strong>AI analysis</strong> (priority: ${analysis.priority}, urgency: ${analysis.urgency}):</p>
         <p>Root cause: ${analysis.rootCause}</p>
         <p>Recommended fix: ${analysis.recommendedFix}</p>
         <p>Likely affects real users: ${analysis.likelyAffectsUsers ? "Yes" : "Probably not"}</p>
       ` : ""}
       <p>Check <a href="${process.env.NEXTAUTH_URL || ""}/admin/ops">/admin/ops</a> for the full log (further errors from this same source in the next 30 minutes are grouped, not sent individually).</p>`
    );
  } catch (loggingErr) {
    console.error("Failed to write to ErrorLog (DB likely unreachable):", loggingErr);

    // If we can't even WRITE to the error log, that's a strong signal the DB
    // itself is down — worth a distinctly urgent, separately-throttled alert
    // since this is more severe than "one feature threw an error."
    await sendThrottledAlert(
      "error-log-write-failed",
      "Error logging itself is failing — database likely unreachable",
      `<p>Attempted to log an error from <strong>${source}</strong> but the write to ErrorLog failed:</p>
       <p>${loggingErr instanceof Error ? loggingErr.message : String(loggingErr)}</p>
       <p>Original error: ${message}</p>
       <p>This usually means the database itself is unreachable (e.g. a paused Supabase project) — check that first.</p>`
    );
  }
}
