/**
 * The Spanish app's API, mounted at /api/es (docs/SPANISH_APP.md "Endpoints"). Behind the main
 * auth middleware (a session is required), then its own gate: only a Spanish-app account ('es')
 * may use it — a Chinese-app session gets 403 `wrong_app` — except the voice samples, which any
 * ADMIN may fetch (the admin works from the Chinese app / the MCP server).
 *
 *   GET  /api/es/me                → the es account: id, email, name, picture_url, app, study_lang,
 *                                    support_lang, voice + voices, is_admin, the study settings
 *   PUT  /api/es/me                { voice } → the es-ES voice her clips are made in
 *   POST /api/es/notes             { spanish, meaning?, english?, explanation?, sentence?, sentence_translation?,
 *                                    deck_id? } → 201 { note (with its 3 cards), deck, filled }:
 *                                    Claude fills the empty fields (Spanish card standard), the
 *                                    content service stores it, es-jobs makes its es-ES clips
 *   GET  /api/es/voices/samples    (admin) → { text, samples: [{ voice, label, gender, url }] }
 *   /api/es/decks, GET /api/es/notes, /api/es/notes/batch, /api/es/study-today
 *                                    her library for her own Claude (routes/es/library.ts)
 *   …    /api/es/roleplay/*        情景对话 voice role-play (routes/es/roleplay.ts)
 *   /api/es/captures/*             「我没说出口的话」(routes/es/captures.ts)
 *   /api/es/monologue/*            一分钟独白 the one-minute monologue (routes/es/monologue.ts)
 *   /api/es/errors/*               我的常见错误 error tracking (routes/es/errors.ts)
 *
 * Its own error handler: a failure answers only this request with a JSON error and never reaches
 * the Chinese app's handlers.
 */
import { Hono } from 'hono';
import type { Env, User } from '../../types';
import { appOf, APP_LANGUAGES } from '@shared/es/app';
import { esCardTextProblems } from '@shared/es/standard';
import { ES_VOICES, esVoiceFor, parseEsVoice } from '@shared/es/voices';
import { ContentError, createEsNote, type EsNoteInput } from '../../services/content';
import { esDraftNeedsFill, esFiller, fillEsDraft, StructuredCallError, type EsCardDraft } from '../../services/es/fill';
import { esVoiceSamples } from '../../services/es/tts';
import { WRONG_APP_BODY } from '../../services/es/app-guard';
import { getStudyBudgetInfo } from '../../db/queries';
import { getDayRolloverHour } from '../../services/study-day';
import esLibrary from './library';
import roleplayRoutes from './roleplay';
import esCaptures from './captures';
import esMonologue from './monologue';
import esErrors from './errors';

const es = new Hono<{ Bindings: Env }>();

es.onError((err, c) => {
  console.error('[es] request failed:', c.req.method, c.req.path, err instanceof Error ? err.message : err);
  return c.json({ error: 'Something went wrong — please try again.', code: 'es_error' }, 500);
});

/** Admin-only routes an admin of EITHER app may use. */
const ADMIN_PATHS = new Set(['/api/es/voices/samples']);

es.use('*', async (c, next) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  if (ADMIN_PATHS.has(c.req.path)) {
    if (!user.is_admin) return c.json({ error: 'Forbidden' }, 403);
    return next();
  }
  if (appOf(user) !== 'es') return c.json(WRONG_APP_BODY, 403);
  return next();
});

function meBody(user: User, extra: Record<string, unknown>) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    picture_url: user.picture_url,
    app: appOf(user),
    study_lang: user.study_lang || APP_LANGUAGES.es.study_lang,
    support_lang: user.support_lang || APP_LANGUAGES.es.support_lang,
    voice: esVoiceFor(user.es_voice),
    voices: ES_VOICES,
    is_admin: !!user.is_admin,
    ...extra,
  };
}

es.get('/me', async (c) => {
  const user = c.get('user');
  const [budget, rollover] = await Promise.all([
    getStudyBudgetInfo(c.env.DB, user.id).catch(() => null),
    getDayRolloverHour(c.env.DB, user.id).catch(() => null),
  ]);
  return c.json(meBody(user, { study_budget: budget, day_rollover_hour: rollover }));
});

