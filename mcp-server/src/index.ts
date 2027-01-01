import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { z } from "zod";
import { CARD_STANDARD, CARD_STANDARD_SHORT } from '../../shared/cards/standard';
import { LESSON_EXERCISE_DOC, LESSON_AUTHORING_RULES } from '../../shared/lesson/doc';
import { lessonSoftWarnings } from '../../shared/lesson/introWarnings';
import { pinyinFixesText, type PinyinFix } from '../../shared/pinyin/fixes';
import { kindCondition, shapeFeatureRequestForMcp } from './tools/feedback.js';
import { signMediaUrls } from './tools/media.js';
import type { CustomLessonSpec } from '../../shared/lesson/types';

/** Soft spoiler-intro warnings appended to a lesson tool's reply (the lesson is saved anyway). */
/** The API's automatic pinyin corrections, as a paragraph after the reply ('' when none). */
function pinyinNote(fixes: PinyinFix[] | undefined): string {
  const text = pinyinFixesText(fixes);
  return text ? `\n\n${text}` : '';
}

function introWarningText(spec: unknown): string {
  try {
    const w = lessonSoftWarnings(spec as CustomLessonSpec);
    return w.length ? `\n\nWarning — fix with update_custom_lesson:\n- ${w.join('\n- ')}` : '';
  } catch {
    return '';
  }
}
import { createOAuthApp } from "./oauth/handler.js";
import { providerCache } from "./oauth/provider.js";
import { SpanishLearningMCP } from './es-server.js';

import type { Env, Props } from './types.js';
import { ApiClient, ApiError } from './api.js';
import { errorResult, guard, textResult, type ToolContext } from './tools/context.js';
import { CREATE_THEN_SEND, NOT_SENT } from './tools/homework-send.js';
import { registerStudentTools } from './tools/students.js';
import { registerContentTools } from './tools/content.js';
import { registerFolderTools, folderParams, resolveFolder, filedNote } from './tools/folders.js';
import { registerCheckTools, checkWarningsMessage, type CheckWarning } from './tools/checks.js';
import { parseCheckIssues } from '../../shared/cards/check';
import { registerHomeworkTools } from './tools/homework.js';
import { registerHomeworkHubTools } from './tools/homework-hub.js';
import { EXPLANATION_PARAM, FUN_FACTS_PARAM, registerNoteUpdateTool, withExplanationAlias } from './tools/notes.js';
import { UPDATE_STUDENT_COPIES, updateStudentCopies } from './tools/student-copies.js';
import { registerAdminTools } from './tools/admin.js';
import { registerDebugTools } from './tools/debug.js';
import { registerTranscriptTimingTools } from './tools/transcript-timing.js';
import { registerToneCheckTools } from './tools/tone-check.js';
import { registerRealVoicesTools } from './tools/real-voices.js';
import { registerSentenceCommaTools } from './tools/sentence-commas.js';
import { registerUsageTools } from './tools/usage.js';
import { registerSecurityTools } from './tools/security.js';
import { registerPictureHuntTools } from './tools/picture-hunts.js';
import { registerIdiomTools } from './tools/idioms.js';
import { registerMemeReviewTools } from './tools/meme-review.js';
import { registerClipTools } from './tools/clips.js';
import { registerAudioLessonTools } from './tools/audio-lessons.js';
import { registerAudioLessonFeedbackTools } from './tools/audio-lesson-feedback.js';
import { registerLessonRecapTools } from './tools/lesson-recap.js';
import { registerBumpTools } from './tools/bumps.js';
import { registerCardHoldTools } from './tools/card-holds.js';
import { registerMyClaudeChatTools } from './tools/my-claude-chats.js';
import { registerToneEarTools } from './tools/tone-ear.js';
import { registerDailyPlanTools } from './tools/daily-plan.js';
import { registerContextSceneTools } from './tools/context-scenes.js';
import { registerSelfHomeworkTools, addToMyHomework, selfHomeworkSummary } from './tools/self-homework.js';
import { registerLessonCalendarTools } from './tools/lesson-calendar.js';
import { registerNoteImageTools } from './tools/note-images.js';
import { registerUpNextTools } from './tools/up-next.js';
import { registerPinyinScanTools } from './tools/pinyin-scan.js';
import { registerExplanationTools } from './tools/explanations.js';
import { registerMaterialTools } from './tools/materials.js';
import { registerPreparedActivityTools } from './tools/prepared-activities.js';
import { registerTutorApps } from './tools/apps.js';
import { registerStudyTools, type ApiStudyQueue } from './tools/study.js';
import { MASTERED_CARD_SQL } from '../../shared/progress/cardSql';
import { masteryLevel } from '../../shared/progress/mastery';

interface Deck {
  id: string;
  name: string;
  description: string | null;
  new_cards_per_day?: number;
  secondary_cards_per_day?: number;
  interval_modifier: number;
  request_retention: number;
  easy_interval: number;
  maximum_interval: number;
  created_at: string;
  updated_at: string;
}

interface Note {
  id: string;
  deck_id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  audio_url: string | null;
  fun_facts: string | null;
  sentence_clue: string | null;
  sentence_clue_pinyin: string | null;
  sentence_clue_translation: string | null;
  sentence_clue_audio_url: string | null;
  created_at: string;
  updated_at: string;
}

// Utility function to generate IDs
function generateId(): string {
  return crypto.randomUUID();
}

/** The daily new-card budgets a freshly created deck gets (shared/decks defaults, applied by the API). */
const NEW_DECK_DEFAULTS = { new_cards_per_day: 3, secondary_cards_per_day: 6 } as const;

/** Deck scheduling fields `update_deck` accepts; each goes to PUT /api/decks/:id/settings. */
const DECK_SETTING_FIELDS = ['new_cards_per_day', 'secondary_cards_per_day', 'interval_modifier', 'request_retention', 'easy_interval', 'maximum_interval'] as const;

/** Only the keys whose value was given, so an omitted field is left alone by the API. */
function definedFields<T extends Record<string, unknown>>(input: T, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) {
    if (input[key] !== undefined) out[key] = input[key];
  }
  return out;
}

/** The `problems` list of a 400 from the content service, one per line, or ''. */
function problemLines(err: ApiError): string {
  const body = err.body as { problems?: unknown } | null;
  if (!body || typeof body !== 'object' || !Array.isArray(body.problems)) return '';
  return '\n- ' + body.problems
    .map((p: unknown) => (typeof p === 'string' ? p : p && typeof p === 'object' && 'message' in p ? `${'field' in p ? `${(p as { field: string }).field}: ` : ''}${(p as { message: string }).message}` : JSON.stringify(p)))
    .join('\n- ');
}

// Legacy class (non-SQLite) - kept for migration compatibility
export class ChineseLearningMCP extends McpAgent<Env, Record<string, never>, Props> {
  server = new McpServer({ name: "Legacy", version: "1.0.0" });
  async init() {}
}

// MCP Server with tools (v2 uses SQLite-backed Durable Object)
export class ChineseLearningMCPv2 extends McpAgent<Env, Record<string, never>, Props> {
  server = new McpServer(
    { name: "Chinese Learning App", version: "1.0.0" },
    {
      // Every Claude that makes cards through this server sees the house style
      // (shared/cards/standard.ts); the API enforces the HARD rules.
      instructions: `This server manages a Chinese learner's flashcards, homework decks, readers and lessons.\n\n${CREATE_THEN_SEND}\n\nFor a tutor making anything for one of their students (homework, decks, cards, mini lessons, readers): read the tutor's private profile of that student first (get_student_profile, also in get_student_overview) and follow it — what kind of learner they are, how much, which formats, level, interests. It is private: never quote it to the student.\n\n${CARD_STANDARD}`,
    }
  );

