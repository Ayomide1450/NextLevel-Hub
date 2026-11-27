// Turns the raw per-answer integrity counters on InterviewTurn into a short
// list of human-readable flags for the company's report page.
//
// The governing rule, and the reason this is its own module with its own
// tests rather than inline JSX: every one of these signals has an innocent
// explanation. A notification steals window focus. A webcam drops frames,
// or the room is backlit, so no face is "detected". A family member walks
// behind the candidate. Someone pastes their own notes they wrote
// themselves. None of that is proof of anything, and a candidate can lose
// a job over it.
//
// So: thresholds are deliberately forgiving, wording describes only what
// was observed (never what it implies), and nothing here produces a
// pass/fail, a score adjustment, or a recommendation. The output is "worth
// a look", and the UI must present it that way. There is intentionally no
// `cheated: boolean` in this file's return type.

export type IntegrityTurnInput = {
  turnIndex: number;
  tabSwitchCount: number;
  pasteCount: number;
  noFaceMs: number;
  multiFaceMs: number;
  faceMonitoringSupported: boolean;
  hasVideo?: boolean;
};

export type IntegrityFlag = {
  // Stable key for UI (icon choice, ordering), not shown to the user.
  kind: "TAB_SWITCH" | "PASTE" | "NO_FACE" | "MULTI_FACE" | "VIDEO_MISSING";
  // Observational, past-tense, no inference. Shown verbatim.
  label: string;
  // 1-based question numbers this was observed on, for "during Q3".
  questions: number[];
};

export type IntegritySummary = {
  flags: IntegrityFlag[];
  // False when NO answer in the session had face monitoring available
  // (i.e. the candidate's browser has no FaceDetector support, which is
  // most non-Chromium browsers). The UI must say presence wasn't monitored
  // rather than rendering a clean, reassuring empty state — an unmonitored
  // interview and a clean interview are not the same finding.
  faceMonitoringAvailable: boolean;
  // True when there is genuinely nothing to report AND monitoring was
  // working — the only case where "no concerns" is an honest summary.
  clean: boolean;
};

// A couple of focus changes across a 15-minute interview is ordinary
// computer use (a notification, an accidental trackpad gesture, checking
// the time). Flagging at 1 would flag nearly everyone and make the signal
// worthless.
const TAB_SWITCH_THRESHOLD = 3;

// Short gaps in face detection are overwhelmingly the detector blinking
// out — looking down to think, leaning out of frame, a dropped frame, poor
// lighting — not someone leaving. 10 seconds within a single answer is the
// point where "they weren't on camera" becomes a fair observation.
const NO_FACE_MS_THRESHOLD = 10_000;

// Two faces for a moment is someone walking past. A sustained second face
// is a fair thing for a reviewer to notice.
const MULTI_FACE_MS_THRESHOLD = 5_000;

function pluralQuestions(questions: number[]): string {
  if (questions.length === 1) return `question ${questions[0]}`;
  const head = questions.slice(0, -1).join(", ");
  return `questions ${head} and ${questions[questions.length - 1]}`;
}

export function summarizeIntegrity(turns: IntegrityTurnInput[]): IntegritySummary {
  const faceMonitoringAvailable = turns.some((t) => t.faceMonitoringSupported);

  const flags: IntegrityFlag[] = [];

  // Tab switches are summed across the whole interview rather than judged
  // per answer: the meaningful pattern is "kept leaving the page during
  // this interview", which a per-answer threshold would miss entirely when
  // it's spread thinly (one switch on each of eight questions reads very
  // differently from a total of one).
  const tabTotal = turns.reduce((sum, t) => sum + t.tabSwitchCount, 0);
  if (tabTotal >= TAB_SWITCH_THRESHOLD) {
    const questions = turns.filter((t) => t.tabSwitchCount > 0).map((t) => t.turnIndex + 1);
    flags.push({
      kind: "TAB_SWITCH",
      label: `Left this page ${tabTotal} times during the interview — on ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  // Any paste at all is worth surfacing — unlike focus changes there is no
  // accidental-paste baseline to filter out, and it's the single most
  // direct signal that an answer was composed somewhere else.
  const pasteTurns = turns.filter((t) => t.pasteCount > 0);
  if (pasteTurns.length > 0) {
    const questions = pasteTurns.map((t) => t.turnIndex + 1);
    const pasteTotal = pasteTurns.reduce((sum, t) => sum + t.pasteCount, 0);
    flags.push({
      kind: "PASTE",
      label: `Text was pasted into the page ${pasteTotal} ${pasteTotal === 1 ? "time" : "times"} — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  // The two face signals are only computed from answers where the browser
  // actually supported detection. Mixing in unsupported answers would read
  // their zeroed counters as "a face was present", quietly turning missing
  // data into a clean result.
  const monitored = turns.filter((t) => t.faceMonitoringSupported);

  const noFaceTurns = monitored.filter((t) => t.noFaceMs >= NO_FACE_MS_THRESHOLD);
  if (noFaceTurns.length > 0) {
    const questions = noFaceTurns.map((t) => t.turnIndex + 1);
    const worst = Math.max(...noFaceTurns.map((t) => t.noFaceMs));
    flags.push({
      kind: "NO_FACE",
      label: `No face was detected in frame for up to ${Math.round(worst / 1000)}s at a time — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  const multiFaceTurns = monitored.filter((t) => t.multiFaceMs >= MULTI_FACE_MS_THRESHOLD);
  if (multiFaceTurns.length > 0) {
    const questions = multiFaceTurns.map((t) => t.turnIndex + 1);
    const worst = Math.max(...multiFaceTurns.map((t) => t.multiFaceMs));
    flags.push({
      kind: "MULTI_FACE",
      label: `More than one face was in frame for up to ${Math.round(worst / 1000)}s at a time — during ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  const missingVideoTurns = turns.filter((t) => t.hasVideo === false);
  if (missingVideoTurns.length > 0) {
    const questions = missingVideoTurns.map((t) => t.turnIndex + 1);
    flags.push({
      kind: "VIDEO_MISSING",
      label: `No video recording was saved for ${pluralQuestions(questions)}.`,
      questions,
    });
  }

  return {
    flags,
    faceMonitoringAvailable,
    clean: flags.length === 0 && faceMonitoringAvailable,
  };
}
