/**
 * Seeded shuffle for the wall: FNV-1a over the seed's UTF-16 code units → xorshift32 → Fisher–Yates.
 * Same seed, same wall — on the server, on the web and in the Lab app (MahjongRng.kt, parity-tested).
 *
 * ⚠ A 32-bit state: at most 2³² walls, so a wall can be brute-forced from one hand. It is for SOLO practice
 * and the parity tests only. A game with hidden hands between people (a call) deals with `secureShuffle`
 * (the game's `secure_wall`), never this.
 */

export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** One xorshift32 step (never 0 from a non-zero start). */
export function nextRandom(x: number): number {
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

export function shuffle<T>(items: readonly T[], seed: string): T[] {
  const out = items.slice();
  let x = hash32(seed) || 1;
  // A few warm-up steps so close seeds ("…:1", "…:2") diverge at once.
  for (let i = 0; i < 4; i++) x = nextRandom(x);
  for (let i = out.length - 1; i > 0; i--) {
    x = nextRandom(x);
    const j = x % (i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

/** A uniform integer in [0, n) from the platform CSPRNG (rejection sampling: no modulo bias). */
function secureBelow(n: number): number {
  const c = (globalThis as { crypto?: { getRandomValues?<T extends ArrayBufferView>(a: T): T } }).crypto;
  if (!c?.getRandomValues) throw new Error('mahjong: no crypto.getRandomValues for a secure wall');
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    c.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/**
 * Fisher–Yates from `crypto.getRandomValues`: the wall of a game between people (docs/MAHJONG.md "Hidden
 * information"). Nothing about it can be recovered from what a player sees. Throws rather than fall back.
 */
export function secureShuffle<T>(items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = secureBelow(i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}
