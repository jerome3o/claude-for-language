/**
 * 💰 Haggling at a market (讨价还价) — docs/VIDEO_CALLS.md "In-call activities → Haggling".
 *
 * The BUYER (a) sees an ENGLISH card — the thing, an aim, a walk-away price and a tactic; 💡 中文 peeks at the
 * Chinese. The VENDOR (b) sees a Chinese console — the opening price, the secret lowest price, what makes them
 * drop, lines to say back. Both see ONE live price board: each side types its offer (whole yuan); either
 * accepts the other's last offer (🤝 a deal) or the buyer walks away. At the end of a round both see the
 * score (how close to the vendor's floor, ★ on the aim) and the answer key of useful phrases.
 *
 * Nothing secret travels except the spec (as every activity); the view sits in its own error boundary, so a
 * bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  HAGGLE_MAX_PRICE,
  haggleDealPrice,
  haggleKey,
  haggleLastBy,
  haggleLatest,
  hagglePct,
  haggleStars,
  haggleTactic,
  priceReading,
  yuan,
  type ActivityRole,
  type ActivitySession,
  type ActivityWord,
  type HaggleGood,
  type HaggleSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: HaggleSpec };

export function HaggleView(p: Props) {
  return (
    <TileErrorBoundary name="Haggling">
      <HaggleInner {...p} />
    </TileErrorBoundary>
  );
}

const nameOf = (s: ActivitySession, r: ActivityRole) => s.names[s.roles[r]] ?? (r === 'a' ? 'The buyer' : 'The vendor');
/** "一百二十块" — how a price is said. */
const said = (n: number) => priceReading(n * 10);

function HaggleInner(p: Props) {
  const { session: s, me, role, act, can, spec } = p;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const good = spec.goods[s.round];
  const reveal = s.phase === 'reveal';
  const result = s.results.find((r) => r.round === s.round);

  // Analytics: once, from the device whose action ended the round.
  const ended = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || ended.current !== key || !result || !good) return;
    ended.current = null;
    const price = haggleDealPrice(result);
    track('call.haggle_end', {
      market: spec.id.replace(/^haggle-/, '').replace(/-/g, '_'),
      round: s.round,
      outcome: price === null ? 'walk' : 'deal',
      stars: haggleStars(good, price),
      pct: price === null ? 0 : hagglePct(good, price),
      role: solo ? 'solo' : role === 'a' ? 'buyer' : 'vendor',
    });
  }, [reveal, result, s.session_id, s.round, spec.id, good, solo, role]);
  const ending = (a: Parameters<BodyProps['act']>[0]) => {
    ended.current = `${s.session_id}:${s.round}`;
    act(a);
  };

  if (!good) return <p className="act-muted">Nothing to haggle for here.</p>;
  const last = s.round + 1 >= spec.goods.length;
  const buyer = <BuyerCard spec={spec} good={good} reveal={reveal} />;
  const vendor = <VendorConsole spec={spec} good={good} />;
  return (
    <div className="hg" data-testid="haggle-view" data-view={solo ? 'solo' : role === 'a' ? 'buyer' : 'vendor'} data-round={s.round}>
      <p className="bk-round">
        💰 {solo || role === 'b' || reveal ? <span lang="zh">{spec.market.hanzi}</span> : spec.market.english.charAt(0).toUpperCase() + spec.market.english.slice(1)} · Thing {s.round + 1} of {spec.goods.length}: {good.emoji} {good.item.english}
      </p>
      <PriceBoard s={s} spec={spec} good={good} me={me} role={role} solo={solo} can={can} act={act} ending={ending} />
      {reveal && result && <HaggleResult s={s} spec={spec} good={good} />}
      {reveal && can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next thing ▸'}
          </button>
        </div>
      )}
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="haggle-solo-buyer"><h3 className="arr-h">🛍 Buyer</h3>{buyer}</section>
          <section className="bk-side" data-testid="haggle-solo-vendor"><h3 className="arr-h">🏪 Vendor</h3>{vendor}</section>
        </div>
      ) : role === 'a' ? buyer : vendor}
    </div>
  );
}

