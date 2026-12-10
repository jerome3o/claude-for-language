/**
 * 🎬 Scenario games — docs/VIDEO_CALLS.md "In-call activities → Scenario games".
 *
 * The STUDENT (a) sees his secret card and his form (what he finds out); the TUTOR (b) her secret console and
 * her form (what he tells her). Each side has an EN / 中文 switch (useScenarioLang): the student starts in EN —
 * English ONLY, no hanzi, no pinyin, no peek — the tutor in 中文. ✓ Check (either) marks every field on both
 * screens with stars; then both sides' lines and every field show in Chinese + pinyin + English: the answer key.
 * A solo test call shows both sides.
 *
 * Everything is dealt from the session (`scenarioDealOf`) — nothing secret travels. The view sits in its own
 * error boundary, so a bad session can only blank this part of the tile, never the call.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SCENARIO_REASON,
  mayAct,
  normTime,
  scenarioChecks,
  scenarioDealOf,
  scenarioFilled,
  starsFor,
  type ActivityRole,
  type ActivitySession,
  type ActivityWord,
  type ScenarioField,
  type ScenarioFieldCheck,
  type ScenarioLine,
  type ScenarioRound,
  type ScenarioSpec,
} from '@shared/call-activities';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';
import { useScenarioLang, type GameLang } from './useScenarioLang';

/** How long typing waits before it goes to the room (one action per pause, not per key). */
const TYPE_DEBOUNCE_MS = 300;

export function ScenarioView(p: BodyProps & { spec: ScenarioSpec }) {
  return (
    <TileErrorBoundary name="Scenario">
      <ScenarioInner {...p} />
    </TileErrorBoundary>
  );
}

/** ★★☆ */
export function Stars({ n, big = false }: { n: number; big?: boolean }) {
  const k = Math.max(0, Math.min(3, n));
  return (
    <span className={`sc-stars${big ? ' big' : ''}`} aria-label={`${k} of 3 stars`} data-testid="scenario-stars" data-stars={k}>
      {'★'.repeat(k)}<span className="sc-stars-off">{'☆'.repeat(3 - k)}</span>
    </span>
  );
}

function ScenarioInner({ session: s, me, role, act, can, spec }: BodyProps & { spec: ScenarioSpec }) {
  const solo = s.roles.a === s.roles.b && s.roles.a === me;
  const reveal = s.phase === 'reveal';
  const deal = useMemo(() => scenarioDealOf(s), [s]);
  const checks = useMemo(() => (reveal && deal ? scenarioChecks(deal.round, s.data.form) : null), [reveal, deal, s.data.form]);
  const [myLang] = useScenarioLang(role);
  if (!deal) return <p className="act-muted">This game has no rounds.</p>;
  const round = deal.round;
  const mayEdit = (by: ActivityRole) => s.phase === 'play' && mayAct(s, me, 'scenario_set') && s.roles[by] === me;
  const side = (r: ActivityRole) => <Side s={s} spec={spec} round={round} side={r} checks={checks} act={act} mayEdit={mayEdit(r)} />;
  const last = s.round + 1 >= spec.rounds.length;
  const titleLang: GameLang | 'both' = solo || reveal ? 'both' : myLang;
  return (
    <div className="bk sc" data-testid="scenario-view" data-view={solo ? 'solo' : role === 'a' ? 'student' : 'tutor'} data-round={s.round} data-variant={round.id}>
      <p className="bk-round" data-testid="scenario-round-title">
        {spec.emoji} Round {s.round + 1} of {spec.rounds.length} · <W w={round.title} lang={titleLang} inline />
      </p>
      {solo ? (
        <div className="bk-solo sc-solo">
          <section className="bk-side" data-testid="scenario-solo-student">{side('a')}</section>
          <section className="bk-side" data-testid="scenario-solo-tutor">{side('b')}</section>
        </div>
      ) : side(role)}
      {reveal && checks && <ScenarioCheck s={s} spec={spec} round={round} checks={checks} />}
      <div className="act-actions">
        {can({ type: 'reveal' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'reveal' })} data-testid="scenario-check-btn">✓ Check</button>
        )}
        {reveal && can({ type: 'next' }) && (
          <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">
            {last ? 'Finish ▸' : 'Next round ▸'}
          </button>
        )}
      </div>
    </div>
  );
}

