/**
 * ✏️ Draw what I say (我说你画) — the packs (DATA; the rules are ./draw.ts). A scene is 2–5 things on a 3 × 3 grid —
 * an emoji (a cat, apples) or a coloured shape — each with how many there are and the sentence that says it. The
 * checklist (what, how many, where, which colour) is made from this data. Beginner: things and counts, the four corners,
 * colours; intermediate: a desk, a park, a wall, verbs of placing (放着 · 挂着 · 停着), more things and colours.
 * The Lab app reads them from `NewGames.kt` (generated: android-lab/parity/gen-new-games.ts).
 */

import type { ActivityWord, DrawSpec, DrawThing } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const thing = (t: DrawThing): DrawThing => t;

const DESCRIBER_PHRASES: ActivityWord[] = [
  w('左边有一个苹果。', 'Zuǒbian yǒu yí gè píngguǒ.', 'On the left there’s an apple.'),
  w('上面有两只鸟。', 'Shàngmiàn yǒu liǎng zhī niǎo.', 'At the top there are two birds.'),
  w('右下角有一只狗。', 'Yòuxiàjiǎo yǒu yì zhī gǒu.', 'In the bottom right corner there’s a dog.'),
  w('它是红色的。', 'Tā shì hóngsè de.', 'It’s red.'),
  w('画得很好！', 'Huà de hěn hǎo!', 'Nicely drawn!'),
  w('再大一点儿。', 'Zài dà yìdiǎnr.', 'A bit bigger.'),
  w('往左一点儿。', 'Wǎng zuǒ yìdiǎnr.', 'A bit more to the left.'),
];

