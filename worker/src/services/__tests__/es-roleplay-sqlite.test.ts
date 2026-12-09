/**
 * 情景对话 — the Spanish app's voice role-play (docs/SPANISH_APP.md): the /api/es/roleplay routes on
 * real SQLite behind the real auth middleware (es-only; her own threads only), the E2E stand-ins checked
 * first (model, voice, summary), resends that never store a turn twice, "结束" (stored once, the
 * thread closed), the model call itself (the harness context `es_roleplay`: Sonnet, thinking off, a
 * short budget, no tools, ≤ 4 cache breakpoints, the scene and her level, never a correction), her
 * es-ES voice at interactive priority, the cost guard and Claude memory leaving role-plays out.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import type Anthropic from '@anthropic-ai/sdk';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { createSession } from '../auth';
import { authMiddleware } from '../../middleware/auth';
import esRoutes from '../../routes/es';
import { costGroupFor } from '../../middleware/cost-guard';
import { appRouteAllowed } from '../es/app-guard';
import { FAKE_ES_ROLEPLAY_LINES, nextEsRolePlayLine } from '../es/roleplay/turn';
import { speakEsRolePlayLine } from '../es/roleplay/speech';
import { summarizeEsRolePlay } from '../es/roleplay/summary';
import { appendEsRolePlayOpener, appendEsRolePlayTurn, createEsRolePlayThread, threadsNeedingSummary } from '../claude-agent/store';
import { cardExplanation } from '../es/roleplay/card';
import { SONNET_MODEL } from '../models';
import type { Env } from '../../types';

let db: SqliteD1;

function exec(sql: string, ...params: unknown[]) {
  db.raw.run(sql, params as never);
}

beforeEach(async () => {
  db = await createSqliteD1();
  exec("INSERT INTO users (id, email, role) VALUES ('zh-1', 'a@example.com', 'student')");
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, role, es_voice) VALUES ('es-1', NULL, 'es', 'learner@example.com', 'es', 'zh', 'student', 'es-ES-AlvaroNeural')");
  exec("INSERT INTO users (id, email, app, app_email, study_lang, support_lang, role) VALUES ('es-2', NULL, 'es', 'other@example.com', 'es', 'zh', 'student')");
  exec("INSERT INTO decks (id, user_id, name) VALUES ('de', 'es-1', '我的西语卡片')");
  exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('ne', 'de', 'la tarjeta sanitaria', '', '医保卡')");
  exec("INSERT INTO cards (id, note_id, card_type, queue) VALUES ('ce', 'ne', 'meaning_to_hanzi', 2)");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function appFor(env: Partial<Env> = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', authMiddleware);
  app.route('/api/es', esRoutes);
  const full = { DB: db, E2E_TEST_MODE: 'true', ...env } as unknown as Env;
  return async (path: string, token: string, init: { method?: string; body?: unknown } = {}) => {
    const res = await app.request(
      path,
      { method: init.method ?? 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) },
      full,
    );
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}

const session = async (id: string) => (await createSession(db, id)).id;

describe('/api/es/roleplay (E2E stand-ins: no model, no voice provider)', () => {
  it('start → Claude opens the scene with audio; a turn → her line stored, the answer + its clip; resends are idempotent', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const es = await session('es-1');
    const call = appFor();

    const start = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'centro_salud', level: 'A2', client_id: 'c-start' } });
    expect(start.status).toBe(201);
    expect(start.body.conversation).toMatchObject({ title: '在医疗中心预约看病', scenario_id: 'centro_salud', level: 'A2', ended: false });
    expect(start.body.line.text).toBe(FAKE_ES_ROLEPLAY_LINES[0]);
    expect(start.body.audio).toMatchObject({ mime: 'audio/mpeg', voice: 'es-ES-AlvaroNeural' });
    expect(start.body.audio.base64.length).toBeGreaterThan(100);
    const id = start.body.conversation.id as string;

    // The same start again (a retry after a lost answer): the same conversation and line.
    const again = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'centro_salud', client_id: 'c-start' } });
    expect(again.body.conversation.id).toBe(id);
    expect(again.body.line.id).toBe(start.body.line.id);

    const turn = await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: '  Hola, quiero pedir cita con el médico. ', client_id: 't1', unsure: ['pedir cita', 'nada'] } });
    expect(turn.status).toBe(200);
    expect(turn.body.said.text).toBe('Hola, quiero pedir cita con el médico.');
    expect(turn.body.line.text).toBe(FAKE_ES_ROLEPLAY_LINES[1]);
    expect(turn.body.audio.voice).toBe('es-ES-AlvaroNeural');

    const resend = await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: 'Hola, quiero pedir cita con el médico.', client_id: 't1' } });
    expect(resend.body.line).toEqual(turn.body.line);
    expect(db.rows("SELECT role, content FROM coach_messages WHERE conversation_id = ? AND content_type = 'text' ORDER BY created_at, rowid", [id])).toEqual([
      { role: 'assistant', content: FAKE_ES_ROLEPLAY_LINES[0] },
      { role: 'user', content: 'Hola, quiero pedir cita con el médico.' },
      { role: 'assistant', content: FAKE_ES_ROLEPLAY_LINES[1] },
    ]);
    expect(db.rows('SELECT context_kind, source FROM coach_conversations WHERE id = ?', [id])).toEqual([{ context_kind: 'es_roleplay', source: 'es_roleplay' }]);
    // The recognizer's unsure spans ride on her message (only those really in her text).
    expect(db.rows("SELECT meta FROM coach_messages WHERE conversation_id = ? AND role = 'user'", [id])).toEqual([{ meta: '{"unsure":["pedir cita"]}' }]);
    expect((await call(`/api/es/roleplay/${id}`, es)).body.messages[1]).toMatchObject({ role: 'user', unsure: ['pedir cita'] });

    const list = await call('/api/es/roleplay', es);
    expect(list.body.conversations).toHaveLength(1);
    expect(list.body.conversations[0]).toMatchObject({ id, turns: 1, ended: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('结束: the summary is stored once, the conversation closes; nothing said → no model call', async () => {
    const es = await session('es-1');
    const call = appFor();
    const { body } = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'farmacia', level: 'B1' } });
    const id = body.conversation.id as string;
    await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: 'Me duele la garganta desde hace dos días.' } });

    const end = await call(`/api/es/roleplay/${id}/end`, es, { method: 'POST' });
    expect(end.status).toBe(200);
    expect(end.body.summary.overall).toMatch(/[一-鿿]/);
    expect(end.body.summary.corrections[0]).toMatchObject({ said: 'Me duele la garganta desde hace dos días.', better: 'Quería pedir cita con mi médico de cabecera' });
    const twice = await call(`/api/es/roleplay/${id}/end`, es, { method: 'POST' });
    expect(twice.body.summary).toEqual(end.body.summary);
    expect(db.rows("SELECT COUNT(*) AS n FROM coach_messages WHERE conversation_id = ? AND content_type = 'es_roleplay_summary'", [id])).toEqual([{ n: 1 }]);

    const after = await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: 'Gracias.' } });
    expect(after.status).toBe(409);
    expect(after.body.code).toBe('ended');
    const read = await call(`/api/es/roleplay/${id}`, es);
    expect(read.body.conversation).toMatchObject({ ended: true, turns: 1 });
    expect(read.body.messages.map((m: { role: string }) => m.role)).toEqual(['assistant', 'user', 'assistant']);
    expect(read.body.summary).toEqual(end.body.summary);

    const silent = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'custom', custom: '跟邻居借梯子' } });
    const s = await call(`/api/es/roleplay/${silent.body.conversation.id}/end`, es, { method: 'POST' });
    expect(s.body.summary.corrections).toEqual([]);
  });

  it('bad input, another learner’s thread, a zh session — refused', async () => {
    const es = await session('es-1');
    const other = await session('es-2');
    const zh = await session('zh-1');
    const call = appFor();
    expect((await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'nope' } })).body.code).toBe('unknown_scenario');
    expect((await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'custom' } })).body.code).toBe('custom_required');
    const { body } = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'gestoria' } });
    const id = body.conversation.id as string;
    expect((await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: '   ' } })).body.code).toBe('empty');
    for (const [path, method] of [[`/api/es/roleplay/${id}`, 'GET'], [`/api/es/roleplay/${id}/turns`, 'POST'], [`/api/es/roleplay/${id}/end`, 'POST'], [`/api/es/roleplay/${id}`, 'DELETE']] as const) {
      expect((await call(path, other, { method, body: method === 'POST' ? { text: 'Hola' } : undefined })).status, `${method} ${path}`).toBe(404);
    }
    expect((await call('/api/es/roleplay', other)).body.conversations).toEqual([]);
    const refused = await call('/api/es/roleplay', zh, { method: 'POST', body: { scenario_id: 'gestoria' } });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('wrong_app');
    expect((await call(`/api/es/roleplay/${id}`, es, { method: 'DELETE' })).status).toBe(200);
    expect((await call(`/api/es/roleplay/${id}`, es)).status).toBe(404);
  });

  it('no Claude on the server (not E2E): a calm 503, nothing stored half-way', async () => {
    const es = await session('es-1');
    const call = appFor({ E2E_TEST_MODE: 'false' });
    const res = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'farmacia' } });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: 'no_ai', retryable: false });
  });
});

describe('the model call (context es_roleplay through the harness)', () => {
  function fakeClient(reply: string) {
    const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const create = vi.fn(async (p: Anthropic.MessageCreateParamsNonStreaming) => {
      seen.push(JSON.parse(JSON.stringify(p)));
      return { model: SONNET_MODEL, stop_reason: 'end_turn', content: [{ type: 'text', text: reply }], usage: { input_tokens: 1, output_tokens: 1 } };
    });
    return { client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'>, seen };
  }

  it('Sonnet, thinking off, a short budget, no tools, ≤ 4 breakpoints; the scene, level and her phrases; the opener and the history', async () => {
    const { client, seen } = fakeClient('*asiente* Claro. ¿Tiene la tarjeta sanitaria?');
    const env = { DB: db, ANTHROPIC_API_KEY: 'k' } as unknown as Env;
    const ctx = { kind: 'es_roleplay', scenario_id: 'centro_salud', level: 'A2' } as const;
    const line = await nextEsRolePlayLine(env, 'es-1', 'th', ctx, [{ role: 'assistant', content: 'Buenos días.' }], 'Quiero una cita.', client);
    expect(line).toBe('Claro. ¿Tiene la tarjeta sanitaria?');
    const p = seen[0];
    expect(p.model).toBe(SONNET_MODEL);
    expect(p.thinking).toEqual({ type: 'disabled' });
    expect(p.max_tokens).toBe(300);
    expect(p.tools).toBeUndefined();
    let marks = 0;
    JSON.stringify(p, (k, v) => (k === 'cache_control' && v ? (marks++, v) : v));
    expect(marks).toBeLessThanOrEqual(4);
    const system = (p.system as Anthropic.TextBlockParam[]).map((b) => b.text);
    expect(system[0]).toContain('NEVER correct her');
    expect(system[0]).not.toContain('centro de salud');
    expect(system[0]).not.toContain('tarjeta sanitaria');
    expect(system[1]).toContain('la tarjeta sanitaria');
    expect(system.at(-1)).toContain('the receptionist at the front desk of the centro de salud');
    expect(system.at(-1)).toContain('Her level: A2');
    expect(p.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(JSON.stringify(p.messages[0].content)).toContain('The role-play starts now');
    expect(JSON.stringify(p.messages[2].content)).toContain('Quiero una cita.');
    // The static block is the same for every scene, level and learner (cached).
    const other = fakeClient('Hola.');
    await nextEsRolePlayLine(env, 'es-2', 'th2', { kind: 'es_roleplay', scenario_id: 'custom', level: 'B1', custom: '去银行开户' }, [], null, other.client);
    const otherSystem = (other.seen[0].system as Anthropic.TextBlockParam[]).map((b) => b.text);
    expect(otherSystem[0]).toBe(system[0]);
    expect(otherSystem.at(-1)).toContain('去银行开户');
    expect(otherSystem.at(-1)).toContain('Her level: B1');
  });

  it('an empty line is a retryable failure', async () => {
    const { client } = fakeClient('  ');
    await expect(nextEsRolePlayLine({ DB: db, ANTHROPIC_API_KEY: 'k' } as unknown as Env, 'es-1', 'th', { kind: 'es_roleplay', scenario_id: 'farmacia', level: 'A2' }, [], null, client)).rejects.toMatchObject({ retryable: true });
  });

  it('the summary: a forced tool, thinking off, her transcript; a summary breaking the card standard is repaired', async () => {
    const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const answers = [
      { overall: 'Good', corrections: [{ said: 'un cita', better: 'una cita / la cita', meaning: 'appointment', why: 'gender' }] },
      { overall: '说得不错！', corrections: [{ said: 'un cita', better: 'Quería pedir una cita', meaning: '我想预约', why: 'cita 是阴性。' }] },
    ];
    const create = vi.fn(async (p: Anthropic.MessageCreateParamsNonStreaming) => {
      seen.push(JSON.parse(JSON.stringify(p)));
      const input = answers[Math.min(seen.length - 1, answers.length - 1)];
      return { model: SONNET_MODEL, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${seen.length}`, name: 'write_roleplay_feedback', input }], usage: { input_tokens: 1, output_tokens: 1 } };
    });
    const env = { DB: db, ANTHROPIC_API_KEY: 'k' } as unknown as Env;
    const out = await summarizeEsRolePlay(env, { kind: 'es_roleplay', scenario_id: 'centro_salud', level: 'A2' }, [
      { role: 'assistant', content: 'Buenos días.' },
      { role: 'user', content: 'Quiero un cita.', unsure: ['un cita'] },
    ], { messages: { create } } as unknown as Pick<Anthropic, 'messages'>);
    expect(out.corrections[0].better).toBe('Quería pedir una cita');
    expect(seen[0].thinking).toEqual({ type: 'disabled' });
    expect(seen[0].tool_choice).toMatchObject({ type: 'tool', name: 'write_roleplay_feedback' });
    expect(JSON.stringify(seen[0].messages)).toContain('HER: Quiero un cita. [recognizer unsure: \\"un cita\\"]');
    // Cautious about what may be a recognition error.
    expect(JSON.stringify(seen[0].system)).toContain('我们听到的是');
    expect(JSON.stringify(seen[1].messages)).toContain('corrections[0].better');
  });
});

describe('her voice', () => {
  it('Azure, her chosen es-ES voice, the level’s rate, interactive; a failure is a text-only line', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(new Uint8Array([0xff, 0xf3, 0x00, 0x00]), { status: 200 });
    });
    const env = { DB: db, AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' } as unknown as Env;
    const out = await speakEsRolePlayLine(env, '¿Tiene la tarjeta sanitaria?', 'es-ES-XimenaNeural', 'A2');
    expect(out).toMatchObject({ ok: true, voice: 'es-ES-XimenaNeural', base64: '//MAAA==' });
    expect(bodies[0]).toContain('name="es-ES-XimenaNeural"');
    expect(bodies[0]).toContain('xml:lang="es-ES"');
    expect(await speakEsRolePlayLine({ DB: db } as unknown as Env, 'Hola', null, 'B1')).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('cost guard, allowlist, memory', () => {
  it('every costly role-play call is in the ai group; reads are free; the routes are es-allowed', () => {
    expect(costGroupFor('POST', '/api/es/roleplay')).toBe('ai');
    expect(costGroupFor('POST', '/api/es/roleplay/abc/turns')).toBe('ai');
    expect(costGroupFor('POST', '/api/es/roleplay/abc/end')).toBe('ai');
    expect(costGroupFor('POST', '/api/es/roleplay/abc/corrections/2/card')).toBe('ai');
    expect(costGroupFor('GET', '/api/es/roleplay')).toBeNull();
    expect(costGroupFor('GET', '/api/es/roleplay/abc')).toBeNull();
    expect(costGroupFor('DELETE', '/api/es/roleplay/abc')).toBeNull();
    for (const [m, p] of [['POST', '/api/es/roleplay'], ['POST', '/api/es/roleplay/abc/turns'], ['GET', '/api/es/roleplay/abc']] as const) expect(appRouteAllowed('es', m, p)).toBe(true);
  });

  it('Claude memory never summarizes a role-play', async () => {
    exec("INSERT INTO coach_conversations (id, user_id, title, context_kind, last_message_at) VALUES ('rp', 'es-1', 'x', 'es_roleplay', '2026-12-01T10:00:00.000Z'), ('gen', 'zh-1', 'y', 'general', '2026-12-01T10:00:00.000Z')");
    expect((await threadsNeedingSummary(db, '2026-11-01T00:00:00.000Z', 10)).map((t) => t.id)).toEqual(['gen']);
  });
});

describe('races and caps (store.ts, one batch each)', () => {
  const ctx = { kind: 'es_roleplay' as const, scenario_id: 'farmacia', level: 'A2' };
  const rows = (id: string) => db.rows<{ role: string; content: string }>("SELECT role, content FROM coach_messages WHERE conversation_id = ? AND content_type = 'text' ORDER BY created_at, rowid", [id]);

  it('two requests with the same client id store ONE pair; the loser gets the winner’s answer', async () => {
    const { thread } = await createEsRolePlayThread(db, { userId: 'es-1', context: ctx, title: 't' });
    const [a, b] = await Promise.all([
      appendEsRolePlayTurn(db, thread.id, { content: 'Me duele la garganta.', clientId: 'k1' }, 'Vaya. ¿Desde cuándo?'),
      appendEsRolePlayTurn(db, thread.id, { content: 'Me duele la garganta.', clientId: 'k1' }, 'Vale. ¿Tiene fiebre?'),
    ]);
    expect(rows(thread.id)).toHaveLength(2);
    const winner = a.stored ? a : b;
    const loser = a.stored ? b : a;
    expect(winner.stored).toBe(true);
    expect(loser).toMatchObject({ stored: false, reason: 'duplicate' });
    if (winner.stored && !loser.stored && loser.reason === 'duplicate') expect(loser.reply?.id).toBe(winner.reply.id);
  });

  it('two racing starts keep one opener', async () => {
    const { thread } = await createEsRolePlayThread(db, { userId: 'es-1', context: ctx, title: 't' });
    const [a, b] = await Promise.all([appendEsRolePlayOpener(db, thread.id, 'Buenos días.'), appendEsRolePlayOpener(db, thread.id, 'Hola, ¿qué tal?')]);
    expect(a.id).toBe(`${thread.id}:open`);
    expect(b.content).toBe(a.content);
    expect(rows(thread.id)).toHaveLength(1);
  });

  it('the 30-turn cap and an ended thread are enforced in the insert itself', async () => {
    const { thread } = await createEsRolePlayThread(db, { userId: 'es-1', context: ctx, title: 't' });
    for (let i = 0; i < 30; i++) exec("INSERT INTO coach_messages (id, conversation_id, role, content) VALUES (?, ?, 'user', 'Hola.')", `u${i}`, thread.id);
    expect(await appendEsRolePlayTurn(db, thread.id, { content: 'Otra.', clientId: 'k' }, 'Vale.')).toEqual({ stored: false, reason: 'too_long' });
    const { thread: t2 } = await createEsRolePlayThread(db, { userId: 'es-1', context: ctx, title: 't' });
    exec('UPDATE coach_conversations SET read_only = 1 WHERE id = ?', t2.id);
    expect(await appendEsRolePlayTurn(db, t2.id, { content: 'Otra.' }, 'Vale.')).toEqual({ stored: false, reason: 'ended' });
    expect(rows(t2.id)).toEqual([]);
  });

  it('＋ 加成口语卡片: one note per correction, however often it is tapped; her list hides a start that never opened', async () => {
    const es = await session('es-1');
    const call = appFor();
    const { body } = await call('/api/es/roleplay', es, { method: 'POST', body: { scenario_id: 'farmacia' } });
    const id = body.conversation.id as string;
    await call(`/api/es/roleplay/${id}/turns`, es, { method: 'POST', body: { text: 'Quiero algo para la garganta.' } });
    await call(`/api/es/roleplay/${id}/end`, es, { method: 'POST' });
    const notesBefore = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM notes")[0].n;
    const [a, b] = await Promise.all([
      call(`/api/es/roleplay/${id}/corrections/1/card`, es, { method: 'POST' }),
      call(`/api/es/roleplay/${id}/corrections/1/card`, es, { method: 'POST' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM notes")[0].n).toBe(notesBefore + 1);
    expect(db.rows<{ hanzi: string }>("SELECT hanzi FROM notes ORDER BY rowid DESC LIMIT 1")[0].hanzi).toBe('¿Me lo puede repetir, por favor?');
    expect((await call(`/api/es/roleplay/${id}`, es)).body.added).toEqual([1]);
    expect((await call(`/api/es/roleplay/${id}/corrections/9/card`, es, { method: 'POST' })).status).toBe(404);
    // A thread whose start never got its opening line is not in her list.
    exec("INSERT INTO coach_conversations (id, user_id, title, context_kind) VALUES ('empty', 'es-1', 'x', 'es_roleplay')");
    expect((await call('/api/es/roleplay', es)).body.conversations.map((c: { id: string }) => c.id)).toEqual([id]);
  });

  it('the card explanation never carries "我们听到的是「…」"', () => {
    expect(cardExplanation('我们听到的是「un cita」——cita 是阴性，要用 una。')).toBe('cita 是阴性，要用 una。');
    expect(cardExplanation('用 quería 更礼貌。')).toBe('用 quería 更礼貌。');
  });
});
