import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalNoteSentence } from '../../db/database';
import {
  getNoteSentenceRows,
  putLocalNoteSentences,
  cacheSentenceAudio,
  generateAndStoreSentenceSet,
  awaitSentenceAudio,
  ensureSentenceAudio,
  getSentenceTranslation,
  topUpListeningSentences,
  SENTENCE_AUDIO_COMING_LABEL,
} from '../../services/sentence-sets';
import { isAudioCached } from '../../services/audioCache';
import { fetchNoteSentences } from '../../api/client';
import { track } from '../../services/analytics';
import { recordSentenceHeard, requestMoreSentences, useSentenceStats } from '../../services/sentencePractice';
import { lastShownListenKeys, newListenSeed, rememberShownListenKeys } from '../../services/listenShown';
import { cachedSearch, listenRealRowsFor, searchRealVoices } from '../../services/realVoices';
import { usePlaying, useRealVoicesEnabled } from '../realVoices/RealVoices';
import { canHearAround, questionClipWindow, questionRowLabel, wordClipWindow, type RealVoiceMatch } from '@shared/real-voices';
import './listenContext.css';
import {
  LISTEN_CONTEXT_COPY as COPY,
  isPlayableRow,
  listenAutoplay,
  listenContextRows,
  listenMoreWant,
  listenNeedsSimple,
  listenRowLabel,
  listenRowLevel,
  listenRowsByLevel,
  listenRowState,
  listenShownPropsWithReal,
  listenShownRows,
  listenTopUpWant,
  moreSentencesCount,
  listenNaturalCount,
  pickListenRows,
  wordTapAction,
  type ListenRow,
  type ListenRowState,
} from '@shared/study/listenContext';
import { sentenceHistoryKey } from '@shared/study/sentenceHistory';
import { SENTENCE_LEVEL_LABELS } from '@shared/study/sentenceLevel';
import { canonicalSentenceKey, isCardSentenceRow, type NoteCardSentenceFields } from '@shared/study/cardSentence';
import { notAddedCount, unseenBadge, unseenBadgeLabel, unseenFlaggedRows, unseenWordMarksInSentence, type UnseenWord } from '@shared/study/unseenWords';
import { unseenContext, useUnseenWords } from '../../services/unseenWords';

/**
 * "Listen in context" — the question side of a listening card (audio → hanzi;
 * docs/STUDY_SESSION.md, rules in shared/study/listenContext.ts, Lab
 * `ui/study/ListenContext.kt`).
 *
 * A few of the note's sentences (the card's own and the generated set alike),
 * picked fresh for this showing (`pickListenRows`: never heard in context first,
 * then the least heard; always two simple ones when the note has them), listed
 * easy → hard and shuffled within each level (a new order each showing, the same
 * while the card is up), as AUDIO-ONLY rows: ▶, the row's number, ✓ once heard, a
 * dot while a never-heard one waits, and a muted level pill (Simple · Medium ·
 * Complex) that says nothing about the content. Each sentence played is recorded once per
 * showing (`recordSentenceHeard`); a showing that leaves fewer than four unheard
 * asks the sentence top-up for more (`listenTopUpWant` → `requestMoreSentences`). The Chinese,
 * pinyin and English stay hidden (they would give the answer away); EN shows
 * just the English. "+ More sentences" writes more (online). At the bottom
 * "▶ The word": before any sentence was played it first asks "Try the
 * sentences first?" — [Play the word anyway] [Play a sentence].
 *
 * Auto-play (the card used to read the word as it showed): the first sentence
 * whose clip is ready, else the word.
 *
 * 🎧 Real voices under the sentences (docs/STUDY_SESSION.md "Real voices under the sentences"): when the word
 * is said in his real audio (his lessons, conversations, podcasts, his own files — never his own voice), up to
 * three real rows (`listenRealRows`), audio only ("🎧 Real · lesson · 3 Oct"), come UNDER the full set of TTS
 * sentences — purely additive: they never cut the TTS sentences and never auto-play. The rows come from the
 * device's copy of the search (read before the pick, never the network); a search that arrives later adds its
 * rows only while the showing has none and nothing was played yet. Offline only clips on the device. Real rows
 * are never "heard" sentences: they don't count in the TTS history or the top-ups.
 *
 * A word you haven't studied (docs/STUDY_SESSION.md; rule in shared/study/unseenWords.ts): a TTS row whose sentence
 * holds a word made with a character no reviewed note has, or a word that isn't in any of his notes at all (and not
 * the card's own, not a name / number / function word / very common word) carries a tiny amber "!" in its
 * bottom-right corner ("!2" for two) — how many, never which: the row stays audio-only (its screen-reader label says
 * how many aren't in his cards). Worked out once per row on the device (services/unseenWords.ts), frozen for the
 * showing. The answer side's list underlines the words themselves (SentenceSet `markUnseen`). Real rows carry none:
 * their ▶ plays a window of the segment, not always the part with the word.
 */

