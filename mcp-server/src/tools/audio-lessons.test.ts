import { describe, it, expect, vi } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerAudioLessonTools } from './audio-lessons';
import type { ToolContext } from './context';

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

const SUMMARY = { id: 'a1', format: 'sleep', title: '银行和邮局', status: 'speaking', progress: 'Recording 3 of 40 clips…', progress_done: 3, progress_total: 40, error: null, duration_ms: null, size_bytes: null, word_count: 2, audio_version: null, created_at: '2026-10-06', finished_at: null };
const DETAIL = {
  ...SUMMARY, status: 'ready', duration_ms: 600_000, input: { text: '…' }, words: [{ hanzi: '邮局', pinyin: 'yóujú', english: 'post office' }],
  chapters: [{ title: '开始', start_ms: 0 }, { title: '邮局 yóujú', start_ms: 65_000 }],
  transcript: [
    { start_ms: 0, lang: 'zh', voice: 'sleep', text: '这是一个新词。', chapter: 1 },
    { start_ms: 1, lang: 'zh', voice: 'sleep', text: '邮局', pinyin: 'yóujú', english: 'post office', chapter: 1 },
    { start_ms: 2, lang: 'zh', voice: 'sleep', text: '邮局', chapter: 1 },
    { start_ms: 3, lang: 'en', voice: 'narrator', text: 'Hello', chapter: 1 },
    { start_ms: 4, lang: 'zh', voice: 'recording', text: '我昨天去了公园走路。', chapter: 1, label: '你在课上说的' },
  ],
  speakers: [], usage: null, for_relationship_id: null,
  say_points: [
    { index: 0, at_ms: 125_000, resume_ms: 130_000, model_start_ms: 123_000, model_end_ms: 125_000, check: 'repeat', hanzi: '我去邮局。', english: "I'm going to the post office.", times: 3, max_tries: 6, listen_ms: 6000, chapter: 1 },
    { index: 1, at_ms: 185_000, resume_ms: 195_000, model_start_ms: 196_000, model_end_ms: 198_000, check: 'respond', hanzi: '我去邮局寄信。', question: '你去邮局做什么？', expect: 'says why they go to the post office', examples: [{ hanzi: '我去邮局寄信。' }], must_use: '去', times: 1, max_tries: 3, listen_ms: 6000, chapter: 1 },
  ],
};

const FEED = { url: 'https://api.example/api/podcast/TOKEN/feed.xml', podcast_url: 'podcast://api.example/api/podcast/TOKEN/feed.xml', apple_url: 'pcast://api.example/api/podcast/TOKEN/feed.xml', created_at: '2026-10-07', rotated_at: null, last_fetched_at: null, fetch_count: 0 };

function fakeContext() {
  const tools = new Map<string, Handler>();
  const schemas = new Map<string, Record<string, { safeParse: (v: unknown) => { success: boolean } }>>();
  const descriptions = new Map<string, string>();
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const api = {
    get: async (path: string) => { calls.push({ method: 'GET', path }); return path === '/api/me/podcast-feed' ? { feed: FEED } : path.endsWith('/a1') ? { lesson: DETAIL } : { lessons: [SUMMARY] }; },
    post: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body });
      const story = (body as { format?: string }).format === 'story';
      return { lesson: { ...SUMMARY, status: 'queued', ...(story ? { format: 'story', word_count: 0 } : {}) }, ...(story ? { chunks: 42, notice: 'The text is long: this lesson covers the first 1,500 of 4,000 characters (about 90 minutes). Paste the rest as another lesson.' } : {}) };
    },
  };
  const server = {
    tool: (name: string, d: string, s: unknown, handler: Handler) => {
      tools.set(name, handler);
      descriptions.set(name, d);
      schemas.set(name, s as never);
    },
  };
  registerAudioLessonTools({ server, api, env: {}, userId: 'u1' } as unknown as ToolContext);
  return { tools, calls, schemas, descriptions };
}

