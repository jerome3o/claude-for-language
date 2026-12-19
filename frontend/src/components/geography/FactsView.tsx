/**
 * 🗺️ China map — Round 3, the basics (docs/GEOGRAPHY.md "Round 3"), one place:
 * - **Learn**: each fact — Chinese, pinyin, English — ▶ to hear it (practice TTS, cached) and 🎤 Say it back (the
 *   coach's Practise saying it: the same live transcription, checked like a spoken answer, "You said" marked). A fact
 *   said back right counts as said; the session is kept (and re-kept as more are said) and uploaded by the outbox.
 * - **Recall**: "Say 3 things about 四川" — in Chinese or English, said or typed — checked by Claude
 *   (POST /api/geography/fact-check): each claim ✓ accurate / ✗ not quite (+ a one-line correction) / ? unsure, a listed
 *   fact ticked off where it matches. Needs a connection; offline it says so and keeps what he wrote.
 */
import { useMemo, useRef, useState } from 'react';
import {
  GEO_FACT_MASTERY_DAYS, GEO_FACT_TOPIC_LABEL, GEO_RECALL_TARGET, geoFactCheckSummary, geoFactsOf, geoFactsProgress, geoRegion,
  type GeoFactCheck, type GeoFactsResult,
} from '@shared/geography';
import { PractiseSentence } from '../coach/PractiseSentence';
import { VoiceTextInput, type DictatedAnswer } from '../voice/VoiceTextInput';
import { Confetti } from '../Confetti';
import { track } from '../../services/analytics';
import { studyFeel } from '../../services/studyFeel';
import { studyToday } from '../../services/studyDay';
import { FactCheckError, checkFacts } from '../../services/geography';
import { isFactSaidRight as isSaidRight } from '@shared/geography';
import './FactsView.css';

