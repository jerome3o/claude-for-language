/**
 * ⚡ Quick check's help (docs/CHAT.md "⚡ Quick check (beta)"; rules in shared/coach/quick.ts): for ONE attempt that Jev
 * read as "Not quite yet", one small Claude call writes everything the screen may reveal on demand —
 *   - `explanation`: 1–3 lines, what is off and why (✨ Explain);
 *   - `hints`: three levels — WHERE it is off · WHAT KIND of fix · the fixed FRAGMENT (💡 Hint, one per tap);
 *   - `corrected` + pinyin: the whole sentence put right (Show the answer);
 *   - `translation`: what HIS sentence says in natural English (the quiet line under ✓ Natural — a pass asks for this
 *     help at once, no pills, the same request "Explain anyway" makes);
 *   - `literal_reading` + `literal_why`: on a not-quite attempt whose mistake changes the meaning, what it literally
 *     reads as and why (shown with the first 💡 hint of that attempt; null for a tone / character / particle slip).
 * The issue pills he was shown (and the rubric's flags) are in the prompt, so the help talks about the same thing — or
 * says plainly when there is nothing to change after all (`ok`).
 *
 * Haiku via `structuredCall` (forced tool, thinking off, Sonnet as the last attempt), cached for everyone in
 * `lesson_answer_checks` by (version, sentence, meaning, pills shown) — a retry with the same text costs nothing.
 * E2E_TEST_MODE → `fakeQuickHelp` FIRST. Cost guard group `ai` (`/api/coach/…`).
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { QuickHelp } from '@shared/coach/quick';
import { SENTENCE_TRANSCRIPT_RULES, withoutPunctuation } from '@shared/lesson/sentenceCheck';
import { scrubSpokenTranscript } from '@shared/cards/answer';
import { structuredCall } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import { appPinyinFull } from './answer-check';
import type { PinyinReadingSources } from './pinyin-check';

/** v2 = the translation + the literal reading (older cached help has neither: asked again). */
export const QUICK_HELP_VERSION = 2;
export const QUICK_HELP_CACHE_TYPE = 'quick_help';
export const QUICK_HELP_LIMITS = { text: 300, meaning: 200, pills: 6, pill: 40 } as const;

export interface QuickHelpInput {
  text: string;
  /** The English he meant (optional). */
  meaning?: string;
  /** The pills he was shown (labels, e.g. "Word order?", "Meaning off"). */
  pills?: string[];
  input?: 'spoken' | 'typed';
}

const cps = (s: string) => Array.from(s);
const str = (v: unknown, max: number) => (typeof v === 'string' ? cps(v.trim()).slice(0, max).join('') : '');

export function pickQuickHelpInput(raw: unknown): { input: QuickHelpInput } | { problems: string[] } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const L = QUICK_HELP_LIMITS;
  const text = str(b.text, L.text);
  const problems: string[] = [];
  if (!text) problems.push('text is required');
  else if (!/\p{Script=Han}/u.test(text)) problems.push('text has no Chinese');
  if (problems.length) return { problems };
  const meaning = str(b.meaning, L.meaning);
  const pills = Array.isArray(b.pills) ? b.pills.filter((p): p is string => typeof p === 'string' && !!p.trim()).map((p) => str(p, L.pill)).slice(0, L.pills) : [];
  const input = b.input === 'spoken' || b.input === 'typed' ? b.input : undefined;
  return { input: { text, ...(meaning ? { meaning } : {}), ...(pills.length ? { pills } : {}), ...(input ? { input } : {}) } };
}

export const QUICK_HELP_SYSTEM = [
  'You coach a learner of Mandarin Chinese who is trying to say a sentence right BY THEMSELVES. They will see your help one piece at a time, only when they ask, so each piece must not give away more than its level.',
  'Write, in English (Chinese only for the words you point at):',
  '- explanation: 1–3 short lines — what is off in THEIR sentence and why. Do NOT write the corrected sentence here.',
  '- hint_where: WHERE it is off, without saying how to fix it ("Look at where 先 is", "Check the word after 一").',
  '- hint_what: WHAT KIND of fix, without writing the fix ("先 is an adverb — it goes before the verb").',
  '- hint_fragment: the fixed FRAGMENT only — a few characters around the change ("…先吃饭…"), not the whole sentence.',
  '- corrected: the whole sentence put right with the SMALLEST change that makes it natural; keep their words and meaning.',
  '- ok: true only when nothing needs changing (then say so briefly in explanation, the hints say it is fine, corrected = their sentence).',
  '- translation: what THEIR sentence says, in natural English, as written (never what it should say). One sentence, no quotes.',
  '- literal_reading: ONLY when the mistake changes what the sentence says (a wrong word, the wrong order, a different meaning): what THEIR sentence literally says in English, the way a Chinese reader would take it ("Lately I caught sight of a lot of YouTube videos."). Empty string when ok, when it still means what they meant, or for a tone / wrong-character slip or a missing / extra small word (了, 的, 吗, a measure word). No quotes.',
  '- literal_why: one short line — which word or order makes it read that way ("看到 means \'caught sight of\', not watching on purpose"). Empty with literal_reading. Never the corrected sentence, never the fix.',
  'An instant check showed them some pills (its guesses about the kind of problem). Talk about what is really wrong; if a pill is wrong, simply don\'t follow it.',
  'When they gave the English they meant, the sentence should say that.',
  ...SENTENCE_TRANSCRIPT_RULES,
].join('\n');

