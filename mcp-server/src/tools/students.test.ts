import { describe, it, expect } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { registerStudentTools } from './students.js';
import type { ToolContext } from './context.js';
import type { ApiClient } from '../api.js';
import { ApiError } from '../api.js';
import {
  audioUrl,
  clampInt,
  compactInvite,
  compactMessage,
  compactMyRelationships,
  compactRecording,
  compactSharedDeckProgress,
  compactStruggling,
  compactStudentRow,
  filterRecordings,
  lastMessages,
  normalizeDateParam,
  ratingLabel,
} from './students/shape.js';
import type {
  InsightRecording,
  InviteRow,
  MessageRow,
  MyRelationships,
  SharedDeckProgress,
  StrugglingNote,
  StudentOverview,
} from './students/types.js';

const API = 'https://api.example.test';

// ---------- Fixtures ----------

const note = { id: 'n1', hanzi: '谢谢', pinyin: 'xièxie', english: 'thanks', deck_id: 'd1', deck_name: 'HSK 1' };

function overview(partial: Partial<StudentOverview> = {}): StudentOverview {
  return {
    relationship_id: 'rel-1',
    student: { id: 'u-student', name: 'Mei', email: 'mei@example.com', picture_url: null },
    joined_at: '2026-09-01T00:00:00.000Z',
    joined_via_invite: true,
    is_new: false,
    status: {
      last_studied_at: '2026-09-19T08:00:00.000Z',
      studied_today: false,
      streak_days: 3,
      today: { reviews: 0, accuracy: null, time_ms: 0 },
    },
    pills: { struggling_words: 2, recordings_to_hear: 1, homework_percent: 40 , flags_open: 0},
    needs_attention: Array.from({ length: 7 }, (_, i) => ({
      note: { ...note, id: `n${i}`, hanzi: `词${i}` },
      attempts: 4,
      again_count: 2,
      hard_count: 1,
      wrong_answers: ['谢射'],
      wrong_typed_count: 1,
      last_reviewed_at: '2026-09-19T08:00:00.000Z',
      recording: i === 0 ? { event_id: 'ev-1', recording_url: 'recordings/ev-1.webm' } : null,
      recordings_unheard: i === 0 ? 1 : 0,
    })),
    homework: {
      percent: 40,
      cards_total: 30,
      cards_started: 12,
      cards_mastered: 6,
      lessons_total: 1,
      lessons_completed: 0,
      decks: [],
      lessons: [],
    },
    setup: {
      steps: [
        { key: 'signed_in', title: 'Signed in', done: true, detail: 'Joined 1 Sep' },
        { key: 'homework', title: 'Homework', done: true, detail: '1 deck' },
        { key: 'installed', title: 'Installed', done: false, detail: 'Browser only' },
        { key: 'first_session', title: 'First session', done: false, detail: '' },
      ],
      done_count: 2,
      install_kind: 'browser',
      audio: { cached: 0, total: 90 },
      last_opened_at: null,
      invite: null,
    },
    activity: [{ day: '2026-09-19', reviews: 20, accuracy: 0.8, time_ms: 300000 }],
    last_conversation_id: 'conv-1',
    ...partial,
  };
}

function recording(id: string, mark: InsightRecording['mark'] = null): InsightRecording {
  return {
    event_id: id,
    note,
    card_type: 'hanzi_to_meaning',
    rating: 2,
    reviewed_at: '2026-09-18T10:00:00.000Z',
    recording_url: `recordings/${id}.webm`,
    user_answer: null,
    mark,
  };
}

// ---------- Pure helpers ----------

describe('audioUrl', () => {
  it('turns an R2 key into the API audio route', () => {
    expect(audioUrl(API, 'recordings/ev-1.webm')).toBe(`${API}/api/audio/recordings/ev-1.webm`);
    expect(audioUrl(`${API}/`, '/recordings/ev-1.webm')).toBe(`${API}/api/audio/recordings/ev-1.webm`);
  });
  it('keeps absolute URLs and already-routed paths', () => {
    expect(audioUrl(API, 'https://cdn/x.webm')).toBe('https://cdn/x.webm');
    expect(audioUrl(API, '/api/audio/recordings/a.webm')).toBe(`${API}/api/audio/recordings/a.webm`);
    expect(audioUrl(API, null)).toBeNull();
  });
});

describe('normalizeDateParam', () => {
  it('passes bare dates through so the API can widen them to the whole day', () => {
    expect(normalizeDateParam('2026-09-01', 'from')).toBe('2026-09-01');
  });
  it('normalises timestamps to ISO and drops blanks', () => {
    expect(normalizeDateParam('2026-09-01T10:00:00+02:00', 'from')).toBe('2026-09-01T08:00:00.000Z');
    expect(normalizeDateParam('', 'from')).toBeUndefined();
    expect(normalizeDateParam(undefined, 'from')).toBeUndefined();
  });
  it('rejects garbage with the parameter name', () => {
    expect(() => normalizeDateParam('last tuesday', 'to')).toThrow(/^to must be an ISO date/);
  });
});

describe('clampInt / ratingLabel', () => {
  it('clamps and falls back', () => {
    expect(clampInt(undefined, 1, 100, 15)).toBe(15);
    expect(clampInt(1000, 1, 100, 15)).toBe(100);
    expect(clampInt(2.6, 1, 100, 15)).toBe(3);
  });
  it('labels ratings', () => {
    expect([0, 1, 2, 3].map(ratingLabel)).toEqual(['again', 'hard', 'good', 'easy']);
    expect(ratingLabel(null)).toBeNull();
  });
});

describe('compactStudentRow', () => {
  it('keeps the ids and status, trims needs_attention to 5 and omits setup for active students', () => {
    const row = compactStudentRow(overview(), API);
    expect(row.relationship_id).toBe('rel-1');
    expect(row.student).toEqual({ id: 'u-student', name: 'Mei', email: 'mei@example.com' });
    expect(row.needs_attention).toHaveLength(5);
    expect(row.needs_attention[0].latest_recording).toEqual({
      event_id: 'ev-1',
      audio_url: `${API}/api/audio/recordings/ev-1.webm`,
    });
    expect(row.needs_attention[0].wrong_answers).toEqual(['谢射']);
    expect('setup' in row).toBe(false);
    expect(row.homework).toEqual({
      one_off: null,
      percent: 40,
      cards_total: 30,
      cards_started: 12,
      cards_mastered: 6,
      lessons_total: 1,
      lessons_completed: 0,
    });
    expect(row.last_conversation_id).toBe('conv-1');
  });
  it('carries the one-off homework headline when the API has it', () => {
    const one_off = { state: 'all_done' as const, total: 2, done: 2, open: 0, overdue: 0, due_today: 0, percent: 100, label: '✓ All done this week', pill: 'Homework ✓ all done this week' };
    const base = overview();
    const row = compactStudentRow({ ...base, pills: { ...base.pills, homework_percent: 100, homework: one_off }, homework: { ...base.homework, percent: 100, one_off } }, API);
    expect(row.homework.one_off).toEqual(one_off);
    expect(row.pills.homework?.label).toBe('✓ All done this week');
  });
  it('includes the setup checklist for a brand-new student', () => {
    const row = compactStudentRow(overview({ is_new: true }), API);
    expect(row.setup?.done_count).toBe(2);
    expect(row.setup?.steps.map((s) => s.key)).toEqual(['signed_in', 'homework', 'installed', 'first_session']);
    expect(row.setup?.install_kind).toBe('browser');
  });
});

describe('compactMyRelationships', () => {
  it('names the other party from either side of the relationship', () => {
    const me = { id: 'me', name: 'Jerome', email: 'j@example.com' };
    const tutor = { id: 't', name: 'Laoshi', email: 'l@example.com' };
    const mine: MyRelationships = {
      tutors: [
        {
          id: 'rel-t',
          requester_id: 't',
          recipient_id: 'me',
          requester_role: 'tutor',
          status: 'active',
          created_at: '2026-01-01',
          accepted_at: '2026-01-02',
          requester: tutor,
          recipient: me,
        },
      ],
      students: [],
      pending_incoming: [],
      pending_outgoing: [
        {
          id: 'rel-p',
          requester_id: 'me',
          recipient_id: 'x',
          requester_role: 'tutor',
          status: 'pending',
          created_at: '2026-02-01',
          accepted_at: null,
          requester: me,
          recipient: { id: 'x', name: null, email: 'x@example.com' },
        },
      ],
    };
    const out = compactMyRelationships(mine, 'me');
    expect(out.my_tutors).toEqual([{ relationship_id: 'rel-t', tutor, since: '2026-01-02' }]);
    expect(out.pending_outgoing[0]).toMatchObject({ relationship_id: 'rel-p', to: { id: 'x' }, i_would_be: 'tutor' });
    expect(out.pending_incoming).toEqual([]);
  });
});

