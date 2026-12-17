/**
 * ⚡ Quick check (beta) — the Coach's experimental mode (docs/CHAT.md "⚡ Quick check (beta)"; rules shared/coach/quick.ts,
 * issue pills shared/instant-feedback/issues.ts; Lab `ui/coach/CoachQuickScreen.kt`).
 *
 * Jerome: "we could just give the Jev feedback and then have a follow-up button to explain it or go further. But also
 * the ability to retry … every subsequent retry we could get a hint." He writes / says a sentence → ONLY Jev's instant
 * read (no Claude): "✓ Natural" or "Not quite yet" (amber; red when the meaning is off / hard to follow) + the issue
 * pills, then 💡 Hint · ↻ Try again; small Explain · Go further links. 💡 reveals one level per tap for the current
 * attempt (where → what kind → the fix → Show the answer, Claude's help — /api/coach/quick-help); hints stay when he
 * tries again. ✓ Natural ends the chain: "✓ Natural — on try 3" → Next sentence / Explain anyway.
 *
 * What he said, in English (Dec 2026): under ✓ Natural a quiet line with the English of his sentence (the same help
 * call, asked at once on a pass — it also makes "Explain anyway" instant); on a not-quite attempt whose mistake changes
 * the meaning, the first 💡 hint of that attempt carries "What you wrote reads as: ‘…’" + one line why
 * (`quickLiteralReading`). Never the target sentence's English on a not-quite attempt.
 *
 * A new sentence, a new page (Dec 2026, `quickFreshReason`): a sentence handed in from the Chats box, one after
 * ✓ Natural, one on a chain left over an hour, or one clearly different from the last try starts a fresh chain — the old
 * tries, hints and English meaning go at once (a box sentence keeps the meaning in the box: it came with it). Opening on
 * a stale chain shows a fresh page; "New sentence" wipes it by hand. `coach.quick_fresh { reason, attempts, hints }`.
 *
 * Offline: "Quick check needs a connection" and his text stays in the box. The chain is kept on this device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  coachInstantRequest, emptyQuickChain, quickAddAttempt, quickFreshReason, quickTouch, QUICK_NEW_SENTENCE_LABEL, type QuickFreshEvent, quickAddHint, quickFinished, quickFinishLabel, quickHelpLabel,
  quickHintText, quickIssuePills, quickLiteralLine, quickLiteralReading, quickMainPill, quickNextHelp, quickPassed, quickShowAnswer,
  quickTranslationLine,
  COACH_QUICK_TITLE, QUICK_EXPLAIN_ANYWAY_LABEL, QUICK_EXPLAIN_LABEL, QUICK_FAILED, QUICK_GO_FURTHER_LABEL,
  QUICK_HELP_FAILED, QUICK_HELP_OFFLINE, QUICK_HINT_LEVEL_NAME, QUICK_MEANING_PLACEHOLDER, QUICK_NEXT_SENTENCE_LABEL,
  QUICK_OFFLINE, QUICK_PLACEHOLDER, QUICK_TRY_AGAIN_LABEL,
  type CoachMode, type QuickChain, type QuickHelp,
} from '@shared/coach/quick';
import { getInstantFeedback } from '../api/instantFeedback';
import { VoiceTextInput, type DictatedAnswer } from '../components/voice/VoiceTextInput';
import { CoachQuickToggle } from '../components/coach/CoachQuickToggle';
import { getQuickHelp, openQuickChain, QuickHelpUnavailable, saveQuickChain, saveQuickMeaning, setCoachMode } from '../services/coachQuick';
import { useNetwork } from '../contexts/NetworkContext';
import { track } from '../services/analytics';
import '../components/coach/coach-quick.css';

type HelpState = { status: 'loading' | 'done' | 'offline' | 'failed'; help?: QuickHelp; cached?: boolean };

export function CoachQuickPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { isOnline } = useNetwork();
  // A stale chain (over an hour since the last try) opens on a fresh page.
  const [opened] = useState(() => openQuickChain());
  const [chain, setChainState] = useState<QuickChain>(opened.chain);
  const [draft, setDraft] = useState('');
  const [meaning, setMeaningState] = useState(opened.meaning);
  const [meaningOpen, setMeaningOpen] = useState(!!opened.meaning);
  const [composing, setComposing] = useState(() => chain.attempts.length === 0 || quickFinished(chain));
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<'offline' | 'failed' | null>(null);
  const [helps, setHelps] = useState<Record<string, HelpState>>({});
  const [explainOpen, setExplainOpen] = useState(false);
  const [helpError, setHelpError] = useState<'offline' | 'failed' | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const setChain = (next: QuickChain) => {
    const stamped = quickTouch(next, Date.now());
    setChainState(stamped);
    saveQuickChain(stamped);
  };
  const setMeaning = (v: string) => {
    setMeaningState(v);
    saveQuickMeaning(v);
  };

  const current = chain.attempts[chain.attempts.length - 1] ?? null;
  const finished = quickFinished(chain);
  const meaningText = meaning.trim();
  const pills = useMemo(() => (current ? quickIssuePills(current.result, current.issues, !!meaningText) : []), [current, meaningText]);
  const helpKey = current ? JSON.stringify([current.text, meaningText, pills.map((p) => p.label)]) : '';
  const help = helps[helpKey];

  const fetchHelp = (forCurrent = true): Promise<HelpState> => {
    if (!current || !forCurrent) return Promise.resolve({ status: 'failed' });
    const key = helpKey;
    const known = helps[key];
    if (known?.status === 'done') return Promise.resolve(known);
    setHelps((h) => ({ ...h, [key]: { status: 'loading' } }));
    return getQuickHelp({ text: current.text, ...(meaningText ? { meaning: meaningText } : {}), pills: pills.map((p) => p.label) }).then(
      (r) => {
        const s: HelpState = { status: 'done', help: r.help, cached: r.cached };
        setHelps((h) => ({ ...h, [key]: s }));
        return s;
      },
      (e) => {
        const s: HelpState = { status: e instanceof QuickHelpUnavailable && e.offline ? 'offline' : 'failed' };
        setHelps((h) => ({ ...h, [key]: s }));
        return s;
      },
    );
  };

  useEffect(() => {
    if (opened.wiped && opened.wiped.attempts > 0) track('coach.quick_fresh', { reason: 'stale_open', ...opened.wiped });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A fresh page: the tries, hints, answer and help go at once — and the English meaning, unless it came with the new
   * sentence (`keepMeaning`: the one in the box when he checks). Reported only when there were tries to wipe.
   */
  const wipe = (reason: QuickFreshEvent, opts: { keepMeaning?: boolean } = {}) => {
    if (chain.attempts.length > 0) track('coach.quick_fresh', { reason, attempts: chain.attempts.length, hints: chain.hints.length });
    setChain(emptyQuickChain());
    setHelps({});
    setExplainOpen(false);
    setHelpError(null);
    setError(null);
    setComposing(true);
    if (!opts.keepMeaning) {
      setMeaning('');
      setMeaningOpen(false);
    }
  };

  /** One attempt. `handedIn` = a sentence from outside (the Chats box): always a fresh page, without the old meaning. */
  const check = async (text: string, spoken: boolean, handedIn = false) => {
    const t = text.trim();
    if (reading) return;
    const fresh = quickFreshReason(chain, t, { handedIn, now: Date.now() });
    const usedMeaning = fresh === 'handed_in' ? '' : meaningText;
    const req = coachInstantRequest(t, { spoken, meaning: usedMeaning });
    if (!req) return;
    const base = fresh ? emptyQuickChain() : chain;
    if (fresh) wipe(fresh, { keepMeaning: fresh !== 'handed_in' });
    const attemptNo = base.attempts.length + 1;
    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setDraft(t);
      setError('offline');
      track('coach.quick_attempt', { attempt: attemptNo, result: 'offline', meaning: !!usedMeaning, spoken });
      return;
    }
    setReading(true);
    setError(null);
    setHelpError(null);
    const began = Date.now();
    const res = await getInstantFeedback(req);
    setReading(false);
    if (!res) {
      setDraft(t);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setError(offline ? 'offline' : 'failed');
      track('coach.quick_attempt', { attempt: attemptNo, result: offline ? 'offline' : 'failed', meaning: !!usedMeaning, spoken });
      return;
    }
    const next = quickAddAttempt(base, { text: t, result: res.result, issues: res.issues ?? null });
    setChain(next);
    setDraft('');
    setComposing(false);
    setExplainOpen(false);
    const passed = quickPassed(res.result);
    const shown = quickIssuePills(res.result, res.issues, !!usedMeaning);
    track('coach.quick_attempt', {
      attempt: next.attempts.length, result: 'read', route: res.result.route, passed, tone: quickMainPill(res.result)?.tone ?? 'amber',
      issues: shown.length, hints: next.hints.length, meaning: !!usedMeaning, spoken, cached: res.cached, ms: Date.now() - began,
    });
    if (passed) track('coach.quick_finish', { attempts: next.attempts.length, hints: next.hints.length, answer_shown: !!next.answer });
  };

  // ?text= from the Chats box's ⚡ Quick check: a fresh page, read at once (then drop it from the address).
  const handed = useRef(false);
  useEffect(() => {
    const text = params.get('text');
    if (handed.current || !text) return;
    handed.current = true;
    const spoken = params.get('spoken') === '1';
    setParams({}, { replace: true, state: location.state });
    void check(text, spoken, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ✓ Natural: ask for the help at once (no pills) for the English of what he said — the same request Explain anyway
  // makes, so that is instant afterwards. Quietly nothing offline / on a failure.
  useEffect(() => {
    if (!finished || !current || help || !isOnline) return;
    void fetchHelp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, helpKey, isOnline]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [chain, composing, help?.status, explainOpen]);

  const onHelp = async () => {
    const next = quickNextHelp(chain);
    if (!next) return;
    setHelpError(null);
    const s = await fetchHelp();
    const kind = next.kind === 'hint' ? 'hint' : 'answer';
    if (s.status !== 'done' || !s.help) {
      setHelpError(s.status === 'offline' ? 'offline' : 'failed');
      track('coach.quick_help', { kind, ...(next.kind === 'hint' ? { level: next.level } : {}), attempt: chain.attempts.length, result: s.status === 'offline' ? 'offline' : 'failed' });
      return;
    }
    if (next.kind === 'hint') {
      setChain(quickAddHint(chain, next.level, quickHintText(s.help, next.level), quickLiteralReading(s.help, pills.map((p) => p.id))));
    }
    else setChain(quickShowAnswer(chain, s.help.corrected, s.help.corrected_pinyin));
    track('coach.quick_help', { kind, ...(next.kind === 'hint' ? { level: next.level } : {}), attempt: chain.attempts.length, result: 'shown', cached: !!s.cached });
  };

  const onExplain = async () => {
    if (explainOpen) { setExplainOpen(false); return; }
    setExplainOpen(true);
    setHelpError(null);
    const s = await fetchHelp();
    track('coach.quick_help', { kind: finished ? 'explain_anyway' : 'explain', attempt: chain.attempts.length, result: s.status === 'done' ? 'shown' : s.status === 'offline' ? 'offline' : 'failed', cached: !!s.cached });
  };

  const goFurther = () => {
    if (!current) return;
    track('coach.quick_go_further', { attempt: chain.attempts.length, passed: finished });
    navigate(`/coach?text=${encodeURIComponent(current.text)}&action=check`);
  };

  const tryAgain = () => {
    setComposing(true);
    setDraft('');
    setExplainOpen(false);
    setError(null);
  };

  const nextSentence = () => {
    wipe('next');
    setDraft('');
  };

  /** "New sentence": wipe the page by hand at any time. */
  const newSentence = () => {
    wipe('manual');
    setDraft('');
  };

  const changeMode = (mode: CoachMode) => {
    setCoachMode(mode);
    track('coach.mode', { mode });
    if (mode === 'full') navigate('/chats', { replace: true });
  };

  const back = () => {
    const from = (location.state as { from?: string } | null)?.from;
    if (from) navigate(-1);
    else navigate('/chats');
  };

  const main = current ? quickMainPill(current.result) : null;
  // The English of what he said — only once it read ✓ Natural (never on a not-quite attempt).
  const translation = finished && help?.status === 'done' ? quickTranslationLine(help.help) : null;
  const helpLabel = quickHelpLabel(chain);
  const earlier = chain.attempts.slice(0, -1);

  return (
    <div className="coach-quick-page" data-testid="coach-quick-page">
      <header className="coach-quick-header">
        <button type="button" className="coach-quick-back" onClick={back} aria-label="Back">←</button>
        <h1>{COACH_QUICK_TITLE}</h1>
        <CoachQuickToggle mode="quick" onChange={changeMode} />
      </header>

      <main className="coach-quick-main">
        {chain.attempts.length === 0 && !reading && (
          <p className="coach-quick-intro" data-testid="coach-quick-intro">
            Write or say a sentence — you get a quick read in a blink. Hints only when you ask.
          </p>
        )}

        {earlier.length > 0 && (
          <ol className="coach-quick-earlier" aria-label="Earlier tries" data-testid="coach-quick-earlier">
            {earlier.map((a, i) => {
              const p = quickMainPill(a.result);
              return (
                <li key={i} className={`coach-quick-try coach-quick-try--${p?.tone ?? 'amber'}`}>
                  <span className="coach-quick-try-n">Try {i + 1}</span>
                  <span className="coach-quick-try-text" lang="zh-CN">{a.text}</span>
                </li>
              );
            })}
          </ol>
        )}

        {current && main && (
          <section className={`coach-quick-card coach-quick-card--${main.tone}`} data-testid="coach-quick-result" data-tone={main.tone}>
            <p className="coach-quick-sentence" lang="zh-CN" data-testid="coach-quick-sentence">{current.text}</p>
            {finished ? (
              <>
                <p className="coach-quick-finish" data-testid="coach-quick-finish">
                  <span aria-hidden="true">🎉 </span>
                  {quickFinishLabel(chain.attempts.length)}
                </p>
                {translation && (
                  <p className="coach-quick-translation" data-testid="coach-quick-translation">{translation}</p>
                )}
              </>
            ) : (
              <>
                <span className={`coach-quick-main-pill coach-quick-main-pill--${main.tone}`} data-testid="coach-quick-main-pill">
                  <span className="coach-quick-main-icon" aria-hidden="true">{main.tone === 'red' ? '✗' : '≈'}</span>
                  {main.label}
                </span>
                {pills.length > 0 && (
                  <div className="coach-quick-issues" data-testid="coach-quick-issues">
                    {pills.map((p) => (
                      <span key={p.id} className="coach-quick-issue" data-testid={`coach-quick-issue-${p.id}`}>{p.label}</span>
                    ))}
                  </div>
                )}
              </>
            )}

            {chain.hints.length > 0 && (
              <ol className="coach-quick-hints" data-testid="coach-quick-hints">
                {chain.hints.map((h) => (
                  <li key={h.level} data-testid={`coach-quick-hint-${h.level}`}>
                    <span className="coach-quick-hint-level">💡 {QUICK_HINT_LEVEL_NAME[h.level]}</span>
                    <span className="coach-quick-hint-text">{h.text}</span>
                    {h.attempt !== chain.attempts.length && <span className="coach-quick-hint-try"> · try {h.attempt}</span>}
                    {h.literal && (
                      <span className="coach-quick-literal" data-testid={`coach-quick-literal-${h.level}`}>
                        <span className="coach-quick-literal-reading">{quickLiteralLine(h.literal)}</span>
                        <span className="coach-quick-literal-why">{h.literal.why}</span>
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}

            {chain.answer && (
              <div className="coach-quick-answer" data-testid="coach-quick-answer">
                <span className="coach-quick-answer-label">The answer</span>
                <span className="coach-quick-answer-text" lang="zh-CN">{chain.answer.text}</span>
                {chain.answer.pinyin && <span className="coach-quick-answer-pinyin">{chain.answer.pinyin}</span>}
              </div>
            )}

            {explainOpen && (
              <div className="coach-quick-explain" data-testid="coach-quick-explain" aria-live="polite">
                {help?.status === 'loading' && <p className="coach-quick-muted"><span className="answer-check-dot" aria-hidden="true" /> Claude is looking…</p>}
                {help?.status === 'done' && help.help && help.help.explanation.split('\n').map((l, i) => <p key={i}>{l}</p>)}
                {help?.status === 'offline' && <p className="coach-quick-muted">{QUICK_HELP_OFFLINE}</p>}
                {help?.status === 'failed' && <p className="coach-quick-muted">{QUICK_HELP_FAILED}</p>}
              </div>
            )}
            {helpError && !explainOpen && (
              <p className="coach-quick-muted" role="status" data-testid="coach-quick-help-error">{helpError === 'offline' ? QUICK_HELP_OFFLINE : QUICK_HELP_FAILED}</p>
            )}

            {!composing && (
              <div className="coach-quick-actions">
                {finished ? (
                  <>
                    <button type="button" className="btn btn-primary" onClick={nextSentence} data-testid="coach-quick-next">{QUICK_NEXT_SENTENCE_LABEL}</button>
                    <button type="button" className="btn btn-secondary" onClick={() => void onExplain()} data-testid="coach-quick-explain-btn">{QUICK_EXPLAIN_ANYWAY_LABEL}</button>
                  </>
                ) : (
                  <>
                    {helpLabel && (
                      <button type="button" className="btn btn-secondary" onClick={() => void onHelp()} disabled={help?.status === 'loading'} data-testid="coach-quick-hint-btn">
                        {help?.status === 'loading' && !explainOpen ? '💡 …' : helpLabel}
                      </button>
                    )}
                    <button type="button" className="btn btn-primary" onClick={tryAgain} data-testid="coach-quick-retry">{QUICK_TRY_AGAIN_LABEL}</button>
                  </>
                )}
              </div>
            )}
            <div className="coach-quick-links">
              {!finished && (
                <button type="button" className="coach-quick-link" onClick={() => void onExplain()} data-testid="coach-quick-explain-btn">{QUICK_EXPLAIN_LABEL}</button>
              )}
              <button type="button" className="coach-quick-link" onClick={goFurther} data-testid="coach-quick-further">{QUICK_GO_FURTHER_LABEL} ›</button>
              {!(finished && !composing) && (
                <button type="button" className="coach-quick-link" onClick={newSentence} data-testid="coach-quick-new">{QUICK_NEW_SENTENCE_LABEL}</button>
              )}
            </div>
          </section>
        )}

        {reading && (
          <p className="coach-quick-reading" role="status" data-testid="coach-quick-reading">
            <span className="answer-check-dot" aria-hidden="true" /> Reading…
          </p>
        )}
        {error && (
          <p className="coach-quick-error" role="alert" data-testid="coach-quick-error">{error === 'offline' ? QUICK_OFFLINE : QUICK_FAILED}</p>
        )}
        <div ref={bottomRef} />
      </main>

      {composing && (
        <footer className="coach-quick-compose page-footer" data-testid="coach-quick-compose">
          {meaningOpen ? (
            <input
              className="coach-quick-meaning"
              type="text"
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              placeholder={QUICK_MEANING_PLACEHOLDER}
              aria-label="What you meant, in English"
              maxLength={200}
              data-testid="coach-quick-meaning"
            />
          ) : (
            <button type="button" className="coach-quick-link" onClick={() => setMeaningOpen(true)} data-testid="coach-quick-meaning-open">
              + What you meant (English)
            </button>
          )}
          <VoiceTextInput
            surface="coach_quick"
            value={draft}
            onChange={setDraft}
            onSubmit={(a: DictatedAnswer) => void check(a.text, a.source === 'spoken')}
            submitLabel="Check"
            placeholder={QUICK_PLACEHOLDER}
            listeningPlaceholder="Listening… say your sentence"
            multiline
            disabled={reading}
            testId="coach-quick-voice"
          />
        </footer>
      )}
    </div>
  );
}
