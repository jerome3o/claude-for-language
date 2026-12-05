/**
 * Sentence Coach replies in the background (docs/CHAT.md "Chat ↔ Coach").
 *
 * The POST that starts a conversation or sends a follow-up stores the learner's
 * message and a PENDING assistant message, enqueues `{ messageId }` on
 * `coach-reply-queue` and returns at once. `runCoachReply` (the consumer) writes
 * the answer into that row, so pressing back, locking the phone or the isolate
 * ending never cancels the agent: reopening the conversation shows "Thinking…"
 * until the reply is there.
 *
 * Reliability, like the other long jobs (tutor-notes, audio lessons):
 *   - claim: a row is worked on only while `status = 'pending'`; every delivery
 *     bumps `attempts` and `started_at`;
 *   - checkpoint: the model's answer and its tool actions are saved BEFORE any
 *     action runs, and `applied` after each one — a redelivery never asks Claude
 *     again and never makes a card or a lesson twice;
 *   - retries: a busy / dropped model call is retried by the queue (≤ 3
 *     deliveries); a refusal or the last attempt marks the row `failed` with a
 *     readable reason, and Retry (`POST …/messages/:id/retry`) re-queues it;
 *   - stale sweep: a reply still pending after 10 minutes (a lost delivery) is
 *     marked failed when the conversation is read, so the page offers Retry.
 */

import type { CoachAnalysis, CoachConversation, CoachMessage, Env } from '../types';
import { applyCheckpointed, runClaudeTurn, type ActionCheckpoint, type ChatTurn as CoachChatTurn, type ReadOnlyToolCall, type ToolAction } from './claude-agent';
import { coachSentence } from './sentence-coach';
import { translateSentenceOrClarify } from './sentence-translate';
import { sampleKnownWords } from './claude-agent/learner';
import { isClarifySkip, parseClarification } from '@shared/coach/clarify';
import { explainSentenceBriefly, toCoachBreakdown } from './sentence-explain-brief';
import { fixSpecPinyin, pinyinSources } from './pinyin-check';
import { StructuredCallError } from './structured-call';
import { createCustomLessonFromSpec } from './custom-lesson';
import * as content from './content';
import * as db from '../db/queries';
import { conversationAction, mistakeLessonExerciseCount, parseMistakeLessonContent, MISTAKE_LESSON_CONTENT_TYPE, type CoachAction, type MistakeLessonContent } from '@shared/coach';
import { writeMistakeLesson, type MistakeLessonInput } from './mistake-lesson';
import { autoCheckText, parseAutoCheck, type AutoCheckResult } from '@shared/chats/autoCheck';
import { parseStoredAttachment } from './chat/media';
import { latestSentenceCheck, sentenceCheckRecord } from './sentence-making';
import { appPinyin } from './answer-check';
import { pickSentenceCheckInput, sentenceCheckView, type SentenceFeedback } from '@shared/lesson/sentenceCheck';
import { INSTANT_CHIP_LABEL, normalizePillReview, parseInstantResult, pillRow, reviewPillIds, type InstantResult, type PillReview } from '@shared/instant-feedback';
import { COACH_ASK_ACTION } from '@shared/coach/askChat';
import { coachAskTurns, defaultCoachAskReply, storedAskAnswer, type CoachAskReplyFn } from './claude-chat';
import { askSettings, pregenerateAskClip, type AskClipMaker } from './ask-claude';
import { replyLanguage } from '@shared/study/askClaude';
import { cachedConversationTTS } from './tts-cache';
import { NOW_ISO, touchThreadStatement } from './claude-agent/store';
import { withToolRecord } from './claude-agent/tool-record';
import { broadcastToUser } from './chat/hub';
import type { ClaudeTurnEvent } from '@shared/claude/api';
import { polishExplanations } from './explanation-rewrite';
import { coachAnalysisAsText, coachReplyHistoryText } from './coach-history-text';
import { splitCoachJsonReply } from '@shared/coach/jsonReply';

export interface CoachReplyMessage {
  messageId: string;
  /**
   * The app that asked can show Translate's "Which do you mean?" (shared/coach/clarify.ts): the first
   * translation may be a question. Older apps never send it, so they always get a translation.
   */
  clarify?: boolean;
}

export const COACH_REPLY_MAX_ATTEMPTS = 3;
/** A pending reply older than this is taken as lost (the page offers Retry). */
export const COACH_REPLY_STALE_MINUTES = 10;

