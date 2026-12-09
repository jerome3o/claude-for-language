/**
 * 🧾 Fighting to pay the bill (抢着买单) — docs/VIDEO_CALLS.md "In-call activities → Paying the bill".
 *
 * Jerome: "3 or 4 things in English that you could say, or kind of strategies or gestures in English, but I
 * don't know the Chinese words for them." The GUEST (a) sees the situation, a goal and 3–4 strategies /
 * gestures in ENGLISH, each with its own 💡 to peek at the Chinese; a strategy the friend ticks lights up ✓
 * live. The FRIEND (b) plays the other diner from a Chinese console (who they are, their stance, lines), ticks
 * each strategy the guest pulled off in Chinese and ends the round with who paid. Both then see the result and
 * the Chinese of every strategy (the answer key); the summary shows the key for the whole game.
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  BILL_PAYERS,
  BILL_PAYER_TEXT,
  billGoalWords,
  billKey,
  billPayerOf,
  billStrategies,
  type ActivitySession,
  type ActivityWord,
  type BillPayer,
  type BillSituation,
  type BillSpec,
  type BillStrategy,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: BillSpec };

export function BillView(p: Props) {
  return (
    <TileErrorBoundary name="Paying the bill">
      <BillInner {...p} />
    </TileErrorBoundary>
  );
}

function BillInner(p: Props) {
  const { session: s, me, role, act, can, spec } = p;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const sit = spec.situations[s.round];
  const reveal = s.phase === 'reveal';
  const result = s.results.find((r) => r.round === s.round);

  // Analytics: once, from the device that ended the round (the friend's).
  const ended = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || ended.current !== key || !result) return;
    ended.current = null;
    track('call.bill_end', {
      round: s.round,
      payer: billPayerOf(result) ?? 'a',
      goal_met: result.correct === true,
      used: result.items_right ?? 0,
      total: result.items_total ?? 0,
      role: solo ? 'solo' : 'friend',
    });
  }, [reveal, result, s.session_id, s.round, solo]);
  const end = (payer: BillPayer) => {
    ended.current = `${s.session_id}:${s.round}`;
    act({ type: 'bill_end', payer });
  };

  if (!sit) return <p className="act-muted">No situation here.</p>;
  const last = s.round + 1 >= spec.situations.length;
  const guest = <GuestCard s={s} spec={spec} sit={sit} />;
  const friend = <FriendConsole s={s} spec={spec} sit={sit} can={can} act={act} end={end} />;
  return (
    <div className="bl" data-testid="bill-view" data-view={solo ? 'solo' : role === 'a' ? 'guest' : 'friend'} data-round={s.round}>
      <p className="bk-round">
        🧾 Situation {s.round + 1} of {spec.situations.length}: {sit.emoji} {sit.title.english}
        {/* The guest's side stays English while the round plays. */}
        {(solo || role === 'b' || reveal) && <> · <span lang="zh">{sit.title.hanzi}</span></>} · bill ¥{sit.amount}
      </p>
      {reveal && result && <BillResult s={s} spec={spec} sit={sit} solo={solo} role={role} />}
      {reveal && can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next situation ▸'}
          </button>
        </div>
      )}
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="bill-solo-guest"><h3 className="arr-h">🧾 Guest</h3>{guest}</section>
          <section className="bk-side" data-testid="bill-solo-friend"><h3 className="arr-h">🍽 Friend</h3>{friend}</section>
        </div>
      ) : role === 'a' ? guest : friend}
    </div>
  );
}