/** A word in one language: EN = English only; 中文 = hanzi with pinyin under; both = all three. */
function W({ w, lang, inline = false }: { w: ActivityWord; lang: GameLang | 'both'; inline?: boolean }) {
  if (lang === 'en') return <span className={`bk-words${inline ? ' inline' : ''}`} data-lang="en"><span className="sc-en-main">{w.english}</span></span>;
  return (
    <span className={`bk-words${inline ? ' inline' : ''}`} data-lang={lang}>
      <span className="bk-hz" lang="zh">{w.hanzi}</span>
      {w.pinyin && <span className="bk-py">{w.pinyin}</span>}
      {lang === 'both' && w.english && <span className="bk-en">{w.english}</span>}
    </span>
  );
}

function LangSwitch({ lang, set, dark = false }: { lang: GameLang; set: (l: GameLang) => void; dark?: boolean }) {
  return (
    <span className={`sc-lang${dark ? ' dark' : ''}`} role="radiogroup" aria-label="Card language">
      {(['en', 'zh'] as GameLang[]).map((l) => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} className={`arr-toggle${lang === l ? ' on' : ''}`} onClick={() => set(l)} data-testid={`scenario-lang-${l}`}>
          {l === 'en' ? 'EN' : '中文'}
        </button>
      ))}
    </span>
  );
}

// ------------------------------------------------------------------ one side (card or console + form)

function Side({ s, spec, round, side, checks, act, mayEdit }: {
  s: ActivitySession;
  spec: ScenarioSpec;
  round: ScenarioRound;
  side: ActivityRole;
  checks: ScenarioFieldCheck[] | null;
  act: BodyProps['act'];
  mayEdit: boolean;
}) {
  const [lang, setLang] = useScenarioLang(side);
  const reveal = s.phase === 'reveal';
  const shown: GameLang | 'both' = reveal ? 'both' : lang;
  const form = s.data.form ?? {};
  const mine = round.fields.filter((f) => f.by === side);
  const other: ActivityRole = side === 'a' ? 'b' : 'a';
  const theirs = scenarioFilled(round, form, other);
  const lines = side === 'a' ? round.card : round.console;
  const student = side === 'a';
  return (
    <div className={student ? 'bk-caller sc-side' : 'bk-staff sc-side'} data-testid={`scenario-side-${side}`} data-lang={shown}>
      <div className={student ? 'bk-card sc-card' : 'bk-notes sc-console'} data-testid={student ? 'scenario-card' : 'scenario-console'}>
        <div className={student ? 'bk-card-head' : 'bk-console-head sc-console-head'}>
          <span className={student ? 'bk-card-title' : 'bk-console-title'}>
            <span className="sc-role">{student ? '🙋' : '🗂'} <W w={spec.roles[side]} lang={shown} inline /></span>
            <span className="sc-setup"><W w={spec.setup[side]} lang={shown} /></span>
          </span>
          {!reveal && <LangSwitch lang={lang} set={setLang} dark={!student} />}
        </div>
        <ul className="bk-card-lines sc-lines">
          {lines.map((l, i) => <Line key={i} l={l} lang={shown} />)}
        </ul>
      </div>
      <form className={`bk-form${student ? ' er-notes' : ''}`} data-testid={`scenario-form-${side}`} onSubmit={(e) => e.preventDefault()}>
        <h4 className="bk-h4">{student ? '📝 Your notes — what you find out' : '📝 填写 · what they tell you'}</h4>
        {mine.map((f) => (
          <FieldRow key={f.id} f={f} value={form[f.id] ?? ''} set={(v) => act({ type: 'scenario_set', field: f.id, value: v })} mayEdit={mayEdit} lang={shown} verdict={checks?.find((c) => c.field === f.id)?.verdict} />
        ))}
      </form>
      {s.phase === 'play' && theirs.total > 0 && (
        <p className="bk-progress" data-testid={`scenario-progress-${side}`}>
          <span className="act-dots" aria-hidden="true" />
          <span>{s.names[s.roles[other]] ?? spec.role_names[other]} has filled in {theirs.filled} / {theirs.total} · press ✓ Check when you’ve both finished</span>
        </p>
      )}
      <Phrases words={spec.phrases[side]} lang={shown} testId={`scenario-phrases-${side}`} />
    </div>
  );
}

function Line({ l, lang }: { l: ScenarioLine; lang: GameLang | 'both' }) {
  return (
    <li data-testid="scenario-line">
      <span className="bk-card-icon" aria-hidden="true">{l.icon ?? '•'}</span>
      <W w={l} lang={lang} />
    </li>
  );
}