export interface CoachToolResult {
  tool: string;
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

/** The answer + its tool actions, saved before any action runs (claude-agent/run.ts `applyCheckpointed`). */
type Checkpoint = ActionCheckpoint<ToolAction, CoachToolResult>;

export type CoachChatFn = (history: CoachChatTurn[], ctx: { db: D1Database; userId: string; threadId?: string }) => Promise<{
  answer: string;
  toolActions: ToolAction[];
  readOnlyToolCalls: ReadOnlyToolCall[];
}>;
export interface CoachAnalyseOptions {
  /** Whose reply (the learner's level for Translate). */
  userId?: string;
  /** Translate may answer with a question (the app can show it, and none was asked yet). */
  allowClarify?: boolean;
  /** Translate after "Which do you mean?": the question and his answer. */
  clarification?: { question: string; answer: string } | null;
}
export type CoachAnalyseFn = (action: CoachAction, input: string, opts?: CoachAnalyseOptions) => Promise<CoachAnalysis>;
export type CoachApplyFn = (userId: string, action: ToolAction) => Promise<CoachToolResult>;
/** "🎯 Mini lesson on this mistake" (services/mistake-lesson.ts): the content JSON of the lesson message. */
export type CoachMistakeLessonFn = (input: MistakeLessonInput, userId: string) => Promise<MistakeLessonContent>;

export interface CoachReplyDeps {
  chat?: CoachChatFn | null;
  /** "💬 Ask Claude" chats (action 'ask', services/coach-ask.ts). */
  ask?: CoachAskReplyFn | null;
  /** 🎧 Listen first: makes the answer's read-aloud clip ahead (null = don't). */
  askClip?: AskClipMaker | null;
  analyse?: CoachAnalyseFn | null;
  apply?: CoachApplyFn;
  mistakeLesson?: CoachMistakeLessonFn;
  /** Tests: where the finished reply's `claude_turn` frame goes (default: the owner's ChatHub). */
  push?: (userId: string, event: ClaudeTurnEvent) => Promise<unknown>;
  /** The app can show Translate's "Which do you mean?" (`CoachReplyMessage.clarify`). */
  allowClarify?: boolean;
}

/**
 * The clarification his latest message answers: the messages before this reply end with the question
 * (an analysis of kind clarify) and then his answer. Null otherwise.
 */
export function answeredClarification(before: Array<Pick<CoachMessage, 'role' | 'content_type' | 'content' | 'status'>>): { question: string; answer: string } | null {
  const done = before.filter((m) => !(m.role === 'assistant' && m.status));
  const answer = done[done.length - 1];
  const asked = done[done.length - 2];
  if (!answer || answer.role !== 'user' || !asked || asked.role !== 'assistant' || asked.content_type !== 'analysis') return null;
  const c = parseClarification(asked.content);
  return c && answer.content.trim() ? { question: c.question, answer: answer.content.trim() } : null;
}

type CoachEnv = Pick<Env, 'DB' | 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'> & Partial<Env>;

// ---------- The model calls (real, or the E2E fake) ----------

/** Can the coach answer at all here (a key, or the E2E stand-in)? */
export function coachAvailable(env: Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>): boolean {
  return !!env.ANTHROPIC_API_KEY || env.E2E_TEST_MODE === 'true';
}

/**
 * The first reply of each action: correction, brief breakdown or translation. Claude's pinyin in it goes
 * through the deterministic pinyin check (services/pinyin-check.ts — only an impossible syllable is
 * corrected): the breakdown's words in `explainSentenceBriefly`, every hanzi + pinyin pair of a check /
 * translation (corrected sentence, alternatives) by `fixSpecPinyin`.
 */
export function defaultAnalyse(env: Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE' | 'CHAR_DICT'> & Partial<Pick<Env, 'DB'>>): CoachAnalyseFn | null {
  // E2E_TEST_MODE always takes the stand-in, like every other fake: the E2E workflow also has a
  // real (or dummy "test-key") ANTHROPIC_API_KEY, and the specs assert the stand-in's answers.
  if (env.E2E_TEST_MODE === 'true') return fakeAnalyse;
  if (!env.ANTHROPIC_API_KEY) return null;
  const key = env.ANTHROPIC_API_KEY;
  const pinyin = pinyinSources(env);
  return async (action, input, opts = {}) => {
    if (action === 'check') {
      const coach = await coachSentence(key, input);
      await fixSpecPinyin(coach, pinyin).catch(() => []);
      return { kind: 'chinese', coach };
    }
    if (action === 'explain') return { kind: 'explain', breakdown: toCoachBreakdown(input, await explainSentenceBriefly(key, { hanzi: input }, { pinyin })) };
    // Translate: the natural way a Chinese person says it, at his level — or "Which do you mean?" first.
    const knownWords = env.DB && opts.userId ? await sampleKnownWords(env.DB, opts.userId, 60) : [];
    const out = await translateSentenceOrClarify(key, input, { allowClarify: opts.allowClarify, clarification: opts.clarification, knownWords });
    if (out.kind === 'clarify') return { kind: 'clarify', clarify: out.clarify };
    await fixSpecPinyin(out.translation, pinyin).catch(() => []);
    return { kind: 'english', translation: out.translation };
  };
}

export function defaultChat(env: Pick<Env, 'ANTHROPIC_API_KEY' | 'E2E_TEST_MODE'>): CoachChatFn | null {
  if (env.E2E_TEST_MODE === 'true') return fakeChat;
  if (!env.ANTHROPIC_API_KEY) return null;
  const key = env.ANTHROPIC_API_KEY;
  // A `coach` turn of the Claude agent harness (claude-agent/contexts/coach.ts).
  return (history, ctx) => runClaudeTurn({ DB: ctx.db, ANTHROPIC_API_KEY: key }, { kind: 'coach' }, { userId: ctx.userId, threadId: ctx.threadId ?? null, turns: history });
}

// E2E_TEST_MODE stand-ins: slow enough (2.5 s) that a test can leave the page first.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const fakeAnalyse: CoachAnalyseFn = async (action, input, opts = {}) => {
  await sleep(2500);
  if (action === 'translate') return fakeTranslate(input, opts);
  if (action === 'explain') {
    const words = fakeSegment(input);
    return {
      kind: 'explain',
      breakdown: { hanzi: input, pinyin: words.map((w) => w.pinyin).filter(Boolean).join(' '), translation: FAKE_SENTENCES[input] ?? '(E2E) The sentence explained.', words, construction: '(E2E) Time, then the action.' },
    };
  }
  const mistake = FAKE_MISTAKES[input];
  if (mistake) {
    return { kind: 'chinese', coach: { originalInput: input, inputLanguage: 'chinese', isCorrect: false, corrected: mistake.corrected, critique: mistake.critique, issues: [], alternatives: [], vocabSuggestions: [] } };
  }
  return { kind: 'chinese', coach: { originalInput: input, inputLanguage: 'chinese', isCorrect: true, corrected: { hanzi: input, pinyin: '', english: '(E2E) Looks fine.' }, critique: '(E2E) The coach would explain here.', issues: [], alternatives: [], vocabSuggestions: [] } };
};

