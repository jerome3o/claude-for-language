import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { charChipLabel, OWN_CARD_BADGE, type CharRecord, type CharWord, type CharWordRow, type WordRecord } from '@shared/chars';
import { buildDrill, relatedWords, resolveWord, wordChars, wordFrequencyLabel, type DrillTarget, type WordItem } from '@shared/explorer';
import { EXPLORER_ADD_WAIT_MS } from '@shared/explorer/addCard';
import { hanCharacters } from '@shared/progress/known';
import { isIdiomShaped, showIdiomLink } from '@shared/idioms';
import { hasCachedIdiom } from '../../services/idioms';
import type { ReaderWordExplanation } from '@shared/reader/words';
import { charWordStatuses, lookupChar, ownCardsFor, prefetchChars, type OwnCardInfo } from '../../services/charDict';
import { lookupWord, type WordLookup } from '../../services/wordDict';
import { loadWordFrequency } from '../../services/wordFrequency';
import { findExistingNotes } from '../../services/studyBumps';
import { cachedWordExplanation, getWordExplanation } from '../../services/readerWords';
import { getTTSWithCache } from '../../services/ttsCache';
import { track } from '../../services/analytics';
import { createAudioPlayer } from '../../utils/audioPlayback';
import { devicePinyin } from '../../utils/autoPinyin';
import { useTTS } from '../../hooks/useAudio';
import { db, type LocalNote } from '../../db/database';
import { WordTagPills } from '../wordTags/WordTagPills';
import { CardTieIn } from './CardTieIn';
import { RealVoicesSection } from '../realVoices/RealVoices';
import { ExplorableText } from './ExplorableText';
import { useExplorer } from './ExplorerContext';
import { WordRows } from './CharacterView';
import { FrequencyKey, FrequencyKeyButton, decalClass, decalFor, useDecalIndex } from './FrequencyDecal';

const online = () => typeof navigator === 'undefined' || navigator.onLine;

/** `p`'s value, or `fallback` once `ms` have passed (a tap never waits forever). */
function within<T>(p: Promise<T> | null, ms: number, fallback: T): Promise<T> {
  if (!p) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

interface Example {
  id: string;
  hanzi: string;
  translation: string;
}

type More = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; value: ReaderWordExplanation } | { kind: 'offline' } | { kind: 'error'; message: string };

/** A character's meaning in this word: the reading with this syllable, else its main meaning (short). */
function charMeaning(record: CharRecord | undefined, syllable: string | null): string {
  if (!record) return '';
  const reading = syllable ? record.readings.find((r) => r.pinyin === syllable) : undefined;
  return (reading?.english || record.meaning).split(/[;,]/)[0].trim();
}

/** The learner's own cards that use the word (not the word's own card): up to three. */
async function examplesFor(hanzi: string): Promise<Example[]> {
  const out: Example[] = [];
  await db.notes
    .filter((n) => {
      if (out.length >= 3 || !n.hanzi || n.hanzi.trim() === hanzi) return false;
      if (n.hanzi.includes(hanzi)) out.push({ id: n.id, hanzi: n.hanzi, translation: n.english ?? '' });
      else if (n.sentence_clue?.includes(hanzi)) out.push({ id: n.id, hanzi: n.sentence_clue, translation: n.sentence_clue_translation ?? '' });
      return false;
    })
    .count()
    .catch(() => 0);
  return out;
}

/**
 * The Word view (docs/LANGUAGE_EXPLORER.md): hanzi · ▶ · pinyin · meaning · how common, a chip
 * per character (→ Character view), the card tie-in (open / ⚡ study today, or + Add as card),
 * dictionary senses, the sentence it was tapped in and the learner's own cards with it (both
 * explorable), "More about this word" (online, cached) and related words (→ Word view).
 * Everything on the device renders at once; the network only fills what isn't cached.
 */
