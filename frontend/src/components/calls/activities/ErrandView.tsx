/**
 * 🚕 打滴滴 · 🏨 酒店入住 / 退房 — docs/VIDEO_CALLS.md "In-call activities → Errands".
 *
 * The STUDENT (a) sees a task card in ENGLISH — he makes the Chinese himself; 💡 中文 peeks (per device, per
 * task: a new task starts in English again) — and his notes (what he finds out: the plate, the room number,
 * the total). The TUTOR (b) sees the console in Chinese: the order, the car and a small map / the arrivals,
 * the room, the bill with its live total, what to say, and her form. ✓ Done (either) checks BOTH forms on
 * both screens; then every card line shows its Chinese — the answer key. A solo test call shows both sides.
 *
 * Everything is dealt from the session (`errandDeal`) — nothing secret travels. The view sits in its own
 * error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ERRAND_REASON,
  errandChecks,
  errandDeal,
  errandFilled,
  errandTotal,
  mayAct,
  type ActivityRole,
  type ActivitySession,
  type ActivityWord,
  type ErrandDeal,
  type ErrandField,
  type ErrandFieldCheck,
  type ErrandLine,
  type ErrandSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { TileErrorBoundary } from '../TileErrorBoundary';
import { Phrases } from './BookingView';
import type { BodyProps } from './ActivityViews';

/** How long typing waits before it goes to the room (one action per pause, not per key). */
const TYPE_DEBOUNCE_MS = 300;

export function ErrandView(p: BodyProps & { spec: ErrandSpec }) {
  return (
    <TileErrorBoundary name="Errand">
      <ErrandInner {...p} />
    </TileErrorBoundary>
  );
}

function ErrandInner({ session: s, me, role, act, can, spec }: BodyProps & { spec: ErrandSpec }) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const reveal = s.phase === 'reveal';
  const deal = useMemo(() => errandDeal(spec, s.session_id, s.round, s.data.deal ?? 0), [spec, s.session_id, s.round, s.data.deal]);
  const checks = useMemo(() => (reveal ? errandChecks(deal, s.data.form) : null), [reveal, deal, s.data.form]);
  const task = spec.tasks[s.round];
  const result = s.results.find((r) => r.round === s.round);

  // Track my own Done: the score when the room answers it (one event, from the device that pressed it).
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || pressed.current !== key || !result) return;
    pressed.current = null;
    track('call.errand_done', { venue: spec.venue, round: s.round, right: result.items_right ?? 0, total: result.items_total ?? 0, role: solo ? 'solo' : role });
  }, [reveal, result, s.session_id, s.round, spec.venue, solo, role]);
  const done = () => {
    pressed.current = `${s.session_id}:${s.round}`;
    act({ type: 'reveal' });
  };

  const mayEdit = (by: ActivityRole) => s.phase === 'play' && mayAct(s, me, 'errand_set') && s.roles[by] === me;
  const student = <StudentSide s={s} spec={spec} deal={deal} checks={checks} act={act} mayEdit={mayEdit('a')} />;
  const tutor = <TutorSide s={s} spec={spec} deal={deal} checks={checks} act={act} mayEdit={mayEdit('b')} />;
  const last = s.round + 1 >= spec.tasks.length;
  return (
    <div className="bk er" data-testid="errand-view" data-view={solo ? 'solo' : role === 'a' ? 'student' : 'tutor'} data-round={s.round} data-venue={spec.venue} data-mode={task?.mode}>
      <p className="bk-round">
        {/* The student sees no Chinese while playing (but names): the task's title in English only. */}
        {spec.venue === 'didi' ? '🚕' : '🏨'} Task {s.round + 1} of {spec.tasks.length} · {(solo || role === 'b' || reveal) && <span lang="zh">{task?.title_zh} </span>}{task?.title}
      </p>
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="errand-solo-student"><h3 className="arr-h">🙋 {spec.role_names.a}</h3>{student}</section>
          <section className="bk-side" data-testid="errand-solo-tutor"><h3 className="arr-h">🗂 {spec.role_names.b}</h3>{tutor}</section>
        </div>
      ) : role === 'a' ? student : tutor}
      {reveal && checks && <ErrandCheck spec={spec} deal={deal} checks={checks} />}
      <div className="act-actions">
        {can({ type: 'reveal' }) && (
          <button type="button" className="act-primary" onClick={done} data-testid="errand-done">✓ Done — check it</button>
        )}
        {reveal && can({ type: 'next' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next task ▸'}
          </button>
        )}
      </div>
    </div>
  );
}