export const QUICK_HELP_TOOL = {
  name: 'quick_help',
  description: 'The explanation, three hint levels and the corrected sentence for the learner\'s attempt.',
  input_schema: {
    type: 'object' as const,
    properties: {
      ok: { type: 'boolean' },
      explanation: { type: 'string', description: '1–3 short lines; never the corrected sentence.' },
      hint_where: { type: 'string' },
      hint_what: { type: 'string' },
      hint_fragment: { type: 'string', description: 'A few characters around the change, not the whole sentence.' },
      corrected: { type: 'string', description: 'The whole corrected sentence in Chinese characters.' },
      translation: { type: 'string', description: 'What THEIR sentence says, in natural English.' },
      literal_reading: { type: 'string', description: 'What their sentence literally says when the mistake changes the meaning; empty otherwise.' },
      literal_why: { type: 'string', description: 'One short line: why it reads that way; empty with literal_reading. Never the fix.' },
    },
    required: ['ok', 'explanation', 'hint_where', 'hint_what', 'hint_fragment', 'corrected', 'translation', 'literal_reading', 'literal_why'],
  },
};

export function quickHelpUserTurn(input: QuickHelpInput): string {
  return [
    input.meaning ? `What the learner meant (English): ${input.meaning}` : null,
    `The learner's sentence${input.input === 'spoken' ? ' (SPOKEN — a speech-recognition transcript)' : ''}: ${input.text}`,
    input.pills?.length ? `The instant check's pills: ${input.pills.join(' · ')}` : 'The instant check showed no specific pill.',
  ].filter(Boolean).join('\n');
}

const line = (v: unknown, max: number) => (typeof v === 'string' ? cps(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '');
/** Letters and digits only: "does this line contain the corrected sentence?" */
const letters = (s: string) => cps(s).filter((c) => /^[\p{L}\p{N}]$/u.test(c)).join('');

/** The tool's answer → QuickHelp (throws on a shape the screen can't use: it is retried). */
export function normalizeQuickHelp(raw: unknown, input: QuickHelpInput): Omit<QuickHelp, 'corrected_pinyin'> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ok = r.ok === true;
  const explanation = typeof r.explanation === 'string' ? r.explanation.trim().split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 3).join('\n').slice(0, 400) : '';
  const hints: [string, string, string] = [line(r.hint_where, 160), line(r.hint_what, 200), line(r.hint_fragment, 80)];
  const corrected = line(r.corrected, 300) || input.text;
  if (!explanation) throw new Error('explanation is empty');
  if (!ok && hints.some((h) => !h)) throw new Error('every hint level is required');
  if (!/\p{Script=Han}/u.test(corrected)) throw new Error('corrected has no Chinese');
  // The explanation must not give the answer away (the learner reveals it last).
  if (!ok && corrected.length >= 4 && withoutPunctuation(explanation).includes(withoutPunctuation(corrected))) throw new Error('explanation gives away the corrected sentence');
  const translation = line(r.translation, 240);
  // The literal reading: both lines or neither, never on ok, never containing the answer (dropped, not repaired — the
  // hint is still fine without it).
  let literal_reading: string | null = ok ? null : line(r.literal_reading, 240) || null;
  let literal_why: string | null = literal_reading ? line(r.literal_why, 200) || null : null;
  const answer = letters(corrected);
  if (!literal_why || (answer.length >= 4 && (letters(literal_reading ?? '').includes(answer) || letters(literal_why).includes(answer)))) {
    literal_reading = null;
    literal_why = null;
  }
  return {
    ok, explanation, hints: ok ? [hints[0] || 'Nothing to fix — it reads well.', hints[1] || 'Nothing to fix.', hints[2] || input.text] : hints, corrected,
    translation, literal_reading, literal_why,
  };
}

