import { describe, expect, it } from 'vitest';
import { instantRoute, type InstantSignals } from '../instant-feedback/instant';
import { firedIssues, issuePills, parseIssueProbs, INSTANT_ISSUE_THRESHOLD } from '../instant-feedback/issues';
import {
  coachCheckingLine, coachInstantRequest, emptyQuickChain, parseCoachMode, parseQuickChain, quickAddAttempt, quickAddHint,
  quickFinishLabel, quickFinished, quickHelpLabel, quickIssuePills, quickMainPill, quickNextHelp, quickPassed, quickShowAnswer,
  quickLiteralLine, quickLiteralReading, quickTranslationLine, type QuickHelp,
  quickFreshReason, quickSentenceOverlap, quickStale, quickTouch, QUICK_SAME_SENTENCE_MIN, QUICK_STALE_MS, type QuickChain,
} from './quick';

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };
const clean = instantRoute(CLEAN);
const quietUnsure = instantRoute({ ...CLEAN, natural: 3, p_better: 0.3 });
const minor = instantRoute({ ...CLEAN, understandable: 3, errors: 'minor', p_better: 0.4 });
const unnatural = instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 });
const garbled = instantRoute({ ...CLEAN, meaning: 'partly', understandable: 1, natural: 1, errors: 'serious', p_better: 0.97 });
const meaningOff = instantRoute({ ...CLEAN, meaning: 'no', p_meaning_yes: 0.05, p_better: 0.9 });

describe('coachInstantRequest', () => {
  it('needs Chinese; carries the meaning and how it was said', () => {
    expect(coachInstantRequest('hello')).toBeNull();
    expect(coachInstantRequest(' 我去银行 ')).toEqual({ surface: 'coach_check', answer: '我去银行' });
    expect(coachInstantRequest('我去银行', { spoken: true, meaning: ' I go to the bank ' })).toEqual({ surface: 'coach_check', answer: '我去银行', input: 'spoken', prompt_en: 'I go to the bank' });
    expect(coachInstantRequest('我去银行', { meaning: 'x'.repeat(300) })!.prompt_en!.length).toBe(200);
  });
});

describe('coachCheckingLine (Full mode, while Claude checks)', () => {
  it('clean → Looks natural · Claude is checking…', () => {
    expect(coachCheckingLine(clean)).toEqual({ kind: 'clean', label: 'Looks natural · Claude is checking…' });
  });
  it('flagged → its chips + the note', () => {
    const l = coachCheckingLine(garbled);
    expect(l?.kind).toBe('flagged');
    expect(l && l.kind === 'flagged' ? l.chips.map((c) => c.id) : []).toEqual(['hard_to_follow', 'something_off']);
    expect(l && l.kind === 'flagged' ? l.note : '').toBe('Claude is checking…');
  });
  it('a quiet unsure read (fully clear, no error) also looks natural', () => {
    expect(coachCheckingLine(quietUnsure)?.kind).toBe('clean');
  });
  it('unsure with a slip / no read / Claude done → nothing', () => {
    expect(coachCheckingLine(minor)).toBeNull();
    expect(coachCheckingLine(null)).toBeNull();
    expect(coachCheckingLine(garbled, { claudeDone: true })).toBeNull();
    expect(coachCheckingLine(clean, { claudeDone: true })).toBeNull();
  });
});

describe('quick check: the main pill', () => {
  it('passed = clean or quiet unsure', () => {
    expect(quickPassed(clean)).toBe(true);
    expect(quickPassed(quietUnsure)).toBe(true);
    expect(quickPassed(minor)).toBe(false);
    expect(quickPassed(unnatural)).toBe(false);
    expect(quickPassed(null)).toBe(false);
  });
  it('✓ Natural / Not quite yet amber / red', () => {
    expect(quickMainPill(clean)).toEqual({ label: '✓ Natural', tone: 'good' });
    expect(quickMainPill(minor)).toEqual({ label: 'Not quite yet', tone: 'amber' });
    expect(quickMainPill(unnatural)).toEqual({ label: 'Not quite yet', tone: 'amber' });
    expect(quickMainPill(garbled)?.tone).toBe('red');
    expect(quickMainPill(meaningOff)?.tone).toBe('red');
    expect(quickMainPill(null)).toBeNull();
  });
});

