/**
 * 🇬🇧 The game English check (docs/VIDEO_CALLS.md "🇨🇳 Chinese only: the English check"): while a game runs,
 * each person's OWN mic streams to Soniox real-time with language identification; this pure rule decides which
 * English counts. Jerome: "check whether any English was used to negotiate or ask what words mean … so it
 * forces you to just use Chinese."
 *
 * What counts is a STRETCH of English — consecutive final tokens Soniox labels `en` (or Latin text with no
 * label) — with at least `minWords` real words. Not counted:
 * - single loanwords and fillers ("OK", "yeah", "WeChat", "bye bye"): `ENGLISH_IGNORE_WORDS`, single letters,
 *   ALL-CAPS acronyms (KTV, VIP), a Capitalised word inside a stretch (a name: "how do you say Beijing duck"
 *   still counts for its other words);
 * - low-confidence tokens (below `minConfidence`) — background noise heard as English;
 * - very short noise: fewer than `minLetters` letters in the counted words.
 *
 * The in-person host phone (one mic, both voices, background noise) uses `ENGLISH_RULE_IN_PERSON`, stricter.
 *
 * Pure and parity-tested: the Lab port is `core/…/calls/GameEnglish.kt` (android-lab/parity/fixtures/game-english.ts).
 */

export interface EnglishRule {
  /** Counted words a stretch needs. */
  minWords: number;
  /** A word below this Soniox confidence (0–1) is dropped as noise. */
  minConfidence: number;
  /** Letters (over the counted words) a stretch needs. */
  minLetters: number;
}

/** A call: each person on their own mic. */
export const ENGLISH_RULE_CALL: EnglishRule = { minWords: 2, minConfidence: 0.5, minLetters: 5 };
/** In person: one phone hears both people and the room — stricter (follow-up, docs/VIDEO_CALLS.md). */
export const ENGLISH_RULE_IN_PERSON: EnglishRule = { minWords: 3, minConfidence: 0.7, minLetters: 9 };

/** Fillers and loanwords Chinese speakers use inside Chinese — never counted (lower case, apostrophes kept). */
export const ENGLISH_IGNORE_WORDS: readonly string[] = [
  'ok', 'okay', 'yeah', 'yep', 'yes', 'no', 'nope', 'um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'mm', 'mhm', 'ah', 'oh', 'wow',
  'haha', 'hahaha', 'hi', 'hello', 'hey', 'bye', 'byebye', 'sorry', 'pardon',
  'wechat', 'iphone', 'ipad', 'app', 'apps', 'wifi', 'ktv', 'vip', 'kfc', 'didi', 'taobao', 'alipay', 'email', 'ppt', 'pdf',
];
const IGNORE = new Set(ENGLISH_IGNORE_WORDS);

/** One English stretch that counts. */
export interface EnglishStretch {
  /** The words heard (confident ones, as Soniox wrote them), at most `MAX_ENGLISH_TEXT` characters. */
  text: string;
  /** Counted words. */
  words: number;
  /** Token times (ms since the stream started), -1 unknown. */
  start_ms: number;
  end_ms: number;
}

export const MAX_ENGLISH_TEXT = 120;

interface Word {
  text: string;
  conf: number;
  start_ms: number;
  end_ms: number;
}

export interface EnglishState {
  /** Confident words of the English run so far. */
  words: Word[];
  /** The word being built (no space after it yet). */
  cur: Word | null;
}

export const EMPTY_ENGLISH: EnglishState = { words: [], cur: null };

/** A raw Soniox token (only final ones are folded). */
export interface EnglishToken {
  text?: unknown;
  is_final?: unknown;
  language?: unknown;
  confidence?: unknown;
  start_ms?: unknown;
  end_ms?: unknown;
}

const HAN = /[㐀-鿿豈-﫿]/;
const LETTER = /[A-Za-zÀ-ɏ]/;
const isWordChar = (ch: string) => LETTER.test(ch) || ch === "'" || ch === '’';

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : -1;
}

/** Is this token English text, other text (ends the run), or neutral (spaces, punctuation, digits)? */
export function tokenKind(text: string, language: unknown): 'en' | 'other' | 'neutral' {
  if (HAN.test(text)) return 'other';
  if (!LETTER.test(text)) return 'neutral';
  const lang = typeof language === 'string' ? language.trim().toLowerCase() : '';
  return lang === '' || lang === 'en' ? 'en' : 'other';
}

/** The counted words of a run (see the file comment). */
export function countedWords(words: readonly string[]): string[] {
  const out: string[] = [];
  words.forEach((w, i) => {
    const bare = w.replace(/^['’]+|['’]+$/g, '');
    const letters = Array.from(bare).filter((c) => LETTER.test(c));
    if (letters.length < 2) return;
    if (IGNORE.has(bare.toLowerCase().replace(/’/g, "'"))) return;
    if (letters.length > 1 && letters.every((c) => c === c.toUpperCase() && c !== c.toLowerCase())) return; // KTV
    if (i > 0 && letters[0] === letters[0].toUpperCase() && letters[0] !== letters[0].toLowerCase()) return; // a name
    out.push(bare);
  });
  return out;
}

