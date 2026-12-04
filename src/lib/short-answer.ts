/**
 * Was that answer too short to be an answer?
 *
 * ## Why this exists
 *
 * A real interview on production produced six answers of 2–4 seconds each,
 * transcribing to "I am a", "Okay, okay.", "Yes, yes." The pipeline accepted
 * every one, scored the candidate 10 out of 100, and emailed them. Nothing
 * anywhere said "that answer was two seconds — are you sure?"
 *
 * That session happened to be a test. For a real candidate the same thing
 * almost never means "I had nothing to say": it means the microphone was
 * never granted, or Stop was hit by accident, or they hadn't realised it was
 * recording, or the connection dropped mid-answer. In all four cases the
 * candidate believes they answered, and finds out they didn't when they are
 * rejected.
 *
 * ## The governing rule, same as the integrity modules
 *
 * Every signal has an innocent explanation, and here the innocent explanation
 * is the LIKELY one — so this is a protective signal, not a suspicious one.
 * It is the sibling of `RAN_OUT_OF_TIME` in `assessment-integrity.ts`: without
 * it, the fairest explanation for a near-empty interview is indistinguishable
 * from the least fair conclusion about the person who sat it. A score of 10
 * from a broken microphone and a score of 10 from a weak candidate currently
 * render identically, and one of those is our fault.
 *
 * ## Duration is the signal; transcript length is mostly not
 *
 * Deliberate. "Yes, I led that project" is a short, real answer, and flagging
 * it would train recruiters to ignore the flag. What is not plausible is four
 * seconds of audio. So the test is the clock, plus the one text case that is
 * unambiguous: a blank transcript, which means nothing was heard at all.
 *
 * Framework-free so the candidate's browser, the recruiter's report and a
 * plain Node test all share one rule — the whole point is that the warning
 * the candidate saw and the flag the recruiter reads cannot disagree.
 */

/**
 * Under five seconds of speech is not a considered answer to an interview
 * question. Chosen above the observed 2–4s failures with room to spare, and
 * below any length a real answer occupies.
 */
export const SHORT_ANSWER_MS = 5_000;

export type AnswerLengthInput = {
  /** Recording length. Null when no video was captured (audio-only). */
  durationMs?: number | null;
  /**
   * The transcript, as saved. `undefined`/`null` means the question was never
   * answered, which is NOT judged here — see the function body.
   */
  answerText?: string | null;
};

export type ShortAnswerReason = "NOTHING_HEARD" | "VERY_SHORT";

/**
 * Null when the answer looks normal. Otherwise why it does not.
 *
 * `NOTHING_HEARD` outranks `VERY_SHORT` because it is the more certain
 * finding and needs the blunter wording: an empty transcript is a capture
 * failure whatever the clock said.
 */
export function shortAnswerReason(input: AnswerLengthInput): ShortAnswerReason | null {
  // Absent or null means the question was never answered — the candidate
  // ended the interview early, or a turn was served and not reached. That is
  // a different fact from "we recorded them and heard nothing", and flagging
  // it would fire on every interview that finished early. Missing
  // information is not a finding, the same rule the face signals follow by
  // only ever reading answers where detection was actually supported.
  if (input.answerText === undefined || input.answerText === null) return null;

  // An empty string IS a finding: a transcript was saved and it is blank, so
  // the recording existed and contained nothing we could hear.
  if (!input.answerText.trim()) return "NOTHING_HEARD";

  const duration = input.durationMs;
  if (typeof duration === "number" && duration > 0 && duration < SHORT_ANSWER_MS) {
    return "VERY_SHORT";
  }

  return null;
}

/**
 * What the CANDIDATE is told, in the moment they can still fix it — which is
 * the only moment it is fixable.
 *
 * Phrased as a question about their equipment rather than about their answer.
 * "Your answer was too short" reads as a judgement on what they said and
 * invites them to pad it; "we barely picked up any speech" points at the
 * thing that is actually likely to be wrong.
 */
export function candidateShortAnswerPrompt(
  reason: ShortAnswerReason,
  durationMs?: number | null
): string {
  if (reason === "NOTHING_HEARD") {
    return "We couldn't make out any speech in that recording. Check your microphone is working and that you're not muted, then record it again.";
  }
  const seconds = typeof durationMs === "number" ? Math.max(1, Math.round(durationMs / 1000)) : null;
  return `That recording was only ${seconds ? `${seconds} seconds` : "a few seconds"} long. If you were cut off, or your microphone wasn't picking you up, record it again — this answer is what you'll be scored on.`;
}
