/**
 * 🀄 The table: one player's view of a game (`MahjongView` — their own tiles + what is on the table). Used in a call
 * (the room's per-person view) and in solo practice (the device's own game). The view decides what can be done:
 * buttons only show for what the engine offered (turn_options / claim.mine), so the screen and the engine agree.
 *
 * The table is drawn as a real one (`MahjongFelt`: the wall, the rivers, every hand and meld where it lies, tiles
 * sliding as they move); my own hand is the rack along its bottom edge. Chinese-learning touches: 吃 chī / 碰 pèng /
 * 杠 gàng / 胡 hú / 过 guò / 听 tīng / 打 dǎ on the buttons, hold any tile for its name (一万 yí wàn …), every
 * discard and claim said in a speech bubble from that seat (🔊 reads it aloud), a strip of things to say now, and
 * the win screen names the hand and each scoring item in Chinese + pinyin + English — or, at the default money table,
 * works the money out step by step (`MoneySteps`). 📖 opens the 胡牌 guide over the game.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  announcement,
  presetName,
  sortTiles,
  seatNeeds,
  suggestedPhrases,
  tableEvents,
  tileName,
  type MahjongAction,
  type MahjongPhrase,
  type MahjongView,
  type ScoreItem,
  type Suit,
  type Tile,
  type WinRecord,
} from '@shared/mahjong';
import { MahjongTile, MeldRow } from './MahjongTile';
import { GuideSheet } from './MahjongGuide';
import { MoneySteps } from './MoneySteps';
import { MahjongFelt, prefersReducedMotion, type FeltBatch } from './MahjongFelt';
import { prefetchMahjongVoice, readAnnounce, sayMahjong, writeAnnounce } from './mahjongVoice';
import { track } from '../../services/analytics';
import './mahjong.css';

const WIND = ['东', '南', '西', '北'];

export interface MahjongTableProps {
  view: MahjongView;
  /** A name per seat ("Jerome", "王老师", "小明"). */
  names: string[];
  act: (seat: number, action: MahjongAction) => void;
  nextHand: () => void;
  /** Back to the lobby (in a call: for both). */
  toLobby?: () => void;
  /** The clock the claim deadlines are in (the room's, or the device's). */
  now: () => number;
  /** A claim window's time ran out on this clock (the call asks the room to close it). */
  onDeadline?: () => void;
  inCall: boolean;
  /** A short note over the table (solo: "小明 is thinking…"). */
  note?: string | null;
}

function windOf(v: MahjongView, seat: number): string {
  return WIND[v.seat[seat].wind - 27] ?? '';
}

function sayTile(t: Tile): string {
  const n = tileName(t);
  return `${n.zh} ${n.pinyin}`;
}

function ItemRow({ it, unit }: { it: ScoreItem; unit: string }) {
  return (
    <li className="mj-item" data-testid="mj-win-item" data-id={it.id}>
      <span className="mj-item-zh">{it.zh}</span>
      <span className="mj-item-py">{it.pinyin}</span>
      <span className="mj-item-en">{it.en}</span>
      <span className="mj-item-fan">{it.fan > 0 ? `${it.count > 1 ? `${it.count} × ` : ''}${it.fan} ${unit}` : it.id === 'self_draw_base' ? '+1 each' : '—'}</span>
    </li>
  );
}

/** The hand's name: its biggest scoring item (or 平胡 for a plain win). */
function handName(w: WinRecord): ScoreItem {
  const scored = w.score.items.filter((i) => i.fan > 0 && i.id !== 'dealer' && i.id !== 'flower');
  return scored.sort((a, b) => b.fan - a.fan)[0] ?? w.score.items[0];
}

