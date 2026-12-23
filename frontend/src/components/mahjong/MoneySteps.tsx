/**
 * 🀄 The money worked out step by step, the way the tutor teaches it (docs/MAHJONG.md "The money rules"): 底 1, plus
 * the flowers and kongs, then × 2 for each double, what each payer pays, and the total. The win screen and the
 * practice (算一算) both use it. Also the small pieces they share: ▶ (`SayButton`) and EN (`EnglishTap`).
 */
import { useEffect, useState } from 'react';
import { capital, kuai, moneySentence, moneyWorking, type HandScore } from '@shared/mahjong';
import { sayMahjong } from './mahjongVoice';

/** ▶: the practice clip of `text`; says so when there is nothing to play offline. */
export function SayButton({ text, label, onPlay }: { text: string; label: string; onPlay?: () => void }) {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!quiet) return;
    const t = window.setTimeout(() => setQuiet(false), 2200);
    return () => window.clearTimeout(t);
  }, [quiet]);
  return (
    <>
      <button
        type="button"
        className="mj-say"
        aria-label={`Play ${label}`}
        data-testid="mj-say"
        onClick={() => {
          onPlay?.();
          void sayMahjong(text).then((ok) => setQuiet(!ok));
        }}
      >
        ▶
      </button>
      {quiet && <span className="mj-quiet" role="status">No sound offline</span>}
    </>
  );
}

/** The English, hidden until tapped. */
export function EnglishTap({ en, testId }: { en: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [en]);
  return (
    <button type="button" className={`mj-en${open ? ' open' : ''}`} aria-expanded={open} aria-label={open ? en : 'Show the English'} onClick={() => setOpen((x) => !x)} data-testid={testId ?? 'mj-en'}>
      {open ? en : 'EN'}
    </button>
  );
}

function Step({ sign, zh, pinyin, en, amount, tone, testId, id }: { sign: string; zh: string; pinyin: string; en: string; amount?: string; tone?: 'add' | 'double'; testId?: string; id?: string }) {
  return (
    <li className={`mj-step${tone ? ` ${tone}` : ''}`} data-testid={testId ?? 'mj-step'} data-id={id}>
      <span className="mj-step-sign">{sign}</span>
      <span className="mj-step-name"><b>{zh}</b> <i>{pinyin}</i> <small>{en}</small></span>
      <span className="mj-step-amount">{amount}</span>
    </li>
  );
}

/** Someone who pays: a name at the table ("You", "王老师"), or 上家 with its pinyin and English. */
export interface Payer {
  zh: string;
  pinyin?: string;
  en: string;
}

export interface MoneyStepsProps {
  score: HandScore;
  payers: Payer[];
  total: number;
  /** Also the sum as a sentence with ▶ (the practice says it itself). */
  say?: boolean;
}

export function MoneySteps({ score, payers, total, say: sayIt = true }: MoneyStepsProps) {
  const w = moneyWorking(score);
  if (!w || !score.money) return null;
  const say = moneySentence(score.money);
  const each = kuai(w.each);
  const all = kuai(total);
  const one = payers.length === 1 ? payers[0] : null;
  return (
    <div className="mj-money" data-testid="mj-money" data-each={w.each} data-total={total}>
      <ol className="mj-steps">
        <Step sign="" zh="底" pinyin="dǐ" en="the base" amount="1" id="base" />
        {w.adds.map((it) => (
          <Step key={it.id} sign={`+ ${(it.add ?? 0) * it.count}`} zh={it.zh} pinyin={it.pinyin} en={`${it.en}${it.count > 1 ? ` × ${it.count}` : ''}`} tone="add" id={it.id} />
        ))}
        {w.adds.length > 0 && w.doubles.length > 0 && <li className="mj-step sum" data-testid="mj-step-sum"><span className="mj-step-sign">=</span><span className="mj-step-name"><small>flowers first, then double</small></span><span className="mj-step-amount">{w.sum}</span></li>}
        {w.doubles.map((d) => (
          <Step key={d.item.id} sign="× 2" zh={d.item.zh} pinyin={d.item.pinyin} en={d.item.en} amount={`${d.after}`} tone="double" id={d.item.id} />
        ))}
      </ol>
      {w.capped && <p className="mj-money-note">The table’s cap stops the doubling here.</p>}
      <div className="mj-pays" data-testid="mj-pays">
        <div className="mj-pays-each">
          <span className="zh">{one ? one.zh : '每家'}给{each.zh}</span>
          <span className="py">{one ? (one.pinyin ? `${one.pinyin} ` : '') : 'měi jiā '}gěi {each.pinyin}</span>
          <span className="en">{one ? `${capital(one.en)} ${one.en === 'You' ? 'pay' : 'pays'} ${w.each} 块` : `Each pays ${w.each} 块: ${payers.map((p) => p.en).join(', ')}`}</span>
        </div>
        {!one && (
          <div className="mj-pays-total" data-testid="mj-pays-total">
            <span className="zh">一共{all.zh}</span>
            <span className="py">yígòng {all.pinyin}</span>
            <span className="en">{w.each} × {payers.length} = {total}</span>
          </div>
        )}
      </div>
      {sayIt && (
        <div className="mj-sum-say">
          <SayButton text={`${say.zh}。`} label="the sum" />
          <span><b>{say.zh}。</b> <i>{say.pinyin}.</i></span>
        </div>
      )}
      {w.extra.length > 0 && (
        <div className="mj-extra" data-testid="mj-extra">
          {w.extra.map((it) => <span key={it.id} data-id={it.id}><b>{it.zh}</b> <i>{it.pinyin}</i> <small>{it.en} · no extra money</small></span>)}
        </div>
      )}
    </div>
  );
}
