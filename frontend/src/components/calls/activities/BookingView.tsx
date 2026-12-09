/**
 * 📞 Book by phone (打电话预订) — docs/VIDEO_CALLS.md "In-call activities → Book by phone".
 *
 * The CALLER (a) sees a task card — book a table / a room with these details — and makes the call in
 * Chinese. The STAFF (b) sees the booking console: the calendar with what is full, the seats / rooms,
 * what has to be ordered ahead, a phrasebook, and the form they fill in from what they hear; then
 * Confirm booking. Both then see the check, field by field (asked / booked / ✓ ✗), so what got lost on
 * the phone is plain on both screens. A solo test call shows both sides at once.
 *
 * The details are dealt from the session (`bookingDeal`) — nothing secret travels. The view sits in
 * its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BOOKING_REASON,
  BOOKING_SHORT_WEEKDAYS,
  bookingChecks,
  bookingValueFull,
  bookingDeal,
  bookingFilled,
  bookingFormFields,
  bookingValueText,
  mayAct,
  type ActivitySession,
  type ActivityWord,
  type BookingDeal,
  type BookingField,
  type BookingFieldCheck,
  type BookingSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';

/** An icon per field (by id, else by type). */
const FIELD_ICON: Record<string, string> = {
  day: '📅', checkin: '📅', checkout: '🧳', time: '🕖', arrival: '🕖', party: '👥', guests: '👥', surname: '👤', phone: '☎️',
  seating: '🪑', room: '🛏', breakfast: '🍳', diet: '🥗', preorder: '🦆', extras: '✨',
};
const iconOf = (f: BookingField | undefined) => (f ? FIELD_ICON[f.id] ?? (f.type === 'multi' ? '✨' : '•') : '•');

/** How long typing waits before it goes to the room (one action per pause, not per key). */
const TYPE_DEBOUNCE_MS = 300;

export function BookingView(p: BodyProps & { spec: BookingSpec }) {
  return (
    <TileErrorBoundary name="Book by phone">
      <BookingInner {...p} />
    </TileErrorBoundary>
  );
}

/** 拼 / EN toggles (per device). */
function useGloss() {
  const [py, setPy] = useState(true);
  const [en, setEn] = useState(false);
  return { py, en, toggles: (
    <span className="bk-toggles">
      <button type="button" className={`arr-toggle${py ? ' on' : ''}`} aria-pressed={py} onClick={() => setPy(!py)} data-testid="booking-toggle-py">拼</button>
      <button type="button" className={`arr-toggle${en ? ' on' : ''}`} aria-pressed={en} onClick={() => setEn(!en)} data-testid="booking-toggle-en">EN</button>
    </span>
  ) };
}

function Words({ w, py, en, className = '' }: { w: ActivityWord; py: boolean; en: boolean; className?: string }) {
  return (
    <span className={`bk-words ${className}`}>
      <span className="bk-hz" lang="zh">{w.hanzi}</span>
      {py && w.pinyin && <span className="bk-py">{w.pinyin}</span>}
      {en && w.english && <span className="bk-en">{w.english}</span>}
    </span>
  );
}

