/**
 * The "You said" box: what was said (hanzi, tidy pinyin) with a verdict chip; ▶ / ✎ as round
 * buttons in equal side columns (✎ Check in Coach only on the yellow box); every waiting state uses
 * the same shell; Couldn't transcribe retries the take.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { YouSaid, YouSaidFailed, YouSaidPending, YouSaidRow, tidyPinyin } from './YouSaid';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
function render(node: React.ReactNode): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

describe('YouSaid', () => {
  it('shows the hanzi, the pinyin under it and a Match chip — no Coach button on a match', () => {
    const el = render(<YouSaid hanzi="曾" pinyin="céng" isMatch containsExpected={false} onCoach={() => {}} onPlay={() => {}} />);
    expect(q(el, 'you-said')!.dataset.state).toBe('match');
    expect(q(el, 'you-said-hanzi')!.textContent).toBe('曾');
    expect(q(el, 'you-said-pinyin')!.textContent).toBe('céng');
    expect(q(el, 'you-said-verdict')!.textContent).toBe('Match');
    expect(q(el, 'you-said-coach')).toBeNull();
    // ▶ on the left keeps an (empty) column on the right too, so the text stays centred.
    expect(q(el, 'you-said')!.classList.contains('you-said--sides')).toBe(true);
    expect(el.querySelectorAll('.you-said-side')).toHaveLength(2);
  });

  it('the yellow box: "Contains the answer" and a round, named Check in Coach button', () => {
    const coach = vi.fn();
    const play = vi.fn();
    const el = render(<YouSaid hanzi="我曾经去过中国。" pinyin="wǒ céng jīng qù guò zhōng guó 。" isMatch={false} containsExpected onCoach={coach} onPlay={play} />);
    expect(q(el, 'you-said-verdict')!.textContent).toBe('Contains the answer');
    expect(q(el, 'you-said-pinyin')!.textContent).toBe('wǒ céng jīng qù guò zhōng guó。');
    const btn = q(el, 'you-said-coach')!;
    expect(btn.getAttribute('aria-label')).toBe('Check in Coach');
    expect(btn.className).toBe('you-said-round');
    act(() => btn.click());
    act(() => q(el, 'you-said-play')!.click());
    expect(coach).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('a miss says so; without ▶ or ✎ there are no side columns', () => {
    const el = render(<YouSaid hanzi="已经" pinyin="yǐ jīng" isMatch={false} containsExpected={false} onCoach={() => {}} />);
    expect(q(el, 'you-said')!.dataset.state).toBe('miss');
    expect(q(el, 'you-said-verdict')!.textContent).toBe('Didn’t match');
    expect(q(el, 'you-said-coach')).toBeNull();
    expect(el.querySelectorAll('.you-said-side')).toHaveLength(0);
  });

  it('Transcribing… is the same shell', () => {
    const pending = render(<YouSaidPending />);
    expect(pending.querySelector('.you-said')!.textContent).toContain('Transcribing…');
  });

  it('Couldn\'t transcribe is the same shell, and the whole box retries', () => {
    const retry = vi.fn();
    const el = render(<YouSaidFailed onRetry={retry} />);
    const box = q(el, 'transcription-retry')!;
    expect(box.classList.contains('you-said')).toBe(true);
    expect(box.textContent).toContain('Couldn’t transcribe');
    expect(box.textContent).toContain('Tap to retry · your recording is saved');
    act(() => box.click());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('each state has its own class, icon and words — the yellow "contains" never relies on colour alone', () => {
    const cases = [
      { props: { isMatch: true, containsExpected: false }, state: 'match', icon: 'check', words: 'Match' },
      { props: { isMatch: false, containsExpected: true }, state: 'contains', icon: 'approx', words: 'Contains the answer' },
      { props: { isMatch: false, containsExpected: false, tonesOff: true }, state: 'close', icon: 'approx', words: 'Close — tones off' },
      { props: { isMatch: false, containsExpected: false }, state: 'miss', icon: 'close', words: 'Didn’t match' },
    ] as const;
    const seen = new Set<string>();
    for (const c of cases) {
      const el = render(<YouSaid hanzi="一生救了他的命" pinyin="yì shēng jiù le tā de mìng" {...c.props} onPlay={() => {}} />);
      const box = q(el, 'you-said')!;
      expect(box.classList.contains(`you-said--${c.state}`)).toBe(true);
      expect(box.dataset.state).toBe(c.state);
      const chip = q(el, 'you-said-verdict')!;
      expect(chip.dataset.icon).toBe(c.icon);
      expect(chip.querySelector('svg')).not.toBeNull();
      expect(chip.textContent).toBe(c.words);
      seen.add(`${c.icon}|${c.words}`);
      act(() => root?.unmount());
      root = null;
    }
    expect(seen.size).toBe(4);
  });

  it('tidyPinyin drops the space before punctuation', () => {
    expect(tidyPinyin('céng jīng 。')).toBe('céng jīng。');
    expect(tidyPinyin('nǐ hǎo ， wǒ shì ？')).toBe('nǐ hǎo， wǒ shì？');
    expect(tidyPinyin('shì')).toBe('shì');
  });
});

/**
 * The spoken answer's ONE compact row (YouSaidRow): what was said, marked per character, with its
 * pinyin, and one verdict chip with its own icon and words; ▶ / ✎ round buttons; the whole row read
 * out as one sentence.
 */
