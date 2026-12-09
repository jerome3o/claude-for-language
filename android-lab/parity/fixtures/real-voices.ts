/**
 * 🎧 Real voices (docs/REAL_VOICES.md): the shared rules (shared/real-voices) — the query, the
 * variety ordering, word / sentence clip windows, context expansion, the question side, labels and
 * source paths. Writes real-voices.json; core RealVoicesParityTest asserts realvoices/RealVoices.kt
 * matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  canExpandContext,
  contextRange,
  expandContext,
  formatClipTime,
  lessonBadge,
  normalizeRealVoiceQuery,
  orderRealVoiceMatches,
  questionRowLabel,
  spoilsCard,
  canHearAround,
  hearAroundRange,
  hearAroundRun,
  hearAroundWindow,
  leadInIndex,
  canOpenSource,
  sourceLinkText,
  answerSectionOpen,
  isOwnVoice,
  listenRealRows,
  questionClipWindow,
  realSourceTier,
  realVoicesPrefetchNotes,
  sentenceClipWindow,
  sourceLine,
  compactSourceLine,
  sourcePath,
  splitAtMatch,
  realVoiceSnippet,
  realVoiceSnippetChars,
  wordClipWindow,
  type RealVoiceKind,
  type RealVoiceMatch,
  type RealVoicePlayable,
} from '../../../shared/real-voices';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: real-voices <out-dir>');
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
const r = rng(162);
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)];

const KINDS: RealVoiceKind[] = ['podcast', 'video', 'upload', 'call', 'conversation', 'meetup'];
const PLAYABLE: RealVoicePlayable[] = ['clip', 'seek', 'youtube', 'none'];

function randomMatch(): RealVoiceMatch {
  const kind = pick(KINDS);
  const srcId = `s${int(0, 5)}`;
  const i = int(0, 30);
  const start = i * 4000 + int(0, 500);
  const end = start + pick([800, 1400, 4000, 9000, 19000, 25000]);
  const cs = int(0, 6);
  const len = int(1, 3);
  const ws = start + int(0, 2000);
  return {
    id: `${kind}:${srcId}:${i}:${cs}`,
    src: `${kind}:${srcId}`,
    kind,
    source_id: srcId,
    title: pick(['Episode 1', '第二集', '']),
    label: pick([null, 'Show', '慢速中文']),
    playable: pick(PLAYABLE),
    segment_count: int(1, 40),
    added_at: pick([null, '2026-10-01T00:00:00Z', '2026-11-15T08:00:00Z', '2026-12-01 10:00:00']),
    segment: { i, start_ms: start, end_ms: end, text: pick(['我们今天去银行取钱吧', '你好你好，我们今天去银行取钱吧。好的好的', '银行', '嗯，那个，就是说我们明天一起去银行，好不好？']), pinyin: null, english: null, speaker: kind === 'conversation' ? pick(['me', 'them']) : pick([null, '1', '2', '3', 'Minghui']) },
    char_start: cs,
    char_end: cs + len,
    word_start_ms: ws,
    word_end_ms: ws + int(0, 900),
    approx: r() < 0.5,
    exact: r() < 0.6,
    ...(kind === 'call' && r() < 0.6 ? { group_id: `c${int(0, 2)}`, preferred: r() < 0.6 } : {}),
    ...(kind === 'call' && r() < 0.35 ? { own_voice: true } : {}),
  };
}

const order = [] as unknown[];
for (let c = 0; c < 120; c++) {
  const ms = Array.from({ length: int(0, 14) }, randomMatch);
  const limit = int(0, 12);
  order.push({ matches: ms, limit, out: orderRealVoiceMatches(ms, limit).map((m) => m.id) });
}
// A listening card's real rows (listenRealRows), with an "available" set (offline: clips on the device).
const question = [] as unknown[];
for (let c = 0; c < 200; c++) {
  const ms = Array.from({ length: int(0, 10) }, randomMatch);
  const max = int(0, 4);
  const available = ms.filter(() => r() < 0.7).map((m) => m.id);
  const avail = new Set(available);
  question.push({
    matches: ms, max, available,
    out: listenRealRows(ms, { max }).map((m) => m.id),
    outAvailable: listenRealRows(ms, { max, available: (m) => avail.has(m.id) }).map((m) => m.id),
    own: ms.map((m) => isOwnVoice(m)),
    tiers: ms.map((m) => realSourceTier(m)),
    windows: ms.map((m) => questionClipWindow(m)),
    open: answerSectionOpen(ms),
  });
}
const prefetch = Array.from({ length: 60 }, () => {
  const cards = Array.from({ length: int(0, 12) }, () => ({ noteId: `n${int(0, 8)}`, cardType: pick(['audio_to_hanzi', 'hanzi_to_meaning', 'meaning_to_hanzi']) }));
  const skip = Array.from({ length: int(0, 3) }, () => `n${int(0, 8)}`);
  const max = int(0, 6);
  return { cards, skip, max, out: realVoicesPrefetchNotes(cards, skip, max) };
});

const windows = [] as unknown[];
for (let c = 0; c < 200; c++) {
  const ws = int(0, 4000);
  const we = ws + int(0, 1500);
  const s = int(0, 9000);
  const e = s + int(0, 9000);
  const e2 = e + int(0, 9000);
  const kind = pick(KINDS);
  windows.push({ ws, we, kind, word: wordClipWindow({ word_start_ms: ws, word_end_ms: we }), lesson: wordClipWindow({ kind, word_start_ms: ws, word_end_ms: we }), s, e, e2, sentence: sentenceClipWindow({ start_ms: s, end_ms: e }), run: sentenceClipWindow({ start_ms: s, end_ms: e }, { end_ms: e2 }) });
}

const context = [] as unknown[];
for (let c = 0; c < 200; c++) {
  const count = int(0, 20);
  const center = int(0, Math.max(0, count - 1));
  const state = { before: int(0, 7), after: int(0, 7) };
  context.push({ count, center, state, range: contextRange(center, state, count), can: canExpandContext(center, state, count), next: expandContext(state) });
}

const queries = ['', ' 银行。', '“你 好”！', 'hello', '好'.repeat(40), '…去银行，', 'abc银行', '  \t学校\n', '——吃饭——', '(电影)', 'Hello 世界!'].map((q) => ({ q, out: normalizeRealVoiceQuery(q) }));
const times = [0, 999, 1000, 59_999, 65_000, 600_000, 3_599_999, 3_600_000, 3_723_000, 36_000_000, -5].map((ms) => ({ ms, out: formatClipTime(ms) }));
// A question-side row's label: the source's names, never one that gives the card away (its hanzi / English).
const CARDS = [null, { hanzi: '银行', english: 'bank' }, { hanzi: '电影', english: 'to see a film' }, { hanzi: '我们', english: null }, { hanzi: null, english: 'the' }];
const NAMES = [null, '', ' ', 'Show', '慢速中文', 'Episode 3: 去银行', 'At the Bank', 'Banks and money', 'Films of 2026', '3 Oct', 'Minghui', '银行家', '我们的电影'];
const labels = Array.from({ length: 300 }, () => {
  const m = { ...randomMatch(), title: pick(NAMES) ?? '', label: pick(NAMES) };
  m.segment = { ...m.segment, speaker: pick([null, 'Minghui', '银行家', 'me']) };
  const card = pick(CARDS);
  return { match: m, card, out: questionRowLabel(m, card) };
});
const spoils = Array.from({ length: 120 }, () => {
  const text = pick([null, ...NAMES, 'BANKING news', 'bankes', 'BANKS', 'Going to the cinema', 'films']);
  const card = pick(CARDS);
  return { text, card, out: spoilsCard(text, card) };
});
// "⟲ Hear around it": the range, the run (question side: no English, not his own voice) and its window.
const around = Array.from({ length: 200 }, () => {
  const m = randomMatch();
  const r0 = hearAroundRange(m);
  const segs = [] as RealVoiceMatch['segment'][];
  for (let i = r0.from_i; i <= r0.to_i; i++) {
    if (i === m.segment.i || r() < 0.85) {
      segs.push(i === m.segment.i ? m.segment : { i, start_ms: i * 4000, end_ms: i * 4000 + int(500, 3900), text: pick(['你好。', '银行 is bank', '我们走吧', 'OK 好的', '嗯']), pinyin: null, english: null, speaker: pick([null, 'me', 'them', '1']) });
    }
  }
  const question = r() < 0.6;
  const run = hearAroundRun(m, segs, question);
  return { match: m, segments: segs, question, can: canHearAround(m), range: r0, run: run.map((s) => s.i), window: hearAroundWindow(run) };
});
const leadIns = [[0, 0], [1, 0], [2, 0], [5, 0], [5, 4], [3, 7], [40, 30]].map(([at, first]) => ({ at, first, out: leadInIndex(at, first) }));
const links = Array.from({ length: 40 }, () => {
  const m = { ...randomMatch(), source_id: pick(['s1', '', ' ', 'uv_abc']) };
  return { match: m, out: sourceLinkText(m), open: canOpenSource(m) };
});
const badges = Array.from({ length: 40 }, () => {
  const m = randomMatch();
  return { match: m, out: lessonBadge(m) };
});
const lines = Array.from({ length: 40 }, () => {
  const m = randomMatch();
  return { label: m.label, title: m.title, start: m.segment.start_ms, out: sourceLine(m) };
});
const compact = Array.from({ length: 60 }, () => {
  const m = randomMatch();
  return { match: m, out: compactSourceLine(m) };
});
// 📺 his own video files (uploads `uv_…`) say "my video".
for (const id of ['uv_abc', 'ua_abc']) {
  const m = { ...randomMatch(), kind: 'upload', source_id: id };
  compact.push({ match: m, out: compactSourceLine(m) });
}
const paths = [] as unknown[];
for (const k of KINDS) for (const app of ['web', 'lab'] as const) for (const at of [0, 1234.6, -3]) for (const id of ['pe_1', 'a b/c', 'uv_abc']) paths.push({ kind: k, id, at, app, out: sourcePath(k, id, at, app) });
const splits = [['我们去银行', 3, 5], ['我们去银行', 0, 0], ['我们去银行', 4, 9], ['a𠀀b', 1, 2], ['', 0, 1], ['你好', -1, 1]].map(([t, s, e]) => ({ t, s, e, out: splitAtMatch(t as string, s as number, e as number) }));

// The collapsed row's window around the match (match at start / middle / end, short text, punctuation, surrogate pairs).
const SNIP_TEXTS = [
  '他大学毕业以后去一家医院上班，他的工作态度一直很好，同事们都很喜欢他。',
  '大家好欢迎收听今天的节目我们今天要聊一聊工作态度这个话题我们还会说一说怎么样才能把工作做好',
  '态度很重要，因为我们每天都要和很多人打交道，所以你要好好想一想。',
  '𠀀𠀁𠀂𠀃𠀄𠀅𠀆𠀇𠀈𠀉𠀊𠀋𠀌𠀍𠀎𠀏𠀐𠀑𠀒𠀓态度𠀔𠀕',
  'so I said that his 态度 was really not very good at all, to be honest.',
  '你好',
  '',
  '我觉得，嗯，　他的态度　其实还可以吧！你说呢？我也不知道。',
];
const snippets = [] as unknown[];
for (const t of SNIP_TEXTS) {
  const n = Array.from(t).length;
  for (let k = 0; k < 14; k++) {
    const s = k === 0 ? 0 : k === 1 ? Math.max(0, n - 2) : int(-2, n + 1);
    const e = s + (k === 2 ? int(n - s, n + 3) : int(-1, 6));
    const max = pick([0, 8, 10, 12, 16, 20, 24, 26, 40]);
    snippets.push({ t, s, e, max, out: realVoiceSnippet(t, s, e, max) });
  }
}
const snippetChars = [[230, 17], [600, 17], [80, 17], [0, 17], [230, 0], [331.5, 16.5], [-5, 3]].map(([w, f]) => ({ w, f, out: realVoiceSnippetChars(w, f) }));

writeFileSync(join(OUT, 'real-voices.json'), JSON.stringify({ order, question, prefetch, windows, context, queries, times, labels, spoils, around, leadIns, links, badges, lines, compact, paths, splits, snippets, snippetChars }));