describe('issue pills', () => {
  it('fire over their threshold, most confident first, ties in catalogue order', () => {
    expect(firedIssues({ word_order: 0.79, aspect: 0.9, de: 0.95, unnatural: 0.69 })).toEqual(['de', 'aspect']);
    expect(firedIssues({ negation: 0.8, word_order: 0.8 })).toEqual(['word_order', 'negation']);
    expect(firedIssues({ word_order: INSTANT_ISSUE_THRESHOLD.word_order })).toEqual(['word_order']);
    expect(firedIssues(null)).toEqual([]);
  });
  it('meaning first, at most three, the rubric flags when nothing fired', () => {
    expect(issuePills(meaningOff, { word_order: 0.9, aspect: 0.9, de: 0.9 }, { meaningGiven: true }).map((p) => p.label))
      .toEqual(['Meaning off', 'Word order?', '了 / 过 / 着?']);
    expect(issuePills(meaningOff, {}, {}).map((p) => p.label)).toEqual(['Doesn’t quite make sense', 'Could be more natural']);
    expect(issuePills(garbled, {}).map((p) => p.id)).toEqual(['hard_to_follow', 'something_off', 'more_natural']);
    expect(issuePills(unnatural, { measure_word: 0.71 }).map((p) => p.id)).toEqual(['measure_word']);
    expect(quickIssuePills(clean, { word_order: 0.99 }, false)).toEqual([]);
  });
  it('parses a received map field by field', () => {
    expect(parseIssueProbs({ word_order: 1.4, de: -1, bogus: 0.9, aspect: 'x', negation: 0.5 })).toEqual({ word_order: 1, de: 0, negation: 0.5 });
    expect(parseIssueProbs(null)).toEqual({});
    expect(parseIssueProbs([0.5])).toEqual({});
  });
});

describe('quick check: the chain', () => {
  it('hints on demand: where → what kind → the fix → the answer; kept across tries', () => {
    let c = quickAddAttempt(emptyQuickChain(), { text: '我吃了饭先', result: unnatural });
    expect(quickHelpLabel(c)).toBe('💡 Hint');
    expect(quickNextHelp(c)).toEqual({ kind: 'hint', level: 1 });
    c = quickAddHint(c, 1, 'Look at 先');
    expect(quickAddHint(c, 3, 'skip')).toBe(c);
    expect(quickHelpLabel(c)).toBe('💡 Another hint');
    c = quickAddAttempt(c, { text: '我吃饭了先', result: minor });
    expect(c.hints).toEqual([{ level: 1, text: 'Look at 先', attempt: 1 }]);
    c = quickAddHint(c, 2, '先 goes before the verb');
    c = quickAddHint(c, 3, '先吃饭');
    expect(c.hints.map((h) => h.attempt)).toEqual([1, 2, 2]);
    expect(quickNextHelp(c)).toEqual({ kind: 'answer' });
    expect(quickHelpLabel(c)).toBe('💡 Show the answer');
    expect(quickShowAnswer(c, '  ')).toBe(c);
    c = quickShowAnswer(c, '我先吃了饭。', 'Wǒ xiān chī le fàn.');
    expect(c.answer).toEqual({ text: '我先吃了饭。', pinyin: 'Wǒ xiān chī le fàn.', attempt: 2 });
    expect(quickHelpLabel(c)).toBeNull();
    c = quickAddAttempt(c, { text: '我先吃饭了', result: clean });
    expect(quickFinished(c)).toBe(true);
    expect(quickHelpLabel(c)).toBeNull();
    expect(quickFinishLabel(c.attempts.length)).toBe('✓ Natural — on try 3');
    expect(quickFinishLabel(1)).toBe('✓ Natural — first try');
    // Next sentence: a finished chain starts over.
    const n = quickAddAttempt(c, { text: '你好', result: unnatural });
    expect(n.attempts.length).toBe(1);
    expect(n.hints).toEqual([]);
    expect(n.answer).toBeNull();
  });
  it('mode + stored chain', () => {
    expect(parseCoachMode('quick')).toBe('quick');
    expect(parseCoachMode('x')).toBe('full');
    const c = parseQuickChain({ attempts: [{ text: '我', result: null }, { text: '' }, 3], hints: [{ level: 2, text: 'h', attempt: 1 }, { level: 4, text: 'x' }], answer: { text: '我们' } }, () => null);
    expect(c).toEqual({ attempts: [{ text: '我', result: null, issues: null }], hints: [{ level: 2, text: 'h', attempt: 1 }], answer: { text: '我们', pinyin: '', attempt: 1 } });
    expect(parseQuickChain(null, () => null)).toEqual(emptyQuickChain());
  });
});

