/**
 * "Or say a sentence" on the English → 汉字 card (meaning_to_hanzi; docs/STUDY_SESSION.md "Say the answer" → "Or say a
 * sentence"; rules shared/study/productionSentence.ts, Lab ui/study/ProductionSentenceUi.kt).
 *
 * Question side — under the English meaning, a compact list of ≤ 5 of the note's example sentences IN ENGLISH (never
 * their Chinese / pinyin before the answer), one per row:
 *
 *     Or say a sentence:
 *     │ I'm going to the bank to get money.  │
 *     │ Let's go to the bank.                │
 *     │ What time does the bank open?        │
 *
 * Fewer than four → the sentence top-up is asked for more (`productionTopUpWant` → `requestMoreSentences`), so the
 * next showing has more to choose from.
 *
 * A tap picks one (highlighted; "Say this in Chinese:"), and the 🎤 then records his Chinese for it; a second tap
 * clears it. Not picking = as before (the word, or a sentence of his own). The list holds still for the showing
 * (`useProductionExamples`, `productionShownKeys`): nothing new is ever inserted while it is up.
 *
 * Answer side — a spoken answer that used the word in a sentence (`isProductionSentenceAttempt`) counts as right
 * ("✓ Used in a sentence" on the You said row, YouSaidRow `sentence`), and under it: the example he translated
 * ("The example: … ▶", to compare) and Jev's instant read of his sentence (InstantFeedbackLine — nothing when it's
 * fine, else a small flag pill with the better version made automatically: the grey hanzi line, tap to expand). Practice only: no review
 * event, the rating is never blocked; offline → the word match only.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PRODUCTION_EXAMPLE_LABEL, PRODUCTION_SENTENCE_CHOSEN, PRODUCTION_SENTENCE_PROMPT, productionChosenExample, productionExamples, productionPickKey,
  productionSentenceApplies, productionShownExamples, productionShownKeys,
  productionSentenceFixTask, productionSentenceRequest, productionTopUpWant, type ProductionExample, type ProductionSentenceRow,
} from '@shared/study/productionSentence';
import { isCardSentenceKey } from '@shared/study/cardSentence';
import { sentenceHistoryKey, type SentenceStats } from '@shared/study/sentenceHistory';
import type { Note } from '../../types';
import { useNoteSentenceRows } from './useNoteSentenceRows';
import { InstantFeedbackLine, useInstantFeedback } from '../instantFeedback/InstantFeedbackLine';
import { matchesExampleSentence } from '@shared/instant-feedback/exampleMatch';
import { diffHanzi } from '@shared/lesson/answer-check';
import { PractiseSentence } from '../coach/PractiseSentence';
import type { InstantRequest } from '../../api/instantFeedback';
import { track } from '../../services/analytics';
import { requestMoreSentences } from '../../services/sentencePractice';
import './ProductionSentences.css';

/** An offered example and its clip (▶ on the answer side). */
export type ProductionExampleWithAudio = ProductionExample & { audio_url: string | null };

/**
 * The examples this card offers (device data: the note's sentence rows + their cached English; [] while loading),
 * frozen for the showing (`productionShownKeys`): once the rows and his history are read, the list and its order stay
 * until the card leaves — a sentence whose English is fetched meanwhile, or one a top-up / sync brings, waits for the
 * next showing instead of pushing the rows down under his finger. `restoredShown` = the list a resumed card showed
 * (`production_shown`). Returns the examples and the frozen keys (for the resume point; null = not frozen yet).
 */
