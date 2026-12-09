import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * The Spanish app's 一分钟独白 and 我的常见错误 (docs/SPANISH_APP.md), end to end against the real worker + local
 * D1 + R2 (the E2E stand-ins for the transcription and Claude): a recording uploaded and kept (owner only), its
 * fluency computed from the WAV, the tagged feedback; "＋ 加成口语卡片" once; her mistakes counted by kind; 专项练习
 * makes the speaking card and bumps it to today; deleting the monologue removes the recording.
 * API only — the Spanish app is a native Android app.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function call<T = any>(request: APIRequestContext, path: string, opts: { method?: string; token?: string; data?: unknown; multipart?: Record<string, any> } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? (opts.multipart ? 'POST' : 'GET'),
    headers: { ...(opts.data !== undefined ? { 'content-type': 'application/json' } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    ...(opts.data !== undefined ? { data: JSON.stringify(opts.data) } : {}),
    ...(opts.multipart ? { multipart: opts.multipart } : {}),
  });
  const type = res.headers()['content-type'] ?? '';
  return { status: res.status(), body: (type.includes('json') ? await res.json() : await res.body()) as T, headers: res.headers() };
}

/** 16 kHz mono WAV: tone / silence segments [ms, amplitude]. */
function wav(segments: Array<[number, number]>): Buffer {
  const rate = 16_000;
  const n = segments.reduce((t, [ms]) => t + (rate * ms) / 1000, 0);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let at = 0;
  for (const [ms, amp] of segments) {
    for (let i = 0; i < (rate * ms) / 1000; i++) b.writeInt16LE(Math.round(Math.sin(i / 10) * amp * 32767), 44 + (at + i) * 2);
    at += (rate * ms) / 1000;
  }
  return b;
}

test('一分钟独白 → feedback with tags → a card → 我的常见错误 → 专项练习 bumps it to today', async ({ request }) => {
  const email = `es-mono-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const es = (await call<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Learner', app: 'es' } })).body.session_token;
  const other = (await call<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: `x-${email}`, app: 'es' } })).body.session_token;
  const id = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const take = wav([[500, 0], [8000, 0.5], [1500, 0], [8000, 0.5], [500, 0]]);

  const up = await call(request, '/api/es/monologue', {
    token: es,
    multipart: {
      id, topic_id: 'weekend', study_day: '2026-12-09', recorded_at: new Date().toISOString(), duration_ms: '18500',
      transcript: 'El fin de semana fui a la playa con mi amigas. Eh, comimos paella y estuve muy bien el sábado.',
      audio: { name: 'monologue.wav', mimeType: 'audio/wav', buffer: take },
    },
  });
  expect(up.status).toBe(201);
  const m = up.body.monologue;
  expect(m).toMatchObject({ id, status: 'ready', has_audio: true });
  expect(m.fluency).toMatchObject({ fillers: 1, pauses: 1, longest_pause_ms: 1500 });
  expect(m.fluency.wpm).toBeGreaterThan(0);
  expect(m.feedback.corrections[0].tag).toBe('gender_agreement');

  // Her recording back — hers only.
  const audio = await call(request, `/api/es/monologue/${id}/audio`, { token: es });
  expect(audio.status).toBe(200);
  expect(audio.headers['content-type']).toBe('audio/wav');
  expect((await call(request, `/api/es/monologue/${id}/audio`, { token: other })).status).toBe(404);
  expect((await call(request, `/api/audio/es-monologue/x/${id}.wav`, { token: es })).status).not.toBe(200);

  const list = await call(request, '/api/es/monologue', { token: es });
  expect(list.body.monologues.map((x: { id: string }) => x.id)).toEqual([id]);

  const card = await call(request, `/api/es/monologue/${id}/corrections/1/card`, { method: 'POST', token: es });
  expect(card.status).toBe(201);
  expect((await call(request, `/api/es/monologue/${id}/corrections/1/card`, { method: 'POST', token: es })).body).toMatchObject({ note_id: card.body.note_id, already: true });

  const stats = await call(request, '/api/es/errors', { token: es });
  const by = Object.fromEntries(stats.body.types.map((t: { tag: string }) => [t.tag, t]));
  expect(by.gender_agreement.total).toBe(1);
  expect(by.other).toMatchObject({ total: 1, with_cards: 1 });

  const review = await call(request, '/api/es/errors/gender_agreement/review', { method: 'POST', token: es });
  expect(review.status).toBe(200);
  expect(review.body).toMatchObject({ made: 1, failed: 0 });
  const bumps = await call(request, '/api/me/bumps', { token: es });
  expect(JSON.stringify(bumps.body)).toContain(review.body.note_ids[0]);

  expect((await call(request, `/api/es/monologue/${id}`, { method: 'DELETE', token: es })).body).toEqual({ deleted: true });
  expect((await call(request, `/api/es/monologue/${id}/audio`, { token: es })).status).toBe(404);
});
