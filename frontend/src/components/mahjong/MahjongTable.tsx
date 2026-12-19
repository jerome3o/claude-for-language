/**
 * 🀄 The table: one player's view of a game (`MahjongView` — their own tiles + what is on the table). Used in a call
 * (the room's per-person view) and in solo practice (the device's own game). The view decides what can be done:
 * buttons only show for what the engine offered (turn_options / claim.mine), so the screen and the engine agree.
 *
 * Chinese-learning touches: 吃 chī / 碰 pèng / 杠 gàng / 胡 hú / 过 guò / 听 tīng / 打 dǎ on the buttons, hold any tile
 * for its name (一万 yí wàn …), the win screen names the hand and each scoring item in Chinese + pinyin + English.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PRESET_NAMES,
  sortTiles,
  tileName,
  type MahjongAction,
  type MahjongSeatView,
  type MahjongView,
  type Meld,
  type ScoreItem,
  type Suit,
  type Tile,
  type WinRecord,
} from '@shared/mahjong';
import { MahjongTile } from './MahjongTile';
import { track } from '../../services/analytics';
import './mahjong.css';

const WIND = ['东', '南', '西', '北'];
const WIND_PY = ['dōng', 'nán', 'xī', 'běi'];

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

/** The order the other seats sit round me: right (下家), across (对家), left (上家). */
function around(v: MahjongView, me: number): { right: number | null; across: number | null; left: number | null } {
  if (v.seats === 2) return { right: null, across: (me + 1) % 2, left: null };
  return { right: (me + 1) % 4, across: (me + 2) % 4, left: (me + 3) % 4 };
}

function MeldRow({ melds, size, testId }: { melds: Meld[]; size: number; testId?: string }) {
  if (melds.length === 0) return null;
  return (
    <div className="mj-melds" data-testid={testId}>
      {melds.map((m, i) => (
        <span key={i} className="mj-meld" data-type={m.type}>
          {m.tiles.length === 0 || (m.concealed && m.tiles.length === 4)
            ? (m.tiles.length ? m.tiles : [null, null, null, null]).map((t, j) => <MahjongTile key={j} tile={m.concealed && (j === 0 || j === 3) ? null : t} size={size} />)
            : m.tiles.map((t, j) => <MahjongTile key={j} tile={t} size={size} />)}
        </span>
      ))}
    </div>
  );
}

function River({ seat, size, lastSeat, lastTile, testId }: { seat: MahjongSeatView; size: number; lastSeat: boolean; lastTile: boolean; testId?: string }) {
  return (
    <div className="mj-river" data-testid={testId}>
      {seat.discards.map((t, i) => (
        <MahjongTile key={i} tile={t} size={size} dim={seat.taken.includes(i)} highlight={lastSeat && lastTile && i === seat.discards.length - 1} />
      ))}
    </div>
  );
}

