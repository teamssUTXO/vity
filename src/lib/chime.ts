/**
 * A soft two-note chime, synthesized (no audio file): a gentle rising fifth with
 * slow attack and long fade, quiet enough not to startle.
 */
export function playChime() {
  // Counted in dev so the end-to-end tests can check an alert chimes once.
  if (import.meta.env.DEV) {
    const w = window as { vityChimes?: number };
    w.vityChimes = (w.vityChimes ?? 0) + 1;
  }
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const notes: [number, number][] = [
    [659.25, 0], // E5
    [987.77, 0.32], // B5
  ];
  for (const [freq, at] of notes) {
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.18, start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 1.7);
  }
  window.setTimeout(() => void ctx.close(), 2500);
}
