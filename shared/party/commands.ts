/**
 * 🎮 Remote control (docs/PARTY_GAMES.md) — the commands the family builds by tapping pictures, and the Chinese his
 * phone says. A small curated grammar, no model: each ACTION has one or two SLOTS, each slot a list of options (a
 * later slot's list depends on the earlier choice, so nonsense — a pillow in a shoe, a plate balanced on a head —
 * can't be built), and one `say` that puts the Chinese, its pinyin and the English together.
 *
 * `allCommands(level, avatars)` lists EVERY combination the builder can make; commands.test.ts checks each one
 * (well-formed, right measure word, the pinyin is the characters', 一 / 不 tone changes). A new word or action is a
 * line here; the test says when something is off.
 *
 * Level: `easy` = short sentences with everyday words (把袜子放在头上。); `harder` = more words, a measure word,
 * a way of moving, a hand to use (拿一只袜子，放在肩膀上。).
 */
import { AVATARS, type AvatarId } from './names';
import type { PartyLevel } from './types';

/** One option of a slot: its picture, what the family reads, what his phone says. */
export interface CommandOption {
  id: string;
  emoji: string;
  /** The tile's label ("sock"). */
  label: string;
  /** Inside the English sentence ("a sock", "on your head"). */
  en: string;
  zh: string;
  py: string;
  /** 2 = only when playing harder. */
  level: 1 | 2;
}

export interface CommandPicks {
  action: string;
  picks: string[];
}

export interface ComposedCommand extends CommandPicks {
  /** The command in pictures (🧦🙆), for whoever can't read yet. */
  pic: string;
  en: string;
  zh: string;
  py: string;
}

interface Thing extends CommandOption {
  /** Its measure word + pinyin ("只", "zhī"). */
  mw: string;
  mwPy: string;
  /** breaks = never balanced on a person; big = doesn't go in a shoe / fridge; dry = never in the sink. */
  not: readonly ('body' | 'fridge' | 'shoe' | 'sink' | 'bag')[];
}

interface Ctx {
  level: PartyLevel;
  /** The players' animals (their names are the page's business: `labelFor`). */
  avatars: readonly AvatarId[];
  /** An animal → the player's name, for the English ("to Emma"). */
  nameOf: (id: AvatarId) => string;
}

interface Slot {
  title: string;
  options: (ctx: Ctx, before: readonly CommandOption[]) => CommandOption[];
}

export interface CommandAction {
  id: string;
  emoji: string;
  label: string;
  /** A picture in front of the picks' own (🎭😴), when they don't say it all. */
  lead?: string;
  /** The sentence so far, with … for what is still missing. */
  english: (picks: readonly (CommandOption | undefined)[], ctx: Ctx) => string;
  slots: (ctx: Ctx) => Slot[];
  say: (picks: readonly CommandOption[], ctx: Ctx) => { zh: string; py: string };
}

const o = (id: string, emoji: string, label: string, en: string, zh: string, py: string, level: 1 | 2 = 1): CommandOption => ({ id, emoji, label, en, zh, py, level });
const t = (id: string, emoji: string, label: string, en: string, zh: string, py: string, mw: string, mwPy: string, not: Thing['not'] = [], level: 1 | 2 = 1): Thing => ({
  id, emoji, label, en, zh, py, mw, mwPy, not, level,
});

/** 一 before a measure word: yí before a 4th tone, yì before the others. */
const yi = (mwPy: string) => (/[àèìòùǜ]/.test(mwPy) ? 'yí' : 'yì');

export const THINGS: readonly Thing[] = [
  t('sock', '🧦', 'sock', 'a sock', '袜子', 'wàzi', '只', 'zhī'),
  t('spoon', '🥄', 'spoon', 'a spoon', '勺子', 'sháozi', '把', 'bǎ'),
  t('hat', '🧢', 'hat', 'a hat', '帽子', 'màozi', '顶', 'dǐng', ['sink']),
  t('banana', '🍌', 'banana', 'a banana', '香蕉', 'xiāngjiāo', '根', 'gēn'),
  t('apple', '🍎', 'apple', 'an apple', '苹果', 'píngguǒ', '个', 'gè', ['shoe']),
  t('book', '📖', 'book', 'a book', '书', 'shū', '本', 'běn', ['shoe', 'sink']),
  t('shoe', '👟', 'shoe', 'a shoe', '鞋子', 'xiézi', '只', 'zhī', ['shoe']),
  t('pillow', '🛌', 'pillow', 'a pillow', '枕头', 'zhěntou', '个', 'gè', ['shoe', 'fridge', 'sink', 'bag']),
  t('cup', '☕', 'cup', 'a cup', '杯子', 'bēizi', '个', 'gè', ['body', 'shoe']),
  t('toy', '🧸', 'toy', 'a toy', '玩具', 'wánjù', '个', 'gè', ['sink', 'shoe']),
  t('pen', '🖊️', 'pen', 'a pen', '笔', 'bǐ', '支', 'zhī', ['sink']),
  t('key', '🔑', 'key', 'a key', '钥匙', 'yàoshi', '把', 'bǎ'),
  t('loo-roll', '🧻', 'toilet roll', 'a toilet roll', '卫生纸', 'wèishēngzhǐ', '卷', 'juǎn', ['shoe', 'sink'], 2),
  t('towel', '🧖', 'towel', 'a towel', '毛巾', 'máojīn', '条', 'tiáo', ['shoe'], 2),
  t('potato', '🥔', 'potato', 'a potato', '土豆', 'tǔdòu', '个', 'gè', ['shoe'], 2),
  t('scarf', '🧣', 'scarf', 'a scarf', '围巾', 'wéijīn', '条', 'tiáo', ['sink'], 2),
  t('toothbrush', '🪥', 'toothbrush', 'a toothbrush', '牙刷', 'yáshuā', '把', 'bǎ', [], 2),
  t('remote', '🎛️', 'TV remote', 'a TV remote', '遥控器', 'yáokòngqì', '个', 'gè', ['sink', 'shoe'], 2),
  t('plate', '🍽️', 'plate', 'a plate', '盘子', 'pánzi', '个', 'gè', ['body', 'shoe', 'bag'], 2),
  t('umbrella', '☂️', 'umbrella', 'an umbrella', '雨伞', 'yǔsǎn', '把', 'bǎ', ['body', 'shoe', 'fridge', 'bag'], 2),
];

