import { describe, expect, it } from 'vitest';
import { matchedExampleSentence, matchesExampleSentence } from './exampleMatch';

const EXAMPLES = ['他是一个内心强大的人。', '我们的国家越来越强大。', null, ''];

describe('matchedExampleSentence', () => {
  it('the same sentence: punctuation, spaces and the trailing 。 ignored', () => {
    expect(matchedExampleSentence('他是一个内心强大的人', EXAMPLES)).toBe('他是一个内心强大的人。');
    expect(matchedExampleSentence('我们的国家 越来越强大！', EXAMPLES)).toBe('我们的国家越来越强大。');
  });
  it('homophones by sound (他 / 她 / 它), one swallowed 是 / 的 / 了', () => {
    expect(matchesExampleSentence('她是一个内心强大的人', EXAMPLES)).toBe(true);
    expect(matchesExampleSentence('它是一个内心强大的人', EXAMPLES)).toBe(true);
    expect(matchesExampleSentence('他一个内心强大的人', EXAMPLES)).toBe(true);
  });
  it('numbers said as digits', () => {
    expect(matchesExampleSentence('我有3本书', ['我有三本书。'])).toBe(true);
  });
  it('not the example: more words around it, another sentence, another word', () => {
    expect(matchesExampleSentence('我觉得他是一个内心强大的人', EXAMPLES)).toBe(false);
    expect(matchesExampleSentence('我妈妈是一个很强大的人', EXAMPLES)).toBe(false);
    expect(matchesExampleSentence('我有三本树', ['我有三本书。'])).toBe(false);
  });
  it('nothing to compare', () => {
    expect(matchedExampleSentence('', EXAMPLES)).toBeNull();
    expect(matchedExampleSentence('hello', ['hello'])).toBeNull();
    expect(matchedExampleSentence('他是一个内心强大的人', [])).toBeNull();
  });
});
