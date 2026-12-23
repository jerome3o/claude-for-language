/**
 * What the story generator asks Claude (services/graded-reader.ts), with the Anthropic client mocked.
 *
 * - "known" stories (the learner has plenty of learned words) keep EXACTLY the request they always had: the
 *   snapshots below were recorded from the code before "level" stories existed, so a change to them is a change
 *   for every existing account.
 * - "level" stories (a new account; services/story-words.ts) never contradict themselves: no "ONLY the listed
 *   vocabulary" rule in either prompt, the level's everyday words, the learner's request in their own words.
 * - Both send the same call parameters; only the two prompt texts differ.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async (params: Record<string, unknown>) => {
        sent.push(params);
        return {
          stop_reason: 'tool_use',
          content: [{
            type: 'tool_use', id: 't1', name: 'create_story',
            input: { title_chinese: '小猫', title_english: 'Kitten', characters: {}, locations: {}, pages: [{ content_chinese: '小猫在家。', content_pinyin: 'Xiǎomāo zài jiā.', content_english: 'The kitten is home.', image_prompt: 'A kitten' }] },
          }],
        };
      },
    };
  },
}));

import { generateStory } from '../graded-reader';

const WORDS = [
  { hanzi: '猫', pinyin: 'māo', english: 'cat' },
  { hanzi: '学校', pinyin: 'xuéxiào', english: 'school' },
];
const DUE = [{ hanzi: '银行', pinyin: 'yínháng', english: 'bank' }];

type Sent = { model: string; system: string; messages: Array<{ content: string }> };
/** The one request made: its prompts, and everything else (the model id is compared, never written down here). */
function request() {
  expect(sent).toHaveLength(1);
  const { model, system, messages, ...rest } = sent[0] as unknown as Sent & Record<string, unknown>;
  expect(messages).toHaveLength(1);
  return { model, system, user: messages[0].content, rest };
}

beforeEach(() => {
  sent.length = 0;
});

describe('known-words stories: the request is unchanged', () => {
  it('a topic', async () => {
    await generateStory('k', WORDS, 'a day at the park', 'elementary');
    const { system, user, rest } = request();
    expect(system).toMatchSnapshot('system');
    expect(user).toMatchSnapshot('user');
    expect(rest).toMatchSnapshot('call parameters');
  });

  it('no topic', async () => {
    await generateStory('k', WORDS);
    expect(request().user).toMatchSnapshot();
  });

  it("today's due words, with lesson notes", async () => {
    await generateStory('k', WORDS, undefined, 'beginner', { targetVocabulary: DUE, lessonNotes: '去银行开户' });
    expect(request().user).toMatchSnapshot();
  });

  it('the daily story, anchored on the lesson notes', async () => {
    await generateStory('k', WORDS, undefined, 'beginner', {
      targetVocabulary: DUE, lessonNotes: '去银行开户', anchorOnLessonNotes: true, lens: 'a light mystery', recentStories: ['Kitten (小猫)'],
    });
    const { system, user } = request();
    expect(system).toMatchSnapshot('system');
    expect(user).toMatchSnapshot('user');
  });
});

describe("level stories: the level's words, for a learner with too few of their own", () => {
  /** Anything that would forbid the very words a level story needs. */
  const ONLY = /ONLY the vocabulary|MUST only use|Do not introduce any new vocabulary|vocabulary constraint|within vocabulary|allowed vocabulary|available vocabulary|vocabulary provided/i;

  it('nothing learned: no "only these words" rule anywhere, the level named, the request in their own words', async () => {
    const wish = 'The content can be anything, but the vocab should support ordering food and asking for the bill';
    await generateStory('k', [], wish, 'elementary', { words: 'level' });
    const { system, user } = request();
    expect(`${system}\n${user}`).not.toMatch(ONLY);
    expect(user).toContain(`"""\n${wish}\n"""`);
    expect(user).toContain('which words or grammar the story should practise');
    expect(user).not.toContain('The story should be about:');
    expect(user).toContain('at the "elementary" level');
    expect(user).toContain('HSK 1–2');
    expect(user).toContain('has not learned any words in this app yet');
    expect(user).not.toContain('Words the learner already knows');
    expect(system).toContain('again on later pages');
    expect(system).toMatchSnapshot('system');
    expect(user).toMatchSnapshot('user');
  });

  it('a few known words are preferred, not a limit', async () => {
    await generateStory('k', WORDS, undefined, 'beginner', { words: 'level' });
    const { system, user } = request();
    expect(`${system}\n${user}`).not.toMatch(ONLY);
    expect(user).toContain('Words the learner already knows (prefer these where they fit):\n- 猫 (māo): cat\n- 学校 (xuéxiào): school');
    expect(user).toContain('Choose an everyday topic that suits the level.');
    expect(user).not.toContain('"""');
  });

  it.each([['beginner', 'HSK 1 —'], ['elementary', 'HSK 1–2'], ['intermediate', 'HSK 3–4'], ['advanced', 'up to HSK 5']] as const)('%s → %s', async (level, words) => {
    await generateStory('k', [], undefined, level, { words: 'level' });
    expect(request().user).toContain(words);
  });

  it('with due words and lesson notes it still has no "only" rule', async () => {
    await generateStory('k', WORDS, 'the bank', 'beginner', { words: 'level', targetVocabulary: DUE, lessonNotes: '去银行开户', anchorOnLessonNotes: true });
    const { system, user } = request();
    expect(`${system}\n${user}`).not.toMatch(ONLY);
    expect(user).toContain('银行 (yínháng): bank');
    expect(user).toContain('去银行开户');
  });

  it('sends the same call parameters as a known-words story', async () => {
    await generateStory('k', WORDS, 'x', 'beginner');
    const known = request();
    sent.length = 0;
    await generateStory('k', [], 'x', 'beginner', { words: 'level' });
    const level = request();
    expect(level.model).toBe(known.model);
    expect(level.rest).toEqual(known.rest);
    // The page, character and picture rules are shared text.
    const shared = (s: string) => s.slice(s.indexOf('4. Create 6-10 SHORT pages.')).replace(/- advanced: .*/, '');
    expect(shared(level.system)).toBe(shared(known.system));
  });
});
