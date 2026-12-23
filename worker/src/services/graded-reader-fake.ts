/**
 * E2E_TEST_MODE only (and the unit tests): a stand-in for the story generator (services/graded-reader.ts) and for
 * the word chips of its pages (services/reader-words.ts), so an end-to-end test makes a reader and opens it.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { GeneratedStory } from '../types';

type Word = [text: string, pinyin: string, gloss: string];

const PAGES: Array<{ words: Word[]; end: string; english: string; scene: string }> = [
  {
    words: [['今天', 'jīntiān', 'today'], ['是', 'shì', 'is'], ['小美', 'Xiǎoměi', 'Xiaomei'], ['第一天', 'dì yī tiān', 'first day'], ['上班', 'shàngbān', 'go to work']],
    end: '。', english: "Today is Xiaomei's first day at work.", scene: 'Xiaomei at the door of an office building in the morning',
  },
  {
    words: [['她', 'tā', 'she'], ['很', 'hěn', 'very'], ['早', 'zǎo', 'early'], ['去', 'qù', 'go to'], ['公司', 'gōngsī', 'company']],
    end: '。', english: 'She goes to the company very early.', scene: 'Xiaomei on an empty morning street',
  },
  {
    words: [['公司', 'gōngsī', 'company'], ['里', 'lǐ', 'inside'], ['没有', 'méiyǒu', 'there is no'], ['人', 'rén', 'person']],
    end: '。', english: 'There is nobody in the company.', scene: 'A quiet, empty office',
  },
  {
    words: [['小美', 'Xiǎoměi', 'Xiaomei'], ['想', 'xiǎng', 'think'], ['今天', 'jīntiān', 'today'], ['是', 'shì', 'is'], ['星期天', 'xīngqītiān', 'Sunday']],
    end: '！', english: 'Xiaomei thinks: today is Sunday!', scene: 'Xiaomei looking at a wall calendar, surprised',
  },
];

const textOf = (p: (typeof PAGES)[number]) => p.words.map((w) => w[0]).join('') + p.end;

export function fakeStory(): GeneratedStory {
  return {
    title_chinese: '小美第一天上班',
    title_english: "Xiaomei's First Day at Work",
    characters: { 小美: 'a woman in her twenties with short black hair and a blue coat' },
    locations: { 公司: 'a small, bright office' },
    pages: PAGES.map((p) => ({
      content_chinese: textOf(p),
      content_pinyin: p.words.map((w) => w[1]).join(' ') + (p.end === '！' ? '!' : '.'),
      content_english: p.english,
      characters_in_scene: ['小美'],
      location: '公司',
      image_prompt: p.scene,
    })),
  };
}

/** Haiku's word split, for the pages of `fakeStory` (any other text gets no words: one character per chip). */
export function fakeStoryWordsClient(): Pick<Anthropic, 'messages'> {
  return {
    messages: {
      create: async (params: Anthropic.MessageCreateParamsNonStreaming) => {
        const asked = String(params.messages[0]?.content ?? '');
        const page = PAGES.find((p) => asked.includes(textOf(p)));
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'fake', name: 'split_words', input: { words: (page?.words ?? []).map(([text, pinyin, gloss]) => ({ text, pinyin, gloss })) } }],
        };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
}
