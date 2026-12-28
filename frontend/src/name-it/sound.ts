/** 🌍 Name It — a small "pop" for a find, made on the spot (no file); each one a step higher than the last. */
let ctx: AudioContext | null = null;
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** Call from the Start tap: phones only let a sound begin after a touch. */
export function wakeSound(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

export function pop(step: number): void {
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const f = 420 * 2 ** (STEPS[Math.min(step, STEPS.length - 1)] / 12);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 0.6, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.24);
  } catch {
    // no sound, no problem
  }
}