const SUPERLATIVES: readonly CommandOption[] = [
  o('oldest', '👵', 'the oldest', 'the oldest person', '年纪最大的人', 'niánjì zuì dà de rén'),
  o('youngest', '👶', 'the youngest', 'the youngest person', '年纪最小的人', 'niánjì zuì xiǎo de rén'),
  o('tallest', '🦒', 'the tallest', 'the tallest person', '最高的人', 'zuì gāo de rén'),
  o('longest-hair', '💇', 'longest hair', 'the person with the longest hair', '头发最长的人', 'tóufa zuì cháng de rén', 2),
  o('biggest-feet', '🦶', 'biggest feet', 'the person with the biggest feet', '脚最大的人', 'jiǎo zuì dà de rén', 2),
];

function people(ctx: Ctx): CommandOption[] {
  const players = AVATARS.filter((a) => ctx.avatars.includes(a.id)).map((a) => {
    const name = ctx.nameOf(a.id);
    return o(`p-${a.id}`, a.emoji, name, name, a.zh, a.py);
  });
  return [...players, ...SUPERLATIVES];
}

const possessive = (name: string) => `${name}’s`;

/** Where a thing can be put. `body` places are for what can't break; the rest by the thing's `not` list. */
interface Spot extends CommandOption {
  needs?: 'body' | 'fridge' | 'shoe' | 'sink' | 'bag';
  /** Never this thing (a shoe on… is fine, a pillow under the pillow isn't). */
  no?: string[];
}
const s = (id: string, emoji: string, label: string, en: string, zh: string, py: string, level: 1 | 2 = 1, needs?: Spot['needs'], no?: string[]): Spot => ({ id, emoji, label, en, zh, py, level, needs, no });

const PUT_SPOTS: readonly Spot[] = [
  s('head', '🙆', 'your head', 'on your head', '头上', 'tóu shàng', 1, 'body'),
  s('foot', '🦶', 'your foot', 'on your foot', '脚上', 'jiǎo shàng', 1, 'body'),
  s('table', '🪑', 'the table', 'on the table', '桌子上', 'zhuōzi shàng'),
  s('under-table', '⬇️', 'under the table', 'under the table', '桌子下面', 'zhuōzi xiàmiàn'),
  s('sofa', '🛋️', 'the sofa', 'on the sofa', '沙发上', 'shāfā shàng'),
  s('floor', '👣', 'the floor', 'on the floor', '地上', 'dì shàng'),
  s('bed', '🛏️', 'the bed', 'on the bed', '床上', 'chuáng shàng'),
  s('fridge', '🧊', 'the fridge', 'in the fridge', '冰箱里', 'bīngxiāng lǐ', 1, 'fridge'),
  s('shoulder', '💪', 'your shoulder', 'on your shoulder', '肩膀上', 'jiānbǎng shàng', 2, 'body'),
  s('in-shoe', '👟', 'in a shoe', 'in a shoe', '鞋子里', 'xiézi lǐ', 2, 'shoe'),
  s('sink', '🚰', 'the sink', 'in the sink', '水池里', 'shuǐchí lǐ', 2, 'sink'),
  s('behind-door', '🚪', 'behind the door', 'behind the door', '门后面', 'mén hòumiàn', 2),
  s('in-bag', '👜', 'in a bag', 'in a bag', '包里', 'bāo lǐ', 2, 'bag'),
];