export function quickHelpCacheText(input: QuickHelpInput): string {
  return 'quick_help:' + JSON.stringify([withoutPunctuation(scrubSpokenTranscript(input.text)), input.meaning ?? '', [...(input.pills ?? [])].sort()]);
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** E2E_TEST_MODE: the English of the specs' sentences (anything else gets a generic line). */
const FAKE_TRANSLATIONS: Record<string, string> = {
  我先吃了饭: 'I ate first.',
  我最近看了很多YouTube视频: 'I\'ve been watching a lot of YouTube videos lately.',
  我最近看到了很多YouTube视频: 'Lately I\'ve caught sight of a lot of YouTube videos.',
};

/**
 * E2E_TEST_MODE stand-in: the 先 sentence of the Quick check spec (我吃了饭先) gets its three levels (a word-order slip
 * that keeps the meaning: no literal reading); a sentence with 看到 (我最近看到了很多YouTube视频) is a word that changes the
 * meaning → the literal reading; anything else is a generic help (or ok when no pill was shown), with a translation.
 */
export function fakeQuickHelp(input: QuickHelpInput): QuickHelp {
  const key = withoutPunctuation(scrubSpokenTranscript(input.text));
  const translation = FAKE_TRANSLATIONS[key] ?? 'This is what your sentence says.';
  if (input.text.includes('看到')) {
    return {
      ok: false,
      explanation: '看到 is "to catch sight of" — the result of looking, not watching something on purpose.',
      hints: ['Look at the verb.', 'You want the verb for watching on purpose, not for spotting.', '…看了…'],
      corrected: '我最近看了很多YouTube视频。',
      corrected_pinyin: 'Wǒ zuìjìn kàn le hěn duō YouTube shìpín.',
      translation,
      literal_reading: 'Lately I\'ve caught sight of a lot of YouTube videos.',
      literal_why: '看到 means ‘caught sight of’, so it sounds like you spotted them, not watched them.',
    };
  }
  if (input.text.includes('先')) {
    return {
      ok: false,
      explanation: '先 ("first") is an adverb, and adverbs go before the verb in Chinese.\nAt the end of the sentence it sounds like English word order.',
      hints: ['Look at where 先 is.', '先 is an adverb — it goes before the verb.', '…先吃…'],
      corrected: '我先吃了饭。',
      corrected_pinyin: 'Wǒ xiān chī le fàn.',
      translation,
      literal_reading: null,
      literal_why: null,
    };
  }
  const ok = !input.pills?.length;
  return {
    ok,
    explanation: ok ? 'It reads naturally — nothing to change.' : 'One part of the sentence doesn\'t read naturally yet.',
    hints: ok ? ['Nothing to fix — it reads well.', 'Nothing to fix.', input.text] : ['Look at the middle of the sentence.', 'Try a more common word order.', '…'],
    corrected: input.text,
    corrected_pinyin: '',
    translation,
    literal_reading: null,
    literal_why: null,
  };
}

export interface QuickHelpDeps {
  apiKey: string;
  fake?: boolean;
  client?: Pick<Anthropic, 'messages'>;
  pinyin?: PinyinReadingSources;
}

export async function quickHelp(db: D1Database | null | undefined, input: QuickHelpInput, deps: QuickHelpDeps): Promise<{ help: QuickHelp; cached: boolean }> {
  if (deps.fake) return { help: fakeQuickHelp(input), cached: false };
  const hash = await sha256(quickHelpCacheText(input));
  if (db) {
    try {
      const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?').bind(hash, QUICK_HELP_VERSION).first<{ check_json: string }>();
      if (row) return { help: JSON.parse(row.check_json) as QuickHelp, cached: true };
    } catch (error) {
      console.warn('[quick-help] cache read failed:', error instanceof Error ? error.message : error);
    }
  }
  const out = await structuredCall({
    apiKey: deps.apiKey,
    model: HAIKU_MODEL,
    fallbackModel: SONNET_MODEL,
    system: QUICK_HELP_SYSTEM,
    user: quickHelpUserTurn(input),
    tool: QUICK_HELP_TOOL,
    maxTokens: 800,
    attempts: 3,
    timeoutMs: 20_000,
    validate: (raw) => normalizeQuickHelp(raw, input),
    repair: (error) => `That answer could not be used: ${error instanceof Error ? error.message : 'bad shape'}. Answer again with the tool.`,
    client: deps.client,
  });
  const help: QuickHelp = { ...out, corrected_pinyin: await appPinyinFull(out.corrected, deps.pinyin).catch(() => '') };
  if (db) {
    try {
      await db.prepare(
        'INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(hash, QUICK_HELP_VERSION, QUICK_HELP_CACHE_TYPE, help.ok ? 'ok' : 'help', JSON.stringify(help), new Date().toISOString()).run();
    } catch (error) {
      console.warn('[quick-help] cache write failed:', error instanceof Error ? error.message : error);
    }
  }
  return { help, cached: false };
}
