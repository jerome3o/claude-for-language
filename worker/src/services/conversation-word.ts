/**
 * 💬 Conversation helper — finding the word he is looking for (docs/CONVERSATION_HELPER.md "Finding the word").
 *
 * - `searchingCheck` — ONE Jev question about his last few lines ("is he searching for a word he doesn't know in
 *   Chinese?", rubric `searchingQuestion`), through `askJev` only (hard timeout, never throws). A ROUTER: the
 *   device's `routeSearching` (shared/conversation/searching.ts) decides what the answer does. Unvalidated —
 *   docs/INSTANT_FEEDBACK.md. E2E_TEST_MODE → `fakeSearching` FIRST.
 * - `findWord` — the word: an explicit ask ("how do you say rocket", "报销是什么意思") or a Jev-routed search.
 *   The dictionary first (a Chinese word asked about = its own record; an English word with a CLEAR hit in the
 *   English index = that word, no model), else ONE small model call (`structuredCall`, the fast model, thinking
 *   off, forced `word` tool) with the last ~30 s of transcript → { hanzi, pinyin, english, confidence }. The
 *   model's hanzi is checked against the dictionary, whose pinyin wins; a word the dictionary doesn't have needs
 *   a higher confidence. E2E_TEST_MODE → `fakeFindWord` FIRST.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { pinyin as toPinyin } from 'pinyin-pro';
import { applyYiBuToneChanges } from '@shared/pinyin/toneChange';
import { isHanCodePoint } from '@shared/progress/known';
import {
  FIND_WORD_MIN_CONFIDENCE,
  FIND_WORD_MIN_CONFIDENCE_SEARCHING,
  type FindWordKind,
  type JevSearchingChoice,
} from '@shared/conversation';
import { askJev, type JevDeps } from './jev/client';
import { readSearching, searchingQuestion, SEARCHING_QUESTION_ID } from './jev/rubric';
import { getCharRecord, getWordRecords, lookupEnglish, type ShardLoader } from './char-dict';
import { STRUGGLE_MODEL } from './conversation-help';
import { structuredCall } from './structured-call';

type Role = 'me' | 'them' | 'unknown';
export interface WordLine {
  role: Role;
  text: string;
}

export interface SearchingRequest {
  lines: WordLine[];
}

export interface FindWordRequest {
  trigger: { kind: FindWordKind; target: string | null };
  lines: WordLine[];
}

export interface SearchingAnswer {
  /** Jev's answer; null = no answer (no key: `unavailable`, Jev failed / timed out: `failed`). */
  outcome: JevSearchingChoice | null;
  p_yes: number;
  ms: number;
  reason?: 'unavailable' | 'failed';
  fake?: boolean;
}

export interface FindWordAnswer {
  found: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  confidence: number;
  source: 'dictionary' | 'model' | 'none';
  fake?: boolean;
}

const KINDS: readonly FindWordKind[] = ['how_say', 'what_means', 'searching'];
const NOT_FOUND: FindWordAnswer = { found: false, hanzi: '', pinyin: '', english: '', confidence: 0, source: 'none' };

function readLines(raw: unknown, max: number): WordLine[] | string {
  if (!Array.isArray(raw)) return 'lines must be a list';
  const lines = raw
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .map((l) => ({
      role: (l.role === 'me' || l.role === 'them' ? l.role : 'unknown') as Role,
      text: typeof l.text === 'string' ? l.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '',
    }))
    .filter((l) => l.text)
    .slice(-max);
  if (lines.length === 0) return 'Send the last lines of the conversation';
  return lines;
}

/** A request body → the Jev check's input; a string = the 400 reason. */
export function parseSearchingRequest(body: unknown): SearchingRequest | string {
  if (!body || typeof body !== 'object') return 'A JSON body is required';
  const lines = readLines((body as Record<string, unknown>).lines, 6);
  return typeof lines === 'string' ? lines : { lines };
}

/** A request body → the word search's input; a string = the 400 reason. */
export function parseFindWordRequest(body: unknown): FindWordRequest | string {
  if (!body || typeof body !== 'object') return 'A JSON body is required';
  const b = body as Record<string, unknown>;
  const t = (b.trigger ?? {}) as Record<string, unknown>;
  const kind = KINDS.includes(t.kind as FindWordKind) ? (t.kind as FindWordKind) : null;
  if (!kind) return 'trigger.kind must be how_say, what_means or searching';
  const target = typeof t.target === 'string' && t.target.trim() ? t.target.replace(/\s+/g, ' ').trim().slice(0, 40) : null;
  if (kind !== 'searching' && !target) return 'trigger.target is required';
  const lines = readLines(b.lines, 12);
  if (typeof lines === 'string') return lines;
  return { trigger: { kind, target }, lines };
}

const who = (r: Role) => (r === 'me' ? 'Me' : r === 'them' ? 'Them' : 'Someone');