const verdictOf = (checks: ErrandFieldCheck[] | null, field: string) => (field ? checks?.find((c) => c.field === field)?.verdict : undefined);
const lineClass = (v: string | undefined) => (v ? (v === 'right' ? 'right' : 'wrong') : '');

// ------------------------------------------------------------------ the student (English)

function StudentSide({ s, spec, deal, checks, act, mayEdit }: { s: ActivitySession; spec: ErrandSpec; deal: ErrandDeal; checks: ErrandFieldCheck[] | null; act: BodyProps['act']; mayEdit: boolean }) {
  // The peek belongs to ONE task: a new task, a swap or a restart starts in English again.
  const peekKey = `${s.session_id}:${s.round}:${s.data.deal ?? 0}`;
  const [hintFor, setHintFor] = useState<string | null>(null);
  const reveal = s.phase === 'reveal';
  const zh = hintFor === peekKey || reveal;
  const form = s.data.form ?? {};
  const mine = deal.fields.filter((f) => f.by === 'a');
  const theirs = errandFilled(deal, form, 'b');
  return (
    <div className="bk-caller">
      <div className="bk-card" data-testid="errand-card" data-lang={zh ? 'zh' : 'en'}>
        <div className="bk-card-head">
          <span className="bk-card-title">
            {spec.card_title.english}
            {zh && <span className="bk-card-sub" lang="zh">{spec.card_title.hanzi}</span>}
          </span>
          {!reveal && (
            <button type="button" className={`arr-toggle bk-hint${zh ? ' on' : ''}`} aria-pressed={zh} onClick={() => setHintFor(zh ? null : peekKey)} title="Peek at the Chinese" data-testid="errand-toggle-zh">
              💡 中文
            </button>
          )}
        </div>
        <ul className="bk-card-lines">
          {deal.card.map((l, i) => (
            <li key={i} className={lineClass(verdictOf(checks, l.field))} data-testid="errand-card-line" data-field={l.field}>
              <span className="bk-card-icon" aria-hidden="true">{l.icon}</span>
              <span className="bk-words">
                <span className="bk-card-en" data-testid="errand-card-en">{l.english}</span>
                {zh && <span className="bk-hz" lang="zh">{l.hanzi}</span>}
                {zh && l.pinyin && <span className="bk-py">{l.pinyin}</span>}
              </span>
            </li>
          ))}
        </ul>
        {!reveal && <p className="bk-card-foot">Anything else they ask — it’s up to you.</p>}
      </div>
      <form className="bk-form er-notes" data-testid="errand-notes" onSubmit={(e) => e.preventDefault()}>
        <h4 className="bk-h4">📝 Your notes — what you found out</h4>
        {mine.map((f) => (
          <FieldRow key={f.id} f={f} value={form[f.id] ?? ''} set={(v) => act({ type: 'errand_set', field: f.id, value: v })} mayEdit={mayEdit} side="a" zh={zh} py={zh} en verdict={verdictOf(checks, f.id)} />
        ))}
      </form>
      {s.phase === 'play' && (
        <p className="bk-progress" data-testid="errand-progress">
          <span className="act-dots" aria-hidden="true" />
          <span>{s.names[s.roles.b] ?? spec.role_names.b} has filled in {theirs.filled} / {theirs.total} · press ✓ Done when you’ve both finished</span>
        </p>
      )}
      <Phrases title="Useful sentences" words={spec.caller_phrases} testId="errand-caller-phrases" englishFirst zh={zh} />
    </div>
  );
}

// ------------------------------------------------------------------ the tutor (Chinese console)

