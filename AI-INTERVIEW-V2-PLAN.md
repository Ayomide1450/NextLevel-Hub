# AI Interview v2 — closing the gap to micro1 / Mercor

Status: **plan, not built.** Written 2026-11-26. Supersedes nothing — the shipped v1
(see `CLAUDE.md` → "AI Interview") keeps working throughout and is the fallback.

## Why

v1 is **a form you speak into**: Record → Stop → wait for transcription → review text →
Submit → wait → listen. Six interactions per question, and a visible pause between every
one of them.

micro1 and Mercor are **a conversation**: the AI talks, the candidate talks, it hears them
while they're still speaking, interrupts, follows up, sub-second latency, no buttons. That
is not a polish difference. v1's stack cannot produce it — Groq Whisper and Groq Orpheus
are both *batch* APIs (send a finished file, get a finished result), so there is no stream
to converse over.

Ranked gap, worst first:

| Gap | micro1 / Mercor | v1 | Phase |
|---|---|---|---|
| Realtime speech-to-speech | Full-duplex, barge-in, <700ms | Batch, button-driven turns | **1** |
| Resume-aware questions | Parses CV, probes the candidate's actual history | JD only — knows nothing about the person | **2** |
| Proctoring credibility | ID-to-face match, second-device/screen detection, LLM-answer detection | Chromium-only face check, client-reported, defeatable | **3** |
| Interview surface | Looks like a video call | A card with a Record button | 1 (falls out) |
| Live coding | Embedded editor for technical roles | None | Not planned — see below |
| Identity verification | Photo ID checked against face | None; anyone with the link | 3 |

---

## Research findings that shape the design

All verified against Google's own docs on 2026-11-26, not from memory. These three
findings are the reason the architecture below looks the way it does.

**1. Ephemeral tokens exist, so the browser connects straight to Google.**
The Live API mints short-lived tokens server-side for direct client use: ~1 minute to
*start* a session, 30 minutes to *send* on it, `uses: 1`, and lockable to a specific model
and config via `live_connect_constraints`.
→ **This is what makes the whole thing viable on Vercel.** We never hold a 15-minute
WebSocket in a serverless function (default max duration is 300s — a server-side relay
would die mid-interview). Our route just mints a token; the audio never touches our
infrastructure.

**2. Audio+video sessions are capped at 2 minutes. Audio-only at 15.**
Connection lifetime is ~10 minutes regardless of modality.
→ **Do not stream video to the Live API.** A 15-minute interview would need ~8 forced
reconnects and the model only gets 1 FPS anyway. Video stays entirely local: the existing
`MediaRecorder` → per-answer upload, plus local face detection. This keeps proctoring
independent of the conversation, which is better separation regardless of the cap.

**3. `contextWindowCompression` + `sessionResumption` are mandatory, not optional.**
Compression (sliding window) removes the duration cap; resumption survives the ~10-minute
connection reset via `SessionResumptionUpdate` tokens (valid 2h after termination).
→ A 15-minute interview *will* hit at least one reset. Reconnect handling is core
Phase 1 work, not a nice-to-have, and is the most likely source of "it dropped halfway
through" bugs.

**4. Cost: zero. This is a hard project constraint — no funds are to be spent.**
Every Live model is **free of charge on the Gemini API free tier**, which is the tier this
project's existing `GEMINI_API_KEY` is on. Paid rates (~$0.005/min in, ~$0.018/min out,
≈$0.45 per 15-minute interview once session re-billing is counted) are recorded here only
as the ceiling if this ever moves to a paid tier — **nothing in this plan requires paid
usage.**

→ The binding constraint is therefore **rate limits, not money**, and it is a real one:
community tracking puts the Live API free tier at roughly **3 concurrent sessions**
(~1M TPM). Google no longer publishes per-model limits centrally — they are per-project
and visible only at `aistudio.google.com/rate-limit`.

**Check that page before building Phase 1.** Three concurrent sessions is almost certainly
fine for one pilot company, but it means a company that invites 50 candidates who all open
their link the same evening will see collisions. The design consequence is non-negotiable:
**failing to mint a token must fall back to the v1 turn-based interview, never error.** A
candidate must never be told "try again later" because someone else is mid-interview.