function WinScreen({ v, names, nextHand, toLobby, inCall, onPeek }: { v: MahjongView; names: string[]; nextHand: () => void; toLobby?: () => void; inCall: boolean; onPeek: () => void }) {
  const r = v.result;
  if (!r) return null;
  const unit = v.rules.scoring === 'guobiao' ? '分' : '番';
  const money = v.rules.scoring === 'money';
  const payer = (s: number) => {
    const you = names[s] === 'You';
    // Two hands each: which of the two pays.
    if (inCall && v.seats === 4) return { zh: `${you ? '你' : names[s]}（${windOf(v, s)}）`, en: `${you ? 'your' : `${names[s]}’s`} ${windOf(v, s)} hand` };
    return you ? { zh: '你', pinyin: 'nǐ', en: 'You' } : { zh: names[s], en: names[s] };
  };
  // Two hands each in a call: what it comes to between the two people.
  const people = [...new Set(names)];
  const totals = inCall && v.seats === 4 && people.length === 2 ? people.map((n) => ({ n, d: r.deltas.reduce((t, d, s) => t + (names[s] === n ? d : 0), 0) })) : null;
  return (
    <div className="mj-over" role="dialog" aria-label="The hand is over" data-testid="mj-over" data-outcome={r.outcome}>
      {r.outcome === 'draw' || r.wins.length === 0 ? (
        <div className="mj-over-head">
          <div className="mj-over-big">流局</div>
          <div className="mj-over-py">liújú — nobody won, the wall ran out{money ? '. Nobody pays.' : ''}</div>
        </div>
      ) : (
        r.wins.map((w, i) => {
          const name = handName(w);
          const seat = v.seat[w.seat];
          return (
            <div key={i} className="mj-over-win" data-testid="mj-win">
              <div className="mj-over-head">
                <div className="mj-over-big">{names[w.seat]} 胡了！</div>
                <div className="mj-over-py">hú le! — {w.self_draw ? '自摸 zìmō, self-drawn' : `on ${names[w.from] === 'You' ? 'your' : `${names[w.from]}’s`} discard`} · {sayTile(w.tile)}</div>
              </div>
              <div className="mj-hand-name" data-testid="mj-hand-name">
                <span className="mj-hand-zh">{name.zh}</span> <span className="mj-hand-py">{name.pinyin}</span> <span className="mj-hand-en">{name.en}</span>
              </div>
              <div className="mj-over-tiles">
                {(r.hands[w.seat] ?? []).map((t, j) => <MahjongTile key={j} tile={t} size={26} highlight={t === w.tile && j === (r.hands[w.seat] ?? []).indexOf(w.tile)} />)}
                <MeldRow melds={seat.melds} size={22} />
              </div>
              {seat.flowers.length > 0 && money && <div className="mj-over-tiles">{seat.flowers.map((t) => <MahjongTile key={t} tile={t} size={22} />)}</div>}
              {w.score.money ? (
                <MoneySteps score={w.score} payers={w.deltas.flatMap((d, s) => (d < 0 ? [payer(s)] : []))} total={w.deltas[w.seat]} />
              ) : (
                <>
                  <ul className="mj-items">{w.score.items.map((it) => <ItemRow key={it.id} it={it} unit={unit} />)}</ul>
                  <div className="mj-total" data-testid="mj-win-total">= {w.score.fan} {unit}{w.score.raw_fan > w.score.fan ? ` (capped from ${w.score.raw_fan})` : ''}</div>
                </>
              )}
            </div>
          );
        })
      )}
      <div className="mj-deltas" data-testid="mj-deltas">
        {r.deltas.map((d, s) => (
          <span key={s} className={d > 0 ? 'pos' : d < 0 ? 'neg' : ''}>{names[s]} {windOf(v, s)} {d > 0 ? '+' : ''}{d}{money ? ' 块' : ''}</span>
        ))}
      </div>
      {totals && (
        <div className="mj-deltas" data-testid="mj-totals">
          <span>两手牌合计 <small>liǎng shǒu pái héjì · both hands together</small></span>
          {totals.map(({ n, d }) => <span key={n} className={d > 0 ? 'pos' : d < 0 ? 'neg' : ''}>{n} {d > 0 ? '+' : ''}{d}{money ? ' 块' : ''}</span>)}
        </div>
      )}
      <div className="mj-over-actions">
        <button type="button" className="mj-btn primary" onClick={nextHand} data-testid="mj-next-hand">下一局 <small>xià yì jú · Next hand</small></button>
        <button type="button" className="mj-btn" onClick={onPeek} data-testid="mj-peek">看牌 <small>kàn pái · the table</small></button>
        {toLobby && <button type="button" className="mj-btn" onClick={toLobby} data-testid="mj-to-lobby">{inCall ? 'Change rules' : 'New game'}</button>}
      </div>
    </div>
  );
}

