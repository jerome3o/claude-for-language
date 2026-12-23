/**
 * Audio lessons (worker routes/audio-lessons.ts, docs/AUDIO_LESSONS.md): an
 * agent writes a listening lesson and the app renders it to one audio file the
 * learner plays (offline, with chapters and a sleep timer) at /audio-lessons/<id>.
 * These tools start one through the API and read its status / transcript —
 * nothing here writes D1, and nothing is ever sent to a student: a tutor's
 * `for_relationship_id` is only a label on the tutor's own lesson.
 */
import { z } from 'zod';
import type { AudioLessonCompanion, AudioLessonDetail, AudioLessonSummary, PodcastFeedInfo } from '../../../shared/audio-lesson/types';
import { COMPOSED_SPEC_DOC } from '../../../shared/audio-lesson/composed-doc';
import { COMPOSED_LIMITS } from '../../../shared/audio-lesson/composed-limits';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';

export function trimLesson(l: AudioLessonSummary) {
  return {
    id: l.id,
    format: l.format,
    title: l.title,
    status: l.status,
    ...(l.status !== 'ready' && l.status !== 'failed' ? { progress: l.progress, clips_done: l.progress_done, clips_total: l.progress_total } : {}),
    ...(l.status === 'failed' ? { error: l.error } : {}),
    ...(l.duration_ms ? { minutes: Math.round((l.duration_ms / 60000) * 10) / 10 } : {}),
    word_count: l.word_count,
    created_at: l.created_at,
    ...(l.source_label ? { source: l.source_label } : {}),
    ...(l.say_count ? { say_turns: l.say_count } : {}),
    listen_path: `/audio-lessons/${l.id}`,
    ...(l.listened_at ? { listened_at: l.listened_at } : {}),
    ...(l.companion ? { companion: companionForChat(l.companion) } : {}),
  };
}