function uuid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `facts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface FactsViewProps {
  region: string;
  results: GeoFactsResult[];
  onRecord: (result: GeoFactsResult) => void;
  onBack: () => void;
  initialMode?: 'learn' | 'recall';
}

export function FactsView({ region, results, onRecord, onBack, initialMode = 'learn' }: FactsViewProps) {
  const r = geoRegion(region);
  const facts = geoFactsOf(region);
  const [mode, setMode] = useState<'learn' | 'recall'>(initialMode);
  const progress = geoFactsProgress(results, region);

  // The learn session: one id, re-kept with each fact said back right.
  const learn = useRef<{ id: string; startedAt: number; said: string[] } | null>(null);
  const [sessionSaid, setSessionSaid] = useState<string[]>([]);
  const said = useMemo(() => new Set([...progress.said, ...sessionSaid]), [progress.said, sessionSaid]);

  const factSaid = (id: string, state: string, topic: string) => {
    const right = isSaidRight(state);
    const first = right && !said.has(id);
    track('geography.fact_said', { result: state, topic, first });
    if (!right) return;
    if (!learn.current) learn.current = { id: uuid(), startedAt: Date.now(), said: [] };
    if (learn.current.said.includes(id)) return;
    learn.current.said = [...learn.current.said, id];
    setSessionSaid(learn.current.said);
    if (first) studyFeel('round_right');
    onRecord({
      id: learn.current.id, kind: 'facts_learn', scope: region, study_day: studyToday(), started_at: learn.current.startedAt,
      finished_at: Date.now(), facts: learn.current.said, claims: 0, accurate: 0, inaccurate: 0, via: 'solo', client: 'web',
    });
  };

  // The recall round.
  const recall = useRef<{ id: string; startedAt: number } | null>(null);
  const [checks, setChecks] = useState<GeoFactCheck[]>([]);
  const [draft, setDraft] = useState('');
  const [lang, setLang] = useState<'zh' | 'en'>('zh');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = geoFactCheckSummary(checks);
  const reached = summary.accurate >= GEO_RECALL_TARGET;

  const submit = async (answer: DictatedAnswer) => {
    const text = answer.text.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const out = await checkFacts(region, text);
      const all = [...checks, { claims: out.claims }];
      setChecks(all);
      setDraft('');
      const s = geoFactCheckSummary(all);
      track('geography.fact_check', {
        claims: out.summary.claims, accurate: out.summary.accurate, inaccurate: out.summary.inaccurate, unsure: out.summary.unsure,
        facts: out.summary.facts.length, lang,
      });
      if (s.accurate >= GEO_RECALL_TARGET && summary.accurate < GEO_RECALL_TARGET) studyFeel('round_done');
      else if (out.summary.accurate > 0) studyFeel('round_right');
      if (!recall.current) recall.current = { id: uuid(), startedAt: Date.now() };
      onRecord({
        id: recall.current.id, kind: 'facts_recall', scope: region, study_day: studyToday(), started_at: recall.current.startedAt,
        finished_at: Date.now(), facts: s.facts, claims: s.claims, accurate: s.accurate, inaccurate: s.inaccurate, via: 'solo', client: 'web',
      });
    } catch (e) {
      setError(e instanceof FactCheckError ? e.message : 'Couldn’t check that right now — try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  const factById = (id: string | null) => (id ? facts.find((f) => f.id === id) : undefined);

  return (
    <div className="facts" data-testid="geography-facts">
      <header className="geo-top geo-top--play">
        <button type="button" className="btn btn-secondary geo-close" onClick={onBack} aria-label="Back" data-testid="geography-facts-back">✕</button>
        <h1 className="geo-play-title">
          <span lang="zh-CN">{r?.hanzi}</span> · the basics
        </h1>
      </header>
      <div className="facts-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'learn'} className={`facts-tab ${mode === 'learn' ? 'is-on' : ''}`} onClick={() => setMode('learn')} data-testid="geography-facts-learn">
          📖 Learn
        </button>
        <button type="button" role="tab" aria-selected={mode === 'recall'} className={`facts-tab ${mode === 'recall' ? 'is-on' : ''}`} onClick={() => setMode('recall')} data-testid="geography-facts-recall">
          🎤 Recall
        </button>
      </div>
      <p className="facts-progress" data-testid="geography-facts-progress">
        Said back {said.size} / {facts.length} · recalled {new Set([...progress.recalled, ...summary.facts]).size} · {progress.goodDays.length} of {GEO_FACT_MASTERY_DAYS} good recall days
      </p>

      {mode === 'learn' && (
        <ul className="facts-list">
          {facts.map((f) => (
            <li key={f.id} className={`facts-card ${said.has(f.id) ? 'is-said' : ''}`} data-testid={`geography-fact-${f.id}`}>
              <div className="facts-card-head">
                <span className="facts-topic">{GEO_FACT_TOPIC_LABEL[f.topic]}</span>
                {said.has(f.id) && <span className="facts-said" data-testid={`geography-fact-said-${f.id}`}>✓ Said</span>}
              </div>
              <p className="facts-zh" lang="zh-CN">{f.zh}</p>
              <p className="facts-pinyin">{f.pinyin}</p>
              <p className="facts-en">{f.en}</p>
              <PractiseSentence
                hanzi={f.zh}
                testId={`geography-fact-practise-${f.id}`}
                label="Say it back"
                surface="geography_fact"
                onOutcome={(o) => factSaid(f.id, o, f.topic)}
              />
            </li>
          ))}
        </ul>
      )}

      {mode === 'recall' && (
        <div className="facts-recall">
          {reached && <Confetti />}
          <h2 className="facts-ask">
            Say {GEO_RECALL_TARGET} things about <span lang="zh-CN">{r?.hanzi}</span>
          </h2>
          <p className="facts-hint">Anything true counts — its capital, dialect, food, history… In Chinese or English, not word for word.</p>
          <div className="facts-score" data-testid="geography-recall-score">
            <strong>{Math.min(summary.accurate, GEO_RECALL_TARGET)}</strong> / {GEO_RECALL_TARGET} accurate
            {summary.accurate > GEO_RECALL_TARGET && ` (+${summary.accurate - GEO_RECALL_TARGET})`}
            {reached && <span className="facts-reached"> 🎉</span>}
          </div>
          {checks.length > 0 && (
            <ul className="facts-claims" data-testid="geography-claims">
              {checks.flatMap((c) => c.claims).map((c, i) => {
                const fact = factById(c.fact_id);
                return (
                  <li key={i} className={`facts-claim is-${c.verdict}`} data-verdict={c.verdict}>
                    <span className="facts-verdict">{c.verdict === 'accurate' ? '✓ Accurate' : c.verdict === 'inaccurate' ? '✗ Not quite' : '? Unsure'}</span>
                    <span className="facts-claim-text">{c.claim}</span>
                    {c.quote && c.quote !== c.claim && <span className="facts-quote" lang="zh-CN">“{c.quote}”</span>}
                    {c.correction && <span className="facts-correction">{c.correction}</span>}
                    {fact && <span className="facts-tick">Ticks off: <span lang="zh-CN">{fact.zh}</span></span>}
                  </li>
                );
              })}
            </ul>
          )}
          {error && <p className="facts-error" role="alert" data-testid="geography-recall-error">{error}</p>}
          <div className="facts-lang" role="radiogroup" aria-label="Language">
            <button type="button" role="radio" aria-checked={lang === 'zh'} className={`facts-lang-btn ${lang === 'zh' ? 'is-on' : ''}`} onClick={() => setLang('zh')}>中文</button>
            <button type="button" role="radio" aria-checked={lang === 'en'} className={`facts-lang-btn ${lang === 'en' ? 'is-on' : ''}`} onClick={() => setLang('en')} data-testid="geography-recall-en">English</button>
          </div>
          <VoiceTextInput
            key={lang}
            surface="geography_recall"
            value={draft}
            onChange={setDraft}
            onSubmit={(a) => void submit(a)}
            submitLabel={busy ? 'Checking…' : 'Check'}
            placeholder={lang === 'zh' ? '四川的省会是成都…' : 'The capital is Chengdu…'}
            listeningPlaceholder="Listening… say what you know"
            lang={lang}
            multiline
            disabled={busy}
            testId="geography-recall-input"
          />
          {checks.length > 0 && (
            <button type="button" className="btn btn-primary facts-done" onClick={onBack} data-testid="geography-recall-done">
              {reached ? 'Done 🎉' : 'Done'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