describe('what he said, in English', () => {
  const help = (over: Partial<QuickHelp>): QuickHelp => ({
    explanation: 'e', hints: ['a', 'b', 'c'], corrected: '我最近看了很多视频。', corrected_pinyin: '', ok: false, ...over,
  });
  it('the translation line under ✓ Natural: quoted once, quiet when missing', () => {
    expect(quickTranslationLine(help({ ok: true, translation: "  I've been watching a lot of videos lately. " }))).toBe("“I've been watching a lot of videos lately.”");
    expect(quickTranslationLine(help({ translation: '"I ate first."' }))).toBe('“I ate first.”');
    expect(quickTranslationLine(help({ translation: '“ ”' }))).toBeNull();
    expect(quickTranslationLine(help({}))).toBeNull();
    expect(quickTranslationLine(null)).toBeNull();
  });
  it('the literal reading: both lines, a meaningful mistake, never the answer', () => {
    const h = help({ literal_reading: '‘Lately I caught sight of a lot of videos.’', literal_why: '看到 means “caught sight of”, not watching on purpose.' });
    const lit = quickLiteralReading(h, ['unnatural']);
    expect(lit).toEqual({ reading: 'Lately I caught sight of a lot of videos.', why: '看到 means “caught sight of”, not watching on purpose.' });
    expect(quickLiteralLine(lit!)).toBe('What you wrote reads as: ‘Lately I caught sight of a lot of videos.’');
    expect(quickLiteralReading(h, [])).not.toBeNull();
    expect(quickLiteralReading(h, ['aspect', 'de'])).toBeNull(); // only small grammar-word slips
    expect(quickLiteralReading(h, ['aspect', 'word_order'])).not.toBeNull();
    expect(quickLiteralReading({ ...h, ok: true }, [])).toBeNull();
    expect(quickLiteralReading({ ...h, literal_why: null }, [])).toBeNull();
    expect(quickLiteralReading({ ...h, literal_reading: '  ' }, [])).toBeNull();
    expect(quickLiteralReading({ ...h, literal_why: 'Say 我最近看了很多视频 instead.' }, [])).toBeNull(); // a spoiler
  });
  it('the literal rides on the first hint of its attempt only, and is kept', () => {
    const lit = { reading: 'I caught sight of it.', why: '看到 = spotted.' };
    let c = quickAddAttempt(emptyQuickChain(), { text: '我看到了', result: unnatural });
    c = quickAddHint(c, 1, 'Look at 看到', lit);
    expect(c.hints[0]).toEqual({ level: 1, text: 'Look at 看到', attempt: 1, literal: lit });
    c = quickAddHint(c, 2, 'A word choice', lit);
    expect(c.hints[1].literal).toBeUndefined();
    c = quickAddAttempt(c, { text: '我看见了', result: unnatural });
    c = quickAddHint(c, 3, '…看…', { reading: 'I saw it.', why: '看见 = saw.' });
    expect(c.hints[2]).toMatchObject({ attempt: 2, literal: { reading: 'I saw it.' } });
    const back = parseQuickChain(JSON.parse(JSON.stringify(c)), () => unnatural);
    expect(back.hints).toEqual(c.hints);
    expect(parseQuickChain({ attempts: [], hints: [{ level: 1, text: 'h', attempt: 1, literal: { reading: '', why: 'x' } }] }, () => null).hints[0].literal).toBeUndefined();
  });
});

