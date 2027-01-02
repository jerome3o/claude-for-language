/**
 * 💬 Context mode on listening cards (an experiment; docs/STUDY_SESSION.md "Context mode"): instead of sentences on their
 * own, an audio → hanzi card shows a picture of a situation and plays a short, natural conversation between two people in
 * which the card's word is said. Jerome, Jan 2027: "there's literally so many homophones that it's hard to even
 * understand what's being said without context".
 *
 * Pure rules shared by the worker (services/context-scenes.ts writes and checks a scene), the web app and the Lab app
 * (`core/…/ContextScene.kt`, parity-tested by android-lab/parity/fixtures/context-scene.ts).
 */
import type { ConversationExerciseSpec, CustomLessonSpec } from '../lesson/types';
import { sentenceScriptProblem } from '../cards/sentenceScript';

export interface SceneSpeaker {
  /** Who they are, in English ("Receptionist"): shown before the answer, so it never says what the word means. */
  name: string;
  voice: 'female' | 'male';
}

export interface SceneLine {
  /** 0 | 1, the index in `speakers`. */
  speaker: number;
  hanzi: string;
  pinyin: string;
  english: string;
}

/** What the model writes and the server stores as JSON. */
export interface SceneText {
  /** One short English line that sets the scene, shown before the answer. */
  situation: string;
  speakers: SceneSpeaker[];
  lines: SceneLine[];
}

/** One of a note's scenes as a device gets it. */
export interface ContextScene extends SceneText {
  /** `sceneId(note_id, n)`. */
  id: string;
  note_id: string;
  /** The note's hanzi the scene was written for: once the card's text was edited, the scene no longer fits. */
  word: string;
  /** The picture (an R2 key, public); null while it is being drawn or when it couldn't be. */
  image_key: string | null;
}

export const SCENE_MIN_LINES = 3;
export const SCENE_MAX_LINES = 6;
/** The longest a line may be (Chinese characters), so it can be followed by ear; a long word adds its own length. */
export const SCENE_LINE_MAX_HAN = 20;
/** A line on the answer side opens one tap at a time: the Chinese, the pinyin, the English. One more tap closes it. */
export const SCENE_LINE_STEPS = 3;
/** Cards coming up in this many days get a scene. */
export const SCENE_DAYS_AHEAD = 5;

// ---------------------------------------------------------------- a different one each time

/**
 * A card gets this many, one at a time: the next is written once he has met the last and the card is coming up again
 * (worker services/context-scenes.ts). Jerome, Jan 2027: "maybe just make 3 or so, and then every time the card shows up
 * … it shows a different one".
 */
export const SCENES_PER_CARD = 3;

/** The n-th scene of a note (1 …); the first has the note's own id. */
export function sceneId(noteId: string, n: number): string {
  return n <= 1 ? noteId : `${noteId}~${n}`;
}

export function sceneIds(noteId: string): string[] {
  return Array.from({ length: SCENES_PER_CARD }, (_, i) => sceneId(noteId, i + 1));
}

/** The note and the n of a scene's id. */
export function readSceneId(id: string): { noteId: string; n: number } {
  const at = id.lastIndexOf('~');
  const n = at < 0 ? NaN : Number(id.slice(at + 1));
  return Number.isInteger(n) && n > 1 ? { noteId: id.slice(0, at), n } : { noteId: id, n: 1 };
}

/**
 * A card's scenes (given first to last) in the order to offer them; the first one usable is played. `shown` = the study
 * day (YYYY-MM-DD) each was last played on this device. All day it is the same one, so a card that comes back after
 * Again can be learned from it; the next day one he hasn't heard, the newest first (an older one without a mark may have
 * been heard before the marks were kept), then the one heard longest ago.
 */
export function sceneOrder<S extends { id: string }>(scenes: readonly S[], shown: Readonly<Record<string, string>>, today: string): S[] {
  const at = (s: S) => shown[s.id] ?? '';
  const now = scenes.filter((s) => at(s) === today);
  const unheard = scenes.filter((s) => !at(s)).reverse();
  const heard = scenes.filter((s) => at(s) && at(s) !== today).sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
  return [...now, ...unheard, ...heard];
}