describe('YouSaidRow', () => {
  const marks = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.spoken-mark')].map((m) => `${m.textContent}:${m.dataset.mark}`);
  const chip = (el: HTMLElement) => q(el, 'spoken-result-chip')!;

  describe('the tone check', () => {
    const failed = {
      status: 'done' as const, reference: '只有', mode: 'fussy' as const, ms: 900, charScores: [],
      result: { pass: false, chars: [{ char: '只', score: 62, issue: 'tone' as const, line: 85, tone: 3, initial_score: 95, final_score: 48 }, { char: '有', score: 97, issue: null, line: 85, tone: 3 }] },
    };
    it('a tone flagged: the transcript matched, the row is ≈ and says (honestly) why', () => {
      const el = render(<YouSaidRow transcript="只有" correct="只有" verdict="exact" toneCheck={{ state: failed, syllables: ['zhǐ', 'yǒu'] }} />);
      expect(q(el, 'spoken-result')!.dataset.state).toBe('close');
      expect(q(el, 'spoken-result')!.dataset.toneCheck).toBe('fail');
      expect(chip(el).textContent).toBe('Tones: 只 may be off — should be zhǐ (3rd)');
      const cells = [...el.querySelectorAll<HTMLElement>('[data-testid="tone-check-char"]')];
      expect(cells.map((c) => c.dataset.issue)).toEqual(['tone', 'ok']);
      expect(cells[0].textContent).toBe('只zhǐtone?');
      expect(q(el, 'spoken-result-label')!.textContent).toBe('You said 只有. Tones: 只 may be off — should be zhǐ (3rd).');
    });
    it('each tile is a bar to its score with the line, labelled; tapping one opens its numbers, ▶ plays', () => {
      const play = vi.fn();
      const open = vi.fn();
      const el = render(<YouSaidRow transcript="只有" correct="只有" verdict="exact" toneCheck={{ state: failed, syllables: ['zhǐ', 'yǒu'], onPlay: play, onOpen: open }} />);
      const cells = [...el.querySelectorAll<HTMLElement>('[data-testid="tone-check-char"]')];
      expect(cells[0].style.getPropertyValue('--tc-fill')).toBe('62%');
      expect(cells[0].style.getPropertyValue('--tc-line')).toBe('85%');
      expect(cells[0].getAttribute('aria-label')).toBe('只 62 of 100, needs 85 — the tone may be off');
      expect(cells[1].getAttribute('aria-label')).toBe('有 97 of 100, needs 85 — sounded fine');
      expect(q(el, 'tone-check-detail')).toBeNull();
      act(() => cells[0].click());
      expect(open).toHaveBeenCalledWith('tone');
      const detail = q(el, 'tone-check-detail')!;
      expect(detail.textContent).toContain('62 of 100');
      expect(detail.textContent).toContain('Needs 85');
      expect(detail.textContent).toContain('The vowel / tone part48 · weakest');
      expect(detail.textContent).toContain('The consonant95');
      expect(detail.textContent).toContain('Should be zhǐ (3rd)');
      act(() => q(el, 'tone-check-detail-play')!.click());
      expect(play).toHaveBeenCalledWith('tone');
      act(() => cells[0].click());
      expect(q(el, 'tone-check-detail')).toBeNull();
    });
    it('a missed character is an empty tile with a dash', () => {
      const missed = { ...failed, result: { pass: false, chars: [{ char: '只', score: null, issue: 'missing' as const, line: 85 }, { char: '有', score: 97, issue: null, line: 85 }] } };
      const el = render(<YouSaidRow transcript="有" correct="只有" verdict="exact" toneCheck={{ state: missed, syllables: ['zhǐ', 'yǒu'] }} />);
      const cell = el.querySelector<HTMLElement>('[data-testid="tone-check-char"]')!;
      expect(cell.dataset.issue).toBe('missing');
      expect(cell.style.getPropertyValue('--tc-fill')).toBe('0%');
      expect(cell.textContent).toBe('只–');
      expect(cell.getAttribute('aria-label')).toBe('只 not heard');
    });
    it('passed: ✓ Match stays, every character green', () => {
      const ok = { ...failed, result: { pass: true, chars: [{ char: '只', score: 95, issue: null }, { char: '有', score: 97, issue: null }] } };
      const el = render(<YouSaidRow transcript="只有" correct="只有" verdict="exact" toneCheck={{ state: ok, syllables: ['zhǐ', 'yǒu'] }} />);
      expect(chip(el).textContent).toBe('Match');
      expect(q(el, 'tone-check')!.dataset.status).toBe('pass');
    });
    it('not checked: the transcript decides, a small note says so', () => {
      const el = render(<YouSaidRow transcript="只有" correct="只有" verdict="exact" toneCheck={{ state: { status: 'unchecked', reference: '只有', mode: 'fussy', reason: 'timeout', ms: 4000 }, syllables: [] }} />);
      expect(chip(el).textContent).toBe('Match');
      expect(q(el, 'tone-check')!.textContent).toBe('Tones not checked');
    });
  });

  it('exact: ✓ Match, nothing marked, ▶ but no ✎', () => {
    const play = vi.fn();
    const el = render(<YouSaidRow transcript="狼" correct="狼" verdict="exact" onPlay={play} onCoach={() => {}} />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('match');
    expect(chip(el).textContent).toBe('Match');
    expect(chip(el).dataset.icon).toBe('check');
    expect(marks(el)).toEqual(['狼:right']);
    expect(q(el, 'spoken-result-pinyin')!.textContent).toBe('láng');
    expect(q(el, 'you-said-coach')).toBeNull();
    act(() => q(el, 'you-said-play')!.click());
    expect(play).toHaveBeenCalledTimes(1);
    // A lone ▶ is balanced by an empty column on the right, so the text stays centred.
    expect(el.querySelectorAll('.spoken-result-side')).toHaveLength(1);
    expect(q(el, 'spoken-result-label')!.textContent).toBe('You said 狼 (láng). Match.');
  });

  it('sounded right (友 for 有): ✓ still, the character written differently marked yellow', () => {
    const el = render(<YouSaidRow transcript="友" correct="有" verdict="sound" onCoach={() => {}} />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('sound');
    expect(q(el, 'spoken-result')!.className).toContain('spoken-result--sound');
    expect(chip(el).textContent).toBe('Sounded right — written 友');
    expect(chip(el).dataset.icon).toBe('check');
    expect(marks(el)).toEqual(['友:differs']);
    expect(el.querySelector('.spoken-mark--differs')).not.toBeNull();
  });

  it('close (Jerome’s 狼 said 朗): ≈ one short line, 朗 marked tone off, ✎ Open in Coach', () => {
    const coach = vi.fn();
    const el = render(<YouSaidRow transcript="朗" correct="狼" verdict="close" onPlay={() => {}} onCoach={coach} />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('close');
    expect(chip(el).textContent).toBe('Tone off on 狼');
    expect(chip(el).dataset.icon).toBe('approx');
    expect(chip(el).querySelector('svg')).not.toBeNull();
    expect(marks(el)).toEqual(['朗:tone']);
    expect(q(el, 'spoken-result-pinyin')!.textContent).toBe('lǎng');
    expect(q(el, 'spoken-result-label')!.textContent).toBe('You said 朗 (lǎng). Close. Tone off on 狼. Tone off: 朗.');
    // Said once: the transcript appears in exactly one visible place.
    expect(q(el, 'spoken-result-hanzi')!.textContent).toBe('朗');
    const btn = q(el, 'you-said-coach')!;
    expect(btn.getAttribute('aria-label')).toBe('Check in Coach');
    act(() => btn.click());
    expect(coach).toHaveBeenCalledTimes(1);
    expect(el.querySelectorAll('.spoken-result-side')).toHaveLength(0);
  });

  it('didn’t match: ✕, the slim diff — wrong, extra and missing marked — and one short line', () => {
    const el = render(<YouSaidRow transcript="我很好。" correct="你好" verdict="wrong" />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('wrong');
    expect(chip(el).textContent).toBe('1 wrong character, 1 extra');
    expect(chip(el).dataset.icon).toBe('close');
    expect(marks(el)).toEqual(['我:wrong', '很:extra', '好:right']);
    const missing = render(<YouSaidRow transcript="我明天去北" correct="我明天去北京" verdict="wrong" />);
    expect(chip(missing).textContent).toBe('Missing 京 at the end');
    expect(missing.querySelector('.spoken-mark--missing')?.textContent).toBe('京');
    expect(q(el, 'you-said-play')).toBeNull();
  });

  it('contains: ≈ Contains the answer, the answer’s characters right, the words around it plain', () => {
    const el = render(<YouSaidRow transcript="他长得很好" correct="长得" verdict="contains" />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('contains');
    expect(chip(el).textContent).toBe('Contains the answer');
    expect(marks(el)).toEqual(['他:plain', '长:right', '得:right', '很:plain', '好:plain']);
  });

  it('the word used in a sentence on an English → 汉字 card (`sentence`): ✓ Used in a sentence, all in ink, no ✎', () => {
    const el = render(<YouSaidRow transcript="你需要请假" correct="请假" verdict="contains" onCoach={() => {}} sentence />);
    expect(q(el, 'spoken-result')!.dataset.state).toBe('sentence');
    expect(chip(el).textContent).toBe('Used in a sentence');
    expect(chip(el).dataset.icon).toBe('check');
    expect(marks(el)).toEqual(['你:right', '需:right', '要:right', '请:right', '假:right']);
    expect(q(el, 'you-said-coach')).toBeNull();
    expect(q(el, 'spoken-result-label')!.textContent).toContain('Used in a sentence.');
    // Not a contains verdict: `sentence` changes nothing.
    const wrong = render(<YouSaidRow transcript="我去商店" correct="请假" verdict="wrong" sentence />);
    expect(wrong.querySelectorAll('[data-testid="spoken-result"]')[0]!.getAttribute('data-state')).toBe('wrong');
  });

  it('the visible parts are hidden from screen readers; the label says it all', () => {
    const el = render(<YouSaidRow transcript="猫" correct="狼" verdict="wrong" />);
    expect(el.querySelector('.spoken-result-said')!.getAttribute('aria-hidden')).toBe('true');
    expect(chip(el).getAttribute('aria-hidden')).toBe('true');
    expect(q(el, 'spoken-result-label')!.textContent).toBe('You said 猫 (māo). Didn’t match. 猫 instead of 狼. Wrong: 猫.');
  });
});

/**
 * The study card's row against what he was trying to say (Jerome, Dec 2026, 困惑: "we could just have the correct answer
 * there … I want to see it diffed against that"): the second line is the target, never his transcript's pinyin.
 */
describe('YouSaidRow target', () => {
  const marks = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.spoken-mark')].map((m) => `${m.textContent}:${m.dataset.mark}${m.dataset.word ? ':word' : ''}`);
  const EXAMPLE = { key: 's1', hanzi: '这道数学题让我很困惑。', pinyin: 'Zhè dào shùxuétí ràng wǒ hěn kùnhuò.' };

  it('a picked example, the word missed: "Used 混乱 instead of 困惑", his take diffed against the sentence, the sentence under it', () => {
    const play = vi.fn();
    const el = render(
      <YouSaidRow
        transcript="这道数学题让我很混乱"
        correct="困惑"
        verdict="wrong"
        onCoach={() => {}}
        target={{ cardType: 'meaning_to_hanzi', pinyin: 'kùnhuò', example: EXAMPLE, onPlayExample: play }}
      />,
    );
    expect(q(el, 'spoken-result')!.dataset.state).toBe('wrong');
    expect(q(el, 'spoken-result-chip')!.textContent).toBe('Used 混乱 instead of 困惑');
    expect(marks(el).slice(-3)).toEqual(['混:wrong:word', '乱:wrong:word', '。:plain']);
    expect(q(el, 'spoken-result-target')!.dataset.kind).toBe('example');
    expect(q(el, 'spoken-result-target-hanzi')!.textContent).toBe('这道数学题让我很困惑。');
    expect(q(el, 'spoken-result-target-word')!.textContent).toBe('困惑');
    expect(q(el, 'spoken-result-target-pinyin')!.textContent).toContain('kùnhuò');
    // Never his transcript's pinyin as the second line: it waits behind a tap on what he said.
    expect(q(el, 'spoken-result-pinyin')).toBeNull();
    act(() => q(el, 'spoken-result-hanzi')!.click());
    expect(q(el, 'spoken-result-pinyin')!.textContent).toMatch(/hùn ?luàn/); // by word once the segmenter is loaded
    act(() => q(el, 'spoken-result-target-play')!.click());
    expect(play).toHaveBeenCalledTimes(1);
    expect(q(el, 'you-said-coach')).not.toBeNull();
    expect(q(el, 'spoken-result-label')!.textContent).toContain('Used 混乱 instead of 困惑. Wrong: 混乱. The example: 这道数学题让我很困惑。.');
  });

  it('the word used in the example: the row keeps the sentence tone, the marks say how it differs from the example', () => {
    const el = render(
      <YouSaidRow transcript="这个问题让我很困惑" correct="困惑" verdict="contains" sentence sentenceTone="right" target={{ cardType: 'meaning_to_hanzi', pinyin: 'kùnhuò', example: EXAMPLE }} />,
    );
    expect(q(el, 'spoken-result')!.dataset.state).toBe('sentence');
    expect(q(el, 'spoken-result-chip')!.textContent).toBe('Good sentence');
    expect(marks(el).filter((m) => m.endsWith(':word'))).toEqual(['困:right:word', '惑:right:word']);
    expect(marks(el).some((m) => m.includes(':wrong') || m.includes(':missing'))).toBe(true);
    expect(q(el, 'spoken-result-target-hanzi')!.textContent).toBe('这道数学题让我很困惑。');
  });

  it('no example: the card\'s word is the target — shown when it didn\'t match, its pinyin beside it', () => {
    const el = render(<YouSaidRow transcript="朗" correct="狼" verdict="close" target={{ cardType: 'meaning_to_hanzi', pinyin: 'láng' }} />);
    expect(q(el, 'spoken-result-chip')!.textContent).toBe('Tone off on 狼');
    expect(q(el, 'spoken-result-target')!.dataset.kind).toBe('word');
    expect(q(el, 'spoken-result-target-hanzi')!.textContent).toBe('狼');
    expect(q(el, 'spoken-result-target-pinyin')!.textContent).toBe('láng');
    expect(q(el, 'spoken-result-target-word')).toBeNull();
    expect(q(el, 'spoken-result-pinyin')).toBeNull();
    expect(q(el, 'spoken-result-label')!.textContent).toBe('You said 朗 (lǎng). Close. Tone off on 狼. Tone off: 朗. Answer: 狼.');
    // A match needs no second copy of the answer; his pinyin stays.
    const match = render(<YouSaidRow transcript="狼" correct="狼" verdict="exact" target={{ cardType: 'meaning_to_hanzi', pinyin: 'láng' }} />);
    expect(q(match, 'spoken-result-target')).toBeNull();
    expect(q(match, 'spoken-result-pinyin')!.textContent).toBe('láng');
  });
});
