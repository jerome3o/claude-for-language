/**
 * "Hold ⚡ to choose the card", golden vectors from the web app's own TypeScript (shared/decks/bump-picker.ts):
 * the picker's rows (order, names, what each trains, state, in today, ticked, disabled) over seeded notes — some
 * missing a card type, some not on the device, with holds and pockets —, what saving does (none / clear / set),
 * the button labels, the toast, the ON button's label + hint, the hold hint and the analytics token. Writes
 * bump-picker.json; core BumpPickerParityTest asserts the Kotlin port matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  bumpedTypesHint, bumpedTypesLabel, bumpPickerButtonLabel, bumpPickerChange, bumpPickerHeading, bumpPickerRows,
  bumpPickerSavedMessage, bumpTypesProp, showBumpHoldHint,
} from '../../../shared/decks/bump-picker';
import type { SiblingCardInput } from '../../../shared/decks/sibling-status';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: bump-picker <out-dir>');
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261129);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const subset = <T,>(xs: readonly T[]): T[] => xs.filter(() => rand() < 0.5);

const H = 3_600_000;
const TYPES = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'];
const TODAY = '2026-11-29';
const CUTOFF = Date.parse('2026-11-30T03:59:59.999Z');
const UNTILS = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-06', 'bogus'];
const maybeTypes = (): string[] | null => (rand() < 0.3 ? null : subset(TYPES));

const pickers: unknown[] = [];
for (let i = 0; i < 400; i++) {
  const offDevice = rand() < 0.1;
  const types = offDevice ? [] : rand() < 0.25 ? subset(TYPES) : [...TYPES];
  if (!offDevice && types.length === 0) types.push(pick(TYPES));
  const cards: SiblingCardInput[] = types.map((t, k) => {
    const queue = pick([0, 0, 0, 1, 2, 2, 3]);
    const due = queue === 0 ? null : rand() < 0.08 ? null : CUTOFF + int(-48, 400 * 24) * H;
    const stability = queue === 0 ? 0 : pick([0, 3, 7.5, 15, 22, 200]);
    return { id: `c${i}-${k}`, card_type: t, queue, due_ms: due, stability, lapses: queue === 0 ? 0 : pick([0, 1, 9]) };
  });
  const holds = cards.filter(() => rand() < 0.15).map(c => {
    const kind = rand() < 0.5 ? 'suspend' : 'snooze';
    return { card_id: c.id, kind, until: kind === 'suspend' ? null : pick(UNTILS) };
  });
  const inTodayRaw = rand() < 0.4 ? subset(TYPES) : null;
  const inToday = inTodayRaw && inTodayRaw.length === 0 ? null : inTodayRaw;
  const tapTypes = rand() < 0.2 ? null : [pick(TYPES)];
  const rows = bumpPickerRows({
    cards, inToday, tapTypes,
    ctx: { cutoffMs: CUTOFF, today: TODAY, holds: new Map(holds.map(h => [h.card_id, { kind: h.kind as 'suspend' | 'snooze', until: h.until }])) },
  });
  const picked = subset(TYPES);
  pickers.push({
    cards, holds, inToday, tapTypes, rows, picked,
    change: bumpPickerChange(inToday, picked),
    button: bumpPickerButtonLabel(inToday, picked),
  });
}

const labels: unknown[] = [];
for (let i = 0; i < 120; i++) {
  const types = maybeTypes();
  const noteTypes = rand() < 0.3 ? subset(TYPES) : [...TYPES];
  const started = rand() < 0.3;
  labels.push({ types, noteTypes, started, label: bumpedTypesLabel(types), hint: bumpedTypesHint(types, noteTypes, started), prop: bumpTypesProp(types) });
}

const messages: unknown[] = [];
const HANZI = ['哪有哪有', '银行', '', '学生'];
for (let i = 0; i < 80; i++) {
  const picked = subset(TYPES);
  const hanzi = subset(HANZI);
  const set = int(0, 3);
  const cleared = int(0, 2);
  messages.push({ picked, hanzi, set, cleared, message: bumpPickerSavedMessage(picked, hanzi, set, cleared) });
}

const headings = [['哪有哪有', 1], ['', 1], ['银行', 3], ['', 2]].map(([h, w]) => ({ hanzi: h, words: w, heading: bumpPickerHeading(h as string, w as number) }));
const hints: unknown[] = [];
for (const s of [0, 1, 4, 5, 9]) for (const o of [false, true]) hints.push({ sessions: s, opened: o, show: showBumpHoldHint(s, o) });

writeFileSync(join(OUT, 'bump-picker.json'), JSON.stringify({ today: TODAY, cutoff: CUTOFF, pickers, labels, messages, headings, hints }));
console.log(`bump-picker: ${pickers.length} pickers`);
