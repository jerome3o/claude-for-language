/**
 * The Spanish learner's library for her own Claude (the MCP server's Spanish connector, `/es/mcp`;
 * docs/SPANISH_APP.md "Her Claude"). Mounted inside /api/es, so only an es session reaches it
 * (routes/es/index.ts gate). The writes go through the content service (services/content/es-library.ts).
 *
 *   GET  /api/es/decks                       → { decks: [{ id, name, description, is_default, note_count, new_notes }] }
 *   POST /api/es/decks { name, description? } → 201 { deck, created } (200 + created: false = she already has one by that name)
 *   GET  /api/es/notes ?q= &deck_id= &limit= &offset=
 *                                            → { total, matched, notes: [{ id, spanish, meaning, english, explanation,
 *                                              sentence, sentence_translation, has_audio, deck_id, deck_name, status }] }
 *   POST /api/es/notes/batch { cards: [{ spanish, meaning, english?, explanation?, sentence?, sentence_translation? }] (≤ 50),
 *                              deck_id? | deck_name?, skip_duplicates? (default true) }
 *                                            → 201 { deck, created, skipped, failed } — no Claude call: every card is
 *                                              written by the caller; duplicates of her notes are left out and named
 *   POST /api/es/study-today { note_ids? | spanish? | deck_id?, kind: 'review' | 'speaking' }
 *                                            → { kind, added, already, not_found, not_found_spanish, bumps } —
 *                                              ⚡ those cards first in today's session (study_bumps, source 'mcp')
 */
import { Hono } from 'hono';
import type { Env } from '../../types';
import {
  addEsNotesBatch,
  ContentError,
  createEsDeck,
  esStudyToday,
  listEsDecks,
  listEsNotes,
} from '../../services/content';

const library = new Hono<{ Bindings: Env }>();

function contentError(c: { json: (body: unknown, status: 400 | 403 | 404) => Response }, err: unknown): Response {
  if (err instanceof ContentError) return c.json({ error: err.message }, err.status);
  throw err;
}

/** The request's background context, when there is one (route tests run without it). */
function background(c: { executionCtx: ExecutionContext }): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

library.get('/decks', async (c) => {
  try {
    return c.json({ decks: await listEsDecks(c.env.DB, c.get('user')) });
  } catch (err) {
    return contentError(c, err);
  }
});

library.post('/decks', async (c) => {
  const body = await c.req.json<{ name?: unknown; description?: unknown }>().catch(() => null);
  if (!body) return c.json({ error: 'A JSON body is required' }, 400);
  try {
    const { deck, created } = await createEsDeck(c.env.DB, c.get('user'), body);
    return c.json({ deck: { id: deck.id, name: deck.name, description: deck.description ?? null }, created }, created ? 201 : 200);
  } catch (err) {
    return contentError(c, err);
  }
});

library.get('/notes', async (c) => {
  const num = (v: string | undefined) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  try {
    return c.json(await listEsNotes(c.env.DB, c.get('user'), {
      q: c.req.query('q') ?? null,
      deckId: c.req.query('deck_id') || null,
      limit: num(c.req.query('limit')),
      offset: num(c.req.query('offset')),
    }));
  } catch (err) {
    return contentError(c, err);
  }
});

library.post('/notes/batch', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: 'A JSON body is required' }, 400);
  try {
    return c.json(await addEsNotesBatch(c.env, c.get('user'), body, { bg: background(c) }), 201);
  } catch (err) {
    return contentError(c, err);
  }
});

library.post('/study-today', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: 'A JSON body is required' }, 400);
  try {
    return c.json(await esStudyToday(c.env.DB, c.get('user'), body));
  } catch (err) {
    return contentError(c, err);
  }
});

export default library;
