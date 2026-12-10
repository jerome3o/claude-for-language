/**
 * EN / 中文 on the asymmetric game cards (errand, booking, haggle, bill, scenario — docs/VIDEO_CALLS.md
 * "In-call activities → EN / 中文"). Per viewer, remembered per device and per SIDE: the student's card
 * defaults to EN (English ONLY — he makes the Chinese himself: no hanzi, no pinyin, no peek), the tutor's
 * console to 中文 (hanzi with pinyin). After the check the answer key shows both, whatever the toggle says.
 * Lab: `CardLanguage` (ui/calls/CardLanguage.kt).
 */

import { useCallback, useState } from 'react';
import type { ActivityRole, ActivityWord } from '@shared/call-activities';

export type CardLanguage = 'en' | 'zh';
/** What a card shows: English only, Chinese (hanzi + pinyin), or both (the answer key after the check). */
export type CardShow = CardLanguage | 'both';

const KEY = (side: ActivityRole) => `call-card-lang-${side}`;
/** The student (a) starts in English, the tutor (b) in Chinese. */
export const defaultCardLanguage = (side: ActivityRole): CardLanguage => (side === 'a' ? 'en' : 'zh');

function read(side: ActivityRole): CardLanguage {
  try {
    const v = localStorage.getItem(KEY(side));
    return v === 'en' || v === 'zh' ? v : defaultCardLanguage(side);
  } catch {
    return defaultCardLanguage(side);
  }
}

/** `[lang, setLang]` for one side's card. */
export function useCardLanguage(side: ActivityRole): [CardLanguage, (l: CardLanguage) => void] {
  const [lang, setState] = useState<CardLanguage>(() => read(side));
  const set = useCallback(
    (l: CardLanguage) => {
      setState(l);
      try {
        localStorage.setItem(KEY(side), l);
      } catch {
        /* private mode: just this session */
      }
    },
    [side],
  );
  return [lang, set];
}

/** The EN | 中文 switch on a card's head. */
export function CardLangToggle({ lang, set, testId }: { lang: CardLanguage; set: (l: CardLanguage) => void; testId: string }) {
  return (
    <span className="card-lang" role="radiogroup" aria-label="Card language" data-testid={testId} data-lang={lang}>
      <button type="button" role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => set('en')} data-testid={`${testId}-en`}>EN</button>
      <button type="button" role="radio" aria-checked={lang === 'zh'} className={lang === 'zh' ? 'on' : ''} onClick={() => set('zh')} data-testid={`${testId}-zh`} lang="zh">中文</button>
    </span>
  );
}

/** One word / line in the card's language: English only, hanzi with pinyin, or all three (the answer key). */
export function Say({ w, show, inline = false, className = '' }: { w: ActivityWord; show: CardShow; inline?: boolean; className?: string }) {
  return (
    <span className={`bk-words${inline ? ' inline' : ''}${className ? ` ${className}` : ''}`}>
      {show !== 'en' && <span className="bk-hz" lang="zh">{w.hanzi}</span>}
      {show !== 'en' && w.pinyin && <span className="bk-py">{w.pinyin}</span>}
      {show !== 'zh' && w.english && <span className={show === 'en' ? 'bk-card-en' : 'bk-en'}>{w.english}</span>}
    </span>
  );
}