  async init() {
    // The OAuth layer already refuses a Spanish-app grant here (token audience + requireLiveUser);
    // never register a tool for one that slipped through (the mirror of SpanishLearningMCP.init).
    if (this.props?.app === 'es') return;
    const userId = this.props!.userId;
    // Every write to decks / notes / cards goes through the main API as this
    // user (the worker's content service owns card generation, tombstones,
    // TTS and the sentence-set queue). The legacy tools below and the tutor
    // tool modules at the end share this one context.
    const ctx: ToolContext = {
      server: this.server,
      env: this.env,
      userId,
      userName: this.props!.userName,
      userEmail: this.props!.userEmail,
      api: new ApiClient(this.env, userId),
    };
    const api = ctx.api;

    // ============ Deck Tools ============

    this.server.tool(
      "list_decks",
      "List all vocabulary decks with their stats and folder (folder_id + folder name; null = Unfiled). Per deck: cards_due = that deck's study session today (reviews due + the new cards today's budget gives it — what pressing Study on it shows), reviews_due = its learning + review cards due today (no new cards), cards_mastered = Review cards with stability > 21 days. Pass folder_id to list one folder's decks ('unfiled' for decks in no folder).",
      {
        folder_id: z.string().optional().describe("Only this folder's decks (from list_folders), or 'unfiled'"),
      },
      async ({ folder_id }) => {
        const all = await this.env.DB
          .prepare('SELECT * FROM decks WHERE user_id = ? ORDER BY updated_at DESC')
          .bind(userId)
          .all<Deck & { folder_id?: string | null }>();
        const folderRows = await this.env.DB
          .prepare("SELECT id, name, parent_id FROM folders WHERE user_id = ? AND kind = 'deck'")
          .bind(userId)
          .all<{ id: string; name: string; parent_id: string | null }>()
          .catch(() => ({ results: [] as Array<{ id: string; name: string; parent_id: string | null }> }));
        const folderById = new Map(folderRows.results.map((f) => [f.id, f]));
        const folderName = (id: string | null | undefined) => {
          const f = id ? folderById.get(id) : undefined;
          if (!f) return null;
          const parent = f.parent_id ? folderById.get(f.parent_id) : undefined;
          return parent ? `${parent.name} › ${f.name}` : f.name;
        };
        const decks = {
          results: all.results
            .filter((d) => !folder_id || (folder_id === 'unfiled' ? !folderById.has(d.folder_id ?? '') : d.folder_id === folder_id))
            .map((d) => ({ ...d, folder_id: folderById.has(d.folder_id ?? '') ? d.folder_id : null, folder: folderName(d.folder_id) })),
        };

        // Due = each deck's own session today from the API's study queue (reviews due + the new
        // cards the daily budget gives that deck) — never "every NEW card".
        const queue = await api.get<ApiStudyQueue>('/api/me/study-queue', { per_deck: 1 }).catch(() => null);
        const dueByDeck = new Map((queue?.decks ?? []).map((d) => [d.deck_id, d]));
        const decksWithStats = await Promise.all(
          decks.results.map(async (deck) => {
            const [noteCount, cardsMastered] = await Promise.all([
              this.env.DB.prepare('SELECT COUNT(*) as count FROM notes WHERE deck_id = ?')
                .bind(deck.id).first<{ count: number }>(),
              this.env.DB.prepare(
                `SELECT COUNT(*) as count FROM cards c
                 JOIN notes n ON c.note_id = n.id
                 WHERE n.deck_id = ? AND ${MASTERED_CARD_SQL}`
              ).bind(deck.id).first<{ count: number }>(),
            ]);
            const due = dueByDeck.get(deck.id);
            return {
              ...deck,
              note_count: noteCount?.count || 0,
              cards_due: due?.due_today ?? null,
              reviews_due: due?.reviews_due ?? null,
              cards_mastered: cardsMastered?.count || 0,
            };
          })
        );

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify(decksWithStats, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "get_deck",
      "Get a deck with all its notes. Use the 'fields' parameter to request only specific note fields (e.g. ['hanzi', 'english']) to reduce response size for large decks.",
      {
        deck_id: z.string().describe("The deck ID"),
        fields: z.array(z.enum(['hanzi', 'pinyin', 'english', 'audio_url', 'fun_facts', 'sentence_clue', 'sentence_clue_pinyin', 'sentence_clue_translation', 'sentence_clue_audio_url', 'created_at', 'updated_at', 'context']))
          .optional()
          .describe("Which note fields to include in the response. If not specified, all fields are returned. The note 'id' and 'deck_id' are always included."),
      },
      async ({ deck_id, fields }) => {
        const deck = await this.env.DB
          .prepare('SELECT * FROM decks WHERE id = ? AND user_id = ?')
          .bind(deck_id, userId)
          .first<Deck>();

        if (!deck) {
          return {
            content: [{ type: "text" as const, text: `Deck not found: ${deck_id}` }],
            isError: true,
          };
        }

        const notes = await this.env.DB
          .prepare('SELECT * FROM notes WHERE deck_id = ? ORDER BY created_at DESC')
          .bind(deck_id)
          .all<Note>();

        let filteredNotes = notes.results;
        if (fields && fields.length > 0) {
          const alwaysInclude = ['id', 'deck_id'];
          const allowedKeys = new Set([...alwaysInclude, ...fields]);
          filteredNotes = notes.results.map(note => {
            const filtered: Record<string, unknown> = {};
            for (const key of allowedKeys) {
              if (key in note) {
                filtered[key] = (note as unknown as Record<string, unknown>)[key];
              }
            }
            return filtered as unknown as Note;
          });
        }

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({ ...deck, notes: filteredNotes }, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "get_deck_progress",
      "Get detailed study progress for a deck including card-level stats",
      { deck_id: z.string().describe("The deck ID") },
      async ({ deck_id }) => {
        const deck = await this.env.DB
          .prepare('SELECT * FROM decks WHERE id = ? AND user_id = ?')
          .bind(deck_id, userId)
          .first<Deck>();

        if (!deck) {
          return {
            content: [{ type: "text" as const, text: `Deck not found: ${deck_id}` }],
            isError: true,
          };
        }

        const cards = await this.env.DB
          .prepare(`
            SELECT c.*, n.hanzi, n.pinyin, n.english
            FROM cards c
            JOIN notes n ON c.note_id = n.id
            WHERE n.deck_id = ?
            ORDER BY n.hanzi
          `)
          .bind(deck_id)
          .all();

        // Levels = the deck page's (shared/progress/mastery.ts); due = this deck's session today.
        const levels = { new: 0, learning: 0, familiar: 0, mastered: 0 };
        for (const c of cards.results as Array<{ queue: number | null; stability: number | null }>) {
          levels[masteryLevel(c.queue ?? 0, c.stability ?? 0)]++;
        }
        const queue = await api.get<ApiStudyQueue>('/api/me/study-queue', { deck_id }).catch(() => null);
        const stats = {
          total_cards: cards.results.length,
          new_cards: levels.new,
          learning: levels.learning,
          familiar: levels.familiar,
          mastered: levels.mastered,
          due_today: queue?.due_today ?? null,
          reviews_due: queue?.reviews_due ?? null,
        };

        const noteProgress: Record<string, any> = {};
        for (const card of cards.results as any[]) {
          if (!noteProgress[card.note_id]) {
            noteProgress[card.note_id] = {
              hanzi: card.hanzi,
              pinyin: card.pinyin,
              english: card.english,
              cards: [],
            };
          }
          noteProgress[card.note_id].cards.push({
            card_type: card.card_type,
            level: masteryLevel(card.queue ?? 0, card.stability ?? 0),
            stability: card.stability,
            interval: card.interval,
            repetitions: card.repetitions,
            next_review_at: card.next_review_at,
          });
        }

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({
              deck: { id: deck.id, name: deck.name },
              stats,
              notes: Object.values(noteProgress),
            }, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "create_deck",
      `Create a new vocabulary deck in the signed-in user's own account (nothing is sent to anyone). New decks default to ${NEW_DECK_DEFAULTS.new_cards_per_day} new cards + ${NEW_DECK_DEFAULTS.secondary_cards_per_day} secondary cards a day (change them with update_deck).`,
      {
        name: z.string().describe("Name of the deck"),
        description: z.string().optional().describe("Description of the deck"),
        ...folderParams,
      },
      async ({ name, description, folder_id, folder }) => guard(async () => {
        const filed = await resolveFolder(api, 'deck', { folder_id, folder });
        const deck = await api.post<Deck>('/api/decks', { name, description, folder_id: filed?.id });
        return textResult(`Created deck in your account:${filedNote(filed)} ${JSON.stringify(deck, null, 2)}\n${NOT_SENT}`);
      })
    );

    this.server.tool(
      "update_deck",
      "Update a deck's name, description, or SRS scheduling parameters",
      {
        deck_id: z.string().describe("The deck ID"),
        name: z.string().optional().describe("New name for the deck"),
        description: z.string().optional().describe("New description for the deck"),
        new_cards_per_day: z.number().int().min(0).optional().describe(`Maximum number of new cards introduced per day (new decks start at ${NEW_DECK_DEFAULTS.new_cards_per_day})`),
        secondary_cards_per_day: z.number().int().min(0).optional().describe(`Daily quota for secondary new cards — new cards whose note already has a reviewed card. Additive to new_cards_per_day (new decks start at ${NEW_DECK_DEFAULTS.secondary_cards_per_day})`),
        interval_modifier: z.number().optional().describe("Multiplier for review intervals as percentage (e.g., 100 = default, 110 = 10% longer)"),
        request_retention: z.number().optional().describe("Target retention rate (e.g., 0.85 = 85%). Range: 0.7 to 0.97"),
        easy_interval: z.number().optional().describe("Interval in days for cards rated easy"),
        maximum_interval: z.number().optional().describe("Maximum review interval in days"),
      },
      async ({ deck_id, ...fields }) => guard(async () => {
        const details = definedFields(fields, ['name', 'description']);
        const settings = definedFields(fields, DECK_SETTING_FIELDS);
        if (Object.keys(details).length === 0 && Object.keys(settings).length === 0) {
          return errorResult("No updates provided");
        }

        let deck: Deck | null = null;
        if (Object.keys(details).length > 0) {
          deck = await api.put<Deck>(`/api/decks/${encodeURIComponent(deck_id)}`, details);
        }
        if (Object.keys(settings).length > 0) {
          try {
            deck = await api.put<Deck>(`/api/decks/${encodeURIComponent(deck_id)}/settings`, settings);
          } catch (err) {
            if (err instanceof ApiError && deck) {
              // Name/description already landed; say so rather than hiding it.
              return errorResult(`Deck name/description updated, but the settings were rejected: ${err.message} (HTTP ${err.status})${problemLines(err)}`);
            }
            if (err instanceof ApiError && err.status === 400) {
              return errorResult(`Settings rejected: ${err.message}${problemLines(err)}`);
            }
            throw err;
          }
        }

        return textResult(`Updated deck: ${JSON.stringify(deck, null, 2)}`);
      })
    );

    this.server.tool(
      "delete_deck",
      "Delete a deck and all its notes/cards",
      { deck_id: z.string().describe("The deck ID to delete") },
      async ({ deck_id }) => guard(async () => {
        // Read-only pre-check: the API's delete is a silent no-op for a deck
        // that isn't the caller's, and the name makes a better confirmation.
        const deck = await this.env.DB
          .prepare('SELECT id, name FROM decks WHERE id = ? AND user_id = ?')
          .bind(deck_id, userId)
          .first<Pick<Deck, 'id' | 'name'>>();

        if (!deck) {
          return errorResult(`Deck not found: ${deck_id}`);
        }

        // The API writes the tombstones (deck + notes) and cleans up audio.
        await api.delete(`/api/decks/${encodeURIComponent(deck_id)}`);

        return textResult(`Deleted deck: "${deck.name}" (${deck_id})`);
      })
    );

    // ============ Lesson Notes (external tutor homework) ============

    this.server.tool(
      "add_lesson_note",
      "Record raw lesson notes from the user's tutor (vocab lists, sentences, etc). The text is stored verbatim and used as context when generating grammar practice and roleplay sessions. Do NOT reformat or parse — paste exactly what the tutor sent. Safe to call from a scheduled/recurring job: if a note with identical text already exists for this user, no duplicate is created — the existing note's id is returned instead.",
      {
        raw_text: z.string().describe("The tutor's notes verbatim — any format"),
        given_at: z.string().optional().describe("Free-form date/label, e.g. 'Tue lesson' or '2026-04-28'"),
      },
      async ({ raw_text, given_at }) => {
        const trimmed = raw_text.trim();
        const existing = await this.env.DB.prepare(
          `SELECT id, given_at FROM lesson_notes WHERE user_id = ? AND raw_text = ? LIMIT 1`
        ).bind(userId, trimmed).first<{ id: string; given_at: string | null }>();
        if (existing) {
          return {
            content: [{
              type: "text" as const,
              text: `Skipped — identical lesson note already exists${existing.given_at ? ` for ${existing.given_at}` : ''}. id=${existing.id}`,
            }],
          };
        }
        const id = crypto.randomUUID();
        await this.env.DB.prepare(
          `INSERT INTO lesson_notes (id, user_id, raw_text, given_at) VALUES (?, ?, ?, ?)`
        ).bind(id, userId, trimmed, given_at?.trim() || null).run();
        return {
          content: [{
            type: "text" as const,
            text: `Saved lesson note (${trimmed.length} chars)${given_at ? ` for ${given_at}` : ''}. id=${id}`,
          }],
        };
      }
    );

    this.server.tool(
      "list_lesson_notes",
      "List recent lesson notes (most recent first).",
      { limit: z.number().optional().describe("How many to return (default 5)") },
      async ({ limit }) => {
        const r = await this.env.DB.prepare(
          `SELECT id, raw_text, given_at, created_at FROM lesson_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`
        ).bind(userId, limit ?? 5).all();
        return {
          content: [{
            type: "text" as const,
            text: r.results.length === 0
              ? "No lesson notes yet."
              : r.results
                  .map((n: any) => `[${n.given_at || n.created_at}] (id=${n.id})\n${n.raw_text}`)
                  .join("\n\n---\n\n"),
          }],
        };
      }
    );

    // ============ Custom Mini Lessons ============

    this.server.tool(
      "create_custom_lesson",
      `Create a custom mini lesson for the SIGNED-IN USER THEMSELVES — it waits on their Mini Lessons page (fully offline). Pass as_homework: true (+ due_date, default today) to ALSO put it on their own homework so it shows on the Home screen's homework card, marked "Set by you" — do that whenever the user wants to actually do it (e.g. "make me a lesson for tonight"); add_to_my_homework does the same for an existing lesson. as_homework only changes the user's own account and sends nothing to anyone (not a send tool, no confirm). A tutor making a lesson for a student uses create_library_lesson instead (it waits in their library; nothing is sent). A lesson is ordered sections, each holding any number of exercises of any type in any order. Exercise objects (each needs a "type"):
${LESSON_EXERCISE_DOC}
${LESSON_AUTHORING_RULES} Invalid specs are rejected with a list of problems — fix them and retry.
Optional \`unlock\` makes the lesson wait LOCKED (never offered, not even in today's lessons) until the user has done something real: { kind: "audio_lesson", audio_lesson_id } unlocks by itself when they have listened to that audio lesson (list_audio_lessons; for a podcast's own companion lesson prefer create_companion_lesson, which writes it for you), { kind: "manual", prompt } waits for "✓ Done — unlock" next to the prompt ("Watch episode 3 of 家有儿女", "Go to a restaurant and order 打包"). Once unlocked it is offered today, on top of the daily new-lesson place.`,
      {
        title: z.string().describe("Short lesson title, e.g. 'Ordering at a café'"),
        icon: z.string().optional().describe("One emoji for the lesson (default 🎓)"),
        description: z.string().optional().describe("One sentence on what the lesson covers"),
        sections: z.array(z.object({
          title: z.string().optional().describe("Optional section heading"),
          exercises: z.array(z.record(z.string(), z.unknown())).describe("Exercise objects as documented in the tool description"),
        })).describe("Ordered sections of exercises"),
        unlock: z.union([
          z.object({ kind: z.literal('audio_lesson'), audio_lesson_id: z.string() }),
          z.object({ kind: z.literal('manual'), prompt: z.string().max(200) }),
        ]).optional().describe('Keep it locked until this is done: an audio lesson listened to, or a real-world task the user confirms.'),
        as_homework: z.boolean().optional().describe("Also put it on the user's OWN homework (Home's homework card, \"Set by you\"), due due_date. Sends nothing to anyone."),
        due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("With as_homework: due date 'YYYY-MM-DD' (default: today in the user's time zone)."),
      },
      async ({ title, icon, description, sections, unlock, as_homework, due_date }) => guard(async () => {
        // The main API is the single write path: it validates the spec and
        // queues illustration generation for describe_image exercises.
        let data: { id?: string; image_jobs?: number; pinyin_fixes?: PinyinFix[] };
        try {
          data = await api.post<typeof data>('/api/custom-lessons', { spec: { title, icon, description, sections }, ...(unlock ? { unlock } : {}) });
        } catch (err) {
          if (err instanceof ApiError) return errorResult(`Lesson rejected: ${err.message}${problemLines(err)}`);
          throw err;
        }
        const when = unlock
          ? ` It is LOCKED until ${unlock.kind === 'audio_lesson' ? 'the user has listened to that audio lesson' : `the user taps Done for: "${unlock.prompt}"`}; then it is offered that day.`
          : " It is on the user's Mini Lessons page.";
        let homework = '';
        if (as_homework && data.id) {
          try {
            homework = ` ${selfHomeworkSummary(await addToMyHomework(api, [{ kind: 'lesson', target_id: data.id }], { due_date }))}`;
          } catch (err) {
            homework = ` The lesson was created, but adding it to the homework failed (${err instanceof Error ? err.message : String(err)}) — retry with add_to_my_homework.`;
          }
        } else if (!unlock) {
          homework = ' It is NOT on their Home screen: call add_to_my_homework (or pass as_homework next time) if they want to see it there.';
        }
        return textResult(`Created custom lesson "${title}" (id=${data.id}).${when}${homework}${data.image_jobs ? ` ${data.image_jobs} illustration(s) generating in the background.` : ''}${introWarningText({ title, sections })}${pinyinNote(data.pinyin_fixes)}`);
      })
    );

    this.server.tool(
      "list_custom_lessons",
      "List the user's custom mini lessons: pending ones waiting in the study queue and completed ones.",
      {
        status: z.enum(["active", "done", "all"]).optional().describe("Filter (default: all)"),
      },
      async ({ status }) => {
        const filter = status && status !== 'all' ? `AND status = '${status === 'active' ? 'active' : 'done'}'` : '';
        const r = await this.env.DB.prepare(
          `SELECT id, title, description, icon, source, status, created_at, unlock_kind, unlock_prompt, unlocked_at, companion_of FROM custom_lessons WHERE user_id = ? ${filter} ORDER BY created_at DESC LIMIT 50`
        ).bind(userId).all();
        return {
          content: [{
            type: "text" as const,
            text: r.results.length === 0
              ? "No custom lessons yet."
              : r.results
                  .map((l: any) => `${l.icon || '🎓'} ${l.title} — ${l.status}${l.unlock_kind ? (l.unlocked_at ? ` · unlocked ${l.unlocked_at}` : ` · 🔒 locked until ${l.unlock_kind === 'audio_lesson' ? 'its audio lesson is listened to' : `"${l.unlock_prompt}"`}`) : ''}${l.companion_of ? ` · companion of audio lesson ${l.companion_of}` : ''} (source: ${l.source}, id: ${l.id})${l.description ? `\n   ${l.description}` : ''}`)
                  .join("\n"),
          }],
        };
      }
    );

    this.server.tool(
      "delete_custom_lesson",
      "Delete a custom mini lesson (e.g. one created by mistake). Completed lessons can also be deleted.",
      { lesson_id: z.string().describe("The lesson id") },
      async ({ lesson_id }) => {
        const r = await this.env.DB.prepare(
          `DELETE FROM custom_lessons WHERE id = ? AND user_id = ?`
        ).bind(lesson_id, userId).run();
        const deleted = (r.meta?.changes ?? 0) > 0;
        return {
          content: [{
            type: "text" as const,
            text: deleted ? `Deleted lesson ${lesson_id}.` : `Lesson not found: ${lesson_id}`,
          }],
          ...(deleted ? {} : { isError: true }),
        };
      }
    );

    this.server.tool(
      "get_custom_lesson",
      "Get one custom mini lesson with its FULL spec (title, icon, description, sections of exercises). Use this before update_custom_lesson so you can edit the existing content rather than rewriting from memory.",
      { lesson_id: z.string().describe("The lesson id (from list_custom_lessons)") },
      async ({ lesson_id }) => {
        const row = await this.env.DB.prepare(
          `SELECT id, title, description, icon, source, status, created_at, updated_at, spec FROM custom_lessons WHERE id = ? AND user_id = ?`
        ).bind(lesson_id, userId).first<any>();
        if (!row) {
          return { content: [{ type: "text" as const, text: `Lesson not found: ${lesson_id}` }], isError: true };
        }
        const { spec, ...meta } = row;
        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({ ...meta, spec: JSON.parse(spec) }, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "update_custom_lesson",
      `Replace an existing custom mini lesson's content in place. The lesson keeps its id, so the user's completion history and revisions carry over — use this to fix a bad question, add exercises, or reword explanations without resetting progress. Send the FULL updated spec (title, icon, description, sections) — it replaces the old one entirely; fetch the current spec with get_custom_lesson first and edit it. Exercise types and rules are the same as create_custom_lesson. Illustrations already generated for describe_image exercises are kept when the image_prompt is unchanged.`,
      {
        lesson_id: z.string().describe("The lesson id (from list_custom_lessons / get_custom_lesson)"),
        title: z.string().describe("Lesson title"),
        icon: z.string().optional().describe("One emoji for the lesson"),
        description: z.string().optional().describe("One sentence on what the lesson covers"),
        sections: z.array(z.object({
          title: z.string().optional().describe("Optional section heading"),
          exercises: z.array(z.record(z.string(), z.unknown())).describe("Exercise objects as documented in create_custom_lesson"),
        })).describe("The complete, updated list of sections"),
      },
      async ({ lesson_id, title, icon, description, sections }) => guard(async () => {
        // Same single write path as create: the main API validates the spec,
        // preserves generated illustrations, and queues any new ones.
        let data: { id?: string; image_jobs?: number; pinyin_fixes?: PinyinFix[] };
        try {
          data = await api.put<typeof data>(`/api/custom-lessons/${encodeURIComponent(lesson_id)}`, { spec: { title, icon, description, sections } });
        } catch (err) {
          if (err instanceof ApiError) return errorResult(`Update rejected: ${err.message}${problemLines(err)}`);
          throw err;
        }
        return textResult(`Updated custom lesson "${title}" (id=${lesson_id}). The user's device picks up the new content on its next sync; completion history and scheduling are unchanged.${data.image_jobs ? ` ${data.image_jobs} new illustration(s) generating in the background.` : ''}${introWarningText({ title, sections })}${pinyinNote(data.pinyin_fixes)}`);
      })
    );

    // ============ Note Tools ============

    this.server.tool(
      "add_note",
      `Add a vocabulary note to a deck (creates 3 cards automatically). TTS audio for the word and its example sentence is generated in the background — the note is usable at once and audio_url fills in shortly after. When the deck was sent to students, their copies can get the new word too (only with update_student_copies: true, when the tutor asked; progress kept). ${CARD_STANDARD_SHORT}`,
      {
        deck_id: z.string().describe("The deck ID"),
        hanzi: z.string().describe("Chinese characters (simplified)"),
        pinyin: z.string().describe("Pinyin with tone marks (e.g., nǐ hǎo)"),
        english: z.string().describe("English translation"),
        fun_facts: FUN_FACTS_PARAM,
        explanation: EXPLANATION_PARAM,
        sentence_clue: z.string().optional().describe("A contextual example sentence (in Chinese) that helps disambiguate this word from similar-sounding words"),
        sentence_clue_pinyin: z.string().optional().describe("Pinyin for the sentence clue"),
        sentence_clue_translation: z.string().optional().describe("English translation of the sentence clue"),
        update_student_copies: UPDATE_STUDENT_COPIES,
      },
      async ({ deck_id, hanzi, pinyin, english, fun_facts: funFactsParam, explanation, sentence_clue, sentence_clue_pinyin, sentence_clue_translation, update_student_copies }) => guard(async () => {
        const fun_facts = funFactsParam ?? explanation;
        // Read-only pre-check across every deck the user owns; the API itself
        // only rejects duplicates within a deck.
        const existing = await this.env.DB
          .prepare('SELECT n.id FROM notes n JOIN decks d ON n.deck_id = d.id WHERE d.user_id = ? AND n.hanzi = ?')
          .bind(userId, hanzi)
          .first();

        if (existing) {
          return errorResult(`Duplicate hanzi: "${hanzi}" already exists in your decks. Skipping to avoid duplicates.`);
        }

        // The API creates the note + 3 cards, validates the pinyin, starts
        // TTS for the word and the sentence, and queues the sentence set.
        // ?check=sync: the word check runs now; its possible issues come back on the note.
        const note = await api.post<Note & { check_issues?: string | null }>(`/api/decks/${encodeURIComponent(deck_id)}/notes?check=sync`, {
          hanzi,
          pinyin,
          english,
          fun_facts,
          sentence_clue,
          sentence_clue_pinyin,
          sentence_clue_translation,
        });

        const warnings: CheckWarning[] = parseCheckIssues(note.check_issues ?? null).map(i => ({ note_id: note.id, hanzi: note.hanzi, issue_id: i.id, field: i.field, kind: i.kind, current: i.current, proposed: i.proposed, reason: i.reason }));
        const copies = await updateStudentCopies(api, 'deck', deck_id, update_student_copies);

        return textResult(`Added note: ${note.hanzi} (${note.pinyin}) - ${note.english} (id=${note.id}). Audio is being generated in the background.${copies?.message ? ` ${copies.message}` : ''}${checkWarningsMessage(warnings)}`);
      })
    );

    this.server.tool(
      "batch_add_notes",
      `Add multiple vocabulary notes to a deck at once (more efficient than calling add_note repeatedly; up to 500 per call). Each note gets 3 cards; TTS audio is queued server-side and fills in shortly after, so the call returns without waiting. Hanzi already in any of your decks (or repeated in the request) are skipped; a note the API rejects (missing field, tone-number pinyin, symbols on the card) is listed under failed while the rest are created. When the deck was sent to students, their copies can get the new words too (only with update_student_copies: true, when the tutor asked; progress kept). ${CARD_STANDARD_SHORT}`,
      {
        deck_id: z.string().describe("The deck ID"),
        notes: z.array(z.object({
          hanzi: z.string().describe("Chinese characters (simplified)"),
          pinyin: z.string().describe("Pinyin with tone marks (e.g., nǐ hǎo)"),
          english: z.string().describe("English translation"),
          fun_facts: FUN_FACTS_PARAM,
          explanation: EXPLANATION_PARAM,
          sentence_clue: z.string().optional().describe("A contextual example sentence (in Chinese) that helps disambiguate this word from similar-sounding words"),
          sentence_clue_pinyin: z.string().optional().describe("Pinyin for the sentence clue"),
          sentence_clue_translation: z.string().optional().describe("English translation of the sentence clue"),
        })).min(1).max(500).describe("Array of notes to add (max 500)"),
        update_student_copies: UPDATE_STUDENT_COPIES,
      },
      async ({ deck_id, notes: given, update_student_copies }) => guard(async () => {
        const notes = given.map(withExplanationAlias);
        // Read-only pre-check: which hanzi already exist across all the user's decks.
        // 90 at a time: D1 allows at most 100 bound parameters a statement (a call may carry 500 notes).
        const incomingHanzi = [...new Set(notes.map(n => n.hanzi))];
        const duplicateHanziSet = new Set<string>();
        for (let i = 0; i < incomingHanzi.length; i += 90) {
          const chunk = incomingHanzi.slice(i, i + 90);
          const existingRows = await this.env.DB
            .prepare(`SELECT n.hanzi FROM notes n JOIN decks d ON n.deck_id = d.id WHERE d.user_id = ? AND n.hanzi IN (${chunk.map(() => '?').join(', ')})`)
            .bind(userId, ...chunk)
            .all<{ hanzi: string }>();
          for (const r of existingRows.results || []) duplicateHanziSet.add(r.hanzi);
        }

        // Repeated hanzi within THIS call are also skipped (the pre-check only
        // sees what was in the DB before the call).
        const seenInBatch = new Set<string>();
        const skipped: { hanzi: string; pinyin: string }[] = [];
        const toCreate: typeof notes = [];
        for (const note of notes) {
          if (duplicateHanziSet.has(note.hanzi) || seenInBatch.has(note.hanzi)) {
            skipped.push({ hanzi: note.hanzi, pinyin: note.pinyin });
            continue;
          }
          seenInBatch.add(note.hanzi);
          toCreate.push(note);
        }

        // One request: the API creates each note with its cards, records
        // per-row failures, and queues TTS + sentence sets in the background.
        let created: Note[] = [];
        let failed: { index: number; hanzi: string; error: string }[] = [];
        let warnings: CheckWarning[] = [];
        if (toCreate.length > 0) {
          const result = await api.post<{ created: Note[]; failed: { index: number; hanzi: string; error: string }[]; check_warnings?: CheckWarning[] }>(
            `/api/decks/${encodeURIComponent(deck_id)}/notes/batch?check=sync`,
            { notes: toCreate },
          );
          created = result.created ?? [];
          failed = result.failed ?? [];
          warnings = result.check_warnings ?? [];
        }

        let summary = `Added ${created.length}/${notes.length} notes:\n${created.map(n => `  - ${n.hanzi} (${n.pinyin})`).join('\n')}`;
        if (created.length > 0) {
          summary += `\n\nAudio is being generated in the background and will be available shortly.`;
        }
        if (failed.length > 0) {
          summary += `\n\nFailed ${failed.length} (not saved):\n${failed.map(f => `  - ${f.hanzi}: ${f.error}`).join('\n')}`;
        }
        if (created.length > 0) {
          const copies = await updateStudentCopies(api, 'deck', deck_id, update_student_copies);
          if (copies?.message) summary += `\n\n${copies.message}`;
        }
        if (skipped.length > 0) {
          summary += `\n\nSkipped ${skipped.length} duplicate(s) (hanzi already exists in your decks or appeared more than once in this request):\n${skipped.map(r => `  - ${r.hanzi} (${r.pinyin})`).join('\n')}`;
        }
        if (warnings.length > 0) {
          summary += `\n\n${checkWarningsMessage(warnings).trim()}\n${warnings.map(w => `  - note_id=${w.note_id} issue_id=${w.issue_id}`).join('\n')}`;
        }

        return textResult(summary);
      })
    );

    // update_note lives in tools/notes.ts (registered below).
    registerNoteUpdateTool(ctx);

    this.server.tool(
      "delete_note",
      "Delete a note and its cards",
      { note_id: z.string().describe("The note ID to delete") },
      async ({ note_id }) => guard(async () => {
        // Read-only pre-check so the confirmation can name the word.
        const note = await this.env.DB
          .prepare(`
            SELECT n.id, n.hanzi, n.pinyin FROM notes n
            JOIN decks d ON n.deck_id = d.id
            WHERE n.id = ? AND d.user_id = ?
          `)
          .bind(note_id, userId)
          .first<Pick<Note, 'id' | 'hanzi' | 'pinyin'>>();

        if (!note) {
          return errorResult(`Note not found: ${note_id}`);
        }

        // The API writes the tombstone and bumps the deck for sync.
        await api.delete(`/api/notes/${encodeURIComponent(note_id)}`);

        return textResult(`Deleted note: ${note.hanzi} (${note.pinyin})`);
      })
    );

    this.server.tool(
      "search_notes",
      "Search notes by hanzi, pinyin, or english across all decks (or one deck). Use this before adding a note to check whether the word is already covered anywhere, instead of fetching entire decks. If the user already has the word and wanted to add / study it, do NOT add a duplicate: bump_cards puts it first in today's study (“⚡ Study it today”), add_to_up_next puts it on the ordered “Up next” list introduced first within the daily budget.",
      {
        query: z.string().describe("Text to search for (matched against hanzi, pinyin, and english with substring matching)"),
        deck_id: z.string().optional().describe("Restrict the search to a single deck ID. If omitted, searches across all of the user's decks."),
        limit: z.number().optional().describe("Maximum number of results (default 50)"),
      },
      async ({ query, deck_id, limit }) => {
        const like = `%${query}%`;
        const cap = limit && limit > 0 ? limit : 50;

        const sql = deck_id
          ? `SELECT n.*, d.name as deck_name FROM notes n
             JOIN decks d ON n.deck_id = d.id
             WHERE d.user_id = ? AND n.deck_id = ?
               AND (n.hanzi LIKE ? OR n.pinyin LIKE ? OR n.english LIKE ?)
             ORDER BY n.created_at DESC LIMIT ?`
          : `SELECT n.*, d.name as deck_name FROM notes n
             JOIN decks d ON n.deck_id = d.id
             WHERE d.user_id = ?
               AND (n.hanzi LIKE ? OR n.pinyin LIKE ? OR n.english LIKE ?)
             ORDER BY n.created_at DESC LIMIT ?`;

        const params = deck_id
          ? [userId, deck_id, like, like, like, cap]
          : [userId, like, like, like, cap];

        const results = await this.env.DB
          .prepare(sql)
          .bind(...params)
          .all<Note & { deck_name: string }>();

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({ query, count: results.results.length, notes: results.results }, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "batch_search_notes",
      "Check many candidate words against existing notes in a single call. Use this instead of calling search_notes once per word when deduplicating a whole homework list before adding notes — one round trip per candidate adds up fast on a 30-50 word list. Matches hanzi, pinyin, and english with substring matching, across all decks (or one deck). Words the user already has can go to bump_cards (first in today's study) or add_to_up_next (introduced next, in order) instead of becoming duplicates.",
      {
        queries: z.array(z.string()).min(1).max(100).describe("Words/phrases to check, one per candidate vocabulary item"),
        deck_id: z.string().optional().describe("Restrict the search to a single deck ID. If omitted, searches across all of the user's decks."),
        limit_per_query: z.number().optional().describe("Maximum matches returned per query (default 5) — kept small since this tool is for existence-checking, not full search"),
      },
      async ({ queries, deck_id, limit_per_query }) => {
        const cap = limit_per_query && limit_per_query > 0 ? limit_per_query : 5;

        const sql = deck_id
          ? `SELECT n.id, n.hanzi, n.pinyin, n.english, d.name as deck_name FROM notes n
             JOIN decks d ON n.deck_id = d.id
             WHERE d.user_id = ? AND n.deck_id = ?
               AND (n.hanzi LIKE ? OR n.pinyin LIKE ? OR n.english LIKE ?)
             ORDER BY n.created_at DESC LIMIT ?`
          : `SELECT n.id, n.hanzi, n.pinyin, n.english, d.name as deck_name FROM notes n
             JOIN decks d ON n.deck_id = d.id
             WHERE d.user_id = ?
               AND (n.hanzi LIKE ? OR n.pinyin LIKE ? OR n.english LIKE ?)
             ORDER BY n.created_at DESC LIMIT ?`;

        const results = await Promise.all(queries.map(async (query) => {
          const like = `%${query}%`;
          const params = deck_id
            ? [userId, deck_id, like, like, like, cap]
            : [userId, like, like, like, cap];

          const res = await this.env.DB
            .prepare(sql)
            .bind(...params)
            .all<Pick<Note, 'id' | 'hanzi' | 'pinyin' | 'english'> & { deck_name: string }>();

          return { query, count: res.results.length, matches: res.results };
        }));

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({ results }, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "move_notes",
      "Move one or more notes to a different deck. Cards keep all their SRS state, review history, and scheduling. Useful for reorganizing decks.",
      {
        note_ids: z.array(z.string()).min(1).describe("Array of note IDs to move"),
        target_deck_id: z.string().describe("The destination deck ID"),
      },
      async ({ note_ids, target_deck_id }) => guard(async () => {
        // Read-only pre-check so the summary can name the deck; the API 404s
        // when the target deck isn't the caller's.
        const targetDeck = await this.env.DB
          .prepare('SELECT id, name FROM decks WHERE id = ? AND user_id = ?')
          .bind(target_deck_id, userId)
          .first<{ id: string; name: string }>();

        if (!targetDeck) {
          return errorResult(`Target deck not found: ${target_deck_id}`);
        }

        // The API moves only notes the caller owns and bumps every affected
        // deck's timestamp so sync picks the move up.
        const result = await api.post<{ moved: number; note_ids: string[]; deck_id: string }>('/api/notes/move', {
          note_ids,
          deck_id: target_deck_id,
        });
        const movedIds = new Set(result.note_ids ?? []);
        const notMoved = note_ids.filter(id => !movedIds.has(id));

        const lines = [
          `Moved ${result.moved}/${note_ids.length} notes to "${targetDeck.name}" (${target_deck_id}).`,
          ...(notMoved.length > 0 ? [`Not moved ${notMoved.length} (not found, not yours, or already in the target deck): ${notMoved.join(', ')}`] : []),
        ];

        return textResult(lines.join('\n'));
      })
    );

    // ============ Card Configuration Tools ============

    this.server.tool(
      "get_note_cards",
      "Get all cards for a note with their current SRS state (ease factor, interval, queue, etc.)",
      { note_id: z.string().describe("The note ID") },
      async ({ note_id }) => {
        const note = await this.env.DB
          .prepare(`
            SELECT n.*, d.name as deck_name FROM notes n
            JOIN decks d ON n.deck_id = d.id
            WHERE n.id = ? AND d.user_id = ?
          `)
          .bind(note_id, userId)
          .first<Note & { deck_name: string }>();

        if (!note) {
          return {
            content: [{ type: "text" as const, text: `Note not found: ${note_id}` }],
            isError: true,
          };
        }

        const cards = await this.env.DB
          .prepare(`
            SELECT id, card_type, ease_factor, interval, repetitions, queue, learning_step, next_review_at, due_timestamp
            FROM cards WHERE note_id = ?
          `)
          .bind(note_id)
          .all();

        const queueNames: Record<number, string> = {
          0: 'new',
          1: 'learning',
          2: 'review',
          3: 'relearning',
        };

        const cardsWithLabels = cards.results.map((card: any) => ({
          ...card,
          queue_name: queueNames[card.queue] || 'unknown',
        }));

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({
              note: {
                id: note.id,
                hanzi: note.hanzi,
                pinyin: note.pinyin,
                english: note.english,
                sentence_clue: note.sentence_clue,
                sentence_clue_pinyin: note.sentence_clue_pinyin,
                sentence_clue_translation: note.sentence_clue_translation,
                sentence_clue_audio_url: note.sentence_clue_audio_url,
                deck_name: note.deck_name,
              },
              cards: cardsWithLabels,
            }, null, 2),
          }],
        };
      }
    );

    // set_card_familiarity / batch_set_familiarity: tools/study.ts (forget events only — card state
    // comes from review events).

    // ============ History Tools ============

    this.server.tool(
      "get_note_history",
      "Get review history for a note including all card types, ratings, and recordings",
      { note_id: z.string().describe("The note ID") },
      async ({ note_id }) => {
        const note = await this.env.DB
          .prepare(`
            SELECT n.* FROM notes n
            JOIN decks d ON n.deck_id = d.id
            WHERE n.id = ? AND d.user_id = ?
          `)
          .bind(note_id, userId)
          .first<Note>();

        if (!note) {
          return {
            content: [{ type: "text" as const, text: `Note not found: ${note_id}` }],
            isError: true,
          };
        }

        const reviews = await this.env.DB
          .prepare(`
            SELECT re.id, re.rating, re.time_spent_ms, re.user_answer, re.recording_url, re.reviewed_at, c.card_type
            FROM review_events re
            JOIN cards c ON re.card_id = c.id
            WHERE c.note_id = ?
            ORDER BY re.reviewed_at DESC
          `)
          .bind(note_id)
          .all<{
            id: string;
            rating: number;
            time_spent_ms: number | null;
            user_answer: string | null;
            recording_url: string | null;
            reviewed_at: string;
            card_type: string;
          }>();

        const ratingLabels = ['Again', 'Hard', 'Good', 'Easy'];
        const byCardType: Record<string, any[]> = {};

        for (const review of reviews.results) {
          if (!byCardType[review.card_type]) {
            byCardType[review.card_type] = [];
          }
          byCardType[review.card_type].push({
            reviewed_at: review.reviewed_at,
            rating: ratingLabels[review.rating] || review.rating,
            time_spent_ms: review.time_spent_ms,
            user_answer: review.user_answer,
            has_recording: !!review.recording_url,
          });
        }

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({
              note: { hanzi: note.hanzi, pinyin: note.pinyin, english: note.english, sentence_clue: note.sentence_clue, sentence_clue_pinyin: note.sentence_clue_pinyin, sentence_clue_translation: note.sentence_clue_translation, sentence_clue_audio_url: note.sentence_clue_audio_url },
              total_reviews: reviews.results.length,
              history_by_card_type: byCardType,
            }, null, 2),
          }],
        };
      }
    );

    // ============ Study Tools ============

    this.server.tool(
      "get_due_cards",
      "Get the cards of today's study session (all decks, or one deck's session), in session order: learning / review cards due by the end of the learner's study day plus the new cards today's daily budget allows — exactly what the app's Study button would show. due_today = that total, reviews_due = the reviews alone (no new cards).",
      {
        deck_id: z.string().optional().describe("One deck's session (optional; default: all decks)"),
        limit: z.number().optional().describe("Maximum number of cards (default 20, at most 200)"),
      },
      async ({ deck_id, limit = 20 }) => guard(async () => {
        const queue = await api.get<ApiStudyQueue>('/api/me/study-queue', { deck_id, limit: Math.max(1, Math.min(200, limit)) });
        const ids = (queue.cards ?? []).map((c) => c.id);
        // D1 allows at most 100 bound parameters a statement: look the cards up 90 at a time
        // (a limit of 200 used to answer "too many SQL variables").
        const rows: Array<Record<string, unknown> & { id: string }> = [];
        for (let i = 0; i < ids.length; i += 90) {
          const chunk = ids.slice(i, i + 90);
          const res = await this.env.DB
            .prepare(`
              SELECT c.id, c.card_type, c.queue, c.stability, c.interval, c.repetitions, c.next_review_at,
                     n.hanzi, n.pinyin, n.english, n.fun_facts, n.deck_id
              FROM cards c
              JOIN notes n ON c.note_id = n.id
              JOIN decks d ON n.deck_id = d.id
              WHERE d.user_id = ? AND c.id IN (${chunk.map(() => '?').join(',')})
            `)
            .bind(userId, ...chunk)
            .all<Record<string, unknown> & { id: string }>();
          rows.push(...(res.results ?? []));
        }
        const at = new Map(ids.map((id, i) => [id, i]));
        const queueNames = ['new', 'learning', 'review', 'relearning'];
        const cards = [...rows]
          .sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))
          .map((row) => ({
            card_id: row.id,
            card_type: row.card_type,
            state: queueNames[(row.queue as number) ?? 0] ?? 'new',
            hanzi: row.hanzi,
            pinyin: row.pinyin,
            english: row.english,
            fun_facts: row.fun_facts,
            stability: row.stability,
            interval: row.interval,
            repetitions: row.repetitions,
            next_review_at: row.next_review_at,
          }));

        return textResult(JSON.stringify({
          due_today: queue.due_today,
          reviews_due: queue.reviews_due,
          new_today: queue.new_today,
          new_cards_paused: queue.new_cards_paused,
          count: cards.length,
          cards,
        }, null, 2));
      })
    );

    this.server.tool(
      "get_overall_stats",
      "Get overall study statistics: total decks / cards, due_today (what the app's Home shows: reviews due + the new cards today's budget allows), reviews_due (learning + review cards due today, no new cards), cards studied today.",
      {},
      async () => guard(async () => {
        // The worker's one definition (GET /api/stats/overview → services/study-queue.ts).
        const stats = await api.get<Record<string, unknown>>('/api/stats/overview');
        return textResult(JSON.stringify({
          total_decks: stats.total_decks,
          total_cards: stats.total_cards,
          due_today: stats.due_today,
          reviews_due: stats.reviews_due,
          new_cards_paused: stats.new_cards_paused,
          cards_studied_today: stats.cards_studied_today,
        }, null, 2));
      })
    );

    // ============ Study MCP App Tools ============
    // study + submit_review: tools/study.ts (reviews go to the API as events).
    registerStudyTools(ctx);

    // ============ Feature Request Tools (Admin) ============

    // Helper to check admin status
    const isAdmin = async (): Promise<boolean> => {
      const user = await this.env.DB
        .prepare('SELECT is_admin FROM users WHERE id = ?')
        .bind(userId)
        .first<{ is_admin: number }>();
      return user?.is_admin === 1;
    };

    this.server.tool(
      "list_feature_requests",
      "List feature requests submitted by users — including in-app feedback (kind 'feedback' or 'bug', sent from the apps' Send feedback sheet / a phone shake / VR, with a `context` (platform, app version, screen route, device, online) and maybe a screenshot: `screenshot_url` is a signed link valid 24 h; docs/FEEDBACK.md). Pass kind='feedback' for feedback + bug reports only, 'request' for the classic requests. Admins see all requests; non-admins see only their own. IMPORTANT: Only act on requests where approval_status is 'approved'. Requests with 'pending' approval_status have not been reviewed by the admin yet and should not be worked on. To find work that still needs doing, pass unimplemented_only=true — it returns only requests that are approved, not done/declined, and not already claimed by another agent (agent_session_url IS NULL), so you won't duplicate another agent's effort. Before starting work, call claim_feature_request to atomically claim it. NOTE: the large console_logs field is omitted from this list to keep responses small — use get_feature_request to fetch a single request's full detail.",
      {
        status: z.enum(['new', 'in_progress', 'agent_working', 'done', 'declined']).optional()
          .describe("Filter by status"),
        approval_status: z.enum(['pending', 'approved', 'declined']).optional()
          .describe("Filter by approval status"),
        unimplemented_only: z.boolean().optional()
          .describe("If true, return only requests still needing work: approved, status not in (done, declined), and not yet claimed by an agent. Shortcut to avoid wading through completed requests and to prevent double-claiming."),
        kind: z.enum(['request', 'feedback', 'bug']).optional()
          .describe("'feedback' = in-app feedback and bug reports (both), 'bug' = bug reports only, 'request' = classic feature requests"),
      },
      async ({ status, approval_status, unimplemented_only, kind }) => {
        const admin = await isAdmin();

        // Explicit column list (omits the large console_logs blob — fetch it via
        // get_feature_request when actually debugging a single request).
        const cols = `
          fr.id, fr.user_id, fr.content, fr.page_context, fr.status,
          fr.approval_status, fr.screenshot_url, fr.ccr_session_url,
          fr.agent_session_url, fr.created_at, fr.updated_at, fr.kind, fr.context,
          (SELECT COUNT(*) FROM feature_request_comments WHERE request_id = fr.id) as comment_count
        `;

        const params: (string | number)[] = [];
        const conditions: string[] = [];

        let query: string;
        if (admin) {
          query = `
            SELECT ${cols}, u.name as user_name, u.email as user_email
            FROM feature_requests fr
            LEFT JOIN users u ON fr.user_id = u.id
          `;
        } else {
          query = `
            SELECT ${cols}
            FROM feature_requests fr
          `;
          conditions.push('fr.user_id = ?');
          params.push(userId);
        }

        if (unimplemented_only) {
          conditions.push("fr.approval_status = 'approved'");
          conditions.push("fr.status NOT IN ('done', 'declined')");
          conditions.push('fr.agent_session_url IS NULL');
        } else {
          if (approval_status) { conditions.push('fr.approval_status = ?'); params.push(approval_status); }
        }
        if (status) { conditions.push('fr.status = ?'); params.push(status); }
        const kindFilter = kindCondition(kind);
        if (kindFilter) { conditions.push(kindFilter.sql); params.push(...kindFilter.params); }

        if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
        query += ' ORDER BY fr.created_at DESC';

        const stmt = this.env.DB.prepare(query);
        const results = params.length > 0
          ? await stmt.bind(...params).all<Record<string, unknown>>()
          : await stmt.all<Record<string, unknown>>();
        // Feedback screenshots are private media: a signed link (24 h) instead of the bare path.
        const rows = await signMediaUrls(api, (results.results ?? []).map(shapeFeatureRequestForMcp));

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify(rows, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "get_feature_request",
      "Get a feature request with its comments. For in-app feedback (kind 'feedback' / 'bug') it carries the parsed `context` (platform, app version, screen route, device, online, recent app events), `context_line`, opt-in console logs, and `screenshot_url` = a signed link to the screenshot (24 h) — open it to see what the person saw. Admins can view any request; non-admins can only view their own.",
      {
        request_id: z.string().describe("The feature request ID"),
      },
      async ({ request_id }) => {
        const admin = await isAdmin();

        const request = await this.env.DB
          .prepare(`
            SELECT fr.*, u.name as user_name, u.email as user_email
            FROM feature_requests fr
            LEFT JOIN users u ON fr.user_id = u.id
            WHERE fr.id = ?
          `)
          .bind(request_id)
          .first();

        if (!request) {
          return { content: [{ type: "text" as const, text: "Feature request not found" }] };
        }

        if (!admin && (request as { user_id: string }).user_id !== userId) {
          return { content: [{ type: "text" as const, text: "Access denied" }] };
        }

        const comments = await this.env.DB
          .prepare('SELECT * FROM feature_request_comments WHERE request_id = ? ORDER BY created_at ASC')
          .bind(request_id)
          .all();

        const shaped = await signMediaUrls(api, { request: shapeFeatureRequestForMcp(request as Record<string, unknown>), comments: comments.results });

        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify(shaped, null, 2),
          }],
        };
      }
    );

    this.server.tool(
      "update_feature_request_status",
      "Update the status of a feature request. Admin only. Use 'agent_working' when you are about to start implementing a feature request — this signals to other agents that it is already being handled and prevents duplicate work. Set to 'done' when implementation is complete.",
      {
        request_id: z.string().describe("The feature request ID"),
        status: z.enum(['new', 'in_progress', 'agent_working', 'done', 'declined']).describe("The new status. Use 'agent_working' to claim a request before implementing it."),
      },
      async ({ request_id, status }) => {
        if (!await isAdmin()) {
          return { content: [{ type: "text" as const, text: "Admin access required" }] };
        }

        await this.env.DB
          .prepare("UPDATE feature_requests SET status = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(status, request_id)
          .run();

        return {
          content: [{
            type: "text" as const,
            text: `Feature request ${request_id} status updated to "${status}"`,
          }],
        };
      }
    );

    this.server.tool(
      "claim_feature_request",
      "Claim a feature request to signal that an agent is working on it. Call this BEFORE starting implementation to prevent other agents from working on the same request. Sets agent_session_url and changes status to 'in_progress'. Returns an error if already claimed by a different agent session.",
      {
        request_id: z.string().describe("The feature request ID to claim"),
        session_url: z.string().describe("The Claude Code session URL of the agent claiming this request (e.g. https://claude.ai/code/session_...)"),
      },
      async ({ request_id, session_url }) => {
        if (!await isAdmin()) {
          return { content: [{ type: "text" as const, text: "Admin access required" }] };
        }

        // Atomic claim: only succeeds if the request is currently unclaimed, or
        // already claimed by THIS same session (idempotent re-claim). Doing the
        // check and the write in a single conditional UPDATE closes the
        // race window where two agents could both read "unclaimed" and then
        // both write — i.e. it prevents double-claiming.
        const claim = await this.env.DB
          .prepare(`
            UPDATE feature_requests
            SET agent_session_url = ?, status = 'in_progress', updated_at = datetime('now')
            WHERE id = ? AND (agent_session_url IS NULL OR agent_session_url = ?)
          `)
          .bind(session_url, request_id, session_url)
          .run();

        if ((claim.meta?.changes ?? 0) > 0) {
          return {
            content: [{
              type: "text" as const,
              text: `Feature request ${request_id} claimed by session ${session_url} and status set to 'in_progress'.`,
            }],
          };
        }

        // Claim didn't take — determine why so the agent gets a clear message.
        const existing = await this.env.DB
          .prepare('SELECT id, agent_session_url FROM feature_requests WHERE id = ?')
          .bind(request_id)
          .first<{ id: string; agent_session_url: string | null }>();

        if (!existing) {
          return { content: [{ type: "text" as const, text: "Feature request not found" }] };
        }

        return {
          content: [{
            type: "text" as const,
            text: `Feature request already claimed by another agent session: ${existing.agent_session_url}. Choose a different feature request.`,
          }],
        };
      }
    );

    this.server.tool(
      "add_feature_request_comment",
      "Add a comment to a feature request. Admin only — users comment through the app UI.",
      {
        request_id: z.string().describe("The feature request ID"),
        content: z.string().describe("The comment text"),
        author_name: z.string().optional().describe("Author name (defaults to user's name)"),
      },
      async ({ request_id, content, author_name }) => {
        if (!await isAdmin()) {
          return { content: [{ type: "text" as const, text: "Admin access required" }] };
        }

        // Verify the request exists
        const request = await this.env.DB
          .prepare('SELECT id FROM feature_requests WHERE id = ?')
          .bind(request_id)
          .first();

        if (!request) {
          return { content: [{ type: "text" as const, text: "Feature request not found" }] };
        }

        const commentId = generateId();
        const name = author_name || this.props!.userName || 'Admin';

        await this.env.DB
          .prepare(`
            INSERT INTO feature_request_comments (id, request_id, author_name, author_type, content)
            VALUES (?, ?, ?, 'admin', ?)
          `)
          .bind(commentId, request_id, name, content)
          .run();

        return {
          content: [{
            type: "text" as const,
            text: `Comment added to feature request ${request_id}`,
          }],
        };
      }
    );

    // ============ Tutor tooling (src/tools/) ============
    // Students, their activity and what they find hard; readers, lessons and
    // decks for students; and the interactive tutor apps. All of it calls the
    // main API as this user, so ownership and tutor checks stay in one place.
    registerStudentTools(ctx);
    registerContentTools(ctx);
    registerFolderTools(ctx);
    registerCheckTools(ctx);
    registerHomeworkTools(ctx);
    registerHomeworkHubTools(ctx);
    registerTutorApps(ctx);
    // Admin: accounts, roles, access requests, deletion (the API answers 403 to non-admins).
    registerAdminTools(ctx);
    // Study-state debug reports from the web + Lab apps and their server-side diff.
    registerDebugTools(ctx);
    // Is a podcast's / Watch video's transcript timed right? (admin; docs/PODCASTS.md "Checking the timing").
    registerTranscriptTimingTools(ctx);
    // Calibrating the study tone check from native-like MiniMax clips (admin; docs/STUDY_SESSION.md "Tone check").
    registerToneCheckTools(ctx);
    registerRealVoicesTools(ctx);
    // Putting clause commas back into stored sentences + their new clips (admin; docs/AUDIO.md "Putting the commas back").
    registerSentenceCommaTools(ctx);
    // Usage analytics: who used which feature, timelines, errors, AI cost (admin only; docs/ANALYTICS.md).
    registerUsageTools(ctx);
    // The weekly health & security report on demand + the security log's rows (admin only; docs/ANALYTICS.md).
    registerSecurityTools(ctx);
    registerPictureHuntTools(ctx);
    registerIdiomTools(ctx);
    // 梗 Meme review (prototype): the monthly issue (read) + generate (admin).
    registerMemeReviewTools(ctx);
    // 🎬 Clips (experimental): import / list / read / generate short vertical learning clips (docs/CLIPS.md).
    registerClipTools(ctx);
    // Audio lessons: an agent-written listening lesson rendered to one audio file (docs/AUDIO_LESSONS.md).
    registerAudioLessonTools(ctx);
    // Feedback while listening: "Too hard" / back a section presses per lesson (docs/AUDIO_LESSONS.md).
    registerAudioLessonFeedbackTools(ctx);
    // Video lessons as recap material (get_lesson_for_recap) → compose_audio_lesson (docs/AUDIO_LESSONS.md "Composed lessons").
    registerLessonRecapTools(ctx);
    registerBumpTools(ctx);
    registerCardHoldTools(ctx);
    // The user's OWN chats with Claude (Ask Claude, Coach, role-plays…), read-only.
    registerMyClaudeChatTools(ctx);
    // 🎧 Tone ear: the user's OWN tone-listening answers, analysed (which tones / words they mishear; docs/TONES.md).
    registerToneEarTools(ctx);
    registerDailyPlanTools(ctx);
    registerContextSceneTools(ctx);
    // Self-set homework: the user's OWN lessons / readers / decks on their Home homework card (docs/HOMEWORK.md).
    registerSelfHomeworkTools(ctx);
    registerLessonCalendarTools(ctx);
    registerNoteImageTools(ctx);
    registerUpNextTools(ctx);
    registerPinyinScanTools(ctx);
    registerExplanationTools(ctx);
    registerPreparedActivityTools(ctx);
    registerMaterialTools(ctx);
  }
}

// The Spanish app's connector (西语口语, `/es/mcp`): its own agent class and tools (src/es-server.ts).
export { SpanishLearningMCP } from './es-server.js';

// OAuth (approval page → Google → existing accounts only) around the two MCP
// endpoints (src/oauth/, docs/MCP.md "Two connectors"): `/mcp` = the Chinese
// app's account, exactly as before; `/es/mcp` = the Spanish app's account.
// The provider is built per origin so its canonical resources are
// `<origin>/mcp` and `<origin>/es/mcp` in production and under `wrangler dev`.
type McpHandler = Parameters<typeof providerCache>[0]['zh'];
const oauthApp = createOAuthApp();
const providerFor = providerCache(
  {
    zh: ChineseLearningMCPv2.serve("/mcp") as unknown as McpHandler,
    es: SpanishLearningMCP.serve("/es/mcp", { binding: "MCP_ES_OBJECT" }) as unknown as McpHandler,
  },
  // Hono's fetch signature is narrower than ExportedHandler's; same contract at runtime.
  oauthApp as unknown as Parameters<typeof providerCache>[1],
);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return providerFor(request.url).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
