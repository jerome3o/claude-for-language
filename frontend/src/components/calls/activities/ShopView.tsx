/**
 * 🛒 Shopkeeper (卖东西) — docs/VIDEO_CALLS.md "In-call activities → Shopkeeper".
 *
 * The SELLER (b) prices the real things on the table / around them: she types a name in Chinese (the phone's IME) and
 * an opening price — it goes up on the shared PRICE BOARD. The BUYER (a) has a shopping list (kinds of things, EN / 中文),
 * a budget and a haggle aim; on the board he buys at the price or counters; the seller counters or accepts. A bought
 * thing gets a line of his list (chips). ✓ Done shopping (either) scores the trip on both screens: every line bought
 * within budget, then how much came off the first prices (the ★ — `shopScore`).
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useRef, useState } from 'react';
import {
  priceReading,
  shopLatest,
  shopName,
  shopOpening,
  shopScore,
  type ActivityAction,
  type ActivitySession,
  type ShopItem,
  type ShopList,
  type ShopSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { CardLangToggle, Say, useCardLanguage, type CardShow } from '../../../hooks/useCardLanguage';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

type Props = BodyProps & { spec: ShopSpec };

export function ShopView(p: Props) {
  return (
    <TileErrorBoundary name="Shopkeeper">
      <ShopInner {...p} />
    </TileErrorBoundary>
  );
}

const reading = (price: number) => priceReading(price * 10).hanzi;

function ShopInner(p: Props) {
  const { session: s, me, role, act, spec } = p;
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const list = spec.lists[s.round];
  const reveal = s.phase === 'reveal';

  // Analytics: once, from the device that said "done shopping".
  const ending = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || ending.current !== key || !list) return;
    ending.current = null;
    const sc = shopScore(list, s.data.items ?? []);
    track('call.shop_end', { round: s.round, stars: sc.stars, off: sc.off, items: (s.data.items ?? []).filter((i) => i.sold !== null).length, all: sc.all && sc.within, role: solo ? 'solo' : role === 'a' ? 'buyer' : 'seller' });
  }, [reveal, s, list, solo, role]);
  const done = () => {
    ending.current = `${s.session_id}:${s.round}`;
    act({ type: 'reveal' });
  };

  if (!list) return <p className="act-muted">No shopping list here.</p>;
  const buyer = <BuyerCard s={s} list={list} />;
  const seller = <SellerConsole {...p} list={list} />;
  return (
    <div className="sp" data-testid="shop-view" data-view={solo ? 'solo' : role === 'a' ? 'buyer' : 'seller'} data-round={s.round}>
      <p className="bk-round">
        🛒 Trip {s.round + 1} of {spec.lists.length}: {list.title.english}
        {(solo || role === 'b' || reveal) && <> · <span lang="zh">{list.title.hanzi}</span></>} · budget ¥{list.budget}
      </p>
      {reveal ? (
        <ShopResult {...p} list={list} />
      ) : (
        <>
          {solo ? (
            <div className="bk-solo">
              <section className="bk-side" data-testid="shop-solo-buyer"><h3 className="arr-h">🛍 Buyer</h3>{buyer}</section>
              <section className="bk-side" data-testid="shop-solo-seller"><h3 className="arr-h">🏪 Seller</h3>{seller}</section>
            </div>
          ) : role === 'a' ? buyer : seller}
          <PriceBoard {...p} list={list} />
          {p.can({ type: 'reveal' }) && (
            <div className="act-actions">
              <button type="button" className="act-primary" onClick={done} data-testid="shop-done">✓ Done shopping</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The buyer's card: the list (✓ when a bought thing is put against it), the budget, what's spent, the aim. */
function BuyerCard({ s, list }: { s: ActivitySession; list: ShopList }) {
  const [lang, setLang] = useCardLanguage('a');
  const show: CardShow = lang;
  const sc = shopScore(list, s.data.items ?? []);
  return (
    <div className="bk-card sp-card" data-testid="shop-card" data-lang={show}>
      <div className="bk-card-head">
        <span className="bk-card-title">🧾 {show === 'en' ? 'Your shopping list' : <span lang="zh">购物单</span>}</span>
        <CardLangToggle lang={lang} set={setLang} testId="shop-lang" />
      </div>
      <ul className="sp-wants">
        {list.wants.map((w, k) => (
          <li key={k} className={sc.covered[k] ? 'got' : ''} data-testid="shop-want" data-got={sc.covered[k] ? '1' : '0'}>
            <span className="sp-want-emoji" aria-hidden="true">{w.emoji}</span>
            <Say w={w} show={show} />
            {sc.covered[k] && <span className="sp-got">✓</span>}
          </li>
        ))}
      </ul>
      <div className="sp-money" data-testid="shop-money">
        <span>Budget <b>¥{list.budget}</b></span>
        <span className={sc.within ? '' : 'over'}>Spent <b>¥{sc.spent}</b></span>
        <span>Aim: <b>{list.aim_pct}% off</b> overall</span>
      </div>
      <p className="bk-card-foot">Ask what things cost in Chinese, haggle, buy one thing for each line — then ✓ Done shopping.</p>
    </div>
  );
}