/**
 * E2E: Translate. "Can you help me?" is ambiguous (a friend or a stranger → 你 / 您) — a question first when
 * the app can show one; Jerome's province question comes back the natural way, with the literal one as an
 * alternative "closer to the English"; anything else is the old canned line.
 */
export const FAKE_AMBIGUOUS_TRANSLATE = 'Can you help me?';
export const FAKE_PROVINCE_QUESTION = 'Is it normal for Chinese people to live in a province that they didn\'t grow up in?';
function fakeTranslate(input: string, opts: CoachAnalyseOptions): CoachAnalysis {
  const line = (hanzi: string, pinyin: string, english: string, note?: string) => ({ hanzi, pinyin, english, ...(note ? { note } : {}) });
  const t = (primary: ReturnType<typeof line>, alternatives: Array<ReturnType<typeof line>>, usage_note?: string): CoachAnalysis => ({
    kind: 'english',
    translation: { originalInput: input, primary, alternatives, words: [], grammar_points: [], ...(usage_note ? { usage_note } : {}) },
  });
  if (input.trim().toLowerCase() === FAKE_AMBIGUOUS_TRANSLATE.toLowerCase()) {
    if (opts.allowClarify && !opts.clarification) {
      return { kind: 'clarify', clarify: { originalInput: input.trim(), question: '(E2E) Who are you asking?', options: ['A friend', 'Someone I don’t know'] } };
    }
    const answer = opts.clarification?.answer ?? '';
    const polite = !isClarifySkip(answer) && /don.t know|stranger|polite/i.test(answer);
    return polite
      ? t(line('请问，您能帮我一下吗？', 'Qǐngwèn, nín néng bāng wǒ yíxià ma?', 'Excuse me, could you help me a moment?'), [], '(E2E) 您 and 请问 for someone you don’t know.')
      : t(line('你能帮我一下吗？', 'Nǐ néng bāng wǒ yíxià ma?', 'Can you help me a moment?'), [], '(E2E) 你 and 一下 for a friend — casual.');
  }
  if (input.trim() === FAKE_PROVINCE_QUESTION) {
    return t(
      line('中国人在外地生活很正常吗？', 'Zhōngguórén zài wàidì shēnghuó hěn zhèngcháng ma?', 'Is it normal for Chinese people to live away from home?'),
      [
        line('很多中国人离开老家去别的省生活吗？', 'Hěn duō Zhōngguórén líkāi lǎojiā qù bié de shěng shēnghuó ma?', 'Do many Chinese people leave home for another province?', 'more concrete'),
        line('中国人住在不是自己长大的省份，正常吗？', 'Zhōngguórén zhù zài bú shì zìjǐ zhǎngdà de shěngfèn, zhèngcháng ma?', 'Is it normal to live in a province you didn’t grow up in?', 'closer to the English, but less natural'),
      ],
      '(E2E) Chinese says 外地 — "outside place" — instead of a relative clause.',
    );
  }
  return t(line('我要迟到了。', 'wǒ yào chídào le.', input), []);
}

/** E2E: sentences the fake check corrects (the rest "look fine"). */
const FAKE_MISTAKES: Record<string, { corrected: { hanzi: string; pinyin: string; english: string }; critique: string }> = {
  我昨天去了商店买东西了: {
    corrected: { hanzi: '我昨天去商店买东西了', pinyin: 'wǒ zuótiān qù shāngdiàn mǎi dōngxi le', english: 'I went shopping yesterday.' },
    critique: '(E2E) One 了 at the end is enough here.',
  },
};

/** A tiny lexicon so the E2E breakdown splits words like the real one (longest match first). */
const FAKE_LEXICON: Record<string, [string, string]> = {
  我: ['wǒ', 'I'], 昨天: ['zuótiān', 'yesterday'], 去: ['qù', 'go'], 银行: ['yínháng', 'bank'], 买: ['mǎi', 'buy'],
  东西: ['dōngxi', 'things'], 了: ['le', '(completed action)'], 商店: ['shāngdiàn', 'shop'], 取钱: ['qǔ qián', 'withdraw money'],
};
const FAKE_SENTENCES: Record<string, string> = { 我昨天去银行取钱了: 'I went to the bank to withdraw money yesterday.' };

