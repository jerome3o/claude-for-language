import { describe, it, expect } from 'vitest';
import {
  sentencePractiseMode, sentenceTake, sentencePractiseResult, sentencePractiseVia, showCheckOnline,
  sentenceAnswerCheckInput, sentenceGate, sentenceGateLabel, sentenceStopBar,
  SENTENCE_GATE_TARGET,
  sentenceRowStart, sentenceRowStep, sentenceRowResult, sentenceRowCountsForGate, sentenceRowVia, sentenceRowClaudeUse,
  sentenceRowView, sentenceRowLine, type SentenceRowEvent,
} from './sentencePractise';
import { instantRoute, type InstantSignals } from '../instant-feedback/instant';

describe('sentencePractiseMode', () => {
  it('reads a row whose Chinese is up, translates an English-first row with the Chinese hidden', () => {
    expect(sentencePractiseMode({ englishFirst: false, hanziShown: false, translation: 'x' })).toBeNull();
    expect(sentencePractiseMode({ englishFirst: false, hanziShown: true, translation: null })).toBe('read');
    expect(sentencePractiseMode({ englishFirst: true, hanziShown: false, translation: 'I go to the bank.' })).toBe('translate');
    expect(sentencePractiseMode({ englishFirst: true, hanziShown: true, translation: 'I go.' })).toBe('read');
    expect(sentencePractiseMode({ englishFirst: true, hanziShown: false, translation: '  ' })).toBeNull();
  });
});

describe('sentenceTake', () => {
  it('judges a read take like the Coach practise (homophones right, tones close)', () => {
    const t = sentenceTake('read', '我去银行。', '我去银行。');
    expect(t.practised.result.state).toBe('match');
    expect(t.askClaude).toBe(false);
    expect(sentencePractiseResult(t.practised, null)).toBe('right');
    expect(sentencePractiseVia(t, false)).toBe('local');
    const close = sentenceTake('read', '我去', '我去银行');
    expect(close.askClaude).toBe(false);
    expect(['close', 'wrong']).toContain(sentencePractiseResult(close.practised, null));
  });
  it('asks Claude about a translate take that is not the sentence', () => {
    const t = sentenceTake('translate', '我要去银行', '我去银行。');
    expect(t.askClaude).toBe(true);
    expect(sentencePractiseResult(t.practised, 'acceptable')).toBe('right');
    expect(sentencePractiseResult(t.practised, 'almost')).toBe('close');
    expect(sentencePractiseResult(t.practised, 'wrong')).toBe('wrong');
    expect(sentencePractiseVia(t, true)).toBe('claude');
    expect(sentencePractiseVia(t, false)).toBe('offline');
    expect(showCheckOnline(t, false, false)).toBe(true);
    expect(showCheckOnline(t, false, true)).toBe(false);
    expect(showCheckOnline(t, true, false)).toBe(false);
  });
  it('never asks Claude about a right translate take or one with no Chinese', () => {
    expect(sentenceTake('translate', '我去银行', '我去银行。').askClaude).toBe(false);
    expect(sentenceTake('translate', 'hello', '我去银行。').askClaude).toBe(false);
  });
  it('reports failed / empty takes', () => {
    expect(sentencePractiseResult(null, null, 'empty')).toBe('empty');
    expect(sentencePractiseResult(null, null, 'failed')).toBe('failed');
    expect(sentencePractiseResult(null, null, null)).toBe('failed');
  });
  it('builds the spoken translate check', () => {
    expect(sentenceAnswerCheckInput({ hanzi: '我去银行。', pinyin: ' wǒ qù yínháng ', translation: ' I go to the bank. ' }, '我要去银行')).toEqual({
      prompt_en: 'I go to the bank.', model_answer: '我去银行。', model_pinyin: 'wǒ qù yínháng', answer: '我要去银行', exercise_type: 'translate', input: 'spoken',
    });
    expect(sentenceAnswerCheckInput({ hanzi: '好', pinyin: null, translation: 'Good' }, '好').model_pinyin).toBeUndefined();
  });
});

