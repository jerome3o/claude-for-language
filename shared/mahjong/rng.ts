/**
 * Seeded shuffle for the wall: FNV-1a over the seed's UTF-16 code units → xorshift32 → Fisher–Yates.
 * Same seed, same wall — on the server, on the web and in the Lab app (MahjongRng.kt, parity-tested).
 */

export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function next(x: number): number {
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
  for (let i = 0; i < 4; i++) x = next(x);
  for (let i = out.length - 1; i > 0; i--) {
    x = next(x);
    const j = x % (i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}