function BookingInner({ session: s, me, role, act, can, spec }: BodyProps & { spec: BookingSpec }) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const reveal = s.phase === 'reveal';
  const deal = useMemo(() => bookingDeal(spec, s.session_id, s.round, s.data.deal ?? 0), [spec, s.session_id, s.round, s.data.deal]);
  const checks = useMemo(() => (reveal ? bookingChecks(spec, deal, s.data.form) : null), [reveal, spec, deal, s.data.form]);
  const call = spec.calls[s.round];
  const result = s.results.find((r) => r.round === s.round);

  // Track my own Confirm: the score when the room answers it (one event, from the device that pressed it).
  const confirmed = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || confirmed.current !== key || !result) return;
    confirmed.current = null;
    track('call.booking_confirm', { venue: spec.venue, round: s.round, right: result.items_right ?? 0, total: result.items_total ?? 0, role: solo ? 'solo' : 'staff' });
  }, [reveal, result, s.session_id, s.round, spec.venue, solo]);
  const confirm = () => {
    confirmed.current = `${s.session_id}:${s.round}`;
    act({ type: 'reveal' });
  };

  const caller = <CallerSide s={s} spec={spec} deal={deal} checks={checks} />;
  const staff = <StaffSide s={s} spec={spec} deal={deal} checks={checks} act={act} mayEdit={s.phase === 'play' && mayAct(s, me, 'booking_set')} />;
  const last = s.round + 1 >= spec.calls.length;
  return (
    <div className="bk" data-testid="booking-view" data-view={solo ? 'solo' : role === 'a' ? 'caller' : 'staff'} data-round={s.round} data-venue={spec.venue}>
      <p className="bk-round">
        {/* The caller sees no Chinese while playing but the names: the call's title in English only. */}
        📞 Call {s.round + 1} of {spec.calls.length} · {(solo || role === 'b' || reveal) && <span lang="zh">{call?.title_zh} </span>}{call?.title}
      </p>
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="booking-solo-caller"><h3 className="arr-h">📞 Caller</h3>{caller}</section>
          <section className="bk-side" data-testid="booking-solo-staff"><h3 className="arr-h">🗂 {spec.business.hanzi}</h3>{staff}</section>
        </div>
      ) : role === 'a' ? caller : staff}
      {reveal && checks && <BookingCheck spec={spec} checks={checks} />}
      <div className="act-actions">
        {can({ type: 'reveal' }) && (
          <button type="button" className="act-primary" onClick={confirm} data-testid="booking-confirm">✓ Confirm booking — 确认预订</button>
        )}
        {reveal && can({ type: 'next' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next call ▸'}
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the caller

/**
 * The caller's card is ENGLISH while the call goes on — he works the Chinese out himself instead of reading it
 * out (Dec 2026). 💡 中文 peeks at
 * the Chinese (per device, off by default); after Confirm every line shows its Chinese — the answer key.
 */
function CallerSide({ s, spec, deal, checks }: { s: ActivitySession; spec: BookingSpec; deal: BookingDeal; checks: BookingFieldCheck[] | null }) {
  // The peek belongs to ONE call: a new call, a swap or a restart starts in English again (Dec 2026 — a peek
  // left on carried the Chinese into the next call).
  const peekKey = `${s.session_id}:${s.round}:${s.data.deal ?? 0}`;
  const [hintFor, setHintFor] = useState<string | null>(null);
  const hint = hintFor === peekKey;
  const setHint = (on: boolean) => setHintFor(on ? peekKey : null);
  const reveal = s.phase === 'reveal';
  const zh = hint || reveal;
  const filled = bookingFilled(spec, s.round, s.data.form);
  const verdict = (field: string) => checks?.find((c) => c.field === field)?.verdict;
  return (
    <div className="bk-caller">
      <div className="bk-card" data-testid="booking-card" data-lang={zh ? 'zh' : 'en'}>
        <div className="bk-card-head">
          <span className="bk-card-title">
            Call {spec.business.english} and book — in Chinese:
            <span className="bk-card-sub" lang="zh">{spec.business.hanzi}{zh ? ` · ${spec.business.pinyin}` : ''}</span>
          </span>
          {!reveal && (
            <button type="button" className={`arr-toggle bk-hint${hint ? ' on' : ''}`} aria-pressed={hint} onClick={() => setHint(!hint)} title="Peek at the Chinese" data-testid="booking-toggle-zh">
              💡 中文
            </button>
          )}
        </div>
        <ul className="bk-card-lines">
          {deal.card.map((l, i) => {
            const v = verdict(l.field);
            return (
              // data-want / data-ok: the caller's own details in the form's encoding (the E2E fills the form from them).
              <li key={i} className={v ? (v === 'right' ? 'right' : 'wrong') : ''} data-testid="booking-card-line" data-field={l.field} data-want={deal.wants.find((w) => w.field === l.field)?.want} data-ok={deal.wants.find((w) => w.field === l.field)?.ok.join('|')}>
                <span className="bk-card-icon" aria-hidden="true">{iconOf(spec.fields.find((f) => f.id === l.field))}</span>
                <span className="bk-words">
                  <span className="bk-card-en" data-testid="booking-card-en">{l.english}</span>
                  {zh && <span className="bk-hz" lang="zh">{l.hanzi}</span>}
                  {zh && l.pinyin && <span className="bk-py">{l.pinyin}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {!reveal && <p className="bk-card-foot">Anything else they ask — it’s up to you.</p>}
      </div>
      {s.phase === 'play' && (
        <p className="bk-progress" data-testid="booking-progress">
          <span className="act-dots" aria-hidden="true" />
          <span><span lang="zh">{spec.business.hanzi}</span> is filling in your booking · {filled.filled} / {filled.total} — they press ✓ Confirm when it’s booked</span>
        </p>
      )}
      {/* The caller's useful sentences are ENGLISH too — their Chinese only with 💡 (or after Confirm). */}
      <Phrases title="Useful sentences" words={spec.caller_phrases} testId="booking-caller-phrases" englishFirst zh={zh} />
    </div>
  );
}

/**
 * A phrase list. `englishFirst` (the caller's / the student's side): each phrase shows its English, and its
 * Chinese + pinyin only while `zh` (the 💡 peek, or the answer key after the check) — the student makes the
 * Chinese himself instead of reading a script (Dec 2026).
 */
export function Phrases({ title, words, testId, open = false, englishFirst = false, zh = true }: { title: string; words: ActivityWord[]; testId: string; open?: boolean; englishFirst?: boolean; zh?: boolean }) {
  return (
    <details className="arr-words bk-phrases" open={open} data-testid={testId} data-lang={englishFirst && !zh ? 'en' : 'zh'}>
      <summary>💬 {title}</summary>
      <ul>
        {words.map((w, i) => (englishFirst ? (
          <li key={i} className="now">
            <span className="arr-word-en bk-phrase-en">{w.english}</span>
            {zh && <span className="arr-word-hanzi" lang="zh">{w.hanzi}</span>}
            {zh && <span className="arr-word-py">{w.pinyin}</span>}
          </li>
        ) : (
          <li key={i} className="now">
            <span className="arr-word-hanzi" lang="zh">{w.hanzi}</span>
            <span className="arr-word-py">{w.pinyin}</span>
            <span className="arr-word-en">{w.english}</span>
          </li>
        )))}
      </ul>
    </details>
  );
}

// ------------------------------------------------------------------ the staff's console

function StaffSide({ s, spec, deal, checks, act, mayEdit }: {
  s: ActivitySession;
  spec: BookingSpec;
  deal: BookingDeal;
  checks: BookingFieldCheck[] | null;
  act: BodyProps['act'];
  mayEdit: boolean;
}) {
  const g = useGloss();
  const form = s.data.form ?? {};
  const fields = bookingFormFields(spec, s.round);
  const set = (field: string, value: string) => act({ type: 'booking_set', field, value });
  const verdict = (field: string) => checks?.find((c) => c.field === field)?.verdict;
  const notes = spec.fields.flatMap((f) => (f.options ?? []).filter((o) => o.note).map((o) => ({ f, o })));
  return (
    <div className="bk-staff">
      <div className="bk-console-head">
        <span className="bk-ring" aria-hidden="true">📞</span>
        <span className="bk-console-title">
          <Words w={spec.business} py={g.py} en={g.en} className="inline" /> <span className="bk-incoming">· incoming call</span>
        </span>
        {g.toggles}
      </div>
      <div className="bk-console">
        <div className="bk-console-info">
          <Availability spec={spec} deal={deal} form={form} set={set} mayEdit={mayEdit} />
          {notes.length > 0 && (
            <div className="bk-notes" data-testid="booking-notes">
              <h4 className="bk-h4">Good to know</h4>
              <ul>
                {notes.map(({ f, o }) => (
                  <li key={`${f.id}:${o.id}`}>
                    <span className="bk-hz" lang="zh">{o.hanzi}</span> <span className="bk-note" lang="zh">{o.note!.hanzi}</span>
                    {g.py && <span className="bk-py"> {o.pinyin} · {o.note!.pinyin}</span>}
                    {g.en && <span className="bk-en"> {o.english}: {o.note!.english}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Phrases title="Phrasebook" words={spec.staff_phrases} testId="booking-staff-phrases" />
        </div>
        <form className="bk-form" data-testid="booking-form" onSubmit={(e) => e.preventDefault()}>
          <h4 className="bk-h4">Booking 预订单</h4>
          {fields.map((f) => (
            <FormRow key={f.id} f={f} spec={spec} deal={deal} value={form[f.id] ?? ''} form={form} set={set} mayEdit={mayEdit} py={g.py} en={g.en} verdict={verdict(f.id)} />
          ))}
        </form>
      </div>
    </div>
  );
}

/** The console's calendar: a days × times grid (some full) with the stock rows (seats / rooms taken that day). */
function Availability({ spec, deal, form, set, mayEdit }: { spec: BookingSpec; deal: BookingDeal; form: Record<string, string>; set: (f: string, v: string) => void; mayEdit: boolean }) {
  const grid = spec.fields.find((f) => f.type === 'time' && f.grid);
  const dayF = spec.fields.find((f) => f.type === 'day');
  const outF = spec.fields.find((f) => f.type === 'checkout');
  const stock = spec.fields.filter((f) => f.type === 'choice' && f.stock);
  const day = dayF && form[dayF.id] !== undefined ? Number(form[dayF.id]) : -1;
  const out = outF && form[outF.id] !== undefined ? Number(form[outF.id]) : -1;
  const inStay = (n: number) => (day >= 0 && (out > day ? n >= day && n < out : n === day));
  const pickCell = (d: number, t: string) => {
    if (!mayEdit || !grid || !dayF) return;
    set(dayF.id, String(d));
    set(grid.id, t);
  };
  return (
    <div className="bk-cal-wrap">
      <h4 className="bk-h4">{grid ? 'Tables free 订位情况' : 'Rooms free 房态'}</h4>
      <div className="bk-cal-scroll">
        <table className="bk-cal" data-testid="booking-calendar">
          <thead>
            <tr>
              <th scope="col" />
              {deal.days.map((d) => (
                <th key={d.offset} scope="col" className={inStay(d.offset) ? 'sel' : ''}>
                  <span className="bk-cal-wd">{d.offset === 0 ? '今天' : BOOKING_SHORT_WEEKDAYS[d.weekday]}</span>
                  <span className="bk-cal-date">{d.month}/{d.day}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid && (grid.slots ?? []).map((t) => (
              <tr key={t}>
                <th scope="row">{t}</th>
                {deal.days.map((d) => {
                  const full = deal.full.includes(`${d.offset}@${t}`);
                  const sel = day === d.offset && form[grid.id] === t;
                  return (
                    <td key={d.offset} className={`${full ? 'full' : 'free'}${sel ? ' sel' : ''}`}>
                      <button type="button" disabled={!mayEdit} onClick={() => pickCell(d.offset, t)} aria-label={`${BOOKING_SHORT_WEEKDAYS[d.weekday]} ${d.month}/${d.day} ${t} ${full ? 'full' : 'free'}`} data-testid="booking-cell" data-day={d.offset} data-time={t} data-full={full ? '1' : '0'}>
                        {full ? '满' : sel ? '✓' : ''}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            {stock.flatMap((f) => (f.options ?? []).map((o) => (
              <tr key={`${f.id}:${o.id}`} className="bk-stock">
                <th scope="row" lang="zh">{o.hanzi}</th>
                {deal.days.map((d) => {
                  const taken = deal.sold_out.includes(`${f.id}:${o.id}@${d.offset}`);
                  return <td key={d.offset} className={`${taken ? 'full' : 'free'}${inStay(d.offset) && form[f.id] === o.id ? ' sel' : ''}`} data-testid="booking-stock" data-option={o.id} data-day={d.offset} data-full={taken ? '1' : '0'}>{taken ? '满' : ''}</td>;
                })}
              </tr>
            )))}
          </tbody>
        </table>
      </div>
      <p className="bk-legend"><span className="bk-swatch full">满</span> full · {grid ? 'tap a free time to book it' : 'a stay needs the room free every night'}</p>
    </div>
  );
}

function FormRow({ f, spec, deal, value, form, set, mayEdit, py, en, verdict }: {
  f: BookingField;
  spec: BookingSpec;
  deal: BookingDeal;
  value: string;
  form: Record<string, string>;
  set: (f: string, v: string) => void;
  mayEdit: boolean;
  py: boolean;
  en: boolean;
  verdict?: string;
}) {
  const choose = (v: string) => set(f.id, value === v ? '' : v);
  let body: React.ReactNode = null;
  switch (f.type) {
    case 'day':
    case 'checkout': {
      const dayF = spec.fields.find((x) => x.type === 'day');
      const from = f.type === 'checkout' && dayF && form[dayF.id] !== undefined ? Number(form[dayF.id]) : -1;
      body = (
        <div className="bk-chips">
          {deal.days.filter((d) => f.type === 'day' || d.offset > from).map((d) => (
            <button key={d.offset} type="button" className={`bk-chip day${value === String(d.offset) ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(String(d.offset))} data-testid="booking-chip" data-value={d.offset}>
              <span>{d.offset === 0 ? '今天' : BOOKING_SHORT_WEEKDAYS[d.weekday]}</span>
              <span className="bk-chip-sub">{d.month}/{d.day}</span>
            </button>
          ))}
        </div>
      );
      break;
    }
    case 'time':
      body = (
        <div className="bk-chips">
          {(f.slots ?? []).map((t) => (
            <button key={t} type="button" className={`bk-chip${value === t ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(t)} data-testid="booking-chip" data-value={t}>{t}</button>
          ))}
        </div>
      );
      break;
    case 'count': {
      const lo = f.min ?? 1;
      const hi = Math.min(f.max ?? 12, lo + 15);
      body = (
        <div className="bk-chips">
          {Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i)).map((n) => (
            <button key={n} type="button" className={`bk-chip num${value === n ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(n)} data-testid="booking-chip" data-value={n}>{n}</button>
          ))}
        </div>
      );
      break;
    }
    case 'surname':
    case 'phone':
      body = <TypedField f={f} value={value} set={set} mayEdit={mayEdit} />;
      break;
    case 'choice':
      body = (
        <div className="bk-chips">
          {(f.options ?? []).map((o) => (
            <button key={o.id} type="button" className={`bk-chip opt${value === o.id ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(o.id)} data-testid="booking-chip" data-value={o.id}>
              <span lang="zh">{o.hanzi}</span>
              {py && <span className="bk-chip-sub">{o.pinyin}</span>}
              {en && <span className="bk-chip-sub">{o.english}</span>}
            </button>
          ))}
        </div>
      );
      break;
    case 'multi': {
      const on = value ? value.split(',') : [];
      const toggle = (id: string) => {
        const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
        set(f.id, (f.options ?? []).map((o) => o.id).filter((x) => next.includes(x)).join(','));
      };
      body = (
        <div className="bk-chips">
          {(f.options ?? []).map((o) => (
            <button key={o.id} type="button" className={`bk-chip opt${on.includes(o.id) ? ' on' : ''}`} aria-pressed={on.includes(o.id)} disabled={!mayEdit} onClick={() => toggle(o.id)} data-testid="booking-chip" data-value={o.id}>
              <span lang="zh">{on.includes(o.id) ? '✓ ' : ''}{o.hanzi}</span>
              {py && <span className="bk-chip-sub">{o.pinyin}</span>}
              {en && <span className="bk-chip-sub">{o.english}</span>}
            </button>
          ))}
        </div>
      );
      break;
    }
  }
  const nights = f.type === 'checkout' && value !== '' ? Number(value) - Number(form[spec.fields.find((x) => x.type === 'day')?.id ?? ''] ?? NaN) : NaN;
  const full = value !== '' && bookingValueFull(spec, deal, form, f.id);
  return (
    <div className={`bk-row${verdict ? ` ${verdict === 'right' ? 'right' : 'wrong'}` : ''}`} data-testid="booking-field" data-field={f.id} data-filled={value !== '' ? '1' : '0'}>
      <div className="bk-row-label">
        <span aria-hidden="true">{iconOf(f)}</span> <Words w={f.label} py={py} en={en} className="inline" />
        {nights > 0 && <span className="bk-nights">· {nights} 晚</span>}
        {value !== '' && f.type !== 'surname' && f.type !== 'phone' && <span className="bk-row-value">{bookingValueText(f, value, deal.days)}</span>}
        {full && <span className="bk-form-warn" role="status" data-testid="booking-full-warning">⚠ 满 — already full that day</span>}
      </div>
      {body}
    </div>
  );
}

/** Surname / phone: typed, sent to the room after a short pause; the room's value wins while not typing. */
function TypedField({ f, value, set, mayEdit }: { f: BookingField; value: string; set: (f: string, v: string) => void; mayEdit: boolean }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (v !== value) set(f.id, v);
  };
  return (
    <input
      className="bk-input"
      type={f.type === 'phone' ? 'tel' : 'text'}
      inputMode={f.type === 'phone' ? 'numeric' : 'text'}
      lang={f.type === 'surname' ? 'zh' : undefined}
      autoComplete="off"
      maxLength={20}
      placeholder={f.type === 'phone' ? '138 0000 0000' : '王'}
      value={draft}
      disabled={!mayEdit}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; flush(draft); }}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(v), TYPE_DEBOUNCE_MS);
      }}
      onKeyDown={(e) => {
        // Never let a letter reach the call's single-key shortcuts.
        e.stopPropagation();
        if (e.key === 'Enter') flush(draft);
      }}
      data-testid={`booking-input-${f.id}`}
    />
  );
}

// ------------------------------------------------------------------ the check

function BookingCheck({ spec, checks }: { spec: BookingSpec; checks: BookingFieldCheck[] }) {
  const right = checks.filter((c) => c.verdict === 'right').length;
  // The check appears below the card / console: bring it into view once.
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    try {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      /* an old browser without options — the check is still there */
    }
  }, []);
  return (
    <div className="bk-check" ref={ref} data-testid="booking-check">
      <p className={`act-verdict ${right === checks.length ? 'right' : 'wrong'}`} data-testid="booking-score">
        {right === checks.length ? '🎉 ' : ''}{right} / {checks.length} booked right
      </p>
      <ul className="bk-check-list">
        {checks.map((c) => {
          const f = spec.fields.find((x) => x.id === c.field);
          return (
            <li key={c.field} className={c.verdict === 'right' ? 'right' : 'wrong'} data-testid="booking-check-row" data-field={c.field} data-verdict={c.verdict}>
              <span className="bk-check-mark" aria-hidden="true">{c.verdict === 'right' ? '✓' : '✗'}</span>
              <span className="bk-check-label">
                <span lang="zh">{f?.label.hanzi ?? c.field}</span>
                <span className="bk-py">{f?.label.pinyin}</span>
                <span className="bk-en">{f?.label.english}</span>
              </span>
              <span className="bk-check-vals">
                <span><span className="bk-check-k">Asked</span> <span lang="zh">{c.asked}</span></span>
                <span><span className="bk-check-k">Booked</span> <span lang="zh">{c.booked}</span></span>
                {c.verdict !== 'right' && <span className="bk-check-why">{BOOKING_REASON[c.verdict]}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