/** The stretch a finished run makes, or null when it doesn't count. */
export function stretchOf(words: readonly Word[], rule: EnglishRule): EnglishStretch | null {
  if (words.length === 0) return null;
  const counted = countedWords(words.map((w) => w.text));
  const letters = counted.reduce((n, w) => n + Array.from(w).filter((c) => LETTER.test(c)).length, 0);
  if (counted.length < rule.minWords || letters < rule.minLetters) return null;
  let text = words.map((w) => w.text).join(' ');
  if (Array.from(text).length > MAX_ENGLISH_TEXT) text = Array.from(text).slice(0, MAX_ENGLISH_TEXT).join('');
  return { text, words: counted.length, start_ms: words[0].start_ms, end_ms: words[words.length - 1].end_ms };
}

function closeWord(st: EnglishState, rule: EnglishRule): EnglishState {
  if (!st.cur) return st;
  const keep = st.cur.conf >= rule.minConfidence && st.cur.text.replace(/['’]/g, '') !== '';
  return { words: keep ? [...st.words, st.cur] : st.words, cur: null };
}

function closeRun(st: EnglishState, rule: EnglishRule, out: EnglishStretch[]): EnglishState {
  const w = closeWord(st, rule);
  const s = stretchOf(w.words, rule);
  if (s) out.push(s);
  return EMPTY_ENGLISH;
}

/** Fold FINAL tokens (non-final ones are skipped); stretches that ended come back in order. */
export function foldEnglishTokens(state: EnglishState, tokens: readonly EnglishToken[], rule: EnglishRule = ENGLISH_RULE_CALL): { state: EnglishState; stretches: EnglishStretch[] } {
  let st = state;
  const out: EnglishStretch[] = [];
  for (const tok of tokens) {
    if (!tok || typeof tok.text !== 'string' || tok.is_final !== true) continue;
    const text = tok.text;
    if (text === '<end>' || text === '<fin>') {
      st = closeRun(st, rule, out);
      continue;
    }
    const kind = tokenKind(text, tok.language);
    if (kind === 'other') {
      st = closeRun(st, rule, out);
      continue;
    }
    if (kind === 'neutral') {
      st = closeWord(st, rule);
      continue;
    }
    const conf = typeof tok.confidence === 'number' && Number.isFinite(tok.confidence) ? tok.confidence : 1;
    const ts = num(tok.start_ms);
    const te = num(tok.end_ms);
    for (const ch of Array.from(text)) {
      if (isWordChar(ch)) {
        const cur = st.cur ?? { text: '', conf, start_ms: ts, end_ms: te };
        st = { words: st.words, cur: { text: cur.text + ch, conf: Math.min(cur.conf, conf), start_ms: cur.start_ms, end_ms: te >= 0 ? te : cur.end_ms } };
      } else {
        st = closeWord(st, rule);
      }
    }
  }
  return { state: st, stretches: out };
}

/** One raw Soniox message (JSON text): its final tokens folded; `finished` ends the run. */
export function foldEnglishMessage(state: EnglishState, raw: string, rule: EnglishRule = ENGLISH_RULE_CALL): { state: EnglishState; stretches: EnglishStretch[] } {
  let msg: { tokens?: unknown; finished?: unknown };
  try {
    msg = JSON.parse(raw);
  } catch {
    return { state, stretches: [] };
  }
  if (!msg || typeof msg !== 'object') return { state, stretches: [] };
  const r = foldEnglishTokens(state, Array.isArray(msg.tokens) ? (msg.tokens as EnglishToken[]) : [], rule);
  if (msg.finished !== true) return r;
  const f = flushEnglish(r.state, rule);
  return { state: f.state, stretches: [...r.stretches, ...f.stretches] };
}

/** The stream is ending: whatever run is open is finished. */
export function flushEnglish(state: EnglishState, rule: EnglishRule = ENGLISH_RULE_CALL): { state: EnglishState; stretches: EnglishStretch[] } {
  const out: EnglishStretch[] = [];
  const st = closeRun(state, rule, out);
  return { state: st, stretches: out };
}

/** Every stretch in a list of final tokens (a whole utterance; tests and the E2E seam). */
export function englishStretchesIn(tokens: readonly EnglishToken[], rule: EnglishRule = ENGLISH_RULE_CALL): EnglishStretch[] {
  const a = foldEnglishTokens(EMPTY_ENGLISH, tokens, rule);
  return [...a.stretches, ...flushEnglish(a.state, rule).stretches];
}

/**
 * Test / E2E helper: a mixed sentence as Soniox would send it — Han runs labelled `zh`, Latin words `en`
 * (each with its leading space), all final, confidence 0.95.
 */
export function tokensForText(text: string): EnglishToken[] {
  const out: EnglishToken[] = [];
  const re = /([㐀-鿿豈-﫿]+)|([A-Za-zÀ-ɏ'’]+)|(\s+)|([^\s])/g;
  let m: RegExpExecArray | null;
  let pendingSpace = '';
  let t = 0;
  while ((m = re.exec(text))) {
    if (m[3]) {
      pendingSpace = ' ';
      continue;
    }
    const piece = m[0];
    const language = m[1] ? 'zh' : m[2] ? 'en' : undefined;
    out.push({ text: (m[2] ? pendingSpace : '') + piece, is_final: true, ...(language ? { language } : {}), confidence: 0.95, start_ms: t, end_ms: t + 200 });
    t += 200;
    pendingSpace = '';
  }
  return out;
}
