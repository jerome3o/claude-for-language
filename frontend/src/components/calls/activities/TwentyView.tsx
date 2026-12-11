/**
 * ❓ Twenty questions (猜猜我是谁) — docs/VIDEO_CALLS.md "In-call activities → Twenty questions".
 *
 * The ANSWERER (b) sees the secret (emoji, hanzi + pinyin; EN / 中文 switch) with a few facts to lean on, and three
 * big buttons — 是 / 不是 / 不一定 — one tap per question heard, ↶ to take the last back, ✓ when a spoken guess is
 * right. The GUESSER (a) asks aloud in Chinese; he sees what kind of thing it is, the question counter (of 20), every
 * answer so far, a box to type a guess (a wrong guess costs a question) and a collapsible question helper (whole
 * yes / no questions to change a word in). At the end both see the secret and how many questions it took.
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  TWENTY_GROUP_TEXT,
  TWENTY_REPLIES,
  TWENTY_REPLY_TEXT,
  twentyQuestionsOf,
  twentySecretOf,
  twentySecretOfResult,
  twentyStars,
  twentyUsed,
  type ActivityAction,
  type ActivitySession,
  type TwentySecret,
  type TwentySpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { loadCallSounds, playChime } from '../../../services/calls/callSounds';
import { CardLangToggle, Say, useCardLanguage } from '../../../hooks/useCardLanguage';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: TwentySpec };
type How = 'typed' | 'spoken' | 'gave_up' | 'out';

export function TwentyView(p: Props) {
  return (
    <TileErrorBoundary name="Twenty questions">
      <TwentyInner {...p} />
    </TileErrorBoundary>
  );
}

const nameOf = (s: ActivitySession, r: 'a' | 'b') => s.names[s.roles[r]] ?? 'Your partner';

function TwentyInner(p: Props) {
  const { session: s, me, role, act, spec } = p;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const secret = twentySecretOf(s);
  const used = twentyUsed(s.data);
  const replies = s.data.replies ?? [];

  // A new answer pings the guesser's screen (never on first sight).
  const seen = useRef<{ key: string; n: number } | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    const prev = seen.current;
    seen.current = { key, n: replies.length };
    if (!prev || prev.key !== key || replies.length <= prev.n) return;
    if ((solo || role === 'a') && loadCallSounds()) playChime('goal');
  }, [s.session_id, s.round, replies.length, solo, role]);

  // Analytics: once, from the device whose action ended the secret.
  const ending = useRef<{ key: string; how: How } | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (s.phase !== 'reveal' || ending.current?.key !== key) return;
    const r = s.results.find((x) => x.round === s.round);
    const how = r?.correct === false && ending.current.how === 'typed' ? 'out' : ending.current.how;
    ending.current = null;
    if (!r) return;
    const questions = twentyQuestionsOf(r);
    track('call.twenty_end', { round: s.round, won: r.correct === true, questions, stars: twentyStars(questions, r.correct === true), how, role: solo ? 'solo' : role === 'a' ? 'guesser' : 'answerer' });
  }, [s, solo, role]);
  const send = (a: ActivityAction, how: How | null) => {
    if (how) ending.current = { key: `${s.session_id}:${s.round}`, how };
    act(a);
  };

  if (s.phase === 'reveal') return <TwentyResult {...p} />;
  if (!secret) return <p className="act-muted">No secret here.</p>;
  const guesser = <GuesserPanel {...p} secret={secret} send={send} />;
  const answerer = <AnswererPanel {...p} secret={secret} send={send} />;
  return (
    <div className="tw" data-testid="twenty-view" data-view={solo ? 'solo' : role === 'a' ? 'guesser' : 'answerer'} data-round={s.round}>
      <p className="bk-round">❓ Secret {s.round + 1} of {spec.secrets.length}</p>
      <Counter s={s} used={used} max={spec.max_questions} />
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="twenty-solo-answerer"><h3 className="arr-h">🤫 Answerer</h3>{answerer}</section>
          <section className="bk-side" data-testid="twenty-solo-guesser"><h3 className="arr-h">🤔 Guesser</h3>{guesser}</section>
        </div>
      ) : role === 'a' ? guesser : answerer}
    </div>
  );
}

/** "7 / 20 questions" and every answer so far (是 · 不是 · 不一定, wrong guesses struck through). */
function Counter({ s, used, max }: { s: ActivitySession; used: number; max: number }) {
  const replies = s.data.replies ?? [];
  const guesses = s.data.guesses ?? [];
  const lastReply = replies[replies.length - 1];
  return (
    <div className="tw-counter" data-testid="twenty-counter" data-used={used}>
      <div className="tw-count">
        <span className={`tw-count-n${used >= max ? ' out' : used >= max - 5 ? ' low' : ''}`} data-testid="twenty-used">{used}</span>
        <span className="tw-count-of">/ {max} questions</span>
        {lastReply && (
          <span className={`tw-last ${lastReply}`} data-testid="twenty-last" data-reply={lastReply}>
            {TWENTY_REPLY_TEXT[lastReply].zh}
          </span>
        )}
      </div>
      {(replies.length > 0 || guesses.length > 0) && (
        <ol className="tw-log" data-testid="twenty-log">
          {replies.map((r, i) => (
            <li key={`r${i}`} className={`tw-chip ${r}`} title={TWENTY_REPLY_TEXT[r].en}>{i + 1} {TWENTY_REPLY_TEXT[r].zh}</li>
          ))}
          {guesses.map((g, i) => (
            <li key={`g${i}`} className="tw-chip guess" data-testid="twenty-wrong-guess" title="A wrong guess (cost a question)"><s lang="zh">{g}</s> ✗</li>
          ))}
        </ol>
      )}
    </div>
  );
}

