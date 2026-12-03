/**
 * 💬 Conversation helper — "he's struggling" (docs/CONVERSATION_HELPER.md). Cheap and
 * CONSERVATIVE, in two steps:
 *
 *  1. Rules on the LEARNER's own speech (`detectAsks`): 什么意思 / 是什么 / 怎么说 / 再说一遍 /
 *     听不懂 / "what does … mean" / "how do you say …", or an English word inside his Chinese.
 *  2. `noteAsk` — an EXPLICIT word ask (`isExplicitAsk`: "how do you say rocket", "rocket 中文怎么说",
 *     "X是什么意思" about a word just heard) fires AT ONCE (Dec 2026: Jerome, alone, said "我不知道怎么说
 *     'rocket'" once and nothing came). Anything else — Jerome: "let me ask a couple of times first" —: the
 *     FIRST ask never fires. It fires on the second ask about the same word (or English word) within ASK_WINDOW_MS,
 *     or — for an ask with no word in it ("什么意思？", "再说一遍") — on a second ask after the other
 *     person has spoken in between (they explained and he still asks). Once fired, the same thing
 *     doesn't fire again for REFIRE_MS, and nothing fires within STRUGGLE_COOLDOWN_MS of the last.
 *
 * Only when it fires does the device send the last ~30 s of the transcript to one small model check
 * (`POST /api/conversation-help/struggle`), which answers with a high bar. Pure; Lab port
 * `core/…/conversation/ConversationStruggle.kt`, parity-tested.
 */
import { isHanCodePoint } from '../progress/known';

export type AskKind = 'what_means' | 'how_say' | 'repeat' | 'not_understood' | 'english_word';

export interface Ask {
  kind: AskKind;
  /** The word asked about: Han text, or a lower-case English word; null = not named. */
  target: string | null;
}

/** A second ask within this long counts. */
export const ASK_WINDOW_MS = 120_000;
/** The same thing never fires twice within this long. */
export const REFIRE_MS = 180_000;
/** Nothing fires within this long of the last firing. */
export const STRUGGLE_COOLDOWN_MS = 10_000;
/** How much of the transcript goes to the check. */
export const STRUGGLE_CONTEXT_MS = 30_000;
/** …and at most this many lines of it. */
export const STRUGGLE_CONTEXT_LINES = 12;

/** English words that are fillers, not a word he's missing. */
export const ENGLISH_FILLERS: readonly string[] = [
  'ok', 'okay', 'yeah', 'yes', 'yep', 'no', 'nope', 'um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'mm', 'oh', 'ah',
  'so', 'like', 'sorry', 'haha', 'wow', 'hi', 'hello', 'bye', 'thanks', 'thank', 'you', 'the', 'a', 'an', 'and', 'or',
  'i', 'is', 'it', 'what', 'well', 'right', 'sure', 'cool', 'nice', 'wait', 'oops', 'huh', 'hey', 'please',
];
const FILLER_SET = new Set(ENGLISH_FILLERS);

/** Demonstratives / pronouns that make "X是什么" an ordinary question, not "what does X mean". */
const NOT_A_TARGET_START = '这那你我他她它谁哪';
const LANGUAGE_WORDS = ['用中文', '用汉语', '用普通话', '中文', '汉语', '普通话', '的话'];
/**
 * "How do you say …" in Chinese, the first one found wins: 怎么说 / 怎么讲 / 咋说, and "<English> 中文叫什么 /
 * 中文是什么" (a 是什么 inside these is not a "what does X mean").
 */
export const HOW_SAY_PHRASES: readonly string[] = ['怎么说', '怎么讲', '咋说', '中文叫什么', '汉语叫什么', '中文是什么', '汉语是什么'];

function isHan(ch: string): boolean {
  return isHanCodePoint(ch.codePointAt(0)!);
}

function isAsciiLetter(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
}

/** The run of Han characters ending right before index `end` (code-point array), at most `max` long. */
function hanBefore(chars: readonly string[], end: number, max: number): string {
  let i = end;
  while (i > 0 && isHan(chars[i - 1]) && end - (i - 1) <= max) i--;
  return chars.slice(i, end).join('');
}

