/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"; worker routes/context-scenes.ts): the signed-in learner's own
 * conversations for their listening cards: read them, start writing the next days' now, have some written again.
 */
import { z } from 'zod';
import type { ContextScene } from '../../../shared/context-scene';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

export function registerContextSceneTools({ server, api }: ToolContext): void {
  server.tool(
    'get_my_context_scenes',
    'The signed-in learner\'s OWN 💬 Context mode conversations: for each listening card (audio → characters) coming up, short two-person conversations (up to three a card, a different one each day it comes up) in which the card\'s word is said, with a picture. Gives how many are ready / pending / failed and why, whether pictures are drawn, and the conversations themselves (situation, speakers, lines). Read only.',
    {
      word: z.string().optional().describe('Only the card with this hanzi.'),
      limit: z.number().int().min(0).max(250).optional().describe('How many conversations to return (default 30; 0 = only the numbers).'),
      offset: z.number().int().min(0).optional(),
    },
    async ({ word, limit, offset }) =>
      guard(async () => {
        const [status, list] = await Promise.all([
          api.get<Record<string, unknown>>('/api/me/context-scenes/status'),
          api.get<{ active: boolean; scenes: ContextScene[] | null }>('/api/me/context-scenes'),
        ]);
        const scenes = (list.scenes ?? []).filter((s) => !word || s.word === word);
        const from = offset ?? 0;
        return jsonResult({
          active: list.active,
          ...status,
          total: scenes.length,
          scenes: scenes.slice(from, from + (limit ?? 30)).map((s) => ({
            id: s.id,
            note_id: s.note_id,
            word: s.word,
            situation: s.situation,
            lines: s.lines.map((l) => `${s.speakers[l.speaker]?.name}: ${l.hanzi} (${l.pinyin}) ${l.english}`),
            picture: s.image_key,
          })),
        });
      }),
  );

  server.tool(
    'prepare_context_scenes',
    'Write the signed-in learner\'s 💬 Context mode conversations now instead of within the hour: for every listening card of the next five days that has none, or whose newest the learner has met and that has fewer than three (each costs roughly 5–10 cents, mostly its picture). With note_ids: write THOSE conversations again (say in `wish` what was wrong). Works only while Context mode is being tried out on the account.',
    {
      note_ids: z.array(z.string()).min(1).max(20).optional().describe('The `id`s from get_my_context_scenes (a note\'s own id = its first conversation).'),
      wish: z.string().max(300).optional().describe('With note_ids: what was wrong with the earlier conversation, in plain English.'),
    },
    async ({ note_ids, wish }) => guard(async () => jsonResult(await api.post('/api/me/context-scenes/prepare', { ...(note_ids ? { note_ids, wish } : {}) }))),
  );
}