// ---------------------------------------------------------------- new cards wait for theirs

/** A new listening card steps aside this long at most for its conversation, counted from the ask. */
export const SCENE_WAIT_MS = 4 * 60_000;
/** While one is awaited the device looks for it this often. */
export const SCENE_POLL_MS = 15_000;
/** The most notes one session asks for at a time, and per request. */
export const SCENE_ASK_MAX = 40;
export const SCENE_ASK_BATCH = 20;

/**
 * With Context mode on: which notes of the session's cards to ask a conversation for (`have` = the notes that have one
 * here), the new cards first, and which of them wait for it (`wait`: their NEW / REVIEW cards come after everything
 * else, like a fresh word's, shared/decks/fresh-cards.ts). Only a NEW listening card waits: one he has met before is
 * shown when it is due. Jerome, Jan 2027: "delay shuffling those cards in until they've got the context cards".
 */
export function scenesToAsk(
  cards: ReadonlyArray<{ note_id: string; card_type: string; queue: number }>, have: ReadonlySet<string>,
): { ask: string[]; wait: string[] } {
  const without = cards.filter((c) => c.card_type === 'audio_to_hanzi' && !have.has(c.note_id));
  const wait = [...new Set(without.filter((c) => c.queue === 0).map((c) => c.note_id))].slice(0, SCENE_ASK_MAX);
  const ask = [...new Set([...wait, ...without.map((c) => c.note_id)])].slice(0, SCENE_ASK_MAX);
  return { ask, wait };
}

export const CONTEXT_MODE_COPY = {
  chip: 'Context',
  title: 'Context mode',
  hint: 'Listening cards play a short conversation with a picture, so you hear the word where people say it.',
  on: 'Context mode is on',
  off: 'Context mode is off',
  play: '▶ Play the conversation',
  again: '↻ Play again',
  stop: '■ Stop',
  word: '▶ The word',
  wordLine: 'The word is in this line',
  missing: 'No conversation for this word yet. One is on its way.',
  missingOffline: 'No conversation for this word on this phone yet.',
  answer: 'The conversation',
  showAll: 'Show all',
  hideAll: 'Hide all',
  /** What the next tap on a line of the answer brings, by how much of it is open (`SCENE_LINE_STEPS`). */
  tapHanzi: 'Tap to reveal',
  tapPinyin: 'Tap for pinyin',
  tapEnglish: 'Tap for English',
} as const;

const HAN = /\p{Script=Han}/u;

export function hanCount(text: string): number {
  return Array.from(text).filter((c) => HAN.test(c)).length;
}

/** The card's text as it is looked for inside a line: a sentence card loses its closing punctuation. */
export function sceneWordOf(hanzi: string): string {
  return hanzi.trim().replace(/[。！？!?，,；;、\s]+$/u, '');
}

/** The lines the word is said in (indexes). */
export function sceneWordLines(scene: Pick<SceneText, 'lines'>, word: string): number[] {
  const w = sceneWordOf(word);
  if (!w) return [];
  return scene.lines.flatMap((l, i) => (l.hanzi.includes(w) ? [i] : []));
}

export interface ScenePart {
  text: string;
  /** Where it starts in the line (UTF-16). */
  start: number;
  word: boolean;
}

/** A line cut at the card's word, for marking it on the answer side. */
export function sceneLineParts(hanzi: string, word: string): ScenePart[] {
  const w = sceneWordOf(word);
  if (!w) return hanzi ? [{ text: hanzi, start: 0, word: false }] : [];
  const out: ScenePart[] = [];
  let from = 0;
  for (;;) {
    const at = hanzi.indexOf(w, from);
    if (at < 0) break;
    if (at > from) out.push({ text: hanzi.slice(from, at), start: from, word: false });
    out.push({ text: w, start: at, word: true });
    from = at + w.length;
  }
  if (from < hanzi.length) out.push({ text: hanzi.slice(from), start: from, word: false });
  return out;
}

/** Does this scene still belong to the card (its text wasn't edited since)? */
export function sceneFits(scene: Pick<ContextScene, 'word' | 'lines'> | null | undefined, hanzi: string): boolean {
  return !!scene && sceneWordOf(scene.word) === sceneWordOf(hanzi) && sceneWordLines(scene, hanzi).length > 0;
}

