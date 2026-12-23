import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  readerSpecProblems,
  lessonSpecProblems,
  trimReader,
  filterReaders,
  normalizeNotes,
  notesMissingAudio,
  READER_SPEC_DOC,
  LESSON_SPEC_DOC,
} from './content/specs';
import { registerReaderTools } from './content/readers';
import { registerLessonLibraryTools } from './content/lessons';
import { registerStudentDeckTools } from './content/decks';
import { registerContentTools } from './content';
import type { ToolContext } from './context';
import { ApiError } from '../api';

// ============ Pure helpers ============

const validReader = {
  title_chinese: '小猫找家',
  title_english: 'The Kitten Finds a Home',
  difficulty_level: 'beginner',
  pages: [
    { content_chinese: '小猫很饿。', content_pinyin: 'xiǎo māo hěn è', content_english: 'The kitten is hungry.', image_prompt: 'a small hungry kitten' },
    { content_chinese: '它找到了家。', content_pinyin: '', content_english: 'It found a home.' },
  ],
};

describe('spec pre-validation', () => {
  it('accepts a valid reader spec and rejects a broken one with the API validator problems', () => {
    expect(readerSpecProblems(validReader)).toEqual([]);
    const problems = readerSpecProblems({ title_chinese: '', difficulty_level: 'hard', pages: [] });
    expect(problems).toEqual(expect.arrayContaining([
      'title_chinese is required',
      'title_english is required',
      expect.stringContaining('difficulty_level must be one of'),
      'A reader needs at least one page',
    ]));
  });

  it('validates lesson specs with the shared validator', () => {
    expect(lessonSpecProblems({
      title: 'Tones', sections: [{ exercises: [{ type: 'match', pairs: [{ hanzi: '有', english: 'have' }, { hanzi: '又', english: 'again' }] }] }],
    })).toEqual([]);
    expect(lessonSpecProblems({ title: 'x', sections: [] }).length).toBeGreaterThan(0);
  });

  it('documents the exact field names Claude must produce', () => {
    for (const field of ['title_chinese', 'title_english', 'difficulty_level', 'vocabulary_used', 'content_chinese', 'content_pinyin', 'content_english', 'image_prompt']) {
      expect(READER_SPEC_DOC).toContain(field);
    }
    for (const type of ['note', 'scramble', 'choice', 'translate', 'match', 'describe_image', 'speak', 'listen_choice', 'listen_translate']) {
      expect(LESSON_SPEC_DOC).toContain(`type:"${type}"`);
    }
  });
});

