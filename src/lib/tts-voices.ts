// Shared voice roster/constants for the AI Voice Interview's text-to-speech
// feature — split out from text-to-speech.ts specifically so it's safe to
// import from a Client Component (the "new interview" voice picker). The
// rest of text-to-speech.ts (generateSpeech) uses Buffer/fetch-with-secret,
// Node/server-only concerns that have no business in a client bundle.
//
// Voice IDs are Groq's Orpheus English roster (canopylabs/orpheus-v1-english)
// — Groq's replacement for the now-deprecated playai-tts models. Labels
// intentionally don't invent a personality/tone claim per voice (e.g.
// "warm, professional") since that's not something confirmed from Groq's
// own docs — just the name and the gender Groq itself lists each voice
// under, so the picker still gives a real, honest choice.

export const VOICES: { id: string; label: string; gender: "female" | "male" }[] = [
  { id: "diana", label: "Diana", gender: "female" },
  { id: "autumn", label: "Autumn", gender: "female" },
  { id: "hannah", label: "Hannah", gender: "female" },
  { id: "daniel", label: "Daniel", gender: "male" },
  { id: "austin", label: "Austin", gender: "male" },
  { id: "troy", label: "Troy", gender: "male" },
];
export const DEFAULT_VOICE = "diana";

export function isValidVoice(voice: string): boolean {
  return VOICES.some((v) => v.id === voice);
}
