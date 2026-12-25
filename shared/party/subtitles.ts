/**
 * 🎬 Bad subtitles (docs/PARTY_GAMES.md) — what he ACTUALLY said, word by word, in blunt English: 这个动物很大，鼻子很长 →
 * "this animal very big, nose very long". The literalness is the joke, so nothing is smoothed and no mistake is mended:
 * the words come out in his order, every little word included (的 "of", 了 "already", 个 "piece").
 *
 * Deterministic, instant and free: the app's own segmenter (shared/chinese/segment.ts) splits the line; each word takes
 * its gloss from CURATED (function words, everyday verbs, the literal compounds: 冰箱 "ice-box"), else from data/gloss.txt
 * (the shipped dictionary's first sense, scripts/build-party-gloss.ts), else character by character ("big-nose").
 *
 * The secret can't leak: a word on the card (or the secret itself) becomes 🚨 CHEATING and costs him; an innocent word
 * whose English gives the answer away (奶茶 "milk tea" when the secret is tea) becomes a black bar, for free. English in
 * the transcript is dropped: that is the family shouting guesses, not him.
 */
import { segmentHanRun, textRuns, NUMERALS, MEASURE_WORDS, type SegmentDictionary } from '../chinese/segment';
import { normalGuess, singular } from './guess';
import type { Secret } from './secrets';
import { CENSORED, CHEATING } from './subtitles-marks';

export { CHEATING, CENSORED };
export const NO_IDEA = '???';