const HIDE_SPOTS: readonly Spot[] = [
  s('under-table', '⬇️', 'under the table', 'under the table', '桌子下面', 'zhuōzi xiàmiàn'),
  s('under-chair', '🪑', 'under a chair', 'under a chair', '椅子下面', 'yǐzi xiàmiàn'),
  s('behind-sofa', '🛋️', 'behind the sofa', 'behind the sofa', '沙发后面', 'shāfā hòumiàn'),
  s('behind-door', '🚪', 'behind the door', 'behind the door', '门后面', 'mén hòumiàn'),
  s('fridge', '🧊', 'the fridge', 'in the fridge', '冰箱里', 'bīngxiāng lǐ', 1, 'fridge'),
  s('under-pillow', '🛌', 'under a pillow', 'under a pillow', '枕头下面', 'zhěntou xiàmiàn', 2, undefined, ['pillow', 'plate', 'umbrella', 'cup']),
  s('behind-tv', '📺', 'behind the TV', 'behind the TV', '电视后面', 'diànshì hòumiàn', 2),
  s('behind-back', '🙈', 'behind your back', 'behind your back', '身后', 'shēnhòu', 2),
  s('in-clothes', '👕', 'under your clothes', 'under your clothes', '衣服里', 'yīfu lǐ', 2, 'body'),
  s('in-shoe', '👟', 'in a shoe', 'in a shoe', '鞋子里', 'xiézi lǐ', 2, 'shoe'),
];

const fits = (thing: CommandOption | undefined, spot: Spot): boolean => {
  const th = thing as Thing | undefined;
  if (!th) return true;
  if (spot.needs && th.not.includes(spot.needs)) return false;
  return !spot.no?.includes(th.id);
};

const MOVES: readonly CommandOption[] = [
  o('walk', '🚶', 'walk', 'Walk', '走到', 'zǒu dào'),
  o('hop', '🐇', 'hop', 'Hop', '跳到', 'tiào dào'),
  o('crawl', '🐛', 'crawl', 'Crawl', '爬到', 'pá dào'),
  o('backwards', '🔙', 'walk backwards', 'Walk backwards', '倒着走到', 'dàozhe zǒu dào', 2),
  o('sideways', '🦀', 'walk sideways', 'Walk sideways', '横着走到', 'héngzhe zǒu dào', 2),
  o('tiptoe', '🩰', 'tiptoe', 'Tiptoe', '踮着脚走到', 'diǎnzhe jiǎo zǒu dào', 2),
  o('one-foot', '🦩', 'hop on one foot', 'Hop on one foot', '单脚跳到', 'dān jiǎo tiào dào', 2),
  o('slowly', '🐌', 'walk very slowly', 'Walk very slowly', '很慢很慢地走到', 'hěn màn hěn màn de zǒu dào', 2),
  o('robot', '🤖', 'walk like a robot', 'Walk like a robot', '像机器人一样走到', 'xiàng jīqìrén yíyàng zǒu dào', 2),
];

const DESTINATIONS: readonly CommandOption[] = [
  o('door', '🚪', 'the door', 'to the door', '门口', 'ménkǒu'),
  o('window', '🪟', 'the window', 'to the window', '窗户旁边', 'chuānghu pángbiān'),
  o('fridge', '🧊', 'the fridge', 'to the fridge', '冰箱旁边', 'bīngxiāng pángbiān'),
  o('sofa', '🛋️', 'the sofa', 'to the sofa', '沙发旁边', 'shāfā pángbiān'),
  o('kitchen', '🍳', 'the kitchen', 'to the kitchen', '厨房', 'chúfáng'),
  o('bathroom', '🚽', 'the bathroom', 'to the bathroom', '厕所', 'cèsuǒ'),
  o('tv', '📺', 'the TV', 'to the TV', '电视前面', 'diànshì qiánmiàn', 2),
];

const POINT_AT: readonly CommandOption[] = [
  o('door', '🚪', 'the door', 'the door', '门', 'mén'),
  o('window', '🪟', 'the window', 'the window', '窗户', 'chuānghu'),
  o('sofa', '🛋️', 'the sofa', 'the sofa', '沙发', 'shāfā'),
  o('fridge', '🧊', 'the fridge', 'the fridge', '冰箱', 'bīngxiāng'),
  o('tv', '📺', 'the TV', 'the TV', '电视', 'diànshì'),
  o('light', '💡', 'the light', 'the light', '灯', 'dēng'),
  o('nose', '👃', 'your nose', 'your nose', '你的鼻子', 'nǐ de bízi'),
  o('floor', '👣', 'the floor', 'the floor', '地板', 'dìbǎn', 2),
  o('ceiling', '⬆️', 'the ceiling', 'the ceiling', '天花板', 'tiānhuābǎn', 2),
  o('biggest', '🐘', 'the biggest thing', 'the biggest thing in the room', '房间里最大的东西', 'fángjiān lǐ zuì dà de dōngxi', 2),
  o('dearest', '💰', 'the most expensive thing', 'the most expensive thing in the room', '房间里最贵的东西', 'fángjiān lǐ zuì guì de dōngxi', 2),
];

