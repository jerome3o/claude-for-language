/**
 * 💬 "🎙 Keep the audio" + "Make flashcards from this conversation" (docs/CONVERSATION_HELPER.md):
 * the private recording, the Real voices source it becomes, the notes linked back to it, and the
 * search hook that plays that conversation first. Synthetic audio only (a fake WAV header).
 */
import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { saveSession } from '../conversation-help';
import {
  conversationAudioFor,
  conversationIndexInput,
  deleteConversationAudio,
  fakeCard,
  linkConversationNotes,
  parseConversationPropose,
  parseLinks,
  pendingConversationSources,
  preferredConversationSources,
  proposeConversationFlashcards,
  storeConversationAudio,
} from '../conversation-kept-audio';
import conversationHelp from '../../routes/conversation-help';
import { pickConversationSession, preferSourceMatches, type ConversationSession } from '@shared/conversation';
import type { RealVoiceMatch } from '@shared/real-voices';

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function fakeBucket() {
  const objects = new Map<string, Uint8Array>();
  const deleted: string[] = [];
  return {
    objects,
    deleted,
    bucket: {
      put: async (key: string, value: Uint8Array) => {
        objects.set(key, value);
      },
      delete: async (keys: string | string[]) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          deleted.push(k);
          objects.delete(k);
        }
      },
    } as unknown as R2Bucket,
  };
}

/** 44-byte RIFF/WAVE header + a little silence: what sniffAudio calls `wav`. */
function wav(): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x41, 0x56, 0x45], 8);
  return b;
}

const session = (over: Partial<Record<string, unknown>> = {}): ConversationSession => {
  const s = pickConversationSession({
    id: 'sess_keep01',
    kind: 'table',
    started_at: '2026-12-03T10:00:00Z',
    ended_at: '2026-12-03T10:12:00Z',
    words: [
      { id: 'word_keep01', hanzi: '报销', pinyin: 'bàoxiāo', english: 'to claim expenses', sentence: '这个可以报销。', speaker_role: 'them', reason: 'unknown', at: '2026-12-03T10:01:00Z' },
      { id: 'word_keep02', hanzi: '发票', pinyin: 'fāpiào', english: 'receipt', sentence: '发票呢？', speaker_role: 'me', reason: 'asked', at: '2026-12-03T10:02:00Z' },
    ],
    transcript: [
      { role: 'me', text: '我们去吃饭吧。', at: '2026-12-03T10:00:30Z', start_ms: 1000, end_ms: 2600 },
      { role: 'them', text: '这个可以报销。', at: '2026-12-03T10:01:00Z', start_ms: 31_000, end_ms: 33_200 },
      { role: 'me', text: '发票呢？', at: '2026-12-03T10:02:00Z', start_ms: 90_000, end_ms: 91_000 },
      { role: 'them', text: '没有时间。', at: '2026-12-03T10:03:00Z' },
    ],
    ...over,
  });
  if (typeof s === 'string') throw new Error(s);
  return s;
};

async function seeded() {
  const db = await createSqliteD1();
  exec(db, "INSERT INTO users (id, email, name, role, is_admin) VALUES ('u1', 'u1@example.com', 'u1', 'student', 0)");
  exec(db, "INSERT INTO users (id, email, name, role, is_admin) VALUES ('u2', 'u2@example.com', 'u2', 'student', 0)");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('d1', 'u1', 'Mine')");
  exec(db, "INSERT INTO decks (id, user_id, name) VALUES ('d2', 'u2', 'Theirs')");
  exec(db, "INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n1', 'd1', '报销', 'bàoxiāo', 'to claim expenses')");
  exec(db, "INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n2', 'd2', '发票', 'fāpiào', 'receipt')");
  await saveSession(db, 'u1', session());
  return db;
}

