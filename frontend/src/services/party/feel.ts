/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — sound (WebAudio, nothing to download) and vibration (Android; an iPhone has
 * none in a web page). A browser stays silent until the first tap: `unlockPartySound` runs from the Join / Start tap.
 * Every call is best-effort.
 */
let ctx: AudioContext | null = null;
let muted = false;

function audio(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function unlockPartySound(): void {
  audio();
}

/** While his microphone is open his phone makes no sound (it would hear itself). */
export function mutePartySound(on: boolean): void {
  muted = on;
}

function tone(freq: number, at: number, dur: number, gain = 0.14, type: OscillatorType = 'triangle', slideTo?: number) {
  const a = audio();
  if (!a || a.state !== 'running') return;
  const t0 = a.currentTime + at;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

export type PartySound = 'tap' | 'join' | 'your_turn' | 'count' | 'go' | 'tick' | 'pop' | 'wrong' | 'win' | 'close' | 'fail' | 'cheat' | 'time' | 'fanfare';

const VIBRATE: Record<PartySound, number[]> = {
  tap: [8], join: [20, 40, 30], your_turn: [60, 60, 60, 60, 120], count: [25], go: [90], tick: [10], pop: [12], wrong: [30, 30, 30],
  win: [40, 40, 40, 40, 160], close: [60, 40, 60], fail: [220], cheat: [80, 40, 80, 40, 200], time: [200], fanfare: [40, 40, 40, 40, 40, 40, 260],
};

function play(s: PartySound) {
  switch (s) {
    case 'tap': return tone(520, 0, 0.06, 0.06);
    case 'join': return [523, 784].forEach((f, i) => tone(f, i * 0.09, 0.18));
    case 'your_turn': return [659, 659, 988].forEach((f, i) => tone(f, i * 0.13, 0.2, 0.16));
    case 'count': return tone(440, 0, 0.16, 0.16, 'square');
    case 'go': return tone(880, 0, 0.4, 0.18, 'square');
    case 'tick': return tone(1200, 0, 0.04, 0.06, 'square');
    case 'pop': return tone(420, 0, 0.09, 0.1, 'sine', 760);
    case 'wrong': return tone(240, 0, 0.18, 0.09, 'sawtooth', 160);
    case 'win': return [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, i === 3 ? 0.5 : 0.16, 0.16));
    case 'close': return [587, 523, 587].forEach((f, i) => tone(f, i * 0.12, 0.18, 0.13));
    case 'fail': return [392, 370, 349, 262].forEach((f, i) => tone(f, i * 0.2, i === 3 ? 0.7 : 0.2, 0.13, 'sawtooth'));
    case 'cheat': return [0, 1, 2, 3].forEach((i) => tone(i % 2 ? 620 : 880, i * 0.14, 0.14, 0.13, 'square'));
    case 'time': return tone(330, 0, 0.6, 0.16, 'square', 220);
    case 'fanfare': return [523, 523, 523, 698, 880, 784, 880, 1047].forEach((f, i) => tone(f, [0, 0.12, 0.24, 0.36, 0.52, 0.68, 0.8, 0.92][i], i === 7 ? 0.8 : 0.16, 0.16));
  }
}

export function partyFeel(s: PartySound): void {
  try {
    if (typeof navigator.vibrate === 'function' && !muted) navigator.vibrate(VIBRATE[s]);
  } catch {
    /* none */
  }
  if (muted) return;
  try {
    play(s);
  } catch {
    /* silent */
  }
}

/** Keep the screen on while the party is open (taken again when the page comes back). */
export function keepAwake(): () => void {
  type Lock = { release(): Promise<void> };
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } };
  let lock: Lock | null = null;
  let off = false;
  const take = async () => {
    if (off || document.visibilityState !== 'visible') return;
    try {
      const l = (await nav.wakeLock?.request('screen')) ?? null;
      if (off) void l?.release();
      else lock = l;
    } catch {
      /* not supported / low battery */
    }
  };
  void take();
  document.addEventListener('visibilitychange', take);
  return () => {
    off = true;
    document.removeEventListener('visibilitychange', take);
    void lock?.release().catch(() => undefined);
  };
}
