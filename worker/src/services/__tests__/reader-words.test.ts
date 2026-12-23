/**
 * Reader word chips against a real SQLite with a mocked Claude: segmenting a
 * page keeps the concat invariant (repairing what Claude returns), a reply
 * covering too little of the page is retried, the lazy backfill only touches
 * the caller's pages that lack current words (the opened reader first), a page
 * edited while Claude was working is not given stale words, the API parses
 * the column, and "More about this word" is cached.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { applyMigrationsFrom, createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { backfillReaderWords, explainReaderWord, fixReaderWordsPinyin, normalizeExplanation, refreshGlossary, repairStoryPunctuation, segmentReader, segmentReaderText, WORDS_PINYIN_CHECK_VERSION } from '../reader-words';
import { applyReaderSpec, readerToSpec } from '../../db/reader-editor-queries';
import { alignReaderWords } from '@shared/reader/words';
import { getGradedReader, getGradedReadersWithPages } from '../../db/queries';

type Reply = Record<string, unknown> | Error;

function fakeClient(replies: Reply[] | ((params: Record<string, any>) => Reply | Promise<Reply>)) {
  const calls: Array<Record<string, any>> = [];
  const client = {
    messages: {
      create: async (params: Record<string, any>) => {
        calls.push(params);
        const next = typeof replies === 'function' ? await replies(params) : replies.shift();
        if (!next) throw new Error('no more replies');
        if (next instanceof Error) throw next;
        return next;
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
  return { client, calls };
}

const toolReply = (input: unknown) => ({ stop_reason: 'tool_use', usage: { output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: 'x', input }] });
const sleep = async () => {};

/** A "Claude" that splits any text one hanzi per word (always covers the page). */
function charSplitter(params: Record<string, any>): Reply {
  const text = String(params.messages[0].content).replace(/^Text:\n/, '');
  return toolReply({ words: Array.from(text).filter((ch) => /\p{Script=Han}/u.test(ch)).map((ch) => ({ text: ch, pinyin: 'x', gloss: `g-${ch}` })) });
}

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

const ME = 'user-1';
const OTHER = 'user-2';

function seed(db: SqliteD1) {
  exec(db, "INSERT INTO users (id, email, name, role) VALUES (?, 'a@example.com', 'A', 'student')", ME);
  exec(db, "INSERT INTO users (id, email, name, role) VALUES (?, 'b@example.com', 'B', 'student')", OTHER);
  const reader = (id: string, user: string, created: string) =>
    exec(db, `INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, source_deck_ids, vocabulary_used, created_at)
      VALUES (?, ?, '故事', 'Story', 'beginner', '[]', '[]', ?)`, id, user, created);
  const page = (id: string, readerId: string, n: number, text: string, words: string | null = null) =>
    exec(db, `INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english, words)
      VALUES (?, ?, ?, ?, '', '', ?)`, id, readerId, n, text, words);
  reader('old', ME, '2026-08-01 00:00:00');
  reader('new', ME, '2026-09-25 00:00:00');
  reader('theirs', OTHER, '2026-09-30 00:00:00');
  page('old-1', 'old', 1, '早上好。', JSON.stringify([{ text: '早上好', pinyin: 'zǎoshang hǎo', gloss: 'good morning' }, { text: '。', pinyin: '', gloss: '' }]));
  page('old-2', 'old', 2, '我叫小徐。', JSON.stringify([{ text: '我叫小王。', pinyin: '', gloss: '' }])); // stale: the text was edited
  page('new-1', 'new', 1, '小徐说："你好！"');
  page('new-2', 'new', 2, '今天我坐火车。');
  page('theirs-1', 'theirs', 1, '他们走了。');
}

const join = (w: Array<{ text: string }> | null | undefined) => (w ?? []).map((x) => x.text).join('');

