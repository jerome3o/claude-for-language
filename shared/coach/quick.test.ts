import { describe, expect, it } from 'vitest';
import { instantRoute, type InstantSignals } from '../instant-feedback/instant';
import { firedIssues, issuePills, parseIssueProbs, INSTANT_ISSUE_THRESHOLD } from '../instant-feedback/issues';
import {
  coachCheckingLine, coachInstantRequest, emptyQuickChain, parseCoachMode, parseQuickChain, quickAddAttempt, quickAddHint,
  quickFinishLabel, quickFinished, quickHelpLabel, quickIssuePills, quickMainPill, quickNextHelp, quickPassed, quickShowAnswer,
  quickLiteralLine, quickLiteralReading, quickTranslationLine, type QuickHelp,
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
