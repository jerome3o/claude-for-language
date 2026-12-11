/**
 * The Spanish app's tools (西语口语) — the ONLY tools of the Spanish connector `/es/mcp`
 * (docs/MCP.md "Two connectors"; the agent is `SpanishLearningMCP`, src/es-server.ts). The learner's
 * own Claude adds her Spanish cards and sets what she studies first today, in HER Spanish-app account;
 * nothing here reaches the Chinese app or anyone else.
 *
 * Every call goes through the main API as the signed-in Spanish account (ApiClient), so the API's
 * es gate (routes/es/, the es route allowlist) and the content service (the Spanish card standard,
 * the duplicate check, es-ES clips on es-jobs) apply. Every reply starts with which account it
 * acted on (`account`).
 *
 *   es_account               GET  /api/es/me
 *   es_list_decks            GET  /api/es/decks
 *   es_create_deck           POST /api/es/decks
 *   es_search_notes          GET  /api/es/notes
 *   es_add_cards             POST /api/es/notes/batch (in chunks of 50)
 *   es_study_today           POST /api/es/study-today
 *   es_list_study_today      GET  /api/me/bumps
 *   es_remove_from_study_today DELETE /api/me/bumps/:noteId
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { errorResult, guard, jsonResult } from './context.js';
import { ES_CARD_STANDARD } from '../../../shared/es/standard';

/** What every reply says first: which account and app this connector acts on. */
export const ES_ACCOUNT_LABEL = '西语账号 · 西语口语 (Spanish-app account)';

export function accountLine(email: string | null | undefined): string {
  return email ? `${ES_ACCOUNT_LABEL} · ${email}` : ES_ACCOUNT_LABEL;
}

/** The Spanish connector's server instructions (es-server.ts): the account, the workflow, the Spanish card standard. */
export const ES_INSTRUCTIONS = `This connector is the learner's SPANISH-app account: ${ES_ACCOUNT_LABEL} — 西语口语, an app for Chinese speakers learning Castilian Spanish as spoken in Spain. Every tool acts on that one account (each reply starts with it). Her Chinese-learning account, if she has one, is a different connector — nothing here can reach it.

It is her own account: add what she asks for straight away; nothing is ever sent to anyone.
- Before adding, check es_search_notes (one call with several words is fine) so nothing is added twice. A card she already has: use es_study_today instead.
- Add many cards in ONE es_add_cards call. Write every field yourself: spanish, meaning (Chinese), english (short gloss), explanation (Chinese), sentence + sentence_translation (Chinese). Audio (es-ES) is made automatically.
- "Practise these / homework for today": es_study_today (kind review, or speaking = she says the Spanish for the Chinese). It shows first in today's study in the app.
- Not available here yet: homework with due dates, editing or deleting cards (she can still study them; say so if asked).
- Talk to her in Chinese unless she writes in another language.

${ES_CARD_STANDARD}`;

/** Cards one API call takes (worker ES_BATCH_MAX); es_add_cards sends more in chunks. */
export const ES_BATCH_CHUNK = 50;
/** Cards one es_add_cards call takes. */
export const ES_ADD_MAX = 200;

interface BatchResult {
  deck: { id: string; name: string; created: boolean };
  created: Array<{ index: number; note_id: string; spanish: string }>;
  skipped: Array<{ index: number; spanish: string; reason: string; existing?: { note_id: string; spanish: string; meaning: string; deck_name: string } }>;
  failed: Array<{ index: number; spanish: string; error: string }>;
}

interface ApiBump {
  note_id: string;
  created_at: string;
  source: string;
  card_types?: string[] | null;
  hanzi: string;
  english: string;
  deck_name: string;
}

/** A bump as she thinks of it: speaking = only the 中文 → 西语 card, review = the whole card. Pure. */
export function shapeEsPocket(bumps: ApiBump[]) {
  return bumps.map((b) => ({
    note_id: b.note_id,
    spanish: b.hanzi,
    meaning: b.english,
    deck: b.deck_name,
    kind: b.card_types && b.card_types.length === 1 && b.card_types[0] === 'meaning_to_hanzi' ? 'speaking' : 'review',
    set_at: b.created_at,
    set_by: b.source === 'mcp' ? 'claude' : 'app',
  }));
}

/** Several batch replies (one per chunk of 50) as one, with indexes into the whole list. Pure. */
export function mergeBatchResults(parts: Array<{ offset: number; result: BatchResult }>): BatchResult | null {
  if (!parts.length) return null;
  const shift = <T extends { index: number }>(rows: T[], offset: number) => rows.map((r) => ({ ...r, index: r.index + offset }));
  return {
    deck: { ...parts[0].result.deck, created: parts.some((p) => p.result.deck.created) },
    created: parts.flatMap((p) => shift(p.result.created, p.offset)),
    skipped: parts.flatMap((p) => shift(p.result.skipped, p.offset)),
    failed: parts.flatMap((p) => shift(p.result.failed, p.offset)),
  };
}

