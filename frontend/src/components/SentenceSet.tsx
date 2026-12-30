import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalNoteSentence } from '../db/database';
import {
  getLocalNoteSentences,
  generateAndStoreSentenceSet,
  putLocalNoteSentences,
  clearLocalNoteSentences,
  cacheSentenceAudio,
  resetSentenceSetSyncCursor,
  getSentenceExplanation,
  getCachedTextExplanation,
  getSentenceTranslation,
  cachedSentenceTranslation,
  awaitSentenceAudio,
  ensureSentenceAudio,
  SENTENCE_AUDIO_COMING_LABEL,
} from '../services/sentence-sets';
import { devicePinyinLine } from '../utils/autoPinyin';
import { isEffectivelyOffline } from '../services/offlineMode';
import { SentenceBriefExplanation } from '../types';
import { fetchNoteSentences, deleteNoteSentenceSet, API_BASE } from '../api/client';
import { useNoteAudio } from '../hooks/useAudio';
import { useNetwork } from '../contexts/NetworkContext';
import { AddChunkModal, Chunk } from './AddChunkModal';
import { SentenceWordBreakdown } from './SentenceWordBreakdown';
import { track } from '../services/analytics';
import { sentencePractiseMode } from '@shared/study/sentencePractise';
import { type RoundRowMark } from '@shared/study/sentenceRound';
import { answerSentenceOrder, questionSentenceKeys } from '@shared/study/answerOrder';
import { SentenceMicButton, SentencePractiseOutcome, SentenceStopBar, useSentencePractise } from './study/SentencePractise';
import {
  SENTENCE_HIDDEN_TOAST,
  SENTENCE_HIDE_TITLE,
  SENTENCE_SHOW_AGAIN,
  sentenceHistoryKey,
  showHiddenLabel,
  type SentenceHideReason,
} from '@shared/study/sentenceHistory';
import { hideSentence, recordSentenceAttempt, unhideSentence, useSentenceStats } from '../services/sentencePractice';
import { useLongPress } from './chat/useLongPress';
import { UndoToast } from './upNext/UpNextBoard';
import { SentenceHideSheet } from './study/SentenceHideSheet';
import { useSentenceNewAudio } from './study/useSentenceNewAudio';
import { naturalSentencesFirst } from '@shared/study/sentenceFocus';
import { sentenceLevel, SENTENCE_LEVEL_LABELS } from '@shared/study/sentenceLevel';
import { canonicalSentenceKey, isCardSentenceRow, withCardSentence, type NoteCardSentenceFields } from '@shared/study/cardSentence';
import { unseenWordLabel, unseenWordMarksInSentence } from '@shared/study/unseenWords';
import { unseenContext, useUnseenWords } from '../services/unseenWords';
import { ExplorableText } from './explorer/ExplorableText';

/**
 * A note's sentence set: several example sentences for one word, ordered from
 * a very simple structure to a properly complex one — natural sentences in
 * everyday contexts and the word's usual collocations. Older sets also hold
 * sentences written around a word sharing a character or an easily-confused
 * neighbour (focus shared_character / contrast): they are listed last
 * (shared/study/sentenceFocus.ts) and never come in the Sentence round.
 *
 * Reads come from IndexedDB so the whole set — audio included — works offline.
 * Only generation needs a connection.
 *
 * On the study card the list is always there, under the meaning, but every
 * row starts blank: you listen first (▶ on the right), then tap the row to
 * uncover the Chinese, then the pinyin, then the English — a listening
 * exercise by default. The EN button on the left flips a row to English-first
 * for the reverse exercise: the translation goes up alone, and the taps then
 * uncover the Chinese and pinyin so you translate back before checking.
 * "Show all" opens everything for the current card.
 */

/** A collapsed row's words (Lab `SENTENCE_TAP_TO_REVEAL` in ui/study/Sentences.kt). */
export const SENTENCE_TAP_TO_REVEAL = 'Tap to reveal';

/**
 * The focus badges an open row carries. How HARD a sentence is is no longer a focus ("Complex" was the generator's
 * tag): every open row shows its level instead — Simple · Medium · Complex (shared/study/sentenceLevel.ts), the
 * same pill as on the listening card's question (Lab: ui/study/Sentences.kt).
 */
const FOCUS_LABELS: Record<string, string> = {
  from_card: 'From the card',
  core: 'Core',
  shared_character: 'Shared character',
  contrast: 'Contrast',
  collocation: 'Collocation',
};

const COUNT_OPTIONS = [5, 10];

/**
 * Progressive reveal: you hear the sentence, then uncover it a line at a time
 * — characters, then pinyin, then the English — so each one gets read before
 * the next is there to read instead. Steps a row hasn't got are skipped.
 */
type RevealStep = 'hanzi' | 'pinyin' | 'translation';

/**
 * The steps a row still has to uncover. In English-first mode the translation
 * is already on screen as the prompt, so it drops out of the chain rather than
 * being shown twice.
 */
function revealSteps(
  row: { pinyin: string | null; translation: string | null; fetchTranslation?: boolean },
  englishFirst = false
): RevealStep[] {
  const steps: RevealStep[] = ['hanzi'];
  if (row.pinyin) steps.push('pinyin');
  // Every row has an English step: a row without one (many card sentences) has it fetched as the row
  // opens (getSentenceTranslation, through its breakdown).
  if ((row.translation || row.fetchTranslation) && !englishFirst) steps.push('translation');
  return steps;
}

