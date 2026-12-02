import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1 } from './sqlite-d1';
import {
  callWords,
  deleteSession,
  fakeStruggleCheck,
  getSession,
  listSessions,
  normalizeStruggleAnswer,
  parseStruggleRequest,
  saveSession,
  struggleCheck,
} from '../conversation-help';
import conversationHelp from '../../routes/conversation-help';
import { pickConversationSession, type ConversationSession } from '@shared/conversation';

const session = (over: Partial<Record<string, unknown>> = {}): ConversationSession => {
  const s = pickConversationSession({
    id: 'sess_aaaaaa',
    kind: 'table',
    started_at: '2026-12-02T10:00:00Z',
    ended_at: '2026-12-02T10:05:00Z',
    words: [
      { id: 'word_aaaaa1', hanzi: '报销', pinyin: 'bàoxiāo', english: 'to claim expenses', sentence: '这个可以报销。', speaker_role: 'them', reason: 'unknown', at: '2026-12-02T10:01:00Z' },
    ],
    ...over,
  });
  if (typeof s === 'string') throw new Error(s);
  return s;
};

describe('struggle check', () => {
  it('parses and validates requests', () => {
    expect(parseStruggleRequest(null)).toBe('A JSON body is required');
    expect(parseStruggleRequest({ trigger: { kind: 'nope' }, lines: [] })).toBe('trigger.kind is required');
    expect(parseStruggleRequest({ trigger: { kind: 'what_means' }, lines: [] })).toBe('Send the last lines of the conversation');
    const r = parseStruggleRequest({ trigger: { kind: 'what_means', target: ' 报销 ' }, lines: [{ role: 'them', text: '这个可以报销' }, { role: 'x', text: '报销是什么意思' }] });
    expect(r).toEqual({ trigger: { kind: 'what_means', target: '报销' }, lines: [{ role: 'them', text: '这个可以报销' }, { role: 'unknown', text: '报销是什么意思' }] });
  });

  it('cleans the answer (Han only, 一/不 tones, pinyin when missing)', () => {
    expect(normalizeStruggleAnswer({ show: true, hanzi: '一定。', pinyin: 'yīdìng', english: 'surely', why: 'x' })).toEqual({ show: true, hanzi: '一定', pinyin: 'yídìng', english: 'surely', why: 'x' });
    expect(normalizeStruggleAnswer({ show: true, hanzi: 'abc', pinyin: '', english: '', why: '' }).show).toBe(false);
    expect(normalizeStruggleAnswer({ show: true, hanzi: '发票', pinyin: '', english: 'receipt', why: '' }).pinyin).toBe('fāpiào');
  });

  it('the E2E stand-in', () => {
    expect(fakeStruggleCheck({ trigger: { kind: 'how_say', target: 'receipt' }, lines: [{ role: 'me', text: 'receipt 怎么说' }] })).toMatchObject({ show: true, hanzi: '发票' });
    expect(fakeStruggleCheck({ trigger: { kind: 'what_means', target: '报销' }, lines: [{ role: 'me', text: '随便' }] }).show).toBe(false);
  });

  it('calls the model with a forced tool', async () => {
    let seen: Record<string, unknown> | null = null;
    const client = {
      messages: {
        create: async (params: Record<string, unknown>) => {
          seen = params;
          return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'decide', input: { show: true, hanzi: '报销', pinyin: 'bàoxiāo', english: 'claim expenses', why: 'Asked twice' } }], usage: { input_tokens: 10, output_tokens: 10 } };
        },
      },
    };
    const out = await struggleCheck({ trigger: { kind: 'what_means', target: '报销' }, lines: [{ role: 'them', text: '这个可以报销' }] }, { client: client as never });
    expect(out).toEqual({ show: true, hanzi: '报销', pinyin: 'bàoxiāo', english: 'claim expenses', why: 'Asked twice' });
    expect((seen as unknown as { tool_choice: unknown }).tool_choice).toEqual({ type: 'tool', name: 'decide' });
  });

  it('the route answers with the stand-in in E2E_TEST_MODE and 503 without a key', async () => {
    const app = new Hono();
    app.route('/', conversationHelp);
    const body = JSON.stringify({ trigger: { kind: 'how_say', target: 'receipt' }, lines: [{ role: 'me', text: 'receipt 怎么说' }] });
    const ok = await app.request('/conversation-help/struggle', { method: 'POST', body, headers: { 'content-type': 'application/json' } }, { E2E_TEST_MODE: 'true' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ show: true, hanzi: '发票', fake: true });
    const no = await app.request('/conversation-help/struggle', { method: 'POST', body, headers: { 'content-type': 'application/json' } }, {});
    expect(no.status).toBe(503);
  });
});

describe('session store', () => {
  it('saves idempotently, merges words, keeps other users out', async () => {
    const db = await createSqliteD1();
    await saveSession(db, 'u1', session({ ended_at: null }));
    const again = await saveSession(
      db,
      'u1',
      session({
        words: [
          { id: 'word_aaaaa1', hanzi: '报销', pinyin: 'bàoxiāo', english: '', sentence: '这个可以报销。', speaker_role: 'them', reason: 'unknown', at: '2026-12-02T10:01:00Z' },
          { id: 'word_aaaaa2', hanzi: '发票', pinyin: 'fāpiào', english: 'receipt', sentence: '发票呢？', speaker_role: 'me', reason: 'asked', at: '2026-12-02T10:02:00Z' },
        ],
      }),
    );
    expect(again.words.map((w) => [w.hanzi, w.english])).toEqual([['报销', 'to claim expenses'], ['发票', 'receipt']]);
    expect(again.ended_at).toBe('2026-12-02T10:05:00.000Z');
    expect(again.minutes).toBe(5);
    expect(again.transcript).toBeNull();
    await expect(saveSession(db, 'u2', session())).rejects.toThrow('Conversation not found');
    expect(await getSession(db, 'u2', 'sess_aaaaaa')).toBeNull();
    const list = await listSessions(db, 'u1');
    expect(list).toEqual([expect.objectContaining({ id: 'sess_aaaaaa', word_count: 2, has_transcript: false })]);
    expect(await deleteSession(db, 'u2', 'sess_aaaaaa')).toBe(false);
    expect(await deleteSession(db, 'u1', 'sess_aaaaaa')).toBe(true);
    expect(await listSessions(db, 'u1')).toEqual([]);
  });

  it('lists a call’s words once per word', async () => {
    const db = await createSqliteD1();
    await saveSession(db, 'u1', session({ id: 'sess_call01', kind: 'call', call_id: 'call1' }));
    await saveSession(db, 'u1', session({ id: 'sess_call02', kind: 'call', call_id: 'call1', words: [{ id: 'word_bbbbb1', hanzi: '报销', at: '2026-12-02T10:03:00Z' }] }));
    expect((await callWords(db, 'u1', 'call1')).map((w) => w.hanzi)).toEqual(['报销']);
    expect(await listSessions(db, 'u1', { callId: 'call1' })).toHaveLength(2);
  });
});
