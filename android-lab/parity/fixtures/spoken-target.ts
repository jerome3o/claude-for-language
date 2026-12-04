/**
 * "You said" against what he was trying to say (shared/study/productionSentence.ts `spokenTargetResult` /
 * `spokenTargetLabel`; Jerome, Dec 2026, 困惑: "I clicked on an example sentence on the previous screen and was trying to
 * say that, so I want to see it diffed against that"): which target (the picked example, else the card's word), the
 * verdict about the word in the example, the marks with the word's place, the screen-reader sentence — over the real
 * spoken check's verdict. Writes spoken-target.json; core SpokenTargetParityTest asserts ProductionSentence.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkSpokenAnswer } from '../../../shared/cards/answer';
import {
  PRODUCTION_EXAMPLE_LABEL, SPOKEN_TARGET_ANSWER_LABEL, spokenTargetLabel, spokenTargetResult,
} from '../../../shared/study/productionSentence';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: spoken-target <out-dir>');
mkdirSync(OUT, { recursive: true });

type Ex = { key: string; hanzi: string; pinyin?: string | null } | null;
interface Word { word: string; pinyin: string; alternatives?: string[]; examples: Ex[]; transcripts: string[] }

const WORDS: Word[] = [
  {
    // Jerome's card, with made-up examples (never his own data).
    word: '困惑', pinyin: 'kùnhuò',
    examples: [
      null,
      { key: 's1', hanzi: '对这件事感到很困惑。', pinyin: 'Duì zhè jiàn shì gǎndào hěn kùnhuò.' },
      { key: 's2', hanzi: '  这道数学题让我很困惑。 ', pinyin: null },
      { key: 's3', hanzi: '他困惑地看着我。', pinyin: '  ' },
      { key: 's4', hanzi: '', pinyin: null },
    ],
    transcripts: [
      '对这件事感觉很混乱', '对这件事感觉很混乱。', '对这件事感到很困惑', '这道数学题让我很混乱', '这道数学题让我很', '这道数学题让我很昆火',
      '这道数学题让我很困惑。', '这个问题让我很困惑', '他看着我', '他混乱地看着我', '困惑', '困惑。', '昆火', '我很困惑', '', '   ', 'hello',
      '对这件事感到很困难', '这道数学题让我很困很惑',
    ],
  },
  {
    word: '银行', pinyin: 'yínháng',
    examples: [
      null,
      { key: 'n-card', hanzi: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔ qián.' },
      { key: 's1', hanzi: '银行几点开门？', pinyin: 'Yínháng jǐ diǎn kāimén?' },
    ],
    transcripts: ['我去商店买东西。', '我要去银行拿钱。', '我去银行取钱。', '银行', '我去银杭取钱', '我去取钱', '几点开门', '商店几点开门', '银行几点关门？', '我去'],
  },
  {
    word: '一块儿', pinyin: 'yíkuàir', alternatives: ['一起'],
    examples: [null, { key: 'a', hanzi: '我们一起去吧。', pinyin: null }, { key: 'b', hanzi: '我们一块儿去吧。', pinyin: null }],
    transcripts: ['我们一起去吧', '我们一块去吧', '我们去吧', '我们一会儿去吧', '一块儿'],
  },
];

const cases = [] as unknown[];
for (const cardType of ['meaning_to_hanzi', 'audio_to_hanzi']) for (const w of WORDS) for (const example of w.examples) for (const transcript of w.transcripts) {
  const verdict = checkSpokenAnswer(transcript, w.word, w.alternatives ?? [], w.pinyin);
  const r = spokenTargetResult({ cardType, word: w.word, wordPinyin: w.pinyin, alternatives: w.alternatives, transcript, verdict, example });
  cases.push({
    cardType, word: w.word, pinyin: w.pinyin, alternatives: w.alternatives ?? [], example, transcript, verdict,
    result: {
      target: r.target, state: r.state, accepted: r.accepted, chip: r.chip, icon: r.icon, coach: r.coach,
      chars: r.chars.map((c) => c.char), marks: r.chars.map((c) => c.mark), word: r.chars.map((c) => c.word),
      showTarget: r.showTarget, use: r.use, instead: r.instead,
    },
    label: spokenTargetLabel(r, ' tā pīnyīn '),
    labelPlain: spokenTargetLabel(r),
  });
}
// Every verdict over the same take and example (the word is never re-checked here).
const verdicts = (['exact', 'punctuation_only', 'equivalent', 'alternative', 'sound', 'contains', 'dropped', 'close', 'wrong'] as const).map((verdict) => {
  const example = { key: 's1', hanzi: '对这件事感到很困惑。', pinyin: null };
  const r = spokenTargetResult({ cardType: 'meaning_to_hanzi', word: '困惑', transcript: '对这件事感觉很混乱', verdict, example });
  return { verdict, kind: r.target.kind, state: r.state, accepted: r.accepted, chip: r.chip, icon: r.icon, use: r.use, showTarget: r.showTarget, label: spokenTargetLabel(r) };
});

writeFileSync(join(OUT, 'spoken-target.json'), JSON.stringify({
  labels: { example: PRODUCTION_EXAMPLE_LABEL, answer: SPOKEN_TARGET_ANSWER_LABEL },
  cases, verdicts,
}));
