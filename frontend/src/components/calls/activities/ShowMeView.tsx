/**
 * 👉 Show me (指一指) — docs/VIDEO_CALLS.md "In-call activities → Show me".
 *
 * The CALLER (b) has the level's card: the prompt on screen big (hanzi + pinyin; EN / 中文 switch), reads it out and
 * marks it ✓ Done it / ✗ Not quite against the level's clock. The DOER (a) sees NOTHING but a big 👂 Listen screen —
 * the clock, which prompt it is and the marks so far — and does it in the room (in person) or on camera (a call).
 * At the end of the level both see every prompt with its mark and all three languages (the answer key).
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  numbersClock,
  playScore,
  showMeLevel,
  showMeSecondsLeft,
  type ActivitySession,
  type ShowMeLevel,
  type ShowMeSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { loadCallSounds, playChime } from '../../../services/calls/callSounds';
import { CardLangToggle, Say, useCardLanguage, type CardShow } from '../../../hooks/useCardLanguage';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: ShowMeSpec };

export function ShowMeView(p: Props) {
  return (
    <TileErrorBoundary name="Show me">
      <ShowMeInner {...p} />
    </TileErrorBoundary>
  );
}

const nameOf = (s: ActivitySession, r: 'a' | 'b') => s.names[s.roles[r]] ?? (r === 'a' ? 'Your partner' : 'Your partner');

/** Re-render every `ms` while `on` (the countdown). */
function useTick(on: boolean, ms = 250) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [on, ms]);
}

function ShowMeInner(p: Props) {
  const { session: s, me, role, act, spec } = p;
  const now = p.now ?? Date.now;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const level = showMeLevel(spec, s.round);
  const playing = s.phase === 'play';
  useTick(playing);
  const left = showMeSecondsLeft(s, now());
  const marks = s.data.marks ?? [];
  const right = marks.filter(Boolean).length;

  // A ✓ chimes on both screens; the end of a level rings (never on first sight — a reload doesn't ding).
  const seen = useRef<{ key: string; right: number; phase: string } | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    const prev = seen.current;
    seen.current = { key, right, phase: s.phase };
    if (!prev || prev.key !== key) return;
    const sounds = loadCallSounds();
    if (s.phase === 'play' && right > prev.right && sounds) playChime('goal');
    if (prev.phase === 'play' && s.phase === 'reveal' && sounds) playChime('timer');
  }, [s.session_id, s.round, s.phase, right]);

  // Analytics: once, from the device whose action ended the level.
  const ending = useRef<{ key: string; ended: 'all' | 'stop' } | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (s.phase !== 'reveal' || ending.current?.key !== key) return;
    const r = s.results.find((x) => x.round === s.round);
    const ended = ending.current.ended;
    ending.current = null;
    if (!r) return;
    track('call.showme_end', { round: s.round, right: r.items_right ?? 0, total: r.items_total ?? 0, stars: playScore(s, s.round)?.stars ?? 0, ended, role: solo ? 'solo' : role === 'a' ? 'doer' : 'caller' });
  }, [s, solo, role]);
  const send = (a: Parameters<Props['act']>[0], ends: 'all' | 'stop' | null) => {
    if (ends) ending.current = { key: `${s.session_id}:${s.round}`, ended: ends };
    act(a);
  };

  // Time up: either device tells the room; retried until the room agrees.
  const ended = useRef(0);
  useEffect(() => {
    if (!playing || left > 0) return;
    const t = now();
    if (t - ended.current < 1500) return;
    ended.current = t;
    if (s.roles.a === me || s.roles.b === me) send({ type: 'showme_end' }, 'stop');
  });

  if (!level) return <p className="act-muted">No level here.</p>;
  const caller = <CallerPanel {...p} level={level} left={left} send={send} />;
  const doer = <DoerPanel {...p} level={level} left={left} send={send} />;
  return (
    <div className="sm" data-testid="showme-view" data-view={solo ? 'solo' : role === 'a' ? 'doer' : 'caller'} data-round={s.round} data-phase={s.phase}>
      <p className="bk-round">
        👉 Level {s.round + 1} of {spec.levels.length}
        {(solo || role === 'b' || s.phase === 'reveal') && <>: {level.title.english} · <span lang="zh">{level.title.hanzi}</span></>}
      </p>
      {s.phase === 'reveal' ? (
        <ShowMeResult {...p} level={level} />
      ) : solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="showme-solo-caller"><h3 className="arr-h">🗣 Caller</h3>{caller}</section>
          <section className="bk-side" data-testid="showme-solo-doer"><h3 className="arr-h">👂 Doer</h3>{doer}</section>
        </div>
      ) : role === 'a' ? doer : caller}
    </div>
  );
}

type PanelProps = Props & { level: ShowMeLevel; left: number; send: (a: Parameters<Props['act']>[0], ends: 'all' | 'stop' | null) => void };

function Clock({ s, left, level }: { s: ActivitySession; left: number; level: ShowMeLevel }) {
  const total = s.data.secs ?? 0;
  const frac = total > 0 ? Math.min(1, left / total) : 0;
  const marks = s.data.marks ?? [];
  return (
    <div className="num-clockrow sm-clockrow">
      <span className={`num-clock${left <= 10 ? ' low' : ''}`} data-testid="showme-clock" aria-live="off">⏱ {numbersClock(left)}</span>
      <span className="num-bar" aria-hidden="true"><span style={{ width: `${Math.round(frac * 100)}%` }} /></span>
      <span className="sm-dots" aria-label={`${marks.filter(Boolean).length} of ${level.prompts.length} done`} data-testid="showme-dots">
        {level.prompts.map((_, i) => (
          <span key={i} className={`sm-dot${marks[i] === true ? ' ok' : marks[i] === false ? ' no' : i === marks.length ? ' now' : ''}`} aria-hidden="true">
            {marks[i] === true ? '✓' : marks[i] === false ? '✗' : ''}
          </span>
        ))}
      </span>
    </div>
  );
}