const SOMETHING: readonly CommandOption[] = [
  o('red', '🔴', 'something red', 'something red', '红色的东西', 'hóngsè de dōngxi'),
  o('blue', '🔵', 'something blue', 'something blue', '蓝色的东西', 'lánsè de dōngxi'),
  o('green', '🟢', 'something green', 'something green', '绿色的东西', 'lǜsè de dōngxi'),
  o('yellow', '🟡', 'something yellow', 'something yellow', '黄色的东西', 'huángsè de dōngxi'),
  o('white', '⚪', 'something white', 'something white', '白色的东西', 'báisè de dōngxi'),
  o('small', '🐜', 'something tiny', 'something very small', '很小的东西', 'hěn xiǎo de dōngxi'),
  o('round', '🏐', 'something round', 'something round', '圆圆的东西', 'yuányuán de dōngxi', 2),
  o('soft', '🧸', 'something soft', 'something soft', '软软的东西', 'ruǎnruǎn de dōngxi', 2),
  o('cold', '🧊', 'something cold', 'something cold', '很冰的东西', 'hěn bīng de dōngxi', 2),
  o('smelly', '👃', 'something smelly', 'something smelly', '很臭的东西', 'hěn chòu de dōngxi', 2),
];

const BODY: readonly CommandOption[] = [
  o('nose', '👃', 'nose', 'your nose', '鼻子', 'bízi'),
  o('ear', '👂', 'ear', 'your ear', '耳朵', 'ěrduo'),
  o('head', '🙆', 'head', 'your head', '头', 'tóu'),
  o('foot', '🦶', 'foot', 'your foot', '脚', 'jiǎo'),
  o('mouth', '👄', 'mouth', 'your mouth', '嘴巴', 'zuǐba'),
  o('tummy', '🤰', 'tummy', 'your tummy', '肚子', 'dùzi'),
  o('hair', '💇', 'hair', 'your hair', '头发', 'tóufa'),
  o('knee', '🦵', 'knee', 'your knee', '膝盖', 'xīgài', 2),
  o('shoulder', '💪', 'shoulder', 'your shoulder', '肩膀', 'jiānbǎng', 2),
  o('eyebrow', '🤨', 'eyebrow', 'your eyebrow', '眉毛', 'méimao', 2),
  o('neck', '🧣', 'neck', 'your neck', '脖子', 'bózi', 2),
];

const WITH: readonly CommandOption[] = [
  o('left', '👈', 'left hand', 'with your left hand', '左手', 'zuǒshǒu', 2),
  o('right', '👉', 'right hand', 'with your right hand', '右手', 'yòushǒu', 2),
  o('spoon', '🥄', 'a spoon', 'with a spoon', '勺子', 'sháozi', 2),
  o('banana', '🍌', 'a banana', 'with a banana', '香蕉', 'xiāngjiāo', 2),
  o('sock', '🧦', 'a sock', 'with a sock', '袜子', 'wàzi', 2),
];

const NOISES: readonly CommandOption[] = [
  o('cat', '🐱', 'cat', 'a cat', '猫', 'māo'),
  o('dog', '🐶', 'dog', 'a dog', '狗', 'gǒu'),
  o('cow', '🐮', 'cow', 'a cow', '牛', 'niú'),
  o('sheep', '🐑', 'sheep', 'a sheep', '羊', 'yáng'),
  o('duck', '🦆', 'duck', 'a duck', '鸭子', 'yāzi'),
  o('pig', '🐷', 'pig', 'a pig', '猪', 'zhū'),
  o('chicken', '🐔', 'chicken', 'a chicken', '鸡', 'jī'),
  o('horse', '🐴', 'horse', 'a horse', '马', 'mǎ', 2),
  o('elephant', '🐘', 'elephant', 'an elephant', '大象', 'dàxiàng', 2),
  o('mouse', '🐭', 'mouse', 'a mouse', '老鼠', 'lǎoshǔ', 2),
  o('snake', '🐍', 'snake', 'a snake', '蛇', 'shé', 2),
  o('dinosaur', '🦖', 'dinosaur', 'a dinosaur', '恐龙', 'kǒnglóng', 2),
];

const WALKERS: readonly CommandOption[] = [
  o('penguin', '🐧', 'penguin', 'a penguin', '企鹅', 'qǐ\'é'),
  o('elephant', '🐘', 'elephant', 'an elephant', '大象', 'dàxiàng'),
  o('duck', '🦆', 'duck', 'a duck', '鸭子', 'yāzi'),
  o('robot', '🤖', 'robot', 'a robot', '机器人', 'jīqìrén'),
  o('baby', '👶', 'baby', 'a baby', '小宝宝', 'xiǎo bǎobao'),
  o('crab', '🦀', 'crab', 'a crab', '螃蟹', 'pángxiè', 2),
  o('zombie', '🧟', 'zombie', 'a zombie', '僵尸', 'jiāngshī', 2),
  o('grandpa', '👴', 'old grandpa', 'an old grandpa', '老爷爷', 'lǎo yéye', 2),
  o('model', '💃', 'fashion model', 'a fashion model', '模特', 'mótè', 2),
  o('dinosaur', '🦖', 'dinosaur', 'a dinosaur', '恐龙', 'kǒnglóng', 2),
];