/** Read the explanation cached on a synced row, if it has one. */
function parseCachedExplanation(raw: string | null): SentenceBriefExplanation | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SentenceBriefExplanation;
  } catch {
    return null;
  }
}

/** A row in the rendered list: one of the note's sentence rows (the card's own one is a row like the rest). */
interface DisplayRow {
  /** The row id (the card's own sentence: `<note>-card`, shared/study/cardSentence.ts) */
  key: string;
  sentenceId: string;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audio_url: string | null;
  focus: string | null;
  focus_note: string | null;
  explanation: string | null;
  /** The card's own sentence (the "From the card" badge). */
  fromCard: boolean;
  /** No English on the row: it is fetched on demand. */
  fetchTranslation: boolean;
}

interface SentenceSetProps {
  noteId: string;
  /**
   * The note (its card sentence fields). The card's own example sentence is one of the note's rows and leads
   * the list; while this device has no row for it yet (or holds an older text than the note — an edit not
   * synced yet, the editor's unsaved text) it is made from these (shared/study/cardSentence.ts).
   */
  note?: NoteCardSentenceFields | null;
  /** The note's hanzi: each sentence's level (Simple · Medium · Complex) is judged against it. */
  word?: string | null;
  /** Rendered inside the study card: always open, tighter spacing. */
  compact?: boolean;
  /** Start with the list expanded (non-compact only; the study card is always open). */
  defaultOpen?: boolean;
  /**
   * The homework pass's calm version: the same rows (▶, tap to reveal, "What's
   * going on here?", + Add as card), but the Chinese is already up — taps add the
   * pinyin, then the English — with no header, no EN exercise, no generating, and
   * the generated set behind "+ N more sentences".
   */
  variant?: 'card' | 'pass';
  /**
   * 🎤 on each row once something is open (docs/STUDY_SESSION.md "Practise a sentence aloud"):
   * read it aloud, or — English-first — say it in Chinese. Practice only. Off in the card editor.
   */
  practise?: boolean;
  /** One showing of the card: a new one starts the 🎤 takes from scratch (default: the note). */
  showingKey?: string;
  /** A row said right with 🎤 ("Get two sentences right before Good / Easy" counts it once). */
  onPractiseRight?: (rowKey: string) => void;
  /** How many sentences the list holds (the card's + the set, hidden ones left out); null while it loads. */
  onRowCount?: (count: number | null) => void;
  /**
   * Practice per sentence (docs/STUDY_SESSION.md "Sentence practice history"): 🎤 takes are recorded,
   * "Stop showing this sentence" (long-press / the row's tools) hides one for him, the ⋯ menu has
   * "Show hidden (N)". Default: on with `practise` outside the pass.
   */
  history?: boolean;
  /**
   * The sentences of this showing's Sentence round (shared/study/sentenceRound.ts `roundRowMarks`): at the
   * top in the round's order, opened (he has seen them), outlined in their result's style with a label
   * ("In the round · ✓ Right"), so he can find them and ask about them.
   */
  roundRows?: readonly RoundRowMark[];
  /**
   * The row keys the question side showed on this showing, in its order (a listening card's "Listen in
   * context"): the answer side's list starts with them, then the round's sentences, then the rest as usual
   * (shared/study/answerOrder.ts — the answer keeps the question's order).
   */
  questionOrder?: readonly string[];
  /**
   * A listening card's answer side: the words he hasn't studied (shared/study/unseenWords.ts — the "!" on the
   * question's rows) get an underline in each revealed sentence — dotted when the word is in his cards but not
   * started, dashed when it isn't in his cards at all; a tap opens the explorer's Word view (where he can add it).
   */
  markUnseen?: boolean;
}

