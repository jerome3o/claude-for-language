/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"; shared/study/youSaidEnglish.ts): the natural
 * English of EXACTLY what was heard in a spoken take, plus one short "could also mean …" only when the Chinese is
 * genuinely ambiguous — so the learner sees the meaning he actually got across.
 *
 * Nothing else judges the sentence with a model here (the "Good sentence" verdict is Jev's instant read, which has no
 * translation), so this is its own small call: the small model through `structuredCall` (forced tool, thinking off,
 * validated, retried; the last attempt on the next model), cached for everyone in `lesson_answer_checks` by SHA-256 of
 * the text — the app asks in the background as soon as the take is transcribed, so a tap is instant.
 *
 * E2E_TEST_MODE: `fakeYouSaidEnglish` (checked FIRST, hermetic).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { parseYouSaidEnglish, youSaidEnglishText, type YouSaidEnglish } from '@shared/study/youSaidEnglish';
import { structuredCall } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';

/** Bump to ignore every cached translation (a prompt change). */
export const YOU_SAID_EN_VERSION = 1;

export const YOU_SAID_EN_SYSTEM = `A learner of Chinese said something aloud and speech recognition wrote down what was heard. Translate EXACTLY what was heard into natural English, so the learner can check what meaning they actually got across.
- Do not correct, improve or guess what they meant: a wrong word is translated as that wrong word; a part that makes no sense is translated as literally as it can be.
- "translation": ONE natural English line, nothing else — no notes, no pinyin, no quotes.
- "alternative": only when the Chinese genuinely allows another plausible reading (a pronoun, the time, a word with two meanings), that other reading as one short English line. Otherwise an empty string. Most sentences have none.
Use the tool.`;

const TOOL = {
  name: 'give_translation',
  description: 'Return the English of what was said.',
  input_schema: {
    type: 'object' as const,
    properties: {
      translation: { type: 'string', description: 'The natural English of exactly what was said, one line.' },
      alternative: { type: 'string', description: 'Another plausible reading, only when genuinely ambiguous; else "".' },
    },
    required: ['translation', 'alternative'],
  },
};

/** E2E_TEST_MODE / unit tests: a deterministic translation (the E2E sentences, else a marked echo). */
const FAKE: Record<string, YouSaidEnglish> = {
  '我今天下午要去银行取钱。': { translation: 'I’m going to the bank this afternoon to take out money.', alternative: null },
  '这是我的身份。': { translation: 'This is my identity.', alternative: 'This is my status.' },
  '我每天都去银行。': { translation: 'I go to the bank every day.', alternative: null },
};

export function fakeYouSaidEnglish(text: string): YouSaidEnglish {
  // A spoken take arrives tidied (its final 。 dropped): the same sentence either way.
  const key = text.replace(/[。！？.!?]+$/u, '');
  return FAKE[`${key}。`] ?? { translation: `(English of “${text}”)`, alternative: null };
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function youSaidEnglishCacheText(text: string): string {
  return `you_said_en:v${YOU_SAID_EN_VERSION}:${text}`;
}

export interface YouSaidEnglishDeps {
  apiKey: string;
  fake?: boolean;
  client?: Pick<Anthropic, 'messages'>;
  sleep?: (ms: number) => Promise<void>;
}

/** The cached translation of `text` (already `youSaidEnglishText`), or null. Never throws. */
export async function cachedYouSaidEnglish(db: D1Database | null | undefined, text: string): Promise<YouSaidEnglish | null> {
  if (!db) return null;
  try {
    const hash = await sha256(youSaidEnglishCacheText(text));
    const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?').bind(hash, YOU_SAID_EN_VERSION).first<{ check_json: string }>();
    return row ? parseYouSaidEnglish(JSON.parse(row.check_json)) : null;
  } catch (error) {
    console.warn('[you-said-en] cache read failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

/** Ask the model (no cache read — the route reads it first, before the rate cap); the answer is cached. */
export async function translateYouSaid(
  db: D1Database | null | undefined,
  text: string,
  deps: YouSaidEnglishDeps,
): Promise<YouSaidEnglish> {
  if (deps.fake) return fakeYouSaidEnglish(text);
  const out = await structuredCall({
    apiKey: deps.apiKey,
    model: HAIKU_MODEL,
    fallbackModel: SONNET_MODEL,
    system: YOU_SAID_EN_SYSTEM,
    user: `What was heard:\n${text}`,
    tool: TOOL,
    maxTokens: 300,
    attempts: 2,
    timeoutMs: 15_000,
    cacheSystem: true,
    validate: (raw) => {
      const r = parseYouSaidEnglish(raw);
      if (!r) throw new Error('Empty translation');
      return r;
    },
    client: deps.client,
    sleep: deps.sleep,
  });
  if (db) {
    try {
      const hash = await sha256(youSaidEnglishCacheText(text));
      await db.prepare(
        'INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(hash, YOU_SAID_EN_VERSION, 'you_said_en', out.alternative ? 'ambiguous' : 'clear', JSON.stringify(out), new Date().toISOString()).run();
    } catch (error) {
      console.warn('[you-said-en] cache write failed:', error instanceof Error ? error.message : error);
    }
  }
  return out;
}

/** The request body → the text to translate, or the problem. */
export function pickYouSaidText(body: unknown): { text: string } | { problem: string } {
  const raw = body && typeof body === 'object' ? (body as { text?: unknown }).text : undefined;
  if (typeof raw !== 'string') return { problem: 'text must be a string' };
  const text = youSaidEnglishText(raw);
  if (!/\p{Script=Han}/u.test(text)) return { problem: 'text must contain Chinese' };
  return { text };
}