/** The state Jev judges: the last lines, oldest first. */
export function searchingState(req: SearchingRequest): string {
  return `Transcript (oldest first):\n${req.lines.map((l) => `${who(l.role)}: ${l.text}`).join('\n')}`;
}

const FAKE_WORDS: Record<string, [string, string, string]> = {
  rocket: ['火箭', 'huǒjiàn', 'rocket'],
  receipt: ['发票', 'fāpiào', 'receipt (invoice)'],
  apple: ['苹果', 'píngguǒ', 'apple'],
  tired: ['累', 'lèi', 'tired'],
};

const hasLatin = (s: string) => /[a-z]/i.test(s);
const lastMine = (lines: readonly WordLine[]) => [...lines].reverse().find((l) => l.role !== 'them')?.text ?? '';

/**
 * E2E stand-in for Jev: his last line names a word of the table (rocket…) or has another English word in it → yes
 * (0.9); has 呃 → partly (0.45); otherwise no.
 */
export function fakeSearching(req: SearchingRequest): SearchingAnswer {
  const text = lastMine(req.lines).toLowerCase();
  const english = text.match(/[a-z]{2,}/g)?.filter((w) => !['ok', 'okay', 'um', 'uh', 'er', 'hmm'].includes(w)) ?? [];
  if (Object.keys(FAKE_WORDS).some((w) => text.includes(w)) || english.length > 0) return { outcome: 'yes', p_yes: 0.9, ms: 0, fake: true };
  if (text.includes('呃')) return { outcome: 'partly', p_yes: 0.45, ms: 0, fake: true };
  return { outcome: 'no', p_yes: 0.05, ms: 0, fake: true };
}

export async function searchingCheck(req: SearchingRequest, deps: { fake?: boolean; jev: JevDeps | null }): Promise<SearchingAnswer> {
  if (deps.fake) return fakeSearching(req);
  const started = Date.now();
  if (!deps.jev) return { outcome: null, p_yes: 0, ms: 0, reason: 'unavailable' };
  const res = await askJev(searchingState(req), { [SEARCHING_QUESTION_ID]: searchingQuestion() }, deps.jev);
  const read = readSearching(res?.answers);
  if (!read) return { outcome: null, p_yes: 0, ms: Date.now() - started, reason: 'failed' };
  return { outcome: read.choice, p_yes: read.p_yes, ms: res?.ms ?? Date.now() - started };
}

/**
 * E2E stand-in for the word search: an English target / hint in the table (rocket → 火箭) or a table word in his
 * last line → that word; a Chinese target → itself; 随便 anywhere → not found.
 */
export function fakeFindWord(req: FindWordRequest): FindWordAnswer {
  if (req.lines.some((l) => l.text.includes('随便'))) return { ...NOT_FOUND, fake: true };
  const t = req.trigger.target?.toLowerCase() ?? '';
  const key = FAKE_WORDS[t] ? t : Object.keys(FAKE_WORDS).find((w) => lastMine(req.lines).toLowerCase().includes(w));
  if (key) {
    const [hanzi, pinyin, english] = FAKE_WORDS[key];
    return { found: true, hanzi, pinyin, english, confidence: 0.95, source: 'model', fake: true };
  }
  const han = hanOnly(req.trigger.target ?? '');
  if (han && req.trigger.kind === 'what_means') {
    return { found: true, hanzi: han, pinyin: wordPinyin(han, ''), english: `(meaning of ${han})`, confidence: 0.9, source: 'dictionary', fake: true };
  }
  return { ...NOT_FOUND, fake: true };
}

function hanOnly(s: string): string {
  return Array.from(s).filter((ch) => isHanCodePoint(ch.codePointAt(0)!)).join('');
}

/** A word's pinyin as on a card: syllables run together (huǒjiàn), 一 / 不 changes applied. */
function wordPinyin(hanzi: string, given: string): string {
  const base = given.trim() || toPinyin(hanzi, { toneType: 'symbol' }).replace(/\s+/g, '');
  return applyYiBuToneChanges(hanzi, base);
}

/** The first short gloss of a dictionary entry ("rocket", not "rocket; missile; …"). */
function shortGloss(english: string): string {
  return (english.split(';')[0] ?? '').trim().slice(0, 80);
}

/** The dictionary's record of a word / character: { pinyin, english } or null. */
async function dictionaryFacts(loader: ShardLoader, cacheKey: string, hanzi: string): Promise<{ pinyin: string; english: string } | null> {
  const n = Array.from(hanzi).length;
  try {
    if (n === 1) {
      const r = await getCharRecord(loader, hanzi, cacheKey);
      return r ? { pinyin: r.readings[0]?.pinyin ?? '', english: shortGloss(r.meaning) } : null;
    }
    if (n > 6) return null;
    const r = (await getWordRecords(loader, [hanzi], cacheKey)).records[hanzi];
    return r ? { pinyin: r.pinyin, english: shortGloss(r.english) } : null;
  } catch {
    return null;
  }
}