describe('segmentReaderText', () => {
  it('turns the reply into segments that concatenate to the page, quotes included', async () => {
    const text = '小徐说："你好！"';
    const { client, calls } = fakeClient([toolReply({ words: [
      { text: '小徐', pinyin: 'Xiǎo Xú', gloss: 'Xiao Xu' },
      { text: '说', pinyin: 'shuō', gloss: 'says' },
      { text: '你好！', pinyin: 'nǐ hǎo', gloss: 'hello' },
    ] })]);
    const words = await segmentReaderText('k', text, { client, sleep });
    expect(join(words)).toBe(text);
    expect(words.filter((w) => w.gloss).map((w) => w.text)).toEqual(['小徐', '说', '你好']);
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe('claude-haiku-4-5');
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
    expect(calls[0].tool_choice).toEqual({ type: 'tool', name: 'split_words' });
  });

  it('retries a reply that covers too little of the page, and keeps the last one repaired', async () => {
    const text = '今天我坐火车去上班。';
    const poor = toolReply({ words: [{ text: '今天', pinyin: 'jīntiān', gloss: 'today' }] });
    const { client, calls } = fakeClient([poor, poor]);
    const words = await segmentReaderText('k', text, { client, sleep });
    expect(calls).toHaveLength(2);
    expect(join(words)).toBe(text);
    expect(words[0]).toMatchObject({ text: '今天', gloss: 'today' });
    expect(words.slice(1, 3).map((w) => w.text)).toEqual(['我', '坐']); // per-character fallback
  });

  it('throws when Claude cannot be reached', async () => {
    const { client } = fakeClient([new Error('overloaded'), new Error('overloaded')]);
    await expect(segmentReaderText('k', '你好', { client, sleep })).rejects.toThrow();
  });
});

describe('backfillReaderWords', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
  });

  const stored = (id: string) => db.rows<{ words: string | null }>('SELECT words FROM reader_pages WHERE id = ?', [id])[0].words;

  it('segments only my pages without current words, the opened reader first', async () => {
    const { client, calls } = fakeClient(charSplitter);
    const res = await backfillReaderWords(db, 'k', ME, { readerId: 'old', limit: 1, client, sleep });
    expect(res.pages.map((p) => p.id)).toEqual(['old-2']); // stale words redone, opened reader first
    expect(join(res.pages[0].words)).toBe('我叫小徐。');
    expect(res.remaining).toBe(2);
    expect(calls).toHaveLength(1);

    const rest = await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(rest.pages.map((p) => p.id)).toEqual(['new-1', 'new-2']);
    expect(rest.remaining).toBe(0);
    expect(join(JSON.parse(stored('new-1')!))).toBe('小徐说："你好！"');
    expect(stored('theirs-1')).toBeNull(); // someone else's reader is never touched
    // the page that already had good words was not re-made
    expect(JSON.parse(stored('old-1')!)[0].text).toBe('早上好');

    const none = await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(none).toEqual({ pages: [], remaining: 0 });
  });

  it('leaves a page for later when Claude fails, and counts it as remaining', async () => {
    const { client } = fakeClient(() => new Error('overloaded'));
    const res = await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(res.pages).toEqual([]);
    expect(res.remaining).toBe(3);
    expect(stored('new-1')).toBeNull();
  });

  it('does not store words for a page whose text changed while Claude was working', async () => {
    const { client } = fakeClient((params) => {
      exec(db, "UPDATE reader_pages SET content_chinese = '今天我坐汽车。' WHERE id = 'new-2'");
      return charSplitter(params);
    });
    await segmentReader(db, 'k', 'new', { client, sleep });
    expect(stored('new-2')).toBeNull();
    expect(stored('new-1')).not.toBeNull();
  });

  it('the API serves parsed words, null when missing or stale', async () => {
    const all = await getGradedReadersWithPages(db, ME);
    const pages = all.flatMap((r) => r.pages);
    expect(pages.find((p) => p.id === 'old-1')?.words?.[0]).toEqual({ text: '早上好', pinyin: 'zǎoshang hǎo', gloss: 'good morning' });
    expect(pages.find((p) => p.id === 'old-2')?.words).toBeNull();
    expect(pages.find((p) => p.id === 'new-1')?.words).toBeNull();
    const one = await getGradedReader(db, 'old', ME);
    expect(one?.pages[0].words).toHaveLength(2);
  });
});