/** Counted moves: `en` / `zh` / `py` hold the number's place as #. */
const COUNTED: readonly (CommandOption & { max: number })[] = [
  { ...o('jump', '🦘', 'jump', 'Jump # times', '跳#下', 'tiào # xià'), max: 10 },
  { ...o('clap', '👏', 'clap', 'Clap # times', '拍#下手', 'pāi # xià shǒu'), max: 10 },
  { ...o('spin', '🌀', 'spin round', 'Spin round # times', '转#圈', 'zhuàn # quān'), max: 5 },
  { ...o('nod', '🙂', 'nod', 'Nod # times', '点#下头', 'diǎn # xià tóu'), max: 10 },
  { ...o('knock', '✊', 'knock on the table', 'Knock on the table # times', '敲#下桌子', 'qiāo # xià zhuōzi', 2), max: 10 },
  { ...o('blink', '😉', 'blink', 'Blink # times', '眨#下眼睛', 'zhǎ # xià yǎnjing', 2), max: 10 },
  { ...o('stomp', '👢', 'stamp your foot', 'Stamp your foot # times', '跺#下脚', 'duò # xià jiǎo', 2), max: 10 },
  { ...o('squat', '🏋️', 'do squats', 'Do # squats', '做#个深蹲', 'zuò # gè shēndūn', 2), max: 5 },
];

const NUMBERS: readonly (CommandOption & { n: number })[] = [
  { ...o('2', '2️⃣', '2', '2', '两', 'liǎng'), n: 2 },
  { ...o('3', '3️⃣', '3', '3', '三', 'sān'), n: 3 },
  { ...o('5', '5️⃣', '5', '5', '五', 'wǔ'), n: 5 },
  { ...o('4', '4️⃣', '4', '4', '四', 'sì', 2), n: 4 },
  { ...o('7', '7️⃣', '7', '7', '七', 'qī', 2), n: 7 },
  { ...o('10', '🔟', '10', '10', '十', 'shí', 2), n: 10 },
];

/** With somebody: `zh` / `py` / `en` hold the person's place as #. */
const SOCIAL: readonly CommandOption[] = [
  o('handshake', '🤝', 'shake hands', 'Shake hands with #', '跟#握手', 'gēn # wòshǒu'),
  o('hug', '🤗', 'hug', 'Give # a hug', '抱一下#', 'bào yíxià #'),
  o('dance', '💃', 'dance with', 'Dance with #', '跟#跳舞', 'gēn # tiàowǔ'),
  o('sing', '🎤', 'sing to', 'Sing a song to #', '给#唱歌', 'gěi # chànggē'),
  o('love', '❤️', 'say “I love you”', 'Say “I love you” to #', '对#说我爱你', 'duì # shuō wǒ ài nǐ'),
  o('sit-by', '🪑', 'sit next to', 'Sit next to #', '坐到#旁边', 'zuò dào # pángbiān'),
  o('stand-behind', '🧍', 'stand behind', 'Stand behind #', '站到#后面', 'zhàn dào # hòumiàn'),
  o('wave', '👋', 'wave', 'Wave at #', '向#挥手', 'xiàng # huīshǒu', 2),
  o('high-five', '🙌', 'high-five', 'Give # a high five', '跟#击掌', 'gēn # jīzhǎng', 2),
  o('bow', '🙇', 'bow', 'Bow to #', '给#鞠个躬', 'gěi # jū gè gōng', 2),
  o('kiss', '😘', 'blow a kiss', 'Blow # a kiss', '给#一个飞吻', 'gěi # yí gè fēiwěn', 2),
  o('selfie', '🤳', 'take a selfie', 'Take a selfie with #', '跟#一起自拍', 'gēn # yìqǐ zìpāi', 2),
  o('stare', '👀', 'stare', 'Stare at #', '盯着#看', 'dīngzhe # kàn', 2),
  o('birthday', '🎂', 'say “happy birthday”', 'Say “happy birthday” to #', '对#说生日快乐', 'duì # shuō shēngrì kuàilè', 2),
];

const PRETEND: readonly CommandOption[] = [
  o('sleep', '😴', 'be asleep', 'to be asleep', '睡觉', 'shuìjiào'),
  o('swim', '🏊', 'swim', 'to swim', '游泳', 'yóuyǒng'),
  o('drive', '🚗', 'drive a car', 'to drive a car', '开车', 'kāichē'),
  o('phone', '☎️', 'be on the phone', 'to be on the phone', '打电话', 'dǎ diànhuà'),
  o('cry', '😭', 'cry', 'to cry', '哭', 'kū'),
  o('noodles', '🍜', 'eat noodles', 'to eat noodles', '吃面条', 'chī miàntiáo'),
  o('teeth', '🪥', 'brush your teeth', 'to brush your teeth', '刷牙', 'shuāyá'),
  o('guitar', '🎸', 'play the guitar', 'to play the guitar', '弹吉他', 'tán jítā', 2),
  o('bike', '🚲', 'ride a bike', 'to ride a bike', '骑自行车', 'qí zìxíngchē', 2),
  o('fishing', '🎣', 'go fishing', 'to be fishing', '钓鱼', 'diàoyú', 2),
  o('spider', '🕷️', 'see a spider', 'to see a huge spider', '看到一只很大的蜘蛛', 'kàndào yì zhī hěn dà de zhīzhū', 2),
  o('king', '👑', 'be a king', 'to be a king', '当国王', 'dāng guówáng', 2),
  o('shower', '🚿', 'have a shower', 'to have a shower', '洗澡', 'xǐzǎo', 2),
  o('lost', '🗺️', 'be lost', 'to be lost', '迷路', 'mílù', 2),
];

