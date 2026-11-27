type AudioContextConstructor = new () => AudioContext;

export function unlockAudioPlayback(): void {
  if (typeof window === "undefined") return;

  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.01);
    void ctx.resume().catch(() => {});
    setTimeout(() => void ctx.close().catch(() => {}), 250);
  } catch {
    return;
  }
}