export function WordView({
  item,
  cardHanzi,
  onClose,
  footer,
  onDrill,
}: {
  item: WordItem;
  cardHanzi?: string | null;
  onClose: () => void;
  /** The explorer's pinned footer (the card tie-in renders there). */
  footer?: HTMLElement | null;
  /** "🎯 Quick drill" over this word and its related words. */
  onDrill?: (target: DrillTarget, pool: CharWord[]) => void;
}) {
  const hanzi = item.hanzi;
  const explorer = useExplorer();
  const navigate = useNavigate();
  const [lookup, setLookup] = useState<WordLookup | null>(null);
  const [charRecords, setCharRecords] = useState<CharRecord[]>([]);
  const [rank, setRank] = useState<number | null>(null);
  const [rankOf, setRankOf] = useState<((w: string) => number | null) | null>(null);
  const freqIdx = useDecalIndex();
  const [keyOpen, setKeyOpen] = useState(false);
  const [existing, setExisting] = useState<Array<{ note: LocalNote; deckName: string }> | null>(null);
  const [examples, setExamples] = useState<Example[]>([]);
  const [related, setRelated] = useState<CharWordRow<CharWord>[] | null>(null);
  // Which of its characters he has as a card of their own (the chip badges).
  const [ownCards, setOwnCards] = useState<Record<string, OwnCardInfo>>({});
  const [more, setMore] = useState<More>({ kind: 'idle' });
  const [playing, setPlaying] = useState(false);
  const [idiomKnown, setIdiomKnown] = useState(false);
  const player = useRef(createAudioPlayer());
  const tts = useTTS();
  const sentence = item.sentence || hanzi;
  // The lookups in flight: "+ Add as card" tapped before they answer waits for them (≤ 8 s), so a
  // fast tap never saves a card without its meaning (shared/explorer/addCard.ts).
  const lookupDone = useRef<Promise<WordLookup | null> | null>(null);
  const charsDone = useRef<Promise<CharRecord[]> | null>(null);

  useEffect(() => {
    let alive = true;
    const chars = hanCharacters(hanzi);
    // Local first (instant), then one batched call for the characters this device lacks.
    charsDone.current = (async () => {
      const local = await Promise.all(chars.map((c) => lookupChar(c).catch(() => null)));
      const ok = local.flatMap((r) => (r?.status === 'ok' ? [r.record] : []));
      if (alive) setCharRecords(ok);
      if (ok.length < chars.length && online()) {
        await prefetchChars(chars).catch(() => 0);
        const again = await Promise.all(chars.map((c) => lookupChar(c).catch(() => null)));
        const records = again.flatMap((r) => (r?.status === 'ok' ? [r.record] : []));
        if (alive) setCharRecords(records);
        return records;
      }
      return ok;
    })();
    lookupDone.current = lookupWord(hanzi).then(
      (r) => {
        if (alive) setLookup(r);
        return r;
      },
      () => null,
    );
    void loadWordFrequency().then((idx) => {
      if (!alive || !idx) return;
      setRank(idx.words.get(hanzi) ?? null);
      setRankOf(() => (w: string) => idx.words.get(w) ?? null);
    });
    void findExistingNotes(hanzi).then((e) => alive && setExisting(e)).catch(() => alive && setExisting([]));
    void ownCardsFor(chars).then((o) => alive && setOwnCards(o)).catch(() => {});
    void examplesFor(hanzi).then((e) => alive && setExamples(e));
    if (isIdiomShaped(hanzi)) void hasCachedIdiom(hanzi).then((k) => alive && setIdiomKnown(k));
    void cachedWordExplanation(hanzi, sentence).then((c) => alive && c && setMore({ kind: 'ready', value: c }));
    const p = player.current;
    return () => {
      alive = false;
      p.dispose();
    };
  }, [hanzi, sentence]);

  useEffect(() => {
    if (charRecords.length === 0) return;
    let alive = true;
    const words = relatedWords(hanzi, charRecords, rankOf ?? (() => null)).map((r) => r.word);
    charWordStatuses(words, cardHanzi)
      .then((rows) => {
        // Keep the related order (statuses never reorder here, only the card's own word goes first).
        const byHanzi = new Map(rows.map((r) => [r.word.hanzi, r]));
        if (alive) setRelated(words.map((w) => byHanzi.get(w.hanzi) ?? { word: w, status: 'none', note_ids: [], current: false }));
      })
      .catch(() => alive && setRelated(words.map((w) => ({ word: w, status: 'none', note_ids: [], current: false }))));
    return () => {
      alive = false;
    };
  }, [hanzi, charRecords, rankOf, cardHanzi]);

  const record: WordRecord | null = lookup?.status === 'ok' ? lookup.record : null;
  const word = resolveWord(hanzi, {
    record,
    charWords: charRecords.flatMap((r) => r.words),
    notes: existing?.map((e) => e.note) ?? [],
    hint: { pinyin: item.pinyin, gloss: item.gloss },
    rank,
    // Pinyin from a card / the tapped text is checked per character (吴侬软语 "…kuǎn…" → ruǎn).
    device: devicePinyin(charRecords),
  });
  const chars = wordChars(hanzi, word.pinyin, word.syllables);
  const freq = wordFrequencyLabel(word.rank);
  const explanation = more.kind === 'ready' ? more.value : null;

  const play = async () => {
    if (playing) return;
    setPlaying(true);
    const id = player.current.claim();
    const blob = await getTTSWithCache(hanzi).catch(() => null);
    if (!player.current.isCurrent(id)) return;
    if (!blob) {
      setPlaying(false);
      tts.speak(hanzi);
      return;
    }
    player.current.play(blob, { onEnded: () => setPlaying(false), onError: () => setPlaying(false) });
  };

  const askMore = async () => {
    track('explorer.more', { kind: 'word' });
    if (!online()) return setMore({ kind: 'offline' });
    setMore({ kind: 'loading' });
    try {
      const value = await getWordExplanation({ word: hanzi, sentence, pinyin: word.pinyin || undefined, gloss: word.english || undefined });
      setMore({ kind: 'ready', value });
    } catch (e) {
      setMore(online() ? { kind: 'error', message: e instanceof Error ? e.message : 'Claude could not explain this word just now' } : { kind: 'offline' });
    }
  };

  const decks = existing ? [...new Set(existing.map((e) => e.deckName))] : [];

  /** "+ Add as card": waits for the word / character lookups still in flight, then resolves again. */
  const chunkForAdd = async () => {
    const [found, records] = await Promise.all([
      within(lookupDone.current, EXPLORER_ADD_WAIT_MS, lookup),
      within(charsDone.current, EXPLORER_ADD_WAIT_MS, charRecords),
    ]);
    const now = resolveWord(hanzi, {
      record: found?.status === 'ok' ? found.record : null,
      charWords: records.flatMap((r) => r.words),
      notes: existing?.map((e) => e.note) ?? [],
      hint: { pinyin: item.pinyin, gloss: item.gloss },
      rank,
      device: devicePinyin(records),
    });
    return {
      hanzi,
      pinyin: explanation?.pinyin || now.pinyin,
      english: explanation?.english || now.english,
      ...(explanation?.fun_facts ? { fun_facts: explanation.fun_facts } : {}),
      ...(explanation?.sentence_clue
        ? {
            sentence_clue: explanation.sentence_clue,
            sentence_clue_pinyin: explanation.sentence_clue_pinyin,
            sentence_clue_translation: explanation.sentence_clue_translation,
          }
        : {}),
    };
  };
  const drillTarget: DrillTarget | null = word.english ? { kind: 'word', word: { hanzi, pinyin: word.pinyin, english: word.english }, syllables: word.syllables } : null;
  const drillPool: CharWord[] = (related ?? []).map((r) => r.word);

  return (
    <div className="xp-view" data-testid="explorer-word-view">
      <div className="xp-word-head">
        <div className="xp-word-hanzi" lang="zh-CN">{hanzi}</div>
        <button type="button" className={`xp-play${playing ? ' playing' : ''}`} onClick={() => void play()} aria-label={`Play ${hanzi}`}>
          {playing ? '■' : '▶'}
        </button>
      </div>
      {word.pinyin && <div className="xp-word-pinyin">{explanation?.pinyin || word.pinyin}</div>}
      {(word.english || explanation?.english) && <div className="xp-word-english">{word.english || explanation?.english}</div>}
      {!word.english && !explanation && lookup?.status === 'offline' && charRecords.length === 0 && (
        <div className="xp-muted" data-testid="explorer-word-offline">You’re offline and this word isn’t on the device yet.</div>
      )}
      <div className="xp-chips">
        <span className={`xp-freq xp-freq--${freq.tier}`} data-testid="explorer-word-freq">{freq.text}</span>
      </div>
      {/* The card's word tags (docs/STUDY_SESSION.md "Word tags"); how common it is is the chip above. */}
      <WordTagPills
        hanzi={hanzi}
        aiTags={existing?.find((e) => e.note.word_tags)?.note.word_tags}
        source="explorer"
        exclude={['frequency']}
        className="word-tags--left"
      />

      {showIdiomLink(hanzi, { known: idiomKnown, senses: word.senses }) && (
        <button
          type="button"
          className="xp-idiom-row"
          data-testid="explorer-idiom-link"
          onClick={() => {
            onClose();
            navigate(`/idioms/${encodeURIComponent(hanzi)}?from=explorer`);
          }}
        >
          <span>📜 Story & usage</span>
          <span className="xp-idiom-sub">成语 · 典故 and how to use it →</span>
        </button>
      )}

      <section className="xp-section" aria-label="Characters">
        <div className="xp-char-chips">
          {chars.map((c, i) => {
            const own = ownCards[c.char]?.status ?? 'none';
            return (
              <button
                key={`${c.char}-${i}`}
                type="button"
                className={`xp-char-chip${c.tone ? ` tone-${c.tone}` : ''}${decalClass(decalFor(freqIdx, c.char, 'char'))}`}
                onClick={() => explorer.push({ kind: 'char', char: c.char })}
                aria-label={charChipLabel(c.char, c.syllable, own)}
                data-own={own}
                data-testid="explorer-char-chip"
              >
                {own !== 'none' && (
                  <span className={`xp-char-chip-own xp-char-chip-own--${own}`} aria-hidden="true" data-testid="explorer-char-chip-own">
                    {OWN_CARD_BADGE[own]}
                  </span>
                )}
                <span className="xp-char-chip-glyph" lang="zh-CN">{c.char}</span>
                {c.syllable && <span className="xp-char-chip-pinyin">{c.syllable}</span>}
                <span className="xp-char-chip-meaning">{charMeaning(charRecords.find((r) => r.char === c.char), c.syllable)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {word.senses.length > 1 && (
        <section className="xp-section">
          <h3 className="xp-h">Meaning</h3>
          <ol className="xp-senses">
            {word.senses.map((s) => <li key={s}>{s}</li>)}
          </ol>
        </section>
      )}

      {(item.sentence || examples.length > 0) && (
        <section className="xp-section" aria-label="Sentences">
          <h3 className="xp-h">{item.sentence ? 'In context' : 'In your cards'}</h3>
          {item.sentence && (
            <div className="xp-example">
              <ExplorableText text={item.sentence} source="other" className="xp-example-zh" highlight={hanzi} />
            </div>
          )}
          {examples.map((ex) => (
            <div key={ex.id} className="xp-example">
              <ExplorableText text={ex.hanzi} source="other" className="xp-example-zh" highlight={hanzi} />
              {ex.translation && <div className="xp-example-en">{ex.translation}</div>}
            </div>
          ))}
        </section>
      )}

      <RealVoicesSection query={hanzi} where="explorer" />

      <section className="xp-section">
        {explanation ? (
          <div className="char-sheet-more" data-testid="explorer-word-more">{explanation.explanation}</div>
        ) : more.kind === 'loading' ? (
          <div className="char-sheet-more char-sheet-more--muted">Asking Claude about {hanzi}…</div>
        ) : (
          <>
            {more.kind === 'offline' && <div className="char-sheet-more char-sheet-more--muted">Needs internet.</div>}
            {more.kind === 'error' && <div className="char-sheet-more char-sheet-more--muted">{more.message}</div>}
            <button type="button" className="btn btn-secondary char-sheet-action" onClick={() => void askMore()}>
              ✨ More about this word
            </button>
          </>
        )}
        {onDrill && drillTarget && buildDrill(drillTarget, drillPool, 1).length > 0 && (
          <button type="button" className="btn btn-secondary char-sheet-action xp-drill-btn" onClick={() => onDrill(drillTarget, drillPool)} data-testid="explorer-drill-start">
            🎯 Quick drill
          </button>
        )}
      </section>

      {related && related.length > 0 && (
        <section className="char-sheet-words" aria-label="Related words">
          <div className="char-sheet-words-head">
            <h3>
              Related words <FrequencyKeyButton open={keyOpen} onToggle={() => setKeyOpen((o) => !o)} />
            </h3>
          </div>
          {keyOpen && <FrequencyKey />}
          <WordRows
            rows={related}
            highlight={hanzi}
            decalOf={freqIdx ? (h) => decalFor(freqIdx, h, 'word') : undefined}
            onOpen={(row) => explorer.push({ kind: 'word', hanzi: row.word.hanzi, pinyin: row.word.pinyin, gloss: row.word.english })}
          />
        </section>
      )}
      <p className="char-sheet-credit">Dictionary: CC-CEDICT, wordfreq — see Settings → App → About.</p>

      {footer && createPortal(
        <CardTieIn
          kind="word"
          hanzi={hanzi}
          have={existing === null ? null : { noteIds: existing.map((e) => e.note.id), line: `📚 You have this card in ${decks.join(', ')}` }}
          addLabel="+ Add as card"
          chunk={chunkForAdd}
          onClose={onClose}
          testIds={{ root: 'explorer-word-card', checking: 'explorer-checking-cards', add: 'explorer-add-card' }}
        />,
        footer,
      )}
    </div>
  );
}
