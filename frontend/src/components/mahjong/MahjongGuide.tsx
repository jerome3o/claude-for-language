/**
 * 🀄 The 胡牌 guide (docs/MAHJONG.md "The guide"): the special hands with an example of each in our own tiles, the
 * special ways to win, who pays and how the money works — in the tutor's words, English behind a tap, ▶ on every
 * line — and the money practice. Opens over the lobby or a game in progress; the game underneath carries on, and
 * says so here when it is your move.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MAHJONG_GUIDE, guideSay, presetName, tileName, type GuideEntry, type GuideHand, type MahjongRules } from '@shared/mahjong';
import { MahjongTile } from './MahjongTile';
import { MoneyPractice } from './MoneyPractice';
import { EnglishTap, SayButton } from './MoneySteps';
import { prefetchGuideVoice } from './mahjongVoice';
import { track } from '../../services/analytics';
import './mahjong.css';

export type GuideTab = 'hands' | 'ways' | 'money' | 'practice';
const TABS: { id: GuideTab; zh: string; en: string }[] = [
  { id: 'hands', zh: '牌型', en: 'Hands' },
  { id: 'ways', zh: '胡法', en: 'Ways to win' },
  { id: 'money', zh: '算钱', en: 'Money' },
  { id: 'practice', zh: '算一算', en: 'Practice' },
];

function Entry({ x, children }: { x: GuideEntry | GuideHand; children?: ReactNode }) {
  return (
    <section className="mj-card" data-testid={`mj-guide-${x.id}`}>
      <div className="mj-line">
        <SayButton text={guideSay(x)} label={x.zh} />
        <div>
          <h3><span className="zh">{x.zh}</span> <i>{x.pinyin}</i></h3>
          {children}
          <p className="zh">{x.text.zh}</p>
          <p className="py">{x.text.pinyin}</p>
          <EnglishTap en={`${x.en}. ${x.text.en}`} />
        </div>
      </div>
    </section>
  );
}

function ExampleHand({ h }: { h: GuideHand }) {
  return (
    <div className="mj-example" role="img" aria-label={`An example: ${h.groups.flat().map((t) => tileName(t).zh).join(' ')}`}>
      {h.groups.map((g, i) => (
        <span key={i} className="mj-group">
          {g.map((t, j) => (
            <span key={j} className={h.win[0] === i && h.win[1] === j ? 'mj-win-tile' : undefined} data-testid={h.win[0] === i && h.win[1] === j ? 'mj-win-tile' : undefined}>
              <MahjongTile tile={t} size={22} />
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

/**
 * A mahjong sheet over the whole screen. In a call the activity tile is its own containing block, so a sheet inside it
 * would be cut off by the tile and lie under the video; on `body` it covers everything until it is closed.
 */
export function MahjongSheetLayer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div
      className="mj-sheet-backdrop"
      onClick={(e) => {
        e.stopPropagation(); // a portal's clicks still reach the table it was opened from
        onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

export interface GuideSheetProps {
  inCall: boolean;
  from: 'lobby' | 'table';
  tab?: GuideTab;
  /** The rules in play: a table that doesn't count money says that this guide is for the one that does. */
  rules: MahjongRules;
  /** The game under the guide needs me now. */
  myMove?: boolean;
  onClose: () => void;
}

export function GuideSheet({ inCall, from, rules, tab: first = 'hands', myMove = false, onClose }: GuideSheetProps) {
  const [tab, setTab] = useState<GuideTab>(first);
  useEffect(() => {
    track('mahjong.guide_open', { tab, from, in_call: inCall });
  }, [tab, from, inCall]);
  const sheet = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (sheet.current) sheet.current.scrollTop = 0;
  }, [tab]);
  useEffect(() => {
    prefetchGuideVoice();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const g = MAHJONG_GUIDE;
  return (
    <MahjongSheetLayer onClose={onClose}>
      <div ref={sheet} className="mj-sheet mj-guide" role="dialog" aria-label="How to win" onClick={(e) => e.stopPropagation()} data-testid="mj-guide">
        <div className="mj-guide-head">
          <div className="mj-sheet-head">
            <h2>📖 胡牌 <small>hú pái · How to win</small></h2>
          </div>
          <div className="mj-tabs" role="tablist" aria-label="Guide">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} data-testid={`mj-guide-tab-${t.id}`}>
                {t.zh} <small>{t.en}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="mj-guide-body">
          {rules.scoring !== 'money' && tab !== 'practice' && (
            <p className="mj-guide-note" data-testid="mj-guide-note">These are the rules of 东北麻将. {presetName(rules).zh} counts a win differently.</p>
          )}
          {tab === 'hands' && g.hands.map((h) => (
            <Entry key={h.id} x={h}>
              <span className={`mj-worth${h.double ? ' double' : ''}`}>{h.double ? '翻倍 fānbèi × 2' : '不加钱 bù jiā qián · no extra money'}</span>
              <ExampleHand h={h} />
            </Entry>
          ))}
          {tab === 'ways' && (
            <>
              {g.ways.map((x) => <Entry key={x.id} x={x} />)}
              <h3 className="mj-guide-title">谁给钱？ <small>Shéi gěi qián? · Who pays?</small></h3>
              {g.pays.map((x) => <Entry key={x.id} x={x} />)}
            </>
          )}
          {tab === 'money' && (
            <>
              <div className="mj-formula" data-testid="mj-formula">
                <p className="zh">（底 1 ＋ 花儿）× 2 × 2 …</p>
                <p className="py">dǐ yī jiā huār, zài fānbèi</p>
                <p className="en">1 块, plus the flowers, then doubled once for each special thing.</p>
              </div>
              {g.money.map((x) => <Entry key={x.id} x={x} />)}
              <h3 className="mj-guide-title">玩法 <small>wánfǎ · The rules of this table</small></h3>
              {g.rules.map((x) => (
                <section key={x.id} className="mj-card">
                  <div className="mj-line">
                    <SayButton text={x.zh} label={x.zh} />
                    <div>
                      <p className="zh">{x.zh}</p>
                      <p className="py">{x.pinyin}</p>
                      <EnglishTap en={x.en} />
                    </div>
                  </div>
                </section>
              ))}
            </>
          )}
          {tab === 'practice' && <MoneyPractice inCall={inCall} footer={footer} />}
        </div>
        <div className="sheet-footer mj-sheet-footer">
          {myMove && <span className="mj-guide-move" role="status" data-testid="mj-guide-move">轮到你了 <small>lún dào nǐ le · your move</small></span>}
          <button type="button" className={`mj-btn${myMove ? ' primary' : ''}`} onClick={onClose} data-testid="mj-guide-close">{from === 'table' ? 'Back to the game' : 'Close'}</button>
          <span ref={setFooter} className="mj-guide-next" />
        </div>
      </div>
    </MahjongSheetLayer>
  );
}
