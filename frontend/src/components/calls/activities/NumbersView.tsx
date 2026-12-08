/**
 * 🔢 Numbers (听数字) — docs/VIDEO_CALLS.md "In-call activities → Numbers".
 *
 * The READER (b, the tutor) sees the number big in digits with how to say it (三千五百八十 sān qiān wǔ
 * bǎi bāshí) and reads it aloud; she sees what he typed ("He typed 3,508 ✗") and may Skip. The TYPER
 * (a, the student) sees only a number pad input — never the number. A round is a race against the
 * room's clock (`data.ends_at`, the same countdown on both screens); time up → a summary for both;
 * Play again deals fresh numbers. A solo test call shows both sides at once.
 *
 * The numbers are dealt from the session (`numbersItemAt`) — nothing secret travels. The view sits in
 * its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  NUMBERS_LEVEL_INFO,
  NUMBERS_LEVELS,
  NUMBERS_TIMER_CHOICES,
  numbersClock,
  numbersItem,
  numbersItemAt,
  numbersKey,
  numbersLevelOf,
  numbersSecondsLeft,
  type ActivitySession,
  type NumbersDone,
  type NumbersSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { loadCallSounds, playChime } from '../../../services/calls/callSounds';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: NumbersSpec };

export function NumbersView(p: Props) {
  return (
    <TileErrorBoundary name="Numbers">
      <NumbersInner {...p} />
    </TileErrorBoundary>
  );
}

const nameOf = (s: ActivitySession, r: 'a' | 'b') => s.names[s.roles[r]] ?? (r === 'a' ? 'The typer' : 'The reader');

/** Re-render every `ms` while `on` (the countdown). */
function useTick(on: boolean, ms = 250) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [on, ms]);
}

function NumbersInner(p: Props) {
  const { session: s, me, role, act, spec } = p;
  const now = p.now ?? Date.now;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const level = numbersLevelOf(s.data.level);
  const playing = s.phase === 'play';
  useTick(playing);
  const left = numbersSecondsLeft(s, now());
  const nums = s.data.nums ?? [];
  const right = nums.filter((n) => n.ok).length;

  // Sounds + analytics on what changed (never on first sight — a reload doesn't ding).
  const seen = useRef<{ key: string; right: number; phase: string } | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    const prev = seen.current;
    seen.current = { key, right, phase: s.phase };
    if (!prev || prev.key !== key) return;
    const sounds = loadCallSounds();
    if (s.phase === 'play' && right > prev.right && sounds) playChime('goal');
    if (prev.phase === 'play' && s.phase === 'reveal') {
      if (sounds) playChime('timer');
      // Sent once, by the typer's device (or the solo player's).
      if (s.roles.a === me) track('call.numbers_round', { level, tried: nums.length, right, solo });
    }
  }, [s.session_id, s.round, s.phase, right, nums.length, level, me, s.roles.a, solo]);

  // Time up: either device tells the room (it checks its own clock); retried until the room agrees.
  const ended = useRef(0);
  useEffect(() => {
    if (!playing || left > 0) return;
    const t = now();
    if (t - ended.current < 1500) return;
    ended.current = t;
    if (s.roles.a === me || s.roles.b === me) act({ type: 'numbers_end' });
  });

  if (s.phase === 'ready') return <NumbersReady {...p} level={level} />;
  if (s.phase === 'reveal') return <NumbersSummary {...p} level={level} nums={nums} />;

  const typer = solo || role === 'a';
  const reader = solo || role === 'b';
  const total = s.data.secs ?? spec.seconds;
  const frac = total > 0 ? Math.min(1, left / total) : 0;
  return (
    <div className="num" data-testid="numbers-play">
      <div className="num-clockrow">
        <span className={`num-clock${left <= 10 ? ' low' : ''}`} data-testid="numbers-clock" aria-live="off">⏱ {numbersClock(left)}</span>
        <span className="num-bar" aria-hidden="true"><span style={{ width: `${Math.round(frac * 100)}%` }} /></span>
        <span className="num-got" data-testid="numbers-right">✓ {right}</span>
      </div>
      <div className={`num-sides${solo ? ' solo' : ''}`}>
        {reader && <ReaderPanel {...p} solo={solo} />}
        {typer && <TyperPanel {...p} solo={solo} />}
      </div>
    </div>
  );
}