function fakeSegment(input: string): Array<{ hanzi: string; pinyin: string; gloss: string }> {
  const out: Array<{ hanzi: string; pinyin: string; gloss: string }> = [];
  for (let i = 0; i < input.length; ) {
    const two = input.slice(i, i + 2);
    const hit = FAKE_LEXICON[two] ? two : input[i];
    if (/\p{Script=Han}/u.test(hit)) out.push({ hanzi: hit, pinyin: FAKE_LEXICON[hit]?.[0] ?? '', gloss: FAKE_LEXICON[hit]?.[1] ?? '(E2E)' });
    i += hit.length;
  }
  return out;
}

const fakeChat: CoachChatFn = async (history) => {
  await sleep(2500);
  const last = history[history.length - 1]?.content ?? '';
  return { answer: `(E2E) The coach's answer to: ${last.slice(0, 80)}`, toolActions: [], readOnlyToolCalls: [] };
};

// ---------- History + tool actions (shared with the inline routes) ----------

/**
 * The model conversation from the stored messages: a context header on the
 * first user turn, the stored analysis JSON as the first assistant turn, then
 * the follow-ups. Pending / failed assistant rows are left out.
 */
export function buildCoachHistory(stored: CoachMessage[], deckList: string): CoachChatTurn[] {
  const history: CoachChatTurn[] = [];
  for (const m of stored) {
    if (m.role === 'assistant' && m.status) continue;
    if (m.role === 'user' && history.length === 0) {
      history.push({
        role: 'user',
        content: [`The user's decks: ${deckList}`, '', `The user submitted this sentence to the Sentence Coach: "${m.content}"`].join('\n'),
      });
    } else if (m.content_type === 'analysis') {
      // As prose, never the stored JSON: shown JSON, the model wrote its follow-up as JSON too (coach-history-text.ts).
      history.push({ role: 'assistant', content: coachAnalysisAsText(m.content) });
    } else {
      // A mistake lesson is a card in the conversation: the model only needs to know it exists.
      // An earlier reply carries the record of what its tools did (tool-record.ts), so a follow-up never denies a card it made.
      const content =
        m.content_type === MISTAKE_LESSON_CONTENT_TYPE ? mistakeLessonHistoryLine(m.content) : m.role === 'assistant' ? withToolRecord(coachReplyHistoryText(m.content), m.tool_results) : m.content;
      // Two turns of one role in a row (a failed reply in between, a lesson after the analysis) are merged: the API wants alternation.
      const prev = history[history.length - 1];
      if (prev && prev.role === m.role) prev.content = `${prev.content}\n\n${content}`;
      else history.push({ role: m.role, content });
    }
  }
  return history;
}

function mistakeLessonHistoryLine(raw: string): string {
  const lesson = parseMistakeLessonContent(raw);
  if (!lesson) return '(I wrote a mini lesson on this mistake.)';
  const saved = lesson.lesson_id ? ' The user saved it to their mini lessons.' : '';
  return `I wrote a mini lesson on this mistake for the user to play: "${lesson.spec.title}", ${mistakeLessonExerciseCount(lesson.spec)} exercises.${saved}`;
}

/** The first ✏️ Check my sentence result of a conversation (what a mistake lesson is about). */
export function mistakeLessonInputOf(stored: CoachMessage[]): MistakeLessonInput | null {
  const original = stored.find((m) => m.role === 'user')?.content ?? '';
  const first = stored.find((m) => m.role === 'assistant' && m.content_type === 'analysis' && !m.status);
  if (!first || !original) return null;
  try {
    const analysis = JSON.parse(first.content) as CoachAnalysis;
    if (analysis?.kind !== 'chinese' || !analysis.coach?.corrected?.hanzi) return null;
    return { original: analysis.coach.originalInput || original, coach: analysis.coach };
  } catch {
    return null;
  }
}

/** The real lesson writer (or the E2E stand-in); null when the coach can't answer here. */
export function defaultMistakeLesson(env: CoachEnv): CoachMistakeLessonFn | null {
  if (!coachAvailable(env)) return null;
  return (input, userId) => writeMistakeLesson(env, input, { userId });
}

export async function deckListFor(database: D1Database, userId: string): Promise<string> {
  const decks = await db.getAllDecks(database, userId);
  return decks.length > 0 ? decks.map((d) => `${d.name} (id: ${d.id})`).join(', ') : 'none';
}

/** bump_cards already ran inside the loop ("⚡ Study it today"): reported so the client pulls the pocket. */
export function readOnlyResults(calls: ReadOnlyToolCall[]): CoachToolResult[] {
  return calls.filter((c) => c.tool === 'bump_cards').map((c) => ({ tool: 'bump_cards', success: !c.result.error, data: c.result }));
}