describe('trimReader / filterReaders', () => {
  const rows = [
    { id: 'r1', title_chinese: '小猫找家', title_english: 'Kitten', difficulty_level: 'beginner', topic: 'pets', status: 'ready', is_published: 1, creator_role: 'tutor', created_at: '2026-09-01', pages: [{}, {}, {}] },
    { id: 'r2', title_chinese: '生成中...', title_english: 'Story about: zoo', difficulty_level: 'elementary', topic: 'zoo', status: 'generating', created_at: '2026-09-02', pages: [] },
    { id: 'r3', title_chinese: 'x', title_english: 'y', difficulty_level: 'beginner', topic: null, status: 'failed', error_message: 'boom', created_at: '2026-09-03' },
  ];

  it('keeps only the fields the model needs and counts pages', () => {
    expect(trimReader(rows[0])).toEqual({
      id: 'r1', title_chinese: '小猫找家', title_english: 'Kitten', difficulty_level: 'beginner', topic: 'pets',
      status: 'ready', page_count: 3, created_at: '2026-09-01', creator_role: 'tutor', is_published: true, folder_id: null, queue_position: null,
    });
    expect(trimReader(rows[2])).toMatchObject({ page_count: 0, creator_role: 'student', error_message: 'boom', topic: null });
    expect(Object.keys(trimReader(rows[1]))).not.toContain('pages');
  });

  it('filters by status, default all', () => {
    expect(filterReaders(rows, undefined).map(r => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(filterReaders(rows, 'all').map(r => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(filterReaders(rows, 'failed').map(r => r.id)).toEqual(['r3']);
  });
});

describe('normalizeNotes', () => {
  it('trims, drops incomplete / tone-number / duplicate notes and says why', () => {
    const { notes, rejected } = normalizeNotes([
      { hanzi: ' 你好 ', pinyin: 'nǐ hǎo', english: 'hello', fun_facts: '  ' },
      { hanzi: '谢谢', pinyin: 'xie4 xie', english: 'thanks' },
      { hanzi: '再见', pinyin: '', english: 'bye' },
      { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'hi again' },
      { hanzi: '猫', pinyin: 'māo', english: 'cat', sentence_clue: '我有一只猫。' },
      { hanzi: '(请)坐', pinyin: 'qǐng zuò', english: 'sit' },
    ]);
    expect(notes).toEqual([
      { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'hello' },
      { hanzi: '猫', pinyin: 'māo', english: 'cat', sentence_clue: '我有一只猫。' },
    ]);
    expect(rejected.map(r => r.hanzi)).toEqual(['谢谢', '再见', '你好', '(请)坐']);
    expect(rejected[0].reason).toContain('tone numbers');
    expect(rejected[2].reason).toContain('duplicate');
    expect(rejected[3].reason).toContain('fun_facts');
  });

  it('lists the notes still without audio', () => {
    expect(notesMissingAudio([{ id: 'a', audio_url: 'x.mp3' }, { id: 'b', audio_url: null }], ['a', 'b', 'c'])).toEqual(['b', 'c']);
  });
});

// ============ Tools against a fake context ============

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

interface Call { method: string; path: string; body?: unknown }

function fakeContext(routes: Record<string, (body?: unknown) => unknown>) {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const respond = (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    const route = routes[key] ?? routes[`${method} ${path.split('?')[0]}`];
    if (!route) throw new ApiError(404, `No fake route for ${key}`, null);
    return Promise.resolve(route(body));
  };
  const api = {
    get: (path: string, query?: Record<string, unknown>) => respond('GET', query && Object.keys(query).length ? `${path}?${new URLSearchParams(query as Record<string, string>)}` : path),
    post: (path: string, body?: unknown) => respond('POST', path, body ?? {}),
    put: (path: string, body?: unknown) => respond('PUT', path, body ?? {}),
    patch: (path: string, body?: unknown) => respond('PATCH', path, body ?? {}),
    delete: (path: string) => respond('DELETE', path),
  };
  const server = {
    tool: (name: string, _description: string, _shape: unknown, handler: Handler) => {
      tools.set(name, handler);
    },
  };
  const ctx = { server, api, env: {}, userId: 'tutor-1', userName: 'Tutor', userEmail: null } as unknown as ToolContext;
  return { ctx, tools, calls };
}

function text(result: CallToolResult): string {
  return result.content.map(c => (c.type === 'text' ? c.text : '')).join('');
}

/** A fake `POST …/homework` answering like the API: one assignment per item + its copy. */
function homeworkRoute(copy: { target_id: string; target_name: string; share_id: string | null }) {
  return (body?: unknown) => {
    const items = (body as { items: Array<{ kind: string; source_id: string; mode: string; due_date: string | null }> }).items;
    return {
      assignments: items.map((it, i) => ({
        id: `a${i + 1}`, kind: it.kind, source_id: it.source_id, target_id: copy.target_id, title: copy.target_name,
        mode: it.mode, due_date: it.due_date, item_count: 1, student_id: 'student-1', created_at: '2026-09-28T09:00:00Z',
      })),
      skipped: [],
      errors: [],
      copies: items.map(it => ({ kind: it.kind, source_id: it.source_id, ...copy })),
    };
  };
}

/** The lesson log: last lesson a week ago, the next one on Thu 1 Oct. */
const LESSON_LOG = () => ({ entries: [{ id: 'l2', lesson_at: '2026-10-01T12:00:00.000Z' }, { id: 'l1', lesson_at: '2026-09-21T12:00:00.000Z' }] });

describe('registerContentTools', () => {
  it('registers every content tool once', () => {
    const { ctx, tools } = fakeContext({});
    registerContentTools(ctx);
    expect([...tools.keys()].sort()).toEqual([
      'add_words_to_student_deck', 'archive_library_lesson', 'assign_lesson_to_students', 'create_deck_for_student',
      'create_homework_deck', 'create_library_lesson', 'create_reader', 'delete_reader', 'duplicate_library_lesson', 'export_library_lesson',
      'export_reader', 'generate_reader', 'get_lesson_assignments', 'get_library_lesson', 'get_reader', 'get_starter_deck',
      'list_lesson_library', 'list_reader_queue', 'list_readers', 'list_student_lessons', 'list_student_readers', 'move_reader_in_queue', 'push_lesson_update',
      'reorder_reader_queue', 'retry_reader', 'share_reader_with_student', 'update_library_lesson', 'update_reader',
    ]);
  });
});

describe('reader tools', () => {
  it('list_readers reads the readers with pages and trims them', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/readers?include_pages=true': () => [
        { id: 'r1', title_chinese: '小猫', title_english: 'Kitten', difficulty_level: 'beginner', topic: null, status: 'ready', created_at: 't', pages: [{}, {}] },
        { id: 'r2', title_chinese: '…', title_english: '…', difficulty_level: 'beginner', topic: null, status: 'failed', created_at: 't' },
      ],
    });
    registerReaderTools(ctx);
    const result = await tools.get('list_readers')!({ status: 'ready' });
    expect(calls).toEqual([
      { method: 'GET', path: '/api/readers?include_pages=true', body: undefined },
      { method: 'GET', path: '/api/folders?kind=reader', body: undefined },
    ]);
    const parsed = JSON.parse(text(result));
    expect(parsed.count).toBe(1);
    expect(parsed.readers[0]).toMatchObject({ id: 'r1', page_count: 2 });
  });

  it('list_reader_queue / move_reader_in_queue / reorder_reader_queue hit the queue routes', async () => {
    const queueRows = [
      { id: 'r2', title_chinese: '小狗', title_english: 'Puppy', difficulty_level: 'beginner', topic: null, folder_id: 'f1', page_count: 4, created_at: 't2', queue_position: 1 },
      { id: 'r1', title_chinese: '小猫', title_english: 'Kitten', difficulty_level: 'beginner', topic: 'pets', folder_id: null, page_count: 3, created_at: 't1', queue_position: 2 },
    ];
    const { ctx, tools, calls } = fakeContext({
      'GET /api/readers/queue': () => ({ queue: queueRows }),
      'GET /api/folders?kind=reader': () => ({ folders: [{ id: 'f1', kind: 'reader', name: 'Week 1', parent_id: null, position: 0, item_count: 1 }] }),
      'POST /api/readers/r1/move': () => ({ queue: [{ ...queueRows[1], queue_position: 1 }, { ...queueRows[0], queue_position: 2 }], changed: true, queue_position: 1, queue_total: 2 }),
      'PUT /api/readers/reorder': () => ({ queue: queueRows, changed: false, ignored: ['gone'] }),
    });
    registerReaderTools(ctx);

    const listed = JSON.parse(text(await tools.get('list_reader_queue')!({})));
    expect(listed.count).toBe(2);
    expect(listed.queue[0]).toMatchObject({ queue_position: 1, id: 'r2', folder: 'Week 1', page_count: 4 });
    expect(listed.message).toContain('1. 小狗 · Puppy');

    const moved = JSON.parse(text(await tools.get('move_reader_in_queue')!({ reader_id: 'r1', to: 'top' })));
    expect(moved).toMatchObject({ changed: true, queue_position: 1, queue_total: 2 });
    expect(moved.message).toContain('offers it next');
    await tools.get('move_reader_in_queue')!({ reader_id: 'r1', to: 2 });

    const reordered = JSON.parse(text(await tools.get('reorder_reader_queue')!({ reader_ids: ['r2', 'gone'] })));
    expect(reordered.ignored).toEqual(['gone']);

    const writes = calls.filter(c => c.method !== 'GET');
    expect(writes).toEqual([
      { method: 'POST', path: '/api/readers/r1/move', body: { to: 'top', source: 'mcp' } },
      { method: 'POST', path: '/api/readers/r1/move', body: { position: 2, source: 'mcp' } },
      { method: 'PUT', path: '/api/readers/reorder', body: { reader_ids: ['r2', 'gone'], source: 'mcp' } },
    ]);
  });

  it('create_reader / generate_reader pass queue_position as the API\'s position', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/readers/import': () => ({ id: 'new-1', status: 'ready', image_jobs: 0, spec: validReader }),
      'POST /api/readers/generate': () => ({ id: 'gen-1', status: 'generating' }),
    });
    registerReaderTools(ctx);
    const created = JSON.parse(text(await tools.get('create_reader')!({ spec: validReader, queue_position: 'bottom' })));
    expect(created.queue_position).toBe('bottom');
    expect(created.message).toContain('bottom of the reader queue');
    await tools.get('generate_reader')!({ deck_ids: ['d1'], queue_position: 'bottom' });
    expect((calls[0].body as { position?: string }).position).toBe('bottom');
    expect((calls[1].body as { position?: string }).position).toBe('bottom');
  });

  it('create_reader rejects an invalid spec locally without calling the API', async () => {
    const { ctx, tools, calls } = fakeContext({});
    registerReaderTools(ctx);
    const result = await tools.get('create_reader')!({ spec: { ...validReader, pages: [] } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('A reader needs at least one page');
    expect(calls).toEqual([]);
  });

  it('create_reader imports a valid spec, update_reader replaces it, share posts to the relationship', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/readers/import': () => ({ id: 'new-1', status: 'ready', image_jobs: 1, spec: validReader }),
      'PUT /api/readers/new-1/spec': (body) => ({ id: 'new-1', status: 'ready', image_jobs: 0, spec: (body as { spec: unknown }).spec }),
      'GET /api/relationships': () => ({ students: [{ id: 'rel-1', requester_id: 'tutor-1', recipient_id: 'student-1', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome' } }, { id: 'rel-2', requester_id: 'tutor-1', recipient_id: 'student-2', requester_role: 'tutor', status: 'active', recipient: { name: 'Mei' } }], tutors: [] }),
      'GET /api/relationships/rel-1/lesson-log': LESSON_LOG,
      'POST /api/relationships/rel-1/homework': homeworkRoute({ target_id: 'copy-1', target_name: 'The Kitten Finds a Home', share_id: 's1' }),
      'POST /api/student-copies/update': () => ({ updated: 1, results: [{ relationship_id: 'rel-1', student_name: 'Anna', ok: true, detail: '2 pages updated' }] }),
    });
    registerReaderTools(ctx);

    const created = JSON.parse(text(await tools.get('create_reader')!({ spec: validReader })));
    expect(created).toMatchObject({ id: 'new-1', image_jobs: 1, sent: false });
    expect(created.message).toContain('Saved in your account (not sent)');

    const updated = JSON.parse(text(await tools.get('update_reader')!({ reader_id: 'new-1', spec: validReader, update_student_copies: true })));
    expect(updated).toMatchObject({ id: 'new-1', page_count: 2, student_copies: { updated: 1 } });
    expect(updated.message).toContain("Also updated Anna's copy.");

    const shared = JSON.parse(text(await tools.get('share_reader_with_student')!({ relationship_id: 'rel-1', reader_id: 'new-1', today: '2026-09-28', confirm: true })));
    expect(shared.student_reader).toEqual({ id: 'copy-1', title: 'The Kitten Finds a Home' });
    expect(shared).toMatchObject({ share: { id: 's1', target_reader_id: 'copy-1' }, mode: 'both', due_date: '2026-10-01' });
    expect(shared.message).toContain('due Thu 1 Oct, then in long-term review');
    expect(shared.message).toMatch(/^SENT to Jerome: /);

    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'POST /api/readers/import',
      'PUT /api/readers/new-1/spec',
      'POST /api/student-copies/update',
      'GET /api/relationships',
      'GET /api/relationships/rel-1/lesson-log',
      'GET /api/relationships/rel-1/scheduled-lessons',
      'POST /api/relationships/rel-1/homework',
    ]);
    expect(calls[0].body).toEqual({ spec: validReader });
    expect(calls[2].body).toEqual({ kind: 'reader', source_id: 'new-1' });
    // Sent as homework: both, due at the next logged lesson.
    expect(calls[6].body).toEqual({ items: [{ kind: 'reader', source_id: 'new-1', mode: 'both', due_date: '2026-10-01' }], today: '2026-09-28' });
  });

  it('generate_reader posts the decks source and tells the model to poll', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/readers/generate': () => ({ id: 'gen-1', status: 'generating' }),
    });
    registerReaderTools(ctx);
    const result = JSON.parse(text(await tools.get('generate_reader')!({ deck_ids: ['d1'], topic: 'night market' })));
    expect(result).toMatchObject({ id: 'gen-1', status: 'generating' });
    expect(result.message).toContain('get_reader');
    expect(calls[0].body).toEqual({ source: 'decks', deck_ids: ['d1'], topic: 'night market', difficulty: 'beginner' });

    // No decks (a new account, or "all my words"): sent as such, the API means every deck by it.
    await tools.get('generate_reader')!({ topic: 'my first day at work' });
    expect(calls[1].body).toEqual({ source: 'decks', topic: 'my first day at work', difficulty: 'beginner' });
  });

  it('turns API errors into isError results with the problem list', async () => {
    const { ctx, tools } = fakeContext({
      'POST /api/readers/rel/retry': () => { throw new ApiError(409, 'Only a failed reader can be retried', { error: 'Only a failed reader can be retried' }); },
    });
    registerReaderTools(ctx);
    const result = await tools.get('retry_reader')!({ reader_id: 'rel' });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('Only a failed reader can be retried (HTTP 409)');
  });
});

