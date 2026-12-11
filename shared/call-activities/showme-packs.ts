/**
 * 👉 Show me (指一指) — the packs (DATA; the rules are ./showme.ts). Every prompt works in a room (in person) and on
 * camera (in a call): things most people have to hand (a phone, a cup, a pen, a book), colours, shapes, the body.
 * Levels get harder: colours & shapes → positions & directions → relative clauses (的 + a clause).
 * The Lab app reads them from `NewGames.kt` (generated: android-lab/parity/gen-new-games.ts).
 */

import type { ActivityWord, ShowMeSpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });

const CALLER_PHRASES: ActivityWord[] = [
  w('准备好了吗？', 'Zhǔnbèi hǎo le ma?', 'Ready?'),
  w('对了！', 'Duì le!', 'That’s right!'),
  w('不对，再试试。', 'Bú duì, zài shìshi.', 'Not quite — try again.'),
  w('我再说一遍。', 'Wǒ zài shuō yí biàn.', 'I’ll say it again.'),
  w('快一点儿！', 'Kuài yìdiǎnr!', 'A bit faster!'),
  w('很好，下一个。', 'Hěn hǎo, xià yí gè.', 'Very good — next one.'),
];

export const SHOWME_BEGINNER: ShowMeSpec = {
  id: 'showme-beginner',
  kind: 'showme',
  title: 'Show me: colours, body, where',
  title_zh: '指一指',
  level: 'beginner',
  topic: 'Listening',
  summary: 'One reads things to find or do in Chinese; the other only listens — and does it, in the room or on camera.',
  role_names: { a: 'Doer', b: 'Caller' },
  tutor_role: 'b',
  category: 'drills',
  emoji: '👉',
  seconds: 120,
  levels: [
    {
      title: w('颜色和形状', 'yánsè hé xíngzhuàng', 'Colours & shapes'),
      prompts: [
        w('找一个红色的东西。', 'Zhǎo yí gè hóngsè de dōngxi.', 'Find something red.'),
        w('给我看一个蓝色的东西。', 'Gěi wǒ kàn yí gè lánsè de dōngxi.', 'Show me something blue.'),
        w('拿一个圆的东西。', 'Ná yí gè yuán de dōngxi.', 'Pick up something round.'),
        w('指一指白色的东西。', 'Zhǐ yi zhǐ báisè de dōngxi.', 'Point to something white.'),
        w('找一个方的东西。', 'Zhǎo yí gè fāng de dōngxi.', 'Find something square.'),
        w('给我看一个黑色的东西。', 'Gěi wǒ kàn yí gè hēisè de dōngxi.', 'Show me something black.'),
        w('拿一个绿色的东西。', 'Ná yí gè lǜsè de dōngxi.', 'Pick up something green.'),
      ],
    },
    {
      title: w('数字和身体', 'shùzì hé shēntǐ', 'Numbers & your body'),
      prompts: [
        w('举起两只手。', 'Jǔqǐ liǎng zhī shǒu.', 'Raise both hands.'),
        w('摸一下你的鼻子。', 'Mō yíxià nǐ de bízi.', 'Touch your nose.'),
        w('伸出三个手指。', 'Shēnchū sān gè shǒuzhǐ.', 'Hold up three fingers.'),
        w('拍四下手。', 'Pāi sì xià shǒu.', 'Clap four times.'),
        w('指一指你的眼睛。', 'Zhǐ yi zhǐ nǐ de yǎnjing.', 'Point to your eyes.'),
        w('站起来，再坐下。', 'Zhàn qǐlai, zài zuòxia.', 'Stand up, then sit down again.'),
        w('把右手放在头上。', 'Bǎ yòushǒu fàng zài tóu shang.', 'Put your right hand on your head.'),
      ],
    },
    {
      title: w('放在哪儿', 'fàng zài nǎr', 'Where it goes'),
      prompts: [
        w('把手机放在杯子左边。', 'Bǎ shǒujī fàng zài bēizi zuǒbian.', 'Put your phone to the left of the cup.'),
        w('把笔放在书上面。', 'Bǎ bǐ fàng zài shū shàngmiàn.', 'Put a pen on top of the book.'),
        w('把杯子放在桌子中间。', 'Bǎ bēizi fàng zài zhuōzi zhōngjiān.', 'Put the cup in the middle of the table.'),
        w('指一指你右边的东西。', 'Zhǐ yi zhǐ nǐ yòubian de dōngxi.', 'Point to something on your right.'),
        w('把手机放在书下面。', 'Bǎ shǒujī fàng zài shū xiàmiàn.', 'Put your phone under the book.'),
        w('把两支笔放在一起。', 'Bǎ liǎng zhī bǐ fàng zài yìqǐ.', 'Put two pens together.'),
      ],
    },
  ],
  caller_phrases: CALLER_PHRASES,
};

