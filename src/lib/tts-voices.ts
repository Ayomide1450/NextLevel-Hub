// Shared voice roster/constants for the AI Voice Interview's text-to-speech
// feature — split out from text-to-speech.ts specifically so it's safe to
// import from a Client Component (the "new interview" voice picker). The
// rest of text-to-speech.ts (generateSpeech) uses Buffer/fetch-with-secret,
// Node/server-only concerns that have no business in a client bundle.

export const VOICES: { id: string; label: string; gender: "female" | "male" }[] = [
  { id: "Celeste-PlayAI", label: "Celeste — warm, professional", gender: "female" },
  { id: "Arista-PlayAI", label: "Arista — bright, friendly", gender: "female" },
  { id: "Deedee-PlayAI", label: "Deedee — calm, measured", gender: "female" },
  { id: "Fritz-PlayAI", label: "Fritz — confident, direct", gender: "male" },
  { id: "Atlas-PlayAI", label: "Atlas — steady, formal", gender: "male" },
  { id: "Mason-PlayAI", label: "Mason — friendly, conversational", gender: "male" },
];
export const DEFAULT_VOICE = "Celeste-PlayAI";

export function isValidVoice(voice: string): boolean {
  return VOICES.some((v) => v.id === voice);
}