describe('lesson library tools', () => {
  const lesson = { title: 'Tones', sections: [{ exercises: [{ type: 'match', pairs: [{ hanzi: '有', english: 'have' }, { hanzi: '又', english: 'again' }] }] }] };

  it('create_library_lesson refuses spec+prompt together, pre-validates specs and forwards a brief', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/lesson-library': (body) => ({ id: 'lib-1', title: 'Tones', version: 1, tags: (body as { tags?: string[] }).tags ?? [], spec: lesson }),
    });
    registerLessonLibraryTools(ctx);
    const both = await tools.get('create_library_lesson')!({ spec: lesson, generate_prompt: 'x' });
    expect(both.isError).toBe(true);

    const bad = await tools.get('create_library_lesson')!({ spec: { title: 'x', sections: [] } });
    expect(bad.isError).toBe(true);
    expect(calls).toEqual([]);

    const ok = JSON.parse(text(await tools.get('create_library_lesson')!({ spec: lesson, tags: ['tones'] })));
    expect(ok).toMatchObject({ id: 'lib-1', tags: ['tones'], exercise_count: 1 });
    expect(calls[0].body).toEqual({ spec: lesson, tags: ['tones'] });

    await tools.get('create_library_lesson')!({ generate_prompt: 'A2 lesson on 了', learner: 'adult beginner' });
    expect(calls[1].body).toEqual({ generate: { prompt: 'A2 lesson on 了', learner: 'adult beginner' }, tags: undefined });
  });

  it('assign / assignments / push-update / student-lessons hit the right paths', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/relationships': () => ({ students: [{ id: 'rel-1', requester_id: 'tutor-1', recipient_id: 'student-1', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome' } }, { id: 'rel-2', requester_id: 'tutor-1', recipient_id: 'student-2', requester_role: 'tutor', status: 'active', recipient: { name: 'Mei' } }], tutors: [] }),
      'GET /api/lesson-library/lib-1/assignments': () => ({ assignments: [{ lesson_id: 'l0', relationship_id: 'rel-2', student: { id: 'student-2' }, up_to_date: false }] }),
      'GET /api/relationships/rel-1/lesson-log': () => ({ entries: [] }),
      'POST /api/relationships/rel-1/homework': homeworkRoute({ target_id: 'l1', target_name: 'Tones', share_id: null }),
      'POST /api/lesson-library/lib-1/push-update': () => ({ updated: 1, skipped: 0, image_jobs: 0 }),
      'GET /api/relationships/rel-1/student-lessons': () => ({ lessons: [{ id: 'l1' }] }),
      'PUT /api/lesson-library/lib-1': (body) => ({ id: 'lib-1', title: 'Tones', version: 2, tags: ['t'], assignment_count: 1, spec: (body as { spec: unknown }).spec }),
    });
    registerLessonLibraryTools(ctx);

    const assigned = JSON.parse(text(await tools.get('assign_lesson_to_students')!({ library_id: 'lib-1', relationship_ids: ['rel-1', 'rel-2'], today: '2026-09-28', confirm: true })));
    expect(assigned.message).toBe('SENT to Jerome: the lesson as one-off homework due Wed 30 Sep, then in long-term review. Mei already had it.');
    expect(assigned.assigned).toEqual([{ relationship_id: 'rel-1', lesson_id: 'l1', student_id: 'student-1', assignment_ids: ['a1'], due_date: '2026-09-30' }]);
    expect(assigned.already_had).toEqual([{ relationship_id: 'rel-2', lesson_id: 'l0', student_id: 'student-2' }]);
    const assignments = JSON.parse(text(await tools.get('get_lesson_assignments')!({ library_id: 'lib-1' })));
    expect(assignments.count).toBe(1);
    const updated = JSON.parse(text(await tools.get('update_library_lesson')!({ library_id: 'lib-1', spec: lesson, update_student_copies: false })));
    expect(updated.message).toContain('push_lesson_update');
    const pushed = JSON.parse(text(await tools.get('push_lesson_update')!({ library_id: 'lib-1', relationship_ids: ['rel-1'], confirm: true })));
    expect(pushed.updated).toBe(1);
    const studentLessons = JSON.parse(text(await tools.get('list_student_lessons')!({ relationship_id: 'rel-1' })));
    expect(studentLessons.count).toBe(1);

    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'GET /api/relationships',
      'GET /api/relationships',
      'GET /api/lesson-library/lib-1/assignments',
      'GET /api/relationships/rel-1/lesson-log',
      'GET /api/relationships/rel-1/scheduled-lessons',
      'POST /api/relationships/rel-1/homework',
      'GET /api/lesson-library/lib-1/assignments',
      'PUT /api/lesson-library/lib-1',
      'POST /api/lesson-library/lib-1/push-update',
      'GET /api/relationships/rel-1/student-lessons',
    ]);
    // No lesson coming up → due in two days; mode both.
    expect(calls[5].body).toEqual({ items: [{ kind: 'lesson', source_id: 'lib-1', mode: 'both', due_date: '2026-09-30' }], today: '2026-09-28' });
    // tags omitted → not sent, so the API keeps the current ones
    expect(calls[7].body).toEqual({ spec: lesson });
    expect(calls[8].body).toEqual({ relationship_ids: ['rel-1'] });
  });
});