const SYSTEM = `You help an English-speaking learner of Mandarin during a live spoken conversation. Speech recognition gives you the last half-minute ("Me" = the learner, "Them" = the other person, "Someone" = not sure who; mis-hearings are common). The learner is looking for ONE Chinese word. Name it.
- They asked how to say an English word or phrase: the Chinese word a native speaker would use for it HERE, in this conversation (rocket → 火箭).
- They asked what a Chinese word means: that word as it was meant (fix an obvious mis-hearing).
- They seem to be searching for a word: the word they most likely want, from what they are trying to say (an English word they used, a sentence they broke off). If you can't tell, found=false.
hanzi: simplified Chinese, the single dictionary form a flashcard would show, no punctuation, at most 8 characters. pinyin: tone marks, a word's syllables written together (huǒjiàn). english: a short meaning in this context. confidence: 0 to 1, how sure you are that this is the word they need.`;

const WORD_TOOL = {
  name: 'word',
  description: 'The one Chinese word the learner is looking for.',
  input_schema: {
    type: 'object' as const,
    properties: {
      found: { type: 'boolean' },
      hanzi: { type: 'string' },
      pinyin: { type: 'string' },
      english: { type: 'string' },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
    required: ['found', 'hanzi', 'pinyin', 'english', 'confidence'],
  },
};

/** The model's answer, cleaned; a word that isn't 1–8 Han characters = not found. */
export function normalizeModelWord(raw: unknown): FindWordAnswer {
  const o = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const hanzi = hanOnly(s(o.hanzi, 16));
  const confidence = typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? Math.max(0, Math.min(1, o.confidence)) : 0;
  if (o.found !== true || !hanzi || Array.from(hanzi).length > 8) return { ...NOT_FOUND, confidence };
  return { found: true, hanzi, pinyin: wordPinyin(hanzi, s(o.pinyin, 80)), english: s(o.english, 120), confidence, source: 'model' };
}

export function findWordPrompt(req: FindWordRequest): string {
  const lines = req.lines.map((l) => `${who(l.role)}: ${l.text}`).join('\n');
  const t = req.trigger;
  const what =
    t.kind === 'how_say'
      ? `They asked how to say "${t.target}" in Chinese.`
      : t.kind === 'what_means'
        ? `They asked what "${t.target}" means.`
        : `They seem to be searching for a word${t.target ? ` (the English they used: "${t.target}")` : ''}.`;
  return `${what}\n\nTranscript (oldest first):\n${lines}`;
}

export interface FindWordDeps {
  fake?: boolean;
  apiKey?: string;
  client?: Pick<Anthropic, 'messages'>;
  loader: ShardLoader;
  cacheKey?: string;
}

export async function findWord(req: FindWordRequest, deps: FindWordDeps): Promise<FindWordAnswer> {
  if (deps.fake) return fakeFindWord(req);
  const key = deps.cacheKey ?? 'assets';
  const { kind, target } = req.trigger;

  // 1. The dictionary, when it answers without the context.
  const asked = target ? hanOnly(target) : '';
  if (kind === 'what_means' && asked && asked === target) {
    const facts = await dictionaryFacts(deps.loader, key, asked);
    if (facts) return { found: true, hanzi: asked, pinyin: wordPinyin(asked, facts.pinyin), english: facts.english, confidence: 1, source: 'dictionary' };
  }
  if (target && hasLatin(target) && kind !== 'what_means') {
    const hit = await lookupEnglish(deps.loader, target, key).catch(() => null);
    const facts = hit ? await dictionaryFacts(deps.loader, key, hit) : null;
    if (hit && facts) return { found: true, hanzi: hit, pinyin: wordPinyin(hit, facts.pinyin), english: facts.english || target, confidence: 1, source: 'dictionary' };
  }

  // 2. One small model call with the transcript.
  if (!deps.apiKey && !deps.client) throw new Error('AI is not configured');
  const answer = await structuredCall({
    apiKey: deps.apiKey ?? 'test',
    model: STRUGGLE_MODEL,
    fallbackModel: null,
    system: SYSTEM,
    user: findWordPrompt(req),
    tool: WORD_TOOL,
    maxTokens: 200,
    attempts: 2,
    timeoutMs: 10_000,
    maxRetries: 0,
    validate: normalizeModelWord,
    client: deps.client,
  });
  const min = kind === 'searching' ? FIND_WORD_MIN_CONFIDENCE_SEARCHING : FIND_WORD_MIN_CONFIDENCE;
  if (!answer.found || answer.confidence < min) return { ...NOT_FOUND, confidence: answer.confidence };
  // 3. The dictionary checks the model's word: its pinyin wins; a word it lacks needs more confidence.
  const facts = await dictionaryFacts(deps.loader, key, answer.hanzi);
  if (!facts) return answer.confidence >= 0.8 ? answer : { ...NOT_FOUND, confidence: answer.confidence };
  return { ...answer, pinyin: wordPinyin(answer.hanzi, facts.pinyin), english: answer.english || facts.english };
}