export function SentenceSet({
  noteId,
  note,
  word,
  compact = false,
  defaultOpen = true,
  variant = 'card',
  practise: practiseOn = false,
  showingKey,
  onPractiseRight,
  onRowCount,
  history,
  roundRows,
  questionOrder,
  markUnseen = false,
}: SentenceSetProps) {
  const unseenKit = useUnseenWords(markUnseen);
  // Each sentence's unseen words, worked out once (by its text) while this list is up.
  type UnseenMarks = { words: ReadonlySet<string>; marks: ReadonlyMap<string, { className: string; label: string }> };
  const unseenCache = useRef<Map<string, UnseenMarks>>(new Map());
  const unseenIn = (hanzi: string): UnseenMarks | null => {
    if (!unseenKit) return null;
    const key = `${word ?? ''}|${hanzi}`;
    let hit = unseenCache.current.get(key);
    if (!hit) {
      const found = unseenWordMarksInSentence(hanzi, unseenContext(unseenKit, word));
      hit = {
        words: new Set(found.map((u) => u.word)),
        marks: new Map(found.map((u) => [u.word, { className: `unseen-word--${u.kind === 'not_added' ? 'not-added' : 'not-started'}`, label: unseenWordLabel(u.word, u.kind) }])),
      };
      unseenCache.current.set(key, hit);
    }
    return hit.words.size > 0 ? hit : null;
  };
  // Keys saved before the card's sentence was a row (a resume point's round / Listen-in-context keys: `clue`,
  // `clue:<note>`) are that row's id now.
  const canonKey = (k: string) => canonicalSentenceKey(k, noteId);
  const roundMark = new Map((roundRows ?? []).map((m) => [canonKey(m.key), m]));
  const pass = variant === 'pass';
  const historyOn = history ?? (practiseOn && !pass);
  const stats = useSentenceStats(noteId);
  const isHidden = (key: string) => historyOn && !!stats?.get(sentenceHistoryKey(key))?.hidden;
  const [showHidden, setShowHidden] = useState(false);
  const [hiding, setHiding] = useState<{ key: string; hanzi: string; pinyin: string | null; translation: string | null; audio_url: string | null } | null>(null);
  const [hiddenUndo, setHiddenUndo] = useState<string | null>(null);
  const longPress = useLongPress();
  const hideRow = (key: string, reason: SentenceHideReason) => {
    setHiding(null);
    void hideSentence(noteId, key, reason, 'list');
    setHiddenUndo(key);
  };
  // How much a row shows before any tap: nothing on the study card (listen
  // first), the Chinese in the pass.
  const startStage = pass ? 1 : 0;
  const { isOnline } = useNetwork();
  const { isPlaying, play } = useNoteAudio('sentence-set');
  // 🔁 New audio (the long-press menu): the row's new clip, played at once and kept for this card's later plays
  // (the card's own sentence may be drawn from the note's fields, which only change with the next sync).
  const [newClip, setNewClip] = useState<Record<string, string>>({});
  const newAudio = useSentenceNewAudio('list', (row, url) => {
    setHiding(null);
    setNewClip((prev) => ({ ...prev, [row.id]: url }));
    setSentences((prev) => prev.map((s) => (s.id === row.id ? { ...s, audio_url: url } : s)));
    const hanzi = noteRows.find((r) => r.id === row.id)?.hanzi ?? '';
    setPlayingId(row.id);
    play(url, hanzi, API_BASE);
  });

  const [sentences, setSentences] = useState<LocalNoteSentence[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(compact || defaultOpen);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // How much of each row is showing: 0 = nothing, then one line per tap.
  const [revealed, setRevealed] = useState<Record<string, number>>({});
  // Rows put into English-first mode: the translation leads, the Chinese is
  // hidden until a tap, so the row reads as a translate-into-Chinese prompt.
  const [englishFirst, setEnglishFirst] = useState<Record<string, boolean>>({});
  // Everything open for this card (resets on the next one, so the default
  // stays listen-first).
  const [showAll, setShowAll] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  // ▶ on a set row whose clip isn't made yet: asking the server / queued ("Audio coming…").
  const [audioWait, setAudioWait] = useState<Record<string, 'asking' | 'coming'>>({});
  // Explanations fetched this session, keyed by sentence id ('error' = failed)
  const [explanations, setExplanations] = useState<
    Record<string, SentenceBriefExplanation | 'error'>
  >({});
  const [explaining, setExplaining] = useState<Set<string>>(new Set());
  const [showCustom, setShowCustom] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  // Whatever the learner tapped to turn into its own card: a whole sentence
  // or a single word out of a breakdown.
  const [addingChunk, setAddingChunk] = useState<Chunk | null>(null);
  // The pass: the generated set folded away under the card's own sentence.
  const [showMore, setShowMore] = useState(false);
  // Many card sentences were written without an English line: the one fetched for a row (through its
  // breakdown, cached on the row), and the rows whose fetch failed.
  const [fetchedEnglish, setFetchedEnglish] = useState<Record<string, string>>({});
  const [englishFailed, setEnglishFailed] = useState<Record<string, boolean>>({});
  const englishFetching = useRef(new Set<string>());

  // 🎤 on the rows: one microphone for the list; a translate take reveals the row's Chinese.
  const practise = useSentencePractise({
    enabled: practiseOn,
    showingKey: showingKey ?? noteId,
    // A translate take: Jev's read first, Claude in parallel (docs/STUDY_SESSION.md "Instant read first").
    instantFirst: true,
    word,
    onRight: onPractiseRight,
    onResult: (key, mode, result) => {
      if (historyOn) recordSentenceAttempt(noteId, key, mode, result);
    },
    onTranslated: (key) => setRevealed((prev) => ((prev[key] ?? 0) >= 1 ? prev : { ...prev, [key]: 1 })),
  });

  // Guard against a slow fetch landing after the user moved to another card
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;

  const load = useCallback(async () => {
    setLoading(true);
    const local = await getLocalNoteSentences(noteId);
    if (noteIdRef.current !== noteId) return;
    setSentences(local);
    setLoading(false);

    // No set cached yet (the card's own row alone doesn't count) but we're online: the set may exist
    // server-side (generated on another device) and simply not have synced down yet.
    if (!local.some((r) => !isCardSentenceRow(r)) && navigator.onLine) {
      try {
        const remote = await fetchNoteSentences(noteId);
        if (noteIdRef.current !== noteId || remote.length === 0) return;
        const stored = await putLocalNoteSentences(noteId, remote);
        cacheSentenceAudio(stored);
        setSentences(stored);
      } catch {
        // Offline or transient failure — the local (empty) set is fine
      }
    }
  }, [noteId]);

  useEffect(() => {
    setRevealed({});
    setAudioWait({});
    setEnglishFirst({});
    setShowAll(false);
    setExplanations({});
    setShowCustom(false);
    setShowMenu(false);
    setCustomPrompt('');
    setError(null);
    setShowMore(false);
    setShowHidden(false);
    setFetchedEnglish({});
    setEnglishFailed({});
    setNewClip({});
    englishFetching.current = new Set();
    setOpen(compact || defaultOpen);
    void load();
  }, [noteId, compact, defaultOpen, load]);

  // The note's rows as one list (the card's own sentence first, cardSentence.ts).
  const noteRows = useMemo(() => withCardSentence(note ?? null, sentences), [note, sentences]);

  const handleGenerate = useCallback(
    async (options: { count?: number; keepExisting?: boolean; customPrompt?: string } = {}) => {
      setShowMenu(false);
      setGenerating(true);
      setError(null);
      try {
        const stored = await generateAndStoreSentenceSet(noteId, options);
        if (noteIdRef.current !== noteId) return;
        setSentences(stored);
        setOpen(true);
      } catch (err) {
        console.error('[SentenceSet] Generation failed:', err);
        if (noteIdRef.current === noteId) {
          setError('Could not generate sentences. Try again in a moment.');
        }
      } finally {
        if (noteIdRef.current === noteId) setGenerating(false);
      }
    },
    [noteId]
  );

  const handleClear = useCallback(async () => {
    setShowMenu(false);
    try {
      await deleteNoteSentenceSet(noteId);
    } catch {
      // Offline: the server still has the set and its rows are older than our
      // sync cursor, so they'd never come back on an incremental sync. Drop
      // the cursor instead so the next sync re-reconciles from scratch.
      resetSentenceSetSyncCursor();
    }
    await clearLocalNoteSentences(noteId);
    setSentences([]);
  }, [noteId]);

  /** One more tap, one more line — and a tap on a fully open row hides it again. */
  const advanceRow = (row: DisplayRow) => {
    const total = revealSteps(row, englishFirst[row.key]).length;
    const first = englishFirst[row.key] ? 0 : startStage;
    const current = revealed[row.key] ?? first;
    if (current < total) track('study.sentence_reveal', { step: current + 1 });
    if (current >= total) practise.clear(row.key);
    setRevealed((prev) => {
      const stage = prev[row.key] ?? first;
      return { ...prev, [row.key]: stage >= total ? first : stage + 1 };
    });
  };

  /**
   * The reverse exercise: show only the English and hide the Chinese, so the
   * sentence can be translated back from memory. Turning it on re-collapses
   * the row — there's nothing to work out if the answer is already up.
   */
  const toggleEnglishFirst = (row: DisplayRow) => {
    const next = !englishFirst[row.key];
    setEnglishFirst((prev) => ({ ...prev, [row.key]: next }));
    setRevealed((prev) => ({ ...prev, [row.key]: 0 }));
    practise.clear(row.key);
    if (next) setShowAll(false);
  };

  const playSentence = (row: DisplayRow) => {
    const sentenceId = row.sentenceId;
    // A new set's rows get their clips a moment after the set: wait for the real
    // clip instead of reading the row in the device voice (Lab: SentenceAudioWait).
    if (!row.audio_url && sentenceId && isOnline && !isEffectivelyOffline()) {
      if (audioWait[row.key]) return;
      const forNote = noteId;
      const done = () => setAudioWait((prev) => {
        const next = { ...prev };
        delete next[row.key];
        return next;
      });
      setAudioWait((prev) => ({ ...prev, [row.key]: 'asking' }));
      void awaitSentenceAudio(() => ensureSentenceAudio(sentenceId), {
        onComing: () => setAudioWait((prev) => ({ ...prev, [row.key]: 'coming' })),
        stopped: () => noteIdRef.current !== forNote,
      }).then((result) => {
        if (noteIdRef.current !== forNote) return;
        done();
        if (result.kind === 'ready') {
          setSentences((prev) => prev.map((s) => (s.id === sentenceId ? { ...s, audio_url: result.url } : s)));
          setPlayingId(row.key);
          play(result.url, row.hanzi, API_BASE);
        } else if (result.kind === 'unavailable') {
          setPlayingId(row.key);
          play(null, row.hanzi, API_BASE);
        }
      });
      return;
    }
    setPlayingId(row.key);
    play(row.audio_url, row.hanzi, API_BASE);
  };

  const handleExplain = useCallback(async (row: DisplayRow) => {
    setExplaining((prev) => new Set(prev).add(row.key));
    try {
      // Every row (the card's own sentence too) caches its breakdown on the row, server-side and here.
      const explanation = await getSentenceExplanation(row.sentenceId, row.hanzi);
      setExplanations((prev) => ({ ...prev, [row.key]: explanation }));
      track('study.sentence_explain');
    } catch (err) {
      console.error('[SentenceSet] Explain failed:', err);
      setExplanations((prev) => ({ ...prev, [row.key]: 'error' }));
    } finally {
      setExplaining((prev) => {
        const next = new Set(prev);
        next.delete(row.key);
        return next;
      });
    }
  }, []);

  /**
   * The per-sentence breakdown: a word list plus a line on the construction.
   * Cached rows render straight from IndexedDB, so a second look is instant
   * and works offline.
   */
  const renderExplanation = (row: DisplayRow) => {
    const state = explanations[row.key] ?? parseCachedExplanation(row.explanation);
    if (!state || state === 'error') return null;
    return (
      <SentenceWordBreakdown explanation={state} sentence={row.hanzi} />
    );
  };

  /** The row's small marks: how it went in the round, "From the card" — small, never a box. */
  const renderMarks = (row: DisplayRow, mark: RoundRowMark | undefined) => (
    <span className="sentence-set-marks">
      {mark && (
        <span className={`sentence-set-round-label is-${mark.outcome}`} data-testid="sentence-set-round-label">{mark.label}</span>
      )}
      {row.fromCard && <span className="sentence-set-badge sentence-set-from-card">From the card</span>}
    </span>
  );

  /** The row's quiet tools line: breakdown · add as card. */
  const renderTools = (row: DisplayRow) => {
    const state = explanations[row.key] ?? parseCachedExplanation(row.explanation);
    const isLoading = explaining.has(row.key);
    const retryEnglish = row.fetchTranslation && !row.translation && !!englishFailed[row.key] && isOnline;
    return (
      <div className="sentence-set-tools">
        {retryEnglish && (
          <button className="sentence-set-tool" onClick={() => setEnglishFailed((p) => ({ ...p, [row.key]: false }))}>
            Retry English
          </button>
        )}
        {!state || state === 'error' ? (
          <button
            className="sentence-set-tool"
            onClick={() => handleExplain(row)}
            disabled={isLoading || !isOnline}
            title={!isOnline ? 'Requires internet connection' : 'Break this sentence down'}
          >
            {isLoading
              ? 'Explaining…'
              : state === 'error'
                ? 'Explain failed — retry'
                : 'What’s going on here?'}
          </button>
        ) : null}
        {row.pinyin && row.translation && (
          <button
            className="sentence-set-tool"
            onClick={() =>
              setAddingChunk({
                hanzi: row.hanzi,
                pinyin: row.pinyin || '',
                english: row.translation || '',
              })
            }
            title="Add this sentence as a card"
          >
            + Add as card
          </button>
        )}
        {historyOn && !isHidden(row.key) && (
          <button
            className="sentence-set-tool"
            onClick={() => setHiding({ key: row.key, hanzi: row.hanzi, pinyin: row.pinyin ?? null, translation: row.translation, audio_url: row.audio_url })}
            data-testid="sentence-set-hide"
            aria-label={SENTENCE_HIDE_TITLE}
            title={SENTENCE_HIDE_TITLE}
          >
            🙈 Hide
          </button>
        )}
      </div>
    );
  };

  /**
   * One list for the learner: the note's rows — the card's own example sentence first (a row like every
   * other, shared/study/cardSentence.ts), then the set, its natural sentences before the ones written around
   * a look-alike / homophone (shared/study/sentenceFocus.ts — kept, never in the Sentence round).
   */
  const rows: DisplayRow[] = noteRows.map((sentence) => {
    const fromCard = isCardSentenceRow(sentence);
    const translation = cachedSentenceTranslation(sentence) ?? fetchedEnglish[sentence.id] ?? null;
    return {
      key: sentence.id,
      sentenceId: sentence.id,
      hanzi: sentence.hanzi,
      // A row written without pinyin (card sentences from MCP / older notes) gets the device's own, so it
      // reveals hanzi → pinyin → English like every row.
      pinyin: sentence.pinyin?.trim() ? sentence.pinyin : devicePinyinLine(sentence.hanzi) || null,
      translation,
      audio_url: newClip[sentence.id] ?? sentence.audio_url,
      focus: fromCard ? 'from_card' : sentence.focus,
      focus_note: sentence.focus_note,
      explanation: sentence.explanation,
      fromCard,
      fetchTranslation: !cachedSentenceTranslation(sentence),
    };
  });
  const cardFirst = rows.length > 0 && rows[0].fromCard ? [rows[0]] : [];
  rows.splice(0, rows.length, ...cardFirst, ...naturalSentencesFirst(rows.slice(cardFirst.length)));

  // A row with no English: fetched as soon as it starts opening, so it is there by the time the learner
  // taps through to it (online; cached on the row afterwards).
  const stageOf = (row: DisplayRow) => (showAll ? Infinity : revealed[row.key] ?? (roundMark.has(row.key) ? Infinity : startStage));
  const wantEnglish = rows.filter((r) => r.fetchTranslation && !r.translation && !englishFailed[r.key] && stageOf(r) >= 1).map((r) => r.key);
  const wantEnglishKey = wantEnglish.join('|');
  useEffect(() => {
    if (!isOnline || wantEnglish.length === 0) return;
    for (const key of wantEnglish) {
      if (englishFetching.current.has(key)) continue;
      englishFetching.current.add(key);
      const forNote = noteId;
      const local = sentences.find((s) => s.id === key);
      getSentenceTranslation({ id: key, translation: null, explanation: local?.explanation ?? null })
        .then((t) => {
          if (noteIdRef.current === forNote) setFetchedEnglish((p) => ({ ...p, [key]: t }));
        })
        .catch((err) => {
          console.warn('[SentenceSet] Could not get the English for a sentence:', err);
          if (noteIdRef.current === forNote) setEnglishFailed((p) => ({ ...p, [key]: true }));
        })
        .finally(() => englishFetching.current.delete(key));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantEnglishKey, isOnline]);

  // A row with no breakdown of its own whose text was explained on this device before (the card's own sentence
  // before it was a row, the Coach's Explain): that breakdown, offline too — as if the row had it.
  const unexplainedKey = rows.filter((r) => !r.explanation).map((r) => `${r.key}\u0000${r.hanzi}`).join('|');
  useEffect(() => {
    if (!unexplainedKey) return;
    let live = true;
    const forNote = noteId;
    void (async () => {
      const found: Record<string, SentenceBriefExplanation> = {};
      for (const pair of unexplainedKey.split('|')) {
        const [key, hanzi] = pair.split('\u0000');
        const cached = hanzi ? await getCachedTextExplanation(hanzi) : null;
        if (cached) found[key] = cached;
      }
      if (live && noteIdRef.current === forNote && Object.keys(found).length > 0) {
        setExplanations((prev) => {
          const next = { ...prev };
          for (const [k, e] of Object.entries(found)) if (!next[k]) next[k] = e;
          return next;
        });
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unexplainedKey]);

  // The gate counts the sentences there are (fewer than two → as many as exist); hidden ones don't count.
  const hiddenRows = rows.filter((r) => isHidden(r.key));
  const rowCount = loading || (historyOn && !stats) ? null : rows.length - hiddenRows.length;
  const onRowCountRef = useRef(onRowCount);
  onRowCountRef.current = onRowCount;
  useEffect(() => {
    onRowCountRef.current?.(rowCount);
  }, [rowCount]);

  // A generated set (the card's own sentence row isn't one).
  const hasSet = sentences.some((s) => !isCardSentenceRow(s));
  const rootClass = `sentence-set${compact ? ' sentence-set--compact' : ''}`;

  if (loading && rows.length === 0) {
    return null;
  }

  // The pass never generates: no sentence, nothing to show.
  if (pass && rows.length === 0) return null;

  // Nothing at all yet: a single quiet button that generates the set.
  if (rows.length === 0) {
    return (
      <div className={`${rootClass} sentence-set--empty`} data-testid="sentence-set">
        <button
          className="sentence-set-more"
          onClick={() => handleGenerate({ count: 6 })}
          disabled={generating || !isOnline}
          title={!isOnline ? 'Requires internet connection' : 'Generate a graded set of example sentences'}
        >
          {generating ? 'Generating sentences…' : '✨ Generate example sentences'}
        </button>
        {error && <div className="sentence-set-error">{error}</div>}
        {addingChunk && (
          <AddChunkModal source="breakdown" chunk={addingChunk} onClose={() => setAddingChunk(null)} />
        )}
      </div>
    );
  }

  const regenMenu = (
    <div className="sentence-set-menu-wrap">
      <button
        className="sentence-set-action"
        onClick={() => setShowMenu((v) => !v)}
        disabled={generating || (!isOnline && hiddenRows.length === 0)}
        aria-haspopup="menu"
        aria-expanded={showMenu}
        aria-label="Sentence options"
        title={!isOnline ? 'Requires internet connection' : 'Regenerate the set'}
      >
        {generating ? '…' : '⋯'}
      </button>
      {showMenu && (
        <div className="regen-menu" role="menu">
          {hiddenRows.length > 0 && (
            <button
              className="regen-menu-item"
              onClick={() => { setShowMenu(false); setShowHidden((v) => !v); }}
              data-testid="sentence-set-show-hidden"
            >
              {showHidden ? 'Hide them again' : showHiddenLabel(hiddenRows.length)}
            </button>
          )}
          {COUNT_OPTIONS.map((count) => (
            <button
              key={count}
              className="regen-menu-item"
              onClick={() => handleGenerate({ count })}
              disabled={!isOnline}
            >
              {hasSet ? `New set of ${count}` : `Generate ${count}`}
            </button>
          ))}
          {hasSet && (
            <button
              className="regen-menu-item"
              onClick={() => handleGenerate({ count: 5, keepExisting: true })}
            >
              Add 5 more
            </button>
          )}
          <button
            className="regen-menu-item"
            onClick={() => {
              setShowMenu(false);
              setShowCustom(true);
            }}
          >
            Custom…
          </button>
          {hasSet && (
            <button className="regen-menu-item" onClick={handleClear}>
              Clear set
            </button>
          )}
        </div>
      )}
    </div>
  );

  // The pass shows the card's own sentence; the rest wait behind "+ N more". Hidden ones only on "Show hidden".
  const shownRows = rows.filter((r) => !isHidden(r.key) || showHidden);
  // The answer keeps the question's order: what the question side showed first, in the order shown — Listen in
  // context's rows, then the round's sentences (opened, outlined) — then the rest as they were.
  const firstKeys = questionSentenceKeys(questionOrder?.map(canonKey), roundRows?.map((m) => canonKey(m.key)));
  const listRows = firstKeys.length
    ? answerSentenceOrder(shownRows.map((r) => r.key), firstKeys).map((k) => shownRows.find((r) => r.key === k)!)
    : shownRows;
  // The pass shows what the question side showed (Listen in context's rows, the round's sentences — opened,
  // outlined) before "+ N more"; nothing shown → the card's own sentence.
  const placed = new Set(firstKeys.filter((k) => shownRows.some((r) => r.key === k))).size;
  const passFirst = Math.max(1, placed);
  const visibleRows = pass && !showMore ? listRows.slice(0, passFirst) : listRows;
  const moreCount = Math.max(0, listRows.length - passFirst);

  return (
    <div className={`${rootClass}${pass ? ' sentence-set--pass' : ''}`} data-testid="sentence-set">
      {!pass && (
      <div className="sentence-set-header">
        {compact ? (
          <span className="sentence-set-title">Example sentences</span>
        ) : (
          <button
            className="sentence-set-toggle"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            <span className="sentence-set-caret">{open ? '▾' : '▸'}</span>
            <span className="sentence-set-title">Sentences</span>
            <span className="sentence-set-count">{rows.length}</span>
          </button>
        )}

        {open && (
          <div className="sentence-set-actions">
            <button
              className={`sentence-set-action sentence-set-action--text${showAll ? ' is-active' : ''}`}
              onClick={() => setShowAll((v) => !v)}
              aria-pressed={showAll}
              title={showAll ? 'Hide everything again' : 'Show every sentence with pinyin and English'}
            >
              {showAll ? 'Hide all' : 'Show all'}
            </button>
            {regenMenu}
          </div>
        )}
      </div>
      )}

      {error && <div className="sentence-set-error">{error}</div>}

      {open && showCustom && (
        <div className="sentence-set-custom">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Describe the sentences you want…"
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customPrompt.trim()) {
                handleGenerate({ count: 6, customPrompt: customPrompt.trim() });
                setCustomPrompt('');
                setShowCustom(false);
              }
            }}
            autoFocus
          />
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              if (!customPrompt.trim()) return;
              handleGenerate({ count: 6, customPrompt: customPrompt.trim() });
              setCustomPrompt('');
              setShowCustom(false);
            }}
            disabled={!customPrompt.trim()}
          >
            Go
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setShowCustom(false);
              setCustomPrompt('');
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {open && (
        <ul className="sentence-set-list">
          {visibleRows.map((row) => {
            const isEnglishFirst = !pass && !!englishFirst[row.key];
            const steps = revealSteps(row, isEnglishFirst);
            const mark = roundMark.get(row.key);
            const stage = showAll ? steps.length : revealed[row.key] ?? (mark ? steps.length : isEnglishFirst ? 0 : startStage);
            const shown = (step: RevealStep) => {
              const at = steps.indexOf(step);
              return at !== -1 && at < stage;
            };
            const isFullyShown = stage >= steps.length;
            const isBlank = stage === 0 && !isEnglishFirst;
            const focusLabel = row.focus ? FOCUS_LABELS[row.focus] : null;
            const level = sentenceLevel(row, word);
            const showFocus = focusLabel && row.focus !== 'core';
            const isThisPlaying = isPlaying && playingId === row.key;
            const practiseMode = practiseOn
              ? sentencePractiseMode({ englishFirst: isEnglishFirst, hanziShown: shown('hanzi'), translation: row.translation })
              : null;
            const practiseRow = { key: row.key, hanzi: row.hanzi, pinyin: row.pinyin, translation: row.translation };
            if (isHidden(row.key)) {
              return (
                <li key={row.key} className="sentence-set-row is-hidden-row" data-testid="sentence-set-hidden-row">
                  <div className="sentence-set-body">
                    <span className="sentence-set-hanzi hanzi">{row.hanzi}</span>
                    {row.translation && <span className="sentence-set-translation">{row.translation}</span>}
                  </div>
                  <button
                    className="btn btn-secondary btn-sm sentence-set-unhide"
                    onClick={() => void unhideSentence(noteId, row.key, 'list')}
                    data-testid="sentence-set-unhide"
                  >
                    {SENTENCE_SHOW_AGAIN}
                  </button>
                </li>
              );
            }
            return (
              <li
                key={row.key}
                className={`sentence-set-row${isFullyShown ? ' is-open' : ''}${row.fromCard ? ' is-from-card' : ''}${mark ? ` is-round is-round-${mark.outcome}` : ''}`}
                data-round={mark?.outcome}
                data-key={row.key}
                {...(historyOn ? longPress.bind(() => setHiding({ key: row.key, hanzi: row.hanzi, pinyin: row.pinyin ?? null, translation: row.translation, audio_url: row.audio_url })) : {})}
              >
                <div className="sentence-set-body">
                  {/* ONE line per row while it is collapsed (Jerome, Nov 2026: "Tap to reveal, EN, From the card — I feel
                      like that should be on one line"): [EN] Tap to reveal · From the card … [🎤] [▶], centred on one line.
                      Revealing grows the row downward — hanzi, pinyin, English under that same first line; the tools come
                      once it is fully open. Every row: the same text edge, the same controls edge, the same padding. */}
                  <div className={`sentence-set-head${stage === 0 ? ' is-collapsed' : ''}`}>
                  {/* EN: the reverse exercise — English up alone, translate it back before revealing (not in the calm pass). */}
                  {!pass && (
                    <button
                      className={`sentence-set-en${isEnglishFirst ? ' is-active' : ''}`}
                      onClick={() => toggleEnglishFirst(row)}
                      disabled={!row.translation}
                      aria-pressed={isEnglishFirst}
                      title={
                        !row.translation
                          ? 'No translation for this sentence'
                          : isEnglishFirst
                            ? 'Back to listening first'
                            : 'Show the English only — translate it back into Chinese'
                      }
                    >
                      EN
                    </button>
                  )}
                  {/* A row starts blank on purpose: listen first, then uncover
                      one line per tap so each is read before the next lands. */}
                  <button
                    className={isBlank ? 'sentence-set-hidden' : 'sentence-set-reveal'}
                    onClick={() => { if (historyOn && longPress.suppressTap()) return; advanceRow(row); }}
                    aria-expanded={stage > 0}
                    aria-label={isBlank ? 'Reveal the sentence' : undefined}
                    title={
                      isFullyShown
                        ? 'Hide again'
                        : stage === 0
                          ? (isEnglishFirst ? 'Reveal the Chinese' : 'Reveal the sentence')
                          : steps[stage] === 'pinyin'
                            ? 'Reveal the pinyin'
                            : 'Reveal the English'
                    }
                  >
                    {isEnglishFirst && row.translation && (
                      <span className="sentence-set-prompt">{row.translation}</span>
                    )}
                    {shown('hanzi') && (() => {
                      // The words he hasn't studied: dotted (in his cards, not started) / dashed (not in his cards)
                      // underline, a tap opens the word (the rest of the line still reveals the next step).
                      const unseen = unseenIn(row.hanzi);
                      return unseen ? (
                        <ExplorableText
                          text={row.hanzi}
                          source="study"
                          className="sentence-set-hanzi hanzi"
                          tapClassName="unseen-word"
                          onlyWords={unseen.words}
                          wordMarks={unseen.marks}
                          cardHanzi={word ?? undefined}
                        />
                      ) : (
                        <span className="sentence-set-hanzi hanzi">{row.hanzi}</span>
                      );
                    })()}
                    {shown('pinyin') && row.pinyin && (
                      <span className="sentence-set-pinyin">{row.pinyin}</span>
                    )}
                    {shown('translation') &&
                      (row.translation ? (
                        <span className="sentence-set-translation">{row.translation}</span>
                      ) : (
                        <span className="sentence-set-translation is-pending" data-testid="sentence-set-translation-pending">
                          {!isOnline
                            ? 'Translation needs a connection'
                            : englishFailed[row.key]
                              ? 'Couldn’t get the English'
                              : 'Translating…'}
                        </span>
                      ))}
                    {isBlank && <span className="sentence-set-blank">{SENTENCE_TAP_TO_REVEAL}</span>}
                    {pass && stage > 0 && !isFullyShown && (
                      <span className="sentence-set-next">
                        {steps[stage] === 'pinyin' ? 'Tap for pinyin' : 'Tap for English'}
                      </span>
                    )}
                  </button>
                  {/* Collapsed, the row's small marks sit on the same line; once it opens they move under it. */}
                  {stage === 0 && (row.fromCard || mark) && renderMarks(row, mark)}
                  {practiseMode && <SentenceMicButton practise={practise} row={practiseRow} mode={practiseMode} />}
                  <button
                    className={`sentence-set-play${isThisPlaying ? ' is-playing' : ''}${audioWait[row.key] ? ' is-waiting' : ''}`}
                    onClick={() => playSentence(row)}
                    disabled={isThisPlaying || !!audioWait[row.key]}
                    aria-label="Play sentence"
                    title={audioWait[row.key] ? SENTENCE_AUDIO_COMING_LABEL : 'Play sentence'}
                  >
                    {audioWait[row.key] ? '…' : isThisPlaying ? '⏸' : '▶'}
                  </button>
                  </div>
                  {practiseOn && <SentencePractiseOutcome practise={practise} row={practiseRow} />}
                  {audioWait[row.key] === 'coming' && (
                    <span className="sentence-set-audio-coming" data-testid="sentence-audio-coming">
                      {SENTENCE_AUDIO_COMING_LABEL}
                    </span>
                  )}
                  {isFullyShown && (
                    <div className="sentence-set-focus">
                      <span className={`sentence-set-badge sentence-set-level sentence-set-level--${level}`} data-testid="sentence-set-level">
                        {SENTENCE_LEVEL_LABELS[level]}
                      </span>
                      {showFocus && !row.fromCard && (
                        <span className="sentence-set-badge">{focusLabel}</span>
                      )}
                      {row.focus_note && <span>{row.focus_note}</span>}
                    </div>
                  )}
                  {/* Under an opened row: the tools once it is fully open, and its small marks ("From the card", how it
                      went in the round) — never a box. */}
                  {stage > 0 && (isFullyShown || row.fromCard || mark) && (
                    <div className="sentence-set-actionline">
                      {isFullyShown && renderTools(row)}
                      {(row.fromCard || mark) && renderMarks(row, mark)}
                    </div>
                  )}
                  {isFullyShown && renderExplanation(row)}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pass && moreCount > 0 && (
        <button
          className="sentence-set-more"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          data-testid="sentence-set-show-more"
        >
          {showMore ? 'Fewer sentences' : `+ ${moreCount} more ${moreCount === 1 ? 'sentence' : 'sentences'}`}
        </button>
      )}

      {open && !pass && (
        <button
          className="sentence-set-more"
          onClick={() =>
            handleGenerate(hasSet ? { count: 5, keepExisting: true } : { count: 6 })
          }
          disabled={generating || !isOnline}
          title={!isOnline ? 'Requires internet connection' : 'Generate more example sentences'}
        >
          {generating ? 'Generating…' : hasSet ? '+ 5 more sentences' : '✨ Generate example sentences'}
        </button>
      )}

      {addingChunk && <AddChunkModal source="breakdown" chunk={addingChunk} onClose={() => setAddingChunk(null)} />}
      {hiding && (
        <SentenceHideSheet
          hanzi={hiding.hanzi}
          translation={hiding.translation}
          onHide={(reason) => hideRow(hiding.key, reason)}
          onClose={() => { setHiding(null); newAudio.reset(); }}
          newAudio={newAudio.control({ id: hiding.key, audio_url: hiding.audio_url })}
          misheard={{ from: 'list', sentence: { hanzi: hiding.hanzi, pinyin: hiding.pinyin, english: hiding.translation, noteId, sentenceId: hiding.key } }}
        />
      )}
      {hiddenUndo && (
        <UndoToast
          text={SENTENCE_HIDDEN_TOAST}
          onUndo={() => { void unhideSentence(noteId, hiddenUndo, 'list'); setHiddenUndo(null); }}
          onDone={() => setHiddenUndo(null)}
        />
      )}
      <SentenceStopBar practise={practise} />
    </div>
  );
}

export default SentenceSet;