describe('update_library_lesson updates the students\' copies by default', () => {
  const lesson = { title: 'Tones', sections: [{ exercises: [{ type: 'match', pairs: [{ hanzi: '有', english: 'have' }, { hanzi: '又', english: 'again' }] }] }] };

  it('posts kind lesson with the library id and reports per student', async () => {
    const { ctx, tools, calls } = fakeContext({
      'PUT /api/lesson-library/lib-1': () => ({ id: 'lib-1', title: 'Tones', version: 3, tags: [], assignment_count: 2 }),
      'POST /api/student-copies/update': () => ({
        updated: 1,
        results: [
          { relationship_id: 'rel-1', student_name: 'Anna', ok: true, detail: 'updated' },
          { relationship_id: 'rel-2', student_name: 'Ben', ok: false, detail: null, error: 'Lesson not found' },
        ],
      }),
    });
    registerLessonLibraryTools(ctx);
    const out = JSON.parse(text(await tools.get('update_library_lesson')!({ library_id: 'lib-1', spec: lesson, update_student_copies: true })));
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['PUT /api/lesson-library/lib-1', 'POST /api/student-copies/update']);
    expect(calls[1].body).toEqual({ kind: 'lesson', source_id: 'lib-1' });
    expect(out.message).toContain("Also updated Anna's copy.");
    expect(out.message).toContain("Couldn't update Ben's copy: Lesson not found.");
    expect(out.message).not.toContain('push_lesson_update');
    expect(out.student_copies.updated).toBe(1);
  });

  it('does not call the copies update when nothing was assigned', async () => {
    const { ctx, tools, calls } = fakeContext({
      'PUT /api/lesson-library/lib-1': () => ({ id: 'lib-1', title: 'Tones', version: 3, tags: [], assignment_count: 0 }),
    });
    registerLessonLibraryTools(ctx);
    await tools.get('update_library_lesson')!({ library_id: 'lib-1', spec: lesson, update_student_copies: true });
    expect(calls.map(c => c.path)).toEqual(['/api/lesson-library/lib-1']);
  });
});