describe('a new sentence, a new page', () => {
  const NOW = 1_800_000_000_000;
  const OLD = '我很期待要中国的爱好';
  const chainOf = (texts: string[], last = unnatural, at: number | null = NOW - 60_000): QuickChain => {
    let c = emptyQuickChain();
    texts.forEach((t, i) => { c = quickAddAttempt(c, { text: t, result: i === texts.length - 1 ? last : unnatural, issues: null }); });
    c = quickAddHint(c, 1, 'Where … 期待 + 要', null);
    return at === null ? c : quickTouch(c, at);
  };

  it('overlap: the Dice coefficient over characters, punctuation and case ignored', () => {
    expect(quickSentenceOverlap('我去银行', '我去银行。')).toBe(1);
    expect(quickSentenceOverlap('', '')).toBe(1);
    expect(quickSentenceOverlap('你好', '')).toBe(0);
    expect(quickSentenceOverlap('看YouTube', '看youtube！')).toBe(1);
    expect(quickSentenceOverlap('你好', '您好')).toBe(0.5);
    // Multisets: 谢谢 shares one 谢 with 多谢.
    expect(quickSentenceOverlap('谢谢', '多谢')).toBe(0.5);
    expect(quickSentenceOverlap(OLD, '住在新西兰怎么感受？')).toBe(0);
  });

  it('genuine edits of the last try continue the chain', () => {
    const edits: [string, string][] = [
      [OLD, '我很期待学中国的爱好'], // a word swapped
      [OLD, '我很期待有一个中国的爱好'], // words added
      ['我吃了饭先', '我先吃了饭'], // reordered
      ['我在家里看书', '我再家里看书'], // a character slip
      ['你好', '您好'], // a 2-character phrase, one swapped
      ['住在新西兰怎么感受？', '住在新西兰感觉怎么样？'],
      ['我昨天去了商店', '我昨天去商店买东西了'],
      ['我最近看到了很多YouTube视频', '我最近看了很多YouTube视频'],
    ];
    for (const [a, b] of edits) {
      expect(quickSentenceOverlap(a, b), `${a} → ${b}`).toBeGreaterThanOrEqual(QUICK_SAME_SENTENCE_MIN);
      expect(quickFreshReason(chainOf([a]), b, { now: NOW }), `${a} → ${b}`).toBeNull();
    }
  });

  it('a clearly different sentence in the box starts fresh', () => {
    const different: [string, string][] = [
      [OLD, '住在新西兰怎么感受？'], // Jerome's screenshot
      ['我昨天去了商店', '我想吃饭了'], // only 我 + 了 in common
      ['今天天气很好', '这本书多少钱'],
      ['你好', '谢谢'],
    ];
    for (const [a, b] of different) {
      expect(quickSentenceOverlap(a, b), `${a} → ${b}`).toBeLessThan(QUICK_SAME_SENTENCE_MIN);
      expect(quickFreshReason(chainOf([a]), b, { now: NOW }), `${a} → ${b}`).toBe('different');
    }
    // Compared with the LAST try only.
    expect(quickFreshReason(chainOf(['今天天气很好', '这本书多少钱']), '这本书多少钱呢', { now: NOW })).toBeNull();
  });

  it('handed in from outside → always fresh; nothing on the page → no reason for the box', () => {
    expect(quickFreshReason(chainOf([OLD]), '我很期待学中国的爱好', { handedIn: true, now: NOW })).toBe('handed_in');
    expect(quickFreshReason(emptyQuickChain(), '住在新西兰', { handedIn: true, now: NOW })).toBe('handed_in');
    expect(quickFreshReason(emptyQuickChain(), '住在新西兰', { now: NOW })).toBeNull();
  });

  it('after ✓ Natural any sentence is a new one', () => {
    expect(quickFreshReason(chainOf([OLD, '我很期待学中国的爱好'], clean), '我很期待学中国的爱好', { now: NOW })).toBe('finished');
  });

  it('stale: over an hour since the last activity, or no stamp (an older chain)', () => {
    expect(quickStale(emptyQuickChain(), NOW)).toBe(false);
    expect(quickStale(chainOf([OLD], unnatural, NOW - QUICK_STALE_MS), NOW)).toBe(false);
    expect(quickStale(chainOf([OLD], unnatural, NOW - QUICK_STALE_MS - 1), NOW)).toBe(true);
    expect(quickStale(chainOf([OLD], unnatural, null), NOW)).toBe(true);
    // An edit of the last try on a stale chain is still a fresh page.
    expect(quickFreshReason(chainOf([OLD], unnatural, NOW - 2 * QUICK_STALE_MS), '我很期待学中国的爱好', { now: NOW })).toBe('stale');
  });

  it('the stamp survives storage', () => {
    const c = quickTouch(chainOf([OLD]), NOW);
    expect(parseQuickChain(JSON.parse(JSON.stringify(c)), (r) => r as never).at).toBe(NOW);
    expect(parseQuickChain({ attempts: [{ text: OLD, result: null }], at: 'x' }, () => null).at).toBeUndefined();
  });
});