function Phrases({ words, lang, testId }: { words: ActivityWord[]; lang: GameLang | 'both'; testId: string }) {
  if (!words.length) return null;
  return (
    <details className="arr-words bk-phrases" data-testid={testId} data-lang={lang}>
      <summary>💬 Useful sentences</summary>
      <ul>
        {words.map((w, i) => (
          <li key={i} className="now">
            {lang === 'en' ? <span className="arr-word-en bk-phrase-en">{w.english}</span> : (
              <>
                <span className="arr-word-hanzi" lang="zh">{w.hanzi}</span>
                <span className="arr-word-py">{w.pinyin}</span>
                {lang === 'both' && <span className="arr-word-en">{w.english}</span>}
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

// ------------------------------------------------------------------ a form field

function FieldRow({ f, value, set, mayEdit, lang, verdict }: {
  f: ScenarioField;
  value: string;
  set: (v: string) => void;
  mayEdit: boolean;
  lang: GameLang | 'both';
  verdict?: string;
}) {
  const opts = f.options ?? [];
  const chipLabel = (o: ActivityWord) => (lang === 'en' ? <>{o.english}</> : (
    <><span lang="zh">{o.hanzi}</span>{o.pinyin && <span className="bk-chip-sub">{o.pinyin}</span>}{lang === 'both' && <span className="bk-chip-sub">{o.english}</span>}</>
  ));
  let body: React.ReactNode;
  if (f.type === 'choice') {
    body = (
      <div className="bk-chips">
        {opts.map((o) => (
          <button key={o.id} type="button" className={`bk-chip opt${value === o.id ? ' on' : ''}`} aria-pressed={value === o.id} disabled={!mayEdit} onClick={() => set(value === o.id ? '' : o.id)} data-testid="scenario-chip" data-value={o.id}>
            {chipLabel(o)}
          </button>
        ))}
      </div>
    );
  } else if (f.type === 'multi') {
    const on = value ? value.split(',') : [];
    const toggle = (id: string) => {
      const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
      set(opts.map((o) => o.id).filter((x) => next.includes(x)).join(','));
    };
    body = (
      <div className="bk-chips">
        {opts.map((o) => (
          <button key={o.id} type="button" className={`bk-chip opt${on.includes(o.id) ? ' on' : ''}`} aria-pressed={on.includes(o.id)} disabled={!mayEdit} onClick={() => toggle(o.id)} data-testid="scenario-chip" data-value={o.id}>
            {on.includes(o.id) ? '✓ ' : ''}{chipLabel(o)}
          </button>
        ))}
      </div>
    );
  } else {
    body = (
      <span className="sc-typed">
        <TypedField f={f} value={value} set={set} mayEdit={mayEdit} />
        {f.unit && <span className="sc-unit"><W w={f.unit} lang={lang === 'both' ? 'zh' : lang} inline /></span>}
      </span>
    );
  }
  const want = Array.isArray(f.answer) ? f.answer.join(',') : f.answer;
  return (
    // data-want: the right answer in the form's encoding (the E2E fills the forms from it).
    <div className={`bk-row${verdict ? ` ${verdict === 'right' ? 'right' : 'wrong'}` : ''}`} data-testid="scenario-field" data-field={f.id} data-by={f.by} data-type={f.type} data-want={want} data-filled={value !== '' ? '1' : '0'} data-verdict={verdict ?? ''}>
      <div className="bk-row-label"><W w={f.label} lang={lang} inline /></div>
      {body}
    </div>
  );
}

/** "1530" → "15:30", "930" → "9:30" (a phone keypad has no colon). */
function timeDraft(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, d.length - 2)}:${d.slice(-2)}`;
}

/** A number / a time: typed, sent to the room after a short pause; the room's value wins while not typing. */
function TypedField({ f, value, set, mayEdit }: { f: ScenarioField; value: string; set: (v: string) => void; mayEdit: boolean }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const isTime = f.type === 'time';
  /** The value the room can take for this draft (null = not yet a value: keep typing). */
  const toValue = (v: string): string | null => {
    if (v === '') return '';
    if (isTime) return normTime(v);
    if (f.digits) return /^\d+$/.test(v) ? v : null;
    return /^-?\d+(\.\d+)?$/.test(v) ? v : null;
  };
  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const out = toValue(v);
    if (out !== null && out !== value) set(out);
  };
  const clean = (raw: string) => {
    if (isTime) return timeDraft(raw);
    if (f.digits) return raw.replace(/\D/g, '').slice(0, 20);
    const neg = raw.trim().startsWith('-') || raw.trim().startsWith('−');
    const t = raw.replace(/[^\d.]/g, '');
    const i = t.indexOf('.');
    return `${neg ? '-' : ''}${i < 0 ? t : `${t.slice(0, i + 1)}${t.slice(i + 1).replace(/\./g, '')}`}`.slice(0, 20);
  };
  /** ± (a phone's number pad has no minus): 零下二十五度 → -25. */
  const flipSign = () => {
    const v = draft.startsWith('-') ? draft.slice(1) : `-${draft}`;
    setDraft(v);
    flush(v);
  };
  const signed = f.type === 'number' && !f.digits;
  return (
    <>
    {signed && (
      <button type="button" className="arr-toggle sc-sign" disabled={!mayEdit} onClick={flipSign} aria-label="Plus or minus" data-testid={`scenario-sign-${f.id}`}>±</button>
    )}
    <input
      className="bk-input sc-input"
      type="text"
      inputMode={f.digits || isTime ? 'numeric' : 'decimal'}
      autoComplete="off"
      maxLength={20}
      placeholder={isTime ? '15:30' : f.digits ? '0425' : '0'}
      value={draft}
      disabled={!mayEdit}
      aria-label={f.label.english}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; flush(draft); }}
      onChange={(e) => {
        const v = clean(e.target.value);
        setDraft(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(v), TYPE_DEBOUNCE_MS);
      }}
      onKeyDown={(e) => {
        // Never let a key reach the call's single-key shortcuts.
        e.stopPropagation();
        if (e.key === 'Enter') flush(draft);
      }}
      data-testid={`scenario-input-${f.id}`}
    />
    </>
  );
}

// ------------------------------------------------------------------ the check + the answer key (both screens)

function ScenarioCheck({ s, spec, round, checks }: { s: ActivitySession; spec: ScenarioSpec; round: ScenarioRound; checks: ScenarioFieldCheck[] }) {
  const right = checks.filter((c) => c.verdict === 'right').length;
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    try {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      /* an old browser without options — the check is still there */
    }
  }, []);
  const groups: [ActivityRole, string][] = [['a', `What the ${spec.role_names.a.toLowerCase()} found out`], ['b', `What the ${spec.role_names.b.toLowerCase()} noted`]];
  const stars = starsFor(right, checks.length);
  return (
    <div className="bk-check sc-check" ref={ref} data-testid="scenario-check">
      <p className={`act-verdict ${right === checks.length ? 'right' : 'wrong'}`} data-testid="scenario-score">
        <Stars n={stars} big /> <span>{right === checks.length ? '🎉 ' : ''}{right} / {checks.length} right</span>
      </p>
      {groups.map(([by, title]) => {
        const rows = checks.filter((c) => c.by === by);
        if (!rows.length) return null;
        return (
          <div key={by} className="er-check-group sc-check-group">
            <h4 className="bk-h4">{title}</h4>
            <ul className="bk-check-list">
              {rows.map((c) => {
                const f = round.fields.find((x) => x.id === c.field);
                return (
                  <li key={c.field} className={c.verdict === 'right' ? 'right' : 'wrong'} data-testid="scenario-check-row" data-field={c.field} data-by={c.by} data-verdict={c.verdict}>
                    <span className="bk-check-mark" aria-hidden="true">{c.verdict === 'right' ? '✓' : '✗'}</span>
                    <span className="bk-check-label">{f && <W w={f.label} lang="both" />}</span>
                    <span className="bk-check-vals">
                      <span><span className="bk-check-k">Right</span> <W w={c.want} lang="both" inline /></span>
                      <span><span className="bk-check-k">Got</span> {c.got ? <span lang="zh">{c.got.hanzi}</span> : '—'}{c.got && c.got.english !== c.got.hanzi && <span className="bk-en"> {c.got.english}</span>}</span>
                      {c.verdict !== 'right' && <span className="bk-check-why">{SCENARIO_REASON[c.verdict]}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      <details className="arr-words sc-key" open data-testid="scenario-answer-key">
        <summary>🔑 Both sides’ cards</summary>
        <div className="sc-key-cols">
          {(['a', 'b'] as ActivityRole[]).map((r) => (
            <div key={r} className="sc-key-col">
              <h4 className="bk-h4">{r === 'a' ? '🙋' : '🗂'} {s.names[s.roles[r]] ?? spec.role_names[r]} · <W w={spec.roles[r]} lang="both" inline /></h4>
              <ul className="bk-card-lines sc-lines">
                {(r === 'a' ? round.card : round.console).map((l, i) => <Line key={i} l={l} lang="both" />)}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