/** The seller's console: put a thing up (its name in Chinese + a price), price tips, the phrasebook. */
function SellerConsole({ session: s, can, act, list, spec }: Props & { list: ShopList }) {
  const [lang, setLang] = useCardLanguage('b');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const n = Number(price);
  const clean = shopName(name);
  const a: ActivityAction = { type: 'shop_item', name: clean ?? name, price: Number.isFinite(n) ? n : 0 };
  const ok = clean !== null && can(a);
  const put = () => {
    if (!ok) return;
    act(a);
    setName('');
    setPrice('');
  };
  const py = lang !== 'en';
  return (
    <div className="bk-staff sp-console" data-testid="shop-console" data-lang={lang}>
      <div className="bk-console-head">
        <span className="bk-ring" aria-hidden="true">🏪</span>
        <span className="bk-console-title"><span className="bk-hz" lang="zh">{list.title.hanzi}</span> <span className="bk-incoming">· 他的预算 ¥{list.budget}</span></span>
        <CardLangToggle lang={lang} set={setLang} testId="shop-console-lang" />
      </div>
      <form
        className="sp-put"
        onSubmit={(e) => {
          e.preventDefault();
          put();
        }}
      >
        <h4 className="bk-h4" lang="zh">摆出来 · put a thing up (its name in Chinese)</h4>
        <div className="sp-put-row">
          <input
            className="sp-name"
            lang="zh"
            value={name}
            maxLength={12}
            placeholder="矿泉水"
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="Name (in Chinese)"
            data-testid="shop-name"
          />
          <span className="sp-yuan">¥</span>
          <input
            className="sp-price"
            inputMode="numeric"
            pattern="[0-9]*"
            value={price}
            placeholder="5"
            onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="Price (yuan)"
            data-testid="shop-price"
          />
          <button type="submit" className="act-primary" disabled={!ok} data-testid="shop-put">Put it up</button>
        </div>
        {name.trim() !== '' && clean === null && <p className="act-muted">Type the name in characters (up to 12).</p>}
      </form>
      <div className="bk-notes">
        <h4 className="bk-h4" lang="zh">价格参考 · price ideas</h4>
        <ul>{list.tips.map((w, i) => <li key={i}><Say w={w} show={py ? 'both' : 'en'} /></li>)}</ul>
        <p className="act-muted">The buyer’s list: {list.wants.map((w) => w.english).join(' · ')}</p>
      </div>
      <details className="arr-words bk-phrases" data-testid="shop-vendor-phrases">
        <summary>💬 Phrasebook</summary>
        <ul>{spec.vendor_phrases.map((w, i) => <li key={i} className="now"><Say w={w} show={py ? 'both' : 'en'} /></li>)}</ul>
      </details>
      <div className="act-muted sp-items-left" data-testid="shop-items-left">{(s.data.items ?? []).length} / 12 things up</div>
    </div>
  );
}

/** The shared price board: every thing, its price trail, buy / counter / sell, and the bought ones' line. */
function PriceBoard({ session: s, me, role, can, act, list }: Props & { list: ShopList }) {
  const items = s.data.items ?? [];
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  if (items.length === 0) {
    return <p className="act-waiting sp-empty" data-testid="shop-board-empty"><span className="act-dots" aria-hidden="true" />{role === 'b' && !solo ? 'Put the first thing up — its name in Chinese and a price.' : 'Waiting for the seller to put things up…'}</p>;
  }
  return (
    <div className="sp-board" data-testid="shop-board">
      <h4 className="bk-h4">🏷 Price board</h4>
      <ul>
        {items.map((it) => <BoardItem key={it.id} it={it} role={role} solo={solo} can={can} act={act} list={list} />)}
      </ul>
    </div>
  );
}

