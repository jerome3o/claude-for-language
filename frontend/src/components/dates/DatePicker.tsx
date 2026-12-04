/**
 * The date picker of 📅 Dates by ear (docs/DATES_GAME.md): tappable grids built for speed on a phone — never the
 * OS date dialog. Only the fields the item asks for (shared/dates `dateFields`): a decade row + a digit row for the
 * year, 12 months, 31 days, 7 weekdays. A field the answer got wrong is marked after Check.
 * Lab: `DatePicker` in ui/dates/DatesScreens.kt.
 */
import { useEffect, useState } from 'react';
import {
  DATES_YEAR_MAX, DATES_YEAR_MIN, MONTH_SHORT, WEEKDAY_HANZI, WEEKDAY_SHORT, dateFields, daysInMonth,
  type DateField, type DateGuess, type DateItem,
} from '@shared/dates';

const DECADES: number[] = [];
for (let d = Math.floor(DATES_YEAR_MIN / 10) * 10; d <= DATES_YEAR_MAX; d += 10) DECADES.push(d);

function Cell({ selected, wrong, right, disabled, onClick, label, sub, testId }: {
  selected: boolean;
  wrong?: boolean;
  right?: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
  sub?: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      className={`dp-cell${selected ? ' is-selected' : ''}${wrong ? ' is-wrong' : ''}${right ? ' is-right' : ''}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <span className="dp-cell-main">{label}</span>
      {sub && <span className="dp-cell-sub">{sub}</span>}
    </button>
  );
}

export function DatePicker({ item, guess, onChange, locked = false, wrong = [] }: {
  item: DateItem;
  guess: DateGuess;
  onChange: (g: DateGuess) => void;
  /** After Check: nothing can change; the answer's cells show ✓, a wrong pick ✗. */
  locked?: boolean;
  wrong?: DateField[];
}) {
  const fields = dateFields(item.answer);
  const [decade, setDecade] = useState<number | null>(null);
  useEffect(() => {
    setDecade(null);
  }, [item.key]);
  const shownDecade = decade ?? (guess.year !== null ? Math.floor(guess.year / 10) * 10 : null);
  const set = (patch: Partial<DateGuess>) => !locked && onChange({ ...guess, ...patch });
  const isWrong = (f: DateField, v: number) => locked && wrong.includes(f) && guess[f] === v;
  const isRight = (f: DateField, v: number) => locked && item.answer[f] === v;
  const monthDays = guess.month ? (guess.month === 2 ? 29 : daysInMonth(2026, guess.month)) : 31;

  return (
    <div className={`date-picker${locked ? ' is-locked' : ''}`} data-testid="date-picker">
      {fields.includes('year') && (
        <section className="dp-section" aria-label="Year">
          <h3 className="dp-label">Year <span lang="zh">年</span>{guess.year !== null && <span className="dp-value">{guess.year}</span>}</h3>
          <div className="dp-grid dp-grid--decades">
            {DECADES.map((d) => (
              <Cell
                key={d}
                label={`${String(d).slice(0, 3)}_`}
                selected={shownDecade === d}
                right={locked && item.answer.year !== null && Math.floor(item.answer.year / 10) * 10 === d}
                onClick={() => { setDecade(d); if (guess.year !== null) set({ year: d + (guess.year % 10) }); }}
                disabled={locked}
                testId={`dp-decade-${d}`}
              />
            ))}
          </div>
          <div className="dp-grid dp-grid--digits">
            {Array.from({ length: 10 }, (_, n) => {
              const year = shownDecade !== null ? shownDecade + n : null;
              return (
                <Cell
                  key={n}
                  label={String(n)}
                  selected={guess.year !== null && guess.year % 10 === n && shownDecade !== null && year === guess.year}
                  wrong={year !== null && isWrong('year', year)}
                  right={locked && item.answer.year !== null && item.answer.year % 10 === n}
                  disabled={locked || shownDecade === null || (year !== null && (year < DATES_YEAR_MIN || year > DATES_YEAR_MAX))}
                  onClick={() => year !== null && set({ year })}
                  testId={`dp-year-digit-${n}`}
                />
              );
            })}
          </div>
        </section>
      )}

      <section className="dp-section" aria-label="Month">
        <h3 className="dp-label">Month <span lang="zh">月</span></h3>
        <div className="dp-grid dp-grid--months">
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <Cell
              key={m}
              label={`${m}月`}
              sub={MONTH_SHORT[m - 1]}
              selected={guess.month === m}
              wrong={isWrong('month', m)}
              right={isRight('month', m)}
              disabled={locked}
              onClick={() => set({ month: m, day: guess.day !== null && guess.day > (m === 2 ? 29 : daysInMonth(2026, m)) ? null : guess.day })}
              testId={`dp-month-${m}`}
            />
          ))}
        </div>
      </section>

      <section className="dp-section" aria-label="Day">
        <h3 className="dp-label">Day <span lang="zh">号</span></h3>
        <div className="dp-grid dp-grid--days">
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <Cell
              key={d}
              label={String(d)}
              selected={guess.day === d}
              wrong={isWrong('day', d)}
              right={isRight('day', d)}
              disabled={locked || d > monthDays}
              onClick={() => set({ day: d })}
              testId={`dp-day-${d}`}
            />
          ))}
        </div>
      </section>

      {fields.includes('weekday') && (
        <section className="dp-section" aria-label="Weekday">
          <h3 className="dp-label">Weekday <span lang="zh">星期</span></h3>
          <div className="dp-grid dp-grid--weekdays">
            {WEEKDAY_HANZI.map((h, i) => (
              <Cell
                key={h}
                label={h}
                sub={WEEKDAY_SHORT[i]}
                selected={guess.weekday === i + 1}
                wrong={isWrong('weekday', i + 1)}
                right={isRight('weekday', i + 1)}
                disabled={locked}
                onClick={() => set({ weekday: i + 1 })}
                testId={`dp-weekday-${i + 1}`}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