function ClaimPrompt({ v, seat, names, act, now }: { v: MahjongView; seat: number; names: string[]; act: MahjongTableProps['act']; now: () => number }) {
  const c = v.claim!;
  const mine = c.mine.find((m) => m.seat === seat)!;
  const o = mine.option;
  const left = c.deadline > 0 ? Math.max(0, c.deadline - now()) : null;
  const total = v.rules.claim_ms || 1;
  return (
    <div className="mj-claim" role="group" aria-label="Claim the discard" data-testid="mj-claim" data-seat={seat}>
      <div className="mj-claim-head">
        <MahjongTile tile={c.tile} size={40} />
        <div>
          <div className="mj-claim-title">{c.rob ? `${names[c.from]} adds a kong — 抢杠? qiǎng gàng` : `${names[c.from]} threw ${tileName(c.tile).zh}`}</div>
          <div className="mj-claim-sub">{sayTile(c.tile)} · {tileName(c.tile).en}{v.seats === 4 ? ` · for your ${windOf(v, seat)} hand` : ''}</div>
        </div>
      </div>
      {left !== null && <div className="mj-countdown" aria-hidden="true"><span style={{ width: `${Math.min(100, (left / total) * 100)}%` }} /></div>}
      {mine.response ? (
        <div className="mj-claim-said">You said {mine.response.type === 'pass' ? '过 guò' : mine.response.type} — waiting…</div>
      ) : (
        <div className="mj-actions">
          {o.win && <button type="button" className="mj-btn win" onClick={() => act(seat, { type: 'win' })} data-testid="mj-act-win">胡 <small>hú</small></button>}
          {o.kong && <button type="button" className="mj-btn" onClick={() => act(seat, { type: 'kong' })} data-testid="mj-act-kong">杠 <small>gàng</small></button>}
          {o.pung && <button type="button" className="mj-btn" onClick={() => act(seat, { type: 'pung' })} data-testid="mj-act-pung">碰 <small>pèng</small></button>}
          {o.chows.map((ch, i) => (
            <button key={i} type="button" className="mj-btn chow" onClick={() => act(seat, { type: 'chow', tiles: ch })} data-testid="mj-act-chow" aria-label={`吃 chī ${sortTiles([...ch, c.tile]).map((t) => tileName(t).zh).join(' ')}`}>
              吃 <small>chī</small>
              <span className="mj-chow-tiles">{sortTiles([...ch, c.tile]).map((t, j) => <MahjongTile key={j} tile={t} size={16} />)}</span>
            </button>
          ))}
          <button type="button" className="mj-btn pass" onClick={() => act(seat, { type: 'pass' })} data-testid="mj-act-pass">过 <small>guò · pass</small></button>
        </div>
      )}
    </div>
  );
}

