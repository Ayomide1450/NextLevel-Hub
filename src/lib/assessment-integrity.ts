// Turns the per-question integrity counters on AssessmentAnswer into a
// short list of human-readable flags for the company's report page.
//
// Deliberately a sibling of interview-integrity.ts rather than an extension
// of it. The governing rule is identical and restated here because it is the
// whole reason this file exists: EVERY ONE OF THESE SIGNALS HAS AN INNOCENT
// EXPLANATION. A notification steals focus. A candidate drafts a long answer
// in a notes app because the textarea feels fragile. A webcam is backlit, so
// no face is "detected". Someone pastes a snippet they wrote themselves.
// None of it is proof of anything, and a candidate can lose a job over it.
//
// So: thresholds are forgiving, wording describes only what was observed and
// never what it implies, and nothing here produces a pass/fail, a score
// adjustment, or a recommendation. The output is "worth a look". There is
// intentionally no `cheated` boolean in this file's return type.
//
// What differs from the interview, and why it isn't the same function:
//
//   - A written test is a PASTE-HEAVY medium in a way a spoken interview is
//     not. A coding answer legitimately involves moving text around, so a
//     single paste cannot carry the weight it does on a spoken answer, and
//     the threshold here is raised accordingly.
//   - There is a timer, so "answered in four seconds" is a signal that does
//     not exist on the interview side at all.
//   - There is a correct answer, so answering a hard question
//     instantly-and-correctly is a different observation from answering it
//     instantly.
//   - There are no per-answer video clips, so there is no VIDEO_MISSING
//     equivalent.
//
// Zero Next/Prisma imports — runs under plain Node in Vitest, same as its
// sibling.

export type AssessmentIntegrityInput = {
  /** 1-based question number, as the candidate saw it. */
  questionNumber: number;
  tabSwitchCount: number;
  pasteCount: number;
  noFaceMs: number;
  multiFaceMs: number;
  faceMonitoringSupported: boolean;
  timeSpentMs: number;
  /** True when the candidate's answer scored full marks on an auto-scored item. */
  answeredCorrectly: boolean | null;
  /** Whether the candidate put anything at all. */
  answered: boolean;
};

export type AssessmentIntegrityFlag = {
  /** Stable key for UI (icon choice, ordering), not shown to the user. */
  kind: "TAB_SWITCH" | "PASTE" | "NO_FACE" | "MULTI_FACE" | "FAST_CORRECT" | "RAN_OUT_OF_TIME";
  /** Observational, past-tense, no inference. Shown verbatim. */
  label: string;
  /** 1-based question numbers this was observed on. */
  questions: number[];
};

export type AssessmentIntegritySummary = {
  flags: AssessmentIntegrityFlag[];
  /**
   * False when NO answer had face monitoring available — the candidate's
   * browser has no FaceDetector (most non-Chromium browsers), or they
   * declined the camera. The UI must say presence wasn't monitored rather
   * than rendering a clean, reassuring empty state: an unmonitored
   * assessment and a clean one are not the same finding.
   */
  faceMonitoringAvailable: boolean;
  /** True only when there is nothing to report AND monitoring was working. */
  clean: boolean;
};

// Higher than the interview's threshold of 3. A timed written test has real
// reasons to leave the page — checking the time, a notification, switching
// to the window the countdown is in on a second monitor — and the test
// itself often spans 30 minutes rather than 15. Five is the point where
// "kept leaving the page" is a fair description.
const TAB_SWITCH_THRESHOLD = 5;

// Unlike the interview, where any paste at all is surfaced, a written test
// legitimately involves moving text: reformatting a code answer, pulling a
// sentence back after deleting it, fixing a typo by cut-and-paste. Flagging
// one paste would flag most candidates on a CODE_WRITE question and make
// the signal worthless — the same reasoning the interview file applies to
// tab switches, applied here to pastes because the medium is different.
const PASTE_THRESHOLD = 3;

// A single paste of a large block is a different observation from three
// small ones, and worth surfacing on its own: it is the shape of an answer
// composed elsewhere and moved in whole.
const LARGE_PASTE_CHAR_THRESHOLD = 400;

const NO_FACE_MS_THRESHOLD = 10_000;
const MULTI_FACE_MS_THRESHOLD = 5_000;

// Reading a question, reading four options, and choosing takes longer than
// this. Under 5 seconds AND correct is the pattern worth a reviewer's
// glance — and it is deliberately only reported when BOTH hold. Fast and
// wrong is someone guessing to save time, which is a candidate managing a
// clock, not a concern. Fast and right, repeatedly, is the observation.
const FAST_ANSWER_MS_THRESHOLD = 5_000;

// One fast-correct answer is a question they happened to know. The flag
// needs a pattern, not an instance.
const FAST_CORRECT_COUNT_THRESHOLD = 3;

function pluralQuestions(questions: number[]): string {
  if (questions.length === 1) return `question ${questions[0]}`;
  const head = questions.slice(0, -1).join(", ");
  return `questions ${head} and ${questions[questions.length - 1]}`;
}