/** One mutating tool action (create_flashcards / create_custom_lesson) through the content service. */
export function defaultApply(env: Env, bg?: ExecutionContext): CoachApplyFn {
  return async (userId, action) => {
    if (action.tool === 'create_custom_lesson') {
      const result = await createCustomLessonFromSpec(env, userId, action.input, 'chat');
      return result.ok
        ? { tool: 'create_custom_lesson', success: true, data: { lesson_id: result.lesson.id, title: result.lesson.title, image_jobs: result.imageJobs, ...(result.pinyinFixes.length ? { pinyin_fixes: result.pinyinFixes } : {}) } }
        : { tool: 'create_custom_lesson', success: false, error: `Invalid lesson spec: ${result.errors.join('; ')}` };
    }
    if (action.tool !== 'create_flashcards') return { tool: action.tool, success: false, error: 'Unsupported tool' };
    try {
      const input = action.input as { deck_id?: string; flashcards: Array<{ hanzi: string; pinyin: string; english: string; fun_facts?: string }> };
      // The deck he named when it is his, else his "From Claude" source deck (made on first use).
      const targetDeck = await content.flashcardDeckFor(env.DB, userId, input.deck_id, 'claude');
      const flashcards = await polishExplanations(env, input.flashcards || []);
      const made = await content.createNotes(env, userId, targetDeck.id, flashcards, bg ? { audio: 'background', bg } : { audio: 'queue' });
      return {
        tool: 'create_flashcards',
        success: true,
        data: { deck_name: targetDeck.name, deck_id: targetDeck.id, deck_source_key: targetDeck.source_key ?? null, notes: made.created.map((n) => ({ id: n.id, hanzi: n.hanzi, pinyin: n.pinyin, english: n.english })) },
      };
    } catch (err) {
      console.error('Coach create_flashcards error:', err);
      return { tool: 'create_flashcards', success: false, error: 'Failed to create flashcards' };
    }
  };
}

// ---------- "Open in Coach" with the chat's auto-check result ----------

/**
 * A chat message's stored auto-check (shared/chats/autoCheck.ts) as the Coach's
 * "Check my sentence" analysis, so opening it in the Coach shows the result at
 * once instead of asking Claude again.
 */
export function coachAnalysisFromAutoCheck(r: AutoCheckResult): CoachAnalysis {
  const ok = r.status === 'ok';
  const critique = ok
    ? 'This reads naturally — nothing to fix.'
    : r.mistakes.map((m) => `${m.quote ? `${m.quote} → ` : ''}${m.fix}: ${m.why}`).join('\n') || 'A small fix makes this more natural.';
  return {
    kind: 'chinese',
    coach: {
      originalInput: r.text,
      inputLanguage: 'chinese',
      isCorrect: ok,
      corrected: { hanzi: ok ? r.text : r.corrected, pinyin: r.corrected_pinyin, english: r.corrected_english },
      critique,
      issues: r.mistakes.map((m) => ({ type: 'grammar' as const, original: m.quote, suggestion: m.fix, explanation: m.why })),
      alternatives: r.alternative ? [{ hanzi: r.alternative.hanzi, pinyin: r.alternative.pinyin, english: r.alternative.english, ...(r.alternative.note ? { note: r.alternative.note } : {}) }] : [],
      vocabSuggestions: r.mistakes.flatMap((m) => (m.card ? [{ hanzi: m.card.hanzi, pinyin: m.card.pinyin, english: m.card.english, reason: m.why }] : [])),
    },
  };
}

// ---------- "Open in Coach" from a lesson's sentence_making check ----------

/**
 * A lesson sentence's check (services/sentence-making.ts — the SAME checker as the Coach's ✏️ Check) as the Coach's
 * analysis, so "Open in Coach" shows THIS verdict at once — no second Claude call, no other opinion. The server's own
 * stored check of the sentence first; else the app's copy of what it showed (shape-checked; it is his own thread).
 * `raw` = the request's `sentence_check: { words, task?, input?, feedback?, instant?, pills? }`; null = not usable.
 */
export async function lessonSentenceSeed(database: D1Database, raw: unknown, text: string): Promise<CoachAnalysis | null> {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const picked = pickSentenceCheckInput({ words: b.words, task: b.task, sentence: text });
  if ('problems' in picked) return null;
  const mode = b.input === 'spoken' || b.input === 'edited' || b.input === 'typed' ? b.input as 'spoken' | 'edited' | 'typed' : undefined;
  const input = { ...picked.input, ...(mode ? { input: mode } : {}) };
  let feedback: SentenceFeedback;
  let instant: InstantResult | null;
  let review: PillReview[];
  const stored = await latestSentenceCheck(database, input);
  if (stored) {
    ({ feedback, instant, pill_review: review } = stored);
  } else {
    try {
      instant = parseInstantResult(b.instant);
      const rec = sentenceCheckRecord(b.feedback, input, null);
      feedback = rec.feedback;
      const pills = (b.pills && typeof b.pills === 'object' ? (b.pills as { review?: unknown }).review : null);
      review = normalizePillReview(pills, reviewPillIds(instant));
    } catch {
      return null;
    }
  }
  return coachAnalysisFromSentenceCheck(text, input.words, input.task, feedback, instant, review);
}