const WORD_KEY = '__word__';

export interface ListenContextStats {
  sentencesPlayed: number;
  /** 🎧 Real rows played (each once). */
  realPlayed: number;
  wordFirstPromptShown: boolean;
  playedWordAnyway: boolean;
}

export interface ListenContextProps {
  noteId: string;
  /** The note's hanzi (simple sentences are judged against it). */
  word?: string | null;
  /** The note's English: a real row's source name that says it (or the hanzi) is left out (`questionRowLabel`). */
  english?: string | null;
  /**
   * The note (its card sentence fields): its own example sentence row is made from it while this device has
   * none yet (shared/study/cardSentence.ts `withCardSentence`).
   */
  note?: NoteCardSentenceFields | null;
  /** Online and not forced offline: clips stream, ensure-audio and generation are possible. */
  online: boolean;
  /** The study card's one player (a sentence and the word never overlap). */
  playAudio: (audioUrl: string | null, text: string) => void;
  isPlaying: boolean;
  /** ▶ The word: the note's clip (its recordings in turn). */
  onPlayWord: () => void;
  /** The word as auto-played (the first voice); defaults to onPlayWord. */
  onAutoplayWord?: () => void;
  /** "The word" label suffix, e.g. " (2/3)" when the note has several voices. */
  wordSuffix?: string;
  /** Under the word button (Audio coming… / not downloaded). */
  wordNote?: React.ReactNode;
  /** Auto-play once, as the card shows (not on a peek back at the question). */
  autoplay: boolean;
  onAutoplayed?: () => void;
  /** The current numbers, for `study.listen_context` when the card is answered. */
  onStats?: (stats: ListenContextStats) => void;
  /**
   * This showing's rows as already picked (the resume point, a peek back from the answer side, back from the
   * round): shown again as they were — never re-picked, re-recorded or re-tracked. null / [] = pick afresh.
   */
  shownKeys?: readonly string[] | null;
  /** The rows on screen, in order, once picked (and as "+ More sentences" adds some): the answer side follows them. */
  onShown?: (keys: string[]) => void;
  /**
   * 🎧 This showing's real rows as already shown (match ids; a peek back, the round): the same again.
   * null / undefined = pick from the device's search.
   */
  realShownIds?: readonly string[] | null;
  /** The real rows on screen (match ids, in order), once known: the answer side lists them first. */
  onRealShown?: (ids: string[]) => void;
}