export const DRAW_BEGINNER: DrawSpec = {
  id: 'draw-things-places',
  kind: 'draw',
  title: 'Draw what I say: things & places',
  title_zh: '我说你画',
  level: 'beginner',
  topic: 'Describing a picture',
  summary: 'One sees a picture and describes it in Chinese — what, how many, where, which colour; the other draws it on their phone. Then compare.',
  role_names: { a: 'Describer', b: 'Drawer' },
  tutor_role: 'b',
  category: 'drills',
  emoji: '✏️',
  scenes: [
    {
      title: w('太阳和花', 'tàiyáng hé huā', 'Sun and flowers'),
      ground: 'grass',
      things: [
        thing({ id: 'sun', emoji: '☀️', word: w('太阳', 'tàiyáng', 'sun'), count: 1, where: 'top_right', say: w('右上角有一个太阳。', 'Yòushàngjiǎo yǒu yí gè tàiyáng.', 'There’s a sun in the top right corner.') }),
        thing({ id: 'flower', emoji: '🌷', word: w('花', 'huā', 'flower'), count: 3, where: 'bottom_left', say: w('左下角有三朵花。', 'Zuǒxiàjiǎo yǒu sān duǒ huā.', 'There are three flowers in the bottom left corner.') }),
        thing({ id: 'cat', emoji: '🐱', word: w('猫', 'māo', 'cat'), count: 1, where: 'middle', say: w('中间有一只猫。', 'Zhōngjiān yǒu yì zhī māo.', 'There’s a cat in the middle.') }),
      ],
    },
    {
      title: w('红色的圆', 'hóngsè de yuán', 'Red circles'),
      ground: 'none',
      things: [
        thing({ id: 'circle', shape: 'circle', colour: 'red', word: w('圆', 'yuán', 'circle'), count: 2, where: 'left', say: w('左边有两个红色的圆。', 'Zuǒbian yǒu liǎng gè hóngsè de yuán.', 'On the left there are two red circles.') }),
        thing({ id: 'square', shape: 'square', colour: 'blue', word: w('正方形', 'zhèngfāngxíng', 'square'), count: 1, where: 'right', say: w('右边有一个蓝色的正方形。', 'Yòubian yǒu yí gè lánsè de zhèngfāngxíng.', 'On the right there’s a blue square.') }),
        thing({ id: 'triangle', shape: 'triangle', colour: 'yellow', word: w('三角形', 'sānjiǎoxíng', 'triangle'), count: 3, where: 'top', say: w('上面有三个黄色的三角形。', 'Shàngmiàn yǒu sān gè huángsè de sānjiǎoxíng.', 'At the top there are three yellow triangles.') }),
      ],
    },
    {
      title: w('桌子上的水果', 'zhuōzi shang de shuǐguǒ', 'Fruit on the table'),
      ground: 'table',
      things: [
        thing({ id: 'apple', emoji: '🍎', word: w('苹果', 'píngguǒ', 'apple'), count: 3, where: 'middle', say: w('桌子中间有三个苹果。', 'Zhuōzi zhōngjiān yǒu sān gè píngguǒ.', 'In the middle of the table there are three apples.') }),
        thing({ id: 'banana', emoji: '🍌', word: w('香蕉', 'xiāngjiāo', 'banana'), count: 2, where: 'left', say: w('左边有两根香蕉。', 'Zuǒbian yǒu liǎng gēn xiāngjiāo.', 'On the left there are two bananas.') }),
        thing({ id: 'coffee', emoji: '☕', word: w('咖啡', 'kāfēi', 'coffee'), count: 1, where: 'right', say: w('右边有一杯咖啡。', 'Yòubian yǒu yì bēi kāfēi.', 'On the right there’s a cup of coffee.') }),
      ],
    },
    {
      title: w('天上和地上', 'tiānshang hé dìshang', 'In the sky, on the ground'),
      ground: 'grass',
      things: [
        thing({ id: 'bird', emoji: '🐦', word: w('鸟', 'niǎo', 'bird'), count: 2, where: 'top_left', say: w('左上角有两只鸟。', 'Zuǒshàngjiǎo yǒu liǎng zhī niǎo.', 'There are two birds in the top left corner.') }),
        thing({ id: 'cloud', emoji: '☁️', word: w('云', 'yún', 'cloud'), count: 1, where: 'top_right', say: w('右上角有一朵云。', 'Yòushàngjiǎo yǒu yì duǒ yún.', 'There’s a cloud in the top right corner.') }),
        thing({ id: 'dog', emoji: '🐶', word: w('狗', 'gǒu', 'dog'), count: 1, where: 'bottom_right', say: w('右下角有一只狗。', 'Yòuxiàjiǎo yǒu yì zhī gǒu.', 'There’s a dog in the bottom right corner.') }),
        thing({ id: 'tree', emoji: '🌳', word: w('树', 'shù', 'tree'), count: 1, where: 'bottom_left', say: w('左下角有一棵树。', 'Zuǒxiàjiǎo yǒu yì kē shù.', 'There’s a tree in the bottom left corner.') }),
      ],
    },
    {
      title: w('星星和心', 'xīngxing hé xīn', 'Stars and a heart'),
      ground: 'none',
      things: [
        thing({ id: 'star', shape: 'star', colour: 'yellow', word: w('星星', 'xīngxing', 'star'), count: 4, where: 'top', say: w('上面有四颗黄色的星星。', 'Shàngmiàn yǒu sì kē huángsè de xīngxing.', 'At the top there are four yellow stars.') }),
        thing({ id: 'heart', shape: 'heart', colour: 'red', word: w('心', 'xīn', 'heart'), count: 1, where: 'middle', say: w('中间有一个红色的心。', 'Zhōngjiān yǒu yí gè hóngsè de xīn.', 'In the middle there’s a red heart.') }),
        thing({ id: 'circle', shape: 'circle', colour: 'green', word: w('圆', 'yuán', 'circle'), count: 2, where: 'bottom', say: w('下面有两个绿色的圆。', 'Xiàmiàn yǒu liǎng gè lǜsè de yuán.', 'At the bottom there are two green circles.') }),
      ],
    },
  ],
  describer_phrases: DESCRIBER_PHRASES,
};