const PAIRS = `
的 of|了 already|是 is|在 at|我 I|你 you|他 he|她 she|它 it|们 -s|我们 we|你们 you-lot|他们 they|她们 they|它们 they|咱们 we|自己 self|大家 everybody|人家 other people
有 have|没 not|没有 not-have|不 no|不是 not is|不会 not can|不能 not can|不要 not want|不用 no need|不可以 not may|不行 no good|不对 not correct|不知道 not know|不好 not good|不一样 not same|别 don't|非常 extremely|很 very|太 too|太了 too|最 most|更 more|比较 kind-of|真 really|真的 really|特别 specially|有点 have-bit|有点儿 have-bit|有一点 have-bit|一点 one bit|一点儿 one bit|一些 some|好像 seems|可能 maybe|一定 definitely|差不多 almost
都 all|也 also|还 still|还是 still-is|还有 still have|就 then|就是 exactly is|才 only-then|又 again|再 again|只 only|只有 only have|已经 already|正在 right-now|刚 just|刚才 just-now|马上 on-horseback|总是 always|常常 often-often|经常 often|有时候 have time|小时候 small-time|的时候 of time|有时 sometimes|一直 one-straight|一起 together|一共 altogether
和 and|跟 with|与 and|或者 or|或 or|但是 but|可是 but|不过 however|因为 because|所以 so|如果 if|虽然 although|然后 after that|那么 so then|而且 and also|除了 except|的话 if-words|比如 for example|例如 for example|其实 actually|当然 of course
对 correct|对了 correct already|给 give|从 from|到 arrive|把 grab|被 got|让 let|用 use|比 than|像 like|向 towards|往 towards|离 away-from|为 for|为了 for|关于 about
会 can|能 can|可以 may|可 may|要 want|想 wish|想要 wish want|应该 should|必须 must|得 so-much|地 -ly|着 -ing|过 once|吗 yes-or-no?|呢 hmm?|吧 maybe|啊 ahh|呀 yah|哦 oh|嗯 umm|呃 err|额 err|哎 aiya|哎呀 aiyaa|嘛 duh|啦 la|哈哈 haha|喂 hello?|所谓 so-called
这 this|那 that|这个 this|那个 that|这些 these|那些 those|这里 here|这儿 here|那里 there|那儿 there|这样 this-way|那样 that-way|这么 this-much|哪 which|哪里 where|哪儿 where|哪个 which|什么 what|谁 who|怎么 how|怎么样 how-like|怎样 how|为什么 for what|多少 many-few|几 how-many|几个 few piece|多 many|少 few|多大 how big|每 every|每个 every piece|每天 every day|别的 other|其他 other|有的 some|另外 another|第一 number one|第 number
个 piece|只 animal-piece|条 long-piece|张 flat-piece|本 book-piece|块 lump|件 item|部 show-piece|声 sound|一声 one sound|位 honourable|双 pair|杯 cup|瓶 bottle|碗 bowl|片 slice|种 kind|次 time|岁 years-old|辆 vehicle-piece|头 head|口 mouth|根 stick|颗 bead|朵 blossom|座 big-lump|下 down|点 dot|一下 one bit|一个 one piece|一只 one animal-piece|一种 one kind|一样 same|两个 two piece|三个 three piece|四个 four piece|一次 one time|第一次 first time
零 zero|一 one|二 two|两 two|三 three|四 four|五 five|六 six|七 seven|八 eight|九 nine|十 ten|百 hundred|千 thousand|万 ten-thousand|亿 hundred-million|半 half
来 come|去 go|上 up|下来 down come|上去 up go|下去 down go|上来 up come|出来 out come|出去 out go|进去 in go|进来 in come|回来 back come|回去 back go|回 go-back|起来 up come|里 inside|里面 inside|外 outside|外面 outside|前 front|前面 front|后 behind|后面 behind|左 left|右 right|左边 left side|右边 right side|旁边 side|上面 top|下面 below|中间 middle|中 middle|附近 nearby|远 far|近 near|边 side|内 inside
大 big|小 small|高 tall|矮 short|低 low|长 long|短 short|胖 fat|瘦 thin|新 new|旧 old|老 old|年轻 young|好 good|坏 bad|热 hot|冷 cold|凉 cool|快 fast|慢 slow|重 heavy|轻 light|硬 hard|软 soft|干净 clean|脏 dirty|贵 expensive|便宜 cheap|难 hard|容易 easy|简单 easy|漂亮 pretty|美 beautiful|好看 good-look|难看 hard-look|好吃 good-eat|难吃 hard-eat|好喝 good-drink|好听 good-listen|好玩 good-play|可爱 can-love|聪明 clever|笨 stupid|有名 have name|有意思 have meaning|没意思 not-have meaning|无聊 no-chat|奇怪 strange|重要 important|危险 dangerous|安全 safe|开心 open-heart|高兴 happy|快乐 happy|生气 make-gas|伤心 hurt-heart|难过 sad|累 tired|饿 hungry|渴 thirsty|饱 full|忙 busy|疼 ouch|可怕 scary|害怕 afraid|怕 afraid|厉害 awesome|老的 old|圆 round|圆的 round|方 square|尖 pointy|空 empty|满 full|香 smells-good|臭 stinky|甜 sweet|酸 sour|苦 bitter|辣 spicy|咸 salty|亮 bright|黑暗 dark
红 red|红色 red-colour|黄 yellow|黄色 yellow-colour|蓝 blue|蓝色 blue-colour|绿 green|绿色 green-colour|白 white|白色 white-colour|黑 black|黑色 black-colour|灰色 grey-colour|棕色 brown-colour|咖啡色 coffee-colour|橙色 orange-colour|粉色 pink-colour|粉红色 pink-colour|紫色 purple-colour|颜色 colour|金色 gold-colour
吃 eat|喝 drink|看 look|看见 look-see|看到 look-see|听 listen|听到 hear|说 say|说话 speak-words|讲 talk|读 read|写 write|走 walk|走路 walk-road|跑 run|跑步 run-steps|跳 jump|跳舞 jump-dance|飞 fly|游 swim|游泳 swim|坐 sit|站 stand|躺 lie-down|睡 sleep|睡觉 sleep|起床 get-up-bed|买 buy|卖 sell|买东西 buy things|做 do|做饭 make-rice|开 open|开车 drive-car|开始 start|关 close|住 live|叫 called|爱 love|喜欢 like|玩 play|玩儿 play|拿 take|放 put|穿 wear|戴 wear|打 hit|打电话 hit-phone|打开 hit-open|打球 hit-ball|洗 wash|洗澡 wash-bath|洗手 wash-hands|刷牙 brush-teeth|哭 cry|笑 laugh|唱歌 sing-song|唱 sing|画 draw|画画 draw-pictures|学 learn|学习 study|教 teach|问 ask|回答 answer|帮 help|帮助 help|找 look-for|找到 found|等 wait|见 see|见面 see-face|认识 recognise|知道 know|觉得 feel|认为 think|以为 thought-wrongly|记得 remember|忘 forget|忘了 forgot|明白 understand|懂 understand|听不懂 listen-not-understand|猜 guess|猜猜 guess-guess|试 try|送 give|带 carry|骑 ride|爬 climb|推 push|拉 pull|切 cut|剪 snip|踢 kick|咬 bite|抓 grab|抱 hug|死 dead|生 born|生病 make-ill|活 alive|休息 rest|工作 work|上班 go-up-work|上课 go-up-class|上学 go-up-school|下班 go-down-work|旅游 travel|旅行 travel|拍照 take photos|照相 take photos|需要 need|希望 hope|告诉 tell|变 change|变成 turn-into|出 exit|进 enter|掉 fall|动 move|用来 used for|属于 belongs to|住在 live at|放在 put at|坐在 sit at|过生日 pass birthday
人 person|人们 people|男人 man|女人 woman|男的 man-one|女的 woman-one|孩子 child|小孩 small-child|小孩子 small-child|小朋友 small-friend|朋友 friend|家 home|家人 home people|家里 home-inside|爸爸 papa|妈妈 mama|哥哥 big-brother|弟弟 little-brother|姐姐 big-sister|妹妹 little-sister|爷爷 grandpa|奶奶 grandma|老人 old-person|先生 mister|外国人 outside-country-person|中国人 China-person|英国人 England-person|英国 England|美国 America|法国 France|德国 Germany|意大利 Italy|非洲 Africa|欧洲 Europe|亚洲 Asia|伦敦 London|中国 China|北京 Beijing
东西 thing|事 matter|事情 matter|地方 place|时候 time|时间 time|今天 today|明天 tomorrow|昨天 yesterday|现在 now|以前 before|以后 after|早上 early|上午 before-noon|中午 noon|下午 after-noon|晚上 evening|夜里 night|白天 white-day|天 sky|天空 sky|天气 sky-air|年 year|月 moon|月亮 moon|日 day|号 number|星期 week|小时 small-hour|分钟 minute|春天 spring|夏天 summer|秋天 autumn|冬天 winter|生日 birth-day|节日 festival|圣诞节 Christmas|新年 new-year|名字 name|意思 meaning|样子 look|问题 problem|故事 story|词 word|字 word|中文 Chinese|英文 English|英语 English|汉语 Chinese|钱 money|礼物 gift
动物 animal|鸟 bird|鱼 fish|狗 dog|小狗 small-dog|猫 cat|小猫 small-cat|马 horse|牛 cow|羊 sheep|猪 pig|鸡 chicken|鸭 duck|虫子 bug|老鼠 old-rat|老虎 old-tiger|长颈鹿 long-neck-deer|猫头鹰 cat-head-eagle|熊猫 bear-cat|河马 river-horse|斑马 stripe-horse|袋鼠 pocket-rat|海豚 sea-pig|海豹 sea-leopard|蜗牛 snail-cow|鼻子 nose|耳朵 ear|眼睛 eye|嘴 mouth|嘴巴 mouth|牙 tooth|牙齿 teeth|头发 head-hair|脖子 neck|手 hand|手指 hand-finger|脚 foot|腿 leg|尾巴 tail|毛 fur|身体 body|身上 body-on|肚子 belly|脸 face|皮 skin|血 blood|骨头 bone|翅膀 wing|胡子 beard
水 water|火 fire|山 mountain|海 sea|大海 big-sea|海里 sea-inside|水上 water-on|水里 water-inside|天上 sky-on|墙上 wall-on|海边 sea-side|河 river|河里 river-inside|湖 lake|树 tree|树上 tree-on|花 flower|草 grass|森林 forest|石头 stone|沙子 sand|太阳 sun|星星 star-star|云 cloud|风 wind|雨 rain|下雨 down-rain|雪 snow|下雪 down-snow|冰 ice|地上 ground-on|空气 air|世界 world|国家 country|城市 city|农村 countryside|路 road|路上 road-on
车 car|汽车 gas-car|火车 fire-car|自行车 self-go-car|公共汽车 public-gas-car|公交车 public-car|出租车 rent-out-car|飞机 flying-machine|船 boat|地铁 ground-iron|摩托车 motor-car|书 book|桌子 table|椅子 chair|床 bed|门 door|窗户 window|房子 house|房间 room|厨房 kitchen|厕所 toilet|洗手间 wash-hand-room|卫生间 hygiene-room|电视 electric-vision|电脑 electric-brain|手机 hand-machine|电话 electric-talk|电影 electric-shadows|电梯 electric-stairs|冰箱 ice-box|洗衣机 wash-clothes-machine|空调 air-adjuster|微波炉 micro-wave-oven|吸尘器 suck-dust-device|机器 machine|灯 lamp|衣服 clothes|裤子 trousers|鞋 shoe|鞋子 shoe|帽子 hat|眼镜 eye-mirror|手套 hand-sleeve|袜子 sock|包 bag|盒子 box|纸 paper|笔 pen|刀 knife|杯子 cup|球 ball|玩具 play-thing|音乐 music|歌 song|游戏 game|图书馆 picture-book-hall|动物园 animal-garden|公园 public-garden|学校 school|医院 doctor-yard|商店 shop|超市 super-market|饭店 rice-shop|饭馆 rice-hall|机场 machine-field|火车站 fire-car-stop|电影院 electric-shadows-yard
饭 rice|米饭 rice|早饭 early-rice|午饭 noon-rice|晚饭 late-rice|菜 dish|肉 meat|牛肉 cow-meat|猪肉 pig-meat|羊肉 sheep-meat|鸡肉 chicken-meat|鸡蛋 chicken-egg|牛奶 cow-milk|茶 tea|咖啡 coffee|啤酒 beer|酒 alcohol|果汁 fruit-juice|水果 water-fruit|西瓜 west-melon|土豆 dirt-bean|面包 flour-bun|面条 flour-strips|糖 sugar|盐 salt|蔬菜 vegetable|冰淇淋 ice-cream|巧克力 chocolate|热狗 hot-dog|饮料 drink-stuff
医生 doctor|老师 teacher|学生 student|警察 police|司机 driver-machine|国王 country-king|女王 woman-king|老板 old-boss|明星 bright-star
`;