export function useProductionExamples(
  note: Note,
  cardType: string,
  stats: ReadonlyMap<string, SentenceStats> | null,
  restoredShown: readonly string[] | null = null,
): { examples: ProductionExampleWithAudio[]; shown: string[] | null } {
  const applies = productionSentenceApplies(cardType, note.hanzi);
  // The card's own sentence may lack its English (MCP-added / older notes): fetched once when online, cached on the row.
  const rows = useNoteSentenceRows(note, applies, { fetchMissingEnglish: true });
  const args = useMemo(() => {
    if (!applies || !rows) return null;
    let alternatives: string[] = [];
    try { alternatives = note.alternatives ? (JSON.parse(note.alternatives) as string[]) : []; } catch { alternatives = []; }
    const hiddenKeys = rows.filter((r) => !!stats?.get(sentenceHistoryKey(r.key))?.hidden).map((r) => r.key);
    const productionRows: ProductionSentenceRow[] = rows.map((r) => ({
      key: r.key, hanzi: r.hanzi, translation: r.translation, pinyin: r.pinyin, focus: r.focus ?? null, fromCard: isCardSentenceKey(r.key),
    }));
    return { cardType, word: note.hanzi, alternatives, rows: productionRows, hiddenKeys };
  }, [applies, rows, stats, cardType, note.hanzi, note.alternatives]);
  // Fewer than four to choose from → more are made in the background for the next showing (one job per note a
  // day on the server, at most every ten minutes here; offline it waits for the sync). Once the history is read.
  const topUp = args && stats ? productionTopUpWant(args) : null;
  const topUpCount = topUp?.count ?? 0;
  useEffect(() => {
    if (topUpCount > 0) requestMoreSentences(note.id, { reason: 'production', count: topUpCount });
  }, [note.id, topUpCount]);
  // The showing's list: frozen the first time it can offer something once the rows AND the history are read.
  const [frozen, setFrozen] = useState<string[] | null>(() => (restoredShown?.length ? [...restoredShown] : null));
  const offered = useMemo(() => (args ? productionExamples(args) : []), [args]);
  const shownKeys = productionShownKeys({ shown: frozen, offered, ready: !!args && !!stats });
  const shownSig = shownKeys?.join('\n') ?? '';
  useEffect(() => {
    if (!frozen && shownSig) setFrozen(shownSig.split('\n'));
  }, [frozen, shownSig]);
  // Nothing shows until it is frozen (the history is a local read: a moment), so a late history never reshuffles a
  // list already on screen. The rows re-read (a note field synced): the frozen list stays meanwhile, never blinks out.
  const last = useRef<ProductionExampleWithAudio[]>([]);
  const examples = useMemo(() => {
    if (!shownSig) return [];
    if (!args || !rows) return last.current;
    const audio = new Map(rows.map((r) => [r.key, r.audio_url]));
    return productionShownExamples(args, shownSig.split('\n')).map((e) => ({ ...e, audio_url: audio.get(e.key) ?? null }));
  }, [args, rows, shownSig]);
  last.current = examples;
  return useMemo(() => ({ examples, shown: shownSig ? shownSig.split('\n') : null }), [examples, shownSig]);
}