/** Whole little commands, by themselves. */
const DO_IT: readonly CommandOption[] = [
  o('open-door', '🚪', 'open the door', 'Open the door', '把门打开', 'bǎ mén dǎkāi'),
  o('close-door', '🔒', 'close the door', 'Close the door', '把门关上', 'bǎ mén guānshàng'),
  o('light-off', '🌑', 'turn off the light', 'Turn off the light', '把灯关掉', 'bǎ dēng guāndiào'),
  o('light-on', '💡', 'turn on the light', 'Turn on the light', '把灯打开', 'bǎ dēng dǎkāi'),
  o('sit-floor', '🧘', 'sit on the floor', 'Sit on the floor', '坐在地上', 'zuò zài dì shàng'),
  o('lie-floor', '🛌', 'lie on the floor', 'Lie on the floor', '躺在地上', 'tǎng zài dì shàng'),
  o('smile', '😁', 'smile', 'Smile', '笑一下', 'xiào yíxià'),
  o('hands-up', '🙌', 'hands up', 'Put your hands up', '把手举起来', 'bǎ shǒu jǔ qǐlái'),
  o('drink', '🥤', 'drink some water', 'Have a sip of water', '喝一口水', 'hē yì kǒu shuǐ'),
  o('fridge-open', '🧊', 'open the fridge', 'Open the fridge', '把冰箱打开', 'bǎ bīngxiāng dǎkāi', 2),
  o('one-leg', '🦩', 'stand on one leg', 'Stand on one leg', '用一只脚站着', 'yòng yì zhī jiǎo zhànzhe', 2),
  o('under-table', '🙈', 'hide under the table', 'Hide under the table', '躲到桌子下面', 'duǒ dào zhuōzi xiàmiàn', 2),
  o('funny-face', '🤪', 'make a funny face', 'Make a funny face', '做一个鬼脸', 'zuò yí gè guǐliǎn', 2),
  o('shoes-off', '👟', 'take off your shoes', 'Take off your shoes', '把鞋子脱掉', 'bǎ xiézi tuōdiào', 2),
  o('tongue', '😛', 'stick out your tongue', 'Stick out your tongue', '把舌头伸出来', 'bǎ shétou shēn chūlái', 2),
  o('eyes', '😌', 'close your eyes', 'Close your eyes', '把眼睛闭上', 'bǎ yǎnjing bìshàng', 2),
];

const at = (list: readonly CommandOption[], ctx: Ctx) => list.filter((x) => ctx.level === 'harder' || x.level === 1);
const slot = (title: string, list: readonly CommandOption[]): Slot => ({ title, options: (ctx) => at(list, ctx) });
const dots = '…';
const en = (p: CommandOption | undefined) => p?.en ?? dots;
const fill = (tpl: string, value: string) => tpl.replace('#', value);
const things = (ctx: Ctx) => at(THINGS, ctx);
const thingSlot: Slot = { title: 'What?', options: (ctx) => things(ctx) };
const personSlot: Slot = { title: 'Who?', options: (ctx) => at(people(ctx), ctx) };