function TutorSide({ s, spec, deal, checks, act, mayEdit }: { s: ActivitySession; spec: ErrandSpec; deal: ErrandDeal; checks: ErrandFieldCheck[] | null; act: BodyProps['act']; mayEdit: boolean }) {
  const [py, setPy] = useState(true);
  const [en, setEn] = useState(false);
  const form = s.data.form ?? {};
  const mine = deal.fields.filter((f) => f.by === 'b');
  const theirs = errandFilled(deal, form, 'a');
  return (
    <div className="bk-staff">
      <div className="bk-console-head">
        <span className="bk-ring" aria-hidden="true">{spec.venue === 'didi' ? '🚕' : '🛎'}</span>
        <span className="bk-console-title">
          <Words w={spec.console_title} py={py} en={en} inline />
        </span>
        <span className="bk-toggles">
          <button type="button" className={`arr-toggle${py ? ' on' : ''}`} aria-pressed={py} onClick={() => setPy(!py)} data-testid="errand-toggle-py">拼</button>
          <button type="button" className={`arr-toggle${en ? ' on' : ''}`} aria-pressed={en} onClick={() => setEn(!en)} data-testid="errand-toggle-en">EN</button>
        </span>
      </div>
      <div className="bk-console">
        <div className="bk-console-info">
          {deal.map && <ErrandMapView spec={spec} deal={deal} py={py} en={en} />}
          {deal.bill && <BillView deal={deal} form={form} py={py} en={en} />}
          {deal.console.map((sec, i) => (
            <div key={i} className="bk-notes er-section" data-testid="errand-console-section">
              <h4 className="bk-h4"><Words w={sec.title} py={py} en={en} inline /></h4>
              <ul>
                {sec.lines.map((l, j) => <ConsoleLine key={j} l={l} py={py} en={en} v={verdictOf(checks, l.field)} />)}
              </ul>
            </div>
          ))}
          <Phrases title="Phrasebook" words={spec.staff_phrases} testId="errand-staff-phrases" />
        </div>
        <form className="bk-form" data-testid="errand-form" onSubmit={(e) => e.preventDefault()}>
          <h4 className="bk-h4">填写 · what they tell you</h4>
          {mine.map((f) => (
            <FieldRow key={f.id} f={f} value={form[f.id] ?? ''} set={(v) => act({ type: 'errand_set', field: f.id, value: v })} mayEdit={mayEdit} side="b" zh py={py} en={en} verdict={verdictOf(checks, f.id)} />
          ))}
          {s.phase === 'play' && theirs.total > 0 && (
            <p className="bk-legend" data-testid="errand-their-progress">{s.names[s.roles.a] ?? spec.role_names.a}’s notes: {theirs.filled} / {theirs.total}</p>
          )}
        </form>
      </div>
    </div>
  );
}

function Words({ w, py, en, inline = false }: { w: ActivityWord; py: boolean; en: boolean; inline?: boolean }) {
  return (
    <span className={`bk-words${inline ? ' inline' : ''}`}>
      <span className="bk-hz" lang="zh">{w.hanzi}</span>
      {py && w.pinyin && <span className="bk-py">{w.pinyin}</span>}
      {en && w.english && <span className="bk-en">{w.english}</span>}
    </span>
  );
}

function ConsoleLine({ l, py, en, v }: { l: ErrandLine; py: boolean; en: boolean; v?: string }) {
  return (
    <li className={`er-line ${lineClass(v)}`} data-testid="errand-console-line" data-field={l.field}>
      <span className="bk-card-icon" aria-hidden="true">{l.icon}</span>
      <span className="bk-words">
        <span className="bk-hz" lang="zh">{l.hanzi}</span>
        {py && l.pinyin && <span className="bk-py">{l.pinyin}</span>}
        {en && l.english && <span className="bk-en">{l.english}</span>}
      </span>
    </li>
  );
}

/** didi: the place from above — its gates, where the app put the pin, the car, where a car can't stop. */
function ErrandMapView({ spec, deal, py, en }: { spec: ErrandSpec; deal: ErrandDeal; py: boolean; en: boolean }) {
  const m = deal.map!;
  const place = (spec.pickups ?? []).find((p) => p.id === m.place);
  if (!place) return null;
  // Labels sit inside the map, on the side of the spot that faces the middle.
  const anchor = (x: number) => (x < 30 ? 'start' : x > 70 ? 'end' : 'middle');
  const dy = (y: number) => (y < 30 ? 9 : y > 70 ? -6 : 1);
  return (
    <div className="bk-cal-wrap er-map-wrap">
      <h4 className="bk-h4">地图 · Map</h4>
      <svg className="er-map" viewBox="0 0 100 100" role="img" aria-label={`Map of ${place.name.english}`} data-testid="errand-map">
        <rect x="0" y="0" width="100" height="100" rx="4" className="er-map-road" />
        <rect x="16" y="16" width="68" height="68" rx="3" className="er-map-block" />
        <text x="50" y="47" textAnchor="middle" className="er-map-place">{place.name.hanzi}</text>
        {py && <text x="50" y="54" textAnchor="middle" className="er-map-sub">{place.name.pinyin}</text>}
        {en && <text x="50" y={py ? 60 : 54} textAnchor="middle" className="er-map-sub">{place.name.english}</text>}
        {place.spots.map((sp) => {
          const pin = sp.id === m.pin;
          const car = sp.id === m.car;
          // 🅿️ only when the console names it (no stopping at the pin) — otherwise it would give the answer away.
          const meet = m.meet === sp.id && m.meet !== m.pin && !car && !place.spots.find((x) => x.id === m.pin)?.stop;
          return (
            <g key={sp.id} data-testid="errand-map-spot" data-spot={sp.id} data-pin={pin ? '1' : '0'} data-car={car ? '1' : '0'} data-stop={sp.stop ? '1' : '0'}>
              <circle cx={sp.x} cy={sp.y} r="3.2" className={`er-map-dot${sp.stop ? '' : ' nostop'}`} />
              <text x={sp.x} y={sp.y + dy(sp.y)} textAnchor={anchor(sp.x)} className="er-map-label">
                {sp.name.hanzi}{sp.stop ? '' : ' 🚫'}{meet ? ' 🅿️' : ''}
              </text>
              {pin && <text x={sp.x} y={sp.y > 70 ? sp.y + 7.5 : sp.y - 3.5} textAnchor="middle" className="er-map-emoji">📍</text>}
              {car && <text x={sp.x + (sp.x > 50 ? -7 : 7)} y={sp.y + 2} textAnchor="middle" className="er-map-emoji">🚗</text>}
            </g>
          );
        })}
      </svg>
      <p className="bk-legend">📍 where the app says the passenger is · 🚗 your car · 🚫 no stopping{m.car === '' ? ' · you’re a few minutes away' : ''}</p>
    </div>
  );
}