describe('insights shaping', () => {
  it('drops the bulky events array from struggling words and flattens the note', () => {
    const s: StrugglingNote = {
      note,
      score: 3.2,
      attempts: 5,
      again_count: 3,
      again_rate: 0.6,
      hard_count: 1,
      forgot_count: 2,
      avg_time_ms: 4000,
      last_reviewed_at: '2026-09-18T10:00:00.000Z',
      by_card_type: { meaning_to_hanzi: { attempts: 5, again_count: 3, accuracy: 0.4 } },
      wrong_answers: ['谢射', '射谢'],
      wrong_typed_count: 2,
      recordings_count: 0,
      events: [{ big: true }],
    };
    const out = compactStruggling(s) as Record<string, unknown>;
    expect(out.events).toBeUndefined();
    expect(out.note).toBeUndefined();
    expect(out).toMatchObject({ note_id: 'n1', hanzi: '谢谢', deck: 'HSK 1', deck_id: 'd1', wrong_answers: ['谢射', '射谢'] });
  });
  it('filters and compacts recordings', () => {
    const marked = recording('b', { review_event_id: 'b', status: 'needs_work', comment: 'tone', updated_at: 'now' });
    const list = [recording('a'), marked];
    expect(filterRecordings(list, true).map((r) => r.event_id)).toEqual(['a']);
    expect(filterRecordings(list, false)).toHaveLength(2);
    expect(compactRecording(marked, API)).toEqual({
      event_id: 'b',
      hanzi: '谢谢',
      pinyin: 'xièxie',
      english: 'thanks',
      deck: 'HSK 1',
      card_type: 'hanzi_to_meaning',
      rating: 'good',
      recorded_at: '2026-09-18T10:00:00.000Z',
      audio_url: `${API}/api/audio/recordings/b.webm`,
      user_answer: null,
      mark: { status: 'needs_work', comment: 'tone', updated_at: 'now' },
    });
  });
});

describe('messages', () => {
  it('labels my own messages and keeps only the tail', () => {
    const m = (id: string, sender_id: string): MessageRow => ({
      id,
      conversation_id: 'c',
      sender_id,
      content: `msg ${id}`,
      created_at: id,
      check_status: null,
      check_feedback: null,
      recording_url: null,
      reply_to_message_id: null,
      translation: null,
      sender: { id: sender_id, name: sender_id === 'me' ? 'Jerome' : 'Mei' },
    });
    const msgs = [m('1', 'me'), m('2', 'stu'), m('3', 'stu')];
    expect(lastMessages(msgs, 2).map((x) => x.id)).toEqual(['2', '3']);
    expect(lastMessages(msgs, 10)).toHaveLength(3);
    expect(compactMessage(msgs[0], 'me', API).from).toBe('me');
    expect(compactMessage(msgs[1], 'me', API).from).toBe('Mei');
    expect('audio_url' in compactMessage(msgs[1], 'me', API)).toBe(false);
  });
});

describe('compactSharedDeckProgress', () => {
  it('caps the words and labels recent ratings', () => {
    const p: SharedDeckProgress = {
      deck_name: 'HSK 1',
      shared_at: '2026-09-01',
      student: { id: 'u', name: 'Mei', email: null },
      completion: { total_cards: 6, cards_seen: 3, cards_mastered: 0, percent_seen: 50, percent_mastered: 0 },
      card_type_breakdown: {
        hanzi_to_meaning: { total: 2, new: 1, learning: 1, familiar: 0, mastered: 0 },
        meaning_to_hanzi: { total: 2, new: 1, learning: 1, familiar: 0, mastered: 0 },
        audio_to_hanzi: { total: 2, new: 1, learning: 1, familiar: 0, mastered: 0 },
      },
      notes: [
        { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'hello', mastery_percent: 60, recent_ratings: { hanzi_to_meaning: [2, 0], meaning_to_hanzi: [], audio_to_hanzi: [3] } },
        { hanzi: '谢谢', pinyin: 'xièxie', english: 'thanks', mastery_percent: 10, recent_ratings: { hanzi_to_meaning: [], meaning_to_hanzi: [], audio_to_hanzi: [] } },
      ],
      activity: { last_studied_at: null, total_study_time_ms: 0, reviews_last_7_days: 0 },
    };
    const out = compactSharedDeckProgress(p, 1);
    expect(out.words_total).toBe(2);
    expect(out.words).toHaveLength(1);
    expect(out.words[0].recent_ratings).toEqual({ hanzi_to_meaning: ['good', 'again'], meaning_to_hanzi: [], audio_to_hanzi: ['easy'] });
  });
});

describe('compactInvite', () => {
  it('parses share_deck_ids and summarises uses and redemptions', () => {
    const row: InviteRow = {
      id: 'tok',
      url: 'https://app/join/tok',
      status: 'used',
      email: null,
      inviter_role: 'tutor',
      share_deck_ids: '["d1","d2"]',
      max_uses: 1,
      use_count: 1,
      expires_at: null,
      revoked_at: null,
      created_at: '2026-09-01',
      note: 'for Mei',
      welcome_message: '欢迎!',
      opened_at: '2026-09-02',
      redemptions: [{ user_id: 'u', redeemed_at: '2026-09-03', user_name: 'Mei', user_email: 'mei@example.com' }],
    };
    const out = compactInvite(row);
    expect(out).toMatchObject({ invite_id: 'tok', share_deck_ids: ['d1', 'd2'], uses: '1/1', link_opened_at: '2026-09-02' });
    expect(out.redemptions).toEqual([{ user_id: 'u', name: 'Mei', email: 'mei@example.com', redeemed_at: '2026-09-03' }]);
    expect(compactInvite({ ...row, share_deck_ids: 'not json' }).share_deck_ids).toEqual([]);
  });
});

// ---------- Tool handlers end to end (fake server + fake API) ----------

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

