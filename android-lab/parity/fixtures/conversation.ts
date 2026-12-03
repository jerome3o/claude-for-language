/**
 * 💬 Conversation helper (shared/conversation): Soniox tokens → utterances with speakers, the
 * "say a sentence" pick, the deterministic pop-up rules and queue, the struggle rules ("let me ask a
 * couple of times", an explicit word ask at once), "is he searching for a word?" (when to ask Jev, what its
 * answer does), and the session helpers. Writes conversation.json; checked by
 * core/…/conversation/ConversationParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  addStrugglePopup,
  BASIC_HSK,
  COMMON_RANK,
  detectAsks,
  EMPTY_POPUPS,
  EMPTY_SPEECH,
  EMPTY_STRUGGLE,
  englishWords,
  flushConversationSpeech,
  foldConversationSpeech,
  FUNCTION_WORDS,
  hearUtterance,
  isNumberWord,
  markSpeakerAsMe,
  markSpeakerAsThem,
  nextPopup,
  noteAsk,
  noteThemSpoke,
  pickMeSpeaker,
  popupLeftovers,
  popupReasonLabel,
  popupSkipReason,
  popupSummaryLine,
  POPUP_MIN_GAP_MS,
  QUEUE_MAX,
  QUEUE_TTL_MS,
  REPEAT_WINDOW_MS,
  sessionMinutes,
  speakerRole,
  storedSwitch,
  callPopupsLabel,
  struggleContext,
  wordFacts,
  wordStatusIndex,
  ASK_WINDOW_MS,
  REFIRE_MS,
  STRUGGLE_COOLDOWN_MS,
  DING_TONES,
  KEEP_AUDIO_KEY,
  KEEP_AUDIO_NOTE,
  MAX_CONVERSATION_AUDIO_BYTES,
  CONSENT_NOTE,
  isExplicitAsk,
  struggleSignals,
  noteMyLine,
  routeSearching,
  searchingBlocked,
  searchingContext,
  englishHint,
  wordFoundWhy,
  EMPTY_SEARCHING,
  HOW_SAY_PHRASES,
  JEV_INTERVAL_MS,
  JEV_MIN_GAP_MS,
  JEV_ROUTED_COOLDOWN_MS,
  JEV_ROUTED_PER_HOUR,
  JEV_CHECKS_PER_HOUR,
  JEV_YES_P,
  JEV_PARTLY_WINDOW_MS,
  JEV_CONTEXT_LINES,
  FIND_WORD_MIN_CONFIDENCE,
  FIND_WORD_MIN_CONFIDENCE_SEARCHING,
  ZH_FILLERS,
  type JevSearchingChoice,
  type SearchingState,
  type TranscriptLine,
  type PopupCandidate,
  type PopupState,
  type SpeakerRole,
  type WordFacts,
} from '../../../shared/conversation';

const OUT = process.argv[2];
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
const r = rng(20261202);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

// ---------------------------------------------------------------- speech
const PIECES = ['你好', '，', '我叫小明', '。', '这个可以报销', '？', 'receipt', ' ', '怎么说', '！', '出差三天', '、', '我们', '<end>', '<fin>', '好'];
const speechCases: Array<{ fixed: string | null; messages: string[]; steps: unknown[]; flush: unknown }> = [];
for (let c = 0; c < 40; c++) {
  const fixed = c % 5 === 0 ? 'them' : null;
  let state = EMPTY_SPEECH;
  let t = 0;
  const messages: string[] = [];
  const steps: unknown[] = [];
  const n = 1 + Math.floor(r() * 6);
  for (let m = 0; m < n; m++) {
    const tokens: object[] = [];
    const k = 1 + Math.floor(r() * 7);
    for (let i = 0; i < k; i++) {
      const text = pick(PIECES);
      const start = t;
      t += 100 + Math.floor(r() * 400);
      const tok: Record<string, unknown> = { text, is_final: r() > 0.2 };
      const sp = r();
      if (sp < 0.45) tok.speaker = '1';
      else if (sp < 0.9) tok.speaker = '2';
      if (r() > 0.1) {
        tok.start_ms = start;
        tok.end_ms = t;
      }
      tokens.push(tok);
    }
    if (c === 3 && m === 0) tokens.push({ text: '我'.repeat(50) + '，' + '你'.repeat(40), is_final: true, speaker: '1' });
    const msg: Record<string, unknown> = { tokens };
    if (r() > 0.9) msg.finished = true;
    const raw = m === 2 && c % 7 === 0 ? 'not json' : JSON.stringify(msg);
    messages.push(raw);
    const res = foldConversationSpeech(state, raw, fixed);
    state = res.state;
    steps.push(res);
  }
  speechCases.push({ fixed, messages, steps, flush: flushConversationSpeech(state) });
}

const speakers = {
  pick: [
    { utterances: [], me: pickMeSpeaker([]) },
    ...[0, 1, 2, 3].map(() => {
      const utterances = Array.from({ length: 1 + Math.floor(r() * 4) }, () => ({ speaker: pick(['1', '2', '3', null]), text: pick(['嗯', '我今天想练习说中文。', 'OK', 'hello 你好', '对']), start_ms: 0, end_ms: 0 }));
      return { utterances, me: pickMeSpeaker(utterances) };
    }),
  ],
  role: [
    ['1', '1'], ['2', '1'], ['2', null], [null, '1'],
  ].map(([s, me]) => ({ speaker: s, me, role: speakerRole(s, { me }) })),
  asMe: [[{ me: '1' }, '2'], [{ me: null }, null], [{ me: null }, '3']].map(([m, s]) => ({ me: (m as { me: string | null }).me, speaker: s, out: markSpeakerAsMe(m as { me: string | null }, s as string | null).me })),
  asThem: [
    [{ me: '1' }, '1', ['1', '2']],
    [{ me: '1' }, '1', ['1', '2', '3']],
    [{ me: '1' }, '2', ['1', '2']],
    [{ me: '1' }, null, ['1']],
  ].map(([m, s, seen]) => ({ me: (m as { me: string }).me, speaker: s, seen, out: markSpeakerAsThem(m as { me: string }, s as string | null, seen as string[]).me })),
};

// ---------------------------------------------------------------- popups
const FACTS: Record<string, WordFacts> = {
  报销: { status: 'none', rank: 12453, in_dictionary: true, hsk: null },
  发票: { status: 'in_decks', rank: 10799, in_dictionary: true, hsk: 5 },
  出差: { status: 'none', rank: 9823, in_dictionary: true, hsk: null },
  银行: { status: 'known', rank: 2000, in_dictionary: true, hsk: 3 },
  咖啡: { status: 'none', rank: 2548, in_dictionary: true, hsk: 1 },
  今天: { status: 'none', rank: 242, in_dictionary: true, hsk: 1 },
  小明: { status: 'none', rank: null, in_dictionary: false, hsk: null },
  护照: { status: 'none', rank: 8000, in_dictionary: true, hsk: 4 },
  签证: { status: 'in_decks', rank: 9000, in_dictionary: true, hsk: 4 },
  会议室: { status: 'none', rank: 15000, in_dictionary: true, hsk: null },
};
const VOCAB = [...Object.keys(FACTS), '的', '两次', '第一', 'abc', '你好', '这个', '可以', '三本', '十二'];
const factOf = (w: string): WordFacts => FACTS[w] ?? { status: 'none', rank: 50, in_dictionary: true, hsk: null };

const skip = VOCAB.flatMap((w) =>
  (['me', 'them', 'unknown'] as SpeakerRole[]).map((role) => ({
    word: w,
    role,
    state: { popped: ['护照'], mine: ['签证'] },
    reason: popupSkipReason(w, factOf(w), role, { ...EMPTY_POPUPS, popped: ['护照'], mine: ['签证'] }),
  })),
);

type Op =
  | { op: 'hear'; text: string; role: SpeakerRole; at: number; words: string[] }
  | { op: 'struggle'; hanzi: string; at: number; reason: 'asked' | 'english_word' }
  | { op: 'next'; at: number };

const popupCases: Array<{ ops: Op[]; results: unknown[]; final: unknown; leftovers: string[] }> = [];
const toWire = (s: PopupState) => ({
  popped: s.popped,
  mine: s.mine,
  queue: s.queue,
  heard: s.heard,
  last_shown_at: s.last_shown_at,
  missed: s.missed,
});
for (let c = 0; c < 40; c++) {
  let state: PopupState = EMPTY_POPUPS;
  let t = 1_000_000;
  const ops: Op[] = [];
  const results: unknown[] = [];
  const n = 4 + Math.floor(r() * 12);
  for (let i = 0; i < n; i++) {
    t += Math.floor(r() * 9000);
    const x = r();
    let op: Op;
    if (x < 0.55) {
      const words = Array.from({ length: 1 + Math.floor(r() * 5) }, () => pick(VOCAB));
      op = { op: 'hear', text: words.join(''), role: pick(['me', 'them', 'them', 'unknown'] as SpeakerRole[]), at: t, words };
      state = hearUtterance(state, { text: op.text, role: op.role, at: op.at }, op.words, factOf);
      results.push(toWire(state));
    } else if (x < 0.65) {
      op = { op: 'struggle', hanzi: pick(['发票', '护照', '报销']), at: t, reason: pick(['asked', 'english_word'] as const) };
      const cand: Omit<PopupCandidate, 'priority' | 'repeats'> = { hanzi: op.hanzi, sentence: '怎么说', reason: op.reason, status: factOf(op.hanzi).status, role: 'me', heard_at: op.at, pinyin: 'py', english: 'en' };
      state = addStrugglePopup(state, cand);
      results.push(toWire(state));
    } else {
      op = { op: 'next', at: t };
      const res = nextPopup(state, t);
      state = res.state;
      results.push({ state: toWire(state), popup: res.popup });
    }
    ops.push(op);
  }
  popupCases.push({ ops, results, final: toWire(state), leftovers: popupLeftovers(state).map((p) => p.hanzi) });
}

const statusIndex = (() => {
  const notes = [
    { id: 'n1', hanzi: '银行。' },
    { id: 'n2', hanzi: '发票' },
    { id: 'n3', hanzi: '发票' },
    { id: 'n4', hanzi: '' },
    { id: 'n5', hanzi: 'OK好' },
  ];
  const cards = [
    { note_id: 'n1', queue: 2, stability: 40 },
    { note_id: 'n2', queue: 2, stability: 3 },
    { note_id: 'n3', queue: 2, stability: 22 },
    { note_id: 'n5', queue: 1, stability: 99 },
    { note_id: 'nx', queue: 2, stability: 99 },
  ];
  const idx = wordStatusIndex(notes, cards);
  const ranks = new Map([['银行', 300], ['发票', 10799]]);
  const facts = ['银行', '发票', 'OK好', '报销', '咖啡'].map((w) => ({ word: w, facts: wordFacts(w, idx, ranks, (x) => x === '报销', (x) => (x === '咖啡' ? 1 : null)) }));
  return { notes, cards, index: [...idx.entries()], facts };
})();

// ---------------------------------------------------------------- struggle
const SENTENCES = [
  '报销是什么意思？', '什么意思？', '这是什么意思', '发票是什么？', '这是什么？', 'receipt 中文怎么说', 'How do you say receipt in Chinese?',
  'what does 报销 mean', 'what does tired mean?', '不好意思，再说一遍', '我听不懂', '我需要一个 receipt', 'OK 好的', 'I think so', '护照用中文怎么说？',
  '这个怎么说', "I don't understand", '你说什么？', 'pardon?', "what's the chinese for boarding pass", '我想要 check in', '他的名字是什么', '我很 tired 今天',
  'how would you say that', '签证是什么意思呀', '我没听懂你说的', '用中文怎么说 passport', 'the word for passport please',
  // Dec 2026: explicit word asks.
  '我不知道怎么说"rocket"。', 'rocket 怎么讲？', 'rocket 中文叫什么？', 'rocket中文是什么', "What's rocket in Chinese?", 'what is boarding pass in mandarin',
  "what's up", '报销是什么意思？', 'moon 咋说', '护照汉语叫什么',
];
const asks = SENTENCES.map((s) => ({ text: s, asks: detectAsks(s), english: englishWords(s) }));

// The other person's lines (the explicit "X是什么意思" rule needs the word heard just before).
const THEM_TEXTS = ['这个可以报销。', '你带护照了吗？', '签证办好了。', '发票在这里。', '嗯。'];
type SOp = { op: 'ask'; text: string; at: number } | { op: 'them'; text: string; at: number };
const struggleCases: Array<{ ops: SOp[]; fires: unknown[]; final: unknown }> = [];
const runStruggle = (ops: SOp[]) => {
  let state = EMPTY_STRUGGLE;
  const heard: TranscriptLine[] = [];
  const fires: unknown[] = [];
  for (const op of ops) {
    if (op.op === 'them') {
      state = noteThemSpoke(state, op.at);
      heard.push({ role: 'them', text: op.text, at: op.at });
      fires.push(null);
    } else {
      const out: unknown[] = [];
      for (const a of detectAsks(op.text)) {
        const res = noteAsk(state, a, op.at, isExplicitAsk(a, heard, op.at));
        state = res.state;
        out.push(res.fire);
      }
      heard.push({ role: 'me', text: op.text, at: op.at });
      fires.push(out);
    }
  }
  return { ops, fires, final: state };
};
for (let c = 0; c < 40; c++) {
  let t = 0;
  const ops: SOp[] = [];
  const n = 3 + Math.floor(r() * 10);
  for (let i = 0; i < n; i++) {
    t += Math.floor(r() * 40_000);
    if (r() < 0.35) ops.push({ op: 'them', text: pick(THEM_TEXTS), at: t });
    else ops.push({ op: 'ask', text: pick(SENTENCES), at: t });
  }
  struggleCases.push(runStruggle(ops));
}
// Jerome's test (Dec 2026), alone: three lines of his, the last asks ONCE → fires at once (→ 火箭 on the server).
struggleCases.push(runStruggle([
  { op: 'ask', text: '没有别的人。', at: 0 },
  { op: 'ask', text: '现在。', at: 4_000 },
  { op: 'ask', text: '我不知道怎么说"rocket"。', at: 8_000 },
]));

// ---------------------------------------------------------------- searching (Jev at an interval, as a router)
const explicitCases = [
  { ask: { kind: 'how_say' as const, target: 'rocket' }, heard: [] as TranscriptLine[], at: 0 },
  { ask: { kind: 'how_say' as const, target: '护照' }, heard: [], at: 0 },
  { ask: { kind: 'how_say' as const, target: null }, heard: [], at: 0 },
  { ask: { kind: 'what_means' as const, target: '报销' }, heard: [{ role: 'them' as const, text: '这个可以报销。', at: 10_000 }], at: 20_000 },
  { ask: { kind: 'what_means' as const, target: '报销' }, heard: [{ role: 'unknown' as const, text: '这个可以报销。', at: 10_000 }], at: 41_000 },
  { ask: { kind: 'what_means' as const, target: '报销' }, heard: [{ role: 'me' as const, text: '这个可以报销。', at: 10_000 }], at: 20_000 },
  { ask: { kind: 'english_word' as const, target: 'receipt' }, heard: [], at: 0 },
].map((x) => ({ ...x, out: isExplicitAsk(x.ask, x.heard, x.at) }));

const SIGNAL_TEXTS = [
  '我想，呃，去那个', '我我我想去公园。', 'the… the… 那本书。', '我想去 the the 商店。', '我想坐 rocket 去月球', '我想要一个', '我想看看。',
  '谢谢你。', '没有别的人。', '现在。', '嗯，好的。', 'um 我觉得', '我想我想去', '他他是老师。', '妈妈很好。', '我们去，', '我要去...', 'OK 好',
  '我觉得这个很', '研究研究。', '我需要一个 receipt', '  我想说  ', '',
];
const signals = SIGNAL_TEXTS.map((text) => ({ text, out: struggleSignals(text), hint: englishHint(text) }));

type QOp = { op: 'line'; text: string; at: number; explicit: boolean } | { op: 'jev'; choice: JevSearchingChoice | null; p_yes: number; at: number };
const toSearchWire = (s: SearchingState) => ({ ...s });
const searchingCases: Array<{ ops: QOp[]; results: unknown[]; final: unknown }> = [];
for (let c = 0; c < 40; c++) {
  let state = EMPTY_SEARCHING;
  let t = 0;
  const ops: QOp[] = [];
  const results: unknown[] = [];
  const n = 4 + Math.floor(r() * 16);
  for (let i = 0; i < n; i++) {
    t += Math.floor(r() * 12_000);
    if (r() < 0.6) {
      const op: QOp = { op: 'line', text: pick(SIGNAL_TEXTS), at: t, explicit: r() < 0.1 };
      ops.push(op);
      const res = noteMyLine(state, op.text, op.at, op.explicit);
      state = res.state;
      results.push({ state: toSearchWire(state), check: res.check, blocked: searchingBlocked(state, op.at) });
    } else {
      const choice = pick<JevSearchingChoice | null>(['yes', 'yes', 'partly', 'no', null]);
      const op: QOp = { op: 'jev', choice, p_yes: Math.round(r() * 100) / 100, at: t };
      ops.push(op);
      const res = routeSearching(state, choice ? { choice, p_yes: op.p_yes } : null, op.at);
      state = res.state;
      results.push({ state: toSearchWire(state), proceed: res.proceed });
    }
  }
  searchingCases.push({ ops, results, final: toSearchWire(state) });
}
// The hour's cap: JEV_ROUTED_PER_HOUR routed searches, then blocked until the first is an hour old.
const capState = Array.from({ length: JEV_ROUTED_PER_HOUR }).reduce<SearchingState>((st, _, i) => routeSearching(st, { choice: 'yes', p_yes: 1 }, i * 60_000).state, EMPTY_SEARCHING);
const cap = [JEV_ROUTED_PER_HOUR * 60_000, 3_700_000].map((at) => ({ at, out: searchingBlocked(capState, at) }));
const searchingCtx = { lines: contextLinesFor(), now: 60_000 };
function contextLinesFor() {
  return Array.from({ length: 14 }, (_, i) => ({ role: (['me', 'them', 'unknown'] as const)[i % 3], text: `line ${i}`, at: i * 4000 }));
}
const searchingContextOut = searchingContext(searchingCtx.lines, searchingCtx.now);
const whys = [
  ['how_say', 'rocket', '火箭', 'huǒjiàn', 'rocket'],
  ['what_means', '报销', '报销', 'bàoxiāo', 'to claim expenses'],
  ['what_means', '报销', '报销', '', ''],
  ['searching', null, '火箭', 'huǒjiàn', 'rocket'],
  ['searching', 'Rocket', '火箭', '', 'rocket'],
].map(([kind, target, hanzi, pinyin, english]) => ({ kind, target, hanzi, pinyin, english, out: wordFoundWhy(kind as 'how_say', target, { hanzi: hanzi!, pinyin: pinyin!, english: english! }) }));
const searching = { explicit: explicitCases, signals, cases: searchingCases, capState, cap, context: { ...searchingCtx, out: searchingContextOut }, whys };

const contextLines = Array.from({ length: 20 }, (_, i) => ({ role: pick(['me', 'them', 'unknown'] as SpeakerRole[]), text: `line ${i}`, at: i * 3000 }));
const context = { lines: contextLines, now: 60_000, out: struggleContext(contextLines, 60_000) };

const sessions = {
  switches: [['on', false], ['off', true], [null, true], ['x', false]].map(([s, f]) => ({ stored: s, fallback: f, out: storedSwitch(s as string | null, f as boolean) })),
  minutes: [
    ['2026-12-02T10:00:00.000Z', '2026-12-02T10:12:30.000Z'],
    ['2026-12-02T10:00:00.000Z', '2026-12-02T10:00:01.000Z'],
    ['2026-12-02T10:00:00.000Z', null],
    ['2026-12-02T10:00:00.000Z', '2026-12-02T09:00:00.000Z'],
    ['nope', '2026-12-02T10:00:00.000Z'],
  ].map(([a, b]) => ({ started: a, ended: b, out: sessionMinutes(a as string, b) })),
  summary: [[], ['unknown'], ['unknown', 'asked'], ['english_word', 'asked', 'unknown'], ['searching'], ['asked', 'searching', 'unknown']].map((rs) => ({ reasons: rs, out: popupSummaryLine(rs.map((x) => ({ reason: x as 'unknown' }))) })),
  labels: (['unknown', 'asked', 'english_word', 'searching'] as const).map((x) => ({ reason: x, out: popupReasonLabel(x) })),
  callLabels: [true, false].map((on) => ({ on, out: callPopupsLabel(on) })),
  numbers: ['十二', '第一', '几个', '三本', '三明治', '两', '第', '一百块', '一二三四'].map((w) => ({ word: w, out: isNumberWord(w) })),
};

const constants = {
  POPUP_MIN_GAP_MS, QUEUE_TTL_MS, QUEUE_MAX, REPEAT_WINDOW_MS, COMMON_RANK, BASIC_HSK, FUNCTION_WORDS,
  ASK_WINDOW_MS, REFIRE_MS, STRUGGLE_COOLDOWN_MS, DING_TONES,
  KEEP_AUDIO_KEY, KEEP_AUDIO_NOTE, MAX_CONVERSATION_AUDIO_BYTES, CONSENT_NOTE,
  HOW_SAY_PHRASES, JEV_INTERVAL_MS, JEV_MIN_GAP_MS, JEV_ROUTED_COOLDOWN_MS, JEV_ROUTED_PER_HOUR, JEV_CHECKS_PER_HOUR, JEV_YES_P,
  JEV_PARTLY_WINDOW_MS, JEV_CONTEXT_LINES, FIND_WORD_MIN_CONFIDENCE, FIND_WORD_MIN_CONFIDENCE_SEARCHING, ZH_FILLERS,
};

writeFileSync(
  join(OUT, 'conversation.json'),
  JSON.stringify({ constants, speechCases, speakers, skip, facts: FACTS, popupCases, statusIndex, asks, struggleCases, context, sessions, searching }),
);