function NumbersReady({ session: s, me, role, act, can, spec, level }: Props & { level: ReturnType<typeof numbersLevelOf> }) {
  const [secs, setSecs] = useState(s.data.secs ?? spec.seconds);
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const mayPick = can({ type: 'numbers_level', level: level === 'small' ? 'hundreds' : 'small' });
  const start = () => {
    // E2E seam: a spec may shorten the round (`window.__numbersSeconds`).
    const seam = (window as unknown as { __numbersSeconds?: number }).__numbersSeconds;
    act({ type: 'numbers_go', seconds: typeof seam === 'number' ? seam : secs });
  };
  return (
    <div className="num act-center" data-testid="numbers-ready">
      <p className="act-instr">
        {solo
          ? 'One reads each number out in Chinese, the other types it — as many as you can before the time is up.'
          : role === 'b'
            ? `You read each number out in Chinese; ${nameOf(s, 'a')} types it. As many as you can before the time is up.`
            : `${nameOf(s, 'b')} reads numbers out in Chinese — you type each one. As many as you can before the time is up.`}
      </p>
      <div className="num-levels" role="radiogroup" aria-label="Level">
        {NUMBERS_LEVELS.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={l === level}
            className={`num-level${l === level ? ' on' : ''}`}
            disabled={!mayPick}
            onClick={() => l !== level && act({ type: 'numbers_level', level: l })}
            data-testid={`numbers-level-${l}`}
          >
            <span className="num-level-label">{NUMBERS_LEVEL_INFO[l].label}</span>
            <span className="num-level-hint" lang="zh">{NUMBERS_LEVEL_INFO[l].hint}</span>
          </button>
        ))}
      </div>
      {can({ type: 'numbers_go' }) ? (
        <>
          <div className="act-chips" role="radiogroup" aria-label="Timer">
            {NUMBERS_TIMER_CHOICES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={t === secs} className={`act-chip${t === secs ? ' num-on' : ''}`} onClick={() => setSecs(t)} data-testid={`numbers-timer-${t}`}>
                ⏱ {t / 60} min
              </button>
            ))}
          </div>
          <button type="button" className="act-primary num-start" onClick={start} data-testid="numbers-start">Start ▸</button>
        </>
      ) : (
        <p className="act-waiting"><span className="act-dots" aria-hidden="true" />Waiting for the game to start…</p>
      )}
    </div>
  );
}

/** The reader: the number big, how to say it, what he typed, Skip. */
function ReaderPanel({ session: s, act, can, solo }: Props & { solo: boolean }) {
  const seq = s.data.seq ?? 0;
  const item = numbersItemAt(s, seq);
  const attempts = s.data.attempts ?? [];
  const last = attempts[attempts.length - 1];
  const nums = s.data.nums ?? [];
  const prev = nums[nums.length - 1];
  const prevItem = prev ? numbersItemAt(s, prev.i) : null;
  return (
    <section className="num-reader" aria-label="Read this number out" data-testid="numbers-reader">
      {solo && <div className="num-side-label">🗣 Reader</div>}
      <p className="act-muted">Read it out in Chinese:</p>
      <div className="num-big" key={seq} data-testid="numbers-shown">{item.shown}</div>
      <div className="num-say">
        <span className="num-hz" lang="zh" data-testid="numbers-hanzi">{item.hanzi}</span>
        <span className="num-py">{item.pinyin}</span>
      </div>
      {last ? (
        <p className="num-typed wrong" key={attempts.length} data-testid="numbers-typed">{nameOf(s, 'a')} typed <b>{last}</b> ✗</p>
      ) : prev && prevItem ? (
        <p className={`num-typed ${prev.ok ? 'right' : 'missed'}`} data-testid="numbers-last">{prev.ok ? `✓ ${prevItem.shown} — got it` : `Skipped ${prevItem.shown}`}</p>
      ) : (
        <p className="num-typed" />
      )}
      {can({ type: 'numbers_skip' }) && (
        <button type="button" className="act-primary secondary" onClick={() => act({ type: 'numbers_skip' })} data-testid="numbers-skip">Skip ▸</button>
      )}
    </section>
  );
}

