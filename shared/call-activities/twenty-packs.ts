/**
 * ❓ Twenty questions (猜猜我是谁) — the packs (DATA; the rules are ./twenty.ts). Beginner: animals and everyday
 * things (HSK 1–2 words); intermediate: people, places and bigger words (HSK 3–4). Every secret has 2–4 facts the
 * answerer can lean on; the question helper gives the guesser whole yes / no questions to change a word in.
 * The Lab app reads them from `NewGames.kt` (generated: android-lab/parity/gen-new-games.ts).
 */

import type { ActivityWord, TwentySecret, TwentySpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const secret = (s: TwentySecret): TwentySecret => s;

export const TWENTY_BEGINNER: TwentySpec = {
  id: 'twenty-animals-things',
  kind: 'twenty',
  title: 'Twenty questions: animals & things',
  title_zh: '猜猜我是谁',
  level: 'beginner',
  topic: 'Asking questions',
  summary: 'One has a secret animal or thing; the other asks yes / no questions in Chinese — 是 / 不是 — and guesses it in 20.',
  role_names: { a: 'Guesser', b: 'Answerer' },
  tutor_role: 'b',
  category: 'social',
  emoji: '❓',
  max_questions: 20,
  secrets: [
    secret({ id: 'panda', emoji: '🐼', hanzi: '熊猫', pinyin: 'xióngmāo', english: 'panda', group: 'animal', facts: [
      w('它是黑白的。', 'Tā shì hēibái de.', 'It’s black and white.'),
      w('它住在中国。', 'Tā zhù zài Zhōngguó.', 'It lives in China.'),
      w('它喜欢吃竹子。', 'Tā xǐhuan chī zhúzi.', 'It likes eating bamboo.'),
    ] }),
    secret({ id: 'cat', emoji: '🐱', hanzi: '猫', pinyin: 'māo', english: 'cat', group: 'animal', also: ['猫咪', '小猫'], facts: [
      w('很多人家里有它。', 'Hěn duō rén jiā li yǒu tā.', 'Lots of people have one at home.'),
      w('它会抓老鼠。', 'Tā huì zhuā lǎoshǔ.', 'It can catch mice.'),
      w('它比狗小。', 'Tā bǐ gǒu xiǎo.', 'It’s smaller than a dog.'),
    ] }),
    secret({ id: 'apple', emoji: '🍎', hanzi: '苹果', pinyin: 'píngguǒ', english: 'apple', group: 'thing', facts: [
      w('它是水果。', 'Tā shì shuǐguǒ.', 'It’s a fruit.'),
      w('它是红色的，也有绿色的。', 'Tā shì hóngsè de, yě yǒu lǜsè de.', 'It’s red — some are green.'),
      w('它是圆的。', 'Tā shì yuán de.', 'It’s round.'),
    ] }),
    secret({ id: 'phone', emoji: '📱', hanzi: '手机', pinyin: 'shǒujī', english: 'mobile phone', group: 'thing', facts: [
      w('每天都用它。', 'Měitiān dōu yòng tā.', 'You use it every day.'),
      w('它可以打电话。', 'Tā kěyǐ dǎ diànhuà.', 'You can make calls with it.'),
      w('它比书小。', 'Tā bǐ shū xiǎo.', 'It’s smaller than a book.'),
    ] }),
    secret({ id: 'teacher', emoji: '🧑‍🏫', hanzi: '老师', pinyin: 'lǎoshī', english: 'teacher', group: 'person', facts: [
      w('他在学校工作。', 'Tā zài xuéxiào gōngzuò.', 'Works at a school.'),
      w('他教学生。', 'Tā jiāo xuésheng.', 'Teaches students.'),
      w('他每天说很多话。', 'Tā měitiān shuō hěn duō huà.', 'Talks a lot every day.'),
    ] }),
    secret({ id: 'bike', emoji: '🚲', hanzi: '自行车', pinyin: 'zìxíngchē', english: 'bicycle', group: 'thing', also: ['单车'], facts: [
      w('它有两个轮子。', 'Tā yǒu liǎng gè lúnzi.', 'It has two wheels.'),
      w('你可以骑它。', 'Nǐ kěyǐ qí tā.', 'You can ride it.'),
      w('它不用油。', 'Tā bú yòng yóu.', 'It doesn’t need petrol.'),
    ] }),
    secret({ id: 'dog', emoji: '🐶', hanzi: '狗', pinyin: 'gǒu', english: 'dog', group: 'animal', also: ['小狗'], facts: [
      w('它是人的好朋友。', 'Tā shì rén de hǎo péngyou.', 'It’s a good friend to people.'),
      w('它会叫。', 'Tā huì jiào.', 'It barks.'),
      w('它喜欢出去玩儿。', 'Tā xǐhuan chūqu wánr.', 'It likes going out to play.'),
    ] }),
    secret({ id: 'hospital', emoji: '🏥', hanzi: '医院', pinyin: 'yīyuàn', english: 'hospital', group: 'place', facts: [
      w('病人去那儿。', 'Bìngrén qù nàr.', 'Sick people go there.'),
      w('那儿有很多医生。', 'Nàr yǒu hěn duō yīshēng.', 'There are lots of doctors there.'),
      w('它一直开门。', 'Tā yìzhí kāimén.', 'It’s always open.'),
    ] }),
  ],
  patterns: [
    w('它是动物吗？', 'Tā shì dòngwù ma?', 'Is it an animal?'),
    w('它是红色的吗？', 'Tā shì hóngsè de ma?', 'Is it red?'),
    w('它比手机大吗？', 'Tā bǐ shǒujī dà ma?', 'Is it bigger than a phone?'),
    w('它能吃吗？', 'Tā néng chī ma?', 'Can you eat it?'),
    w('它会飞吗？', 'Tā huì fēi ma?', 'Can it fly?'),
    w('它有腿吗？', 'Tā yǒu tuǐ ma?', 'Does it have legs?'),
    w('它在家里吗？', 'Tā zài jiā li ma?', 'Is it at home?'),
    w('你每天用它吗？', 'Nǐ měitiān yòng tā ma?', 'Do you use it every day?'),
    w('是熊猫吗？', 'Shì xióngmāo ma?', 'Is it a panda? (a guess)'),
  ],
};

export const TWENTY_INTERMEDIATE: TwentySpec = {
  id: 'twenty-people-places',
  kind: 'twenty',
  title: 'Twenty questions: people & places',
  title_zh: '猜猜我是谁：人和地方',
  level: 'intermediate',
  topic: 'Asking questions',
  summary: 'Secret people, places and things with bigger words — ask yes / no questions in Chinese and narrow it down in 20.',
  role_names: { a: 'Guesser', b: 'Answerer' },
  tutor_role: 'b',
  category: 'social',
  emoji: '❓',
  max_questions: 20,
  secrets: [
    secret({ id: 'great_wall', emoji: '🏯', hanzi: '长城', pinyin: 'Chángchéng', english: 'the Great Wall', group: 'place', facts: [
      w('它很长很长。', 'Tā hěn cháng hěn cháng.', 'It’s very, very long.'),
      w('它在中国北方。', 'Tā zài Zhōngguó běifāng.', 'It’s in the north of China.'),
      w('它有两千多年的历史。', 'Tā yǒu liǎngqiān duō nián de lìshǐ.', 'It’s more than two thousand years old.'),
    ] }),
    secret({ id: 'doctor', emoji: '🧑‍⚕️', hanzi: '医生', pinyin: 'yīshēng', english: 'doctor', group: 'person', also: ['大夫'], facts: [
      w('他在医院工作。', 'Tā zài yīyuàn gōngzuò.', 'Works in a hospital.'),
      w('他常常穿白色的衣服。', 'Tā chángcháng chuān báisè de yīfu.', 'Often wears white.'),
      w('他给病人看病。', 'Tā gěi bìngrén kàn bìng.', 'Treats patients.'),
    ] }),
    secret({ id: 'airport', emoji: '🛫', hanzi: '机场', pinyin: 'jīchǎng', english: 'airport', group: 'place', also: ['飞机场'], facts: [
      w('坐飞机要去那儿。', 'Zuò fēijī yào qù nàr.', 'You go there to fly.'),
      w('那儿人很多。', 'Nàr rén hěn duō.', 'It’s crowded.'),
      w('它一般离市中心比较远。', 'Tā yìbān lí shì zhōngxīn bǐjiào yuǎn.', 'It’s usually quite far from the centre.'),
    ] }),
    secret({ id: 'giraffe', emoji: '🦒', hanzi: '长颈鹿', pinyin: 'chángjǐnglù', english: 'giraffe', group: 'animal', facts: [
      w('它的脖子很长。', 'Tā de bózi hěn cháng.', 'Its neck is very long.'),
      w('它住在非洲。', 'Tā zhù zài Fēizhōu.', 'It lives in Africa.'),
      w('它比大象高。', 'Tā bǐ dàxiàng gāo.', 'It’s taller than an elephant.'),
    ] }),
    secret({ id: 'fridge', emoji: '🧊', hanzi: '冰箱', pinyin: 'bīngxiāng', english: 'fridge', group: 'thing', also: ['电冰箱'], facts: [
      w('它在厨房里。', 'Tā zài chúfáng li.', 'It’s in the kitchen.'),
      w('它里面很冷。', 'Tā lǐmiàn hěn lěng.', 'It’s cold inside.'),
      w('你把吃的放在里面。', 'Nǐ bǎ chī de fàng zài lǐmiàn.', 'You keep food in it.'),
    ] }),
    secret({ id: 'library', emoji: '📚', hanzi: '图书馆', pinyin: 'túshūguǎn', english: 'library', group: 'place', facts: [
      w('那儿有很多书。', 'Nàr yǒu hěn duō shū.', 'There are lots of books there.'),
      w('在那儿要安静。', 'Zài nàr yào ānjìng.', 'You have to be quiet there.'),
      w('你可以在那儿借书。', 'Nǐ kěyǐ zài nàr jiè shū.', 'You can borrow books there.'),
    ] }),
    secret({ id: 'police', emoji: '👮', hanzi: '警察', pinyin: 'jǐngchá', english: 'police officer', group: 'person', facts: [
      w('他帮助别人。', 'Tā bāngzhù biérén.', 'Helps people.'),
      w('他抓坏人。', 'Tā zhuā huàirén.', 'Catches bad guys.'),
      w('他工作的时候穿制服。', 'Tā gōngzuò de shíhou chuān zhìfú.', 'Wears a uniform at work.'),
    ] }),
    secret({ id: 'chopsticks', emoji: '🥢', hanzi: '筷子', pinyin: 'kuàizi', english: 'chopsticks', group: 'thing', facts: [
      w('一双是两根。', 'Yì shuāng shì liǎng gēn.', 'A pair is two sticks.'),
      w('中国人吃饭用它。', 'Zhōngguórén chīfàn yòng tā.', 'Chinese people eat with them.'),
      w('它一般是木头做的。', 'Tā yìbān shì mùtou zuò de.', 'Usually made of wood.'),
    ] }),
  ],
  patterns: [
    w('他在医院工作吗？', 'Tā zài yīyuàn gōngzuò ma?', 'Does he work in a hospital?'),
    w('它在中国吗？', 'Tā zài Zhōngguó ma?', 'Is it in China?'),
    w('它比汽车大吗？', 'Tā bǐ qìchē dà ma?', 'Is it bigger than a car?'),
    w('它是用来吃饭的吗？', 'Tā shì yònglái chīfàn de ma?', 'Is it for eating with?'),
    w('那儿人多吗？', 'Nàr rén duō ma?', 'Are there lots of people there?'),
    w('你去过那儿吗？', 'Nǐ qùguo nàr ma?', 'Have you been there?'),
    w('它是不是很有名？', 'Tā shì bu shì hěn yǒumíng?', 'Is it famous?'),
    w('他工作的时候穿制服吗？', 'Tā gōngzuò de shíhou chuān zhìfú ma?', 'Does he wear a uniform at work?'),
    w('是长城吗？', 'Shì Chángchéng ma?', 'Is it the Great Wall? (a guess)'),
  ],
};

/** Easiest first (they join the catalogue in this order). */
export const TWENTY_PACKS: TwentySpec[] = [TWENTY_BEGINNER, TWENTY_INTERMEDIATE];
