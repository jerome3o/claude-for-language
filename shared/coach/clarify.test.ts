import { describe, expect, it } from 'vitest';
import { clarifyChips, COACH_CLARIFY_SKIP, isClarifySkip, normalizeClarification, openClarification, parseClarification } from './clarify';

const clarifyJson = (options: unknown[] = ['A friend', 'Someone I don’t know']) =>
  JSON.stringify({ kind: 'clarify', clarify: { originalInput: 'Can you help me?', question: 'Who are you asking?', options } });

describe('normalizeClarification', () => {
  it('keeps a question with 2–4 readings, trimmed and de-duplicated', () => {
    const c = normalizeClarification({ question: '  Who are you asking? ', options: [' A friend ', 'a friend.', 'A stranger', 'Your boss', 'Your teacher', 'A child'] }, ' Can you help me? ');
    expect(c).toEqual({ originalInput: 'Can you help me?', question: 'Who are you asking?', options: ['A friend', 'A stranger', 'Your boss', 'Your teacher'] });
  });

  it('drops "Just translate it" (the apps add it) and refuses fewer than two readings', () => {
    expect(normalizeClarification({ question: 'Who?', options: ['A friend', 'Just translate it'] }, 'x')).toBeNull();
    expect(normalizeClarification({ question: '', options: ['a', 'b'] }, 'x')).toBeNull();
    expect(normalizeClarification(null, 'x')).toBeNull();
    expect(normalizeClarification({ question: 'Q', options: 'a, b' }, 'x')).toBeNull();
  });
});

describe('openClarification', () => {
  it('is the last message while it is a finished clarification', () => {
    const rows = [
      { role: 'user', content_type: 'text', content: 'Can you help me?', status: null },
      { role: 'assistant', content_type: 'analysis', content: clarifyJson(), status: null },
    ];
    expect(openClarification(rows)?.options).toEqual(['A friend', 'Someone I don’t know']);
  });

  it('is gone once answered, while pending, or for any other analysis', () => {
    const q = { role: 'assistant', content_type: 'analysis', content: clarifyJson(), status: null };
    expect(openClarification([q, { role: 'user', content_type: 'text', content: 'A friend', status: null }])).toBeNull();
    expect(openClarification([{ ...q, status: 'pending' }])).toBeNull();
    expect(openClarification([{ ...q, content: JSON.stringify({ kind: 'english', translation: {} }) }])).toBeNull();
    expect(openClarification([{ ...q, content_type: 'text' }])).toBeNull();
    expect(openClarification([])).toBeNull();
  });
});

describe('chips', () => {
  it('each reading, then Just translate it', () => {
    expect(clarifyChips(parseClarification(clarifyJson())!)).toEqual(['A friend', 'Someone I don’t know', COACH_CLARIFY_SKIP]);
  });

  it('recognises the skip answer', () => {
    expect(isClarifySkip('Just translate it')).toBe(true);
    expect(isClarifySkip(' just translate it. ')).toBe(true);
    expect(isClarifySkip('A friend')).toBe(false);
  });
});