/** The typer: one big number-pad input; ✓ / Enter sends it. Never the number. */
function TyperPanel({ session: s, act, can, solo }: Props & { solo: boolean }) {
  const [value, setValue] = useState('');
  const [shake, setShake] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = s.data.seq ?? 0;
  const tries = (s.data.attempts ?? []).length;
  // Right → the next number: clear and say so. Wrong → shake, keep what he typed to fix it.
  const lastSeq = useRef(seq);
  const lastTries = useRef(tries);
  useEffect(() => {
    if (seq > lastSeq.current) {
      setValue('');
      const done = (s.data.nums ?? [])[(s.data.nums ?? []).length - 1];
      setFlash(done?.ok ? '✓ +1' : 'Skipped');
    } else if (tries > lastTries.current) {
      setShake((n) => n + 1);
      setFlash(null);
    }
    lastSeq.current = seq;
    lastTries.current = tries;
  }, [seq, tries, s.data.nums]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1200);
    return () => clearTimeout(t);
  }, [flash]);
  useEffect(() => {
    if (!solo) input.current?.focus({ preventScroll: true });
  }, [solo]);
  const ok = value.trim() !== '' && can({ type: 'numbers_answer', value: value.trim() });
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ok) return;
    act({ type: 'numbers_answer', value: value.trim() });
    input.current?.focus({ preventScroll: true });
  };
  const wrong = tries > 0;
  return (
    <section className="num-typer" aria-label="Type the number you hear" data-testid="numbers-typer">
      {solo && <div className="num-side-label">⌨️ Typer</div>}
      <p className="act-muted">Type the number you hear:</p>
      {/* Two identical animations, alternated, so every wrong try shakes again (no remount: the keyboard stays up). */}
      <form className={`num-form${shake ? (shake % 2 ? ' shake-a' : ' shake-b') : ''}`} onSubmit={submit}>
        <input
          ref={input}
          className={`num-input${wrong ? ' wrong' : ''}`}
          type="text"
          inputMode="numeric"
          enterKeyHint="go"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          // Typing never reaches the call's single-key shortcuts.
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Your answer"
          data-testid="numbers-input"
        />
        <button type="submit" className="act-primary num-ok" disabled={!ok} aria-label="Check" data-testid="numbers-submit">✓</button>
      </form>
      <p className={`num-feedback${flash ? ' right' : wrong ? ' wrong' : ''}`} role="status" data-testid="numbers-feedback">
        {flash ?? (wrong ? '✗ Not quite — try again' : ' ')}
      </p>
    </section>
  );
}

/** Time up: right / tried, every number with what he typed, the missed ones with their Chinese. */
function NumbersSummary({ session: s, act, can, spec, level, nums }: Props & { level: ReturnType<typeof numbersLevelOf>; nums: NumbersDone[] }) {
  const key = numbersKey(s);
  const right = nums.filter((n) => n.ok).length;
  const last = s.round + 1 >= spec.max_rounds;
  return (
    <div className="num act-center" data-testid="numbers-summary">
      <div className="act-done-head">⏰ Time!</div>
      <div className="num-result" data-testid="numbers-result">
        {right} / {nums.length} right
      </div>
      <p className="act-muted">{NUMBERS_LEVEL_INFO[level].label} · round {s.round + 1}</p>
      {nums.length > 0 ? (
        <ul className="num-list" lang="zh">
          {nums.map((n, k) => {
            const it = numbersItem(level, key, n.i);
            return (
              <li key={k} className={n.ok ? 'right' : 'missed'} data-testid="numbers-line">
                <span className="num-list-n">{it.shown}</span>
                <span className="num-list-say">
                  <span className="num-hz">{it.hanzi}</span>
                  {!n.ok && <span className="num-py">{it.pinyin}</span>}
                </span>
                <span className="num-list-typed">{n.ok ? '✓' : n.typed ? `typed ${n.typed} ✗` : 'skipped ✗'}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="act-muted">No numbers this round.</p>
      )}
      <div className="act-actions">
        {can({ type: 'next' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="numbers-again">
            {last ? 'Finish ▸' : 'Play again ▸'}
          </button>
        )}
        {!last && can({ type: 'finish' }) && (
          <button type="button" className="act-primary secondary" onClick={() => act({ type: 'finish' })} data-testid="numbers-finish">Done</button>
        )}
      </div>
      {!last && can({ type: 'next' }) && (
        // Another level for the next round, right here on the summary (Dec 2026).
        <div className="num-next-levels" data-testid="numbers-next-levels">
          <span className="act-muted">Next round at another level:</span>
          <div className="act-chips">
            {NUMBERS_LEVELS.filter((l) => l !== level).map((l) => (
              <button
                key={l}
                type="button"
                className="act-chip"
                onClick={() => {
                  act({ type: 'next' });
                  act({ type: 'numbers_level', level: l });
                }}
                data-testid={`numbers-next-level-${l}`}
              >
                {NUMBERS_LEVEL_INFO[l].label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