function stripLanguageWords(s: string): string {
  let t = s;
  for (const w of LANGUAGE_WORDS) {
    if (t.endsWith(w)) t = t.slice(0, t.length - w.length);
  }
  for (const w of LANGUAGE_WORDS) {
    if (t.startsWith(w)) t = t.slice(w.length);
  }
  return t;
}

function indexOfCp(chars: readonly string[], needle: string): number {
  const n = Array.from(needle);
  outer: for (let i = 0; i + n.length <= chars.length; i++) {
    for (let j = 0; j < n.length; j++) if (chars[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}

/** Latin words (letters and apostrophes / hyphens inside), lower-cased, in order. */
export function englishWords(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const inner = (ch === "'" || ch === '-') && cur !== '' && i + 1 < chars.length && isAsciiLetter(chars[i + 1]);
    if (isAsciiLetter(ch) || inner) cur += ch;
    else {
      if (cur) out.push(cur.toLowerCase());
      cur = '';
    }
  }
  if (cur) out.push(cur.toLowerCase());
  return out;
}

function longestHanRun(chars: readonly string[]): string {
  let best = '';
  let cur = '';
  for (const ch of chars) {
    if (isHan(ch)) cur += ch;
    else {
      if (Array.from(cur).length > Array.from(best).length) best = cur;
      cur = '';
    }
  }
  return Array.from(cur).length > Array.from(best).length ? cur : best;
}

function hasHan(text: string): boolean {
  return Array.from(text).some(isHan);
}

/** The words after a lower-cased English lead-in, up to `max` words, fillers trimmed off the end. */
function englishAfter(lower: string, lead: string, max: number): string | null {
  const at = lower.indexOf(lead);
  if (at < 0) return null;
  const words = englishWords(lower.slice(at + lead.length)).slice(0, max);
  const stop = ['mean', 'means', 'in', 'chinese', 'mandarin', 'again'];
  const cut = words.findIndex((w) => stop.includes(w));
  // "that" / "this" name nothing; fillers ("please") aren't part of the word.
  const kept = (cut >= 0 ? words.slice(0, cut) : words).filter((w) => !FILLER_SET.has(w) && w !== 'that' && w !== 'this');
  if (kept.length === 0) return null;
  return kept.join(' ');
}

/**
 * The asks in one utterance of the learner's. At most one of each kind; the English-word rule only
 * for an utterance that has Chinese in it and no other ask.
 */
export function detectAsks(text: string): Ask[] {
  const out: Ask[] = [];
  const chars = Array.from(text);
  const lower = text.toLowerCase();

  // 什么意思 — "X (是)什么意思": X = the Han run right before (是 dropped).
  const meaning = indexOfCp(chars, '什么意思');
  if (meaning >= 0) {
    let end = meaning;
    if (end > 0 && chars[end - 1] === '是') end--;
    const x = hanBefore(chars, end, 6);
    const target = x && !NOT_A_TARGET_START.includes(Array.from(x)[0]) ? x : null;
    out.push({ kind: 'what_means', target });
  } else {
    // "X是什么" in a short question — X a word, not 这 / 那 / 你的…
    const shi = indexOfCp(chars, '是什么');
    const hanCount = chars.filter(isHan).length;
    const langAsk = HOW_SAY_PHRASES.some((p) => p.endsWith('是什么') && indexOfCp(chars, p) >= 0);
    if (shi > 0 && hanCount <= 10 && !langAsk) {
      const x = hanBefore(chars, shi, 4);
      if (Array.from(x).length >= 2 && !NOT_A_TARGET_START.includes(Array.from(x)[0])) out.push({ kind: 'what_means', target: x });
    }
  }
  if (!out.some((a) => a.kind === 'what_means') && (lower.includes('what does ') || lower.includes('what do you mean by '))) {
    // "what does 加油 mean" names Chinese; "what does tired mean" names English.
    const han = longestHanRun(chars);
    const t = han || englishAfter(lower, 'what does ', 3) || englishAfter(lower, 'what do you mean by ', 3);
    out.push({ kind: 'what_means', target: t || null });
  }

  // 怎么说 — "apple 中文怎么说" / "X用中文怎么说" / "rocket 中文叫什么" / "how do you say …"
  let how = -1;
  let howLen = 0;
  for (const p of HOW_SAY_PHRASES) {
    const at = indexOfCp(chars, p);
    if (at >= 0) {
      how = at;
      howLen = Array.from(p).length;
      break;
    }
  }
  if (how >= 0) {
    const eng = englishWords(chars.slice(0, how).join('')).filter((w) => !FILLER_SET.has(w));
    let target: string | null = eng.length ? eng.slice(-3).join(' ') : null;
    if (target === null) {
      const x = stripLanguageWords(hanBefore(chars, how, 8));
      target = x && !NOT_A_TARGET_START.includes(Array.from(x)[0]) && x !== '这个' ? x : null;
    }
    if (target === null) {
      // "用中文怎么说 passport": the English after it.
      const after = englishWords(chars.slice(how + howLen).join('')).filter((w) => !FILLER_SET.has(w));
      if (after.length > 0) target = after.slice(0, 3).join(' ');
    }
    out.push({ kind: 'how_say', target });
  } else {
    const t =
      englishAfter(lower, 'how do you say ', 3) ??
      englishAfter(lower, 'how do i say ', 3) ??
      englishAfter(lower, 'how would you say ', 3) ??
      englishAfter(lower, "what's the chinese for ", 3) ??
      englishAfter(lower, 'what is the chinese for ', 3) ??
      englishAfter(lower, 'the word for ', 3) ??
      // "what's rocket in Chinese" (the English up to "in")
      (lower.includes(' in chinese') || lower.includes(' in mandarin')
        ? englishAfter(lower, "what's ", 3) ?? englishAfter(lower, 'what is ', 3)
        : null);
    if (t !== null) out.push({ kind: 'how_say', target: t });
  }

  // Say it again.
  const again = ['再说一遍', '再说一次', '再说一下', '请再说', '你说什么', 'say that again', 'say it again', 'repeat that', 'pardon'];
  if (again.some((p) => (isHan(Array.from(p)[0]) ? indexOfCp(chars, p) >= 0 : lower.includes(p)))) out.push({ kind: 'repeat', target: null });

  // Didn't understand.
  const lost = ['听不懂', '没听懂', '不明白', '没明白', '不太懂', '我不懂', '没懂', "don't understand", 'do not understand', "didn't understand", "didn't get that"];
  if (lost.some((p) => (isHan(Array.from(p)[0]) ? indexOfCp(chars, p) >= 0 : lower.includes(p)))) out.push({ kind: 'not_understood', target: null });

  // An English word inside his Chinese: he's missing the Chinese for it.
  // (Not when the utterance is already an ask: its English is the ask's own words.)
  if (hasHan(text) && out.length === 0) {
    const words = englishWords(text).filter((w) => w.length >= 2 && !FILLER_SET.has(w));
    if (words.length > 0 && words.length <= 3) out.push({ kind: 'english_word', target: words.join(' ') });
  }
  return out;
}

// ------------------------------------------------------------------ "let me ask a couple of times"

export interface StruggleAsk {
  key: string;
  kind: AskKind;
  target: string | null;
  at: number;
  /** The other person spoke after this ask. */
  them_after: boolean;
}

export interface StruggleState {
  asks: StruggleAsk[];
  /** key → when it last fired. */
  fired: Array<{ key: string; at: number }>;
  last_fired_at: number | null;
}

export const EMPTY_STRUGGLE: StruggleState = { asks: [], fired: [], last_fired_at: null };

export interface StruggleFire {
  kind: AskKind;
  target: string | null;
  /** How many times he has asked about it in the window, this one included. */
  asks: number;
  /** An explicit word ask that fired at once (`isExplicitAsk`): the word-finding call answers it. */
  explicit: boolean;
}

/**
 * A DIRECT question for one word — it fires at once, no second ask (the "not too eager" rule is about
 * GUESSING he struggles, not about a question he asked):
 *  - how_say with an English word or phrase ("rocket 中文怎么说", "how do you say rocket", "我不知道怎么说
 *    'rocket'", "what's rocket in Chinese");
 *  - what_means about a Chinese word he has just HEARD: the word is in a line of the other person's (or of
 *    an unknown speaker's) in the last STRUGGLE_CONTEXT_MS ("报销是什么意思？" right after 这个可以报销).
 * `heard` = the lines BEFORE this one.
 */
export function isExplicitAsk(ask: Ask, heard: readonly TranscriptLine[], at: number): boolean {
  if (ask.target === null) return false;
  if (ask.kind === 'how_say') return Array.from(ask.target).some(isAsciiLetter);
  if (ask.kind === 'what_means' && hasHan(ask.target)) {
    const t = ask.target;
    return heard.some((l) => l.role !== 'me' && at - l.at <= STRUGGLE_CONTEXT_MS && l.text.includes(t));
  }
  return false;
}

/** The other person said something: every pending ask has now been "explained". */
export function noteThemSpoke(state: StruggleState, at: number): StruggleState {
  return { ...state, asks: state.asks.filter((a) => at - a.at <= ASK_WINDOW_MS).map((a) => (a.them_after ? a : { ...a, them_after: true })) };
}

function keyOf(ask: Ask): string {
  return ask.target === null ? '*' : `${ask.kind === 'english_word' || ask.kind === 'how_say' ? 'say' : 'mean'}:${ask.target}`;
}

/**
 * One ask of his. Fires (once) when:
 *  - it is `explicit` (`isExplicitAsk`) — at once, whatever came before; only the same word fired within
 *    REFIRE_MS holds it back (the global STRUGGLE_COOLDOWN_MS does not: he asked), or
 *  - it names a word and he asked about the same word before within ASK_WINDOW_MS, or
 *  - it names nothing ("什么意思？") and an earlier ask in the window was followed by the other
 *    person speaking (they explained and he still asks) — then it is about that earlier ask's word.
 */
export function noteAsk(state: StruggleState, ask: Ask, at: number, explicit = false): { state: StruggleState; fire: StruggleFire | null } {
  const asks = state.asks.filter((a) => at - a.at <= ASK_WINDOW_MS);
  const fired = state.fired.filter((f) => at - f.at <= REFIRE_MS);
  let key = keyOf(ask);
  let target = ask.target;
  let kind = ask.kind;
  let prior: StruggleAsk[];
  if (ask.target !== null) {
    prior = asks.filter((a) => a.key === key);
  } else {
    prior = asks.filter((a) => a.them_after);
    // A bare follow-up is about the most recent named ask, if any.
    const named = [...prior].reverse().find((a) => a.target !== null);
    if (named) {
      key = named.key;
      target = named.target;
      kind = named.kind;
    }
  }
  const record: StruggleAsk = { key, kind, target, at, them_after: false };
  const next: StruggleState = { asks: [...asks, record], fired, last_fired_at: state.last_fired_at };
  const direct = explicit && ask.target !== null;
  const cooling = !direct && state.last_fired_at !== null && at - state.last_fired_at < STRUGGLE_COOLDOWN_MS;
  if ((prior.length === 0 && !direct) || cooling || fired.some((f) => f.key === key)) return { state: next, fire: null };
  return {
    state: { asks: next.asks.filter((a) => a.key !== key), fired: [...fired, { key, at }], last_fired_at: at },
    fire: { kind, target, asks: prior.length + 1, explicit: direct },
  };
}

export interface TranscriptLine {
  role: 'me' | 'them' | 'unknown';
  text: string;
  at: number;
}

/** The context sent to the check: the last STRUGGLE_CONTEXT_MS, at most STRUGGLE_CONTEXT_LINES lines. */
export function struggleContext(lines: readonly TranscriptLine[], now: number): TranscriptLine[] {
  return lines.filter((l) => now - l.at <= STRUGGLE_CONTEXT_MS).slice(-STRUGGLE_CONTEXT_LINES);
}
