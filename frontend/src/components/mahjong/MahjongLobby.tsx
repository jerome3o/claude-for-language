/**
 * 🀄 The lobby: how many seats, which rules (a preset + ⚙️ every rule as a plain-language toggle), Deal.
 * In a call either person may change it (the room normalizes what it gets); solo practice keeps it on the device.
 */
import { useState } from 'react';
import {
  PRESET_NAMES,
  PRESET_ORDER,
  DEFAULT_PRESET,
  RULE_GROUPS,
  changedFromPreset,
  normalizeRules,
  presetKey,
  presetName,
  presetRules,
  ruleFieldsFor,
  rulesProblem,
  type MahjongPresetId,
  type MahjongRules,
  type RuleField,
} from '@shared/mahjong';
import { GuideSheet, MahjongSheetLayer, type GuideTab } from './MahjongGuide';
import './mahjong.css';

export interface MahjongLobbyProps {
  seats: 2 | 4;
  rules: MahjongRules;
  onChange: (seats: 2 | 4, rules: MahjongRules) => void;
  onStart: () => void;
  inCall: boolean;
  /** Finished hands so far (in a call: the session's log). */
  log?: readonly string[];
  /** Solo: "You + 1 bot" wording. */
  seatLabels?: { two: string; four: string };
}

function fieldValue(r: MahjongRules, f: RuleField): unknown {
  return (r as unknown as Record<string, unknown>)[f.key];
}

/** In a call "wait for an answer" is not offered: how long a wait lasted would tell the discarder someone could claim. */
function choicesFor(f: RuleField, inCall: boolean) {
  return inCall && f.key === 'claim_ms' ? f.choices?.filter((c) => c.value !== 0) : f.choices;
}