Sources: [session limits](https://aistudio.google.com/docs/live-api/session-management) ·
[ephemeral tokens](https://aistudio.google.com/docs/live-api/ephemeral-tokens) ·
[free tier + rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) ·
[paid pricing, for reference only](https://www.developersdigest.tech/voice-agents/gemini-live-api)

---

## Provider: Gemini Live — the only free realtime option already wired up

- **Free on the tier we're already on**, with `GEMINI_API_KEY` already configured and
  already used for embeddings (`gemini-embedding-001`) and as an `ai.ts` fallback. No new
  vendor, no new billing relationship, no new secret to rotate, no spend.
- Native input *and* output transcription, so we get both sides' text without a second STT
  pass.
- **Everything else costs money.** `OPENAI_API_KEY` isn't set and this codebase avoids
  OpenAI deliberately (see `CLAUDE.md`); OpenAI Realtime has no free tier.
  ElevenLabs/Deepgram/LiveKit are all new keys *and* new spend. Under a zero-spend
  constraint they are not candidates.

### The zero-cost fallback ladder

All three rungs are free. Degrade down, never error out.

1. **Gemini Live** (free tier) — true speech-to-speech, barge-in, best feel. Ceiling: ~3
   concurrent sessions.
2. **Browser `SpeechRecognition` + Groq + `speechSynthesis`** — *optional middle rung, not
   in Phase 1.* Streaming STT in the browser (`continuous` + `interimResults`) feeding the
   existing `generateChatReply` on Groq's free tier, spoken back with the browser's own
   voice. **No rate limit and no concurrency ceiling at all**, and it still removes every
   button and every upload from the critical path — Groq's text latency is low enough for
   a ~1s turnaround. Worse voice quality, no true barge-in, and Chromium-only
   (`webkitSpeechRecognition` is flaky on Safari, absent on Firefox).
   **Build this only if concurrency collisions actually materialise** — it's a third code
   path, and v1 already works as a floor.
3. **v1 turn-based** — already shipped and working. The floor.

---

## Phase 1 — Realtime conversation

The one that changes how it feels. Everything else is credibility.

### Architecture

```
Browser                                    Vercel                        Google
   |  POST /api/interviews/[id]/realtime-token  |
   |------------------------------------------->|  authorizeInterviewSession
   |                                            |  build system prompt (JD + CV)
   |                                            |  mint ephemeral token
   |                                            |  (uses:1, config-locked)
   |<-------------- token + config -------------|
   |                                                                        
   |======== WSS, direct, audio in/out ====================================>|
   |                                                                  Gemini Live
   |  POST /api/interviews/[id]/turns  (transcript, batched)  |
   |--------------------------------------------------------->|  persist InterviewTurn
   |  POST /answer-video      (existing, unchanged)           |
   |  POST /integrity         (existing, unchanged)           |
```

### Work

- **`src/lib/realtime-interview.ts`** (new) — builds the Live API session config: system
  prompt (reuses `PROMPT_BUILDERS` from `voice-interview-ai.ts`, so the CUSTOM_FROM_JD
  prompt is shared, not forked), voice, `contextWindowCompression`, `sessionResumption`,
  input/output transcription on. Pure config builder, unit-testable, no network.
- **`POST /api/interviews/[id]/realtime-token`** (new) — `authorizeInterviewSession` →
  mint ephemeral token locked to model + config → return. Rate-limited per actor. Never
  returns the real API key.
- **`POST /api/interviews/[id]/turns`** (new) — persists transcript turns reported by the
  client. Append-only, idempotent on `(sessionId, turnIndex)`.
- **`src/components/interview/RealtimeInterviewRoom.tsx`** (new) — the video-call surface:
  full-bleed self-view, live captions, an audio-level indicator for the AI, mute, and
  "End interview". Owns the WebSocket, PCM capture/playback via AudioWorklet, barge-in,
  and **reconnect-on-reset using the resumption token**.
- **`VoiceInterviewPanel.tsx`** — untouched. Still serves self-practice.
- Feature flag per session so v1 and v2 coexist and we can fall back without a deploy.

### Trust change worth deciding on

Today the **server** transcribes (`/transcribe` → Groq Whisper), so the transcript is
authoritative. In v2 the transcript arrives **from the client**, which means a tampered
client could alter what it claims was said.

Mitigations, in order of cost:
1. The recorded video/audio stays the primary record, and the report already says so
   explicitly. (Free — already true.)
2. Optionally re-transcribe the uploaded answer audio server-side with Whisper and flag
   divergence. (~Cheap, and reuses `/transcribe`'s existing path.)

Recommend shipping (1) and adding (2) in Phase 3 alongside the other integrity work.

### Scope guards

- **Self-practice stays on v1.** Not for cost reasons any more (realtime is free) but for
  the concurrency ceiling: practice sessions must not consume one of ~3 concurrent slots
  that a real company-referred interview needs. Only company-referred and
  recruiter-requested interviews get realtime.
- **Token-mint failure falls back to v1, silently.** Rate limit, concurrency, or Gemini
  being down all take the same path. The candidate gets the button-driven interview, not
  an error — see finding 4.
- This is a **second AI path parallel to `src/lib/ai.ts`**, which is text-in/text-out with
  a Groq→Gemini→OpenRouter→Mistral fallback chain. A realtime audio session does not fit
  that interface. This is a deliberate, documented architectural exception — the first in
  the codebase — and `CLAUDE.md` must say so, or someone will "fix" it later.
- There is **no provider fallback** on this path. If Gemini Live is down, the interview
  falls back to the v1 turn-based flow rather than to another realtime vendor.

---

## Phase 2 — Resume-aware questions

Cheapest big win: the difference between generic role questions and *"you spent two years
at X doing Y — walk me through the hardest part of that."* Roughly a day. No new cost
model.

- Recruiter can attach a CV per candidate on the invite form; candidate can attach one on
  the welcome screen if the recruiter didn't. Optional either way — a missing CV degrades
  to today's JD-only behaviour, never blocks the interview.
- Reuse the **existing resume parsing** rather than writing new extraction.
- Store on `InterviewInvite` (`cvPath`, `cvText`) and copy to `InterviewSession` at
  creation, matching the one-time-set-config convention `jobDescription` already follows.
- Extend `CUSTOM_FROM_JD` to take candidate background, with an explicit instruction not
  to invent history the CV doesn't contain — the same "never invent a fact" rule the crawl
  extraction prompt uses.
- Cap CV text like `MAX_JD_CHARS` does: the system prompt is rebuilt every turn, so an
  unbounded CV multiplies token cost by the question count.

---

## Phase 3 — Proctoring credibility

Makes the integrity flags defensible rather than indicative. **The governing rule from
`src/lib/interview-integrity.ts` holds throughout: flags for a human, never a verdict, and
no `cheated` boolean.** Each item below only adds signal; none may auto-reject.

- **Cross-browser face detection** — replace the Chromium-only `FaceDetector` with a
  bundled vision model (MediaPipe Face Detection, WASM). Removes the "presence wasn't
  monitored" hole on Safari/Firefox, which today is most non-Chromium candidates.
- **ID-to-face match** — optional per-role. Candidate photographs an ID at the start; one
  comparison against a frame. Needs a privacy decision: ID images are sensitive, retention
  must be *shorter* than the 180-day video window, and some jurisdictions restrict this.
  **Do not build before confirming the company actually wants it.**
- **Second-device / screen-share signals** — `getDisplayMedia` detection, focus-loss
  patterns, and timing analysis (an answer that arrives suspiciously fluently after a long
  silence).
- **LLM-answer likelihood** — flag answers whose phrasing reads as model-generated. Must
  be worded as an observation, not an accusation; false positives here are career-damaging.
- **Transcript verification** — mitigation (2) from Phase 1.

---

## Explicitly not planned

- **Live coding environment.** Real scope (sandboxed execution, language runtimes, an
  editor), and only matters for engineering roles. Worth its own milestone if and when a
  customer needs it — not bundled in here.
- **Telephony / phone interviews.**
- **Multi-interviewer panels.**

## Zero-spend confirmation

Nothing in any phase requires paid usage:

| Phase | What it uses | Cost |
|---|---|---|
| 1 — Realtime | Gemini Live free tier (key already set) | **£0** |
| 2 — Resume-aware | Existing resume parsing + Groq free tier | **£0** |
| 3 — Proctoring | MediaPipe WASM (open source, runs in the browser) + Groq free tier | **£0** |
| Storage | Existing Supabase buckets, now with 180-day expiry | **£0** (same free tier) |

The only paid thing in the whole area was the realtime provider, and the free tier covers
it. **MediaPipe in Phase 3 is strictly cheaper than today** — it replaces a browser API,
runs locally, and calls nothing.

## Open decisions

1. ~~Who pays per interview~~ — resolved: zero-spend, free tier only.
2. **Check `aistudio.google.com/rate-limit`** for this project's actual Live API limits
   before starting Phase 1. Community figures (~3 concurrent) are not authoritative and
   Google doesn't publish them centrally.
3. **Does the customer want ID verification?** Gates the most privacy-sensitive item in
   Phase 3. Don't build on spec.
4. **Retention for ID images**, if built — must be shorter than the 180-day video window.

## Risks

- **Concurrency ceiling, not cost, is now the limiting factor.** ~3 simultaneous sessions
  on the free tier. Fine for a pilot; a problem the first time a company's candidates all
  open their links on the same evening. The fallback ladder is what keeps that from being
  a visible failure — and rung 2 exists precisely for the day this becomes binding.
- **Reconnect handling is the top bug risk.** Every interview longer than ~10 minutes hits
  a connection reset. Get `sessionResumption` right early and test a 20-minute interview
  deliberately, not incidentally.
- **Mobile browsers.** Realtime PCM capture via AudioWorklet is far less forgiving than
  `MediaRecorder` on iOS Safari. Needs real-device testing early, not at the end — the
  same lesson as v1, where a real-device test is what surfaced the auth bug.
- **No local verification path.** `npm run build` currently fails locally at
  `/sitemap.xml` on an empty `DATABASE_URL` in the Turbopack prerender worker, so CI is
  the only honest build check. Worth fixing before a change this large.