/** The scene as a mini lesson's conversation: its voices, speed and clips are resolved exactly like one. */
export function sceneConversation(scene: SceneText): ConversationExerciseSpec {
  return { type: 'conversation', situation: scene.situation, speakers: scene.speakers, lines: scene.lines, questions: [] };
}

/** The same, wrapped as a lesson for the code that takes a whole spec (the clip list). */
export function sceneLessonSpec(scene: SceneText): CustomLessonSpec {
  return { title: 'Context', sections: [{ title: 'Context', exercises: [sceneConversation(scene)] }] } as unknown as CustomLessonSpec;
}

// ---------------------------------------------------------------- does the scene give the answer away?

const GLOSS_STOP = new Set(
  ('the and for with that this from into onto over out off not are was were been being have has had can could will would '
    + 'you your his her its their our who what when where which how one ones some any all use used using make made get '
    + 'someone somebody something sth smb also esp usually etc very more most than then there here about like kind sort '
    + 'person people thing things word verb noun adjective adverb classifier measure').split(' '),
);

/** A rough English stem: enough for clean / cleaning / cleaned, photographer / photographers. */
function stem(word: string): string {
  let w = word.toLowerCase();
  for (const end of ['ing', 'ies', 'ed', 'es', 's', 'ly', 'e']) {
    if (w.length - end.length >= 3 && w.endsWith(end)) {
      w = w.slice(0, -end.length);
      break;
    }
  }
  return w;
}

/** The words of the card's English that `text` says (a scene shown before the answer must say none). */
export function sceneGiveaways(text: string, english: string): string[] {
  const words = (s: string) => s.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const gloss = new Set(words(english).filter((w) => !GLOSS_STOP.has(w)).map(stem));
  return [...new Set(words(text).filter((w) => !GLOSS_STOP.has(w) && gloss.has(stem(w))))];
}

/** What is wrong with a scene for this card ([] = use it). The messages go back to the model that wrote it. */
export function sceneProblems(scene: SceneText, card: { hanzi: string; english: string }): string[] {
  const out: string[] = [];
  const word = sceneWordOf(card.hanzi);
  const limit = SCENE_LINE_MAX_HAN + Math.max(0, hanCount(word) - 2);
  if (!scene.situation || scene.situation.length > 140 || HAN.test(scene.situation)) out.push('situation must be one short English line with no Chinese in it');
  if (scene.speakers.length !== 2) out.push('there must be exactly two speakers');
  else if (scene.speakers[0].voice === scene.speakers[1].voice) out.push('one speaker must be female and the other male');
  if (scene.speakers.some((s) => !s.name || s.name.length > 30 || HAN.test(s.name))) out.push('each speaker needs a short English name for who they are');
  if (scene.lines.length < SCENE_MIN_LINES || scene.lines.length > SCENE_MAX_LINES) out.push(`there must be ${SCENE_MIN_LINES} to ${SCENE_MAX_LINES} lines`);
  if (new Set(scene.lines.map((l) => l.speaker)).size !== 2 || scene.lines.some((l) => l.speaker !== 0 && l.speaker !== 1)) out.push('both speakers must speak (speaker is 0 or 1)');
  scene.lines.forEach((l, i) => {
    const n = i + 1;
    if (!l.hanzi || !l.pinyin || !l.english) out.push(`line ${n} needs hanzi, pinyin and english`);
    if (hanCount(l.hanzi) > limit) out.push(`line ${n} is too long to follow by ear (at most ${limit} characters)`);
    if (/[()（）[\]【】/|…_~]/.test(l.hanzi)) out.push(`line ${n} has a symbol the voice would read out`);
    const script = sentenceScriptProblem(l.hanzi, { word: card.hanzi });
    if (script) out.push(`line ${n}: ${script}`);
  });
  if (sceneWordLines(scene, card.hanzi).length === 0) out.push(`no line contains ${word} exactly as written`);
  const told = sceneGiveaways([scene.situation, ...scene.speakers.map((s) => s.name)].join(' '), card.english);
  if (told.length) out.push(`the situation or a speaker's name says what the word means (${told.join(', ')}): put it another way`);
  return out;
}