describe('kept audio', () => {
  it('stores privately, sniffs the type, refuses others and non-audio', async () => {
    const db = await seeded();
    const { bucket, objects, deleted } = fakeBucket();
    const env = { DB: db, AUDIO_BUCKET: bucket };
    await expect(storeConversationAudio(env, 'u2', 'sess_keep01', wav())).rejects.toThrow('Conversation not found');
    await expect(storeConversationAudio(env, 'u1', 'sess_keep01', new Uint8Array([1, 2, 3, 4]))).rejects.toThrow('Not an audio file');
    const out = await storeConversationAudio(env, 'u1', 'sess_keep01', wav());
    expect(out).toEqual({ key: 'conversation-audio/u1/sess_keep01.wav', mime: 'audio/wav', bytes: 64 });
    expect(objects.has(out.key)).toBe(true);
    expect(await conversationAudioFor(db, 'u1', 'sess_keep01')).toEqual({ key: out.key, mime: 'audio/wav' });
    expect(await conversationAudioFor(db, 'u2', 'sess_keep01')).toBeNull();

    // The Real voices source: timed lines only, owner only, played by seeking.
    const input = await conversationIndexInput(db, 'sess_keep01');
    expect(input).toMatchObject({ kind: 'conversation', owner_id: 'u1', playable: 'seek', media_path: '/api/conversation-audio/sess_keep01', title: '💬 From your conversation · 3 Dec' });
    expect(input!.segments.map((s) => [s.text, s.speaker, s.start_ms])).toEqual([
      ['我们去吃饭吧。', 'me', 1000],
      ['这个可以报销。', 'them', 31_000],
      ['发票呢？', 'me', 90_000],
    ]);
    expect(await pendingConversationSources(db, 1, 10)).toEqual(['sess_keep01']);

    await deleteConversationAudio(env, 'u1', 'sess_keep01');
    expect(deleted).toEqual([out.key]);
  });

  it('the owner-only media route', async () => {
    const db = await seeded();
    const { bucket } = fakeBucket();
    await storeConversationAudio({ DB: db, AUDIO_BUCKET: bucket }, 'u1', 'sess_keep01', wav());
    const { conversationAudioPublic } = await import('../../routes/conversation-help');
    const app = new Hono();
    app.route('/api/conversation-audio', conversationAudioPublic);
    const res = await app.request('/api/conversation-audio/sess_keep01', {}, { DB: db, AUDIO_BUCKET: bucket });
    expect(res.status).toBe(404); // no credential
  });
});