export const ACTIONS: readonly CommandAction[] = [
  {
    id: 'put', emoji: '🧦', label: 'Put something',
    slots: () => [thingSlot, { title: 'Where?', options: (ctx, [th]) => at(putSpots(ctx), ctx).filter((x) => fits(th, x as Spot)) }],
    english: (p) => `Put ${en(p[0])} ${en(p[1])}`,
    say: ([a, b], ctx) => {
      const th = a as Thing;
      return ctx.level === 'harder'
        ? { zh: `拿一${th.mw}${th.zh}，放在${b.zh}。`, py: `ná ${yi(th.mwPy)} ${th.mwPy} ${th.py}, fàng zài ${b.py}.` }
        : { zh: `把${th.zh}放在${b.zh}。`, py: `bǎ ${th.py} fàng zài ${b.py}.` };
    },
  },
  {
    id: 'with', emoji: '🤝', label: 'Do it with someone',
    slots: () => [slot('Do what?', SOCIAL), personSlot],
    english: (p) => (p[0] ? fill(p[0].en, en(p[1])) : dots),
    say: ([a, b]) => ({ zh: `${fill(a.zh, b.zh)}。`, py: `${fill(a.py, b.py)}.` }),
  },
  {
    id: 'move', emoji: '🚶', label: 'Go somewhere',
    slots: () => [slot('How?', MOVES), { title: 'Where to?', options: (ctx) => [...at(DESTINATIONS, ctx), ...at(people(ctx), ctx).map((p) => ({ ...p, en: `over to ${p.en}`, zh: `${p.zh}旁边`, py: `${p.py} pángbiān` }))] }],
    english: (p) => `${en(p[0])} ${en(p[1])}`,
    say: ([a, b]) => ({ zh: `${a.zh}${b.zh}。`, py: `${a.py} ${b.py}.` }),
  },
  {
    id: 'pretend', emoji: '🎭', label: 'Pretend…', lead: '🎭',
    slots: () => [slot('Pretend to…', PRETEND)],
    english: (p) => `Pretend ${en(p[0])}`,
    say: ([a]) => ({ zh: `假装${a.zh}。`, py: `jiǎzhuāng ${a.py}.` }),
  },
  {
    id: 'bring', emoji: '🎁', label: 'Bring something',
    slots: () => [thingSlot, personSlot],
    english: (p) => `Bring ${en(p[0])} to ${en(p[1])}`,
    say: ([a, b], ctx) => {
      const th = a as Thing;
      return ctx.level === 'harder'
        ? { zh: `给${b.zh}拿一${th.mw}${th.zh}。`, py: `gěi ${b.py} ná ${yi(th.mwPy)} ${th.mwPy} ${th.py}.` }
        : { zh: `把${th.zh}拿给${b.zh}。`, py: `bǎ ${th.py} ná gěi ${b.py}.` };
    },
  },
  {
    id: 'noise', emoji: '🐮', label: 'Make a noise like…', lead: '🔊',
    slots: () => [slot('Like what?', NOISES)],
    english: (p) => `Make a noise like ${en(p[0])}`,
    say: ([a]) => ({ zh: `学${a.zh}叫。`, py: `xué ${a.py} jiào.` }),
  },
  {
    id: 'walk-like', emoji: '🐧', label: 'Walk like…', lead: '🚶',
    slots: () => [slot('Like what?', WALKERS)],
    english: (p) => `Walk like ${en(p[0])}`,
    say: ([a]) => ({ zh: `学${a.zh}走路。`, py: `xué ${a.py} zǒulù.` }),
  },
  {
    id: 'count', emoji: '🔢', label: 'Do it … times',
    slots: () => [slot('Do what?', COUNTED), { title: 'How many times?', options: (ctx, [m]) => at(NUMBERS, ctx).filter((n) => (n as { n: number } & CommandOption).n <= ((m as { max?: number } | undefined)?.max ?? 10)).sort((x, y) => Number(x.id) - Number(y.id)) }],
    english: (p) => (p[0] ? fill(p[0].en, en(p[1])) : dots),
    say: ([a, b]) => ({ zh: `${fill(a.zh, b.zh)}。`, py: `${fill(a.py, b.py)}.` }),
  },
  {
    id: 'touch', emoji: '👃', label: 'Touch your…', lead: '👆',
    slots: (ctx) => (ctx.level === 'harder' ? [slot('Touch what?', BODY), slot('With what?', WITH)] : [slot('Touch what?', BODY)]),
    english: (p, ctx) => (ctx.level === 'harder' ? `Touch ${en(p[0])} ${en(p[1])}` : `Touch ${en(p[0])}`),
    say: ([a, b], ctx) => (ctx.level === 'harder' ? { zh: `用${b.zh}摸一下${a.zh}。`, py: `yòng ${b.py} mō yíxià ${a.py}.` } : { zh: `摸一下${a.zh}。`, py: `mō yíxià ${a.py}.` }),
  },
  {
    id: 'point', emoji: '👉', label: 'Point at…', lead: '👉',
    slots: () => [{ title: 'At what?', options: (ctx) => [...at(people(ctx), ctx), ...at(POINT_AT, ctx)] }],
    english: (p) => `Point at ${en(p[0])}`,
    say: ([a]) => ({ zh: `指一下${a.zh}。`, py: `zhǐ yíxià ${a.py}.` }),
  },
  {
    id: 'find', emoji: '🔎', label: 'Find something', lead: '🔎',
    slots: () => [slot('What is it like?', SOMETHING)],
    english: (p) => `Find ${en(p[0])}`,
    say: ([a]) => ({ zh: `找一个${a.zh}。`, py: `zhǎo yí gè ${a.py}.` }),
  },
  {
    id: 'hide', emoji: '🙈', label: 'Hide something', lead: '🙈',
    slots: () => [thingSlot, { title: 'Where?', options: (ctx, [th]) => at(HIDE_SPOTS, ctx).filter((x) => fits(th, x as Spot)) }],
    english: (p) => `Hide ${en(p[0])} ${en(p[1])}`,
    say: ([a, b], ctx) => {
      const th = a as Thing;
      return ctx.level === 'harder'
        ? { zh: `找一${th.mw}${th.zh}，藏在${b.zh}。`, py: `zhǎo ${yi(th.mwPy)} ${th.mwPy} ${th.py}, cáng zài ${b.py}.` }
        : { zh: `把${th.zh}藏在${b.zh}。`, py: `bǎ ${th.py} cáng zài ${b.py}.` };
    },
  },
  {
    id: 'do', emoji: '✨', label: 'Something else',
    slots: () => [slot('Do what?', DO_IT)],
    english: (p) => en(p[0]),
    say: ([a]) => ({ zh: `${a.zh}。`, py: `${a.py}.` }),
  },
];