function GuesserPanel({ session: s, spec, can, secret, send }: Props & { secret: TwentySecret; send: (a: ActivityAction, how: How | null) => void }) {
  const [lang, setLang] = useCardLanguage('a');
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const guesses = (s.data.guesses ?? []).length;
  const prevGuesses = useRef(guesses);
  useEffect(() => {
    if (guesses > prevGuesses.current) {
      setWrong(true);
      const t = setTimeout(() => setWrong(false), 1500);
      prevGuesses.current = guesses;
      return () => clearTimeout(t);
    }
    prevGuesses.current = guesses;
  }, [guesses]);
  const g = TWENTY_GROUP_TEXT[secret.group];
  const guess = { type: 'twenty_guess', text } as const;
  const submit = () => {
    if (!can(guess)) return;
    send(guess, 'typed');
    setText('');
  };
  return (
    <div className="tw-guesser" data-testid="twenty-guesser">
      <div className="bk-card tw-group" data-testid="twenty-group" data-lang={lang}>
        <div className="bk-card-head">
          <span className="bk-card-title">
            <span aria-hidden="true">{g.emoji} </span>
            {lang === 'en' ? g.en : <><span className="bk-hz" lang="zh">{g.zh}</span> <span className="bk-py">{g.pinyin}</span></>}
          </span>
          <CardLangToggle lang={lang} set={setLang} testId="twenty-lang" />
        </div>
        <p className="bk-card-foot">Ask yes / no questions out loud in Chinese — {nameOf(s, 'b')} taps 是 / 不是 / 不一定.</p>
      </div>
      <form
        className={`tw-guess${wrong ? ' wrong' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="tw-guess-label" htmlFor="tw-guess-input">Your guess (in characters)</label>
        <div className="tw-guess-row">
          <input
            id="tw-guess-input"
            className="tw-guess-input"
            lang="zh"
            value={text}
            maxLength={20}
            autoComplete="off"
            enterKeyHint="send"
            placeholder="熊猫？"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            data-testid="twenty-guess-input"
          />
          <button type="submit" className="act-primary" disabled={!can(guess)} data-testid="twenty-guess">Guess</button>
        </div>
        {wrong && <p className="tw-wrong" role="status" data-testid="twenty-guess-wrong">✗ Not it — that cost a question</p>}
      </form>
      <details className="arr-words tw-helper" data-testid="twenty-helper">
        <summary>💡 Question helper</summary>
        <ul>
          {spec.patterns.map((w, i) => (
            <li key={i} className="now"><Say w={w} show="both" /></li>
          ))}
        </ul>
      </details>
      <div className="act-actions">
        <button type="button" className="act-primary secondary" disabled={!can({ type: 'twenty_give_up' })} onClick={() => send({ type: 'twenty_give_up' }, 'gave_up')} data-testid="twenty-give-up">🏳 Give up</button>
      </div>
    </div>
  );
}

function AnswererPanel({ session: s, can, secret, send }: Props & { secret: TwentySecret; send: (a: ActivityAction, how: How | null) => void }) {
  const [lang, setLang] = useCardLanguage('b');
  const show = lang === 'en' ? 'en' : 'zh';
  return (
    <div className="tw-answerer" data-testid="twenty-answerer">
      <div className="bk-card tw-secret" data-testid="twenty-secret" data-lang={show}>
        <div className="bk-card-head">
          <span className="bk-card-title">🤫 Your secret</span>
          <CardLangToggle lang={lang} set={setLang} testId="twenty-secret-lang" />
        </div>
        <div className="tw-secret-word">
          <span className="tw-secret-emoji" aria-hidden="true">{secret.emoji}</span>
          <Say w={secret} show={show} />
        </div>
        <ul className="tw-facts">
          {secret.facts.map((f, i) => (
            <li key={i}><Say w={f} show={show} inline /></li>
          ))}
        </ul>
      </div>
      <div className="tw-replies" role="group" aria-label="Answer the question">
        {TWENTY_REPLIES.map((r) => (
          <button key={r} type="button" className={`tw-reply ${r}`} disabled={!can({ type: 'twenty_reply', reply: r })} onClick={() => send({ type: 'twenty_reply', reply: r }, null)} data-testid={`twenty-reply-${r}`}>
            <span className="tw-reply-zh" lang="zh">{TWENTY_REPLY_TEXT[r].zh}</span>
            <span className="tw-reply-en">{TWENTY_REPLY_TEXT[r].pinyin} · {TWENTY_REPLY_TEXT[r].en}</span>
          </button>
        ))}
      </div>
      <div className="act-actions">
        <button type="button" className="act-primary secondary" disabled={!can({ type: 'twenty_undo' })} onClick={() => send({ type: 'twenty_undo' }, null)} data-testid="twenty-undo">↶ Undo</button>
        <button type="button" className="act-primary" disabled={!can({ type: 'twenty_got' })} onClick={() => send({ type: 'twenty_got' }, 'spoken')} data-testid="twenty-got">✓ They guessed it!</button>
      </div>
      {(s.data.guesses ?? []).length > 0 && (
        <p className="act-muted" data-testid="twenty-their-guesses">They typed: <span lang="zh">{(s.data.guesses ?? []).join('、')}</span> — not it</p>
      )}
    </div>
  );
}

function TwentyResult({ session: s, act, can, spec }: Props) {
  const r = s.results.find((x) => x.round === s.round);
  const secret = r ? twentySecretOfResult(spec, r) : null;
  const won = r?.correct === true;
  const n = twentyQuestionsOf(r);
  const last = s.round + 1 >= spec.secrets.length;
  return (
    <div className={`hg-result tw-result${won ? ' won' : ''}`} data-testid="twenty-result" data-won={won ? '1' : '0'}>
      <p className="hg-result-head" data-testid="twenty-result-head">
        {won ? `🎉 Guessed in ${n} question${n === 1 ? '' : 's'}` : '😅 Not guessed this time'}
      </p>
      {secret && (
        <div className="tw-secret-word big" data-testid="twenty-result-secret">
          <span className="tw-secret-emoji" aria-hidden="true">{secret.emoji}</span>
          <Say w={secret} show="both" />
        </div>
      )}
      <ul className="act-done-lines">
        {(r?.detail ?? []).slice(1).map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      {can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">{last ? 'Finish ▸' : 'Next secret ▸'}</button>
        </div>
      )}
    </div>
  );
}