function ZhLine({ w, en = false }: { w: ActivityWord; en?: boolean }) {
  return (
    <span className="hg-zh">
      <span className="bk-hz" lang="zh">{w.hanzi}</span> <span className="bk-py">{w.pinyin}</span>
      {en && <span className="bk-en"> · {w.english}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ the guest's card (English)

function GuestCard({ s, spec, sit }: { s: ActivitySession; spec: BillSpec; sit: BillSituation }) {
  const [peek, setPeek] = useState<Record<string, boolean>>({});
  const [scenePeek, setScenePeek] = useState(false);
  const reveal = s.phase === 'reveal';
  const used = s.data.used ?? [];
  return (
    <div className="bk-caller">
      <div className="bk-card bl-card" data-testid="bill-card">
        <div className="bk-card-head">
          <span className="bk-card-title">
            {sit.emoji} {sit.title.english}
            <span className="bk-card-sub">{sit.scene.english}</span>
          </span>
          {!reveal && (
            <button type="button" className={`arr-toggle bk-hint${scenePeek ? ' on' : ''}`} aria-pressed={scenePeek} onClick={() => setScenePeek(!scenePeek)} title="Peek at the Chinese" data-testid="bill-toggle-scene">
              💡 中文
            </button>
          )}
        </div>
        {(scenePeek || reveal) && <p className="bl-scene-zh"><ZhLine w={sit.scene} /></p>}
        <p className="bl-goal" data-testid="bill-goal">
          🎯 <b>{sit.goal_say.english}</b>
          {(scenePeek || reveal) && <> <ZhLine w={sit.goal_say} /></>}
        </p>
        <p className="bl-intro">Fight for the bill in Chinese — try these (and act them out):</p>
        <ul className="bl-strats">
          {billStrategies(spec, s.round).map((t) => {
            const on = used.includes(t.id);
            const open = !!peek[t.id] || reveal;
            return (
              <li key={t.id} className={`bl-strat${on ? ' used' : ''}`} data-testid="bill-strategy" data-id={t.id} data-used={on ? '1' : '0'}>
                <span className="bl-strat-emoji" aria-hidden="true">{t.emoji}</span>
                <span className="bk-words">
                  <span className="bk-card-en">{t.english}</span>
                  {t.gesture && <span className="bl-gesture">👐 {t.gesture}</span>}
                  {open && t.say.map((w, i) => <ZhLine key={i} w={w} en={reveal} />)}
                </span>
                <span className="bl-strat-side">
                  {on && <span className="bl-landed" data-testid="bill-landed">✓ landed</span>}
                  {!reveal && (
                    <button type="button" className={`arr-toggle bk-hint${peek[t.id] ? ' on' : ''}`} aria-pressed={!!peek[t.id]} onClick={() => setPeek({ ...peek, [t.id]: !peek[t.id] })} title="Peek at the Chinese" data-testid="bill-peek">
                      💡
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {!reveal && <p className="bk-card-foot">Your friend ticks each one you pull off in Chinese — then says who paid.</p>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the friend's console (Chinese)

function FriendConsole({ s, spec, sit, can, act, end }: {
  s: ActivitySession;
  spec: BillSpec;
  sit: BillSituation;
  can: BodyProps['can'];
  act: BodyProps['act'];
  end: (payer: BillPayer) => void;
}) {
  const [py, setPy] = useState(true);
  const [en, setEn] = useState(false);
  const used = s.data.used ?? [];
  const Gloss = ({ w }: { w: ActivityWord }) => (
    <span className="bk-words">
      <span className="bk-hz" lang="zh">{w.hanzi}</span>
      {py && <span className="bk-py">{w.pinyin}</span>}
      {en && <span className="bk-en">{w.english}</span>}
    </span>
  );
  return (
    <div className="bk-staff" data-testid="bill-console">
      <div className="bk-console-head">
        <span className="bk-ring" aria-hidden="true">🍽</span>
        <span className="bk-console-title">
          <span className="bk-hz" lang="zh">{sit.title.hanzi}</span> <span className="bk-incoming">· 账单 ¥{sit.amount}</span>
        </span>
        <span className="bk-toggles">
          <button type="button" className={`arr-toggle${py ? ' on' : ''}`} aria-pressed={py} onClick={() => setPy(!py)} data-testid="bill-toggle-py">拼</button>
          <button type="button" className={`arr-toggle${en ? ' on' : ''}`} aria-pressed={en} onClick={() => setEn(!en)} data-testid="bill-toggle-en">EN</button>
        </span>
      </div>
      <div className="bk-notes bl-stance" data-testid="bill-stance">
        <h4 className="bk-h4" lang="zh">你的角色 · your part</h4>
        <Gloss w={sit.stance} />
        <p className="bl-goal-note">The guest’s card says: {billGoalWords(sit.goal)}</p>
      </div>
      <div className="bk-form bl-ticks" data-testid="bill-ticks">
        <h4 className="bk-h4" lang="zh">他说出来了吗？· tick what he pulls off in Chinese</h4>
        {billStrategies(spec, s.round).map((t) => {
          const on = used.includes(t.id);
          const a = { type: 'bill_tick', strategy: t.id, on: !on } as const;
          return (
            <button
              key={t.id}
              type="button"
              className={`bl-tick${on ? ' on' : ''}`}
              aria-pressed={on}
              disabled={!can(a)}
              onClick={() => act(a)}
              data-testid="bill-tick"
              data-id={t.id}
            >
              <span className="bl-tick-box" aria-hidden="true">{on ? '✓' : ''}</span>
              <span className="bl-tick-text">
                <span className="bk-hz" lang="zh">{t.emoji} {t.say[0]?.hanzi}</span>
                {py && <span className="bk-py">{t.say[0]?.pinyin}</span>}
                <span className="bk-en">{t.english}</span>
                {t.say.length > 1 && <span className="bl-also" lang="zh">也可以：{t.say.slice(1).map((w) => w.hanzi).join(' ')}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <div className="bk-notes">
        <h4 className="bk-h4" lang="zh">你可以说 · say</h4>
        <ul>{sit.lines.map((w, i) => <li key={i}><Gloss w={w} /></li>)}</ul>
      </div>
      {s.phase === 'play' && (
        <div className="bl-end" data-testid="bill-end-row">
          <h4 className="bk-h4" lang="zh">最后谁买单？· who paid in the end?</h4>
          <div className="bl-end-btns">
            {BILL_PAYERS.map((payer) => (
              <button key={payer} type="button" className="act-primary secondary" disabled={!can({ type: 'bill_end', payer })} onClick={() => end(payer)} data-testid={`bill-end-${payer}`}>
                {payer === 'a' ? '🧾 他买单了 He paid' : payer === 'b' ? '🙋 我买单了 I paid' : '➗ AA制 Split it'}
              </button>
            ))}
          </div>
        </div>
      )}
      <details className="arr-words bk-phrases" data-testid="bill-host-phrases">
        <summary>💬 Phrasebook</summary>
        <ul>
          {spec.host_phrases.map((w, i) => (
            <li key={i} className="now">
              <span className="arr-word-hanzi" lang="zh">{w.hanzi}</span>
              <span className="arr-word-py">{w.pinyin}</span>
              <span className="arr-word-en">{w.english}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ the result + answer key

function BillResult({ s, spec, sit, solo, role }: { s: ActivitySession; spec: BillSpec; sit: BillSituation; solo: boolean; role: 'a' | 'b' }) {
  const r = s.results.find((x) => x.round === s.round);
  const payer = billPayerOf(r);
  if (!r || !payer) return null;
  const who = solo || role === 'a' ? BILL_PAYER_TEXT[payer].guest : BILL_PAYER_TEXT[payer].friend;
  return (
    <div className={`hg-result bl-result${r.correct ? ' won' : ''}`} data-testid="bill-result" data-payer={payer} data-goal={r.correct ? '1' : '0'}>
      <p className="hg-result-head">
        {who} <span lang="zh">· {BILL_PAYER_TEXT[payer].zh}</span> {r.correct ? '— just as the card wanted ✓' : `— the card wanted: ${billGoalWords(sit.goal)} ✗`}
      </p>
      <p className="hg-result-sub" data-testid="bill-result-sub">{r.items_right ?? 0} / {r.items_total ?? 0} strategies pulled off in Chinese</p>
      <BillAnswerKey spec={spec} round={s.round} used={s.data.used ?? []} />
    </div>
  );
}

/** The Chinese for every strategy of a round (or, `round` null, of the whole game — the summary). */
export function BillAnswerKey({ spec, round, used = [] }: { spec: BillSpec; round: number | null; used?: readonly string[] }) {
  const list: BillStrategy[] = billKey(spec, round);
  if (list.length === 0) return null;
  return (
    <div className="hg-key" data-testid={round === null ? 'bill-key-all' : 'bill-key'}>
      <h4 className="bk-h4">{round === null ? 'Answer key — every strategy in Chinese' : 'Answer key'}</h4>
      <ul>
        {list.map((t) => (
          <li key={t.id} className={used.includes(t.id) ? 'used' : ''}>
            <span className="bl-key-en">{t.emoji} {t.english}{used.includes(t.id) ? ' ✓' : ''}</span>
            {t.say.map((w, i) => <ZhLine key={i} w={w} en />)}
          </li>
        ))}
      </ul>
    </div>
  );
}