/** The companion mini lesson as a chat needs it. */
export function companionForChat(c: AudioLessonCompanion) {
  return {
    status: c.status,
    ...(c.lesson_id ? { lesson_id: c.lesson_id, lesson_path: `/lessons/${c.lesson_id}/play` } : {}),
    ...(c.title ? { title: c.title } : {}),
    ...(c.error ? { error: c.error } : {}),
    ...(c.started ? { started: true } : {}),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function lessonForChat(l: AudioLessonDetail, transcript: 'none' | 'chinese' | 'full') {
  return {
    ...trimLesson(l),
    input: l.input,
    words: l.words,
    chapters: l.chapters.map((c) => ({ title: c.title, at: `${Math.floor(c.start_ms / 60000)}:${String(Math.floor((c.start_ms % 60000) / 1000)).padStart(2, '0')}` })),
    ...(l.speakers.length ? { speakers: l.speakers } : {}),
    ...(transcript === 'none'
      ? {}
      : {
          transcript: l.transcript
            .filter((t) => transcript === 'full' || t.lang === 'zh')
            // A repeated line is said several times; list it once in a row.
            .filter((t, i, all) => i === 0 || all[i - 1].text !== t.text)
            // A lesson clip (real audio from the recorded lesson): "🎙 你在课上说的: …".
            .map((t) => {
              const text = t.label ? `🎙 ${t.label}: ${t.text}` : t.text;
              return t.english ? `${text} — ${t.english}` : text;
            }),
        }),
    // A composed lesson's say turns (the app's hands-free mode stops, listens and checks there).
    ...(l.say_points?.length
      ? {
          say_points: l.say_points.map((p) => ({
            at: `${Math.floor(p.at_ms / 60000)}:${String(Math.floor((p.at_ms % 60000) / 1000)).padStart(2, '0')}`,
            hanzi: p.hanzi,
            ...(p.english ? { english: p.english } : {}),
            check: p.check,
            times: p.times,
            max_tries: p.max_tries,
            // any_of: the accepted sentences; respond: the question, what a valid answer does, the examples.
            ...(p.answers?.length ? { answers: p.answers } : {}),
            ...(p.question ? { question: p.question } : {}),
            ...(p.expect ? { expect: p.expect } : {}),
            ...(p.examples?.length ? { examples: p.examples.map((e) => e.hanzi) } : {}),
            ...(p.must_use ? { must_use: p.must_use } : {}),
          })),
        }
      : {}),
    usage: l.usage,
    ...(l.notice ? { notice: l.notice } : {}),
    ...(l.for_relationship_id ? { for_relationship_id: l.for_relationship_id } : {}),
  };
}

export function feedForChat(feed: PodcastFeedInfo) {
  return {
    feed_url: feed.url,
    open_in_podcast_app: feed.podcast_url,
    open_in_apple_podcasts: feed.apple_url,
    last_fetched_by_a_podcast_app: feed.last_fetched_at,
    ...(feed.url
      ? { how_to: 'Copy feed_url into the podcast app ("Add podcast by URL"), or open open_in_podcast_app on the phone. Private: anyone with the link can listen. Settings → Listening & voices → Podcast feed shows it again, and Reset link replaces it.' }
      : { how_to: 'The link can no longer be shown: press Reset link in Settings → Listening & voices → Podcast feed to make a new one.' }),
  };
}

export function registerAudioLessonTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'create_audio_lesson',
    'Make an AUDIO LESSON for the signed-in user: every line is spoken by the TTS voices and the whole lesson becomes ONE audio file with chapters, played in the app (offline, sleep timer, soft music) at listen_path and in their podcast feed. Three formats — pick by what the user has / wants:\n' +
      '- "dialogue" (they want to PRACTISE A SITUATION, e.g. ordering noodles): an agent (Claude Opus) writes a short Chinese dialogue for the `description` (optionally built on a pasted `dialogue`) against their flashcards; ChinesePod-style — English host, the dialogue three times, line by line (each line three times, its English, the line once more; a little under natural speed), the new words and structures with each character\'s tone, related to words they know, a final replay. The learner\'s own part (traveller / customer) speaks in their profile voice gender when set. `target_minutes` 5–40.\n' +
      '- "sleep" (they have a Chinese TEXT and want to LEARN ITS NEW WORDS, slowly, to fall asleep to): finds the words in `text` they don\'t know and, for each, says it three times, each character\'s tone, what it MEANS in 5–8 very simple Chinese sentences, one English recap line, then three simple sentences, each ×3, its English, then ×2 more. `target_minutes` 5–40.\n' +
      '- "story" (they have a LONGER STORY OR CONVERSATION — a transcript, a dialogue with speaker labels like "A:" / "明慧：", an article — and want to LISTEN TO ALL OF IT AND REPEAT, background listening): `text` is split by the app into chunks of 1–2 sentences (headings become chapters; speaker labels pick two voices); each chunk is said three times slowly with pauses, then its English translation once, then twice more in Chinese. Nothing is taught or rewritten — Claude only translates faithfully. As long as the text (≈ 3.6 s of audio per character); at most 6,000 characters pasted and 90 minutes made (about 1,500 characters) — a longer text gets its first part and the reply says so (`notice`). No target_minutes.\n' +
      'Takes a few minutes to tens of minutes in the background (voices are rate-limited): poll get_audio_lesson. A tutor may pass for_relationship_id as a LABEL only — the lesson stays in the tutor\'s own account; nothing is sent to a student.',
    {
      format: z.enum(['dialogue', 'sleep', 'story']),
      description: z.string().max(1000).optional().describe('dialogue: the situation to practise, e.g. "ordering at a Lanzhou noodle shop".'),
      dialogue: z.string().max(4000).optional().describe('dialogue (optional): a dialogue to build the lesson on.'),
      text: z.string().max(20000).optional().describe('sleep: the raw Chinese text to learn new words from. story: the story / conversation to listen to (≤ 6,000 characters; keep speaker labels and headings as they are).'),
      title: z.string().max(120).optional(),
      target_minutes: z.number().int().min(5).max(40).optional().describe('dialogue / sleep: rough length (default 12 for dialogue, 20 for sleep). Ignored for story (its length follows the text).'),
      for_relationship_id: z.string().optional().describe('Tutor only: which student this is meant for — a label, nothing is sent.'),
    },
    async (args) =>
      guard(async () => {
        const res = await api.post<{ lesson: AudioLessonSummary; notice?: string; chunks?: number }>('/api/audio-lessons', args);
        return jsonResult({
          lesson: trimLesson(res.lesson),
          ...(res.chunks !== undefined ? { chunks: res.chunks } : {}),
          ...(res.notice ? { notice: res.notice } : {}),
          sent: false,
          note: 'Being made in the background — check get_audio_lesson in a few minutes. It is in the signed-in account only.',
        });
      }),
  );

  server.tool(
    'compose_audio_lesson',
    'Make a COMPOSED audio lesson for the signed-in user from your own plan of blocks — no model rewrites it: what you write is what the voices say. Use it to experiment with formats (e.g. a recap of a video lesson from get_lesson_for_recap: the conversation at a high level, then its words and structures, mostly Chinese with short English anchors and lots of repetition). ALWAYS dry-run first (dry_run defaults to true; nothing is stored): fix the problems, check the estimated length / chapters / transcript_preview, then call again with dry_run: false. Pass `source: { lesson_id }` (or call_id) when it recaps a video lesson — the app then shows "Recap of the 21 Nov lesson" under the title. Recorded in the background (a few minutes): poll get_audio_lesson. Stays in the signed-in account; nothing is sent to anyone.\n\n' +
      COMPOSED_SPEC_DOC,
    {
      plan: z
        .object({
          version: z.number().int().optional(),
          title: z.string().min(1).max(COMPOSED_LIMITS.maxTitleChars),
          speakers: z.record(z.string(), z.unknown()).optional(),
          english_voice: z.enum(['narrator', 'recap']).optional(),
          blocks: z.array(z.record(z.string(), z.unknown())).min(1).max(COMPOSED_LIMITS.maxBlocks),
        })
        .passthrough()
        .describe('The composed plan: { version: 1, title, speakers?, english_voice?, blocks: [...] } — see the block reference above.'),
      title: z.string().max(COMPOSED_LIMITS.maxTitleChars).optional().describe("Overrides the plan's title."),
      dry_run: z.boolean().optional().describe('Default true: only check and preview (nothing is stored or recorded). false = make it.'),
      source: z
        .object({ lesson_id: z.string().optional(), call_id: z.string().optional(), label: z.string().max(80).optional() })
        .optional()
        .describe("What it recaps: a video lesson of the user's (lesson_id / call_id from list_my_lessons or get_lesson_for_recap); label overrides \"Recap of the 21 Nov lesson\"."),
    },
    async ({ plan, title, dry_run, source }) =>
      guard(async () => {
        const body = { plan, ...(title ? { title } : {}), ...(source ? { source } : {}) };
        if (dry_run !== false) {
          const preview = await api.post<Record<string, unknown> & { problems: string[] }>('/api/audio-lessons/composed/preview', body);
          return jsonResult({
            ...preview,
            next: preview.problems.length ? 'Fix the problems and dry-run again.' : 'Looks makeable. Call compose_audio_lesson again with dry_run: false to record it.',
            sent: false,
          });
        }
        const res = await api.post<{ lesson: AudioLessonSummary; estimate_minutes: number; chapters: unknown[]; clips: number; pinyin_fixes?: unknown[] }>(
          '/api/audio-lessons',
          { format: 'composed', ...body },
        );
        return jsonResult({
          lesson: trimLesson(res.lesson),
          estimate_minutes: res.estimate_minutes,
          chapters: res.chapters,
          clips: res.clips,
          ...(res.pinyin_fixes ? { pinyin_fixes: res.pinyin_fixes } : {}),
          sent: false,
          note: 'Being recorded in the background — check get_audio_lesson in a few minutes. It is in the signed-in account only.',
        });
      }),
  );

  server.tool(
    'get_audio_lesson',
    "One audio lesson: status (queued / writing / speaking with clips made so far / rendering / ready / failed + error), length, the words it teaches, chapters with their start times, and the transcript (`transcript`: none, chinese (default) or full with the English host's lines), plus usage (Claude tokens + estimated cost, TTS characters, which voice providers).",
    {
      id: z.string(),
      transcript: z.enum(['none', 'chinese', 'full']).optional(),
    },
    async ({ id, transcript }) =>
      guard(async () => {
        const { lesson } = await api.get<{ lesson: AudioLessonDetail }>(`/api/audio-lessons/${encodeURIComponent(id)}`);
        return jsonResult({ lesson: lessonForChat(lesson, transcript ?? 'chinese') });
      }),
  );

  server.tool(
    'create_companion_lesson',
    "Write the COMPANION MINI LESSON of one of the signed-in user's READY audio lessons: Claude writes a ~10–15 minute mini lesson that drills the podcast's own characters, sentences and meanings (a note per new word with each character's tone and meaning, match / listen_choice / choice on the words and tones, scramble / translate / dictation / speak on the dialogue's lines, the dialogue replayed as a conversation exercise with comprehension questions). It is created LOCKED: with unlock \"audio\" (default) it unlocks by itself when the user has listened to the podcast (≥ 85 % or its final chapter) — or with \"✓ I've listened — unlock\" on the Mini lessons page; with unlock \"manual\" it waits for \"✓ Done — unlock\" next to `prompt` (default \"Listen to “<title>”\"). Once unlocked it is offered today, on top of the daily new-lesson place. Titled \"<podcast title> — mini lesson\". One companion per audio lesson: asking again REPLACES its content while nobody has started it (a started one is kept, `started: true`). Takes about 1–3 minutes; this tool waits up to ~50 s, then returns status \"generating\" — check get_audio_lesson (its `companion`) or list_audio_lessons. Stays in the signed-in account; nothing is sent to anyone.",
    {
      audio_lesson_id: z.string().describe('The audio lesson (from list_audio_lessons); it must be ready.'),
      unlock: z.enum(['audio', 'manual']).optional().describe('"audio" (default): unlocks when the podcast has been listened to. "manual": unlocks when the user taps Done next to `prompt`.'),
      prompt: z.string().max(200).optional().describe('unlock "manual" only: what the user does to unlock it, e.g. "Go to a restaurant and order 打包".'),
    },
    async ({ audio_lesson_id, unlock, prompt }) =>
      guard(async () => {
        const path = `/api/audio-lessons/${encodeURIComponent(audio_lesson_id)}`;
        const res = await api.post<{ companion: AudioLessonCompanion | null; existing: boolean; started: boolean }>(`${path}/companion-lesson`, {
          ...(unlock ? { unlock } : {}),
          ...(prompt ? { prompt } : {}),
        });
        let companion = res.companion;
        if (!res.started) {
          for (let i = 0; i < 10 && companion?.status === 'generating'; i++) {
            await sleep(5000);
            companion = (await api.get<{ lesson: AudioLessonDetail }>(path)).lesson.companion ?? null;
          }
        }
        return jsonResult({
          audio_lesson_id,
          companion: companion ? companionForChat(companion) : null,
          ...(res.started ? { note: 'Its companion was already started, so it was kept as it is.' } : {}),
          ...(companion?.status === 'generating' ? { note: 'Still being written — check get_audio_lesson in a minute or two.' } : {}),
          sent: false,
        });
      }),
  );

  server.tool(
    'get_audio_lesson_feed',
    "The signed-in user's PRIVATE podcast feed of their audio lessons: an RSS link to paste into any podcast app (AntennaPod, Pocket Casts: \"Add podcast by URL\"; Apple Podcasts: \"Follow a show by URL\") — every ready lesson arrives as an episode with chapters. Made on first use. The link is the only credential: give it to the user only, never post it anywhere else. To make a new one (the old one stops working), the user presses Reset link in Settings → Listening & voices → Podcast feed.",
    {},
    async () =>
      guard(async () => {
        const { feed } = await api.get<{ feed: PodcastFeedInfo }>('/api/me/podcast-feed');
        return jsonResult(feedForChat(feed));
      }),
  );

  server.tool(
    'list_audio_lessons',
    "The signed-in user's audio lessons, newest first: format, title, status (with progress while being made), minutes, word count and listen_path.",
    {},
    async () =>
      guard(async () => {
        const { lessons } = await api.get<{ lessons: AudioLessonSummary[] }>('/api/audio-lessons');
        return jsonResult({ lessons: lessons.map(trimLesson) });
      }),
  );
}