describe('flashcards from a conversation', () => {
  it('parses requests', () => {
    expect(parseConversationPropose({})).toBe('session_id or call_id is required');
    expect(parseConversationPropose({ session_id: 's', word_ids: 'x' })).toBe('word_ids must be a list of word ids');
    expect(parseConversationPropose({ call_id: 'c', word_ids: [] })).toEqual({ session_id: null, call_id: 'c', word_ids: null });
    expect(parseLinks({ links: [] })).toMatch(/links must be/);
    expect(parseLinks({ links: [{ note_id: 'n', word_id: 'w' }] })).toEqual([{ note_id: 'n', word_id: 'w' }]);
  });

  it('the stand-in uses the heard sentence as the clue', () => {
    expect(fakeCard({ id: 'w', hanzi: '报销', pinyin: 'bàoxiāo', english: 'claim', sentence: '这个可以报销。', speaker_role: 'them', reason: 'unknown', at: '' })).toMatchObject({
      hanzi: '报销',
      sentence_clue: '这个可以报销。',
      source_message_id: 'w',
    });
  });

  it('proposes for chosen words with Claude (forced tool, the sentence in the prompt), already_have from my notes', async () => {
    const db = await seeded();
    let prompt = '';
    const client = {
      messages: {
        create: async (params: { messages: Array<{ content: string }> }) => {
          prompt = JSON.stringify(params.messages);
          return {
            stop_reason: 'tool_use',
            content: [
              {
                type: 'tool_use',
                name: 'propose_flashcards',
                input: { cards: [{ hanzi: '报销', pinyin: 'bàoxiāo', english: 'to claim expenses', fun_facts: '报 report; 销 cancel.', sentence_clue: '这个可以报销。', sentence_clue_pinyin: 'Zhège kěyǐ bàoxiāo.', sentence_clue_translation: 'This can be claimed.', source: 1 }] },
              },
            ],
            usage: { input_tokens: 10, output_tokens: 10 },
          };
        },
      },
    };
    const out = await proposeConversationFlashcards({ DB: db, ANTHROPIC_API_KEY: 'k' }, 'u1', { session_id: 'sess_keep01', call_id: null, word_ids: ['word_keep01'] }, { client: client as never });
    expect(prompt).toContain('heard in: 这个可以报销。');
    expect(prompt).not.toContain('发票');
    expect(out.cards).toEqual([expect.objectContaining({ hanzi: '报销', sentence_clue: '这个可以报销。', source_message_id: 'word_keep01', already_have: true })]);
    await expect(proposeConversationFlashcards({ DB: db, ANTHROPIC_API_KEY: 'k' }, 'u2', { session_id: 'sess_keep01', call_id: null, word_ids: null }, { fake: true })).rejects.toThrow('Conversation not found');
  });

  it('the route answers with the stand-in in E2E_TEST_MODE', async () => {
    const db = await seeded();
    const app = new Hono<{ Variables: { user: { id: string } } }>();
    app.use('*', async (c, next) => {
      c.set('user', { id: 'u1' });
      await next();
    });
    app.route('/', conversationHelp as never);
    const res = await app.request('/conversation-sessions/flashcards/propose', { method: 'POST', body: JSON.stringify({ session_id: 'sess_keep01' }), headers: { 'content-type': 'application/json' } }, { DB: db, E2E_TEST_MODE: 'true' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { cards: Array<{ hanzi: string; already_have: boolean }> };
    expect(body.cards.map((c) => [c.hanzi, c.already_have])).toEqual([['报销', true], ['发票', false]]);
  });

  it('links my notes to the word and where it was said; never someone else’s note', async () => {
    const db = await seeded();
    expect(await linkConversationNotes(db, 'u1', [{ note_id: 'n1', word_id: 'word_keep01' }, { note_id: 'n2', word_id: 'word_keep02' }])).toBe(1);
    expect(await linkConversationNotes(db, 'u1', [{ note_id: 'n1', word_id: 'word_keep01' }])).toBe(1); // idempotent (ignored)
    const rows = db.raw.exec('SELECT session_id, note_id, hanzi, start_ms, end_ms FROM conversation_note_links');
    expect(rows[0].values).toEqual([['sess_keep01', 'n1', '报销', 31_000, 33_200]]);
  });

  it('the search hook: a linked conversation with kept audio plays first', async () => {
    const db = await seeded();
    await linkConversationNotes(db, 'u1', [{ note_id: 'n1', word_id: 'word_keep01' }]);
    expect(await preferredConversationSources(db, 'u1', '报销')).toEqual(new Set()); // no audio yet
    const { bucket } = fakeBucket();
    await storeConversationAudio({ DB: db, AUDIO_BUCKET: bucket }, 'u1', 'sess_keep01', wav());
    expect(await preferredConversationSources(db, 'u1', '报销')).toEqual(new Set(['conversation:sess_keep01']));
    expect(await preferredConversationSources(db, 'u2', '报销')).toEqual(new Set());
  });
});

describe('preferSourceMatches', () => {
  const m = (src: string, i: number, speaker: string | null, start = i * 1000, exact = true): RealVoiceMatch =>
    ({ id: `${src}:${i}:0`, src, kind: src.split(':')[0], segment: { i, start_ms: start, end_ms: start + 500, text: '报销', pinyin: null, english: null, speaker }, exact }) as unknown as RealVoiceMatch;
  it('puts the preferred source first, the other person before me, capped, nothing twice', () => {
    const conv = [m('conversation:s', 0, 'me'), m('conversation:s', 1, 'them'), m('conversation:s', 2, 'them')];
    const pod = [m('podcast:p', 0, null), m('podcast:p', 1, null)];
    const ordered = [pod[0], conv[0], pod[1]];
    const out = preferSourceMatches([...conv, ...pod], ordered, new Set(['conversation:s']), 4);
    expect(out.map((x) => x.id)).toEqual(['conversation:s:1:0', 'conversation:s:2:0', 'podcast:p:0:0', 'conversation:s:0:0']);
  });
});