const text = (r: CallToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

describe('audio lesson tools', () => {
  it('creates through the API and never sends anything', async () => {
    const { tools, calls } = fakeContext();
    const out = JSON.parse(text(await tools.get('create_audio_lesson')!({ format: 'sleep', text: '我家旁边有一个邮局。', for_relationship_id: 'rel-1' })));
    expect(calls).toEqual([{ method: 'POST', path: '/api/audio-lessons', body: { format: 'sleep', text: '我家旁边有一个邮局。', for_relationship_id: 'rel-1' } }]);
    expect(out.sent).toBe(false);
    expect(out.lesson).toMatchObject({ id: 'a1', status: 'queued', listen_path: '/audio-lessons/a1' });
  });

  it('story: a pasted conversation → the API with format story; the chunk count and the cut notice come back', async () => {
    const { tools, calls, schemas, descriptions } = fakeContext();
    expect(schemas.get('create_audio_lesson')!.format.safeParse('story').success).toBe(true);
    expect(schemas.get('create_audio_lesson')!.format.safeParse('podcast').success).toBe(false);
    // The description says when to use which format.
    const d = descriptions.get('create_audio_lesson')!;
    for (const f of ['"dialogue"', '"sleep"', '"story"']) expect(d).toContain(f);
    expect(d).toMatch(/LONGER STORY OR CONVERSATION/);
    const text0 = 'A：你好！\nB：你好，你去哪儿？';
    const out = JSON.parse(text(await tools.get('create_audio_lesson')!({ format: 'story', text: text0 })));
    expect(calls).toEqual([{ method: 'POST', path: '/api/audio-lessons', body: { format: 'story', text: text0 } }]);
    expect(out).toMatchObject({ chunks: 42, sent: false, lesson: { format: 'story', listen_path: '/audio-lessons/a1' } });
    expect(out.notice).toMatch(/covers the first/);
  });

  it('lists with progress while being made', async () => {
    const { tools } = fakeContext();
    const out = JSON.parse(text(await tools.get('list_audio_lessons')!({})));
    expect(out.lessons[0]).toMatchObject({ status: 'speaking', clips_done: 3, clips_total: 40 });
    // A plain listen carries no turn count.
    expect(out.lessons[0].say_turns).toBeUndefined();
  });

  it('a lesson with Say-it-back turns says how many (say_turns)', async () => {
    const { tools } = fakeContext();
    const out = JSON.parse(text(await tools.get('get_audio_lesson')!({ id: 'a1' })));
    expect(out.lesson.say_turns).toBeUndefined(); // the API detail without say_count
    const { trimLesson } = await import('./audio-lessons');
    expect(trimLesson({ ...SUMMARY, status: 'ready', say_count: 16 } as never).say_turns).toBe(16);
  });

  it('get: chapters as times, the Chinese transcript with repeats folded', async () => {
    const { tools } = fakeContext();
    const out = JSON.parse(text(await tools.get('get_audio_lesson')!({ id: 'a1' })));
    expect(out.lesson.minutes).toBe(10);
    expect(out.lesson.chapters[1]).toEqual({ title: '邮局 yóujú', at: '1:05' });
    // A lesson clip (real audio from the recorded lesson) says so.
    expect(out.lesson.transcript).toEqual(['这是一个新词。', '邮局 — post office', '🎙 你在课上说的: 我昨天去了公园走路。']);
    // Say turns (hands-free in the app).
    expect(out.lesson.say_points).toEqual([
      { at: '2:05', hanzi: '我去邮局。', english: "I'm going to the post office.", check: 'repeat', times: 3, max_tries: 6 },
      { at: '3:05', hanzi: '我去邮局寄信。', check: 'respond', times: 1, max_tries: 3, question: '你去邮局做什么？', expect: 'says why they go to the post office', examples: ['我去邮局寄信。'], must_use: '去' },
    ]);
  });

  it('get_audio_lesson_feed: the signed-in user’s feed link from the API', async () => {
    const { tools, calls } = fakeContext();
    const out = JSON.parse(text(await tools.get('get_audio_lesson_feed')!({})));
    expect(calls).toEqual([{ method: 'GET', path: '/api/me/podcast-feed' }]);
    expect(out).toMatchObject({ feed_url: FEED.url, open_in_podcast_app: FEED.podcast_url, open_in_apple_podcasts: FEED.apple_url });
    expect(out.how_to).toContain('Reset link');
  });
});

describe('create_companion_lesson', () => {
  function companionContext(replies: Array<Record<string, unknown>>, detailCompanion: Record<string, unknown>) {
    const tools = new Map<string, Handler>();
    const schemas = new Map<string, Record<string, { safeParse: (v: unknown) => { success: boolean } }>>();
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const api = {
      get: async (path: string) => { calls.push({ method: 'GET', path }); return { lesson: { ...DETAIL, companion: detailCompanion } }; },
      post: async (path: string, body: unknown) => { calls.push({ method: 'POST', path, body }); return replies.shift(); },
    };
    const server = { tool: (name: string, _d: string, s: unknown, handler: Handler) => { tools.set(name, handler); schemas.set(name, s as never); } };
    registerAudioLessonTools({ server, api, env: {}, userId: 'u1' } as unknown as ToolContext);
    return { tools, calls, schemas };
  }

  it('asks the API for the companion (unlock + prompt) and returns it locked, nothing sent', async () => {
    const locked = { status: 'locked', lesson_id: 'L1', title: '银行和邮局 — mini lesson', started: false };
    const { tools, calls, schemas } = companionContext([{ companion: locked, existing: false, started: false }], locked);
    expect(schemas.get('create_companion_lesson')!.unlock.safeParse('manual').success).toBe(true);
    expect(schemas.get('create_companion_lesson')!.unlock.safeParse('later').success).toBe(false);
    const out = JSON.parse(text(await tools.get('create_companion_lesson')!({ audio_lesson_id: 'a1', unlock: 'manual', prompt: 'Order 打包' })));
    expect(calls).toEqual([{ method: 'POST', path: '/api/audio-lessons/a1/companion-lesson', body: { unlock: 'manual', prompt: 'Order 打包' } }]);
    expect(out).toMatchObject({ audio_lesson_id: 'a1', sent: false, companion: { status: 'locked', lesson_id: 'L1', lesson_path: '/lessons/L1/play' } });
  });

  it('a started companion is kept (no polling)', async () => {
    const unlocked = { status: 'unlocked', lesson_id: 'L1', title: 't', started: true };
    const { tools, calls } = companionContext([{ companion: unlocked, existing: true, started: true }], unlocked);
    const out = JSON.parse(text(await tools.get('create_companion_lesson')!({ audio_lesson_id: 'a1' })));
    expect(calls).toHaveLength(1);
    expect(out.note).toMatch(/already started/);
    expect(out.companion.started).toBe(true);
  });

  it('polls while it is being written', async () => {
    const { tools, calls } = companionContext([{ companion: { status: 'generating', lesson_id: null, title: null }, existing: false, started: false }], { status: 'locked', lesson_id: 'L2', title: 't' });
    vi.useFakeTimers();
    try {
      const pending = tools.get('create_companion_lesson')!({ audio_lesson_id: 'a1' });
      await vi.advanceTimersByTimeAsync(6000);
      const out = JSON.parse(text(await pending));
      expect(calls.map((c) => c.method)).toEqual(['POST', 'GET']);
      expect(out.companion).toMatchObject({ status: 'locked', lesson_id: 'L2' });
    } finally {
      vi.useRealTimers();
    }
  });
});