function CallerPanel({ session: s, can, spec, level, left, send }: PanelProps) {
  const [lang, setLang] = useCardLanguage('b');
  const show: CardShow = lang;
  const seq = s.data.seq ?? 0;
  const prompt = level.prompts[seq];
  if (s.phase === 'ready') {
    return (
      <div className="sm-caller act-center" data-testid="showme-ready">
        <p className="act-instr">
          Read each one out in Chinese — {nameOf(s, 'a')} only hears it and does it (or shows it on camera). Tap ✓ when it’s done, ✗ to move on.
          {' '}{level.prompts.length} things, {numbersClock(spec.seconds)} on the clock.
        </p>
        {can({ type: 'showme_go' }) && (
          <button type="button" className="act-primary sm-go" onClick={() => send({ type: 'showme_go' }, null)} data-testid="showme-go">
            ▶ Start · {numbersClock(spec.seconds)}
          </button>
        )}
      </div>
    );
  }
  const last = seq + 1 >= level.prompts.length;
  return (
    <div className="sm-caller" data-testid="showme-caller">
      <Clock s={s} left={left} level={level} />
      <div className="bk-card sm-card" data-testid="showme-card" data-lang={show}>
        <div className="bk-card-head">
          <span className="bk-card-title">Say it: {seq + 1} of {level.prompts.length}</span>
          <CardLangToggle lang={lang} set={setLang} testId="showme-lang" />
        </div>
        {prompt && (
          <div className="sm-prompt" data-testid="showme-prompt">
            {show !== 'en' && <span className="sm-prompt-hz" lang="zh">{prompt.hanzi}</span>}
            {show !== 'en' && <span className="bk-py">{prompt.pinyin}</span>}
            {show === 'en' && <span className="sm-prompt-en">{prompt.english}</span>}
          </div>
        )}
      </div>
      <div className="sm-marks">
        <button type="button" className="sm-mark ok" disabled={!can({ type: 'showme_mark', ok: true })} onClick={() => send({ type: 'showme_mark', ok: true }, last ? 'all' : null)} data-testid="showme-ok">
          ✓ Done it
        </button>
        <button type="button" className="sm-mark no" disabled={!can({ type: 'showme_mark', ok: false })} onClick={() => send({ type: 'showme_mark', ok: false }, last ? 'all' : null)} data-testid="showme-no">
          ✗ Not quite
        </button>
      </div>
      <div className="act-actions">
        <button type="button" className="act-primary secondary" onClick={() => send({ type: 'showme_end' }, 'stop')} disabled={!can({ type: 'showme_end' })} data-testid="showme-stop">■ Stop the level</button>
      </div>
      <details className="arr-words bk-phrases" data-testid="showme-phrases">
        <summary>💬 You can say</summary>
        <ul>
          {spec.caller_phrases.map((w, i) => (
            <li key={i} className="now"><Say w={w} show={show === 'en' ? 'en' : 'both'} /></li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function DoerPanel({ session: s, me, can, level, left, send }: PanelProps) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  if (s.phase === 'ready') {
    return (
      <div className="sm-listen ready" data-testid="showme-listen" data-ready="1">
        <span className="sm-ear" aria-hidden="true">👂</span>
        <span className="sm-listen-big">Get ready to listen</span>
        <span className="sm-listen-sub">
          {nameOf(s, 'b')} will say things to find or do — in Chinese. Do each one {solo ? '' : 'in the room or on camera '}as soon as you understand it.
        </span>
      </div>
    );
  }
  const seq = s.data.seq ?? 0;
  return (
    <div className="sm-doer" data-testid="showme-doer">
      <Clock s={s} left={left} level={level} />
      <div className="sm-listen" data-testid="showme-listen">
        <span className="sm-ear" aria-hidden="true">👂</span>
        <span className="sm-listen-big">Listen</span>
        <span className="sm-listen-sub" data-testid="showme-doer-step">Number {Math.min(seq + 1, level.prompts.length)} of {level.prompts.length} — then do it</span>
      </div>
      {!solo && (
        <div className="act-actions">
          <button type="button" className="act-primary secondary" onClick={() => send({ type: 'showme_end' }, 'stop')} disabled={!can({ type: 'showme_end' })} data-testid="showme-doer-stop">■ Stop</button>
        </div>
      )}
    </div>
  );
}

function ShowMeResult({ session: s, act, can, spec, level }: Props & { level: ShowMeLevel }) {
  const r = s.results.find((x) => x.round === s.round);
  const marks = s.data.marks ?? [];
  const last = s.round + 1 >= spec.levels.length;
  return (
    <div className="hg-result sm-result" data-testid="showme-result">
      <p className="hg-result-head" data-testid="showme-result-head">{r?.items_right ?? 0} / {r?.items_total ?? level.prompts.length} done</p>
      <div className="hg-key" data-testid="showme-key">
        <h4 className="bk-h4">Every one in Chinese</h4>
        <ul>
          {level.prompts.map((w, i) => (
            <li key={i} className={marks[i] === true ? 'used' : ''} data-mark={marks[i] === true ? 'ok' : marks[i] === false ? 'no' : 'none'}>
              <span className="sm-key-mark" aria-hidden="true">{marks[i] === true ? '✓' : marks[i] === false ? '✗' : '·'}</span>
              <Say w={w} show="both" inline />
            </li>
          ))}
        </ul>
      </div>
      {can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">{last ? 'Finish ▸' : 'Next level ▸'}</button>
        </div>
      )}
    </div>
  );
}