export function summarizeAssessmentIntegrity(
  answers: AssessmentIntegrityInput[],
  context: {
    /** True when the attempt was cut off by the deadline rather than submitted. */
    timedOut?: boolean;
  } = {}
): AssessmentIntegritySummary {
  const faceMonitoringAvailable = answers.some((a) => a.faceMonitoringSupported);
  const flags: AssessmentIntegrityFlag[] = [];

  // Summed across the whole attempt rather than judged per question, for
  // the same reason as the interview: one switch on each of seven questions
  // reads very differently from a total of one, and a per-question
  // threshold misses the pattern entirely when it's spread thinly.
  const tabTotal = answers.reduce((sum, a) => sum + a.tabSwitchCount, 0);
  if (tabTotal >= TAB_SWITCH_THRESHOLD) {
    const questions = answers.filter((a) => a.tabSwitchCount > 0).map((a) => a.questionNumber);
    flags.push({
      kind: "TAB_SWITCH",
      label: `Left this page ${tabTotal} times during the assessment — on ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  const pasteTotal = answers.reduce((sum, a) => sum + a.pasteCount, 0);
  if (pasteTotal >= PASTE_THRESHOLD) {
    const questions = answers.filter((a) => a.pasteCount > 0).map((a) => a.questionNumber);
    flags.push({
      kind: "PASTE",
      label: `Text was pasted into the page ${pasteTotal} times — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  // Face signals are computed ONLY from answers where the browser actually
  // supported detection. Mixing in unsupported answers would read their
  // zeroed counters as "a face was present", quietly turning missing data
  // into a clean result — the single most important line in the interview
  // version of this file, and it matters identically here.
  const monitored = answers.filter((a) => a.faceMonitoringSupported);

  const noFace = monitored.filter((a) => a.noFaceMs >= NO_FACE_MS_THRESHOLD);
  if (noFace.length > 0) {
    const questions = noFace.map((a) => a.questionNumber);
    const worst = Math.max(...noFace.map((a) => a.noFaceMs));
    flags.push({
      kind: "NO_FACE",
      label: `No face was detected in frame for up to ${Math.round(worst / 1000)}s at a time — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  const multiFace = monitored.filter((a) => a.multiFaceMs >= MULTI_FACE_MS_THRESHOLD);
  if (multiFace.length > 0) {
    const questions = multiFace.map((a) => a.questionNumber);
    const worst = Math.max(...multiFace.map((a) => a.multiFaceMs));
    flags.push({
      kind: "MULTI_FACE",
      label: `More than one face was in frame for up to ${Math.round(worst / 1000)}s at a time — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  // Only counts answers where timing was actually recorded: a zero
  // timeSpentMs is an answer the client never reported a duration for, not
  // an answer given in no time at all.
  const fastCorrect = answers.filter(
    (a) =>
      a.answered &&
      a.answeredCorrectly === true &&
      a.timeSpentMs > 0 &&
      a.timeSpentMs < FAST_ANSWER_MS_THRESHOLD
  );
  if (fastCorrect.length >= FAST_CORRECT_COUNT_THRESHOLD) {
    const questions = fastCorrect.map((a) => a.questionNumber);
    flags.push({
      kind: "FAST_CORRECT",
      label: `Answered ${fastCorrect.length} questions correctly in under ${Math.round(
        FAST_ANSWER_MS_THRESHOLD / 1000
      )} seconds each — ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  // Not a suspicion signal at all, and included precisely because it is
  // the opposite: an unfinished test looks like a weak candidate unless the
  // reviewer is told the clock ran out. Without this, the fairest thing
  // that can happen to a candidate — they ran out of time — is
  // indistinguishable from the least fair conclusion about them.
  if (context.timedOut) {
    const unanswered = answers.filter((a) => !a.answered).map((a) => a.questionNumber);
    flags.push({
      kind: "RAN_OUT_OF_TIME",
      label:
        unanswered.length > 0
          ? `The time limit was reached before the candidate submitted — ${pluralQuestions(
              unanswered
            )} went unanswered.`
          : `The time limit was reached before the candidate pressed submit, but every question had an answer saved.`,
      questions: unanswered,
    });
  }

  return {
    flags,
    faceMonitoringAvailable,
    // RAN_OUT_OF_TIME is a flag, so an attempt that merely timed out never
    // reports "clean". That is correct: there is something the reviewer
    // needs to know before reading the score.
    clean: flags.length === 0 && faceMonitoringAvailable,
  };
}

/**
 * Whether a single reported paste is large enough to mention on its own.
 *
 * Exported for the answer-level detail panel rather than folded into the
 * summary above, because the summary speaks about the attempt as a whole and
 * this speaks about one answer. The threshold is a character count, not a
 * judgement: "a 900-character block was pasted into this answer" is an
 * observation, and what it means is the reviewer's call.
 */
export function isLargePaste(pastedChars: number): boolean {
  return pastedChars >= LARGE_PASTE_CHAR_THRESHOLD;
}
