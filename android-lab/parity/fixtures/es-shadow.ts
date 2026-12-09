/**
 * 跟读 (shared/es/shadow.ts): which sentences of her notes she shadows and their order. Writes es-shadow.json; core
 * EsShadowParityTest asserts lab/core/es/EsShadow.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { esShadowItems, esShadowOrder, esShadowRate, type EsShadowNote, type EsShadowRecord } from '../../../shared/es/shadow';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: es-shadow <out-dir>');
mkdirSync(OUT, { recursive: true });

const SENTENCES = [
  '¿Dónde está la farmacia más cercana?', 'Me duele la garganta desde hace tres días.', 'Vale.', 'Es que se me ha roto la caldera.',
  'dónde está la farmacia más cercana', '¿Me podría decir la hora?', '  Hace mucho calor hoy.  ', '', 'Tengo 32 años.',
  Array.from({ length: 31 }, () => 'muy').join(' '), Array.from({ length: 30 }, () => 'muy').join(' '), 'la la', '¡Qué bien, gracias!',
];
const SPANISH = ['la farmacia', '¿Me podría decir dónde está?', 'el móvil', 'Quería pedir cita previa.', 'es que', 'Me duele la cabeza.', '', 'vale vale vale'];

const notes: EsShadowNote[] = [];
for (let i = 0; i < 40; i++) {
  const s = SENTENCES[i % SENTENCES.length];
  const sp = SPANISH[i % SPANISH.length];
  notes.push({
    id: `n${i}`,
    spanish: sp,
    meaning: i % 5 === 0 ? '  ' : `意思 ${i}`,
    audio: i % 4 === 3 ? null : i % 7 === 0 ? '' : `/api/audio/generated/n${i}.mp3`,
    sentence: i % 6 === 5 ? null : s,
    sentenceTranslation: i % 3 === 0 ? null : i % 3 === 1 ? ` 翻译 ${i} ` : '',
    sentenceAudio: i % 5 === 4 ? null : `/api/audio/generated/n${i}_s.mp3`,
    studied: i % 3 !== 2,
  });
}
const items = esShadowItems(notes);

const today = 1_700_000_000_000;
const recordSets: Record<string, EsShadowRecord>[] = [{}];
for (let k = 1; k < 6; k++) {
  const r: Record<string, EsShadowRecord> = {};
  items.forEach((it, i) => {
    const m = (i * 7 + k * 3) % 5;
    if (m === 0) return;
    r[it.key] = { at: today + (m === 1 ? 60_000 * i : -3_600_000 * ((i * k) % 9)), again: m === 2 || (m === 3 && i % 2 === 0), times: m };
  });
  recordSets.push(r);
}
const orders = recordSets.flatMap((records) => [0, 3, 8, 100].map((limit) => ({ records, limit, keys: esShadowOrder(items, records, today, limit).map((i) => i.key) })));
const rates = [
  { prev: null, again: true, now: 5, out: esShadowRate(undefined, true, 5) },
  { prev: { at: 1, again: true, times: 4 }, again: false, now: 9, out: esShadowRate({ at: 1, again: true, times: 4 }, false, 9) },
];

writeFileSync(join(OUT, 'es-shadow.json'), JSON.stringify({ notes, items, today, orders, rates }, null, 1));
