/**
 * 🎬 Bad subtitles (docs/PARTY_GAMES.md) — his phone's live transcript → the lines it sends to the room. Pure; the Lab
 * port is core/…/party/Party.kt (`PartyListen`), parity-tested.
 *
 * Soniox sends tokens (shared/transcription/soniox.ts): final ones never change, the tail may. A line is what he has said
 * since the last full stop / pause; it goes to the room as it grows (the family sees it appear) and once more when it
 * is final. Only Chinese is kept: English in the transcript is the family shouting guesses.
 */

export interface PartyLine {
  /** 1, 2, 3… within the turn. */
  id: number;
  text: string;
  final: boolean;
}

export interface ListenState {
  id: number;
  /** Final characters of the line so far. */
  pending: string;
  /** The last thing sent for this line (nothing is sent twice). */
  sent: string;
  /** The number of the last line sent from here (0 = none yet): the room's last line may be this one. */
  last: number;
}

export const EMPTY_LISTEN: ListenState = { id: 1, pending: '', sent: '', last: 0 };
/** A line longer than this is cut at a comma, so the subtitle keeps up with him. */
export const LINE_SOFT_MAX = 10;
/** …and always here. */
export const LINE_HARD_MAX = 40;
/** The most characters of one line the room takes. */
export const MAX_LINE_CHARS = 60;

const ENDS = '。！？!?；;';
const COMMAS = '，,、';

function isHan(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf);
}

/** What counts as his: Chinese characters and their punctuation; Latin letters, digits, spaces go. */
export function chineseOnly(text: string): string {
  let out = '';
  for (const ch of Array.from(text)) if (isHan(ch) || ENDS.includes(ch) || COMMAS.includes(ch)) out += ch;
  return out;
}

const hanCount = (s: string) => Array.from(s).filter(isHan).length;

/** Marks at the front of a line belong to the one before. */
function trimStart(s: string): string {
  let i = 0;
  const chars = Array.from(s);
  while (i < chars.length && !isHan(chars[i])) i++;
  return chars.slice(i).join('');
}

interface Token {
  text?: unknown;
  is_final?: unknown;
  language?: unknown;
}

/** The last line the room has (the one being said now included): what he types and what is heard next come after it. */
export function lastLineId(lines: readonly { id: number }[], live: { id: number } | null): number {
  return Math.max(0, lines[lines.length - 1]?.id ?? 0, live?.id ?? 0);
}

/**
 * Fold one Soniox message (raw JSON); the lines to send come back in order. `flush` = his turn is over. `after` = the
 * room's last line (`lastLineId`): a page reloaded in the middle of his turn, or lines he typed while the microphone was
 * away, have used numbers this state doesn't know — the room drops a line that isn't after its last.
 */
export function foldListen(state: ListenState, raw: string, flush = false, after = 0): { state: ListenState; send: PartyLine[] } {
  let tokens: Token[] = [];
  if (raw) {
    try {
      const msg = JSON.parse(raw) as { tokens?: unknown };
      if (msg && Array.isArray(msg.tokens)) tokens = msg.tokens as Token[];
    } catch {
      /* not JSON */
    }
  }
  let { id, pending, sent, last } = state;
  // The room's last line is a later one, or not this state's own: go on after it. What was already sent of ours stays there.
  // (Its own, revised to nothing, is taken again: the next words replace what was misheard.)
  if (after > id || (after === id && last !== id)) {
    if (sent) pending = '';
    sent = '';
    id = after + 1;
  }
  const send: PartyLine[] = [];
  const close = () => {
    const text = trimStart(pending);
    if (hanCount(text) > 0) {
      send.push({ id, text: Array.from(text).slice(0, MAX_LINE_CHARS).join(''), final: true });
      last = id;
      id += 1;
    }
    pending = '';
    sent = '';
  };
  let tail = '';
  for (const tok of tokens) {
    if (!tok || typeof tok.text !== 'string') continue;
    if (tok.text === '<end>' || tok.text === '<fin>') {
      if (tok.is_final === true) close();
      continue;
    }
    if (tok.language === 'en') continue;
    const text = chineseOnly(tok.text);
    if (tok.is_final !== true) {
      tail += text;
      continue;
    }
    for (const ch of Array.from(text)) {
      pending += ch;
      const n = hanCount(pending);
      if (ENDS.includes(ch) || (COMMAS.includes(ch) && n >= LINE_SOFT_MAX) || n >= LINE_HARD_MAX) close();
    }
  }
  if (flush) {
    pending += tail;
    tail = '';
    close();
  }
  const live = Array.from(trimStart(pending + tail)).slice(0, MAX_LINE_CHARS).join('');
  if (hanCount(live) > 0 && live !== sent) {
    send.push({ id, text: live, final: false });
    sent = live;
    last = id;
  }
  return { state: { id, pending, sent, last }, send };
}