/** The question side's list: tap to pick (and tap again to clear). */
export function ProductionSentencePicker({ examples, chosenKey, onPick, where }: {
  examples: ProductionExample[];
  chosenKey: string | null;
  onPick: (key: string | null) => void;
  where?: string;
}) {
  if (examples.length === 0) return null;
  const chosen = productionChosenExample(examples, chosenKey);
  return (
    <div className="production-sentences" data-testid="production-sentences" data-chosen={chosen ? chosen.key : ''} data-keys={examples.map((e) => e.key).join(' ')}>
      <div className="production-sentences-label" id="production-sentences-label">{chosen ? PRODUCTION_SENTENCE_CHOSEN : PRODUCTION_SENTENCE_PROMPT}</div>
      <div className="production-sentences-list" role="group" aria-labelledby="production-sentences-label">
        {examples.map((e, i) => {
          const on = e.key === chosenKey;
          return (
            <button
              key={e.key}
              type="button"
              className={`production-sentence${on ? ' production-sentence--on' : ''}`}
              aria-pressed={on}
              data-testid={`production-sentence-${i}`}
              data-key={e.key}
              onClick={(ev) => {
                ev.stopPropagation();
                // The row's own key (never its position): this row is the one picked.
                const next = productionPickKey(chosenKey, e.key);
                track('study.production_sentence_pick', { action: next ? 'select' : 'clear', index: i, source: e.fromCard ? 'card' : 'set', offered: examples.length, ...(where ? { where } : {}) });
                onPick(next);
              }}
            >
              {on && <span className="production-sentence-tick" aria-hidden="true">✓</span>}
              <span lang="en">{e.english}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The answer side under "You said": the example to compare (when one was picked) + the instant read of his sentence. */
export function ProductionSentenceResult({ word, english, sentence, example, online, onCoach, onPlayExample, exampleSentences, where, exampleInRow = false }: {
  word: string;
  english: string;
  /** His sentence (the transcript, tidied). */
  sentence: string;
  /** The English example he picked (null = a sentence of his own). */
  example: ProductionExampleWithAudio | null;
  online: boolean;
  onCoach: (sentence: string) => void;
  onPlayExample: (example: ProductionExampleWithAudio) => void;
  /**
   * The note's example sentences (the card's own + the set): saying one of them (or the picked example) is clean — no
   * instant read (docs/INSTANT_FEEDBACK.md "Quiet when clear"). null = still being read (the read waits); omitted = none.
   */
  exampleSentences?: readonly string[] | null;
  where?: string;
  /**
   * The "You said" row above already shows the example (its target line, ▶ and his take diffed against it — YouSaidRow
   * `target`): only 🎤 Say it stays here, never a second copy of the sentence.
   */
  exampleInRow?: boolean;
}) {
  const request = useMemo<InstantRequest>(
    () => productionSentenceRequest({ word, english, answer: sentence, example }),
    [word, english, sentence, example],
  );
  const known = exampleSentences === undefined ? [] : exampleSentences;
  const isExample = !!known && matchesExampleSentence(sentence, [example?.hanzi, ...known]);
  const instant = useInstantFeedback(known && !isExample ? request : null, online);
  const task = productionSentenceFixTask(word, english, example);
  // His take differs from the picked example: the example's characters he didn't say are marked (device-side LCS).
  const exampleDiff = useMemo(() => (example && !isExample && !exampleInRow ? diffHanzi(sentence, example.hanzi) : null), [example, isExample, sentence, exampleInRow]);
  return (
    <div className="production-result" data-testid="production-result" data-surface={request.surface} data-example-match={isExample ? 'true' : 'false'}>
      {example && exampleInRow && (
        <div className="production-example production-example--practise" data-testid="production-example">
          {/* 🎤 Practise saying the example (the Coach's practise row: practice only — no review event, nothing kept). */}
          <PractiseSentence
            hanzi={example.hanzi}
            testId="production-example-practise"
            label="Say it"
            showListen={false}
            surface="production_example_practise"
            className="production-example-practise"
            onOutcome={(o) => track('coach.practise_say', { result: o, other: false, surface: 'production_example', ...(where ? { where } : {}) })}
          />
        </div>
      )}
      {example && !exampleInRow && (
        <div className="production-example" data-testid="production-example">
          <span className="production-example-label">{PRODUCTION_EXAMPLE_LABEL}:</span>{' '}
          <span className="production-example-hanzi" lang="zh-CN" data-testid="production-example-hanzi" data-diff={exampleDiff ? 'true' : undefined}>
            {exampleDiff
              ? exampleDiff.expected.map((c, i) => (
                <span key={i} className={c.hit ? undefined : 'production-example-missed'} data-missed={c.hit ? undefined : 'true'}>{c.ch}</span>
              ))
              : example.hanzi}
          </span>
          <button
            type="button"
            className="production-example-play"
            aria-label="Play the example"
            data-testid="production-example-play"
            onClick={(e) => { e.stopPropagation(); onPlayExample(example); }}
          >
            ▶
          </button>
          {example.pinyin && <div className="production-example-pinyin">{example.pinyin}</div>}
          {/* 🎤 Practise saying the example (the Coach's practise row: practice only — no review event, nothing kept). */}
          <PractiseSentence
            hanzi={example.hanzi}
            testId="production-example-practise"
            label="Say it"
            showListen={false}
            surface="production_example_practise"
            className="production-example-practise"
            onOutcome={(o) => track('coach.practise_say', { result: o, other: false, surface: 'production_example', ...(where ? { where } : {}) })}
          />
        </div>
      )}
      {!isExample && <InstantFeedbackLine
        surface={request.surface}
        state={instant}
        sentence={sentence}
        fix={{ words: [word], task, input: 'spoken' }}
        onCoach={onCoach}
        allowFinal
        online={online}
        where={where ?? 'session'}
        reasonRequest={request}
      />}
    </div>
  );
}
