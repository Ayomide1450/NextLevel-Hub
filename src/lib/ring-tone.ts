// Synthesized phone-style ring (two alternating tones) via the Web Audio API
// — no audio asset to ship/host, and it works fully offline. Client-only;
// callers must guard against SSR themselves (this throws if `window` is
// missing since AudioContext doesn't exist server-side).
let sharedContext: AudioContext | null = null;

function getContext(): AudioContext {
  if (!sharedContext) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedContext = new Ctor();
  }
  return sharedContext;
}

/**
 * Plays a short two-tone "ring" (like a classic phone ringback). Silently
 * no-ops on failure — most commonly the browser blocking audio before any
 * user interaction has happened on the page, which is expected and not
 * worth surfacing as an error for a non-essential alert sound.
 */
export function playRingTone() {
  try {
    const ctx = getContext();
    const now = ctx.currentTime;
    const tones = [
      { freq: 480, start: 0, duration: 0.4 },
      { freq: 620, start: 0.4, duration: 0.4 },
    ];
    for (const tone of tones) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = tone.freq;
      gain.gain.setValueAtTime(0, now + tone.start);
      gain.gain.linearRampToValueAtTime(0.15, now + tone.start + 0.02);
      gain.gain.linearRampToValueAtTime(0, now + tone.start + tone.duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now + tone.start);
      oscillator.stop(now + tone.start + tone.duration);
    }
  } catch {
    // Autoplay restrictions or no Web Audio support — the visual banner still works.
  }
}