/** The places for "put", with each player's head when playing harder ("on Emma's head"). */
function putSpots(ctx: Ctx): Spot[] {
  if (ctx.level !== 'harder') return [...PUT_SPOTS];
  const heads = AVATARS.filter((a) => ctx.avatars.includes(a.id)).map((a) => {
    const whose = possessive(ctx.nameOf(a.id));
    return s(`head-${a.id}`, a.emoji, `${whose} head`, `on ${whose} head`, `${a.zh}的头上`, `${a.py} de tóu shàng`, 2, 'body');
  });
  return [...heads, ...PUT_SPOTS];
}

// ------------------------------------------------------------------ the builder

export interface BuilderPlayers {
  avatar: AvatarId;
  name: string;
}

function ctxOf(level: PartyLevel, players: readonly BuilderPlayers[]): Ctx {
  return {
    level,
    avatars: players.map((p) => p.avatar),
    nameOf: (id) => players.find((p) => p.avatar === id)?.name || AVATARS.find((a) => a.id === id)?.en || id,
  };
}

export interface BuilderStep {
  /** null = the command is complete. */
  slot: { title: string; options: CommandOption[]; index: number } | null;
  /** The English so far, "…" where something is still to pick. */
  english: string;
  /** The picks so far in pictures. */
  pic: string;
  slots: number;
}

const pictures = (action: CommandAction, chosen: readonly CommandOption[]) => `${action.lead ?? ''}${chosen.map((c) => c.emoji).join('')}`;

/** What the builder shows after these picks (unknown picks → from the first unknown on, they are dropped). */
export function builderStep(level: PartyLevel, players: readonly BuilderPlayers[], actionId: string | null, picks: readonly string[]): BuilderStep | null {
  const action = ACTIONS.find((a) => a.id === actionId);
  if (!action) return null;
  const ctx = ctxOf(level, players);
  const slots = action.slots(ctx);
  const chosen: CommandOption[] = [];
  for (let i = 0; i < slots.length; i++) {
    const options = slots[i].options(ctx, chosen);
    const pick = options.find((x) => x.id === picks[i]);
    if (!pick) return { slot: { title: slots[i].title, options, index: i }, english: action.english(chosen, ctx).replace('… …', '…'), pic: pictures(action, chosen), slots: slots.length };
    chosen.push(pick);
  }
  return { slot: null, english: action.english(chosen, ctx), pic: pictures(action, chosen), slots: slots.length };
}

/** The finished command, or null when these picks can't be made in the builder. */
export function composeCommand(level: PartyLevel, players: readonly BuilderPlayers[], raw: { action?: unknown; picks?: unknown }): ComposedCommand | null {
  if (typeof raw.action !== 'string' || !Array.isArray(raw.picks) || raw.picks.length > 3) return null;
  const action = ACTIONS.find((a) => a.id === raw.action);
  if (!action) return null;
  const ctx = ctxOf(level, players);
  const slots = action.slots(ctx);
  if (raw.picks.length !== slots.length) return null;
  const chosen: CommandOption[] = [];
  for (let i = 0; i < slots.length; i++) {
    const pick = slots[i].options(ctx, chosen).find((x) => x.id === (raw.picks as unknown[])[i]);
    if (!pick) return null;
    chosen.push(pick);
  }
  const { zh, py } = action.say(chosen, ctx);
  return { action: action.id, picks: chosen.map((c) => c.id), pic: pictures(action, chosen), en: `${action.english(chosen, ctx)}.`, zh, py: py.charAt(0).toUpperCase() + py.slice(1) };
}

/** 🎲 A random command: the action first, then each slot (`rnd` → 0 ≤ x < 1). */
export function randomCommand(level: PartyLevel, players: readonly BuilderPlayers[], rnd: () => number): ComposedCommand {
  const ctx = ctxOf(level, players);
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];
  const action = pick(ACTIONS);
  const chosen: CommandOption[] = [];
  for (const sl of action.slots(ctx)) chosen.push(pick(sl.options(ctx, chosen)));
  return composeCommand(level, players, { action: action.id, picks: chosen.map((c) => c.id) })!;
}

/** Every command the builder can make (the tests walk all of them). */
export function* allCommands(level: PartyLevel, players: readonly BuilderPlayers[]): Generator<ComposedCommand> {
  const ctx = ctxOf(level, players);
  for (const action of ACTIONS) {
    const slots = action.slots(ctx);
    const walk = function* (chosen: CommandOption[]): Generator<ComposedCommand> {
      if (chosen.length === slots.length) {
        yield composeCommand(level, players, { action: action.id, picks: chosen.map((c) => c.id) })!;
        return;
      }
      for (const opt of slots[chosen.length].options(ctx, chosen)) yield* walk([...chosen, opt]);
    };
    yield* walk([]);
  }
}
