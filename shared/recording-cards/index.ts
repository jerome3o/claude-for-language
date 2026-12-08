/**
 * ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"): a whole
 * 📺 Watch video, 🎧 My audio upload or 🎙 podcast episode → suggested words, phrases and names from its
 * transcript, ticked in a sheet and added to a deck he picks. The notes made remember the recording
 * (notes.recording_ref / recording_at_ms / recording_title): the card says where it came from, and
 * 🎧 Real voices plays that recording's clips first on it.
 *
 * Pure rules shared by the worker (the deterministic "new words" of a transcript, the deck name), the
 * web app and the Lab app (`core/…/recordingcards/RecordingCards.kt`, parity-tested by
 * android-lab/parity/fixtures/recording-cards.ts).
 */
import { EMPTY_POPUPS, popupSkipReason, type WordFacts } from '../conversation/popups';
import { formatClipTime, sourcePath } from '../real-voices';
import { isWatchFileId } from '../watch/files';

/** The recordings a card can be made from — Real voices source kinds. */
export type RecordingKind = 'video' | 'upload' | 'podcast';
export const RECORDING_KINDS: readonly RecordingKind[] = ['video', 'upload', 'podcast'];

/** `video:<id>` / `upload:<id>` / `podcast:<id>` → its parts; null for anything else. */
export function parseRecordingRef(ref: string | null | undefined): { kind: RecordingKind; id: string } | null {
  if (!ref) return null;
  const at = ref.indexOf(':');
  if (at <= 0) return null;
  const kind = ref.slice(0, at);
  const id = ref.slice(at + 1);
  if (!id || !(RECORDING_KINDS as readonly string[]).includes(kind)) return null;
  return { kind: kind as RecordingKind, id };
}

export const RECORDING_KIND_ICONS: Record<RecordingKind, string> = { video: '📺', upload: '🎧', podcast: '🎙' };
export const RECORDING_KIND_NOUNS: Record<RecordingKind, string> = { video: 'video', upload: 'recording', podcast: 'episode' };

/** What a suggestion is: a new word, a phrase / expression, or a person / place the recording names. */
export type RecordingCardKind = 'word' | 'phrase' | 'name';
export const RECORDING_CARD_KINDS: readonly RecordingCardKind[] = ['word', 'phrase', 'name'];
export const RECORDING_CARD_KIND_LABELS: Record<RecordingCardKind, string> = {
  word: 'New words',
  phrase: 'Phrases & expressions',
  name: 'People & places',
};

/** The transcript line a suggestion came from. */
export interface RecordingLine {
  i: number;
  start_ms: number;
  end_ms: number;
  text: string;
  pinyin?: string | null;
  english?: string | null;
}

/** One suggestion: a whole card (CARD_STANDARD) + where it came from. */
export interface RecordingCardItem {
  id: string;
  kind: RecordingCardKind;
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts: string;
  sentence_clue?: string;
  sentence_clue_pinyin?: string;
  sentence_clue_translation?: string;
  line: RecordingLine | null;
  /** He already has a note with this spelling (left unticked). */
  already_have: boolean;
  /** Times the word is said in the recording (deterministic words), when counted. */
  count?: number;
}

export type RecordingCardsStatus = 'queued' | 'running' | 'ready' | 'failed';

/** GET /api/recording-cards/:id */
export interface RecordingCardsJob {
  id: string;
  src: string;
  kind: RecordingKind;
  status: RecordingCardsStatus;
  progress: string | null;
  error: string | null;
  title: string;
  label: string | null;
  /** The deck the sheet offers first (created when missing). */
  default_deck_name: string;
  items: RecordingCardItem[];
  created_at: string;
}

/** POST /api/recording-cards/:id/add → */
export interface RecordingCardsAdded {
  deck_id: string;
  deck_name: string;
  created: number;
  note_ids: string[];
  failed: Array<{ hanzi: string; error: string }>;
}

// ------------------------------------------------------------------ deterministic new words

/** Words the deterministic pass hands to Claude (the most said first). */
export const MAX_CANDIDATE_WORDS = 60;

export interface CandidateWord {
  hanzi: string;
  /** Times it is said. */
  count: number;
  /** Index (in `lines`) of the first line it is said in. */
  line: number;
}