export function coachAnalysisFromSentenceCheck(
  text: string, words: string[], task: string | undefined, feedback: SentenceFeedback, instant: InstantResult | null, review: PillReview[],
): CoachAnalysis {
  const v = sentenceCheckView(feedback, words);
  // The big sentence: his own when right; else the check's correction — never his sentence passed off as one (a ✓
  // the Jev veto turned ≈ carries no correction): no big sentence then, the critique says what's wrong.
  const bare = (t: string) => t.replace(/[\p{P}\s]/gu, '');
  const fix = feedback.corrected?.hanzi?.trim() ?? '';
  const hanzi = v.right ? text.trim() : fix && bare(fix) !== bare(text) ? fix : '';
  const byId = new Map(review.map((r) => [r.id, r]));
  // The same pills the lesson showed (its kept row), with Claude's word on each.
  const pills = pillRow(instant, { checking: false, review }).map((p) => {
    const r = byId.get(p.id);
    return { id: p.id, label: INSTANT_CHIP_LABEL[p.id], agree: r ? r.agree : null, ...(r?.note ? { note: r.note } : {}) };
  });
  // The reason under the headline — never the headline again: a vetoed ✓ has no reason of its own, so Claude's notes
  // on the other pills it agreed with say what's wrong.
  const notes = review.filter((r) => r.agree && r.note && r.note !== v.headline).map((r) => r.note!.replace(/[.。]?$/u, '.'));
  const critique = [v.reason, v.more].filter(Boolean).join(' ') || (v.right ? '' : notes.join(' '));
  return {
    kind: 'chinese',
    coach: {
      originalInput: text.trim(),
      inputLanguage: 'chinese',
      isCorrect: v.right,
      grade: v.grade,
      headline: v.headline,
      exercise: { words, ...(task ? { task } : {}) },
      ...(pills.length ? { pills } : {}),
      corrected: { hanzi, pinyin: hanzi ? appPinyin(hanzi) : '', english: hanzi ? feedback.corrected?.english ?? '' : '' },
      critique,
      issues: (feedback.issues ?? []).map((i) => ({ type: i.kind === 'naturalness' ? 'naturalness' as const : i.kind === 'word' || i.kind === 'target_word' ? 'word_choice' as const : 'grammar' as const, original: i.quote ?? '', suggestion: '', explanation: i.text })),
      alternatives: [],
      vocabSuggestions: [],
    },
  };
}

// ---------- Queue + sweep ----------

/** Queue the reply; without the queue binding (tests, a misconfigured env) it runs in waitUntil. */
export async function enqueueCoachReply(
  env: Env,
  messageId: string,
  waitUntil?: (p: Promise<unknown>) => void,
  opts: { clarify?: boolean } = {},
): Promise<void> {
  if (env.COACH_REPLY_QUEUE) {
    await env.COACH_REPLY_QUEUE.send(opts.clarify ? { messageId, clarify: true } : { messageId });
    return;
  }
  const run = runCoachReply(env, messageId, opts.clarify ? { allowClarify: true } : {}).then((o) => console.log('[coach] reply (inline)', messageId, o));
  if (waitUntil) waitUntil(run);
  else await run;
}

/** Pending replies of this user's conversations that are stuck → failed (Retry shows). */
export async function sweepStaleCoachReplies(database: D1Database, userId: string, conversationId?: string): Promise<number> {
  const res = await database
    .prepare(
      `UPDATE coach_messages
          SET status = 'failed', error = 'This reply took too long — try again.', lease_until = NULL, updated_at = ${NOW_ISO}
        WHERE status = 'pending'
          AND COALESCE(started_at, created_at) < datetime('now', '-${COACH_REPLY_STALE_MINUTES} minutes')
          AND conversation_id IN (SELECT id FROM coach_conversations WHERE user_id = ?${conversationId ? ' AND id = ?' : ''})`,
    )
    .bind(...(conversationId ? [userId, conversationId] : [userId]))
    .run();
  return res.meta?.changes ?? 0;
}

// ---------- The job ----------

export type CoachReplyOutcome = 'done' | 'skipped' | 'retry' | 'failed';

/**
 * A follow-up reply that ends inside a check card it began as JSON (cut off, shared/coach/jsonReply.ts) is
 * asked for again rather than stored: the apps could only say part of it is missing.
 */
export function assertCoachReplyComplete(answer: string): void {
  if (splitCoachJsonReply(answer).kind === 'partial') throw new StructuredCallError('Claude’s reply was cut off', true);
}

/** Busy / dropped / overloaded = worth another delivery; a refusal (4xx) is not. */
export function isRetryableCoachError(err: unknown): boolean {
  if (err instanceof StructuredCallError) return err.retryable;
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number') return status === 429 || status === 408 || status >= 500;
  return true;
}

function readableError(err: unknown, retryable: boolean, contentType?: string): string {
  if (contentType === MISTAKE_LESSON_CONTENT_TYPE) {
    return retryable ? 'Claude is busy right now — try the lesson again in a moment.' : 'Claude couldn’t write a lesson for this one — try again.';
  }
  if (!retryable) return 'Claude couldn’t answer this one — try rephrasing it.';
  return 'Claude is busy right now — try again in a moment.';
}

function parseCheckpoint(raw: string | null | undefined): Checkpoint | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Checkpoint;
    return v && typeof v.answer === 'string' && Array.isArray(v.actions) && Array.isArray(v.results) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Write the reply into one pending assistant message. Never throws: 'retry'
 * asks the queue for another delivery (the row stays pending), 'failed' marked
 * it failed, 'skipped' = nothing pending there (done, deleted, or claimed).
 *
 * A finished or failed reply is announced to the owner's sockets as a `claude_turn` frame
 * (docs/CHAT.md "Claude threads — live"), like an inline thread turn's: the Chats tab refreshes its
 * list on it, so a Check / Explain / Translate written here never stays "✦ Writing…" until the
 * next minute's refresh.
 */
export async function runCoachReply(env: CoachEnv, messageId: string, deps: CoachReplyDeps = {}): Promise<CoachReplyOutcome> {
  const outcome = await writeCoachReply(env, messageId, deps);
  if (outcome === 'done' || outcome === 'failed') await announceCoachReply(env, messageId, outcome, deps.push);
  return outcome;
}