/** Things to say now: the strip under the table (said out loud to the other player; nothing is sent). */
function PhraseStrip({ phrases, inCall }: { phrases: MahjongPhrase[]; inCall: boolean }) {
  const [quiet, setQuiet] = useState<string | null>(null);
  useEffect(() => {
    if (!quiet) return;
    const t = window.setTimeout(() => setQuiet(null), 2200);
    return () => window.clearTimeout(t);
  }, [quiet]);
  if (phrases.length === 0) return null;
  return (
    <div className="mj-phrases" data-testid="mj-phrases" aria-label="Things to say">
      <div className="mj-phrases-head">
        <span>说 <small>shuō · say it out loud</small></span>
        {quiet && <span className="mj-phrases-quiet" role="status">{quiet}</span>}
      </div>
      <div className="mj-phrases-row">
        {phrases.map((ph) => (
          <button
            key={`${ph.id}-${ph.zh}`}
            type="button"
            className="mj-phrase"
            data-testid="mj-phrase"
            data-phrase={ph.id}
            onClick={() => {
              track('mahjong.phrase_play', { phrase: ph.id, in_call: inCall });
              void sayMahjong(ph.zh).then((ok) => {
                if (!ok) setQuiet('No sound offline — just say it!');
              });
            }}
            aria-label={`${ph.zh} ${ph.pinyin} — ${ph.en}. Play it.`}
          >
            <span className="mj-phrase-zh">{ph.zh}</span>
            <span className="mj-phrase-py">{ph.pinyin}</span>
            <span className="mj-phrase-en">{ph.en}</span>
            <span className="mj-phrase-play" aria-hidden="true">▶</span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface Bubble {
  seat: number;
  zh: string;
  pinyin: string;
  key: number;
}

export function MahjongTable({ view: v, names, act, nextHand, toLobby, now, onDeadline, inCall, note }: MahjongTableProps) {
  const me = v.me;
  const firstToAct = v.to_act.find((s) => me.includes(s));
  const [active, setActive] = useState<number>(firstToAct ?? me[0] ?? 0);
  const [switched, setSwitched] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ seat: number; tile: Tile } | null>(null);
  const [ready, setReady] = useState(false);
  const [nameNote, setNameNote] = useState<string | null>(null);
  const [, force] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [announce, setAnnounce] = useState(() => readAnnounce(inCall));
  const announceRef = useRef(announce);
  announceRef.current = announce;
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [said, setSaid] = useState<{ seat: number; zh: string; pinyin: string } | null>(null);
  const [batch, setBatch] = useState<FeltBatch | null>(null);
  const prevView = useRef<MahjongView | null>(null);
  const bubbleKey = useRef(0);
  const [showOver, setShowOver] = useState(v.phase === 'over');
  const [peek, setPeek] = useState(false);
  const [guide, setGuide] = useState(false);

  // The clips the table may say, kept on the device while online (so 🔊 and ▶ work offline later).
  useEffect(() => {
    if (announce) prefetchMahjongVoice(v.rules);
  }, [announce, v.rules.preset, v.rules.suits, v.rules.flowers, v.rules.dragons, v.rules.winds]);

  // What happened since the last view: tiles fly (the felt), each seat says its move (a bubble; 🔊 reads it).
  useEffect(() => {
    const prev = prevView.current;
    prevView.current = v;
    const events = tableEvents(prev, v);
    if (events.length === 0) return;
    setBatch((b) => ({ n: (b?.n ?? 0) + 1, events, prev }));
    const said = events.map(announcement).filter((a): a is NonNullable<typeof a> => !!a);
    if (said.length === 0) return;
    const last = said[said.length - 1];
    setSaid({ seat: last.seat, zh: last.zh, pinyin: last.pinyin });
    setBubbles((cur) => {
      const next = cur.filter((b) => !said.some((a) => a.seat === b.seat));
      for (const a of said) next.push({ seat: a.seat, zh: a.zh, pinyin: a.pinyin, key: ++bubbleKey.current });
      return next.slice(-4);
    });
    // Read aloud only what someone else did (my own move I just said myself).
    const voice = said.filter((a) => !me.includes(a.seat) || a.zh.includes('胡') || a.zh.includes('自摸'));
    if (announceRef.current && voice.length) void sayMahjong(voice[voice.length - 1].say);
  }, [v]);
  useEffect(() => {
    if (bubbles.length === 0) return;
    const t = window.setTimeout(() => setBubbles((cur) => cur.slice(1)), 2600);
    return () => window.clearTimeout(t);
  }, [bubbles]);

  // The hand is over: the hands lie down on the table, then the score sheet comes up.
  useEffect(() => {
    if (v.phase !== 'over') {
      setShowOver(false);
      setPeek(false);
      return;
    }
    const t = window.setTimeout(() => {
      setShowOver(true);
      rootRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }, prefersReducedMotion() ? 0 : 1600);
    return () => window.clearTimeout(t);
  }, [v.phase, v.hand_no]);

  // 4 seats: show the hand that must act now (cleanly, with a word about it).
  const toActKey = v.to_act.join(',');
  useEffect(() => {
    if (firstToAct === undefined || firstToAct === active || !me.includes(firstToAct)) return;
    setActive(firstToAct);
    setSelected(null);
    if (me.length > 1) setSwitched(`Your ${windOf(v, firstToAct)} hand now`);
  }, [toActKey, v.v]);
  useEffect(() => {
    if (!switched) return;
    const t = setTimeout(() => setSwitched(null), 2500);
    return () => clearTimeout(t);
  }, [switched]);
  useEffect(() => {
    if (!nameNote) return;
    const t = setTimeout(() => setNameNote(null), 2600);
    return () => clearTimeout(t);
  }, [nameNote]);
  // A new state: forget a selection that is no longer in hand.
  useEffect(() => {
    if (selected && !(v.seat[selected.seat]?.hand ?? []).includes(selected.tile)) setSelected(null);
    setReady(false);
  }, [v.v]);

  // The claim countdown, and a nudge when the pause or the time is up (the room's own clock decides; solo: this device's).
  const deadline = v.claim?.deadline ?? 0;
  const until = v.claim?.until ?? 0;
  const fired = useRef<string>('');
  useEffect(() => {
    if (!deadline && !until) return;
    const t = window.setInterval(() => {
      force((x) => x + 1);
      for (const at of [until, deadline]) {
        const key = `${v.id}:${v.v}:${at}`;
        if (at > 0 && now() >= at && !fired.current.split('|').includes(key)) {
          fired.current = `${fired.current}|${key}`.slice(-400);
          onDeadline?.();
        }
      }
    }, 250);
    return () => window.clearInterval(t);
  }, [deadline, until, v.v]);

  const hold = (t: Tile) => {
    const n = tileName(t);
    setNameNote(`${n.zh} · ${n.pinyin} · ${n.en}${n.alt ? ` (also ${n.alt})` : ''}`);
    track('mahjong.tile_name', { in_call: inCall });
  };

  const seat = v.seat[active];
  const turnHere = v.turn_options && v.turn_options.seat === active ? v.turn_options : null;
  const hand = seat?.hand ?? [];
  // The drawn tile sits apart at the right end.
  const shown = useMemo(() => {
    const h = hand.slice();
    const d = seat?.drawn ?? null;
    if (d && turnHere) {
      h.splice(h.indexOf(d), 1);
      return { rest: h, drawn: d };
    }
    return { rest: h, drawn: null as Tile | null };
  }, [v.v, active]);
  const canDiscard = (t: Tile) => !!turnHere && turnHere.discards.includes(t);
  const tap = (t: Tile) => {
    if (!turnHere) return;
    if (!canDiscard(t)) return;
    if (selected?.seat === active && selected.tile === t) {
      act(active, ready && turnHere.ready_discards.includes(t) ? { type: 'discard', tile: t, ready: true } : { type: 'discard', tile: t });
      setSelected(null);
      return;
    }
    setSelected({ seat: active, tile: t });
  };
  const sel = selected?.seat === active ? selected.tile : null;
  const claimSeats = v.claim ? v.claim.mine.map((m) => m.seat) : [];
  const voidSeats = v.phase === 'void' ? v.to_act.filter((s) => me.includes(s)) : [];
  const turnName = names[v.turn] ?? '';
  // Never a word about whether anyone else could claim a discard (in a call every discard pauses the same).
  const waiting =
    v.phase === 'play' && !me.includes(v.turn)
        ? `${turnName}’s turn…`
        : v.phase === 'void' && voidSeats.length === 0
          ? 'Waiting for everyone to drop a suit…'
          : null;
  const lastText = (() => {
    if (said && v.last && v.last.type !== 'deal') return `${names[said.seat] ?? ''}: ${said.zh} ${said.pinyin}`;
    const l = v.last;
    if (!l) return '';
    switch (l.type) {
      case 'deal': return `Hand ${v.hand_no} · ${names[v.dealer]} ${names[v.dealer] === 'You' ? 'deal' : 'deals'} (庄 zhuāng)`;
      case 'draw_game': return '流局 liújú';
      default: return '';
    }
  })() || (v.phase === 'play' && me.includes(v.turn) ? 'Your turn — 打 dǎ a tile' : '');
  const midWins = v.phase !== 'over' && v.wins.length > 0;
  const phrases = useMemo(() => suggestedPhrases(v, active, sel), [v, active, sel]);
  const needs = useMemo(() => seatNeeds(v, active), [v, active]);
  const toggleAnnounce = () => {
    const on = !announce;
    setAnnounce(on);
    writeAnnounce(inCall, on);
    track('mahjong.announce_toggle', { on, in_call: inCall });
  };

  return (
    <>
    <div ref={rootRef} className={`mj mj-seats-${v.seats}`} data-testid="mj-table" data-phase={v.phase} data-active={active} data-v={v.v}>
      <div className="mj-top-bar">
        <span className="mj-rules" title={presetName(v.rules).en}>🀄 {presetName(v.rules).zh}</span>
        <span className="mj-round">{WIND[v.round_wind - 27]}风圈 · 第{v.hand_no}局</span>
        <span className="mj-wall" data-testid="mj-wall">牌墙 {v.wall_count}</span>
        {v.bao_set && <span className="mj-bao" data-testid="mj-bao">{v.bao ? <>宝 <MahjongTile tile={v.bao} size={16} /></> : '宝 ?'}</span>}
        <button type="button" className="mj-guide-open" onClick={() => setGuide(true)} data-testid="mj-open-guide" aria-label="How to win: the hands and the money">📖 <small>胡牌 hú pái</small></button>
        <button type="button" className={`mj-announce${announce ? ' on' : ''}`} onClick={toggleAnnounce} aria-pressed={announce} data-testid="mj-announce" title="Read every move aloud">
          {announce ? '🔊' : '🔈'} <small>{announce ? 'Moves read aloud' : 'Read moves aloud'}</small>
        </button>
      </div>
      {nameNote && <div className="mj-name-note" role="status" data-testid="mj-tile-name">{nameNote}</div>}
      {switched && <div className="mj-switch-note" role="status" data-testid="mj-switch-note">⇄ {switched}</div>}
      <div className="mj-layout">
      <MahjongFelt view={v} viewer={active} names={names} batch={batch} onTileName={hold} bubbles={bubbles} />
      <div className="mj-side">
      <div className="mj-center" data-testid="mj-center">
        <div className="mj-last" data-testid="mj-last">{lastText}</div>
        {note && <div className="mj-note">{note}</div>}
        {waiting && <div className="mj-waiting" data-testid="mj-waiting">{waiting}</div>}
        {midWins && (
          <div className="mj-midwins">{v.wins.map((w, i) => <span key={i}>{names[w.seat]} 胡了 · {handName(w).zh} · +{w.deltas[w.seat]}</span>)} <em>血战 — play on!</em></div>
        )}
      </div>

      {seat && (
        <div className={`mj-me${v.turn === active && v.phase === 'play' ? ' turn' : ''}`} data-testid="mj-me" data-seat={active}>
          {me.length > 1 && (
            <div className="mj-hand-tabs" role="tablist" aria-label="Your hands">
              {me.map((s) => {
                const needs = v.to_act.includes(s);
                return (
                  <button key={s} type="button" role="tab" aria-selected={s === active} className={s === active ? 'on' : ''} onClick={() => { setActive(s); setSelected(null); }} data-testid={`mj-tab-${s}`}>
                    Your {windOf(v, s)} hand{needs ? <span className="mj-needs" aria-label="needs you"> ●</span> : null}
                  </button>
                );
              })}
            </div>
          )}
          <div className="mj-hand" data-testid="mj-hand" aria-label="Your tiles">
            {shown.rest.map((t, i) => (
              <MahjongTile key={`${t}-${i}`} tile={t} size={44} selected={sel === t && shown.rest.indexOf(t) === i} dim={!!turnHere && !canDiscard(t)} onTap={() => tap(t)} onHold={() => hold(t)} testId="mj-hand-tile" label={`${tileName(t).zh} ${tileName(t).pinyin}`} />
            ))}
            {shown.drawn && (
              <span className="mj-drawn" key={`drawn-${v.v}`}>
                <MahjongTile tile={shown.drawn} size={44} selected={sel === shown.drawn && !shown.rest.includes(shown.drawn)} highlight onTap={() => tap(shown.drawn!)} onHold={() => hold(shown.drawn!)} testId="mj-drawn-tile" label={`${tileName(shown.drawn).zh} ${tileName(shown.drawn).pinyin} (drawn)`} />
              </span>
            )}
          </div>
          {needs.blocked && <div className="mj-blocked" role="status" data-testid="mj-blocked">{needs.blocked}</div>}
          {needs.needs.length > 0 && (
            <div className="mj-needlist" data-testid="mj-needlist">
              <span>To win here:</span>
              {needs.needs.map((n) => (
                <span key={n.id} className={n.ok ? 'ok' : ''} data-testid={`mj-need-${n.id}`} title={n.pinyin}>{n.ok ? '✓' : '○'} {n.zh} <small>{n.en}{n.detail ? ` (${n.detail})` : ''}</small></span>
              ))}
            </div>
          )}
          {voidSeats.includes(active) && (
            <div className="mj-void-pick" role="group" aria-label="Drop a suit" data-testid="mj-void">
              <span>缺一门 <small>quē yì mén</small> — drop a suit:</span>
              {(['m', 'p', 's'] as Suit[]).map((su) => (
                <button key={su} type="button" className="mj-btn" onClick={() => act(active, { type: 'void', suit: su })} data-testid={`mj-void-${su}`}>
                  {su === 'm' ? '万 wàn' : su === 'p' ? '筒 tǒng' : '条 tiáo'}
                </button>
              ))}
            </div>
          )}
          {turnHere && (
            <div className="mj-actions" data-testid="mj-turn-actions">
              {turnHere.win && <button type="button" className="mj-btn win" onClick={() => act(active, { type: 'win' })} data-testid="mj-act-win">胡 <small>hú · 自摸 zìmō</small></button>}
              {turnHere.kongs.map((t) => (
                <button key={t} type="button" className="mj-btn" onClick={() => act(active, { type: 'kong', tile: t })} data-testid="mj-act-kong">杠 <small>gàng {tileName(t).zh}</small></button>
              ))}
              <button type="button" className="mj-btn primary" disabled={!sel || !canDiscard(sel)} onClick={() => sel && tap(sel)} data-testid="mj-act-discard">
                打 <small>dǎ{sel ? ` ${tileName(sel).zh}` : ' · tap a tile'}</small>
              </button>
              {turnHere.ready_discards.length > 0 && (
                <label className={`mj-ting${sel && turnHere.ready_discards.includes(sel) ? '' : ' off'}`} data-testid="mj-ting">
                  <input type="checkbox" checked={ready} disabled={!sel || !turnHere.ready_discards.includes(sel)} onChange={(e) => setReady(e.target.checked)} /> 听 <small>tīng · declare ready</small>
                </label>
              )}
            </div>
          )}
        </div>
      )}
      <PhraseStrip phrases={phrases} inCall={inCall} />
      </div>
      </div>
      {claimSeats.map((s) => <ClaimPrompt key={s} v={v} seat={s} names={names} act={act} now={now} />)}
      {v.phase === 'over' && !showOver && (
        <div className="mj-over-soon">
          <button type="button" className="mj-btn primary" onClick={() => setShowOver(true)} data-testid="mj-show-score">看分 <small>kàn fēn · the score</small></button>
        </div>
      )}
      {v.phase === 'over' && showOver && peek && (
        <div className="mj-over-soon">
          <button type="button" className="mj-btn primary" onClick={() => setPeek(false)} data-testid="mj-show-score">看分 <small>kàn fēn · back to the score</small></button>
        </div>
      )}
      {v.phase === 'over' && showOver && !peek && <WinScreen v={v} names={names} nextHand={nextHand} toLobby={toLobby} inCall={inCall} onPeek={() => setPeek(true)} />}
    </div>
    {guide && <GuideSheet inCall={inCall} from="table" rules={v.rules} tab={v.rules.scoring === 'money' && v.phase === 'over' ? 'money' : 'hands'} myMove={v.to_act.some((s) => me.includes(s))} onClose={() => setGuide(false)} />}
    </>
  );
}