/**
 * The words of a transcript he has no card for — the conversation helper's "words I don't know"
 * (shared/conversation `popupSkipReason`: Chinese, ≤ 6 characters, not a function word / number, a real
 * word, not very common) and, stricter than the helper, no note of that spelling at all (`status` 'none'),
 * whatever its state. The most said first, then in order of appearance; at most `max`.
 */
export function recordingCandidateWords(
  lines: readonly Pick<RecordingLine, 'text'>[],
  segment: (text: string) => readonly string[],
  facts: (word: string) => WordFacts,
  max: number = MAX_CANDIDATE_WORDS,
): CandidateWord[] {
  const byWord = new Map<string, CandidateWord & { order: number }>();
  const skipped = new Set<string>();
  let order = 0;
  lines.forEach((l, li) => {
    for (const w of segment(l.text || '')) {
      const hit = byWord.get(w);
      if (hit) {
        hit.count += 1;
        continue;
      }
      if (skipped.has(w)) continue;
      const f = facts(w);
      if (popupSkipReason(w, f, 'them', EMPTY_POPUPS) !== null || f.status !== 'none') {
        skipped.add(w);
        continue;
      }
      byWord.set(w, { hanzi: w, count: 1, line: li, order: order++ });
    }
  });
  return [...byWord.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, Math.max(0, max))
    .map(({ hanzi, count, line }) => ({ hanzi, count, line }));
}

// ------------------------------------------------------------------ the deck, the card's source line

export const RECORDING_DECK_NAME_MAX = 80;

/** The deck offered first: the series (a channel, a course, a podcast) when known, else the recording's title. */
export function recordingDeckName(title: string | null | undefined, label: string | null | undefined): string {
  const pick = (label ?? '').trim() || (title ?? '').trim() || 'From a recording';
  const cps = Array.from(pick.replace(/\s+/g, ' '));
  return cps.length > RECORDING_DECK_NAME_MAX ? `${cps.slice(0, RECORDING_DECK_NAME_MAX - 1).join('')}…` : cps.join('');
}

/** A note's recording fields (notes.recording_ref / recording_at_ms / recording_title). */
export interface RecordingSourceFields {
  recording_ref?: string | null;
  recording_at_ms?: number | null;
  recording_title?: string | null;
}

/** "📺 From 小欢喜 · 12:34" under a card made from a recording; null for any other card. */
export function recordingSourceLine(note: RecordingSourceFields): string | null {
  const ref = parseRecordingRef(note.recording_ref);
  if (!ref) return null;
  // One of his video files (an upload `uv_…`, played in 📺 Watch) is a video.
  const video = ref.kind === 'upload' && isWatchFileId(ref.id);
  const title = (note.recording_title ?? '').trim() || `a ${video ? 'video' : RECORDING_KIND_NOUNS[ref.kind]}`;
  const at = note.recording_at_ms;
  return `${video ? RECORDING_KIND_ICONS.video : RECORDING_KIND_ICONS[ref.kind]} From ${title}${typeof at === 'number' && at >= 0 ? ` · ${formatClipTime(at)}` : ''}`;
}

/** Where tapping that line goes (the Watch player / the Lab's episode player / the source page), at the line. */
export function recordingSourceHref(note: RecordingSourceFields, app: 'web' | 'lab'): string | null {
  const ref = parseRecordingRef(note.recording_ref);
  if (!ref) return null;
  return sourcePath(ref.kind, ref.id, Math.max(0, note.recording_at_ms ?? 0), app);
}

/** The sheet's groups, in order, without empty ones. */
export function recordingItemGroups<T extends Pick<RecordingCardItem, 'kind'>>(items: readonly T[]): Array<{ kind: RecordingCardKind; label: string; items: T[] }> {
  return RECORDING_CARD_KINDS.map((kind) => ({ kind, label: RECORDING_CARD_KIND_LABELS[kind], items: items.filter((i) => i.kind === kind) })).filter((g) => g.items.length > 0);
}

/** Ticked when the sheet opens: everything he hasn't already got. */
export function recordingItemTicked(item: Pick<RecordingCardItem, 'already_have'>): boolean {
  return !item.already_have;
}

/** "Add 12 cards" / "Pick a card". */
export function recordingAddLabel(count: number): string {
  return count === 0 ? 'Pick a card' : `Add ${count} card${count === 1 ? '' : 's'}`;
}
