import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * "⚡ Study it today" (shared/decks/bumps.ts): in the Coach, Explain a sentence and try
 * to add a word I already have → the sheet says so and offers ⚡ Study it today → Home
 * says "⚡ 1 bumped for today" → the study session shows that card FIRST, over a daily
 * new-card budget of 0, with the ⚡ badge.
 *
 * Self-contained: seeds a user, a budget of 0 new cards, a deck with two notes, and stubs
 * the coach's AI call at the network level.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SENTENCE = '我下午去银行';

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const breakdown = {
  hanzi: SENTENCE,
  pinyin: 'wǒ xiàwǔ qù yínháng',
  translation: 'I’m going to the bank this afternoon.',
  words: [
    { hanzi: '我', pinyin: 'wǒ', gloss: 'I' },
    { hanzi: '下午', pinyin: 'xiàwǔ', gloss: 'afternoon' },
    { hanzi: '去', pinyin: 'qù', gloss: 'go' },
    { hanzi: '银行', pinyin: 'yínháng', gloss: 'bank' },
  ],
  construction: 'Time word before the verb; 去 + place.',
};

test('Coach (the Chats box) → a word I already have → ⚡ Study it today → Home → first in the session', async ({ page, request }) => {
  const email = `bump-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Bump learner' } });
  const token = auth.session_token;
  await api(request, '/api/profile/study-budget', { method: 'PUT', token, data: { new_cards_per_day: 0, secondary_cards_per_day: 0 } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'HSK 2' } });
  for (const note of [
    { hanzi: '银行', pinyin: 'yínháng', english: 'bank', fun_facts: '银 (yín) silver · 行 (háng) a firm' },
    { hanzi: '苹果', pinyin: 'píngguǒ', english: 'apple', fun_facts: '苹 (píng) apple · 果 (guǒ) fruit' },
  ]) {
    await api(request, `/api/decks/${deck.id}/notes?check=none`, { method: 'POST', token, data: note });
  }

  // The Coach's Explain is a Claude thread started from the Chats tab's box (its result stubbed here).
  const now = new Date().toISOString();
  const thread = {
    id: 'conv-bump', client_id: null, title: SENTENCE, context_kind: 'general', context: { kind: 'general' }, badge: { icon: '🔍', text: 'Explain' },
    first_intent: 'explain', preview: SENTENCE, last_message_at: now, created_at: now, unread: 0, pending: false, failed: false, read_only: false,
    archived: false, tutor_visible: null, language: null, source: 'app',
  };
  const message = (id: string, role: 'user' | 'assistant', content_type: string, content: string) => ({
    id, thread_id: 'conv-bump', client_id: null, role, content_type, content, intent: role === 'user' ? 'explain' : null, status: null, streaming: false,
    error: null, answer_lang: null, translation: null, tool_results: null, created_at: now, updated_at: now,
  });
  const payload = {
    thread,
    messages: [message('b1', 'user', 'text', SENTENCE), message('b2', 'assistant', 'analysis', JSON.stringify({ kind: 'explain', breakdown }))],
    server_time: now,
  };
  await page.route('**/api/claude/threads**', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST' && url.pathname.endsWith('/api/claude/threads')) return route.fulfill({ status: 202, json: payload });
    if (url.pathname.endsWith('/api/claude/threads/conv-bump')) return route.fulfill({ json: payload });
    return route.continue();
  });

  // Sync the deck down first; nothing is due (budget 0).
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('HSK 2').first()).toBeVisible({ timeout: 30000 });
  await page.goto('/');
  await expect(page.locator('.home-study-card')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('home-bumped')).toHaveCount(0);

  // Chats → the box → 🔍 Explain → add 银行, which I already have.
  await page.goto('/chats');
  // (A wide window: the box is open for typing. On a phone ✏️ Type opens it — claude-chats-tab.spec.ts.)
  await page.getByTestId('claude-chat-voice-text').fill(SENTENCE);
  await page.getByTestId('claude-composer-explain').click();
  await expect(page.getByTestId('coach-explain-result')).toBeVisible({ timeout: 15000 });
  // The word opens the language explorer's Word view, which knows I have it.
  await page.getByRole('button', { name: 'Explore 银行' }).click();
  const word = page.getByRole('dialog', { name: 'The word 银行' });
  await expect(word.getByTestId('explorer-word-card')).toContainText('You have this card in HSK 2');
  await word.getByRole('button', { name: '⚡ Study it today' }).click();
  // The one "Study it today" rule (shared/decks/study-today.ts): E2E makes no TTS, so 银行 has no clip —
  // one card (its lead card) comes today, not the whole word (study-today-listening.spec.ts has the clip case).
  await expect(page.getByText('⚡ 1 card of 银行 added to today').first()).toBeVisible();

  // Home: one bumped word, and today's cards now hold its cards.
  await page.goto('/');
  await expect(page.getByTestId('home-bumped')).toHaveText('⚡ 1 bumped for today', { timeout: 30000 });

  // The session: 银行 first, with the ⚡ badge.
  await page.goto('/study?autostart=true');
  await expect(page.getByTestId('study-bump-badge')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.study-fullscreen')).toContainText('银行');
  await expect(page.locator('.study-fullscreen')).not.toContainText('苹果');

  // The server has it too (uploaded right away while online).
  const mine = await api<{ bumps: Array<{ hanzi: string; source: string; card_types: string[] | null }> }>(request, '/api/me/bumps', { token });
  expect(mine.bumps.map((b) => [b.hanzi, b.source, b.card_types])).toEqual([['银行', 'explorer', ['hanzi_to_meaning']]]);
});