export const SHOWME_INTERMEDIATE: ShowMeSpec = {
  id: 'showme-intermediate',
  kind: 'showme',
  title: 'Show me: directions, steps, which one',
  title_zh: '指一指：难一点儿',
  level: 'intermediate',
  topic: 'Listening',
  summary: 'Harder things to find or do — directions, two steps in a row, “the thing that …” — the doer only listens.',
  role_names: { a: 'Doer', b: 'Caller' },
  tutor_role: 'b',
  category: 'drills',
  emoji: '👉',
  seconds: 150,
  levels: [
    {
      title: w('方向和位置', 'fāngxiàng hé wèizhì', 'Directions & positions'),
      prompts: [
        w('指一指离你最远的窗户。', 'Zhǐ yi zhǐ lí nǐ zuì yuǎn de chuānghu.', 'Point to the window farthest from you.'),
        w('指一指门在哪儿。', 'Zhǐ yi zhǐ mén zài nǎr.', 'Point to where the door is.'),
        w('往左转，再往右转。', 'Wǎng zuǒ zhuǎn, zài wǎng yòu zhuǎn.', 'Turn left, then turn right.'),
        w('把手机翻过来。', 'Bǎ shǒujī fān guòlai.', 'Turn your phone over.'),
        w('把杯子放在你和手机中间。', 'Bǎ bēizi fàng zài nǐ hé shǒujī zhōngjiān.', 'Put the cup between you and your phone.'),
        w('指一指你后面的东西。', 'Zhǐ yi zhǐ nǐ hòumiàn de dōngxi.', 'Point to something behind you.'),
        w('把书斜着放。', 'Bǎ shū xiézhe fàng.', 'Put the book down at a slant.'),
      ],
    },
    {
      title: w('先做这个，再做那个', 'xiān zuò zhège, zài zuò nàge', 'First this, then that'),
      prompts: [
        w('先拿起笔，再把它放在书旁边。', 'Xiān náqǐ bǐ, zài bǎ tā fàng zài shū pángbiān.', 'First pick up a pen, then put it next to the book.'),
        w('打开一本书，翻到第十页。', 'Dǎkāi yì běn shū, fān dào dì shí yè.', 'Open a book and turn to page ten.'),
        w('把三样东西从大到小排好。', 'Bǎ sān yàng dōngxi cóng dà dào xiǎo páihǎo.', 'Line up three things from biggest to smallest.'),
        w('先摸一下桌子，再摸一下头。', 'Xiān mō yíxià zhuōzi, zài mō yíxià tóu.', 'First touch the table, then touch your head.'),
        w('把手机拿起来，看一下时间，再放下。', 'Bǎ shǒujī ná qǐlai, kàn yíxià shíjiān, zài fàngxia.', 'Pick up your phone, check the time, then put it down.'),
        w('闭上眼睛，数到五，再睁开。', 'Bìshang yǎnjing, shǔ dào wǔ, zài zhēngkāi.', 'Close your eyes, count to five, then open them.'),
      ],
    },
    {
      title: w('什么样的东西', 'shénmeyàng de dōngxi', 'Which thing?'),
      prompts: [
        w('拿一个比手机大的东西。', 'Ná yí gè bǐ shǒujī dà de dōngxi.', 'Pick up something bigger than your phone.'),
        w('给我看一个可以写字的东西。', 'Gěi wǒ kàn yí gè kěyǐ xiě zì de dōngxi.', 'Show me something you can write with.'),
        w('指一指你今天用过的东西。', 'Zhǐ yi zhǐ nǐ jīntiān yòngguo de dōngxi.', 'Point to something you’ve used today.'),
        w('找一个不是方的东西。', 'Zhǎo yí gè bú shì fāng de dōngxi.', 'Find something that isn’t square.'),
        w('拿一个比你的手小的东西。', 'Ná yí gè bǐ nǐ de shǒu xiǎo de dōngxi.', 'Pick up something smaller than your hand.'),
        w('给我看一个你最喜欢的东西。', 'Gěi wǒ kàn yí gè nǐ zuì xǐhuan de dōngxi.', 'Show me a thing you really like.'),
        w('指一指离你最近的蓝色的东西。', 'Zhǐ yi zhǐ lí nǐ zuì jìn de lánsè de dōngxi.', 'Point to the blue thing closest to you.'),
      ],
    },
  ],
  caller_phrases: CALLER_PHRASES,
};

/** Easiest first (they join the catalogue in this order). */
export const SHOWME_PACKS: ShowMeSpec[] = [SHOWME_BEGINNER, SHOWME_INTERMEDIATE];