describe('student deck tools', () => {
  it('create_homework_deck with send_now + confirm creates the deck and notes in one batch, then sends without waiting for audio — continuing past a failed note', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/relationships': () => ({ students: [{ id: 'rel-1', requester_id: 'tutor-1', recipient_id: 'student-1', requester_role: 'tutor', status: 'active' }], tutors: [] }),
      'POST /api/decks': () => ({ id: 'deck-1', name: 'Weather' }),
      'POST /api/decks/deck-1/notes/batch?check=sync': (body) => {
        // The API creates each row on its own and reports the failures by index.
        const rows = (body as { notes: Array<{ hanzi: string }> }).notes;
        const created: Array<{ id: string; hanzi: string; audio_url: null }> = [];
        const failed: Array<{ index: number; hanzi: string; error: string }> = [];
        rows.forEach((r, index) => {
          if (r.hanzi === '下雨') failed.push({ index, hanzi: r.hanzi, error: 'TTS exploded' });
          else created.push({ id: `n${created.length + 1}`, hanzi: r.hanzi, audio_url: null });
        });
        return { created, failed };
      },
      'GET /api/decks/deck-1': () => ({ id: 'deck-1', notes: [{ id: 'n1', audio_url: 'a.mp3' }, { id: 'n2', audio_url: null }] }),
      'GET /api/relationships/rel-1/lesson-log': LESSON_LOG,
      'POST /api/relationships/rel-1/homework': homeworkRoute({ target_id: 'deck-s', target_name: 'Weather (from tutor)', share_id: 'share-1' }),
    });
    registerStudentDeckTools(ctx, { audioWait: { attempts: 1, delayMs: 0 } });

    const result = JSON.parse(text(await tools.get('create_homework_deck')!({
      send_now: true,
      confirm: true,
      relationship_id: 'rel-1',
      today: '2026-09-28',
      name: 'Weather',
      notes: [
        { hanzi: '刮风', pinyin: 'guā fēng', english: 'windy', sentence_clue: '今天刮风。' },
        { hanzi: '下雨', pinyin: 'xià yǔ', english: 'rain' },
        { hanzi: '晴天', pinyin: 'qíng tiān', english: 'sunny' },
        { hanzi: '雪', pinyin: 'xue3', english: 'snow' },
      ],
    })));

    expect(result).toMatchObject({
      tutor_deck_id: 'deck-1', student_deck_id: 'deck-s', shared_deck_id: 'share-1', created: 2, audio_generating: 1,
      failed: [{ hanzi: '下雨', error: 'TTS exploded' }],
      mode: 'both', due_date: '2026-10-01',
    });
    expect(result.rejected).toEqual([{ hanzi: '雪', reason: expect.stringContaining('tone numbers') }]);
    // One batch POST carries the sentence_clue in the row (no follow-up PUT);
    // there is no synchronous generate-audio call anywhere.
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'GET /api/relationships',
      'POST /api/decks',
      'POST /api/decks/deck-1/notes/batch?check=sync',
      'GET /api/decks/deck-1',
      'GET /api/relationships/rel-1/lesson-log',
      'GET /api/relationships/rel-1/scheduled-lessons',
      'POST /api/relationships/rel-1/homework',
    ]);
    expect(calls[2].body).toEqual({
      notes: [
        { hanzi: '刮风', pinyin: 'guā fēng', english: 'windy', fun_facts: undefined, sentence_clue: '今天刮风。' },
        { hanzi: '下雨', pinyin: 'xià yǔ', english: 'rain', fun_facts: undefined, sentence_clue: undefined },
        { hanzi: '晴天', pinyin: 'qíng tiān', english: 'sunny', fun_facts: undefined, sentence_clue: undefined },
      ],
    });
    // A real homework assignment: both (one-off pass + long-term), due at the next logged lesson, top of the queue.
    expect(calls[6].body).toEqual({ items: [{ kind: 'deck', source_id: 'deck-1', mode: 'both', due_date: '2026-10-01', priority: 'core' }], today: '2026-09-28' });
    expect(result.message).toContain('as one-off homework due Thu 1 Oct, then in long-term review');
    expect(result.message).toMatch(/^SENT to /);
    expect(result.message).toContain('still generating in the background');
  });

  it('create_deck_for_student refuses before creating anything when the caller is the student', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/relationships': () => ({
        students: [],
        tutors: [{ id: 'rel-9', requester_id: 'tutor-x', recipient_id: 'tutor-1', requester_role: 'tutor', status: 'active', requester: { name: 'Stephanie' } }],
      }),
      'POST /api/decks': () => { throw new Error('must not be called'); },
    });
    registerStudentDeckTools(ctx, { audioWait: { attempts: 1, delayMs: 0 } });
    const result = await tools.get('create_deck_for_student')!({
      relationship_id: 'rel-9', name: 'Weather', notes: [{ hanzi: '刮风', pinyin: 'guā fēng', english: 'windy' }],
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('you are the STUDENT');
    expect(text(result)).toContain('Stephanie');
    expect(text(result)).toContain('Nothing was created');
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /api/relationships']);
  });

  it('create_homework_deck keeps the deck in the tutor account and says so when sending fails', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/relationships': () => ({ students: [{ id: 'rel-1', requester_id: 'tutor-1', recipient_id: 's', requester_role: 'tutor', status: 'active' }], tutors: [] }),
      'POST /api/decks': () => ({ id: 'deck-1', name: 'Weather' }),
      'POST /api/decks/deck-1/notes/batch?check=sync': (body) => ({ created: (body as { notes: Array<{ hanzi: string }> }).notes.map(n => ({ id: 'n1', hanzi: n.hanzi, audio_url: 'a.mp3' })), failed: [] }),
      'GET /api/decks/deck-1': () => ({ id: 'deck-1', notes: [{ id: 'n1', audio_url: 'a.mp3' }] }),
      'GET /api/relationships/rel-1/lesson-log': () => ({ entries: [] }),
      'POST /api/relationships/rel-1/homework': () => { throw new ApiError(400, 'The student no longer has an account', null); },
    });
    registerStudentDeckTools(ctx, { audioWait: { attempts: 1, delayMs: 0 } });
    const result = await tools.get('create_homework_deck')!({
      send_now: true, confirm: true, relationship_id: 'rel-1', name: 'Weather', notes: [{ hanzi: '刮风', pinyin: 'guā fēng', english: 'windy' }],
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('saved in your account but could NOT be sent');
    expect(calls.map(c => `${c.method} ${c.path}`).at(-1)).toBe('POST /api/relationships/rel-1/homework');
  });

  it('add_words_to_student_deck adds to the tutor deck only, unless update_student_copy + confirm', async () => {
    const { ctx, tools, calls } = fakeContext({
      'GET /api/relationships': () => ({ students: [{ id: 'rel-1', requester_id: 'tutor-1', recipient_id: 'student-1', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome' } }, { id: 'rel-2', requester_id: 'tutor-1', recipient_id: 'student-2', requester_role: 'tutor', status: 'active', recipient: { name: 'Mei' } }], tutors: [] }),
      'GET /api/relationships/rel-1/shared-decks': () => [{ id: 'share-1', source_deck_id: 'src', target_deck_id: 'tgt', source_deck_name: 'Weather' }],
      'POST /api/decks/src/notes/batch?check=sync': () => ({ created: [{ id: 'n9', hanzi: '雾', audio_url: null }], failed: [] }),
      'GET /api/decks/src': () => ({ id: 'src', notes: [{ id: 'n9', audio_url: 'c.mp3' }] }),
      'POST /api/relationships/rel-1/shared-decks/share-1/update': () => ({ shared_deck_id: 'share-1', target_deck_id: 'tgt', added: 1, kept: 3, audio_filled: 0 }),
    });
    registerStudentDeckTools(ctx, { audioWait: { attempts: 1, delayMs: 0 } });

    const kept = JSON.parse(text(await tools.get('add_words_to_student_deck')!({
      relationship_id: 'rel-1', shared_deck_id: 'share-1', notes: [{ hanzi: '雾', pinyin: 'wù', english: 'fog' }],
    })));
    expect(kept).toMatchObject({ sent: false, tutor_deck_id: 'src', created: 1 });
    expect(kept.message).toContain('not sent');
    expect(calls.map(c => c.path)).not.toContain('/api/relationships/rel-1/shared-decks/share-1/update');

    const refused = await tools.get('add_words_to_student_deck')!({ relationship_id: 'rel-1', shared_deck_id: 'share-1', notes: [], update_student_copy: true });
    expect(refused.isError).toBe(true);

    calls.length = 0;
    const result = JSON.parse(text(await tools.get('add_words_to_student_deck')!({
      relationship_id: 'rel-1', shared_deck_id: 'share-1', notes: [{ hanzi: '雾', pinyin: 'wù', english: 'fog' }], update_student_copy: true, confirm: true,
    })));
    expect(result).toMatchObject({ sent: true, tutor_deck_id: 'src', student_deck_id: 'tgt', created: 1, student_copy: { added: 1, kept: 3 } });
    expect(result.message).toMatch(/^SENT to Jerome: /);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'GET /api/relationships',
      'GET /api/relationships/rel-1/shared-decks',
      'POST /api/decks/src/notes/batch?check=sync',
      'GET /api/decks/src',
      'POST /api/relationships/rel-1/shared-decks/share-1/update',
    ]);

    const unknown = await tools.get('add_words_to_student_deck')!({ relationship_id: 'rel-1', shared_deck_id: 'nope', notes: [] });
    expect(unknown.isError).toBe(true);
    expect(text(unknown)).toContain('share-1 (Weather)');
  });

  it('get_starter_deck posts to the idempotent starter route', async () => {
    const { ctx, tools, calls } = fakeContext({
      'POST /api/decks/starter': () => ({ deck: { id: 'st', name: 'Starter Chinese' }, created: false, word_count: 15 }),
    });
    registerStudentDeckTools(ctx);
    const result = JSON.parse(text(await tools.get('get_starter_deck')!({})));
    expect(result).toMatchObject({ deck_id: 'st', created: false, word_count: 15 });
    expect(calls).toEqual([{ method: 'POST', path: '/api/decks/starter', body: {} }]);
  });
});
