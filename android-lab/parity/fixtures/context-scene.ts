/**
 * 💬 Context mode (shared/context-scene): the card's word inside a scene's lines (sceneWordOf / sceneWordLines /
 * sceneLineParts), whether a stored scene still fits the card, the clips it plays (a mini lesson conversation's, resolved
 * per provider), the constants and the words on screen. Writes context-scene.json; checked by core ContextSceneParityTest.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTEXT_MODE_COPY, SCENE_ASK_BATCH, SCENE_ASK_MAX, SCENE_DAYS_AHEAD, SCENE_LINE_MAX_HAN, SCENE_LINE_STEPS, SCENE_MAX_LINES, SCENE_MIN_LINES, SCENE_POLL_MS, SCENE_WAIT_MS, SCENES_PER_CARD,
  readSceneId, sceneFits, sceneId, sceneIds, sceneOrder, sceneLessonSpec, sceneLineParts, sceneWordLines, sceneWordOf, scenesToAsk, type ContextScene,
} from '../../../shared/context-scene';
import { lessonAudioClips } from '../../../shared/lesson/audioClips';
import { DEFAULT_CONVERSATION_AUDIO_PREFS, resolveConversationAudio } from '../../../shared/lesson/conversationAudio';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: context-scene <out-dir>');
mkdirSync(OUT, { recursive: true });

const scene = (note_id: string, word: string, hanzi: string[], image_key: string | null = null): ContextScene => ({
  id: note_id,
  note_id,
  word,
  situation: 'Two friends meet after work.',
  speakers: [{ name: 'Receptionist', voice: 'female' }, { name: 'Guest', voice: 'male' }],
  lines: hanzi.map((h, i) => ({ speaker: i % 2, hanzi: h, pinyin: `p${i}`, english: `e${i}` })),
  image_key,
});

const scenes: ContextScene[] = [
  scene('n1', '打扫', ['房间打扫好了吗？', '还没有，正在打扫。', '那我先去吃饭。'], 'note-images/a.png'),
  scene('n2', '你吃饭了吗？', ['你好！', '你吃饭了吗？我请你。', '还没有，走吧。']),
  scene('n3', '看看', ['看看看看', '我看看。', '好。']),
  scene('n4', '𠮷野家', ['我们去𠮷野家吧。', '𠮷野家？好啊！', '走。']),
  scene('n5', '油', ['没有了。', '那走吧。', '好。']),
  scene('n6', '', ['你好。', '再见。', '好。']),
  scene('n7', '房子 ', ['这个房子很大。', '是啊，房子 不错。', '']),
];

const WORDS = [
  '打扫', ' 打扫 ', '打扫。', '你吃饭了吗？', '你吃饭了吗', '你吃饭了吗?!', '看看', '𠮷野家', '油', '', '   ', '。', '？！', '好，', '好、 ', '好\u3000', '\u00a0好\ufeff',
  '好\u2003。\n', '好;', '好；', '好.', '好…', 'OK!', '一,二,', '好\u0085', '好\u001c', '好\u200b', '房子',
];

const words = WORDS.map((w) => ({ hanzi: w, word: sceneWordOf(w) }));
const lines = scenes.flatMap((s, i) => WORDS.map((w) => ({ scene: i, word: w, at: sceneWordLines(s, w) })));
const LINES = [...new Set([...scenes.flatMap((s) => s.lines.map((l) => l.hanzi)), '好', '好好好', '不好，好。', ''])];
const parts = LINES.flatMap((l) => WORDS.map((w) => ({ line: l, word: w, parts: sceneLineParts(l, w) })));
const fits = [...scenes.map((_, i) => i), null].flatMap((i) => WORDS.map((w) => ({ scene: i, hanzi: w, fits: sceneFits(i === null ? null : scenes[i], w) })));

const ctxs = [
  { provider: 'minimax' as const, default_speed: 0.85, enabled: null, prefs: DEFAULT_CONVERSATION_AUDIO_PREFS },
  { provider: 'azure' as const, default_speed: 0.75, enabled: null, prefs: { ...DEFAULT_CONVERSATION_AUDIO_PREFS, speed: 0.6, delivery: 'calm' as const } },
];
const clips = scenes.flatMap((s, i) => ctxs.map((ctx) => ({ scene: i, ctx, clips: lessonAudioClips(sceneLessonSpec(s), (ex) => resolveConversationAudio(ex, ctx)) })));

// Which notes of a session ask for a conversation, and which wait for it.
const TYPES = ['hanzi_to_meaning', 'audio_to_hanzi', 'meaning_to_hanzi', 'audio_to_hanzi'];
const sessionCards = (n: number, seed: number) => Array.from({ length: n }, (_, i) => ({
  note_id: `s${(i * 11 + seed) % Math.max(1, Math.floor(n * 0.7))}`, card_type: TYPES[(i + seed) % 4], queue: [0, 2, 1, 0, 3, 2][(i * 5 + seed) % 6],
}));
const asks = [0, 1, 4, 9, 30, 90, 400].flatMap((n) => [0, 1, 2].map((seed) => {
  const cards = sessionCards(n, seed);
  const have = [...new Set(cards.map((c) => c.note_id))].filter((_, i) => seed > 0 && i % (seed + 2) === 0);
  return { cards, have, ...scenesToAsk(cards, new Set(have)) };
}));

// Which of a card's scenes plays today: every mix of never / today / earlier days, for one, two and three of them.
const DAYS = ['', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
const orders = [1, 2, 3].flatMap((count) => {
  const ids = sceneIds('n1').slice(0, count);
  return Array.from({ length: DAYS.length ** count }, (_, k) => {
    const shown = Object.fromEntries(ids.flatMap((id, i) => {
      const day = DAYS[Math.floor(k / DAYS.length ** i) % DAYS.length];
      return day ? [[id, day]] : [];
    }));
    return { ids, shown, order: sceneOrder(ids.map((id) => ({ id })), shown, '2027-01-03').map((s) => s.id) };
  });
});
const ids = ['n1', 'a-b', 'n~1', 'n~x', 'n~2', 'n~2~3', '~2', ''].flatMap((n) => [{ id: n, note: readSceneId(n).noteId }, ...[1, 2, 3].map((i) => ({ id: sceneId(n, i), note: readSceneId(sceneId(n, i)).noteId }))]);

writeFileSync(join(OUT, 'context-scene.json'), JSON.stringify({
  constants: { min: SCENE_MIN_LINES, max: SCENE_MAX_LINES, han: SCENE_LINE_MAX_HAN, days: SCENE_DAYS_AHEAD, steps: SCENE_LINE_STEPS, wait: SCENE_WAIT_MS, poll: SCENE_POLL_MS, askMax: SCENE_ASK_MAX, askBatch: SCENE_ASK_BATCH, perCard: SCENES_PER_CARD },
  copy: CONTEXT_MODE_COPY,
  scenes, words, lines, parts, fits, clips, asks, orders, ids,
}));