const CARD = z.object({
  spanish: z.string().describe('The Spanish, ONE clean form as used in Spain: a noun with its article (el piso), a verb in the infinitive (empadronarse), correct accents and ¿ ¡. No slashes, brackets, ellipses, quotes or Chinese.'),
  meaning: z.string().describe('The meaning in simplified Chinese (required): one clear meaning, the one this card teaches.'),
  english: z.string().optional().describe('A short English gloss of the same meaning (shown small under the Chinese). No Chinese characters.'),
  explanation: z.string().optional().describe('The explanation in simplified Chinese, 3–6 short plain lines: gender / irregular forms, how it is used in Spain, the common mistake. Spanish words inside it stay in Spanish.'),
  sentence: z.string().optional().describe('One short natural Spanish sentence from everyday life in Spain that uses it (Spanish only).'),
  sentence_translation: z.string().optional().describe("The sentence's translation in simplified Chinese."),
});

export function registerEsTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  const account = accountLine(ctx.userEmail);

  server.tool(
    'es_account',
    'Which account this connector acts on: the learner\'s SPANISH-app account (西语口语), never her Chinese-learning account (that is a separate connector). Returns her e-mail, the es-ES voice her audio is made in, and her daily new-card budget.',
    {},
    async () => guard(async () => {
      const me = await api.get<Record<string, unknown>>('/api/es/me');
      return jsonResult({
        account,
        app: 'es',
        app_name: '西语口语 (Spanish for Chinese speakers)',
        email: me.email ?? ctx.userEmail,
        name: me.name ?? ctx.userName,
        voice: me.voice,
        study_budget: me.study_budget ?? null,
        note: 'Only the Spanish app is reachable here. Her Chinese-learning account (if any) is the other connector (…/mcp).',
      });
    }),
  );

  server.tool(
    'es_list_decks',
    'List her Spanish decks (西语卡组): id, name, how many cards, how many not started, and which is her default deck 「我的西语卡片」 (where es_add_cards puts cards when no deck is named).',
    {},
    async () => guard(async () => {
      const { decks } = await api.get<{ decks: unknown[] }>('/api/es/decks');
      return jsonResult({ account, decks });
    }),
  );

  server.tool(
    'es_create_deck',
    'Create a Spanish deck in her account (e.g. 「看病」, 「租房」). If she already has a deck with that name it is returned instead (created: false). New decks get the default daily limits; her ONE daily budget still decides how many new cards she sees a day.',
    {
      name: z.string().describe('Deck name (Chinese or Spanish), at most 100 characters.'),
      description: z.string().optional().describe('Optional description.'),
    },
    async ({ name, description }) => guard(async () => {
      const out = await api.post<{ deck: unknown; created: boolean }>('/api/es/decks', { name, description });
      return jsonResult({ account, ...out });
    }),
  );

  server.tool(
    'es_search_notes',
    'Search her Spanish cards before adding new ones, so nothing is added twice: matches the Spanish, the Chinese meaning and the English gloss, ignoring accents and case (cita = cíta), exact Spanish matches first. Leave q empty to list her cards newest first (optionally one deck). Each card: note_id, spanish, meaning, english, explanation, sentence, deck, status (new / learning / review).',
    {
      q: z.string().optional().describe('Words to look for (Spanish, Chinese or English). Empty = every card.'),
      deck_id: z.string().optional().describe('Only this deck (from es_list_decks).'),
      limit: z.number().int().min(1).max(500).optional().describe('How many to return (default 50).'),
      offset: z.number().int().min(0).optional().describe('Skip this many (paging).'),
    },
    async ({ q, deck_id, limit, offset }) => guard(async () => {
      const out = await api.get<{ total: number; matched: number; notes: unknown[] }>('/api/es/notes', { q, deck_id, limit: limit ?? 50, offset });
      return jsonResult({ account, ...out });
    }),
  );

  server.tool(
    'es_add_cards',
    'Add Spanish flashcards to HER Spanish-app account (西语口语), in bulk (1–200). Write every field yourself following the Spanish card standard in the server instructions: spanish (Spain usage), meaning (Chinese, required), english (short gloss), explanation (Chinese), sentence + sentence_translation (Chinese). Each card becomes 3 study cards (西语 → 中文, 中文 → 西语 = speaking, listening) and gets Castilian (es-ES) audio in her chosen voice automatically a few seconds later. Cards she already has (any deck; accents and case ignored; el = un, la = una — but el capital ≠ la capital) are skipped and named in `skipped` — to study one of those today use es_study_today instead. A card that breaks a hard rule is listed in `failed` with the reason; the rest are added. Goes to deck_id, or deck_name (found or created), else her default deck 「我的西语卡片」.',
    {
      cards: z.array(CARD).min(1).max(ES_ADD_MAX),
      deck_id: z.string().optional().describe('Her deck to add to (from es_list_decks / es_create_deck).'),
      deck_name: z.string().optional().describe('Or a deck by name: used when she has one with that name, else created.'),
      skip_duplicates: z.boolean().optional().describe('Default true. false = add even when she already has the same Spanish.'),
    },
    async ({ cards, deck_id, deck_name, skip_duplicates }) => guard(async () => {
      const parts: Array<{ offset: number; result: BatchResult }> = [];
      let deckId = deck_id;
      for (let offset = 0; offset < cards.length; offset += ES_BATCH_CHUNK) {
        const chunk = cards.slice(offset, offset + ES_BATCH_CHUNK);
        try {
          const result = await api.post<BatchResult>('/api/es/notes/batch', {
            cards: chunk,
            ...(deckId ? { deck_id: deckId } : deck_name ? { deck_name } : {}),
            ...(skip_duplicates === false ? { skip_duplicates: false } : {}),
          });
          parts.push({ offset, result });
          deckId = result.deck.id; // later chunks go to the same deck
        } catch (err) {
          // A later chunk failing never hides what the earlier ones added.
          if (!parts.length) throw err;
          const merged = mergeBatchResults(parts)!;
          return jsonResult({ account, ...merged, error: `Cards ${offset + 1}–${offset + chunk.length} were not added: ${err instanceof Error ? err.message : String(err)}` });
        }
      }
      const merged = mergeBatchResults(parts)!;
      return jsonResult({
        account,
        message: `Added ${merged.created.length} card${merged.created.length === 1 ? '' : 's'} to 「${merged.deck.name}」${merged.skipped.length ? `; ${merged.skipped.length} skipped (she already has them)` : ''}${merged.failed.length ? `; ${merged.failed.length} refused (see failed)` : ''}. Audio arrives in a few seconds; her phone gets them on its next sync.`,
        ...merged,
      });
    }),
  );

  server.tool(
    'es_study_today',
    'Set her Spanish practice for today: put cards she ALREADY HAS first in today\'s study session in the 西语口语 app (they show on her daily study, before everything else; new cards even past her daily limit; unfinished ones carry over to tomorrow). kind "review" = the whole card (all its study directions); kind "speaking" = only the 中文 → 西语 card, where she says the Spanish aloud. Name the cards by note_ids (from es_search_notes / es_add_cards), by their Spanish text, or a whole deck_id; at most 50 a day. This is the homework / daily-task tool of this connector — there are no assignments with due dates yet.',
    {
      note_ids: z.array(z.string()).max(50).optional(),
      spanish: z.array(z.string()).max(50).optional().describe('Or the Spanish of cards she has (accents and case ignored; el = un, la = una).'),
      deck_id: z.string().optional().describe('Or every card of one deck (≤ 50).'),
      kind: z.enum(['review', 'speaking']).optional().describe('review (default) or speaking.'),
    },
    async ({ note_ids, spanish, deck_id, kind }) => guard(async () => {
      if (!note_ids?.length && !spanish?.length && !deck_id) return errorResult('Give note_ids, spanish or deck_id.');
      const out = await api.post<{ kind: string; added: Array<{ hanzi: string }>; already: Array<{ hanzi: string }>; not_found: string[]; not_found_spanish: string[]; bumps: ApiBump[] }>(
        '/api/es/study-today', { note_ids, spanish, deck_id, kind: kind ?? 'review' },
      );
      const n = out.added.length;
      return jsonResult({
        account,
        kind: out.kind,
        message: n || out.already.length
          ? `⚡ ${n} card${n === 1 ? '' : 's'} will come first in today's Spanish study${out.kind === 'speaking' ? ' (speaking: 中文 → 西语)' : ''}${out.already.length ? `; ${out.already.length} already were` : ''}.`
          : 'None of those are in her Spanish cards — add them with es_add_cards first.',
        added: out.added.map((a) => a.hanzi),
        already: out.already.map((a) => a.hanzi),
        not_found: [...out.not_found, ...out.not_found_spanish],
        today_first: shapeEsPocket(out.bumps),
      });
    }),
  );

  server.tool(
    'es_list_study_today',
    'What comes first in her Spanish study today (set by you with es_study_today, or by her in the app): spanish, meaning, deck, kind (review / speaking). A card leaves the list once she has studied it.',
    {},
    async () => guard(async () => {
      const { bumps } = await api.get<{ bumps: ApiBump[] }>('/api/me/bumps');
      return jsonResult({ account, count: bumps.length, today_first: shapeEsPocket(bumps) });
    }),
  );

  server.tool(
    'es_remove_from_study_today',
    'Take cards out of "first today" (they stay in her decks and in her normal schedule).',
    { note_ids: z.array(z.string()).min(1).max(50) },
    async ({ note_ids }) => guard(async () => {
      let cleared = 0;
      for (const id of note_ids) {
        const r = await api.delete<{ cleared: number }>(`/api/me/bumps/${encodeURIComponent(id)}`);
        cleared += Number(r?.cleared) || 0;
      }
      return jsonResult({ account, cleared });
    }),
  );
}