function BoardItem({ it, role, solo, can, act, list }: { it: ShopItem; role: 'a' | 'b'; solo: boolean; can: BodyProps['can']; act: BodyProps['act']; list: ShopList }) {
  const [counter, setCounter] = useState('');
  const last = shopLatest(it);
  const sold = it.sold !== null;
  // Which side I offer as: my role (a solo player offers as whoever didn't make the last offer).
  const side: 'a' | 'b' = solo ? (last?.by === 'a' ? 'b' : 'a') : role;
  const n = Number(counter);
  const offer: ActivityAction = { type: 'shop_offer', item: it.id, side, price: Number.isFinite(n) ? n : 0 };
  const deal: ActivityAction = { type: 'shop_deal', item: it.id };
  const canDeal = !sold && can(deal);
  const send = () => {
    if (!can(offer)) return;
    act(offer);
    setCounter('');
  };
  return (
    <li className={`sp-item${sold ? ' sold' : ''}`} data-testid="shop-item" data-name={it.name} data-sold={sold ? String(it.sold) : ''}>
      <div className="sp-item-head">
        <span className="sp-item-name" lang="zh">{it.name}</span>
        {sold ? (
          <span className="sp-sold" data-testid="shop-sold">✓ Bought ¥{it.sold}</span>
        ) : (
          last && (
            <span className="sp-now">
              <b>¥{last.price}</b> <span className="bk-py" lang="zh">{reading(last.price)}</span>
            </span>
          )
        )}
      </div>
      <div className="sp-trail" data-testid="shop-trail">
        {it.offers.map((o, i) => <span key={i} className={`sp-offer ${o.by}`}>{o.by === 'a' ? '🛍' : '🏪'} ¥{o.price}</span>)}
        {sold && it.offers.length > 0 && <span className="act-muted">(first ¥{shopOpening(it)})</span>}
      </div>
      {!sold && (
        <div className="sp-actions">
          {canDeal && last && (
            <button type="button" className="act-primary sp-deal" onClick={() => act(deal)} data-testid="shop-deal">
              🤝 {(solo ? last.by === 'b' : role === 'a') ? `Buy at ¥${last.price}` : `Sell at ¥${last.price}`}
            </button>
          )}
          <form
            className="sp-counter"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <span className="sp-yuan">¥</span>
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              value={counter}
              placeholder={role === 'a' && !solo ? 'Offer' : 'Price'}
              onChange={(e) => setCounter(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
              onKeyDown={(e) => e.stopPropagation()}
              aria-label={`Your price for ${it.name}`}
              data-testid="shop-counter"
            />
            <button type="submit" className="act-primary secondary" disabled={!can(offer)} data-testid="shop-offer">{role === 'a' && !solo ? 'Counter' : 'New price'}</button>
          </form>
          {can({ type: 'shop_remove', item: it.id }) && (
            <button type="button" className="sp-remove" onClick={() => act({ type: 'shop_remove', item: it.id })} aria-label={`Take ${it.name} down`} data-testid="shop-remove">✕</button>
          )}
        </div>
      )}
      {sold && role === 'b' && !solo && (
        <div className="sp-for" data-testid="shop-for">
          {it.want !== null && list.wants[it.want] ? <span className="sp-for-chip on">{list.wants[it.want].emoji} {list.wants[it.want].english}</span> : <span className="act-muted">He hasn’t put it on his list yet</span>}
        </div>
      )}
      {sold && (role === 'a' || solo) && (
        <div className="sp-for" role="group" aria-label="Which line of the list is it for?">
          {list.wants.map((w, k) => {
            const on = it.want === k;
            const a: ActivityAction = { type: 'shop_assign', item: it.id, want: on ? -1 : k };
            return can(a) || on ? (
              <button key={k} type="button" className={`sp-for-chip${on ? ' on' : ''}`} aria-pressed={on} disabled={!can(a)} onClick={() => act(a)} data-testid="shop-assign" data-want={k}>
                {w.emoji} {w.english}
              </button>
            ) : null;
          })}
          {it.want === null && !can({ type: 'shop_assign', item: it.id, want: 0 }) && <span className="act-muted">Not on the list yet</span>}
        </div>
      )}
    </li>
  );
}

function ShopResult({ session: s, act, can, spec, list }: Props & { list: ShopList }) {
  const r = s.results.find((x) => x.round === s.round);
  const sc = shopScore(list, s.data.items ?? []);
  const last = s.round + 1 >= spec.lists.length;
  return (
    <div className={`hg-result sp-result${sc.all && sc.within ? ' won' : ''}`} data-testid="shop-result" data-all={sc.all && sc.within ? '1' : '0'}>
      <p className="hg-result-head" data-testid="shop-result-head">
        {sc.all && sc.within ? `Everything bought for ¥${sc.spent} — ${sc.off}% off` : !sc.all ? 'Not everything on the list was bought ✗' : `Over budget: ¥${sc.spent} of ¥${list.budget} ✗`}
      </p>
      <ul className="act-done-lines">{(r?.detail ?? []).map((l, i) => <li key={i}>{l}</li>)}</ul>
      <div className="hg-key" data-testid="shop-key">
        <h4 className="bk-h4">Useful for shopping</h4>
        <ul>{spec.buyer_phrases.map((w, i) => <li key={i}><Say w={w} show="both" /></li>)}</ul>
      </div>
      {can({ type: 'next' }) && (
        <div className="act-actions">
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">{last ? 'Finish ▸' : 'Next trip ▸'}</button>
        </div>
      )}
    </div>
  );
}