/** The `claude_turn` done / failed frame of a reply written here (no text: the apps re-read the thread). */
async function announceCoachReply(
  env: CoachEnv,
  messageId: string,
  status: 'done' | 'failed',
  push?: CoachReplyDeps['push'],
): Promise<void> {
  try {
    const row = await env.DB
      .prepare('SELECT m.conversation_id, m.error, c.user_id FROM coach_messages m JOIN coach_conversations c ON c.id = m.conversation_id WHERE m.id = ?')
      .bind(messageId)
      .first<{ conversation_id: string; error: string | null; user_id: string }>();
    if (!row) return;
    const event: ClaudeTurnEvent = {
      type: 'claude_turn',
      thread_id: row.conversation_id,
      message_id: messageId,
      seq: 1,
      status,
      ...(status === 'failed' && row.error ? { error: row.error } : {}),
    };
    if (push) await push(row.user_id, event);
    else await broadcastToUser({ CHAT_HUB: env.CHAT_HUB } as Pick<Env, 'CHAT_HUB'>, row.user_id, event);
  } catch (err) {
    console.error('[coach] reply announce failed', messageId, err instanceof Error ? err.message : err);
  }
}

async function writeCoachReply(env: CoachEnv, messageId: string, deps: CoachReplyDeps): Promise<CoachReplyOutcome> {
  const row = await env.DB
    .prepare(
      `SELECT m.*, c.user_id AS c_user_id, c.action AS c_action, c.kind AS c_kind, c.input_language AS c_input_language
         FROM coach_messages m JOIN coach_conversations c ON c.id = m.conversation_id
        WHERE m.id = ?`,
    )
    .bind(messageId)
    .first<CoachMessage & { c_user_id: string; c_action: CoachConversation['action']; c_kind?: string | null; c_input_language: string; attempts: number; checkpoint: string | null; answer_lang?: string | null }>();
  if (!row || row.status !== 'pending' || row.role !== 'assistant') return 'skipped';
  const claimed = await env.DB
    .prepare(`UPDATE coach_messages SET attempts = attempts + 1, started_at = datetime('now') WHERE id = ? AND status = 'pending'`)
    .bind(messageId)
    .run();
  if ((claimed.meta?.changes ?? 0) === 0) return 'skipped';
  const attempt = (row.attempts ?? 0) + 1;
  const userId = row.c_user_id;

  try {
    const stored = await db.getCoachMessages(env.DB, row.conversation_id);
    const index = stored.findIndex((m) => m.id === messageId);
    const before = index >= 0 ? stored.slice(0, index) : stored;

    if (row.content_type === 'analysis') {
      const input = before.find((m) => m.role === 'user')?.content ?? '';
      const analyse = deps.analyse === undefined ? defaultAnalyse(env) : deps.analyse;
      if (!analyse || !input) throw new StructuredCallError('The coach is not configured', false);
      const action = conversationAction({ action: row.c_action, input_language: row.c_input_language });
      // Translate after "Which do you mean?": the question just before his latest message is the one he answered.
      const clarification = action === 'translate' ? answeredClarification(before) : null;
      const analysis = await analyse(action, input, { userId, allowClarify: deps.allowClarify === true && !clarification, clarification });
      await finish(env.DB, messageId, JSON.stringify(analysis), null);
      return 'done';
    }

    if (row.content_type === MISTAKE_LESSON_CONTENT_TYPE) {
      const input = mistakeLessonInputOf(before);
      if (!input) throw new StructuredCallError('There is no correction to make a lesson about', false);
      const write = deps.mistakeLesson ?? defaultMistakeLesson(env);
      if (!write) throw new StructuredCallError('The coach is not configured', false);
      const lesson = await write(input, userId);
      await finish(env.DB, messageId, JSON.stringify(lesson), null);
      return 'done';
    }

    if ((row.c_kind === COACH_ASK_ACTION || row.c_action === COACH_ASK_ACTION) && row.content_type === 'text') {
      // "💬 Ask Claude": one plain reply in the turn's language (set on this row by the route).
      const ask = deps.ask === undefined ? defaultCoachAskReply(env) : deps.ask;
      if (!ask) throw new StructuredCallError('The coach is not configured', false);
      const turns = coachAskTurns(before);
      if (turns.length === 0 || turns[turns.length - 1].role !== 'user') throw new StructuredCallError('Nothing to answer', false);
      const language = row.answer_lang === 'en' ? 'en' : 'zh';
      const t0 = Date.now();
      const raw = await ask(turns, { kind: 'ask', language, userId, threadId: row.conversation_id });
      // Stored in the language it is WRITTEN in (shared/study/askClaude.ts `replyLanguage`): a Chinese reply
      // to a turn asked for English is 'zh' — word chips in the apps, and its 🎧 clip below.
      const written = replyLanguage(row.answer_lang, raw) === 'zh' ? 'zh' : language;
      const answer = storedAskAnswer(raw, written);
      await finish(env.DB, messageId, answer, null, written !== language ? written : undefined);
      // How long a reply takes (Jerome: "the first message is slow"): the model call, and since it was sent.
      const sent = Date.parse(`${(row.created_at || '').replace(' ', 'T')}${/Z$/.test(row.created_at || '') ? '' : 'Z'}`);
      console.log('[coach] ask reply', messageId, JSON.stringify({ model_ms: Date.now() - t0, since_sent_ms: Number.isFinite(sent) ? Date.now() - sent : null, turns: turns.length, language }));
      // 🎧 Listen first: the clip made now, so the hidden bubble plays the moment it lands.
      const clip = deps.askClip === undefined ? (env.E2E_TEST_MODE === 'true' ? null : (e: Env, text: string, v: { voiceId: string; speed: number }) => cachedConversationTTS(e, text, v)) : deps.askClip;
      if (clip && written === 'zh') {
        try {
          if ((await askSettings(env.DB, userId)).listening) await pregenerateAskClip(env as Env, { id: messageId, answer, answer_lang: written }, clip);
        } catch (err) {
          console.error('[coach] ask clip failed', messageId, err instanceof Error ? err.message : err);
        }
      }
      return 'done';
    }

    let cp = parseCheckpoint(row.checkpoint);
    if (!cp) {
      const chat = deps.chat === undefined ? defaultChat(env) : deps.chat;
      if (!chat) throw new StructuredCallError('The coach is not configured', false);
      const history = buildCoachHistory(before, await deckListFor(env.DB, userId));
      if (history.length === 0 || history[history.length - 1].role !== 'user') throw new StructuredCallError('Nothing to answer', false);
      const out = await chat(history, { db: env.DB, userId, threadId: row.conversation_id });
      assertCoachReplyComplete(out.answer);
      cp = { answer: out.answer, actions: out.toolActions, applied: 0, results: readOnlyResults(out.readOnlyToolCalls) };
      await saveCheckpoint(env.DB, messageId, cp);
    }
    const apply = deps.apply ?? defaultApply(env as Env);
    await applyCheckpointed(cp, (action) => apply(userId, action), (next) => saveCheckpoint(env.DB, messageId, next));
    await finish(env.DB, messageId, cp.answer, cp.results.length ? JSON.stringify(cp.results) : null);
    return 'done';
  } catch (err) {
    const retryable = isRetryableCoachError(err);
    console.error('[coach] reply failed', messageId, `attempt ${attempt}`, err instanceof Error ? err.message : err);
    if (retryable && attempt < COACH_REPLY_MAX_ATTEMPTS) return 'retry';
    await env.DB
      .prepare(`UPDATE coach_messages SET status = 'failed', error = ?, updated_at = ${NOW_ISO} WHERE id = ? AND status = 'pending'`)
      .bind(readableError(err, retryable, row.content_type), messageId)
      .run();
    return 'failed';
  }
}