interface Call {
  method: string;
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

function fakeContext(routes: Record<string, unknown | ((call: Call) => unknown)>) {
  const tools = new Map<string, { description: string; handler: Handler }>();
  const calls: Call[] = [];
  const signCalls: Call[] = [];
  const respond = (call: Call) => {
    const key = `${call.method} ${call.path}`;
    if (!(key in routes)) throw new ApiError(404, `No fake route for ${key}`, null);
    const r = routes[key];
    return typeof r === 'function' ? (r as (c: Call) => unknown)(call) : r;
  };
  const api = {
    baseUrl: API,
    get: async (path: string, query?: Record<string, unknown>) => {
      const call = { method: 'GET', path, query };
      calls.push(call);
      return respond(call);
    },
    post: async (path: string, body?: unknown) => {
      const call = { method: 'POST', path, body: body ?? {} };
      // Recording links are signed by the API (tools/media.ts): answered here, kept apart from `calls`.
      if (path === '/api/media/sign' && !(`POST ${path}` in routes)) {
        signCalls.push(call);
        const keys = (body as { keys: string[] }).keys;
        return { urls: Object.fromEntries(keys.map((k) => [k, `/api/audio/${k}?exp=1&sig=s`])) };
      }
      calls.push(call);
      return respond(call);
    },
    put: async (path: string, body?: unknown) => {
      const call = { method: 'PUT', path, body: body ?? {} };
      calls.push(call);
      return respond(call);
    },
    patch: async (path: string, body?: unknown) => {
      const call = { method: 'PATCH', path, body: body ?? {} };
      calls.push(call);
      return respond(call);
    },
    delete: async (path: string) => {
      const call = { method: 'DELETE', path };
      calls.push(call);
      return respond(call);
    },
  };
  const ctx = {
    server: {
      tool: (name: string, description: string, _shape: unknown, handler: Handler) => {
        tools.set(name, { description, handler });
      },
    },
    env: {},
    userId: 'me',
    userName: 'Jerome',
    userEmail: 'j@example.com',
    api: api as unknown as ApiClient,
  } as unknown as ToolContext;
  registerStudentTools(ctx);
  return { tools, calls, signCalls };
}

function parse(result: CallToolResult): Record<string, unknown> {
  const first = result.content[0];
  if (first.type !== 'text') throw new Error('expected text content');
  return JSON.parse(first.text) as Record<string, unknown>;
}

const EXPECTED_TOOLS = [
  'list_students',
  'get_student_overview',
  'get_student_profile',
  'update_student_profile',
  'set_student_study_budget',
  'get_student_insights',
  'get_student_history',
  'get_student_daily_progress',
  'get_student_day',
  'write_student_summary',
  'list_student_summaries',
  'list_student_recordings',
  'mark_recording',
  'clear_recording_mark',
  'log_lesson',
  'list_lesson_log',
  'delete_lesson_log_entry',
  'send_message_to_student',
  'list_conversations',
  'get_conversation_messages',
  'send_install_howto',
  'list_student_homework',
  'get_shared_deck_progress',
  'share_deck_with_student',
  'send_session_notes_items',
  'update_student_deck_copy',
  'move_student_deck',
  'remove_student_deck',
  'remove_student_lesson',
  'remove_student_reader',
  'list_card_flags',
  'reply_to_card_flag',
  'list_student_claude_chats',
  'get_student_claude_thread',
  'submit_session_notes',
  'get_session_notes_job',
  'list_session_notes_jobs',
  'create_student_invite',
  'list_invites',
  'revoke_invite',
];

describe('registerStudentTools', () => {
  it('registers every student tool with a description', () => {
    const { tools } = fakeContext({});
    expect([...tools.keys()].sort()).toEqual([...EXPECTED_TOOLS].sort());
    for (const [name, t] of tools) expect(t.description.length, name).toBeGreaterThan(40);
  });

  it('move_student_deck posts the move and returns the new position', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/relationships/rel-1/shared-decks/sd-1/move': (call: Call) => ({
        shared_deck_id: 'sd-1',
        target_deck_id: 'deck-s',
        queue_position: (call.body as { to: string }).to === 'top' ? 1 : 4,
        queue_total: 6,
      }),
    });
    const res = await tools.get('move_student_deck')!.handler({ relationship_id: 'rel-1', shared_deck_id: 'sd-1', to: 'top' });
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/relationships/rel-1/shared-decks/sd-1/move', body: { to: 'top' } });
    const text = (res.content[0] as { text: string }).text;
    expect(JSON.parse(text)).toEqual({ shared_deck_id: 'sd-1', target_deck_id: 'deck-s', queue_position: 1, queue_total: 6 });
  });

  it('list_student_recordings with queue: true reads the "Needs your ear" queue', async () => {
    const item = {
      event_id: 'ev-1',
      note: { id: 'n', hanzi: '银行', pinyin: 'yínháng', english: 'bank', deck_name: 'D', audio_url: 'generated/n.mp3' },
      card_type: 'hanzi_to_meaning', rating: 2, reviewed_at: '2026-10-01T10:00:00Z', recording_url: 'recordings/ev-1.webm',
      user_answer: null, mark: null,
      check: { status: 'done', transcript: '音行', transcript_match: false, score: 71.5, char_scores: [], weak_chars: [{ char: '银', score: 48, kind: 'tone' }], score_note: null },
      flag: null, reasons: ['heard_different', 'low_score', 'sounded_off'], labels: ['Heard: 音行', 'Pronunciation score 72', 'Sounded off: 银 (tone)'], in_queue: true,
    };
    const { tools, calls, signCalls } = fakeContext({
      'GET /api/relationships/rel-1/recordings/queue': () => ({ range: { from: 'a', to: 'b' }, view: 'queue', items: [item], counts: { queue: 1, all: 4, checking: 0 }, scoring: true }),
    });
    const out = parse(await tools.get('list_student_recordings')!.handler({ relationship_id: 'rel-1', queue: true }));
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/relationships/rel-1/recordings/queue' });
    expect(out).toMatchObject({ in_queue: 1, total: 1, pronunciation_scoring: true });
    const rec = (out.recordings as Array<Record<string, unknown>>)[0];
    expect(rec).toMatchObject({ event_id: 'ev-1', heard: '音行', pronunciation_score: 71.5, why: ['Heard: 音行', 'Pronunciation score 72', 'Sounded off: 银 (tone)'] });
    expect(rec.sounded_off).toEqual([{ char: '银', kind: 'tone', score: 48 }]);
    expect(String(rec.reference_audio_url)).toContain('generated/n.mp3');
    // The recording is private: a signed, expiring link for the transcript (tools/media.ts); the TTS clip stays plain.
    expect(rec.audio_url).toBe(`${API}/api/audio/recordings/ev-1.webm?exp=1&sig=s`);
    expect(String(rec.reference_audio_url)).not.toContain('sig=');
    expect(signCalls).toHaveLength(1);
    expect((signCalls[0].body as { keys: string[]; ttl_s: number })).toEqual({ keys: ['recordings/ev-1.webm'], ttl_s: 86400 });
  });

  it('list_student_recordings says whether the tutor recorded how it should sound', async () => {
    const base = {
      note: { id: 'n', hanzi: '银行', pinyin: 'yínháng', english: 'bank', deck_name: 'D', audio_url: null },
      card_type: 'hanzi_to_meaning', rating: 1, reviewed_at: '2026-10-01T10:00:00Z', recording_url: 'recordings/x.webm',
      user_answer: null, check: null, flag: null, reasons: [], labels: [], in_queue: false,
    };
    const items = [
      { ...base, event_id: 'ev-a', mark: { status: 'needs_work', comment: 'tone', updated_at: 'now', model_audio_url: '/api/recording-marks/ev-a/model-audio?v=1' } },
      { ...base, event_id: 'ev-b', mark: { status: 'needs_work', comment: 'tone', updated_at: 'now', model_audio_url: null } },
    ];
    const { tools } = fakeContext({
      'GET /api/relationships/rel-1/recordings/queue': () => ({ range: { from: 'a', to: 'b' }, view: 'all', items, counts: { queue: 0, all: 2, checking: 0 }, scoring: false }),
    });
    const out = parse(await tools.get('list_student_recordings')!.handler({ relationship_id: 'rel-1' }));
    const recs = out.recordings as Array<{ mark: { has_model_recording: boolean } }>;
    expect(recs.map((r) => r.mark.has_model_recording)).toEqual([true, false]);
  });

  it('list_student_homework tells Claude how to take homework back', () => {
    const { tools } = fakeContext({});
    const d = tools.get('list_student_homework')!.description;
    for (const name of ['remove_student_deck', 'remove_student_lesson', 'remove_student_reader']) expect(d).toContain(name);
  });

  it('remove_student_deck: dry run previews, then deletes the copy (by share or copy id)', async () => {
    const preview = { kind: 'deck', shared_deck_id: 'sd-1', target_deck_id: 'deck-s', words_total: 319, words_met: 0, reviews: 0, can_delete_source: true };
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/shared-decks/sd-1/removal': preview,
      'DELETE /api/relationships/rel-1/shared-decks/sd-1': { removed: true, words_met: 0, reviews: 0, assignments_cancelled: 1, source_deleted: false },
      'DELETE /api/relationships/rel-1/shared-decks/deck-s?delete_source=1': { removed: true, words_met: 0, reviews: 0, assignments_cancelled: 0, source_deleted: true },
    });
    const dry = parse(await tools.get('remove_student_deck')!.handler({ relationship_id: 'rel-1', shared_deck_id: 'sd-1', dry_run: true }));
    expect(dry).toMatchObject({ dry_run: true, words_total: 319, can_delete_source: true });
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    const done = parse(await tools.get('remove_student_deck')!.handler({ relationship_id: 'rel-1', shared_deck_id: 'sd-1' }));
    expect(done).toMatchObject({ removed: true, assignments_cancelled: 1 });
    const both = parse(await tools.get('remove_student_deck')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-s', delete_source: true }));
    expect(both.source_deleted).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/relationships/rel-1/shared-decks/sd-1/removal',
      'DELETE /api/relationships/rel-1/shared-decks/sd-1',
      'DELETE /api/relationships/rel-1/shared-decks/deck-s?delete_source=1',
    ]);
  });

  it('remove_student_deck needs an id and surfaces API refusals', async () => {
    const { tools, calls } = fakeContext({});
    const res = await tools.get('remove_student_deck')!.handler({ relationship_id: 'rel-1' });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
    const refused = await tools.get('remove_student_deck')!.handler({ relationship_id: 'rel-1', deck_id: 'own-deck' });
    expect(refused.isError).toBe(true);
  });

  it('remove_student_lesson / remove_student_reader hit their endpoints', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/student-lessons/l-1/removal': { kind: 'lesson', lesson_id: 'l-1', title: 'Tones', completions: 2 },
      'DELETE /api/relationships/rel-1/student-lessons/l-1': { removed: true, words_met: 0, reviews: 2, assignments_cancelled: 0, source_deleted: false },
      'DELETE /api/relationships/rel-1/shared-readers/sr-1': { removed: true, words_met: 0, reviews: 0, assignments_cancelled: 0, source_deleted: false },
    });
    expect(parse(await tools.get('remove_student_lesson')!.handler({ relationship_id: 'rel-1', lesson_id: 'l-1', dry_run: true }))).toMatchObject({ completions: 2 });
    expect(parse(await tools.get('remove_student_lesson')!.handler({ relationship_id: 'rel-1', lesson_id: 'l-1' }))).toMatchObject({ removed: true });
    expect(parse(await tools.get('remove_student_reader')!.handler({ relationship_id: 'rel-1', shared_reader_id: 'sr-1' }))).toMatchObject({ removed: true });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/relationships/rel-1/student-lessons/l-1/removal',
      'DELETE /api/relationships/rel-1/student-lessons/l-1',
      'DELETE /api/relationships/rel-1/shared-readers/sr-1',
    ]);
  });

  it('get_student_overview carries the tutor\'s private student profile', async () => {
    const profile = { relationship_id: 'rel-1', body: 'Adult beginner, no handwriting.', level: 'beginner', handwriting: false, words_per_lesson: 15, updated_at: '2026-09-27T10:00:00.000Z' };
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/overview': overview({ has_profile: true }),
      'GET /api/relationships/rel-1/student-profile': { profile },
    });
    const out = parse(await tools.get('get_student_overview')!.handler({ relationship_id: 'rel-1' }));
    expect(out.student_profile).toEqual(profile);
    expect(out.has_student_profile).toBe(true);
    expect(calls.map((c) => c.path).sort()).toEqual(['/api/relationships/rel-1/overview', '/api/relationships/rel-1/student-profile']);
  });

  it('set_student_study_budget PUTs the change (null = default) and reports the new budget', async () => {
    const budget = { new_cards_per_day: 5, secondary_cards_per_day: 6, is_default: false, set_by_id: 'tutor', set_by_name: 'Minghui', set_by_tutor: true, set_at: '2026-10-03T08:00:00.000Z' };
    const { tools, calls } = fakeContext({
      'PUT /api/relationships/rel-1/student-study-budget': { budget, changed: true, message_sent: true },
    });
    const out = parse(await tools.get('set_student_study_budget')!.handler({ relationship_id: 'rel-1', new_cards_per_day: 5, secondary_cards_per_day: null }));
    expect(calls).toEqual([expect.objectContaining({ method: 'PUT', path: '/api/relationships/rel-1/student-study-budget', body: { new_cards_per_day: 5, secondary_cards_per_day: null } })]);
    expect(out).toEqual({
      study_budget: { new_words_per_day: 5, extra_cards_per_day: 6, is_default: false, set_by: 'tutor', set_by_name: 'Minghui', set_at: '2026-10-03T08:00:00.000Z', pause_new_when_reviews_over: null },
      summary: '5 new words + 6 extra a day',
      changed: true,
      chat_message_sent: true,
    });
  });

  it('set_student_study_budget refuses an empty change without calling the API', async () => {
    const { tools, calls } = fakeContext({});
    const res = await tools.get('set_student_study_budget')!.handler({ relationship_id: 'rel-1' });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('list_students / get_student_overview carry the study budget', async () => {
    const study_budget = { new_cards_per_day: 3, secondary_cards_per_day: 6, is_default: true, set_by_id: null, set_by_name: null, set_by_tutor: false, set_at: null, pause_new_when_reviews_over: null };
    const { tools } = fakeContext({ 'GET /api/relationships/rel-1/overview': overview({ study_budget }) });
    const out = parse(await tools.get('get_student_overview')!.handler({ relationship_id: 'rel-1' }));
    expect(out.study_budget).toEqual({ new_words_per_day: 3, extra_cards_per_day: 6, is_default: true, set_by: null, set_by_name: null, set_at: null, pause_new_when_reviews_over: null });
  });

  it('set_student_study_budget passes "pause new cards on heavy days" and validates it first', async () => {
    const budget = { new_cards_per_day: 3, secondary_cards_per_day: 6, is_default: true, set_by_id: 'tutor', set_by_name: 'Minghui', set_by_tutor: true, set_at: '2026-10-21T08:00:00.000Z', pause_new_when_reviews_over: 100 };
    const { tools, calls } = fakeContext({
      'PUT /api/relationships/rel-1/student-study-budget': { budget, changed: true, message_sent: false },
    });
    const out = parse(await tools.get('set_student_study_budget')!.handler({ relationship_id: 'rel-1', pause_new_when_reviews_over: 100 }));
    expect(calls).toEqual([expect.objectContaining({ method: 'PUT', body: { pause_new_when_reviews_over: 100 } })]);
    expect(out).toMatchObject({
      study_budget: { pause_new_when_reviews_over: 100 },
      summary: '3 new words + 6 extra a day · Pauses new cards on days with more than 100 reviews due',
      chat_message_sent: false,
    });
    const bad = fakeContext({});
    const res = await bad.tools.get('set_student_study_budget')!.handler({ relationship_id: 'rel-1', pause_new_when_reviews_over: 5 });
    expect(res.isError).toBe(true);
    expect(bad.calls).toHaveLength(0);
  });

  it('get_student_overview carries today\'s review load', async () => {
    const { tools } = fakeContext({ 'GET /api/relationships/rel-1/overview': overview({ review_load: { load: 124, threshold: 100, paused: true } }) });
    const out = parse(await tools.get('get_student_overview')!.handler({ relationship_id: 'rel-1' }));
    expect(out.review_load).toEqual({ load: 124, threshold: 100, paused: true });
  });

  it('get_student_overview still works when the profile cannot be read', async () => {
    const { tools } = fakeContext({ 'GET /api/relationships/rel-1/overview': overview() });
    const out = parse(await tools.get('get_student_overview')!.handler({ relationship_id: 'rel-1' }));
    expect(out.student_profile).toBeNull();
    expect(out.has_student_profile).toBe(false);
  });

  it('get_student_profile / update_student_profile: only the fields passed change', async () => {
    const current = { relationship_id: 'rel-1', body: 'Likes football.', level: 'beginner', handwriting: false, words_per_lesson: 15, updated_at: 'x' };
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/student-profile': { profile: current },
      'PUT /api/relationships/rel-1/student-profile': (call: Call) => ({ profile: { ...(call.body as object), relationship_id: 'rel-1', updated_at: 'y' } }),
    });
    expect(parse(await tools.get('get_student_profile')!.handler({ relationship_id: 'rel-1' }))).toEqual({ profile: current });

    const out = parse(await tools.get('update_student_profile')!.handler({ relationship_id: 'rel-1', words_per_lesson: 10, handwriting: null }));
    expect(calls.at(-1)).toMatchObject({
      method: 'PUT',
      path: '/api/relationships/rel-1/student-profile',
      body: { body: 'Likes football.', level: 'beginner', handwriting: null, words_per_lesson: 10 },
    });
    expect(out.deleted).toBe(false);
    for (const t of ['get_student_profile', 'update_student_profile']) expect(tools.get(t)!.description).toContain('never sees it');
  });

  it('update_student_profile refuses an over-long body before calling the API', async () => {
    const { tools, calls } = fakeContext({ 'GET /api/relationships/rel-1/student-profile': { profile: null } });
    const res = await tools.get('update_student_profile')!.handler({ relationship_id: 'rel-1', body: 'x'.repeat(8001) });
    expect(res.isError).toBe(true);
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('list_students calls the dashboard with tz_offset and the relationships list, in parallel', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/tutor/dashboard': {
        students: [overview()],
        invites: [
          {
            id: 'tok',
            url: 'https://app/join/tok',
            email: null,
            inviter_role: 'tutor',
            created_at: '2026-09-10',
            expires_at: null,
            note: null,
            share_deck_count: 1,
            opened_at: '2026-09-11',
          },
        ],
        homework_decks: [{ deck_id: 'd1', name: 'HSK 1', note_count: 10 }],
        generated_at: '2026-09-20T00:00:00.000Z',
      },
      'GET /api/relationships': { tutors: [], students: [], pending_incoming: [], pending_outgoing: [], pending_invitations: [] },
    });
    const out = parse(await tools.get('list_students')!.handler({ tz_offset_minutes: -120 }));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/tutor/dashboard', 'GET /api/relationships']);
    expect(calls[0].query).toEqual({ tz_offset: -120 });
    expect((out.students as unknown[]).length).toBe(1);
    expect((out.students as Array<{ relationship_id: string }>)[0].relationship_id).toBe('rel-1');
    expect(out.pending_invites).toEqual([
      expect.objectContaining({ invite_id: 'tok', link_opened_at: '2026-09-11', share_deck_count: 1 }),
    ]);
    expect(out.my_tutors).toEqual([]);
    expect(out.homework_decks).toEqual([{ deck_id: 'd1', name: 'HSK 1', note_count: 10 }]);
  });

  it('get_student_insights forwards the range, trims lists to top_n and drops events', async () => {
    const struggling = Array.from({ length: 20 }, (_, i) => ({
      note: { ...note, id: `n${i}` },
      score: 20 - i,
      attempts: 3,
      again_count: 1,
      again_rate: 0.3,
      hard_count: 0,
      forgot_count: 0,
      avg_time_ms: null,
      last_reviewed_at: '2026-09-18',
      by_card_type: {},
      wrong_answers: [],
      wrong_typed_count: 0,
      recordings_count: 0,
      events: [{}, {}],
    }));
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/insights': {
        range: { from: '2026-09-01T00:00:00.000Z', to: '2026-09-20T23:59:59.999Z' },
        since_lesson: null,
        latest_lesson: null,
        totals: { reviews: 100 },
        struggling,
        going_well: [],
        activity: { lessons: [], readers: [], quests: [] },
        recordings: [recording('a')],
      },
    });
    const out = parse(
      await tools.get('get_student_insights')!.handler({ relationship_id: 'rel-1', from: '2026-09-01', to: '2026-09-20', top_n: 3 })
    );
    expect(calls[0].query).toEqual({ from: '2026-09-01', to: '2026-09-20' });
    expect(out.struggling_total).toBe(20);
    expect((out.struggling as unknown[]).length).toBe(3);
    expect((out.struggling as Array<Record<string, unknown>>)[0].events).toBeUndefined();
    expect((out.recordings as Array<Record<string, unknown>>)[0].audio_url).toBe(`${API}/api/audio/recordings/a.webm?exp=1&sig=s`);
  });

  it('get_student_history passes every filter as a query param and returns next_cursor', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/history': {
        range: { from: 'f', to: 't' },
        events: [
          {
            event_id: 'e1',
            card_id: 'c1',
            card_type: 'meaning_to_hanzi',
            note_id: 'n1',
            hanzi: '谢谢',
            pinyin: 'xièxie',
            english: 'thanks',
            deck_id: 'd1',
            deck_name: 'HSK 1',
            rating: 0,
            time_spent_ms: 5000,
            user_answer: '谢射',
            recording_url: null,
            reviewed_at: '2026-09-18T10:00:00.000Z',
          },
        ],
        next_cursor: '2026-09-18T10:00:00.000Z|e1',
        decks: [{ id: 'd1', name: 'HSK 1' }],
      },
    });
    const out = parse(
      await tools.get('get_student_history')!.handler({
        relationship_id: 'rel-1',
        deck_id: 'd1',
        card_type: 'meaning_to_hanzi',
        rating: 0,
        q: '谢',
        cursor: 'abc|def',
        limit: 25,
      })
    );
    expect(calls[0].query).toEqual({
      from: undefined,
      to: undefined,
      deck_id: 'd1',
      card_type: 'meaning_to_hanzi',
      rating: 0,
      q: '谢',
      cursor: 'abc|def',
      limit: 25,
    });
    expect(out.next_cursor).toBe('2026-09-18T10:00:00.000Z|e1');
    expect((out.events as Array<Record<string, unknown>>)[0]).toMatchObject({ rating: 'again', user_answer: '谢射', deck: 'HSK 1' });
    expect(out.decks).toEqual([{ id: 'd1', name: 'HSK 1' }]);
  });

  it('send_message_to_student opens the pair conversation then posts the message', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/relationships/rel-1/conversations/open': { conversation_id: 'conv-9', created: true },
      'POST /api/conversations/conv-9/messages': (call: Call) => ({
        id: 'm1',
        content: (call.body as { content: string }).content,
        created_at: '2026-09-20T09:00:00.000Z',
      }),
    });
    const out = parse(await tools.get('send_message_to_student')!.handler({ relationship_id: 'rel-1', text: '今天练习第三课' }));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/relationships/rel-1/conversations/open',
      'POST /api/conversations/conv-9/messages',
    ]);
    expect(calls[1].body).toEqual({ content: '今天练习第三课' });
    expect(out).toEqual({
      conversation_id: 'conv-9',
      conversation_created: true,
      message: { message_id: 'm1', content: '今天练习第三课', created_at: '2026-09-20T09:00:00.000Z' },
    });
  });

  it('send_message_to_student always posts into the one chat of the pair', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/relationships/rel-1/conversations/open': { conversation_id: 'conv-1', created: false },
      'POST /api/conversations/conv-1/messages': { id: 'm2', content: 'hi', created_at: 'now' },
    });
    // An old caller still passing conversation_id is not sent anywhere else.
    await tools.get('send_message_to_student')!.handler({ relationship_id: 'rel-1', text: 'hi', conversation_id: 'conv-2' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/relationships/rel-1/conversations/open',
      'POST /api/conversations/conv-1/messages',
    ]);
  });

  it('get_conversation_messages reads the pair\'s chat from a relationship_id', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/relationships/rel-1/conversations/open': { conversation_id: 'conv-1', created: false },
      'GET /api/conversations/conv-1/messages': { messages: [], latest_timestamp: null },
    });
    const out = parse(await tools.get('get_conversation_messages')!.handler({ relationship_id: 'rel-1' }));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/relationships/rel-1/conversations/open',
      'GET /api/conversations/conv-1/messages',
    ]);
    expect(out).toEqual({ conversation_id: 'conv-1', total: 0, messages: [] });
  });

  it('the chat tools leave out practice chats with Claude that moved into the Claude threads', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-ai/conversations': [],
      'GET /api/conversations/conv-ai/messages': () => {
        throw new ApiError(404, 'This practice chat with Claude is now a Claude chat (thread)', null);
      },
    });
    await tools.get('list_conversations')!.handler({ relationship_id: 'rel-ai' });
    const r = await tools.get('get_conversation_messages')!.handler({ conversation_id: 'conv-ai' });
    expect(calls.map((c) => [c.path, c.query])).toEqual([
      ['/api/relationships/rel-ai/conversations', { exclude_ai: '1' }],
      ['/api/conversations/conv-ai/messages', { exclude_ai: '1' }],
    ]);
    expect(r.isError).toBe(true);
  });

  it('mark_recording PUTs the status and comment; clear_recording_mark DELETEs', async () => {
    const { tools, calls } = fakeContext({
      'PUT /api/relationships/rel-1/recordings/ev-1/mark': { mark: { review_event_id: 'ev-1', status: 'needs_work', comment: 'tone', updated_at: 'now' } },
      'DELETE /api/relationships/rel-1/recordings/ev-1/mark': { success: true },
    });
    const out = parse(
      await tools.get('mark_recording')!.handler({ relationship_id: 'rel-1', event_id: 'ev-1', status: 'needs_work', comment: 'tone' })
    );
    expect(calls[0].body).toEqual({ status: 'needs_work', comment: 'tone' });
    expect(out.mark).toEqual({ status: 'needs_work', comment: 'tone', updated_at: 'now' });
    const cleared = await tools.get('clear_recording_mark')!.handler({ relationship_id: 'rel-1', event_id: 'ev-1' });
    expect(cleared.isError).toBeFalsy();
    expect(calls[1]).toEqual({ method: 'DELETE', path: '/api/relationships/rel-1/recordings/ev-1/mark' });
  });

  it('log_lesson defaults lesson_at to now (server side) and reports the student-notes copy', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/relationships/rel-1/lesson-log': {
        entry: { id: 'll1', relationship_id: 'rel-1', tutor_id: 'me', student_id: 'u', lesson_at: '2026-09-20T12:00:00.000Z', notes: 'Lesson 3', created_at: 'now' },
        student_lesson_note_id: 'note-1',
      },
    });
    const out = parse(await tools.get('log_lesson')!.handler({ relationship_id: 'rel-1', lesson_at: '2026-09-20', notes: 'Lesson 3' }));
    expect(calls[0].body).toEqual({ lesson_at: '2026-09-20', notes: 'Lesson 3' });
    expect(out.copied_to_student_notes).toBe(true);
    expect((out.entry as { id: string }).id).toBe('ll1');
  });

  it('list_student_homework combines shared decks, per-deck progress and student lessons', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/shared-decks': [
        { id: 'sd1', relationship_id: 'rel-1', source_deck_id: 'd1', target_deck_id: 'd1c', shared_at: 's', source_deck_name: 'HSK 1', target_deck_name: 'HSK 1 (from tutor)' },
      ],
      'GET /api/relationships/rel-1/student-lessons': {
        lessons: [{ id: 'l1', title: 'Tones', description: null, icon: null, source: 'library', created_at: 'c', exercise_count: 5, library_item_id: 'lib1', assigned_by: 'me', assigned_by_me: true, completions: 1, last_completed_at: 'x', last_rating: 2, last_score: { correct: 4, total: 5 } }],
      },
      'GET /api/relationships/rel-1/shared-readers': [
        { id: 'sr1', source_reader_id: 'r1', target_reader_id: 'r1c', shared_at: 's', source_title_chinese: '小猫', source_title_english: 'Kitten', target_title_chinese: '小猫', target_title_english: 'Kitten', target_deleted: false, page_count: 6, read_count: 0, last_read_at: null },
      ],
      'GET /api/relationships/rel-1/shared-decks/sd1/progress': {
        deck_name: 'HSK 1',
        shared_at: 's',
        student: { id: 'u', name: 'Mei', email: null },
        completion: { total_cards: 30, cards_seen: 10, cards_mastered: 2, percent_seen: 33, percent_mastered: 7 },
        card_type_breakdown: {},
        notes: [{ hanzi: '一', pinyin: 'yī', english: 'one', mastery_percent: 50, recent_ratings: { hanzi_to_meaning: [], meaning_to_hanzi: [], audio_to_hanzi: [] } }],
        activity: { last_studied_at: 'y', total_study_time_ms: 1000, reviews_last_7_days: 3 },
      },
    });
    const out = parse(await tools.get('list_student_homework')!.handler({ relationship_id: 'rel-1' }));
    expect(calls.map((c) => c.path)).toEqual([
      '/api/relationships/rel-1/shared-decks',
      '/api/relationships/rel-1/student-lessons',
      '/api/relationships/rel-1/shared-readers',
      '/api/relationships/rel-1/shared-decks/sd1/progress',
    ]);
    expect(out.readers).toEqual([expect.objectContaining({ shared_reader_id: 'sr1', title: '小猫', student_reader_id: 'r1c', read_count: 0 })]);
    expect(out.decks).toEqual([
      expect.objectContaining({
        shared_deck_id: 'sd1',
        name: 'HSK 1',
        completion: expect.objectContaining({ percent_seen: 33 }),
        activity: expect.objectContaining({ reviews_last_7_days: 3 }),
      }),
    ]);
    expect((out.decks as Array<Record<string, unknown>>)[0].notes).toBeUndefined();
    expect((out.lessons as Array<Record<string, unknown>>)[0]).toMatchObject({ lesson_id: 'l1', assigned_by_me: true, last_score: { correct: 4, total: 5 } });
  });

  it('create_student_invite always invites as tutor and returns the join url', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/invites': (call: Call) => ({
        id: 'tok',
        url: 'https://app/join/tok',
        status: 'active',
        email: (call.body as { email: string | null }).email,
        inviter_role: (call.body as { inviter_role: string }).inviter_role,
        share_deck_ids: JSON.stringify((call.body as { share_deck_ids: string[] }).share_deck_ids),
        max_uses: 1,
        use_count: 0,
        expires_at: null,
        revoked_at: null,
        created_at: 'now',
        note: null,
        welcome_message: (call.body as { welcome_message: string | null }).welcome_message,
        opened_at: null,
        redemptions: [],
      }),
    });
    const out = parse(await tools.get('create_student_invite')!.handler({ share_deck_ids: ['d1'], welcome_message: '欢迎' }));
    expect(calls[0].body).toEqual({
      inviter_role: 'tutor',
      share_deck_ids: ['d1'],
      welcome_message: '欢迎',
      email: null,
      expires_in_days: null,
      max_uses: 1,
      note: null,
    });
    expect(out).toMatchObject({ invite_id: 'tok', url: 'https://app/join/tok', inviter_role: 'tutor', share_deck_ids: ['d1'], uses: '0/1' });
  });

  it('surfaces API errors (e.g. no AI key for summaries) as isError results with the status', async () => {
    const { tools } = fakeContext({
      'POST /api/relationships/rel-1/insights/summary': () => {
        throw new ApiError(503, 'AI summaries are not configured on this server (missing ANTHROPIC_API_KEY)', null);
      },
    });
    const result = await tools.get('write_student_summary')!.handler({ relationship_id: 'rel-1' });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('missing ANTHROPIC_API_KEY');
    expect((result.content[0] as { text: string }).text).toContain('HTTP 503');
  });

  it('rejects an unparseable date before calling the API', async () => {
    const { tools, calls } = fakeContext({});
    const result = await tools.get('get_student_insights')!.handler({ relationship_id: 'rel-1', from: 'yesterday' });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe('card flags & Ask-Claude history tools', () => {
  const flag = {
    id: 'flag-1', relationship_id: 'rel-1', student_id: 'u', tutor_id: 'me', note_id: 'n1', card_id: 'c1',
    message: '和很行搞混', status: 'open', tutor_reply: null, replied_at: null, student_seen_reply_at: null,
    created_at: '2026-09-25T10:00:00Z', resolved_at: null, hanzi: '银行', pinyin: 'yínháng', english: 'bank',
    deck_id: 'd1', deck_name: 'HSK 1', card_type: 'meaning_to_hanzi', student_name: 'Jerome', tutor_name: 'Wang',
  };

  it('list_card_flags defaults to open flags and shapes them with the card path', async () => {
    const { tools, calls } = fakeContext({ 'GET /api/relationships/rel-1/card-flags': { flags: [flag], open: 1 } });
    const out = parse(await tools.get('list_card_flags')!.handler({ relationship_id: 'rel-1' }));
    expect(calls[0].query).toEqual({ status: 'open', limit: '50' });
    expect(out.open).toBe(1);
    expect((out.flags as Array<Record<string, unknown>>)[0]).toMatchObject({
      flag_id: 'flag-1',
      status: 'open',
      student_note: '和很行搞混',
      word: { note_id: 'n1', hanzi: '银行', deck: 'HSK 1' },
      card_path: '/connections/rel-1/cards/n1',
      student_has_seen_reply: false,
    });
  });

  it('reply_to_card_flag POSTs the reply and returns the resolved flag', async () => {
    const { tools, calls } = fakeContext({
      'POST /api/card-flags/flag-1/reply': { flag: { ...flag, status: 'resolved', tutor_reply: '银 is metal', replied_at: 'now' } },
    });
    const out = parse(await tools.get('reply_to_card_flag')!.handler({ flag_id: 'flag-1', reply: '银 is metal' }));
    expect(calls[0].body).toEqual({ reply: '银 is metal' });
    expect(out).toMatchObject({ flag_id: 'flag-1', status: 'resolved', reply: '银 is metal' });
  });

  it('list_student_claude_chats lists the chats the student lets the tutor read, with badges, Q&A and trimmed answers', async () => {
    const thread = (id: string, context: Record<string, unknown>, badge: { icon: string; text: string }, shared = false) => ({
      id, title: '?', context_kind: context.kind, context, badge, preview: null, last_message_at: '2026-11-02T10:05:00.000Z', created_at: '2026-11-02T10:00:00Z', message_count: 2, shared,
    });
    const msg = (id: string, role: 'user' | 'assistant', content: string) => ({ id, role, content_type: 'text', content, answer_lang: 'zh', translation: null, tool_results: null, created_at: '2026-11-02T10:00:00Z' });
    const { tools, calls } = fakeContext({
      'GET /api/relationships/rel-1/claude-threads': {
        threads: [
          thread('nq-q1', { kind: 'card', note_id: 'n1', label: '银行', sublabel: 'HSK 2' }, { icon: '📇', text: 'Asked on card · 银行' }),
          thread('th-p', { kind: 'practice', scenario: '在饭店点菜' }, { icon: '🎭', text: 'Practice · 在饭店点菜' }, true),
        ],
        visibility: 'card_only',
        total: 2,
        next_cursor: null,
      },
      'GET /api/relationships/rel-1/claude-threads/nq-q1': { thread: {}, messages: [msg('a', 'user', '行怎么读？'), msg('b', 'assistant', 'A'.repeat(600)), msg('c', 'user', '为什么？'), msg('d', 'assistant', '因为…')] },
      'GET /api/relationships/rel-1/claude-threads/th-p': { thread: {}, messages: [msg('e', 'assistant', '欢迎光临！'), msg('f', 'user', '我要一碗米饭。'), msg('g', 'assistant', '好的。')] },
    });
    const out = parse(await tools.get('list_student_claude_chats')!.handler({ relationship_id: 'rel-1', answer_chars: 100 }));
    expect(calls[0].query).toEqual({ limit: '20' });
    expect(out).toMatchObject({ visibility: 'card_only', total_conversations: 2, total_questions: 3 });
    expect(typeof out.visibility_note).toBe('string');
    const convs = out.conversations as Array<Record<string, unknown> & { questions: Array<{ question: string | null; answer: string }> }>;
    expect(convs.map((c) => [c.thread_id, c.context_kind, c.badge, c.shared_by_student])).toEqual([
      ['nq-q1', 'card', '📇 Asked on card · 银行', false],
      ['th-p', 'practice', '🎭 Practice · 在饭店点菜', true],
    ]);
    // Backwards-compatible card fields.
    expect(convs[0].word).toEqual({ note_id: 'n1', hanzi: '银行', deck: 'HSK 2' });
    expect(convs[0].card_path).toBe('/connections/rel-1/cards/n1');
    expect(convs[0].questions.map((q) => q.question)).toEqual(['行怎么读？', '为什么？']);
    expect(convs[0].questions[0].answer.length).toBeLessThanOrEqual(101);
    // A role-play: Claude's opener has no question.
    expect(convs[1].questions).toEqual([
      { asked_at: '2026-11-02T10:00:00Z', question: null, answer: '欢迎光临！' },
      { asked_at: '2026-11-02T10:00:00Z', question: '我要一碗米饭。', answer: '好的。' },
    ]);
    expect(convs[1].word).toBeUndefined();
  });

  it('the student-chat tools point a non-tutor (reading their OWN chats) at list_my_claude_chats / get_my_claude_thread', async () => {
    const forbidden = () => {
      throw new ApiError(403, 'Only the tutor can view this', null);
    };
    const { tools } = fakeContext({
      'GET /api/relationships/rel-ai/claude-threads': forbidden,
      'GET /api/relationships/rel-ai/claude-threads/th-1': forbidden,
    });
    for (const r of [
      await tools.get('list_student_claude_chats')!.handler({ relationship_id: 'rel-ai' }),
      await tools.get('get_student_claude_thread')!.handler({ relationship_id: 'rel-ai', thread_id: 'th-1' }),
    ]) {
      expect(r.isError).toBe(true);
      expect((r.content[0] as { text: string }).text).toContain('Only the tutor can view this');
      expect((r.content[0] as { text: string }).text).toContain('list_my_claude_chats');
      expect((r.content[0] as { text: string }).text).toContain('get_my_claude_thread');
    }
  });

  it('get_student_claude_thread returns one chat read-only; a private one is not found', async () => {
    const { tools } = fakeContext({
      'GET /api/relationships/rel-1/claude-threads/th-p': {
        thread: { id: 'th-p', title: '点菜', context_kind: 'practice', context: { kind: 'practice' }, badge: { icon: '🎭', text: 'Practice' }, preview: null, last_message_at: null, created_at: 'x', message_count: 2, shared: true },
        messages: [
          { id: 'e', role: 'assistant', content_type: 'text', content: '欢迎光临！', answer_lang: 'zh', translation: 'Welcome!', tool_results: null, created_at: 't1' },
          { id: 'f', role: 'user', content_type: 'text', content: '我要一碗米饭。', answer_lang: null, translation: null, tool_results: null, created_at: 't2' },
        ],
      },
      'GET /api/relationships/rel-1/claude-threads/private': () => {
        throw new ApiError(404, 'Chat not found', null);
      },
    });
    const out = parse(await tools.get('get_student_claude_thread')!.handler({ relationship_id: 'rel-1', thread_id: 'th-p' }));
    expect(out).toMatchObject({ thread_id: 'th-p', badge: '🎭 Practice', shared_by_student: true });
    expect(out.messages).toEqual([
      { from: 'claude', at: 't1', text: '欢迎光临！', translation: 'Welcome!' },
      { from: 'student', at: 't2', text: '我要一碗米饭。' },
    ]);
    expect((await tools.get('get_student_claude_thread')!.handler({ relationship_id: 'rel-1', thread_id: 'private' })).isError).toBe(true);
  });

  it('submit_session_notes posts the notes verbatim and returns the job compactly', async () => {
    const job = {
      id: 'job-1', relationship_id: 'rel-1', title: 'Restaurant', notes: 'x'.repeat(40), notes_chars: 40, lesson_at: '2026-09-14T12:00:00.000Z',
      priority: 'core', auto_share: true, status: 'queued', progress: 'Waiting to start', steps: [], rounds: 0, result: {}, error: null,
      created_at: '2026-09-14T13:00:00.000Z', finished_at: null,
    };
    const { tools, calls } = fakeContext({ 'POST /api/relationships/rel-1/session-notes': { job } });
    const out = parse(await tools.get('submit_session_notes')!.handler({ relationship_id: 'rel-1', notes: 'x'.repeat(40), title: 'Restaurant', lesson_at: '2026-09-14' }));
    // Nothing is sent by default: the results wait in the tutor's account.
    expect(calls[0].body).toMatchObject({ notes: 'x'.repeat(40), title: 'Restaurant', lesson_at: '2026-09-14', priority: 'core', auto_share: false, log_lesson: true });
    expect(out).toMatchObject({ job_id: 'job-1', status: 'queued', step_count: 0, made: { deck: null, lessons: [], reader: null } });
    expect(typeof out.hint).toBe('string');
  });

  it('submit_session_notes with call_id posts to the call homework route', async () => {
    const job = {
      id: 'job-2', relationship_id: 'rel-1', title: 'Lesson with Jerome', notes: 'transcript', notes_chars: 10, lesson_at: null,
      priority: 'core', auto_share: true, status: 'queued', progress: 'Waiting to start', steps: [], rounds: 0, result: {}, error: null,
      created_at: '2026-09-26T13:00:00.000Z', finished_at: null,
    };
    const { tools, calls } = fakeContext({ 'POST /api/calls/call-9/homework': { job } });
    const out = parse(await tools.get('submit_session_notes')!.handler({ call_id: 'call-9', priority: 'non_urgent' }));
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/calls/call-9/homework', body: { priority: 'non_urgent', auto_share: false, log_lesson: true } });
    expect(out).toMatchObject({ job_id: 'job-2', status: 'queued' });
  });

  it('share_deck_with_student sends a homework assignment: both, due at the next logged lesson, priority kept', async () => {
    const homework = (call: Call) => {
      const [item] = (call.body as { items: Array<{ kind: string; source_id: string; mode: string; due_date: string | null }> }).items;
      return {
        assignments: [{ id: 'a1', kind: 'deck', source_id: item.source_id, target_id: 'copy-1', title: 'Food', mode: item.mode, due_date: item.due_date, item_count: 8, student_id: 's', created_at: '2026-09-28T09:00:00Z' }],
        skipped: [{ source_id: item.source_id, hanzi: ['米饭'] }],
        errors: [],
        copies: [{ kind: 'deck', source_id: item.source_id, target_id: 'copy-1', target_name: 'Food (from tutor)', share_id: 'sd-9' }],
      };
    };
    const { tools, calls } = fakeContext({
      'GET /api/relationships': { students: [{ id: 'rel-1', requester_id: 'me', recipient_id: 's', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome Swannack', email: 'jerome@example.com' } }], tutors: [] },
      'GET /api/relationships/rel-1/lesson-log': { entries: [{ id: 'l1', lesson_at: '2026-10-02T12:00:00.000Z' }, { id: 'l0', lesson_at: '2026-09-25T12:00:00.000Z' }] },
      'POST /api/relationships/rel-1/homework': homework,
    });
    const out = parse(await tools.get('share_deck_with_student')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-1', priority: 'non_urgent', today: '2026-09-28', student_name: 'Jerome', confirm: true }));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/relationships', 'GET /api/relationships/rel-1/lesson-log', 'GET /api/relationships/rel-1/scheduled-lessons', 'POST /api/relationships/rel-1/homework']);
    expect(calls[3].body).toEqual({ items: [{ kind: 'deck', source_id: 'deck-1', mode: 'both', due_date: '2026-10-02', priority: 'non_urgent' }], today: '2026-09-28' });
    expect(out).toMatchObject({ shared_deck_id: 'sd-9', student_deck_id: 'copy-1', student_deck_name: 'Food (from tutor)', mode: 'both', due_date: '2026-10-02', skipped_known: ['米饭'] });
    expect(out).toMatchObject({ sent: true, sent_to: { relationship_id: 'rel-1', name: 'Jerome Swannack' } });
    expect(out.message).toBe('SENT to Jerome Swannack: "Food (from tutor)" as one-off homework due Fri 2 Oct, then in long-term review.');

    // An explicit mode / date is passed through; long-term only has no date and needs no lesson log.
    calls.length = 0;
    await tools.get('share_deck_with_student')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-1', mode: 'one_off', due_date: '2026-10-05', skip_known: false, today: '2026-09-28', confirm: true });
    expect(calls.map((c) => c.path)).toEqual(['/api/relationships', '/api/relationships/rel-1/homework']);
    expect(calls[1].body).toEqual({ items: [{ kind: 'deck', source_id: 'deck-1', mode: 'one_off', due_date: '2026-10-05', priority: 'core', skip_known: false }], today: '2026-09-28' });
    calls.length = 0;
    await tools.get('share_deck_with_student')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-1', mode: 'fsrs', today: '2026-09-28', confirm: true });
    expect(calls[1].body).toEqual({ items: [{ kind: 'deck', source_id: 'deck-1', mode: 'fsrs', due_date: null, priority: 'core' }], today: '2026-09-28' });
  });

  it('share_deck_with_student falls back to two days when the lesson log cannot be read', async () => {
    const { tools, calls } = fakeContext({
      'GET /api/relationships': { students: [{ id: 'rel-1', requester_id: 'me', recipient_id: 's', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome Swannack', email: 'jerome@example.com' } }], tutors: [] },
      'POST /api/relationships/rel-1/homework': () => ({ assignments: [{ id: 'a1', target_id: 'c', title: 'Food', mode: 'both', due_date: '2026-09-30', created_at: 't' }], skipped: [], errors: [] }),
    });
    const out = parse(await tools.get('share_deck_with_student')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-1', today: '2026-09-28', confirm: true }));
    expect((calls[3].body as { items: Array<{ due_date: string }> }).items[0].due_date).toBe('2026-09-30');
    expect(out.due_date).toBe('2026-09-30');
  });

  it('create, then send: send tools refuse without confirm and never touch the API', async () => {
    const { tools, calls } = fakeContext({});
    for (const [name, args] of [
      ['share_deck_with_student', { relationship_id: 'rel-1', deck_id: 'deck-1' }],
      ['update_student_deck_copy', { relationship_id: 'rel-1', shared_deck_id: 'sd-1' }],
      ['send_session_notes_items', { relationship_id: 'rel-1', job_id: 'job-1' }],
      ['share_deck_with_student', { relationship_id: 'rel-1', deck_id: 'deck-1', confirm: false }],
    ] as const) {
      const res = await tools.get(name)!.handler(args as Record<string, unknown>);
      expect(res.isError, name).toBe(true);
      expect((res.content[0] as { text: string }).text).toContain('Not sent');
    }
    expect(calls).toHaveLength(0);
  });

  it('send tools refuse a student the tutor did not name', async () => {
    const { tools, calls } = fakeContext({ 'GET /api/relationships': { students: [{ id: 'rel-1', requester_id: 'me', recipient_id: 's', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome Swannack', email: 'jerome@example.com' } }], tutors: [] },
      });
    const res = await tools.get('share_deck_with_student')!.handler({ relationship_id: 'rel-1', deck_id: 'deck-1', student_name: 'Mei', confirm: true });
    expect(res.isError).toBe(true);
    expect((res.content[0] as { text: string }).text).toContain('is Jerome Swannack, not "Mei"');
    expect(calls.map((c) => c.path)).toEqual(['/api/relationships']);
  });

  it('submit_session_notes refuses auto_share without confirm; with it the request says so', async () => {
    const job = { id: 'job-1', relationship_id: 'rel-1', title: null, notes: 'x'.repeat(40), notes_chars: 40, lesson_at: null, priority: 'core', auto_share: true, status: 'queued', progress: null, steps: [], rounds: 0, result: {}, error: null, created_at: 't', finished_at: null };
    const { tools, calls } = fakeContext({ 'POST /api/relationships/rel-1/session-notes': { job } });
    const refused = await tools.get('submit_session_notes')!.handler({ relationship_id: 'rel-1', notes: 'x'.repeat(40), auto_share: true });
    expect(refused.isError).toBe(true);
    expect(calls).toHaveLength(0);
    await tools.get('submit_session_notes')!.handler({ relationship_id: 'rel-1', notes: 'x'.repeat(40), auto_share: true, confirm: true });
    expect(calls[0].body).toMatchObject({ auto_share: true });
  });

  it('send_session_notes_items posts the chosen keys and reports SENT to the student', async () => {
    const job = {
      id: 'job-1', relationship_id: 'rel-1', title: null, notes: 'n', notes_chars: 1, lesson_at: null, priority: 'core', auto_share: false,
      status: 'done', progress: 'Done', rounds: 5, error: null, created_at: 't', finished_at: 't', steps: [],
      result: { deck: { id: 'd1', name: 'Food', note_count: 9, target_deck_id: 'sd1' }, lessons: [{ library_item_id: 'l1', title: '把', exercise_count: 6 }] },
    };
    const { tools, calls } = fakeContext({
      'GET /api/relationships': { students: [{ id: 'rel-1', requester_id: 'me', recipient_id: 's', requester_role: 'tutor', status: 'active', recipient: { name: 'Jerome Swannack', email: 'jerome@example.com' } }], tutors: [] },
      'POST /api/relationships/rel-1/session-notes/job-1/send': { job, sent: [{ key: 'deck', title: 'Food' }], errors: [], skipped: [] },
    });
    const out = parse(await tools.get('send_session_notes_items')!.handler({ relationship_id: 'rel-1', job_id: 'job-1', items: ['deck'], confirm: true }));
    expect(calls[1]).toMatchObject({ method: 'POST', path: '/api/relationships/rel-1/session-notes/job-1/send', body: { items: ['deck'] } });
    expect(out).toMatchObject({ sent: true, items_sent: [{ key: 'deck', title: 'Food' }] });
    expect(out.message).toMatch(/^SENT to Jerome Swannack: "Food"/);
    // The lesson is still in the tutor's account.
    expect((out.job as { not_sent: unknown }).not_sent).toEqual([{ key: 'lesson:l1', title: '把' }]);
  });

  it('submit_session_notes without notes or call_id is refused', async () => {
    const { tools, calls } = fakeContext({});
    const res = await tools.get('submit_session_notes')!.handler({ relationship_id: 'rel-1' });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('get_session_notes_job flattens the result and lists the steps', async () => {
    const job = {
      id: 'job-1', relationship_id: 'rel-1', title: null, notes: 'n', notes_chars: 1, lesson_at: null, priority: 'non_urgent', auto_share: true,
      status: 'done', progress: 'Done', rounds: 5, error: null, created_at: '2026-09-14T13:00:00.000Z', finished_at: '2026-09-14T13:02:00.000Z',
      steps: [{ at: 't', kind: 'tool', text: 'Created the deck "Food"' }, { at: 't', kind: 'warn', text: '1 rejected' }],
      result: {
        deck: { id: 'd1', name: 'Food', note_count: 9, target_deck_id: 'sd1' },
        lessons: [{ library_item_id: 'l1', title: '把', exercise_count: 6 }],
        summary: 'Made 9 cards.', skipped: ['已经 — already in review'],
      },
    };
    const { tools } = fakeContext({ 'GET /api/relationships/rel-1/session-notes/job-1': { job } });
    const out = parse(await tools.get('get_session_notes_job')!.handler({ relationship_id: 'rel-1', job_id: 'job-1' }));
    expect(out.steps).toEqual(['Created the deck "Food"', '! 1 rejected']);
    expect(out.made).toEqual({
      deck: { deck_id: 'd1', name: 'Food', cards: 9, sent_to_student: true },
      lessons: [{ library_item_id: 'l1', title: '把', exercises: 6, assigned: false }],
      reader: null,
    });
    expect(out.summary).toBe('Made 9 cards.');
    expect(out.skipped).toEqual(['已经 — already in review']);
  });
});
