/**
 * 💬 Conversation helper — "words I don't know" (docs/CONVERSATION_HELPER.md). DETERMINISTIC: no
 * model call. Each finished utterance is segmented on the device (shared/chinese/segment.ts) and
 * every word is checked against the learner's own cards (`known` = a mature card, as on the
 * character sheet, shared/chars/status.ts) and the shipped frequency list. A word that survives the
 * rules becomes a CANDIDATE; `nextPopup` shows at most one every POPUP_MIN_GAP_MS, the rest wait in a
 * short queue (a word the other person says again within REPEAT_WINDOW_MS jumps ahead).
 *
 * Pure and serialisable; the Lab app's port is `core/…/conversation/ConversationPopups.kt`,
 * parity-tested by `android-lab/parity/fixtures/conversation.ts`.
 */
import { masteryLevel } from '../progress/mastery';
import { isHanCodePoint, noteKey } from '../progress/known';
import { MEASURE_WORDS, NUMERALS } from '../chinese/segment';
import type { SpeakerRole } from './speech';

/** At most one pop-up this often (ms); the rest queue. */
export const POPUP_MIN_GAP_MS = 6_000;
/** How long a pop-up stays on screen before it fades (ms). */
export const POPUP_SHOW_MS = 7_000;
/** A word heard again within this long counts as repeated (it jumps the queue). */
export const REPEAT_WINDOW_MS = 30_000;
/** A queued word older than this is dropped — the conversation has moved on. */
export const QUEUE_TTL_MS = 25_000;
/** At most this many words wait. */
export const QUEUE_MAX = 6;
/** Words ranked this common or more (wordfreq rank, 1 = 的) are never popped. */
export const COMMON_RANK = 1000;
/**
 * …nor HSK 1–2 words, whatever their rank: the shipped frequency list counts mostly WRITTEN text and
 * undercounts speech (你好 ranks 2,399, 咖啡 2,548 — "An HSK word is never Rare" for the same reason).
 */
export const BASIC_HSK = 2;
/** Longest word popped, in characters (longer = a phrase the segmenter glued). */
export const MAX_POPUP_CHARS = 6;

/**
 * Function words, particles, pronouns and fillers — never popped, whatever their rank. Most are in
 * the top COMMON_RANK anyway; the list keeps the rule stable if the frequency list changes.
 */
export const FUNCTION_WORDS: readonly string[] = [
  '的', '了', '是', '在', '和', '吗', '呢', '吧', '啊', '也', '就', '都', '很', '还', '又', '才', '把', '被', '给', '跟',
  '对', '从', '向', '往', '让', '比', '而', '但', '但是', '因为', '所以', '如果', '虽然', '可是', '然后', '还是', '或者',
  '而且', '就是', '不是', '没有', '这个', '那个', '这样', '那样', '什么', '怎么', '为什么', '哪', '哪里', '哪儿', '这儿',
  '那儿', '这里', '那里', '一个', '一些', '一下', '一点', '一点儿', '我们', '你们', '他们', '她们', '它们', '自己', '大家',
  '嗯', '哦', '哈', '哈哈', '哎', '呀', '啦', '嘛', '喔', '噢', '唉', '嘿', '喂', '哇', '欸', '呃', '额', '嗯嗯', '对对',
  '好的', '是的', '那么', '这么', '其实', '反正', '可能', '应该', '已经', '正在', '可以', '不要', '的话', '着', '过',
  '地', '得', '之', '与', '及', '或', '个', '些', '每', '各', '某', '其', '此', '该',
  '你好', '您好', '谢谢', '再见', '不客气', '没关系', '对不起', '不好意思', '没事', '拜拜',
];
const FUNCTION_SET = new Set(FUNCTION_WORDS);

export type WordStatus = 'known' | 'in_decks' | 'none';

/** What the device knows about one word (built per session from its cards, the lists and dictionary). */
export interface WordFacts {
  status: WordStatus;
  /** wordfreq rank (1 = most common), null when the word is not in the shipped list. */
  rank: number | null;
  /** A real word: in the word list or the dictionary (a name / a mis-hearing usually isn't). */
  in_dictionary: boolean;
  /** HSK level from the word-tag lexicon (shared/cards/word-tags.ts), null when it isn't an HSK word. */
  hsk: number | null;
}

/**
 * Why a word popped: `unknown` (the other person said it), `asked` (he asked for it: an explicit ask, or the
 * old two-ask rule), `english_word` (the two-ask rule on an English word inside his Chinese), `searching` (Jev
 * thought he was searching for a word, and the word search found it — docs/CONVERSATION_HELPER.md).
 */
export type PopupReason = 'unknown' | 'asked' | 'english_word' | 'searching';

export interface PopupCandidate {
  hanzi: string;
  /** The utterance it was heard in. */
  sentence: string;
  reason: PopupReason;
  status: WordStatus;
  /** Who said it. */
  role: SpeakerRole;
  /** When it was (last) heard, ms. */
  heard_at: number;
  /** How many times the other person said it within REPEAT_WINDOW_MS. */
  repeats: number;
  /** A struggle pop-up (shown before any unknown word, regardless of the gap). */
  priority: boolean;
  /** Filled by the struggle check (the model) or the device dictionary later; '' = not yet. */
  pinyin: string;
  english: string;
}