function SeatPanel({ v, seat, name, own, onHold, small = 20 }: { v: MahjongView; seat: number; name: string; own: boolean; onHold: (t: Tile) => void; small?: number }) {
  const s = v.seat[seat];
  const turn = v.turn === seat && (v.phase === 'play' || v.phase === 'void');
  const lastHere = v.last?.seat === seat && (v.last.type === 'discard' || v.last.type === 'ready');
  return (
    <div className={`mj-seat${turn ? ' turn' : ''}${s.won ? ' won' : ''}${own ? ' own' : ''}`} data-testid={`mj-seat-${seat}`} data-turn={turn}>
      <div className="mj-seat-head">
        <span className="mj-wind" title={`${WIND_PY[s.wind - 27]} — ${['East', 'South', 'West', 'North'][s.wind - 27]}`}>{WIND[s.wind - 27]}</span>
        <span className="mj-seat-name">{name}{v.dealer === seat ? <span className="mj-dealer" title="庄家 zhuāngjiā — the dealer"> 庄</span> : null}</span>
        <span className="mj-seat-count" data-testid={`mj-count-${seat}`}>{s.won ? '胡了' : `${s.hand_count} 张`}</span>
        {s.ready && <span className="mj-ready" title="听 tīng — declared ready">听</span>}
        {s.void_suit && <span className="mj-void" title="缺一门 — the suit dropped">缺{s.void_suit === 'm' ? '万' : s.void_suit === 'p' ? '筒' : '条'}</span>}
        <span className={`mj-score${s.score < 0 ? ' neg' : ''}`}>{s.score > 0 ? '+' : ''}{s.score}</span>
      </div>
      {own && s.hand ? (
        <div className="mj-own-other">
          {sortTiles(s.hand).map((t, i) => <MahjongTile key={i} tile={t} size={small} onHold={() => onHold(t)} />)}
        </div>
      ) : (
        <div className="mj-backs" aria-label={`${s.hand_count} tiles`}>
          {(s.hand ?? Array.from({ length: Math.min(s.hand_count, 14) }, () => null)).map((t, i) => <MahjongTile key={i} tile={t} size={Math.max(10, small - 8)} />)}
        </div>
      )}
      <MeldRow melds={s.melds} size={small} testId={`mj-melds-${seat}`} />
      {s.flowers.length > 0 && <div className="mj-flowers">{s.flowers.map((t, i) => <MahjongTile key={i} tile={t} size={small - 4} onHold={() => onHold(t)} />)}</div>}
      <River seat={s} size={small} lastSeat={lastHere} lastTile testId={`mj-river-${seat}`} />
    </div>
  );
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

function WinScreen({ v, names, nextHand, toLobby, inCall }: { v: MahjongView; names: string[]; nextHand: () => void; toLobby?: () => void; inCall: boolean }) {
  const r = v.result;
  if (!r) return null;
  const unit = v.rules.scoring === 'guobiao' ? '分' : '番';
  return (
    <div className="mj-over" role="dialog" aria-label="The hand is over" data-testid="mj-over" data-outcome={r.outcome}>
      {r.outcome === 'draw' || r.wins.length === 0 ? (
        <div className="mj-over-head">
          <div className="mj-over-big">流局</div>
          <div className="mj-over-py">liújú — nobody won, the wall ran out</div>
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
              <ul className="mj-items">{w.score.items.map((it) => <ItemRow key={it.id} it={it} unit={unit} />)}</ul>
              <div className="mj-total" data-testid="mj-win-total">= {w.score.fan} {unit}{w.score.raw_fan > w.score.fan ? ` (capped from ${w.score.raw_fan})` : ''}</div>
            </div>
          );
        })
      )}
      <div className="mj-deltas" data-testid="mj-deltas">
        {r.deltas.map((d, s) => (
          <span key={s} className={d > 0 ? 'pos' : d < 0 ? 'neg' : ''}>{names[s]} {windOf(v, s)} {d > 0 ? '+' : ''}{d}</span>
        ))}
      </div>
      <div className="mj-over-actions">
        <button type="button" className="mj-btn primary" onClick={nextHand} data-testid="mj-next-hand">下一局 <small>xià yì jú · Next hand</small></button>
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
  // The hand is over: bring the win screen into view (it covers the table).
  useEffect(() => {
    if (v.phase === 'over') rootRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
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
  const pos = around(v, active);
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
    const l = v.last;
    if (!l) return '';
    const who = names[l.seat] ?? '';
    switch (l.type) {
      case 'discard': return l.tile ? `${who} 打 ${sayTile(l.tile)}` : '';
      case 'ready': return l.tile ? `${who} 听 tīng! · 打 ${sayTile(l.tile)}` : `${who} 听 tīng!`;
      case 'pung': return `${who} 碰 pèng!`;
      case 'chow': return `${who} 吃 chī!`;
      case 'kong': return `${who} 杠 gàng!`;
      case 'win': return `${who} 胡 hú!`;
      case 'deal': return `Hand ${v.hand_no} · ${names[v.dealer]} ${names[v.dealer] === 'You' ? 'deal' : 'deals'} (庄 zhuāng)`;
      case 'draw_game': return '流局 liújú';
      default: return '';
    }
  })() || (v.phase === 'play' && me.includes(v.turn) ? 'Your turn — 打 dǎ a tile' : '');
  const midWins = v.phase !== 'over' && v.wins.length > 0;

  return (
    <div ref={rootRef} className={`mj mj-seats-${v.seats}`} data-testid="mj-table" data-phase={v.phase} data-active={active} data-v={v.v}>
      <div className="mj-top-bar">
        <span className="mj-rules" title={PRESET_NAMES[v.rules.preset].en}>🀄 {PRESET_NAMES[v.rules.preset].zh}</span>
        <span className="mj-round">{WIND[v.round_wind - 27]}风圈 · 第{v.hand_no}局</span>
        <span className="mj-wall" data-testid="mj-wall">牌墙 {v.wall_count}</span>
        {v.bao_set && <span className="mj-bao" data-testid="mj-bao">{v.bao ? <>宝 <MahjongTile tile={v.bao} size={16} /></> : '宝 ?'}</span>}
      </div>
      {nameNote && <div className="mj-name-note" role="status" data-testid="mj-tile-name">{nameNote}</div>}
      {switched && <div className="mj-switch-note" role="status" data-testid="mj-switch-note">⇄ {switched}</div>}
      <div className="mj-board">
        {pos.across !== null && <div className="mj-across"><SeatPanel v={v} seat={pos.across} name={names[pos.across]} own={me.includes(pos.across)} onHold={hold} /></div>}
        {pos.left !== null && <div className="mj-left"><SeatPanel v={v} seat={pos.left} name={names[pos.left]} own={me.includes(pos.left)} onHold={hold} small={16} /></div>}
        <div className="mj-center" data-testid="mj-center">
          <div className="mj-last" data-testid="mj-last">{lastText}</div>
          {note && <div className="mj-note">{note}</div>}
          {waiting && <div className="mj-waiting" data-testid="mj-waiting">{waiting}</div>}
          {midWins && (
            <div className="mj-midwins">{v.wins.map((w, i) => <span key={i}>{names[w.seat]} 胡了 · {handName(w).zh} · +{w.deltas[w.seat]}</span>)} <em>血战 — play on!</em></div>
          )}
        </div>
        {pos.right !== null && <div className="mj-right"><SeatPanel v={v} seat={pos.right} name={names[pos.right]} own={me.includes(pos.right)} onHold={hold} small={16} /></div>}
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
          <River seat={seat} size={22} lastSeat={v.last?.seat === active && (v.last.type === 'discard' || v.last.type === 'ready')} lastTile testId={`mj-river-${active}`} />
          <div className="mj-me-head">
            <span className="mj-wind">{windOf(v, active)}</span>
            <span className="mj-seat-name">{names[active]}{v.dealer === active ? <span className="mj-dealer"> 庄</span> : null}</span>
            {seat.ready && <span className="mj-ready">听</span>}
            {seat.void_suit && <span className="mj-void">缺{seat.void_suit === 'm' ? '万' : seat.void_suit === 'p' ? '筒' : '条'}</span>}
            <span className={`mj-score${seat.score < 0 ? ' neg' : ''}`}>{seat.score > 0 ? '+' : ''}{seat.score}</span>
          </div>
          <MeldRow melds={seat.melds} size={28} testId={`mj-my-melds-${active}`} />
          {seat.flowers.length > 0 && <div className="mj-flowers">{seat.flowers.map((t, i) => <MahjongTile key={i} tile={t} size={24} onHold={() => hold(t)} />)}</div>}
          <div className="mj-hand" data-testid="mj-hand" aria-label="Your tiles">
            {shown.rest.map((t, i) => (
              <MahjongTile key={`${t}-${i}`} tile={t} size={44} selected={sel === t && shown.rest.indexOf(t) === i} dim={!!turnHere && !canDiscard(t)} onTap={() => tap(t)} onHold={() => hold(t)} testId="mj-hand-tile" label={`${tileName(t).zh} ${tileName(t).pinyin}`} />
            ))}
            {shown.drawn && (
              <span className="mj-drawn">
                <MahjongTile tile={shown.drawn} size={44} selected={sel === shown.drawn && !shown.rest.includes(shown.drawn)} highlight onTap={() => tap(shown.drawn!)} onHold={() => hold(shown.drawn!)} testId="mj-drawn-tile" label={`${tileName(shown.drawn).zh} ${tileName(shown.drawn).pinyin} (drawn)`} />
              </span>
            )}
          </div>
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
      {claimSeats.map((s) => <ClaimPrompt key={s} v={v} seat={s} names={names} act={act} now={now} />)}
      {v.phase === 'over' && <WinScreen v={v} names={names} nextHand={nextHand} toLobby={toLobby} inCall={inCall} />}
    </div>
  );
}