es.put('/me', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ voice?: unknown }>().catch(() => ({} as { voice?: unknown }));
  if (body.voice !== undefined) {
    const voice = body.voice === null ? null : parseEsVoice(body.voice);
    if (body.voice !== null && !voice) return c.json({ error: 'Unknown voice', voices: ES_VOICES.map((v) => v.id) }, 400);
    await c.env.DB.prepare("UPDATE users SET es_voice = ? WHERE id = ? AND app = 'es'").bind(voice, user.id).run();
    user.es_voice = voice;
  }
  return c.json(meBody(user, {}));
});

interface CreateEsNoteBody {
  spanish?: unknown;
  meaning?: unknown;
  english?: unknown;
  explanation?: unknown;
  sentence?: unknown;
  sentence_translation?: unknown;
  deck_id?: unknown;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The request's background context, when there is one (route tests run without it). */
function background(c: { executionCtx: ExecutionContext }): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

es.post('/notes', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<CreateEsNoteBody>().catch(() => null);
  if (!body) return c.json({ error: 'A JSON body is required' }, 400);
  const draft: EsCardDraft = {
    spanish: str(body.spanish) ?? '',
    meaning: str(body.meaning),
    explanation: str(body.explanation),
    sentence: str(body.sentence),
    sentence_translation: str(body.sentence_translation),
  };
  // What she typed is checked before anything is asked of Claude.
  const given = esCardTextProblems({
    spanish: draft.spanish,
    ...(draft.meaning ? { meaning: draft.meaning } : {}),
    ...(draft.sentence ? { sentence_clue: draft.sentence } : {}),
    ...(draft.sentence_translation ? { sentence_clue_translation: draft.sentence_translation } : {}),
    ...(str(body.english) ? { english: str(body.english) } : {}),
    ...(draft.explanation ? { explanation: draft.explanation } : {}),
  });
  if (given.length) return c.json({ error: given.map((p) => p.message).join('; '), problems: given }, 400);

  let input: EsNoteInput = { spanish: draft.spanish, meaning: draft.meaning ?? '', explanation: draft.explanation, sentence: draft.sentence, sentence_translation: draft.sentence_translation };
  let filled = false;
  if (esDraftNeedsFill(draft)) {
    const fill = esFiller(c.env);
    if (fill) {
      try {
        input = await fillEsDraft(draft, fill);
        filled = true;
      } catch (err) {
        // Without the meaning there is no card; with it, the note is kept without the extras.
        if (!draft.meaning) {
          console.error('[es] fill failed:', err instanceof Error ? err.message : err);
          const retryable = !(err instanceof StructuredCallError) || err.retryable;
          return c.json({ error: 'Claude could not write this card right now — add the meaning yourself or try again', retryable }, retryable ? 503 : 502);
        }
        console.warn('[es] fill failed, keeping the learner\'s fields:', err instanceof Error ? err.message : err);
      }
    } else if (!draft.meaning) {
      return c.json({ error: 'Add the meaning (Claude is not available on this server)', retryable: false }, 503);
    }
  }

  // The English gloss is never Claude's to write here: kept as she gave it (or none).
  input = { ...input, english: str(body.english) };
  try {
    const { note, deck } = await createEsNote(c.env, user, str(body.deck_id), input, { bg: background(c) });
    return c.json({ note, deck: { id: deck.id, name: deck.name }, filled }, 201);
  } catch (err) {
    if (err instanceof ContentError) return c.json({ error: err.message }, err.status as 400);
    throw err;
  }
});

// Her library for her own Claude (MCP `/es/mcp`): decks, notes list / search, cards in bulk, study today.
es.route('/', esLibrary);
// 「我没说出口的话」What I couldn't say (routes/es/captures.ts).
es.route('/captures', esCaptures);

es.get('/voices/samples', async (c) => {
  const origin = new URL(c.req.url).origin;
  const result = await esVoiceSamples(c.env, origin);
  return c.json(result);
});

// 情景对话 — voice role-play (routes/es/roleplay.ts).
es.route('/roleplay', roleplayRoutes);

// 一分钟独白 (routes/es/monologue.ts) and 我的常见错误 (routes/es/errors.ts).
es.route('/monologue', esMonologue);
es.route('/errors', esErrors);

export default es;
