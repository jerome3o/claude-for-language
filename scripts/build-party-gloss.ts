/**
 * Builds the word-by-word English behind 🎬 Bad subtitles (docs/PARTY_GAMES.md):
 *
 *   npx tsx scripts/build-party-gloss.ts
 *
 * Reads the character + word dictionaries already in the repo (worker/char-dict, built from CC-CEDICT + wordfreq) and
 * writes shared/party/data/gloss.txt: one line per word, "word<TAB>gloss", the SHORTEST plain English of its first
 * sense (`plainGloss`, shared/party/subtitles.ts) — the 24,000 most frequent words and every character ranked in the
 * first 5,000. Hand-written glosses (function words, everyday verbs, the literal compounds) are in subtitles.ts and win.
 * Deterministic: the same input gives a byte-identical file. Source: CC-CEDICT (CC BY-SA 4.0), credited under
 * Settings → About → Licences with the dictionary itself.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { CharRecord, WordRecord } from '../shared/chars/types';
import { plainGloss } from '../shared/party/subtitles';

const MAX_WORD_RANK = 24_000;
const MAX_CHAR_RANK = 5_000;

const root = resolve(dirname(process.argv[1] ?? '.'), '..');
const repoRoot = existsSync(join(root, 'shared')) ? root : process.cwd();
const dictDir = join(repoRoot, 'worker', 'char-dict');
const outFile = join(repoRoot, 'shared', 'party', 'data', 'gloss.txt');

function shards<T>(dir: string): T[] {
  const out: T[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!/^\d+\.dat$/.test(f)) continue;
    const buf = readFileSync(join(dir, f));
    out.push(...Object.values(JSON.parse((buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString('utf8')) as Record<string, T>));
  }
  return out;
}

const lines: { word: string; gloss: string; rank: number }[] = [];
for (const c of shards<CharRecord>(dictDir)) {
  if (c.rank === null || c.rank > MAX_CHAR_RANK) continue;
  const g = plainGloss([c.readings[0]?.english ?? '', c.meaning ?? '']);
  if (g) lines.push({ word: c.char, gloss: g, rank: c.rank });
}
for (const w of shards<WordRecord>(join(dictDir, 'words'))) {
  if (w.rank === null || w.rank > MAX_WORD_RANK) continue;
  const g = plainGloss(w.senses.length ? w.senses : [w.english]);
  if (g) lines.push({ word: w.hanzi, gloss: g, rank: w.rank });
}
lines.sort((a, b) => a.rank - b.rank || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
const text = lines.map((l) => `${l.word}\t${l.gloss}`).join('\n') + '\n';
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, text);
console.log(`${lines.length} glosses, ${(Buffer.byteLength(text) / 1e3).toFixed(0)} kB → ${outFile}`);