export const DRAW_INTERMEDIATE: DrawSpec = {
  id: 'draw-rooms-streets',
  kind: 'draw',
  title: 'Draw what I say: a desk, a park, a wall',
  title_zh: '我说你画：难一点儿',
  level: 'intermediate',
  topic: 'Describing a picture',
  summary: 'Busier pictures with 放着 · 挂着 · 停着 and more colours — describe every thing in Chinese and see how close the drawing comes.',
  role_names: { a: 'Describer', b: 'Drawer' },
  tutor_role: 'b',
  category: 'drills',
  emoji: '✏️',
  scenes: [
    {
      title: w('我的书桌', 'wǒ de shūzhuō', 'My desk'),
      ground: 'table',
      things: [
        thing({ id: 'laptop', emoji: '💻', word: w('电脑', 'diànnǎo', 'computer'), count: 1, where: 'middle', say: w('桌子中间放着一台电脑。', 'Zhuōzi zhōngjiān fàngzhe yì tái diànnǎo.', 'A computer sits in the middle of the desk.') }),
        thing({ id: 'books', emoji: '📚', word: w('书', 'shū', 'books'), count: 1, where: 'left', say: w('电脑左边有一摞书。', 'Diànnǎo zuǒbian yǒu yí luò shū.', 'To the left of the computer there’s a pile of books.') }),
        thing({ id: 'coffee', emoji: '☕', word: w('咖啡', 'kāfēi', 'coffee'), count: 1, where: 'right', say: w('电脑右边有一杯咖啡。', 'Diànnǎo yòubian yǒu yì bēi kāfēi.', 'To the right of the computer there’s a cup of coffee.') }),
        thing({ id: 'pencil', emoji: '✏️', word: w('铅笔', 'qiānbǐ', 'pencil'), count: 2, where: 'bottom', say: w('电脑前面有两支铅笔。', 'Diànnǎo qiánmiàn yǒu liǎng zhī qiānbǐ.', 'In front of the computer there are two pencils.') }),
      ],
    },
    {
      title: w('公园里', 'gōngyuán li', 'In the park'),
      ground: 'grass',
      things: [
        thing({ id: 'tree', emoji: '🌳', word: w('树', 'shù', 'tree'), count: 2, where: 'left', say: w('左边有两棵大树。', 'Zuǒbian yǒu liǎng kē dà shù.', 'On the left there are two big trees.') }),
        thing({ id: 'bike', emoji: '🚲', word: w('自行车', 'zìxíngchē', 'bicycle'), count: 1, where: 'middle', say: w('树的右边停着一辆自行车。', 'Shù de yòubian tíngzhe yí liàng zìxíngchē.', 'To the right of the trees a bicycle is parked.') }),
        thing({ id: 'balloon', emoji: '🎈', word: w('气球', 'qìqiú', 'balloon'), count: 3, where: 'top_right', say: w('右上角飞着三个气球。', 'Yòushàngjiǎo fēizhe sān gè qìqiú.', 'Three balloons are flying in the top right corner.') }),
        thing({ id: 'duck', emoji: '🦆', word: w('鸭子', 'yāzi', 'duck'), count: 2, where: 'bottom_right', say: w('右下角有两只鸭子在游泳。', 'Yòuxiàjiǎo yǒu liǎng zhī yāzi zài yóuyǒng.', 'Two ducks are swimming in the bottom right corner.') }),
      ],
    },
    {
      title: w('墙上', 'qiáng shang', 'On the wall'),
      ground: 'wall',
      things: [
        thing({ id: 'clock', emoji: '🕒', word: w('钟', 'zhōng', 'clock'), count: 1, where: 'top', say: w('墙的上面挂着一个钟。', 'Qiáng de shàngmiàn guàzhe yí gè zhōng.', 'A clock hangs at the top of the wall.') }),
        thing({ id: 'picture', emoji: '🖼️', word: w('画', 'huà', 'picture'), count: 1, where: 'left', say: w('左边挂着一幅画。', 'Zuǒbian guàzhe yì fú huà.', 'A picture hangs on the left.') }),
        thing({ id: 'window', emoji: '🪟', word: w('窗户', 'chuānghu', 'window'), count: 1, where: 'right', say: w('右边有一扇窗户。', 'Yòubian yǒu yí shàn chuānghu.', 'On the right there’s a window.') }),
        thing({ id: 'plant', emoji: '🪴', word: w('植物', 'zhíwù', 'plant'), count: 1, where: 'bottom_right', say: w('窗户下面放着一盆植物。', 'Chuānghu xiàmiàn fàngzhe yì pén zhíwù.', 'A pot plant stands under the window.') }),
      ],
    },
    {
      title: w('颜色和形状', 'yánsè hé xíngzhuàng', 'Colours and shapes'),
      ground: 'none',
      things: [
        thing({ id: 'square', shape: 'square', colour: 'orange', word: w('正方形', 'zhèngfāngxíng', 'square'), count: 1, where: 'top_left', say: w('左上角有一个橙色的正方形。', 'Zuǒshàngjiǎo yǒu yí gè chéngsè de zhèngfāngxíng.', 'In the top left corner there’s an orange square.') }),
        thing({ id: 'triangle', shape: 'triangle', colour: 'purple', word: w('三角形', 'sānjiǎoxíng', 'triangle'), count: 2, where: 'middle', say: w('中间有两个紫色的三角形。', 'Zhōngjiān yǒu liǎng gè zǐsè de sānjiǎoxíng.', 'In the middle there are two purple triangles.') }),
        thing({ id: 'star', shape: 'star', colour: 'blue', word: w('星星', 'xīngxing', 'star'), count: 3, where: 'bottom_right', say: w('右下角有三颗蓝色的星星。', 'Yòuxiàjiǎo yǒu sān kē lánsè de xīngxing.', 'In the bottom right corner there are three blue stars.') }),
        thing({ id: 'circle', shape: 'circle', colour: 'black', word: w('圆', 'yuán', 'circle'), count: 1, where: 'right', say: w('右边有一个黑色的圆。', 'Yòubian yǒu yí gè hēisè de yuán.', 'On the right there’s a black circle.') }),
      ],
    },
    {
      title: w('厨房的桌子', 'chúfáng de zhuōzi', 'The kitchen table'),
      ground: 'table',
      things: [
        thing({ id: 'noodles', emoji: '🍜', word: w('面', 'miàn', 'noodles'), count: 1, where: 'middle', say: w('桌子中间有一碗面。', 'Zhuōzi zhōngjiān yǒu yì wǎn miàn.', 'In the middle of the table there’s a bowl of noodles.') }),
        thing({ id: 'chopsticks', emoji: '🥢', word: w('筷子', 'kuàizi', 'chopsticks'), count: 1, where: 'right', say: w('碗的右边放着一双筷子。', 'Wǎn de yòubian fàngzhe yì shuāng kuàizi.', 'A pair of chopsticks lies to the right of the bowl.') }),
        thing({ id: 'egg', emoji: '🥚', word: w('鸡蛋', 'jīdàn', 'egg'), count: 2, where: 'left', say: w('左边有两个鸡蛋。', 'Zuǒbian yǒu liǎng gè jīdàn.', 'On the left there are two eggs.') }),
        thing({ id: 'fish', emoji: '🐟', word: w('鱼', 'yú', 'fish'), count: 1, where: 'top', say: w('上面有一条鱼。', 'Shàngmiàn yǒu yì tiáo yú.', 'At the top there’s a fish.') }),
      ],
    },
  ],
  describer_phrases: DESCRIBER_PHRASES,
};

/** Easiest first (they join the catalogue in this order). */
export const DRAW_PACKS: DrawSpec[] = [DRAW_BEGINNER, DRAW_INTERMEDIATE];