// ------------------------------------------------------------------ the price board (both)

function PriceBoard({ s, spec, good, me, role, solo, can, act, ending }: {
  s: ActivitySession;
  spec: HaggleSpec;
  good: HaggleGood;
  me: string;
  role: ActivityRole;
  solo: boolean;
  can: BodyProps['can'];
  act: BodyProps['act'];
  ending: (a: Parameters<BodyProps['act']>[0]) => void;
}) {
  const offers = s.data.offers ?? [];
  const latest = haggleLatest(offers);
  const playing = s.phase === 'play';
  const cell = (side: ActivityRole) => {
    const o = haggleLastBy(offers, side);
    const live = latest?.by === side;
    return (
      <div className={`hg-cell side-${side}${live ? ' live' : ''}`} data-testid={`haggle-board-${side}`} data-price={o?.price ?? ''}>
        <span className="hg-cell-who">{side === 'a' ? '🛍 Buyer offers' : '🏪 Vendor asks'} <span className="hg-cell-name">{nameOf(s, side)}</span></span>
        {o ? (
          <>
            <span className="hg-price">{yuan(o.price)}</span>
            <span className="hg-said" lang="zh">{said(o.price).hanzi}</span>
          </>
        ) : (
          <span className="hg-price none">—</span>
        )}
      </div>
    );
  };
  // Which side I offer as: my role (a solo call: the side whose turn it is — the one that didn't make the last offer).
  const mySide: ActivityRole = solo ? (latest ? (latest.by === 'a' ? 'b' : 'a') : 'b') : role;
  return (
    <div className="hg-board" data-testid="haggle-board">
      <div className="hg-cells">
        {cell('b')}
        <span className="hg-vs" aria-hidden="true">⇄</span>
        {cell('a')}
      </div>
      {offers.length > 0 && (
        <ol className="hg-trail" aria-label="Offers so far" data-testid="haggle-trail">
          {offers.map((o, i) => (
            <li key={i} className={`side-${o.by}`}>{o.by === 'a' ? '🛍' : '🏪'} {o.price}</li>
          ))}
        </ol>
      )}
      {playing && <OfferRow key={`${s.session_id}:${s.round}:${mySide}`} s={s} spec={spec} good={good} me={me} side={mySide} solo={solo} can={can} act={act} ending={ending} />}
    </div>
  );
}