export function RulesSheet({ seats, rules, onChange, onClose, inCall = false }: { seats: 2 | 4; rules: MahjongRules; onChange: (r: MahjongRules) => void; onClose: () => void; inCall?: boolean }) {
  const changed = new Set(changedFromPreset(rules));
  const set = (f: RuleField, value: unknown) => onChange(normalizeRules({ ...rules, [f.key]: value }, seats));
  return (
    <MahjongSheetLayer onClose={onClose}>
      <div className="mj-sheet" role="dialog" aria-label="Rules" onClick={(e) => e.stopPropagation()} data-testid="mj-rules-sheet">
        <div className="mj-sheet-head">
          <h2>⚙️ 规则 <small>guīzé · Rules</small></h2>
          <span className="mj-sheet-preset">{presetName(rules).zh}{changed.size > 0 ? ' · custom' : ''}</span>
        </div>
        {RULE_GROUPS.map((g) => (
          <section key={g.id} className="mj-rule-group">
            <h3>{g.zh} <small>{g.en}</small></h3>
            {ruleFieldsFor(rules).filter((f) => f.group === g.id).map((f) => {
              const v = fieldValue(rules, f);
              const choices = choicesFor(f, inCall);
              return (
                <div key={f.key} className={`mj-rule${changed.has(f.key) ? ' changed' : ''}`} data-testid={`mj-rule-${f.key}`}>
                  <div className="mj-rule-text">
                    <div className="mj-rule-name"><span className="zh">{f.zh}</span> <span className="py">{f.pinyin}</span> · {f.en}</div>
                    <div className="mj-rule-help">{f.help}</div>
                  </div>
                  {choices ? (
                    <select value={String(v)} onChange={(e) => set(f, choices.find((c) => String(c.value) === e.target.value)?.value)} aria-label={f.en}>
                      {choices.map((c) => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
                      {!choices.some((c) => c.value === v) && <option value={String(v)}>{String(v)}</option>}
                    </select>
                  ) : (
                    <label className="mj-switch">
                      <input type="checkbox" role="switch" checked={v === true} onChange={(e) => set(f, e.target.checked)} aria-label={f.en} />
                      <span aria-hidden="true" />
                    </label>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        <div className="sheet-footer mj-sheet-footer">
          <button type="button" className="mj-btn" onClick={() => onChange(normalizeRules(presetRules(presetKey(rules)), seats))} disabled={changed.size === 0}>Reset to {presetName(rules).zh}</button>
          <button type="button" className="mj-btn primary" onClick={onClose} data-testid="mj-rules-done">Done</button>
        </div>
      </div>
    </MahjongSheetLayer>
  );
}

export function MahjongLobby({ seats, rules, onChange, onStart, inCall, log = [], seatLabels }: MahjongLobbyProps) {
  const [sheet, setSheet] = useState(false);
  const [guide, setGuide] = useState<GuideTab | null>(null);
  const problem = rulesProblem(rules, seats);
  const changed = changedFromPreset(rules);
  const pick = (id: MahjongPresetId) => onChange(seats, normalizeRules(presetRules(id), seats));
  const labels = seatLabels ?? { two: '2 seats · a hand each', four: '4 seats · two hands each' };
  return (
    <div className="mj-lobby" data-testid="mj-lobby">
      <h2 className="mj-lobby-title">🀄 麻将 <small>májiàng · Mahjong</small></h2>
      {inCall && <p className="mj-lobby-sub">Either of you can set this up. Say 吃 碰 杠 胡 out loud as you play!</p>}
      <div className="mj-seg" role="radiogroup" aria-label="Seats">
        {([2, 4] as const).map((n) => (
          <button key={n} type="button" role="radio" aria-checked={seats === n} className={seats === n ? 'on' : ''} onClick={() => onChange(n, normalizeRules(rules, n))} data-testid={`mj-seats-${n}`}>
            {n === 2 ? '二人' : '四人'} <small>{n === 2 ? labels.two : labels.four}</small>
          </button>
        ))}
      </div>
      <div className="mj-presets" role="radiogroup" aria-label="Rules">
        {PRESET_ORDER.map((id) => {
          const p = PRESET_NAMES[id];
          const on = presetKey(rules) === id;
          return (
            <button key={id} type="button" role="radio" aria-checked={on} className={`mj-preset${on ? ' on' : ''}`} onClick={() => pick(id)} data-testid={`mj-preset-${id}`}>
              <span className="zh">{p.zh}</span>
              <span className="en">{p.en}{id === DEFAULT_PRESET ? ' · default' : ''}</span>
            </button>
          );
        })}
      </div>
      <p className="mj-blurb" data-testid="mj-blurb">{presetName(rules).blurb}{changed.length > 0 ? ` Custom: ${changed.length} rule${changed.length > 1 ? 's' : ''} changed.` : ''}</p>
      {problem && <p className="mj-problem" role="alert">{problem}</p>}
      <div className="mj-learn">
        <button type="button" className="mj-btn" onClick={() => setGuide('hands')} data-testid="mj-open-guide">📖 胡牌 <small>hú pái · How to win</small></button>
        <button type="button" className="mj-btn" onClick={() => setGuide('practice')} data-testid="mj-open-practice">🧮 算一算 <small>suàn yi suàn · The money</small></button>
      </div>
      <div className="mj-lobby-actions">
        <button type="button" className="mj-btn" onClick={() => setSheet(true)} data-testid="mj-open-rules">⚙️ Rules</button>
        <button type="button" className="mj-btn primary big" onClick={onStart} disabled={!!problem} data-testid="mj-start">开始 <small>kāishǐ · Deal</small></button>
      </div>
      {log.length > 0 && (
        <details className="mj-log" data-testid="mj-log">
          <summary>Hands played ({log.length})</summary>
          <ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </details>
      )}
      {sheet && <RulesSheet seats={seats} rules={rules} inCall={inCall} onChange={(r) => onChange(seats, r)} onClose={() => setSheet(false)} />}
      {guide && <GuideSheet inCall={inCall} from="lobby" rules={rules} tab={guide} onClose={() => setGuide(null)} />}
    </div>
  );
}
