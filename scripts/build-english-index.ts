/**
 * Builds the English → Chinese index of CLEAR dictionary hits (shared/chars/englishIndex.ts) from the word
 * dictionary's shards already in worker/char-dict/words/ — run it after `npm run build:word-dict`.
 *
 *   npm run build:english-index
 *
 * Output: worker/char-dict/words/en-index.dat (gzipped JSON { key: hanzi }), read by the worker's
 * conversation helper word search (services/conversation-word.ts). Same sources and licences as the word
 * dictionary (CC-CEDICT, wordfreq).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { buildEnglishIndex, ENGLISH_INDEX_FILE, firstSenseGlosses, type EnglishIndexEntry } from '../shared/chars/englishIndex';
import { parseFrequencyList } from '../shared/decks/frequency';
import type { CharRecord, WordRecord } from '../shared/chars/types';

const root = resolve(process.cwd(), 'worker/char-dict');
const dir = join(root, 'words');
const entries: EnglishIndexEntry[] = [];
for (const f of readdirSync(dir).filter((x) => /^\d{3}\.dat$/.test(x)).sort()) {
  const shard = JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString('utf8')) as Record<string, WordRecord>;
  for (const r of Object.values(shard)) entries.push({ hanzi: r.hanzi, glosses: firstSenseGlosses(r), rank: r.rank });
}
const words = entries.length;
// Single characters (狗 "dog"): the character dictionary's meaning, ranked on the same word-frequency list.
const freq = parseFrequencyList(readFileSync(resolve(process.cwd(), 'shared/data/frequency/word-freq.txt'), 'utf8'));
for (const f of readdirSync(root).filter((x) => /^\d{3}\.dat$/.test(x)).sort()) {
  const shard = JSON.parse(gunzipSync(readFileSync(join(root, f))).toString('utf8')) as Record<string, CharRecord>;
  for (const r of Object.values(shard)) {
    const rank = freq.words.get(r.char) ?? null;
    if (rank !== null) entries.push({ hanzi: r.char, glosses: r.meaning.split(/[;,]/).map((x) => x.trim()).filter(Boolean).slice(0, 2), rank });
  }
}
const index = buildEnglishIndex(entries);
const gz = gzipSync(Buffer.from(JSON.stringify(index)), { level: 9 });
writeFileSync(join(root, ENGLISH_INDEX_FILE), gz);
console.log(`${Object.keys(index).length} English keys from ${words} words + characters, ${(gz.length / 1e3).toFixed(0)} kB gzipped → ${ENGLISH_INDEX_FILE}`);