describe('sentenceGate', () => {
  const base = { enabled: true, cardType: 'hanzi_to_meaning', sentenceCount: 6, rightKeys: [] as string[] };
  it('locks Good / Easy until two sentences are right', () => {
    expect(sentenceGate(base)).toEqual({ needed: 2, got: 0, locked: true });
    expect(sentenceGate({ ...base, rightKeys: ['a', 'a'] })).toEqual({ needed: 2, got: 1, locked: true });
    expect(sentenceGate({ ...base, rightKeys: ['a', 'b', 'c'] })).toEqual({ needed: 2, got: 2, locked: false });
  });
  it('asks for as many as exist, none when there are none', () => {
    expect(sentenceGate({ ...base, sentenceCount: 1 }).needed).toBe(1);
    expect(sentenceGate({ ...base, sentenceCount: 0 })).toEqual({ needed: 0, got: 0, locked: false });
    expect(sentenceGate({ ...base, sentenceCount: null }).needed).toBe(SENTENCE_GATE_TARGET);
  });
  it('gates the reading, meaning and listening cards, only when on', () => {
    expect(sentenceGate({ ...base, cardType: 'meaning_to_hanzi' }).locked).toBe(true);
    expect(sentenceGate({ ...base, cardType: 'audio_to_hanzi' }).needed).toBe(2);
    expect(sentenceGate({ ...base, cardType: 'other' }).needed).toBe(0);
    expect(sentenceGate({ ...base, enabled: false }).needed).toBe(0);
  });
  it('words the greyed buttons\' accessible label — and says nothing once enough are right (no "unlocked" banner)', () => {
    expect(sentenceGateLabel(sentenceGate({ ...base, rightKeys: ['a'] }))).toBe('Try the sentences first · 1/2 right');
    expect(sentenceGateLabel(sentenceGate({ ...base, sentenceCount: 1 }))).toBe('Try the sentences first · 0/1 right');
    expect(sentenceGateLabel(sentenceGate({ ...base, rightKeys: ['a', 'b'] }))).toBeNull();
    expect(sentenceGateLabel(sentenceGate({ ...base, enabled: false }))).toBeNull();
  });
});

describe('stopping a take is intentional', () => {
  it('the pinned bar: Stop while recording, Checking while judged, none otherwise', () => {
    expect(sentenceStopBar(true, false)).toBe('stop');
    expect(sentenceStopBar(false, true)).toBe('checking');
    expect(sentenceStopBar(false, false)).toBeNull();
  });
});

