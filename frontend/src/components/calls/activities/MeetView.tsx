/**
 * 📍 Let's meet (约个时间见面) — docs/VIDEO_CALLS.md "In-call activities → Let's meet".
 *
 * The INVITER (a) sees a plan card — what to do, which day, what time, where, where exactly to meet (and something to
 * bring) — in English by default (EN / 中文 switch) and makes the plan in Chinese. The FRIEND (b) sees their diary for the
 * week (busy slots that can clash with the first suggestion), the places they know with their meeting spots, a
 * phrasebook and the form they write the plan in; then ✓ Confirm. Both then see the check field by field. A solo test
 * call shows both sides at once.
 *
 * Everything is dealt from the session (`meetDeal`) — nothing secret travels. The pieces are Book by phone's (the card,
 * the chips, the phrase lists, the check list), and the view sits in its own error boundary, so a bad session can only
 * blank this part of the tile, never the call.
 */

import { useEffect, useMemo, useRef } from 'react';
import {
  MEET_FIELD_LABEL,
  MEET_FIRST_HOUR,
  MEET_LAST_HOUR,
  MEET_MINUTES,
  MEET_REASON,
  MEET_SHORT_WEEKDAYS,
  mayAct,
  meetChecks,
  meetDayShort,
  meetDeal,
  meetFilled,
  meetFormBusy,
  meetPlace,
  meetSolution,
  meetSpotPlace,
  meetThing,
  meetValueText,
  type ActivitySession,
  type MeetDeal,
  type MeetField,
  type MeetFieldCheck,
  type MeetSpec,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { CardLangToggle, Say, useCardLanguage, type CardShow } from '../../../hooks/useCardLanguage';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';
import { CheckList, Phrases, Words, useGloss } from './BookingView';

const FIELD_ICON: Record<MeetField, string> = { day: '📅', time: '🕒', place: '📍', spot: '🚩', bring: '🎒' };

export function MeetView(p: BodyProps & { spec: MeetSpec }) {
  return (
    <TileErrorBoundary name="Let's meet">
      <MeetInner {...p} />
    </TileErrorBoundary>
  );
}

function MeetInner({ session: s, me, role, act, can, spec }: BodyProps & { spec: MeetSpec }) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const reveal = s.phase === 'reveal';
  const deal = useMemo(() => meetDeal(spec, s.session_id, s.round, s.data.deal ?? 0), [spec, s.session_id, s.round, s.data.deal]);
  const checks = useMemo(() => (reveal ? meetChecks(spec, deal, s.data.form) : null), [reveal, spec, deal, s.data.form]);
  const level = spec.levels[s.round];
  const result = s.results.find((r) => r.round === s.round);

  // Track my own Confirm once the room has scored it (one event, from the device that pressed it).
  const confirmed = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (!reveal || confirmed.current !== key || !result || !checks) return;
    confirmed.current = null;
    const solved = deal.clash && checks.filter((c) => (c.field === 'day' || c.field === 'time') && c.verdict === 'right').length === 2;
    track('call.meet_confirm', { round: s.round, right: result.items_right ?? 0, total: result.items_total ?? 0, clash: deal.clash, solved, role: solo ? 'solo' : 'friend' });
  }, [reveal, result, checks, deal.clash, s.session_id, s.round, solo]);
  const confirm = () => {
    confirmed.current = `${s.session_id}:${s.round}`;
    act({ type: 'reveal' });
  };

  const inviter = <InviterSide s={s} spec={spec} deal={deal} checks={checks} />;
  const friend = <FriendSide s={s} spec={spec} deal={deal} checks={checks} act={act} mayEdit={s.phase === 'play' && mayAct(s, me, 'booking_set')} />;
  const last = s.round + 1 >= spec.levels.length;
  const right = checks?.filter((c) => c.verdict === 'right').length ?? 0;
  return (
    <div className="bk mt" data-testid="meet-view" data-view={solo ? 'solo' : role === 'a' ? 'inviter' : 'friend'} data-round={s.round} data-pattern={deal.pattern} data-clash={deal.clash ? '1' : '0'}>
      <p className="bk-round">
        📍 Level {s.round + 1} of {spec.levels.length} · {(solo || role === 'b' || reveal) && <span lang="zh">{level?.title.hanzi} </span>}{level?.title.english}
      </p>
      {solo ? (
        <div className="bk-solo">
          <section className="bk-side" data-testid="meet-solo-inviter"><h3 className="arr-h">🙋 Inviter</h3>{inviter}</section>
          <section className="bk-side" data-testid="meet-solo-friend"><h3 className="arr-h">📅 Friend</h3>{friend}</section>
        </div>
      ) : role === 'a' ? inviter : friend}
      {reveal && checks && (
        <CheckList
          prefix="meet"
          score={`${right === checks.length ? '🎉 ' : ''}${right} / ${checks.length} agreed right`}
          allRight={right === checks.length}
          rows={checks.map((c) => ({
            field: c.field,
            verdict: c.verdict,
            label: MEET_FIELD_LABEL[c.field],
            first: ['It works', c.asked],
            second: ['Agreed', c.agreed],
            why: c.verdict === 'right' ? undefined : MEET_REASON[c.verdict],
          }))}
        />
      )}
      <div className="act-actions">
        {can({ type: 'reveal' }) && (
          <button type="button" className="act-primary" onClick={confirm} data-testid="meet-confirm">✓ Confirm the plan — 就这么定了</button>
        )}
        {reveal && can({ type: 'next' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next level ▸'}
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the inviter

/** The card's icon for a line: the plan's / place's / thing's own emoji, else the field's. */
function lineIcon(spec: MeetSpec, deal: MeetDeal, field: string): string {
  if (field === 'plan') return spec.plans.find((p) => p.id === deal.plan)?.emoji ?? '🎉';
  if (field === 'place') return meetPlace(spec, deal.place)?.emoji ?? '📍';
  if (field === 'bring') return meetThing(spec, deal.thing)?.emoji ?? '🎒';
  return FIELD_ICON[field as MeetField] ?? '•';
}

/**
 * The inviter's plan card: EN by default — English only, he says it in Chinese himself; 中文 shows hanzi + pinyin. After
 * Confirm every line shows both (the answer key) and the asked fields turn green / red.
 */
function InviterSide({ s, spec, deal, checks }: { s: ActivitySession; spec: MeetSpec; deal: MeetDeal; checks: MeetFieldCheck[] | null }) {
  const [lang, setLang] = useCardLanguage('a');
  const reveal = s.phase === 'reveal';
  const show: CardShow = reveal ? 'both' : lang;
  const filled = meetFilled(deal, s.data.form);
  const verdict = (field: string) => checks?.find((c) => c.field === field)?.verdict;
  return (
    <div className="bk-caller">
      <div className="bk-card mt-card" data-testid="meet-card" data-lang={show} data-solution={JSON.stringify(meetSolution(deal))} data-first={deal.combos[0] ? `${deal.combos[0].day}@${deal.combos[0].times[0]}` : ''}>
        <div className="bk-card-head">
          <span className="bk-card-title">
            {show !== 'zh' && <>Invite your friend out — in Chinese</>}
            {show !== 'en' && <span className="bk-card-sub" lang="zh">约朋友出去玩 · yuē péngyou chūqù wán</span>}
          </span>
          {!reveal && <CardLangToggle lang={lang} set={setLang} testId="meet-lang" />}
        </div>
        {/* data-solution / data-first: a right plan and the first suggestion, in the form's encoding (the E2E fills the form from them). */}
        <ul className="bk-card-lines">
          {deal.card.map((l, i) => {
            const v = verdict(l.field);
            return (
              <li key={i} className={v ? (v === 'right' ? 'right' : 'wrong') : ''} data-testid="meet-card-line" data-field={l.field}>
                <span className="bk-card-icon" aria-hidden="true">{lineIcon(spec, deal, l.field)}</span>
                <Say w={l} show={show} />
              </li>
            );
          })}
        </ul>
        {!reveal && <p className="bk-card-foot">If your friend is busy, find another time on your card.</p>}
      </div>
      {s.phase === 'play' && (
        <p className="bk-progress" data-testid="meet-progress">
          <span className="act-dots" aria-hidden="true" />
          <span>Your friend is writing the plan down · {filled.filled} / {filled.total} — they press ✓ Confirm when it’s settled</span>
        </p>
      )}
      <Phrases title="Useful sentences" words={spec.inviter_phrases} testId="meet-inviter-phrases" show={show} />
    </div>
  );
}

// ------------------------------------------------------------------ the friend

function FriendSide({ s, spec, deal, checks, act, mayEdit }: {
  s: ActivitySession;
  spec: MeetSpec;
  deal: MeetDeal;
  checks: MeetFieldCheck[] | null;
  act: BodyProps['act'];
  mayEdit: boolean;
}) {
  const g = useGloss(s.phase === 'reveal');
  const form = s.data.form ?? {};
  const set = (field: MeetField, value: string) => act({ type: 'booking_set', field, value });
  const verdict = (field: string) => checks?.find((c) => c.field === field)?.verdict;
  return (
    <div className="bk-staff">
      <div className="bk-console-head mt-head">
        <span className="bk-ring" aria-hidden="true">💬</span>
        <span className="bk-console-title">
          <span className="bk-hz" lang="zh">朋友约你</span>{g.py && <span className="bk-py"> péngyou yuē nǐ</span>} <span className="bk-incoming">· your friend wants to meet up</span>
        </span>
        {g.toggles}
      </div>
      <div className="bk-console">
        <div className="bk-console-info">
          <Diary spec={spec} deal={deal} form={form} set={set} mayEdit={mayEdit} py={g.py} en={g.en} />
          <Phrases title="Phrasebook" words={spec.friend_phrases} testId="meet-friend-phrases" show={g.show} />
        </div>
        <form className="bk-form" data-testid="meet-form" onSubmit={(e) => e.preventDefault()}>
          <h4 className="bk-h4">The plan 约定</h4>
          {deal.fields.map((f) => (
            <FormRow key={f} field={f} spec={spec} deal={deal} form={form} set={set} mayEdit={mayEdit} py={g.py} en={g.en} verdict={verdict(f)} />
          ))}
        </form>
      </div>
    </div>
  );
}

/** The friend's diary: a row per day ("本周" / "下周" when it runs into next week), busy slots with what they are. */
function Diary({ spec, deal, form, set, mayEdit, py, en }: { spec: MeetSpec; deal: MeetDeal; form: Record<string, string>; set: (f: MeetField, v: string) => void; mayEdit: boolean; py: boolean; en: boolean }) {
  const twoWeeks = deal.days.some((d) => d.week === 1);
  const day = form.day !== undefined ? Number(form.day) : -1;
  return (
    <div className="bk-cal-wrap mt-diary" data-testid="meet-diary">
      <h4 className="bk-h4">My diary 我的日程</h4>
      <ul className="mt-days">
        {deal.days.map((d) => {
          const busy = deal.busy.filter((b) => b.day === d.offset);
          const head = twoWeeks && (d.offset === 0 || (d.week === 1 && deal.days[d.offset - 1]?.week === 0)) ? (d.week === 0 ? '本周 · this week' : '下周 · next week') : null;
          return (
            <li key={d.offset} className="mt-day-wrap">
              {head && <span className="mt-week" lang="zh">{head}</span>}
              <button
                type="button"
                className={`mt-day${day === d.offset ? ' sel' : ''}${d.offset === 0 ? ' today' : ''}`}
                disabled={!mayEdit || d.offset === 0}
                onClick={() => set('day', day === d.offset ? '' : String(d.offset))}
                data-testid="meet-diary-day"
                data-day={d.offset}
                data-busy={busy.length}
              >
                <span className="mt-day-label">
                  <span className="mt-day-wd" lang="zh">{d.offset === 0 ? '今天' : MEET_SHORT_WEEKDAYS[d.weekday - 1]}</span>
                  <span className="mt-day-date">{d.month}/{d.day}</span>
                </span>
                <span className="mt-day-busy">
                  {busy.length === 0 ? <span className="mt-free">free 空</span> : busy.map((b, i) => {
                    const what = spec.busy[b.what];
                    return (
                      <span key={i} className="mt-busy" data-testid="meet-busy" data-from={b.from} data-to={b.to}>
                        <span className="mt-busy-time">{b.from}–{b.to}</span> <span lang="zh">{what?.hanzi}</span>
                        {py && what?.pinyin && <span className="bk-py"> {what.pinyin}</span>}
                        {en && what?.english && <span className="bk-en"> {what.english}</span>}
                      </span>
                    );
                  })}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const HOURS = Array.from({ length: MEET_LAST_HOUR - MEET_FIRST_HOUR + 1 }, (_, i) => MEET_FIRST_HOUR + i);
const pad = (n: number) => String(n).padStart(2, '0');

function FormRow({ field, spec, deal, form, set, mayEdit, py, en, verdict }: {
  field: MeetField;
  spec: MeetSpec;
  deal: MeetDeal;
  form: Record<string, string>;
  set: (f: MeetField, v: string) => void;
  mayEdit: boolean;
  py: boolean;
  en: boolean;
  verdict?: string;
}) {
  const value = form[field] ?? '';
  const choose = (v: string) => set(field, value === v ? '' : v);
  let body: React.ReactNode = null;
  switch (field) {
    case 'day':
      body = (
        <div className="bk-chips">
          {deal.days.filter((d) => d.offset > 0).map((d) => (
            <button key={d.offset} type="button" className={`bk-chip day${value === String(d.offset) ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(String(d.offset))} data-testid="meet-chip" data-field="day" data-value={d.offset}>
              <span lang="zh">{MEET_SHORT_WEEKDAYS[d.weekday - 1]}</span>
              <span className="bk-chip-sub">{d.month}/{d.day}</span>
            </button>
          ))}
        </div>
      );
      break;
    case 'time': {
      const [hh, mm] = value ? value.split(':').map(Number) : [-1, -1];
      body = (
        <div className="mt-time">
          <div className="bk-chips" role="group" aria-label="Hour">
            {HOURS.map((h) => (
              <button key={h} type="button" className={`bk-chip bk-num${hh === h ? ' on' : ''}`} disabled={!mayEdit} onClick={() => set('time', hh === h ? '' : `${pad(h)}:${pad(mm >= 0 ? mm : 0)}`)} data-testid="meet-hour" data-value={h}>
                {h}点
              </button>
            ))}
          </div>
          <div className="bk-chips" role="group" aria-label="Minutes">
            {MEET_MINUTES.map((m) => (
              <button key={m} type="button" className={`bk-chip bk-num${mm === m ? ' on' : ''}`} disabled={!mayEdit || hh < 0} onClick={() => set('time', `${pad(hh)}:${pad(m)}`)} data-testid="meet-minute" data-value={m}>
                :{pad(m)}{m === 15 ? ' 一刻' : m === 30 ? ' 半' : ''}
              </button>
            ))}
          </div>
        </div>
      );
      break;
    }
    case 'place':
      body = (
        <div className="bk-chips mt-places">
          {deal.places.map((id) => {
            const p = meetPlace(spec, id);
            if (!p) return null;
            return (
              <button
                key={id}
                type="button"
                className={`bk-chip opt mt-place${value === id ? ' on' : ''}`}
                disabled={!mayEdit}
                onClick={() => {
                  // A spot at another place goes with the old place.
                  if (form.spot && meetSpotPlace(spec, form.spot)?.id !== id) set('spot', '');
                  choose(id);
                }}
                data-testid="meet-chip"
                data-field="place"
                data-value={id}
              >
                <span lang="zh">{p.emoji} {p.hanzi}</span>
                {py && <span className="bk-chip-sub">{p.pinyin}</span>}
                {en && <span className="bk-chip-sub">{p.english}</span>}
                <span className="bk-chip-sub mt-spots" lang="zh">{p.spots.map((x) => x.hanzi).join(' · ')}</span>
              </button>
            );
          })}
        </div>
      );
      break;
    case 'spot': {
      const p = meetPlace(spec, form.place ?? '');
      body = p ? (
        <div className="bk-chips">
          {p.spots.map((x) => (
            <button key={x.id} type="button" className={`bk-chip opt${value === x.id ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(x.id)} data-testid="meet-chip" data-field="spot" data-value={x.id}>
              <span lang="zh">{x.hanzi}</span>
              {py && <span className="bk-chip-sub">{x.pinyin}</span>}
              {en && <span className="bk-chip-sub">{x.english}</span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-hint">Pick the place first — then where there.</p>
      );
      break;
    }
    case 'bring':
      body = (
        <div className="bk-chips">
          {spec.things.map((t) => (
            <button key={t.id} type="button" className={`bk-chip opt${value === t.id ? ' on' : ''}`} disabled={!mayEdit} onClick={() => choose(t.id)} data-testid="meet-chip" data-field="bring" data-value={t.id}>
              <span lang="zh">{t.emoji} {t.hanzi}</span>
              {py && <span className="bk-chip-sub">{t.pinyin}</span>}
              {en && <span className="bk-chip-sub">{t.english}</span>}
            </button>
          ))}
        </div>
      );
      break;
  }
  const busy = field === 'time' ? meetFormBusy(deal, form) : null;
  const shown = value === '' ? '' : field === 'day' ? meetDayShort(deal.days[Number(value)] ?? deal.days[0]) : meetValueText(spec, deal, field, value);
  return (
    <div className={`bk-row${verdict ? ` ${verdict === 'right' ? 'right' : 'wrong'}` : ''}`} data-testid="meet-field" data-field={field} data-filled={value !== '' ? '1' : '0'}>
      <div className="bk-row-label">
        <span aria-hidden="true">{FIELD_ICON[field]}</span> <Words w={MEET_FIELD_LABEL[field]} py={py} en={en} className="inline" />
        {shown && <span className="bk-row-value" lang="zh">{shown}</span>}
        {busy && (
          <span className="bk-form-warn" role="status" data-testid="meet-busy-warning">
            ⚠ 我那时候有事 — {spec.busy[busy.what]?.hanzi} {busy.from}–{busy.to}
          </span>
        )}
      </div>
      {body}
    </div>
  );
}