export interface PopupState {
  /** Words already popped this session (never again). */
  popped: string[];
  /** Words the learner said himself (he knows them). */
  mine: string[];
  queue: PopupCandidate[];
  /** Candidate words heard recently (for the repeat rule). */
  heard: Array<{ word: string; at: number }>;
  last_shown_at: number | null;
  /**
   * Candidates that never got their turn (went stale or pushed out of a full queue): not shown live,
   * but they go on the list afterwards (`popupLeftovers`).
   */
  missed: PopupCandidate[];
}

export const EMPTY_POPUPS: PopupState = { popped: [], mine: [], queue: [], heard: [], last_shown_at: null, missed: [] };

function addMissed(missed: PopupCandidate[], gone: readonly PopupCandidate[]): PopupCandidate[] {
  const out = [...missed];
  for (const c of gone) if (!out.some((m) => m.hanzi === c.hanzi)) out.push(c);
  return out;
}

/**
 * After the conversation: the words heard but never shown (missed, then still queued), in the order
 * they were heard, without the ones that popped or that he said himself.
 */
export function popupLeftovers(state: PopupState): PopupCandidate[] {
  const all = addMissed(state.missed, state.queue).filter((c) => !state.popped.includes(c.hanzi) && !state.mine.includes(c.hanzi));
  return [...all].sort((a, b) => a.heard_at - b.heard_at);
}

export type SkipReason =
  | 'not_chinese'
  | 'too_long'
  | 'function_word'
  | 'number'
  | 'not_in_dictionary'
  | 'common'
  | 'known'
  | 'mine'
  | 'popped';

function allHan(word: string): boolean {
  if (!word) return false;
  for (const ch of Array.from(word)) if (!isHanCodePoint(ch.codePointAt(0)!)) return false;
  return true;
}

/** 三, 十二, 两次, 第一, 几个, 三本 — a number with at most one measure word. */
export function isNumberWord(word: string): boolean {
  const chars = Array.from(word);
  let i = 0;
  if (chars[0] === '第') i = 1;
  let digits = 0;
  while (i < chars.length && (NUMERALS.includes(chars[i]) || chars[i] === '几')) {
    i++;
    digits++;
  }
  if (digits === 0) return false;
  if (i < chars.length && MEASURE_WORDS.includes(chars[i])) i++;
  return i === chars.length;
}

/** Why a word is NOT a candidate (null = it is). The order is the order the rules are checked in. */
export function popupSkipReason(word: string, facts: WordFacts, role: SpeakerRole, state: PopupState): SkipReason | null {
  if (!allHan(word)) return 'not_chinese';
  if (Array.from(word).length > MAX_POPUP_CHARS) return 'too_long';
  if (FUNCTION_SET.has(word)) return 'function_word';
  if (isNumberWord(word)) return 'number';
  if (!facts.in_dictionary) return 'not_in_dictionary';
  if ((facts.rank !== null && facts.rank <= COMMON_RANK) || (facts.hsk !== null && facts.hsk <= BASIC_HSK)) return 'common';
  if (facts.status === 'known') return 'known';
  if (role === 'me' || state.mine.includes(word)) return 'mine';
  if (state.popped.includes(word)) return 'popped';
  return null;
}

/** Queue order: struggle pop-ups first, then repeated words, then the most recently heard. */
function byPriority(a: PopupCandidate, b: PopupCandidate): number {
  if (a.priority !== b.priority) return a.priority ? -1 : 1;
  if (a.repeats !== b.repeats) return b.repeats - a.repeats;
  return b.heard_at - a.heard_at;
}

/**
 * One finished utterance: its words (segmented by the caller, in order) go through the rules.
 * The learner's own words are remembered as "mine" (and leave the queue).
 */
export function hearUtterance(
  state: PopupState,
  utterance: { text: string; role: SpeakerRole; at: number },
  words: readonly string[],
  facts: (word: string) => WordFacts,
): PopupState {
  const at = utterance.at;
  let mine = state.mine;
  let queue = state.queue;
  let heard = state.heard.filter((h) => at - h.at <= REPEAT_WINDOW_MS);
  if (utterance.role === 'me') {
    const said = words.filter(allHan);
    mine = [...mine, ...said.filter((w, i) => !mine.includes(w) && said.indexOf(w) === i)];
    queue = queue.filter((c) => !said.includes(c.hanzi) || c.priority);
    return { ...state, mine, queue, heard, missed: state.missed.filter((c) => !said.includes(c.hanzi)) };
  }
  const seen = new Set<string>();
  for (const word of words) {
    if (seen.has(word)) continue;
    seen.add(word);
    const f = facts(word);
    if (popupSkipReason(word, f, utterance.role, { ...state, mine, queue }) !== null) continue;
    const repeated = heard.some((h) => h.word === word);
    heard = [...heard, { word, at }];
    const existing = queue.findIndex((c) => c.hanzi === word);
    if (existing >= 0) {
      const c = queue[existing];
      queue = queue.map((q, i) => (i === existing ? { ...c, heard_at: at, sentence: utterance.text, repeats: c.repeats + 1 } : q));
      continue;
    }
    queue = [
      ...queue,
      {
        hanzi: word,
        sentence: utterance.text,
        reason: 'unknown',
        status: f.status,
        role: utterance.role,
        heard_at: at,
        repeats: repeated ? 2 : 1,
        priority: false,
        pinyin: '',
        english: '',
      },
    ];
  }
  queue = [...queue].sort(byPriority);
  let missed = state.missed;
  if (queue.length > QUEUE_MAX) {
    const priority = queue.filter((c) => c.priority);
    const rest = queue.filter((c) => !c.priority);
    const keep = Math.max(0, QUEUE_MAX - priority.length);
    missed = addMissed(missed, rest.slice(keep));
    queue = [...priority, ...rest.slice(0, keep)];
  }
  return { ...state, mine, queue, heard, missed };
}