function OfferRow({ s, good, side, solo, can, act, ending }: {
  s: ActivitySession;
  spec: HaggleSpec;
  good: HaggleGood;
  me: string;
  side: ActivityRole;
  solo: boolean;
  can: BodyProps['can'];
  act: BodyProps['act'];
  ending: (a: Parameters<BodyProps['act']>[0]) => void;
}) {
  const [text, setText] = useState('');
  const offers = s.data.offers ?? [];
  const latest = haggleLatest(offers);
  const price = /^[0-9]{1,5}$/.test(text.trim()) ? Number(text.trim()) : null;
  const offerAction = price !== null ? ({ type: 'haggle_offer', side, price } as const) : null;
  const canOffer = !!offerAction && price! >= 1 && price! <= HAGGLE_MAX_PRICE && can(offerAction);
  const send = () => {
    if (!canOffer || !offerAction) return;
    act(offerAction);
    setText('');
  };
  const dealOk = !!latest && can({ type: 'haggle_deal' }) && (solo || latest.by !== side);
  const opening = side === 'b' && offers.length === 0 ? ({ type: 'haggle_offer', side: 'b', price: good.list } as const) : null;
  return (
    <div className="hg-offer" data-testid="haggle-offer-row" data-side={side}>
      <form
        className="hg-offer-form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label className="hg-offer-label" htmlFor={`hg-in-${s.session_id}`}>
          {solo ? (side === 'a' ? '🛍 Buyer:' : '🏪 Vendor:') : side === 'a' ? 'Your offer' : 'Your price'}
        </label>
        <span className="hg-offer-in">
          <span aria-hidden="true">¥</span>
          <input
            id={`hg-in-${s.session_id}`}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={5}
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={side === 'a' ? '60' : String(good.list)}
            aria-label={side === 'a' ? 'Your offer in yuan' : 'Your price in yuan'}
            data-testid="haggle-input"
          />
        </span>
        <button type="submit" className="act-primary" disabled={!canOffer} data-testid="haggle-offer">
          {side === 'a' ? '我出 Offer' : '要价 Ask'}
        </button>
      </form>
      <div className="hg-offer-actions">
        {opening && can(opening) && (
          <button type="button" className="act-primary secondary" onClick={() => act(opening)} data-testid="haggle-open">
            开价 Open at {yuan(good.list)}
          </button>
        )}
        {dealOk && latest && (
          <button type="button" className="act-primary hg-deal" onClick={() => ending({ type: 'haggle_deal' })} data-testid="haggle-deal">
            🤝 成交 Deal at {yuan(latest.price)}
          </button>
        )}
        {side === 'a' && can({ type: 'haggle_walk' }) && (
          <button type="button" className="act-primary secondary" onClick={() => ending({ type: 'haggle_walk' })} data-testid="haggle-walk">
            🚶 Walk away — no deal
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the buyer's card (English)

function BuyerCard({ spec, good, reveal }: { spec: HaggleSpec; good: HaggleGood; reveal: boolean }) {
  const [hint, setHint] = useState(false);
  const zh = hint || reveal;
  const tactic = haggleTactic(spec, good.tactic);
  return (
    <div className="bk-caller">
      <div className="bk-card hg-card" data-testid="haggle-card" data-lang={zh ? 'zh' : 'en'}>
        <div className="bk-card-head">
          <span className="bk-card-title">
            Buy it at {spec.market.english} — haggle in Chinese:
            <span className="bk-card-sub">First ask how much it is.</span>
          </span>
          {!reveal && (
            <button type="button" className={`arr-toggle bk-hint${hint ? ' on' : ''}`} aria-pressed={hint} onClick={() => setHint(!hint)} title="Peek at the Chinese" data-testid="haggle-toggle-zh">
              💡 中文
            </button>
          )}
        </div>
        <ul className="bk-card-lines">
          <li>
            <span className="bk-card-icon" aria-hidden="true">{good.emoji}</span>
            <span className="bk-words">
              <span className="bk-card-en">{good.want.english}</span>
              {zh && <ZhLine w={good.want} />}
            </span>
          </li>
          <li data-testid="haggle-card-aim">
            <span className="bk-card-icon" aria-hidden="true">🎯</span>
            <span className="bk-words"><span className="bk-card-en">Aim: <b>{yuan(good.target)}</b> or less</span></span>
          </li>
          <li data-testid="haggle-card-limit">
            <span className="bk-card-icon" aria-hidden="true">✋</span>
            <span className="bk-words"><span className="bk-card-en">Never pay more than <b>{yuan(good.limit)}</b> — walk away instead</span></span>
          </li>
          {tactic && (
            <li className="hg-tactic" data-testid="haggle-card-tactic">
              <span className="bk-card-icon" aria-hidden="true">{tactic.emoji}</span>
              <span className="bk-words">
                <span className="bk-card-en"><b>Tactic:</b> {tactic.english}</span>
                <span className="bk-en">{tactic.hint}</span>
                {zh && tactic.say.map((w, i) => <ZhLine key={i} w={w} />)}
              </span>
            </li>
          )}
        </ul>
        {!reveal && <p className="bk-card-foot">Then pay — cash or by phone, it’s up to you.</p>}
      </div>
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

// ------------------------------------------------------------------ the vendor's console (Chinese)

function VendorConsole({ spec, good }: { spec: HaggleSpec; good: HaggleGood }) {
  const [py, setPy] = useState(true);
  const [en, setEn] = useState(false);
  const Gloss = ({ w }: { w: ActivityWord }) => (
    <span className="bk-words">
      <span className="bk-hz" lang="zh">{w.hanzi}</span>
      {py && <span className="bk-py">{w.pinyin}</span>}
      {en && <span className="bk-en">{w.english}</span>}
    </span>
  );
  return (
    <div className="bk-staff" data-testid="haggle-console">
      <div className="bk-console-head">
        <span className="bk-ring" aria-hidden="true">🏪</span>
        <span className="bk-console-title">
          <span className="bk-hz" lang="zh">{spec.market.hanzi}</span> <span className="bk-incoming">· 你是老板 you’re the vendor</span>
        </span>
        <span className="bk-toggles">
          <button type="button" className={`arr-toggle${py ? ' on' : ''}`} aria-pressed={py} onClick={() => setPy(!py)} data-testid="haggle-toggle-py">拼</button>
          <button type="button" className={`arr-toggle${en ? ' on' : ''}`} aria-pressed={en} onClick={() => setEn(!en)} data-testid="haggle-toggle-en">EN</button>
        </span>
      </div>
      <div className="hg-prices">
        <div className="hg-price-box">
          <span className="hg-price-label" lang="zh">商品</span>
          <span className="hg-price-big">{good.emoji}</span>
          <Gloss w={good.item} />
        </div>
        <div className="hg-price-box">
          <span className="hg-price-label" lang="zh">开价 · open at</span>
          <span className="hg-price-big">{yuan(good.list)}</span>
          <span className="bk-py" lang="zh">{said(good.list).hanzi}</span>
        </div>
        <div className="hg-price-box secret" data-testid="haggle-floor">
          <span className="hg-price-label" lang="zh">最低价 · secret lowest</span>
          <span className="hg-price-big">{yuan(good.floor)}</span>
          <span className="bk-py" lang="zh">不能再低了</span>
        </div>
      </div>
      <div className="bk-notes">
        <h4 className="bk-h4" lang="zh">他做什么，你就降价 · what makes you drop</h4>
        <ul>{good.drops.map((w, i) => <li key={i}><Gloss w={w} /></li>)}</ul>
      </div>
      <div className="bk-notes">
        <h4 className="bk-h4" lang="zh">你可以说 · say back</h4>
        <ul>{good.lines.map((w, i) => <li key={i}><Gloss w={w} /></li>)}</ul>
      </div>
      <details className="arr-words bk-phrases" data-testid="haggle-vendor-phrases">
        <summary>💬 Phrasebook</summary>
        <ul>
          {spec.vendor_phrases.map((w, i) => (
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

// ------------------------------------------------------------------ the result + answer key (both)

function HaggleResult({ s, spec, good }: { s: ActivitySession; spec: HaggleSpec; good: HaggleGood }) {
  const r = s.results.find((x) => x.round === s.round);
  const price = haggleDealPrice(r);
  const stars = haggleStars(good, price);
  const pct = price === null ? 0 : hagglePct(good, price);
  return (
    <div className="hg-result" data-testid="haggle-result" data-outcome={price === null ? 'walk' : 'deal'} data-price={price ?? ''}>
      <p className="hg-result-head">
        {price === null ? (
          <>🚶 Walked away — no deal</>
        ) : (
          <>
            🤝 Deal at <b>{yuan(price)}</b> <span className="hg-stars" aria-label={`${stars} of 3 stars`}>{'★'.repeat(stars)}{'☆'.repeat(3 - stars)}</span>
          </>
        )}
      </p>
      {price !== null && (
        <div className="hg-meter" aria-hidden="true">
          <span className="hg-meter-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="hg-result-sub" data-testid="haggle-result-sub">
        {price !== null ? `${pct}% of the way down from ${yuan(good.list)} to the vendor’s lowest, ${yuan(good.floor)}. ` : `The vendor would have gone down to ${yuan(good.floor)}. `}
        Aim {yuan(good.target)} · limit {yuan(good.limit)}{price !== null ? (price <= good.target ? ' — on the aim ✓' : price > good.limit ? ' — over the limit ✗' : '') : ''}
      </p>
      <div className="hg-key" data-testid="haggle-key">
        <h4 className="bk-h4">Answer key — what you could say</h4>
        <ul>
          {haggleKey(spec, s.round).map((w, i) => (
            <li key={i}><ZhLine w={w} en /></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