/** hotel: the bill — its lines (struck through when taken off), the minibar ticked in the form, the live total. */
function BillView({ deal, form, py, en }: { deal: ErrandDeal; form: Record<string, string>; py: boolean; en: boolean }) {
  const b = deal.bill!;
  const removed = b.remove ? (form[b.remove] ?? '').split(',') : [];
  const addField = b.add ? deal.fields.find((f) => f.id === b.add) : undefined;
  const added = b.add ? (form[b.add] ?? '').split(',') : [];
  const extras = (addField?.options ?? []).filter((o) => added.includes(o.id));
  return (
    <div className="bk-cal-wrap er-bill" data-testid="errand-bill">
      <h4 className="bk-h4">账单 · Bill</h4>
      <table className="er-bill-table">
        <tbody>
          {b.lines.map((l) => (
            <tr key={l.id} className={removed.includes(l.id) ? 'off' : ''} data-testid="errand-bill-line" data-line={l.id}>
              <td><Words w={l.item} py={py} en={en} /></td>
              <td className="er-amt">¥{l.amount}</td>
            </tr>
          ))}
          {extras.map((o) => (
            <tr key={`add:${o.id}`} data-testid="errand-bill-line" data-line={`add:${o.id}`}>
              <td><Words w={{ hanzi: `迷你吧：${o.hanzi}`, pinyin: `mínǐbā: ${o.pinyin}`, english: `Minibar: ${o.english}` }} py={py} en={en} /></td>
              <td className="er-amt">¥{o.price ?? 0}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">一共 <span className="bk-en">Total</span></th>
            <td className="er-amt er-total" data-testid="errand-bill-total">¥{errandTotal(deal, form)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ a form field (either side)

function FieldRow({ f, value, set, mayEdit, side, zh, py, en, verdict }: {
  f: ErrandField;
  value: string;
  set: (v: string) => void;
  mayEdit: boolean;
  /** a = the student's notes (English first), b = the console's form (Chinese first). */
  side: ActivityRole;
  zh: boolean;
  py: boolean;
  en: boolean;
  verdict?: string;
}) {
  const label = side === 'a'
    ? <span className="bk-words inline"><span>{f.label.english}</span>{zh && <span className="bk-py" lang="zh"> {f.label.hanzi}</span>}</span>
    : <Words w={f.label} py={py} en={en} inline />;
  const optionLabel = (o: ActivityWord) => (side === 'a'
    ? <>{o.english}{zh && <span className="bk-chip-sub" lang="zh">{o.hanzi}</span>}</>
    : <><span lang="zh">{o.hanzi}</span>{py && o.pinyin && <span className="bk-chip-sub">{o.pinyin}</span>}{en && o.english && <span className="bk-chip-sub">{o.english}</span>}</>);
  let body: React.ReactNode;
  if (f.type === 'choice') {
    body = (
      <div className="bk-chips">
        {f.options.map((o) => (
          <button key={o.id} type="button" className={`bk-chip opt${value === o.id ? ' on' : ''}`} aria-pressed={value === o.id} disabled={!mayEdit} onClick={() => set(value === o.id ? '' : o.id)} data-testid="errand-chip" data-value={o.id}>
            {optionLabel(o)}
          </button>
        ))}
      </div>
    );
  } else if (f.type === 'multi') {
    const on = value ? value.split(',') : [];
    const toggle = (id: string) => {
      const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
      set(f.options.map((o) => o.id).filter((x) => next.includes(x)).join(','));
    };
    body = (
      <div className="bk-chips">
        {f.options.map((o) => (
          <button key={o.id} type="button" className={`bk-chip opt${on.includes(o.id) ? ' on' : ''}`} aria-pressed={on.includes(o.id)} disabled={!mayEdit} onClick={() => toggle(o.id)} data-testid="errand-chip" data-value={o.id}>
            {on.includes(o.id) ? '✓ ' : ''}{optionLabel(o)}
          </button>
        ))}
      </div>
    );
  } else {
    body = <TypedField f={f} value={value} set={set} mayEdit={mayEdit} />;
  }
  return (
    // data-want: the right answer in the form's encoding (the E2E fills the forms from it, like the booking card's data-want).
    <div className={`bk-row${verdict ? ` ${verdict === 'right' ? 'right' : 'wrong'}` : ''}`} data-testid="errand-field" data-field={f.id} data-by={f.by} data-type={f.type} data-want={f.want} data-filled={value !== '' ? '1' : '0'}>
      <div className="bk-row-label">{label}</div>
      {body}
    </div>
  );
}

/** Digits / a plate / a surname: typed, sent to the room after a short pause; the room's value wins while not typing. */
function TypedField({ f, value, set, mayEdit }: { f: ErrandField; value: string; set: (v: string) => void; mayEdit: boolean }) {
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
    if (v !== value) set(v);
  };
  const digits = f.type === 'digits';
  return (
    <input
      className="bk-input"
      type={digits ? 'tel' : 'text'}
      inputMode={digits ? 'numeric' : 'text'}
      lang={f.type === 'surname' ? 'zh' : undefined}
      autoCapitalize={f.type === 'plate' ? 'characters' : 'off'}
      autoComplete="off"
      maxLength={20}
      placeholder={f.type === 'plate' ? 'A D7352' : f.type === 'surname' ? '王' : ''}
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
      data-testid={`errand-input-${f.id}`}
    />
  );
}

// ------------------------------------------------------------------ the check

function ErrandCheck({ spec, deal, checks }: { spec: ErrandSpec; deal: ErrandDeal; checks: ErrandFieldCheck[] }) {
  const right = checks.filter((c) => c.verdict === 'right').length;
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    try {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      /* an old browser without options — the check is still there */
    }
  }, []);
  const groups: [ActivityRole, string][] = [['b', `What the ${spec.role_names.b.toLowerCase()} got`], ['a', `What the ${spec.role_names.a.toLowerCase()} found out`]];
  return (
    <div className="bk-check" ref={ref} data-testid="errand-check">
      <p className={`act-verdict ${right === checks.length ? 'right' : 'wrong'}`} data-testid="errand-score">
        {right === checks.length ? '🎉 ' : ''}{right} / {checks.length} right
      </p>
      {groups.map(([by, title]) => {
        const rows = checks.filter((c) => c.by === by);
        if (!rows.length) return null;
        return (
          <div key={by} className="er-check-group">
            <h4 className="bk-h4">{title}</h4>
            <ul className="bk-check-list">
              {rows.map((c) => {
                const f = deal.fields.find((x) => x.id === c.field);
                return (
                  <li key={c.field} className={c.verdict === 'right' ? 'right' : 'wrong'} data-testid="errand-check-row" data-field={c.field} data-by={c.by} data-verdict={c.verdict}>
                    <span className="bk-check-mark" aria-hidden="true">{c.verdict === 'right' ? '✓' : '✗'}</span>
                    <span className="bk-check-label">
                      <span lang="zh">{f?.label.hanzi ?? c.field}</span>
                      <span className="bk-py">{f?.label.pinyin}</span>
                      <span className="bk-en">{f?.label.english}</span>
                    </span>
                    <span className="bk-check-vals">
                      <span><span className="bk-check-k">Right</span> <span lang="zh">{c.asked}</span>{f && f.type === 'choice' && <span className="bk-en"> {f.options.find((o) => o.id === f.want)?.english}</span>}</span>
                      <span><span className="bk-check-k">Got</span> <span lang="zh">{c.got}</span></span>
                      {c.verdict !== 'right' && <span className="bk-check-why">{ERRAND_REASON[c.verdict]}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