export function ListenContext({
  noteId,
  word,
  english,
  note,
  online,
  playAudio,
  isPlaying,
  onPlayWord,
  onAutoplayWord,
  wordSuffix = '',
  wordNote,
  autoplay,
  onAutoplayed,
  onStats,
  shownKeys,
  onShown,
  realShownIds,
  onRealShown,
}: ListenContextProps) {
  const [sentences, setSentences] = useState<LocalNoteSentence[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Local rows read and, when there were none, the server asked once: the showing's pick can be made.
  const [settled, setSettled] = useState(false);
  // This showing: its seed (a new order each showing), the picked keys (frozen while the card is up), the
  // never-heard ones among them, rows added by "+ More sentences", the keys recorded as heard.
  const [seed] = useState(() => newListenSeed(noteId));
  const [pick, setPick] = useState<{ keys: string[]; fresh: Set<string> } | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const heardRecorded = useRef<Set<string>>(new Set());
  const stats = useSentenceStats(noteId);
  // Which clips are on the device (only matters offline).
  const [cached, setCached] = useState<Record<string, boolean>>({});
  // Heard on this card — by the sentence's text, so a regenerated set keeps its ✓s.
  const [played, setPlayed] = useState<Set<string>>(new Set());
  const [englishShown, setEnglishShown] = useState<Set<string>>(new Set());
  // A row with no English (~⅓ of card sentences — MCP-added / older): fetched on EN like the sentence
  // list's (getSentenceTranslation, cached on the row; offline once fetched).
  const [fetchedEnglish, setFetchedEnglish] = useState<Record<string, string | 'busy' | 'failed'>>({});
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [audioWait, setAudioWait] = useState<Record<string, 'asking' | 'coming'>>({});
  const [prompt, setPrompt] = useState(false);
  const [promptShown, setPromptShown] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteRef = useRef(noteId);
  noteRef.current = noteId;

  // 🎧 Real voices under the sentences: the showing's real rows (null until the device's search was read), the
  // ones played.
  const realOn = useRealVoicesEnabled();
  // A word he hasn't studied: the device's kit (undefined while it loads, null when unavailable = no flags).
  const unseenKit = useUnseenWords();
  // Worked out once per row for the showing (the seen set grows as he rates; this card's rows stay as they were).
  const unseenByKey = useRef<Map<string, UnseenWord[]>>(new Map());
  const unseenOf = (row: ListenRow): UnseenWord[] => {
    if (!unseenKit) return [];
    const key = `${word ?? ''}|${row.key}|${row.hanzi}`;
    const hit = unseenByKey.current.get(key);
    if (hit) return hit;
    const words = unseenWordMarksInSentence(row.hanzi, unseenContext(unseenKit, word));
    unseenByKey.current.set(key, words);
    return words;
  };
  // study.listen_context_shown waits for the flags (counted once the kit has loaded or failed) — never for the pick.
  const pendingShown = useRef<{ p: Parameters<typeof listenShownPropsWithReal>[0]; real: number } | null>(null);
  const [real, setReal] = useState<{ rows: RealVoiceMatch[] } | null>(null);
  const [realPlayed, setRealPlayed] = useState<Set<string>>(new Set());
  const anyPlayedRef = useRef(false);
  const { playing: realPlaying, play: playReal, around: playAround, notice: realNotice } = usePlaying();
  useEffect(() => {
    let live = true;
    setReal(null);
    const word0 = (word ?? '').trim();
    if (!realOn || !word0) {
      setReal({ rows: [] });
      return;
    }
    void (async () => {
      const kept = await cachedSearch(word0, noteId).catch(() => null);
      let rows: { rows: RealVoiceMatch[] } = { rows: [] };
      if (kept) {
        // The same showing again (a peek back): exactly the rows it showed.
        if (realShownIds && realShownIds.length) {
          const all = new Map(kept.result.matches.map((m) => [m.id, m] as const));
          rows = { rows: realShownIds.map((id) => all.get(id)).filter((m): m is RealVoiceMatch => !!m) };
        } else {
          const r = await listenRealRowsFor(kept.result.matches, online).catch(() => rows);
          rows = { rows: r.rows };
        }
      }
      if (!live) return;
      setReal(rows);
      // Refresh in the background (never waited on): a late answer fills only an empty, untouched showing.
      if (online && !kept?.fresh) {
        try {
          const fresh = await searchRealVoices(word0, 12, noteId);
          if (!live) return;
          const r = await listenRealRowsFor(fresh.matches, online);
          if (!live || !r.rows.length) return;
          setReal((prev) => (prev && prev.rows.length === 0 && !anyPlayedRef.current ? { rows: r.rows } : prev));
        } catch {
          // offline / failed: the TTS rows are there
        }
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId, word, realOn]);

  // Local first (offline), then the server when nothing is on the device yet.
  useEffect(() => {
    let live = true;
    setLoaded(false);
    setSettled(false);
    setSentences([]);
    void (async () => {
      const local = await getNoteSentenceRows(noteId, note).catch(() => [] as LocalNoteSentence[]);
      if (!live) return;
      setSentences(local);
      setLoaded(true);
      if (!local.some((r) => !isCardSentenceRow(r)) && online) {
        try {
          const remote = await fetchNoteSentences(noteId);
          if (live && remote.length > 0) {
            await putLocalNoteSentences(noteId, remote);
            const stored = await getNoteSentenceRows(noteId, note);
            cacheSentenceAudio(stored);
            if (live) setSentences(stored);
          }
        } catch {
          // The (empty) local set is fine.
        }
      }
      if (live) setSettled(true);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  const allRows = useMemo(
    () => listenContextRows(sentences),
    [sentences],
  );

  // The showing's sentences: picked once the rows and the heard history are known, then frozen (a sentence
  // played now must not drop out of the list). The set is remembered (never the same set twice in a row), the
  // numbers go out as study.listen_context_shown, and a showing leaving fewer than four unheard asks for more.
  useEffect(() => {
    if (pick || !settled || stats === null || real === null) return;
    const heardBefore = (key: string) => stats.get(sentenceHistoryKey(key))?.heard?.count ?? 0;
    // The same showing again: its rows as they were (nothing recorded or tracked twice).
    // (A key saved before the card's sentence was a row — `clue:<note>` — is that row's id now.)
    const again = (shownKeys ?? []).map((k) => canonicalSentenceKey(k, noteId)).filter((k) => allRows.some((r) => r.key === k));
    if (again.length > 0) {
      setPick({ keys: again, fresh: new Set(again.filter((k) => heardBefore(k) === 0)) });
      return;
    }
    // Always the full set of TTS sentences: the real rows go under them, never instead of them.
    const p = pickListenRows(allRows, stats, { seed, word, previous: lastShownListenKeys(noteId).map((k) => canonicalSentenceKey(k, noteId)) });
    const keys = p.rows.map((r) => r.key);
    const heardCount = (key: string) => stats.get(sentenceHistoryKey(key))?.heard?.count ?? 0;
    setPick({ keys, fresh: new Set(keys.filter((k) => heardCount(k) === 0)) });
    if (keys.length > 0) rememberShownListenKeys(noteId, keys);
    pendingShown.current = { p, real: real.rows.length };
    const want = listenTopUpWant(p);
    if (want) requestMoreSentences(noteId, want);
    // Enough fresh ones but fewer than two simple ones: the once-a-day listening top-up writes simple ones.
    else if (listenNeedsSimple(p)) void topUpListeningSentences([noteId], { want: 'simple' }).catch(() => {});
  }, [pick, settled, stats, allRows, seed, word, noteId, shownKeys, real]);

  useEffect(() => {
    const pending = pendingShown.current;
    if (!pending || unseenKit === undefined) return;
    pendingShown.current = null;
    const flagged = unseenKit ? unseenFlaggedRows(pending.p.rows.map((r) => unseenOf(r).length)) : null;
    const flaggedNotAdded = unseenKit ? unseenFlaggedRows(pending.p.rows.map((r) => notAddedCount(unseenOf(r)))) : null;
    track('study.listen_context_shown', listenShownPropsWithReal(pending.p, pending.real, flagged, flaggedNotAdded));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, unseenKit]);

  // The answer side's "🎧 Heard in your audio" lists the real rows the question showed first.
  const realIds = (real?.rows ?? []).map((m) => m.id);
  const realSignature = JSON.stringify(realIds);
  const onRealShownRef = useRef(onRealShown);
  onRealShownRef.current = onRealShown;
  useEffect(() => {
    if (real) onRealShownRef.current?.(realIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realSignature, real !== null]);

  const rows = useMemo(() => (pick ? listenShownRows(allRows, pick.keys, added) : []), [pick, allRows, added]);
  // The answer side shows these first, in this order (shared/study/answerOrder.ts).
  const shownList = useMemo(() => rows.map((r) => r.key), [rows]);
  const shownSignature = JSON.stringify(shownList);
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  useEffect(() => {
    if (pick && shownList.length > 0) onShownRef.current?.(shownList);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, shownSignature]);

  // Which clips this device holds (offline they are the only ones that play).
  const urlsKey = rows.map((r) => r.audioUrl ?? '').join('|');
  useEffect(() => {
    let live = true;
    const urls = rows.map((r) => r.audioUrl).filter((u): u is string => !!u);
    Promise.all(urls.map((u) => isAudioCached(u).then((ok) => [u, ok] as const).catch(() => [u, false] as const))).then(
      (pairs) => {
        if (live) setCached(Object.fromEntries(pairs));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlsKey]);

  const states: ListenRowState[] = rows.map((r) =>
    listenRowState(r, { online, cached: !!(r.audioUrl && cached[r.audioUrl]) }),
  );
  const realRows = real?.rows ?? [];
  const playable = states.filter(isPlayableRow).length + realRows.length;

  useEffect(() => {
    if (!isPlaying) setPlayingKey(null);
  }, [isPlaying]);

  useEffect(() => {
    onStats?.({ sentencesPlayed: played.size, realPlayed: realPlayed.size, wordFirstPromptShown: promptShown, playedWordAnyway: anyway });
  }, [played, realPlayed, promptShown, anyway, onStats]);

  // ▶ a real row: its question clip (a short window of a long lesson stretch), or the word alone. Never a
  // "heard" sentence (the TTS history and its top-ups count TTS rows only).
  const playRealRow = (m: RealVoiceMatch, what: 'sentence' | 'word') => {
    setPrompt(false);
    anyPlayedRef.current = true;
    setRealPlayed((prev) => (prev.has(m.id) ? prev : new Set(prev).add(m.id)));
    setPlayingKey(null);
    void playReal(`${m.id}:${what}`, m, what === 'word' ? wordClipWindow(m) : questionClipWindow(m), what, 'question');
  };
  // ⟲ Hear around it: the line with the one before and after — audio only (opening the source would show the text;
  // the answer side's "Heard in your audio" links to it).
  const playRealAround = (m: RealVoiceMatch) => {
    setPrompt(false);
    anyPlayedRef.current = true;
    setRealPlayed((prev) => (prev.has(m.id) ? prev : new Set(prev).add(m.id)));
    setPlayingKey(null);
    void playAround(`${m.id}:around`, m, 'question', true);
  };

  const markPlayed = (row: ListenRow) => {
    anyPlayedRef.current = true;
    setPlayed((prev) => (prev.has(row.hanzi) ? prev : new Set(prev).add(row.hanzi)));
    if (!heardRecorded.current.has(row.key)) {
      heardRecorded.current.add(row.key);
      recordSentenceHeard(noteId, row.key);
    }
  };

  const playRow = useCallback(
    (row: ListenRow, state: ListenRowState) => {
      if (state === 'unavailable') return;
      setPrompt(false);
      markPlayed(row);
      if (state === 'fetch') {
        if (audioWait[row.key]) return;
        const forNote = noteId;
        const sentenceId = row.sentenceId;
        const done = () =>
          setAudioWait((prev) => {
            const next = { ...prev };
            delete next[row.key];
            return next;
          });
        setAudioWait((prev) => ({ ...prev, [row.key]: 'asking' }));
        void awaitSentenceAudio(() => ensureSentenceAudio(sentenceId), {
          onComing: () => setAudioWait((prev) => ({ ...prev, [row.key]: 'coming' })),
          stopped: () => noteRef.current !== forNote,
        }).then((result) => {
          if (noteRef.current !== forNote) return;
          done();
          if (result.kind === 'ready') {
            setSentences((prev) => prev.map((s) => (s.id === sentenceId ? { ...s, audio_url: result.url } : s)));
            setPlayingKey(row.key);
            playAudio(result.url, row.hanzi);
          } else if (result.kind === 'unavailable') {
            setPlayingKey(row.key);
            playAudio(null, row.hanzi);
          }
        });
        return;
      }
      setPlayingKey(row.key);
      playAudio(state === 'ready' ? row.audioUrl : null, row.hanzi);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [audioWait, noteId, playAudio],
  );

  // Auto-play once the rows are known: the first ready TTS sentence, else the word — never a real row (they are
  // his to tap, under the sentences).
  const autoplayedRef = useRef(false);
  const cacheKnown = online || rows.every((r) => !r.audioUrl || r.audioUrl in cached);
  useEffect(() => {
    if (!autoplay || autoplayedRef.current || !loaded || !pick || !cacheKnown) return;
    autoplayedRef.current = true;
    onAutoplayed?.();
    const choice = listenAutoplay(true, states);
    if (choice.kind === 'sentence') {
      playRow(rows[choice.index], states[choice.index]);
      // Auto-play is not his tap: a real search arriving now may still fill in under the sentences.
      anyPlayedRef.current = false;
    } else if (choice.kind === 'word') {
      setPlayingKey(WORD_KEY);
      (onAutoplayWord ?? onPlayWord)();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, loaded, pick, cacheKnown]);


  const playWord = () => {
    setPlayingKey(WORD_KEY);
    onPlayWord();
  };
  const wordPlaying = isPlaying && playingKey === WORD_KEY;

  const tapWord = () => {
    const action = wordTapAction({ sentencesPlayed: played.size + realPlayed.size, playableSentences: playable, playedWordAnyway: anyway });
    if (action === 'prompt') {
      setPrompt(true);
      setPromptShown(true);
      return;
    }
    setPrompt(false);
    playWord();
  };

  const playAnyway = () => {
    setAnyway(true);
    setPrompt(false);
    playWord();
  };

  // "Play a sentence": the first TTS sentence that can play; a real row only when none can.
  const playFirstSentence = () => {
    const index = states.findIndex(isPlayableRow);
    setPrompt(false);
    if (index >= 0) playRow(rows[index], states[index]);
    else if (realRows.length > 0) playRealRow(realRows[0], 'sentence');
  };

  const toggleEnglish = (row: ListenRow) => {
    const opening = !englishShown.has(row.key);
    if (opening && !row.translation && (fetchedEnglish[row.key] === undefined || fetchedEnglish[row.key] === 'failed')) {
      const key = row.key;
      const local = sentences.find((s) => s.id === key);
      setFetchedEnglish((prev) => ({ ...prev, [key]: 'busy' }));
      void (async () => {
        const line = online && navigator.onLine !== false
          ? await getSentenceTranslation({ id: key, translation: null, explanation: local?.explanation ?? null }).catch(() => null)
          : null;
        if (noteRef.current !== noteId) return;
        setFetchedEnglish((prev) => ({ ...prev, [key]: line?.trim() || 'failed' }));
      })();
    }
    setEnglishShown((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  };

  const more = async () => {
    setGenerating(true);
    setError(null);
    const forNote = noteId;
    try {
      // Short of simple ones: ask for simple ones (listenMoreWant).
      const want = listenMoreWant(allRows, word) ?? undefined;
      await generateAndStoreSentenceSet(noteId, { count: moreSentencesCount(listenNaturalCount(allRows)), keepExisting: true, want });
      const stored = await getNoteSentenceRows(noteId, note);
      if (noteRef.current !== forNote) return;
      // The new sentences join this showing after the ones already up (they are all unheard).
      const before = new Set(allRows.map((r) => r.key));
      // Easy → hard among themselves, like the showing's own rows.
      const fresh = listenRowsByLevel(listenContextRows(stored).filter((r) => !before.has(r.key) && !r.contrived), word).map((r) => r.key);
      setSentences(stored);
      setAdded((prev) => [...prev, ...fresh]);
      setPick((prev) => (prev ? { ...prev, fresh: new Set([...prev.fresh, ...fresh]) } : prev));
      track('study.listen_more_sentences', { before: rows.length, after: rows.length + fresh.length });
    } catch (err) {
      console.error('[ListenContext] More sentences failed:', err);
      if (noteRef.current === forNote) setError(COPY.moreFailed);
    } finally {
      if (noteRef.current === forNote) setGenerating(false);
    }
  };

  return (
    <section className="listen-context" data-testid="listen-context">
      {(rows.length > 0 || (pick && realRows.length > 0)) && <h3 className="listen-context-head">{COPY.heading}</h3>}
      {rows.length > 0 ? (
        <>
          <ol className="listen-context-rows">
            {rows.map((row, i) => {
              const state = states[i];
              const heard = played.has(row.hanzi);
              const wait = audioWait[row.key];
              const isRowPlaying = playingKey === row.key && isPlaying;
              const showEn = englishShown.has(row.key);
              const fetched = fetchedEnglish[row.key];
              const english = row.translation
                ?? (fetched === 'busy' ? '…' : fetched === 'failed' ? COPY.translationOffline : fetched ?? null);
              const isNew = !heard && !!pick?.fresh.has(row.key);
              const level = listenRowLevel(row, word);
              const unseenMarks = unseenOf(row);
              const unseen = unseenMarks.length;
              const unseenLabel = unseenBadgeLabel(unseen, notAddedCount(unseenMarks));
              return (
                <li
                  key={row.key}
                  className={`listen-row listen-row--${state}${heard ? ' listen-row--played' : ''}`}
                  data-testid="listen-row"
                  data-key={row.key}
                  data-fresh={isNew ? 'true' : undefined}
                  data-level={level}
                  data-unseen={unseen > 0 ? unseen : undefined}
                >
                  <div className="listen-row-line">
                    <button
                      type="button"
                      className={`listen-row-play${isRowPlaying ? ' playing' : ''}`}
                      onClick={() => playRow(row, state)}
                      disabled={state === 'unavailable'}
                      aria-label={listenRowLabel(i, heard)}
                      data-testid="listen-row-play"
                    >
                      <span className="listen-row-icon" aria-hidden="true">{isRowPlaying ? '■' : '▶'}</span>
                      <span className="listen-row-num">{i + 1}</span>
                      {isNew && <span className="listen-row-new" title={COPY.newSentence} aria-label={COPY.newSentence} data-testid="listen-row-new" />}
                      <span className={`listen-row-level listen-row-level--${level}`} data-testid="listen-row-level">
                        {SENTENCE_LEVEL_LABELS[level]}
                      </span>
                      <span className="listen-row-status">
                        {wait
                          ? SENTENCE_AUDIO_COMING_LABEL
                          : state === 'unavailable'
                            ? COPY.unavailable
                            : heard
                              ? <span className="listen-row-check" aria-hidden="true">✓</span>
                              : null}
                      </span>
                    </button>
                    {(row.translation || !row.contrived) && (
                      <button
                        type="button"
                        className={`listen-row-en${showEn ? ' listen-row-en--on' : ''}`}
                        onClick={() => toggleEnglish(row)}
                        aria-pressed={showEn}
                        aria-label={showEn ? 'Hide the English' : 'Show the English'}
                        data-testid="listen-row-en"
                      >
                        EN
                      </button>
                    )}
                  </div>
                  {unseen > 0 && (
                    <span
                      className="listen-row-unseen"
                      role="img"
                      aria-label={unseenLabel}
                      title={unseenLabel}
                      data-testid="listen-row-unseen"
                    >
                      {unseenBadge(unseen)}
                    </span>
                  )}
                  {showEn && english && (
                    <p
                      className={`listen-row-translation${row.translation || (fetched && fetched !== 'busy' && fetched !== 'failed') ? '' : ' listen-row-translation--muted'}`}
                      data-testid="listen-row-translation"
                    >
                      {english}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      ) : pick && realRows.length === 0 ? (
        <p className="listen-context-empty">{COPY.noSentences}</p>
      ) : null}
      {/* 🎧 Real voices under the sentences: one tap plays the clip; "Word" plays the word alone. */}
      {pick && realRows.length > 0 && (
        <ul className="listen-context-rows listen-real-rows" data-testid="listen-real-rows">
          {realRows.map((m) => {
            const sentId = `${m.id}:sentence`;
            const wordId = `${m.id}:word`;
            const heard = realPlayed.has(m.id);
            const sentPlaying = realPlaying === sentId;
            const wordPlaying = realPlaying === wordId;
            const aroundPlaying = realPlaying === `${m.id}:around`;
            const label = questionRowLabel(m, { hanzi: word, english });
            return (
              <li key={m.id} className={`listen-row listen-row--real${heard ? ' listen-row--played' : ''}`} data-testid="listen-real-row" data-kind={m.kind} data-src={m.src}>
                <div className="listen-row-line">
                  <button
                    type="button"
                    className={`listen-row-play${sentPlaying ? ' playing' : ''}`}
                    onClick={() => playRealRow(m, 'sentence')}
                    aria-label={`${label}${heard ? ', played' : ''}`}
                    data-testid="listen-real-play"
                  >
                    <span className="listen-row-icon" aria-hidden="true">{sentPlaying ? '■' : '▶'}</span>
                    <span className="listen-real-label">{label}</span>
                    <span className="listen-row-status">{heard ? <span className="listen-row-check" aria-hidden="true">✓</span> : null}</span>
                  </button>
                  {canHearAround(m) && (
                    <button
                      type="button"
                      className={`listen-row-en listen-real-around${aroundPlaying ? ' listen-row-en--on' : ''}`}
                      onClick={() => playRealAround(m)}
                      aria-label={aroundPlaying ? 'Stop' : 'Hear around it'}
                      title="Hear around it: the line before, this one and the next"
                      data-testid="listen-real-around"
                    >
                      {aroundPlaying ? '■' : '⟲ Around'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`listen-row-en listen-real-word${wordPlaying ? ' listen-row-en--on' : ''}`}
                    onClick={() => playRealRow(m, 'word')}
                    aria-label="Play the real word"
                    data-testid="listen-real-word"
                  >
                    {wordPlaying ? '■' : 'Word'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {realNotice && <p className="rv-notice" role="status">{realNotice}</p>}

      {online && loaded && (
        <button
          type="button"
          className="listen-context-more"
          onClick={() => void more()}
          disabled={generating}
          data-testid="listen-more"
        >
          {generating ? COPY.generating : COPY.more}
        </button>
      )}
      {error && <p className="listen-context-error" role="alert">{error}</p>}

      {prompt && (
        <div className="listen-word-prompt" role="alertdialog" aria-labelledby="listen-word-prompt-title" data-testid="listen-word-prompt">
          <p id="listen-word-prompt-title" className="listen-word-prompt-title">{COPY.promptTitle}</p>
          <p className="listen-word-prompt-body">{COPY.promptBody}</p>
          <div className="listen-word-prompt-actions">
            <button type="button" className="btn btn-primary" onClick={playFirstSentence} data-testid="listen-word-sentence">
              {COPY.promptSentence}
            </button>
            <button type="button" className="btn btn-secondary" onClick={playAnyway} data-testid="listen-word-anyway">
              {COPY.promptAnyway}
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`btn btn-secondary listen-word${wordPlaying ? ' playing' : ''}`}
        onClick={tapWord}
        data-testid="listen-word"
      >
        <span aria-hidden="true">{wordPlaying ? '■' : '▶'}</span> {COPY.word}{wordSuffix}
      </button>
      {wordNote}
    </section>
  );
}