describe('instant read first on a sentence row (Jerome: 今天我请客 for "Today I\'m treating everyone to a meal")', () => {
  const sig = (o: Partial<InstantSignals> = {}): InstantSignals => ({
    meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05, ...o,
  });
  const clean = instantRoute(sig());
  const quietUnsure = instantRoute(sig({ p_better: 0.3 }));
  const yellow = instantRoute(sig({ natural: 2, p_better: 0.85 }));
  const minor = instantRoute(sig({ errors: 'minor', p_better: 0.3 }));
  const meaningOff = instantRoute(sig({ meaning: 'no', p_meaning_yes: 0.05, p_better: 0.9 }));
  const hard = instantRoute(sig({ meaning: 'partly', understandable: 1, natural: 1, errors: 'serious', p_better: 0.97 }));
  const take = sentenceTake('translate', '今天我请客', '今天我请客吃饭。');
  const run = (...events: SentenceRowEvent[]) => events.reduce(sentenceRowStep, sentenceRowStart());

  it('asks Claude about the shorter take (not the sentence on the device), the card word as the focus', () => {
    expect(take.askClaude).toBe(true);
    const input = sentenceAnswerCheckInput({ hanzi: '今天我请客吃饭。', translation: "Today I'm treating everyone to a meal" }, take.practised.said, ' 请客 ');
    expect(input.focus).toBe('请客');
    expect(sentenceAnswerCheckInput({ hanzi: '好' }, '很好').focus).toBeUndefined();
  });

  it('a quiet read decides at once: green, right for the gate, Claude dropped when it lands', () => {
    const first = run({ kind: 'instant', result: clean });
    expect(first.decided).toBe('instant');
    expect(sentenceRowResult(take.practised, first)).toBe('right');
    expect(sentenceRowCountsForGate(take.practised, first)).toBe(true);
    expect(sentenceRowVia(first)).toBe('instant');
    expect(sentenceRowClaudeUse(first)).toBe('pending');
    expect(sentenceRowView(first, { online: true })).toMatchObject({ kind: 'natural', checking: false, line: { tone: 'right', label: 'Natural', pills: [] } });
    // Claude says "almost" later: ignored — the row stays green.
    const later = sentenceRowStep(first, { kind: 'claude', verdict: 'almost' });
    expect(later.decided).toBe('instant');
    expect(sentenceRowResult(take.practised, later)).toBe('right');
    expect(sentenceRowClaudeUse(later)).toBe('ignored');
    // A fully clear unsure read is quiet too.
    expect(run({ kind: 'instant', result: quietUnsure }).decided).toBe('instant');
  });

  it('a yellow read shows at once but waits for Claude, whose verdict replaces it', () => {
    const first = run({ kind: 'instant', result: yellow });
    expect(first.decided).toBeNull();
    expect(sentenceRowResult(take.practised, first)).toBeNull();
    expect(sentenceRowCountsForGate(take.practised, first)).toBe(false);
    const v = sentenceRowView(first, { online: true });
    expect(v).toMatchObject({ kind: 'waiting', checking: true });
    expect(v.line).toEqual({ tone: 'close', label: 'Could be better', pills: [{ id: 'more_natural', label: 'Could be more natural' }] });
    const right = sentenceRowStep(first, { kind: 'claude', verdict: 'acceptable' });
    expect(right.decided).toBe('claude');
    expect(sentenceRowResult(take.practised, right)).toBe('right');
    expect(sentenceRowCountsForGate(take.practised, right)).toBe(true);
    expect(sentenceRowView(right, { online: true })).toMatchObject({ kind: 'claude', line: null });
    expect(sentenceRowClaudeUse(right)).toBe('shown');
    const almost = sentenceRowStep(first, { kind: 'claude', verdict: 'almost' });
    expect(sentenceRowResult(take.practised, almost)).toBe('close');
    expect(sentenceRowCountsForGate(take.practised, almost)).toBe(false);
    // A minor slip: yellow with no pill (the rubric raised no flag).
    expect(sentenceRowLine(minor)).toEqual({ tone: 'close', label: 'Could be better', pills: [] });
  });

  it('red: meaning off / hard to follow are the label, the rest pills', () => {
    expect(sentenceRowLine(meaningOff)).toEqual({ tone: 'wrong', label: 'Meaning off', pills: [{ id: 'more_natural', label: 'Could be more natural' }] });
    expect(sentenceRowLine(hard)).toEqual({
      tone: 'wrong', label: 'Hard to follow',
      pills: [{ id: 'something_off', label: 'Something’s off' }, { id: 'more_natural', label: 'Could be more natural' }],
    });
    expect(sentenceRowLine(null)).toBeNull();
  });

  it('Claude first (a cached check) decides; a later quiet read never flips it', () => {
    const first = run({ kind: 'claude', verdict: 'wrong' });
    expect(first.decided).toBe('claude');
    const later = sentenceRowStep(first, { kind: 'instant', result: clean });
    expect(later.decided).toBe('claude');
    expect(sentenceRowResult(take.practised, later)).toBe('wrong');
  });

  it('the server skipped Claude on its quiet read: green, even over an unsure device read', () => {
    const skipped = run({ kind: 'claude_quiet', instant: clean });
    expect(skipped.decided).toBe('instant');
    expect(sentenceRowClaudeUse(skipped)).toBe('none');
    const over = run({ kind: 'instant', result: minor }, { kind: 'claude_quiet', instant: clean });
    expect(over.decided).toBe('instant');
    expect(sentenceRowView(over, { online: true }).line?.tone).toBe('right');
  });

  it('no Claude: wait for the read, then the device decides with a note', () => {
    const noClaude = run({ kind: 'claude_unavailable' });
    expect(noClaude.decided).toBeNull();
    const offline = sentenceRowStep(noClaude, { kind: 'instant', result: null });
    expect(offline.decided).toBe('device');
    expect(sentenceRowResult(take.practised, offline)).toBe(sentencePractiseResult(take.practised, null));
    expect(sentenceRowVia(offline)).toBe('offline');
    expect(sentenceRowView(offline, { online: false })).toMatchObject({ kind: 'device', line: null, note: 'Checking needs a connection' });
    expect(sentenceRowView(offline, { online: true }).note).toBe('Couldn’t check it right now');
    // A yellow read with Claude failing: the line stays, the device's result (never right here) decides.
    const yellowDevice = run({ kind: 'instant', result: yellow }, { kind: 'claude_unavailable' });
    expect(yellowDevice.decided).toBe('device');
    expect(sentenceRowView(yellowDevice, { online: true }).line?.tone).toBe('close');
    expect(sentenceRowCountsForGate(take.practised, yellowDevice)).toBe(false);
    // …but a quiet read with Claude failing is still green.
    expect(run({ kind: 'claude_unavailable' }, { kind: 'instant', result: clean }).decided).toBe('instant');
  });

  it('a second reply of the same kind is ignored', () => {
    const a = run({ kind: 'instant', result: yellow }, { kind: 'instant', result: clean });
    expect(a.decided).toBeNull();
    const b = run({ kind: 'claude', verdict: 'correct' }, { kind: 'claude', verdict: 'wrong' });
    expect(b.claude).toEqual({ status: 'done', verdict: 'correct' });
  });
});