/** A struggle pop-up (the check said show it): first in the queue, shown without waiting for the gap. */
export function addStrugglePopup(state: PopupState, popup: Omit<PopupCandidate, 'priority' | 'repeats'>): PopupState {
  if (state.popped.includes(popup.hanzi)) return state;
  const queue = [{ ...popup, priority: true, repeats: 1 }, ...state.queue.filter((c) => c.hanzi !== popup.hanzi)];
  return { ...state, queue };
}

/**
 * Time to show one? A struggle pop-up shows at once; anything else waits POPUP_MIN_GAP_MS after the
 * last pop-up. Words older than QUEUE_TTL_MS are dropped first.
 */
export function nextPopup(state: PopupState, now: number): { state: PopupState; popup: PopupCandidate | null } {
  const fresh = (c: PopupCandidate) => c.priority || now - c.heard_at <= QUEUE_TTL_MS;
  const queue = state.queue.filter(fresh);
  const missed = queue.length === state.queue.length ? state.missed : addMissed(state.missed, state.queue.filter((c) => !fresh(c)));
  const head = queue[0];
  const gapOk = state.last_shown_at === null || now - state.last_shown_at >= POPUP_MIN_GAP_MS;
  if (!head || (!head.priority && !gapOk)) return { state: { ...state, queue, missed }, popup: null };
  return {
    state: { ...state, queue: queue.slice(1), popped: [...state.popped, head.hanzi], last_shown_at: now, missed: missed.filter((m) => m.hanzi !== head.hanzi) },
    popup: head,
  };
}

// ------------------------------------------------------------------ the learner's cards

export interface StatusNote {
  id: string;
  hanzi: string;
}
export interface StatusCard {
  note_id: string;
  /** 0 NEW, 1 LEARNING, 2 REVIEW, 3 RELEARNING. */
  queue: number;
  stability: number;
}

/**
 * Spelling (`noteKey`) → status from every note and card on the device, built once per session:
 * known = some note with that spelling has a mature card (charWordRows' rule), in_decks = a note
 * but no mature card; a spelling missing from the map is `none`.
 */
export function wordStatusIndex(notes: readonly StatusNote[], cards: readonly StatusCard[]): Map<string, WordStatus> {
  const keyOf = new Map<string, string>();
  const out = new Map<string, WordStatus>();
  for (const n of notes) {
    const k = noteKey(n.hanzi);
    if (!k) continue;
    keyOf.set(n.id, k);
    if (!out.has(k)) out.set(k, 'in_decks');
  }
  for (const c of cards) {
    const k = keyOf.get(c.note_id);
    if (k && masteryLevel(c.queue, c.stability) === 'mastered') out.set(k, 'known');
  }
  return out;
}

/** The facts of one word from the session's index, rank list and dictionary test. */
export function wordFacts(
  word: string,
  statuses: ReadonlyMap<string, WordStatus>,
  ranks: ReadonlyMap<string, number>,
  inDictionary: (word: string) => boolean,
  hsk: (word: string) => number | null = () => null,
): WordFacts {
  const level = hsk(word);
  return {
    status: statuses.get(noteKey(word)) ?? 'none',
    rank: ranks.get(word) ?? null,
    in_dictionary: ranks.has(word) || level !== null || inDictionary(word),
    hsk: level,
  };
}

/** "Heard 4 words · 2 you asked about" — the summary line. */
export function popupSummaryLine(words: readonly { reason: PopupReason }[]): string {
  const n = words.length;
  if (n === 0) return 'No new words this time';
  const asked = words.filter((w) => w.reason === 'asked' || w.reason === 'english_word').length;
  const searching = words.filter((w) => w.reason === 'searching').length;
  let line = `${n} new word${n === 1 ? '' : 's'}`;
  if (asked > 0) line += ` · ${asked} you asked about`;
  if (searching > 0) line += ` · ${searching} you were looking for`;
  return line;
}

/** The small label above a pop-up. */
export function popupReasonLabel(reason: PopupReason): string {
  if (reason === 'asked') return 'You asked about this';
  if (reason === 'english_word') return 'In Chinese';
  if (reason === 'searching') return 'Looking for this?';
  return 'New word';
}