/** Hand-written glosses. A leading or trailing "-" means it sticks to its neighbour ("-s", "-ing"). */
export const CURATED: ReadonlyMap<string, string> = new Map(
  PAIRS.trim()
    .split(/[\n|]/)
    .map((p) => {
      const at = p.indexOf(' ');
      return [p.slice(0, at), p.slice(at + 1)] as [string, string];
    }),
);

/**
 * The shortest plain English of a dictionary entry's first usable sense: "to eat" → "eat", "a (large) bowl; …" →
 * "bowl". '' when nothing short is left (see-references, grammar notes).
 */
export function plainGloss(senses: readonly string[]): string {
  let best = '';
  for (const sense of senses) {
    const s = sense.replace(/\([^)]*\)?/g, ' ').replace(/\[[^\]]*\]?/g, ' ');
    for (const part of s.split(/[;,/]/)) {
      const g = part
        .replace(/[!?"“”…]|\.\.\./g, ' ')
        .replace(/\b(?:s(?:b|th)|one's)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^(?:to be|to|a|an|the|be)\s+/i, '')
        .replace(/\s+(?:of|to|with|the|a|as|in|on|for|that)$/i, '')
        .trim();
      if (!g || !/^[\p{Script=Latin}][\p{Script=Latin}\d' .-]*$/u.test(g)) continue;
      if (/^(?:see|variant|abbr|surname|used|suffix|prefix|particle|classifier|measure word|also|old variant|erhua|CL)\b/i.test(g)) continue;
      const words = g.split(' ').length;
      if (words <= 2) return g;
      if (words <= 4 && !best) best = g;
    }
  }
  return best;
}

export function parseGlosses(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    const at = line.indexOf('\t');
    if (at > 0 && !out.has(line.slice(0, at))) out.set(line.slice(0, at), line.slice(at + 1));
  }
  return out;
}

export interface Glosser {
  dict: SegmentDictionary;
  glosses: ReadonlyMap<string, string>;
}

const isNumeral = (ch: string) => NUMERALS.includes(ch);

/** One word's blunt English. */
export function glossWord(word: string, glosses: ReadonlyMap<string, string>): string {
  const direct = CURATED.get(word);
  if (direct) return direct;
  const chars = Array.from(word);
  const one = (w: string): string => CURATED.get(w) ?? glosses.get(w) ?? '';
  // 二十三 → "two-ten-three", 三本 → "three book-piece", 第二次 → "number two time".
  if (chars.some(isNumeral) && chars.every((c, i) => isNumeral(c) || (i === 0 && c === '第') || (i === chars.length - 1 && MEASURE_WORDS.includes(c)))) {
    const first = chars[0] === '第' ? 'number ' : '';
    const digits = chars.filter(isNumeral).map(one).join('-');
    const last = chars[chars.length - 1];
    return `${first}${digits}${isNumeral(last) ? '' : ` ${one(last)}`}`;
  }
  // 看看 → "look-look", 看一看 → "look-one-look", 去不去 → "go-no-go".
  if (chars.length === 2 && chars[0] === chars[1] && one(chars[0])) return `${one(chars[0])}-${one(chars[0])}`;
  if (chars.length === 3 && chars[0] === chars[2] && (chars[1] === '一' || chars[1] === '不') && one(chars[0])) {
    return `${one(chars[0])}-${one(chars[1])}-${one(chars[0])}`;
  }
  const listed = glosses.get(word);
  if (listed) return listed;
  if (chars.length > 2 && chars[chars.length - 1] === '儿') return glossWord(chars.slice(0, -1).join(''), glosses);
  // A glued phrase (非常高兴, 这是): the longest known words in it, else its characters — which is what he said.
  const parts: string[] = [];
  for (let i = 0; i < chars.length; ) {
    let len = Math.min(chars.length - i, chars.length - 1);
    while (len > 1 && !one(chars.slice(i, i + len).join(''))) len--;
    const known = one(chars.slice(i, i + len).join(''));
    if (!known) return NO_IDEA;
    parts.push(known.replace(/^-|-$/g, ''));
    i += len;
  }
  return parts.join(' ');
}

/** Where the words he may not say are in a line of characters: [start, end) pairs. */
function forbiddenSpans(chars: readonly string[], words: readonly string[], secret: Secret): [number, number][] {
  const text = chars.join('');
  const out: [number, number][] = [];
  for (const w of [secret.zh, ...secret.also, ...secret.no.map((n) => n.zh)]) {
    const len = Array.from(w).length;
    if (len === 1) {
      // One character (马, 水): only as a word of its own (小马, 马儿 too) — not inside another word (马上 is "at once").
      const own = [w, `小${w}`, `大${w}`, `老${w}`, `${w}子`, `${w}儿`, `${w}${w}`];
      let at = 0;
      for (const word of words) {
        const n = Array.from(word).length;
        if (own.includes(word)) out.push([at, at + n]);
        at += n;
      }
      continue;
    }
    for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) {
      const start = Array.from(text.slice(0, i)).length;
      out.push([start, start + len]);
    }
  }
  return out;
}

/** Would this gloss give the answer away? Its words, singular, hold all of an answer's words in a row. */
function givesAway(gloss: string, secret: Secret): boolean {
  const g = ` ${normalGuess(gloss.replace(/['’]/g, ' ')).split(' ').map(singular).join(' ')} `;
  const joined = g.replace(/ /g, '');
  return [secret.en, ...secret.ok].some((a) => {
    const want = normalGuess(a).split(' ').map(singular).join(' ');
    return want.length > 2 && (g.includes(` ${want} `) || joined === want.replace(/ /g, ''));
  });
}

export interface Subtitle {
  /** What the family reads. */
  en: string;
  /** He said a word he may not say. */
  cheat: boolean;
}

const PUNCT: Record<string, string> = { '，': ',', ',': ',', '、': ',', '。': '.', '.': '.', '？': '?', '?': '?', '！': '!', '!': '!', '：': ':', '；': ';', '…': '…' };

/** One line of his Chinese → its bad subtitle ('' when there was no Chinese in it). */
export function badSubtitle(text: string, secret: Secret | null, g: Glosser): Subtitle {
  const out: string[] = [];
  let cheat = false;
  let any = false;
  const add = (w: string) => {
    if ((w === CHEATING || w === CENSORED) && out[out.length - 1] === w) return;
    const last = out[out.length - 1];
    // "-s", "-ing", "-ly" stick to the word before (never to a mark).
    if (w.startsWith('-')) {
      if (last && last !== CHEATING && last !== CENSORED && /[a-z]$/i.test(last)) out[out.length - 1] = `${last}${w}`;
      else out.push(w.slice(1));
      return;
    }
    out.push(w);
  };
  for (const run of textRuns(text)) {
    if (run.kind === 'punct') {
      const mark = PUNCT[Array.from(run.text)[0]];
      if (mark && out.length && !/[,.?!:;…]$/.test(out[out.length - 1])) out[out.length - 1] += mark;
      continue;
    }
    if (run.kind !== 'han') continue;
    any = true;
    const words = segmentHanRun(run.text, g.dict);
    const spans = secret ? forbiddenSpans(Array.from(run.text), words, secret) : [];
    let at = 0;
    for (const word of words) {
      const end = at + Array.from(word).length;
      if (spans.some(([a, b]) => a < end && b > at)) {
        cheat = true;
        add(CHEATING);
      } else {
        const gloss = glossWord(word, g.glosses);
        add(secret && givesAway(gloss, secret) ? CENSORED : gloss);
      }
      at = end;
    }
  }
  // Hiding the parts one by one is not enough if they spell the answer together ("hot" + "dog").
  let line = out.join(' ');
  if (secret && !cheat && line && spellsAnswer(line, secret)) line = line.split(' ').map((w) => (partOfAnswer(w, secret) ? CENSORED : w)).join(' ').replace(new RegExp(`${CENSORED}(?: ${CENSORED})+`, 'g'), CENSORED);
  return { en: any ? line : '', cheat };
}

function spellsAnswer(line: string, secret: Secret): boolean {
  const l = ` ${normalGuess(line).split(' ').map(singular).join(' ')} `;
  return [secret.en, ...secret.ok].some((a) => {
    const want = normalGuess(a).split(' ').map(singular).join(' ');
    return want.length > 2 && l.includes(` ${want} `);
  });
}

function partOfAnswer(word: string, secret: Secret): boolean {
  const w = normalGuess(word).split(' ').map(singular);
  return [secret.en, ...secret.ok].some((a) => normalGuess(a).split(' ').map(singular).some((x) => x.length > 2 && w.includes(x)));
}

/** The lines worth reading out at the reveal: the longest and strangest, in the order he said them. */
export function funniestLines(lines: readonly { en: string; cheat: boolean }[], max = 3): number[] {
  const odd = (s: string) => (s.match(/-(?=[a-z])|\bpiece\b|\bof\b|\balready\b|\?\?\?|one bit|yes-or-no/g) ?? []).length;
  return lines
    .map((l, i) => ({ i, score: Math.min(8, l.en.split(' ').length) + 2 * odd(l.en) + (l.cheat ? 6 : 0) }))
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map((x) => x.i)
    .sort((a, b) => a - b);
}