describe('explainReaderWord', () => {
  let db: SqliteD1;
  beforeEach(async () => {
    db = await createSqliteD1();
  });

  const reply = toolReply({
    pinyin: 'huǒchē',
    english: 'train',
    explanation: '火 fire + 车 vehicle: the steam-era name stuck.\n坐火车 = take the train.',
    fun_facts: '火 (huǒ) fire + 车 (chē) vehicle.\n坐火车 zuò huǒchē: take the train.',
    sentence_clue: '我坐火车去上班。',
    sentence_clue_pinyin: 'wǒ zuò huǒchē qù shàngbān',
    sentence_clue_translation: 'I take the train to work.',
  });

  it('asks Haiku once per word + sentence, then serves the cache', async () => {
    const { client, calls } = fakeClient([reply]);
    const first = await explainReaderWord(db, 'k', { word: '火车', sentence: '今天我坐火车去上班。' }, { client, sleep });
    expect(first).toMatchObject({ word: '火车', english: 'train', sentence_clue: '我坐火车去上班。', cached: false });
    const again = await explainReaderWord(db, 'k', { word: '火车', sentence: '今天我坐火车去上班。' }, { client, sleep });
    expect(again).toMatchObject({ english: 'train', cached: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe('claude-haiku-4-5');
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
  });

  it('drops a sentence clue that lacks the word or breaks the card standard', () => {
    const base = { pinyin: 'p', english: 'e', explanation: 'x', fun_facts: 'f', sentence_clue_pinyin: 'p', sentence_clue_translation: 't' };
    expect(normalizeExplanation('火车', { ...base, sentence_clue: '我坐汽车。' }).sentence_clue).toBeUndefined();
    expect(normalizeExplanation('火车', { ...base, sentence_clue: '我坐火车/汽车。' }).sentence_clue).toBeUndefined();
    expect(normalizeExplanation('火车', { ...base, sentence_clue: '他说："坐火车。"' }).sentence_clue).toBeUndefined();
    expect(normalizeExplanation('火车', { ...base, sentence_clue: '坐火车很快。' }).sentence_clue).toBe('坐火车很快。');
    expect(() => normalizeExplanation('火车', { ...base, english: '' })).toThrow();
  });
});

describe('pinyin of the word chips (Jerome: 吴侬软语 "wúnóngkuǎnyǔ")', () => {
  const PAGE = '苏州话听起来又软又好听，人们说这是"吴侬软语"。';
  const chips = [
    { text: '苏州话', pinyin: 'Sūzhōuhuà', gloss: 'Suzhou dialect' },
    { text: '听起来', pinyin: 'tīng qǐlái', gloss: 'sounds' },
    { text: '又', pinyin: 'yòu', gloss: 'both' },
    { text: '软', pinyin: 'ruǎn', gloss: 'soft' },
    { text: '又', pinyin: 'yòu', gloss: 'and' },
    { text: '好听', pinyin: 'hǎotīng', gloss: 'pleasant' },
    { text: '人们', pinyin: 'rénmen', gloss: 'people' },
    { text: '说', pinyin: 'shuō', gloss: 'say' },
    { text: '这', pinyin: 'zhè', gloss: 'this' },
    { text: '是', pinyin: 'shì', gloss: 'is' },
    { text: '吴侬软语', pinyin: 'wúnóngkuǎnyǔ', gloss: 'soft Wu dialect' },
  ];

  it('replaces only the syllable a character can never have', async () => {
    const { words, fixes } = await fixReaderWordsPinyin(chips);
    expect(fixes).toEqual([{ index: 10, text: '吴侬软语', before: 'wúnóngkuǎnyǔ', after: 'wúnóngruǎnyǔ' }]);
    expect(words[10].pinyin).toBe('wúnóngruǎnyǔ');
    expect(words.slice(0, 10)).toEqual(chips.slice(0, 10));
    expect(chips[10].pinyin).toBe('wúnóngkuǎnyǔ'); // the input is not touched
  });

  it('applies the 一 / 不 rule across chips, and leaves pinyin it cannot judge alone', async () => {
    const { words } = await fixReaderWordsPinyin([
      { text: '我', pinyin: 'wǒ', gloss: 'I' },
      { text: '不', pinyin: 'bù', gloss: 'not' },
      { text: '是', pinyin: 'shì', gloss: 'am' },
      { text: '一', pinyin: 'yī', gloss: 'one' },
      { text: '个', pinyin: 'gè', gloss: 'MW' },
      { text: '人', pinyin: 'rén', gloss: 'person' },
      { text: '。', pinyin: '', gloss: '' },
    ]);
    expect(words.map((w) => w.pinyin)).toEqual(['wǒ', 'bú', 'shì', 'yí', 'gè', 'rén', '']);
    const odd = await fixReaderWordsPinyin([{ text: '嗯', pinyin: 'ǹg', gloss: 'mm' }, { text: '好', pinyin: 'x', gloss: 'ok' }]);
    expect(odd.fixes).toEqual([]);
  });

  it('segmentReaderText returns the checked pinyin', async () => {
    const { client } = fakeClient([toolReply({ words: chips })]);
    const words = await segmentReaderText('k', PAGE, { client, sleep });
    expect(join(words)).toBe(PAGE);
    expect(words.find((w) => w.text === '吴侬软语')?.pinyin).toBe('wúnóngruǎnyǔ');
  });

  it('the backfill corrects stored words once, sends them back and marks the page', async () => {
    const db = await createSqliteD1();
    seed(db);
    const stored = JSON.stringify(alignReaderWords(PAGE, chips).words);
    exec(db, "INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english, words) VALUES ('new-3', 'new', 3, ?, '', '', ?)", PAGE, stored);
    const { client } = fakeClient(charSplitter);
    const res = await backfillReaderWords(db, 'k', ME, { client, sleep });
    const fixed = res.pages.find((p) => p.id === 'new-3');
    expect(fixed?.words.find((w) => w.text === '吴侬软语')?.pinyin).toBe('wúnóngruǎnyǔ');
    const row = db.rows<{ words: string; words_checked: number | null }>('SELECT words, words_checked FROM reader_pages WHERE id = ?', ['new-3'])[0];
    expect(row.words_checked).toBe(WORDS_PINYIN_CHECK_VERSION);
    expect(JSON.parse(row.words).find((w: { text: string }) => w.text === '吴侬软语').pinyin).toBe('wúnóngruǎnyǔ');
    // Pages that were fine are only marked; nothing comes back a second time.
    expect(db.rows<{ words_checked: number | null }>('SELECT words_checked FROM reader_pages WHERE id = ?', ['old-1'])[0].words_checked).toBe(WORDS_PINYIN_CHECK_VERSION);
    const again = await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(again).toEqual({ pages: [], remaining: 0 });
  });
});

describe('a generated level story: every page gets chips, and the word list follows them', () => {
  let db: SqliteD1;
  const PAGES: Array<[string, string]> = [
    ['他们去公共汽车站。', 'Tāmen qù gōnggòng qìchē zhàn.'],
    ['雨很大,车来了。', 'Yǔ hěn dà, chē lái le.'],
    ['苹果很便宜。', 'Píngguǒ hěn piányi.'],
    ['她还不太舒服。', 'Tā hái bú tài shūfu.'],
  ];
  const SPLIT: Record<string, Array<[string, string, string]>> = {
    [PAGES[0][0]]: [['他们', 'tāmen', 'they'], ['去', 'qù', 'go to'], ['公共汽车站', 'gōnggòngqìchēzhàn', 'bus stop']],
    [PAGES[1][0]]: [['雨', 'yǔ', 'rain'], ['很', 'hěn', 'very'], ['大', 'dà', 'heavy'], ['车', 'chē', 'bus'], ['来', 'lái', 'come'], ['了', 'le', 'done']],
    [PAGES[2][0]]: [['苹果', 'píngguǒ', 'apple'], ['很', 'hěn', 'very'], ['便宜', 'piányí', 'cheap']],
    [PAGES[3][0]]: [['她', 'tā', 'she'], ['还', 'háishi', 'still'], ['不太', 'búfàitài', 'not very'], ['舒服', 'shūfu', 'well']],
  };
  const textOf = (params: Record<string, any>) => String(params.messages[0].content).replace(/^Text:\n/, '');
  const split = (params: Record<string, any>) => toolReply({ words: SPLIT[textOf(params)].map(([text, pinyin, gloss]) => ({ text, pinyin, gloss })) });
  const list = () => JSON.parse(db.rows<{ v: string }>("SELECT vocabulary_used AS v FROM graded_readers WHERE id = 'lvl'")[0].v) as Array<{ hanzi: string; pinyin: string; english: string }>;

  beforeEach(async () => {
    db = await createSqliteD1();
    seed(db);
    exec(db, "INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, source_deck_ids, vocabulary_used, status, creator_role, glossary_auto) VALUES ('lvl', ?, '雨', 'Rain', 'elementary', '[]', '[]', 'ready', 'student', 1)", ME);
    PAGES.forEach(([zh, py], i) => exec(db, "INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english) VALUES (?, 'lvl', ?, ?, ?, '')", `lvl-${i + 1}`, i + 1, zh, py));
  });

  it('an API that lets only two calls through at a time loses no page, with the pinyin of the page', async () => {
    let open = 0;
    let most = 0;
    const { client } = fakeClient(async (params) => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      return split(params);
    });
    expect(await segmentReader(db, 'k', 'lvl', { client, sleep })).toHaveLength(4);
    expect(most).toBe(2);
    expect(list().map((w) => `${w.hanzi} ${w.pinyin}`)).toEqual([
      '他们 tāmen', '去 qù', '公共汽车站 gōnggòngqìchēzhàn', '雨 yǔ', '很 hěn', '大 dà', '车 chē', '来 lái', '了 le',
      '苹果 píngguǒ', '便宜 piányi', '她 tā', '还 hái', '不太 bútài', '舒服 shūfu',
    ]);
  });

  it('pages that fail are tried again after a wait', async () => {
    const waits: number[] = [];
    let failing = 4; // both pages of the first pair, both attempts
    const { client } = fakeClient((params) => (failing-- > 0 ? new Error('429') : split(params)));
    const done = await segmentReader(db, 'k', 'lvl', { client, sleep: async (ms) => void waits.push(ms), retryWaitsMs: [2_000] });
    expect(done.map((p) => p.id)).toEqual(['lvl-1', 'lvl-2', 'lvl-3', 'lvl-4']);
    expect(waits).toContain(2_000);
  });

  it('chips that come later through the backfill complete the list', async () => {
    const down = new Set([PAGES[0][0], PAGES[3][0]]);
    const { client } = fakeClient((params) => (down.has(textOf(params)) ? new Error('529') : split(params)));
    await segmentReader(db, 'k', 'lvl', { client, sleep });
    expect(list().map((w) => w.hanzi)).not.toContain('公共汽车站');
    down.clear();
    exec(db, "DELETE FROM graded_readers WHERE id IN ('old', 'new')");
    await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(list()).toHaveLength(15);
    expect(list()[2].hanzi).toBe('公共汽车站'); // in reading order, not arrival order
  });

  it('a list a person changed is never rebuilt; saving other edits keeps it following', async () => {
    const { client } = fakeClient(split);
    await segmentReader(db, 'k', 'lvl', { client, sleep });
    const reader = (await getGradedReader(db, 'lvl', ME))!;
    await applyReaderSpec(db, reader, { ...readerToSpec(reader), title_english: 'Heavy rain' });
    exec(db, "UPDATE graded_readers SET vocabulary_used = '[]' WHERE id = 'lvl'");
    await refreshGlossary(db, 'lvl');
    expect(list()).toHaveLength(15);

    const now = (await getGradedReader(db, 'lvl', ME))!;
    await applyReaderSpec(db, now, { ...readerToSpec(now), vocabulary_used: [{ hanzi: '雨', pinyin: 'yǔ', english: 'rain (weather)' }] });
    await refreshGlossary(db, 'lvl');
    expect(list()).toEqual([{ hanzi: '雨', pinyin: 'yǔ', english: 'rain (weather)' }]);
  });

  it('pinyin a person corrects on the page reaches its chips', async () => {
    const { client } = fakeClient(split);
    await segmentReader(db, 'k', 'lvl', { client, sleep });
    const reader = (await getGradedReader(db, 'lvl', ME))!;
    const spec = readerToSpec(reader);
    spec.pages[3].content_pinyin = 'Tā huán bú tài shūfu.';
    await applyReaderSpec(db, reader, spec);
    exec(db, "DELETE FROM graded_readers WHERE id IN ('old', 'new')");
    const res = await backfillReaderWords(db, 'k', ME, { client, sleep });
    expect(res.pages.map((p) => p.id)).toEqual(['lvl-4']);
    expect(res.pages[0].words[1]).toMatchObject({ text: '还', pinyin: 'huán' });
  });

  it('half-width commas: generated stories only, chips kept, once', async () => {
    const { client } = fakeClient(split);
    await segmentReader(db, 'k', 'lvl', { client, sleep });
    exec(db, "UPDATE graded_readers SET creator_role = 'tutor' WHERE id = 'new'");
    exec(db, "UPDATE reader_pages SET content_chinese = '我写的,不改。' WHERE id = 'new-1'");
    expect(await repairStoryPunctuation(db)).toBe(1);
    const page = (await getGradedReader(db, 'lvl', ME))!.pages[1];
    expect(page.content_chinese).toBe('雨很大，车来了。');
    expect(page.content_pinyin).toBe('Yǔ hěn dà, chē lái le.');
    expect(page.words?.map((w) => w.text)).toEqual(['雨', '很', '大', '，', '车', '来', '了', '。']);
    expect(db.rows<{ t: string }>("SELECT content_chinese AS t FROM reader_pages WHERE id = 'new-1'")[0].t).toBe('我写的,不改。');
    expect(await repairStoryPunctuation(db)).toBe(0);
  });
});

it('migration 0200 marks only the level stories made before it', async () => {
  const db = await createSqliteD1({ stopBefore: '0200' });
  exec(db, 'INSERT INTO users (id, email, name) VALUES (?, ?, ?)', 'm1', 'm1@example.com', 'M');
  const add = (id: string, role: string, created: string, words: string[]) => {
    exec(db, "INSERT INTO graded_readers (id, user_id, title_chinese, title_english, difficulty_level, source_deck_ids, vocabulary_used, creator_role, created_at) VALUES (?, 'm1', '雨', 'Rain', 'beginner', '[]', ?, ?, ?)", id, JSON.stringify(words.map((hanzi) => ({ hanzi, pinyin: 'x', english: 'x' }))), role, created);
    exec(db, "INSERT INTO reader_pages (id, reader_id, page_number, content_chinese, content_pinyin, content_english) VALUES (?, ?, 1, '雨很大。', '', '')", `${id}-1`, id);
  };
  add('level', 'student', '2026-12-23 05:49:23', ['雨', '大']);
  add('known', 'student', '2026-12-23 06:00:00', ['雨', '猫']);
  add('older', 'student', '2026-12-01 00:00:00', ['雨']);
  add('by-hand', 'tutor', '2026-12-23 06:00:00', ['雨']);
  await applyMigrationsFrom(db, '0200');
  expect(db.rows<{ id: string }>('SELECT id FROM graded_readers WHERE glossary_auto = 1').map((r) => r.id)).toEqual(['level']);
});