async function saveCheckpoint(database: D1Database, messageId: string, cp: Checkpoint): Promise<void> {
  await database.prepare(`UPDATE coach_messages SET checkpoint = ? WHERE id = ? AND status = 'pending'`).bind(JSON.stringify(cp), messageId).run();
}

async function finish(database: D1Database, messageId: string, body: string, toolResults: string | null, answerLang?: 'zh' | 'en'): Promise<void> {
  await database
    .prepare(
      `UPDATE coach_messages SET content = ?, tool_results = ?, status = NULL, error = NULL, checkpoint = NULL,
              updated_at = ${NOW_ISO}${answerLang ? ', answer_lang = ?' : ''}
        WHERE id = ? AND status = 'pending'`,
    )
    .bind(body, toolResults, ...(answerLang ? [answerLang] : []), messageId)
    .run();
  // The thread's inbox fields + one unread reply (claude-agent/store.ts; touch also bumps updated_at).
  const conv = await database.prepare('SELECT conversation_id FROM coach_messages WHERE id = ?').bind(messageId).first<{ conversation_id: string }>();
  if (conv) await touchThreadStatement(database, conv.conversation_id, 1).run();
}

/** Back to pending for another go (Retry); the checkpoint is kept so finished tool actions don't run twice. */
export async function retryCoachReply(database: D1Database, messageId: string): Promise<boolean> {
  const res = await database
    .prepare(`UPDATE coach_messages SET status = 'pending', error = NULL, attempts = 0, started_at = NULL, lease_until = NULL, updated_at = ${NOW_ISO} WHERE id = ? AND status = 'failed'`)
    .bind(messageId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/**
 * "Open in Coach" from a chat message (docs/CHAT.md "Chat ↔ Coach"): the ✏️ Check analysis its stored
 * auto-check already is — my own message, not deleted, the check about this very text — so the thread shows
 * it at once with no Claude call. Null otherwise (a check with no stored result, Explain, someone else's
 * message): the reply is written as usual. Used by `POST /api/claude/threads` and the old Coach route.
 */
export async function chatMessageCheckSeed(
  database: D1Database,
  userId: string,
  chatMessageId: string,
  action: CoachAction,
  input: string,
): Promise<CoachAnalysis | null> {
  if (action !== 'check') return null;
  const row = await database
    .prepare('SELECT sender_id, content, attachment, auto_check, deleted_at FROM messages WHERE id = ?')
    .bind(chatMessageId)
    .first<{ sender_id: string; content: string; attachment: string | null; auto_check: string | null; deleted_at: string | null }>();
  if (!row || row.sender_id !== userId || row.deleted_at) return null;
  const checkedText = autoCheckText({ content: row.content, attachment: parseStoredAttachment(row.attachment) });
  const stored = parseAutoCheck(row.auto_check, checkedText);
  return stored && checkedText.trim() === input.trim() ? coachAnalysisFromAutoCheck(stored) : null;
}
