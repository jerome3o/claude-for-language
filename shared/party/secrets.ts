/**
 * 🎬 Bad subtitles (docs/PARTY_GAMES.md) — the secrets he describes: a picture, the English, the Chinese, the words he
 * may NOT say (the word itself and its other names are always out), and the English answers that count.
 *
 * Picked for a family of mixed ages: things a seven-year-old and a grandparent both know, that can be described with
 * everyday Chinese (what it looks like, where it is, who uses it). `easy` = one plain clue does it; `harder` = famous
 * places, jobs, ideas. A new secret is one line in ROWS; secrets.test.ts checks its pinyin, that its own answers are
 * accepted and that no two secrets share an answer.
 *
 * Row: id · emoji · English · 汉字 · pinyin · category · level · other English answers (a|b) · other Chinese names, never
 * allowed (a|b) · forbidden clue words (汉字/pinyin/English|…).
 */
import type { PartyLevel } from './types';

export type SecretCategory = 'animal' | 'food' | 'thing' | 'job' | 'place' | 'nature';

export interface ForbiddenWord {
  zh: string;
  py: string;
  en: string;
}

export interface Secret {
  id: string;
  emoji: string;
  en: string;
  zh: string;
  py: string;
  cat: SecretCategory;
  level: PartyLevel;
  /** English answers that count, beside `en`. */
  ok: string[];
  /** Its other Chinese names (never allowed; not shown). */
  also: string[];
  /** The words on his card he may not say. */
  no: ForbiddenWord[];
}

const ROWS = `
elephant·🐘·elephant·大象·dàxiàng·animal·easy··象·鼻子/bízi/nose
giraffe·🦒·giraffe·长颈鹿·chángjǐnglù·animal·easy··鹿·脖子/bózi/neck
panda·🐼·panda·熊猫·xióngmāo·animal·easy·giant panda|panda bear·大熊猫·竹子/zhúzi/bamboo
penguin·🐧·penguin·企鹅·qǐ'é·animal·easy···南极/nánjí/South Pole
monkey·🐵·monkey·猴子·hóuzi·animal·easy·ape|chimp|chimpanzee·猴·香蕉/xiāngjiāo/banana
rabbit·🐰·rabbit·兔子·tùzi·animal·easy·bunny|hare|bunny rabbit·兔·耳朵/ěrduo/ear|胡萝卜/húluóbo/carrot
cat·🐱·cat·猫·māo·animal·easy·kitty|kitten|pussycat·猫咪·老鼠/lǎoshǔ/mouse
dog·🐶·dog·狗·gǒu·animal·easy·puppy|doggy|hound·小狗·朋友/péngyou/friend
cow·🐮·cow·牛·niú·animal·easy·bull|ox·奶牛·牛奶/niúnǎi/milk
pig·🐷·pig·猪·zhū·animal·easy·piggy|hog·小猪·胖/pàng/fat
horse·🐴·horse·马·mǎ·animal·easy·pony··骑/qí/to ride
duck·🦆·duck·鸭子·yāzi·animal·easy·duckling·鸭·水/shuǐ/water
lion·🦁·lion·狮子·shīzi·animal·easy··狮·国王/guówáng/king
snake·🐍·snake·蛇·shé·animal·easy·serpent··脚/jiǎo/foot
frog·🐸·frog·青蛙·qīngwā·animal·easy·toad·蛙·绿色/lǜsè/green
fish·🐟·fish·鱼·yú·animal·easy·goldfish··水/shuǐ/water
spider·🕷️·spider·蜘蛛·zhīzhū·animal·easy···八/bā/eight
butterfly·🦋·butterfly·蝴蝶·húdié·animal·easy···飞/fēi/to fly
turtle·🐢·turtle·乌龟·wūguī·animal·easy·tortoise·龟·慢/màn/slow
mouse·🐭·mouse·老鼠·lǎoshǔ·animal·easy·rat|mice·鼠·猫/māo/cat
shark·🦈·shark·鲨鱼·shāyú·animal·harder···鱼/yú/fish|海/hǎi/sea|牙/yá/tooth
kangaroo·🦘·kangaroo·袋鼠·dàishǔ·animal·harder·wallaby··跳/tiào/to jump|澳大利亚/àodàlìyà/Australia
crocodile·🐊·crocodile·鳄鱼·èyú·animal·harder·alligator|croc··嘴/zuǐ/mouth|河/hé/river
owl·🦉·owl·猫头鹰·māotóuyīng·animal·harder···晚上/wǎnshang/night|眼睛/yǎnjing/eye
octopus·🐙·octopus·章鱼·zhāngyú·animal·harder·squid··八/bā/eight|海/hǎi/sea
bee·🐝·bee·蜜蜂·mìfēng·animal·harder·bumblebee|honey bee|honeybee|wasp··花/huā/flower|蜂蜜/fēngmì/honey
hedgehog·🦔·hedgehog·刺猬·cìwei·animal·harder·porcupine··小/xiǎo/small|刺/cì/spike
camel·🐪·camel·骆驼·luòtuo·animal·harder···沙漠/shāmò/desert|水/shuǐ/water
dolphin·🐬·dolphin·海豚·hǎitún·animal·harder···海/hǎi/sea|聪明/cōngming/clever
dinosaur·🦕·dinosaur·恐龙·kǒnglóng·animal·harder·t rex|trex|dino··以前/yǐqián/before|大/dà/big
pizza·🍕·pizza·比萨·bǐsà·food·easy··披萨|比萨饼·意大利/yìdàlì/Italy
ice-cream·🍦·ice cream·冰淇淋·bīngqílín·food·easy·icecream|gelato|ice cream cone·冰激凌·冰/bīng/ice
banana·🍌·banana·香蕉·xiāngjiāo·food·easy···猴子/hóuzi/monkey|黄色/huángsè/yellow
apple·🍎·apple·苹果·píngguǒ·food·easy···红色/hóngsè/red
egg·🥚·egg·鸡蛋·jīdàn·food·easy·fried egg|boiled egg·蛋·鸡/jī/chicken
milk·🥛·milk·牛奶·niúnǎi·food·easy··奶·牛/niú/cow
cake·🎂·cake·蛋糕·dàngāo·food·easy·birthday cake|gateau·生日蛋糕·生日/shēngrì/birthday
coffee·☕·coffee·咖啡·kāfēi·food·easy·latte|cappuccino|espresso··早上/zǎoshang/morning
bread·🍞·bread·面包·miànbāo·food·easy·loaf|loaf of bread|toast··早饭/zǎofàn/breakfast
hamburger·🍔·hamburger·汉堡·hànbǎo·food·easy·burger|cheeseburger|beefburger·汉堡包·美国/měiguó/America
noodles·🍜·noodles·面条·miàntiáo·food·easy·noodle|ramen|spaghetti|pasta·面·长/cháng/long
chocolate·🍫·chocolate·巧克力·qiǎokèlì·food·easy·chocolate bar··甜/tián/sweet
carrot·🥕·carrot·胡萝卜·húluóbo·food·easy···兔子/tùzi/rabbit
watermelon·🍉·watermelon·西瓜·xīguā·food·easy·melon··夏天/xiàtiān/summer
chips·🍟·chips·薯条·shǔtiáo·food·easy·fries|french fries|chip··土豆/tǔdòu/potato
strawberry·🍓·strawberry·草莓·cǎoméi·food·easy···红色/hóngsè/red
cheese·🧀·cheese·奶酪·nǎilào·food·harder·cheddar·芝士·牛奶/niúnǎi/milk|老鼠/lǎoshǔ/mouse
wine·🍷·wine·红酒·hóngjiǔ·food·harder·red wine·葡萄酒|酒·葡萄/pútao/grape|喝/hē/to drink
popcorn·🍿·popcorn·爆米花·bàomǐhuā·food·harder···电影/diànyǐng/film|玉米/yùmǐ/corn
dumplings·🥟·dumplings·饺子·jiǎozi·food·harder·dumpling|gyoza|jiaozi··中国/zhōngguó/China|包/bāo/to wrap
honey·🍯·honey·蜂蜜·fēngmì·food·harder···蜜蜂/mìfēng/bee|甜/tián/sweet
lemon·🍋·lemon·柠檬·níngméng·food·harder·lime··酸/suān/sour|黄色/huángsè/yellow
sandwich·🥪·sandwich·三明治·sānmíngzhì·food·harder·toastie··面包/miànbāo/bread|中午/zhōngwǔ/noon
turkey·🦃·turkey·火鸡·huǒjī·food·harder·roast turkey··鸡/jī/chicken|圣诞节/shèngdànjié/Christmas
phone·📱·phone·手机·shǒujī·thing·easy·mobile|mobile phone|cell phone|cellphone|telephone|smartphone|iphone·电话·打电话/dǎ diànhuà/to phone
umbrella·☂️·umbrella·雨伞·yǔsǎn·thing·easy·brolly·伞·下雨/xià yǔ/to rain
car·🚗·car·汽车·qìchē·thing·easy·automobile·车|小汽车·开/kāi/to drive
bicycle·🚲·bicycle·自行车·zìxíngchē·thing·easy·bike|push bike|cycle·单车|脚踏车·骑/qí/to ride
plane·✈️·plane·飞机·fēijī·thing·easy·aeroplane|airplane|aircraft|jet··飞/fēi/to fly
train·🚂·train·火车·huǒchē·thing·easy·steam train|railway··车/chē/vehicle
bed·🛏️·bed·床·chuáng·thing·easy···睡觉/shuìjiào/to sleep
clock·⏰·clock·钟·zhōng·thing·easy·alarm clock|watch·闹钟·时间/shíjiān/time
glasses·👓·glasses·眼镜·yǎnjìng·thing·easy·spectacles|specs|sunglasses··眼睛/yǎnjing/eye
toothbrush·🪥·toothbrush·牙刷·yáshuā·thing·easy·electric toothbrush··牙/yá/tooth
sock·🧦·socks·袜子·wàzi·thing·easy·sock··脚/jiǎo/foot
hat·🎩·hat·帽子·màozi·thing·easy·top hat|cap··头/tóu/head
key·🔑·key·钥匙·yàoshi·thing·easy·keys|door key··门/mén/door
book·📚·book·书·shū·thing·easy·books··看/kàn/to read
tv·📺·TV·电视·diànshì·thing·easy·television|telly|tv set·电视机·看/kàn/to watch
fridge·🧊·fridge·冰箱·bīngxiāng·thing·easy·refrigerator|freezer··冷/lěng/cold
toilet·🚽·toilet·马桶·mǎtǒng·thing·easy·loo|lavatory|wc|bog·厕所|卫生间·水/shuǐ/water
balloon·🎈·balloon·气球·qìqiú·thing·easy···生日/shēngrì/birthday
football·⚽·football·足球·zúqiú·thing·easy·soccer|soccer ball|ball··踢/tī/to kick
christmas-tree·🎄·Christmas tree·圣诞树·shèngdànshù·thing·easy·xmas tree··树/shù/tree
present·🎁·present·礼物·lǐwù·thing·easy·gift|christmas present|birthday present··生日/shēngrì/birthday
guitar·🎸·guitar·吉他·jítā·thing·harder·electric guitar··音乐/yīnyuè/music|弹/tán/to play
piano·🎹·piano·钢琴·gāngqín·thing·harder·keyboard|grand piano··音乐/yīnyuè/music|黑/hēi/black
camera·📷·camera·照相机·zhàoxiàngjī·thing·harder··相机·照片/zhàopiàn/photo|拍/pāi/to take a photo
candle·🕯️·candle·蜡烛·làzhú·thing·harder···火/huǒ/fire|生日/shēngrì/birthday
mirror·🪞·mirror·镜子·jìngzi·thing·harder·looking glass··看/kàn/to look|自己/zìjǐ/oneself
washing-machine·🧺·washing machine·洗衣机·xǐyījī·thing·harder·washer··衣服/yīfu/clothes|洗/xǐ/to wash
robot·🤖·robot·机器人·jīqìrén·thing·harder·android··人/rén/person|电脑/diànnǎo/computer
rocket·🚀·rocket·火箭·huǒjiàn·thing·harder·spaceship|space rocket|space ship·飞船·月亮/yuèliang/moon|飞/fēi/to fly
crown·👑·crown·王冠·wángguān·thing·harder·tiara·皇冠·国王/guówáng/king|头/tóu/head
passport·🛂·passport·护照·hùzhào·thing·harder···飞机/fēijī/plane|国家/guójiā/country
lift·🛗·lift·电梯·diàntī·thing·harder·elevator··楼/lóu/floor|上/shàng/up
submarine·🌊·submarine·潜水艇·qiánshuǐtǐng·thing·harder·sub·潜艇·水/shuǐ/water|船/chuán/boat
ghost·👻·ghost·鬼·guǐ·thing·harder·spirit|spook·幽灵·怕/pà/afraid|白色/báisè/white
dragon·🐉·dragon·龙·lóng·thing·harder···火/huǒ/fire|飞/fēi/to fly
snowman·⛄·snowman·雪人·xuěrén·thing·harder·snow man··雪/xuě/snow|冬天/dōngtiān/winter
unicorn·🦄·unicorn·独角兽·dújiǎoshòu·thing·harder···马/mǎ/horse|白色/báisè/white
doctor·🧑‍⚕️·doctor·医生·yīshēng·job·easy·gp|physician·大夫·医院/yīyuàn/hospital
teacher·🧑‍🏫·teacher·老师·lǎoshī·job·easy·professor|school teacher··学生/xuésheng/student
policeman·👮·police officer·警察·jǐngchá·job·easy·police|policeman|policewoman|cop|police man··车/chē/car
chef·🧑‍🍳·chef·厨师·chúshī·job·easy·cook··做饭/zuò fàn/to cook
father-christmas·🎅·Father Christmas·圣诞老人·shèngdàn lǎorén·job·easy·santa|santa claus|father xmas|st nick|saint nicholas··礼物/lǐwù/present|圣诞节/shèngdànjié/Christmas
firefighter·🧑‍🚒·firefighter·消防员·xiāofángyuán·job·easy·fireman|firewoman|fire fighter|fire man··火/huǒ/fire
baby·👶·baby·宝宝·bǎobao·job·easy·infant|toddler·婴儿·小/xiǎo/small
king·🤴·king·国王·guówáng·job·easy·prince··国家/guójiā/country
astronaut·🧑‍🚀·astronaut·宇航员·yǔhángyuán·job·harder·spaceman|cosmonaut|space man·航天员·月亮/yuèliang/moon|飞/fēi/to fly
dentist·🦷·dentist·牙医·yáyī·job·harder·tooth doctor··牙/yá/tooth|医生/yīshēng/doctor
pilot·🧑‍✈️·pilot·飞行员·fēixíngyuán·job·harder·airline pilot··飞机/fēijī/plane|开/kāi/to drive
clown·🤡·clown·小丑·xiǎochǒu·job·harder·jester··笑/xiào/to laugh|鼻子/bízi/nose
magician·🪄·magician·魔术师·móshùshī·job·harder·wizard··兔子/tùzi/rabbit|帽子/màozi/hat
pirate·🏴‍☠️·pirate·海盗·hǎidào·job·harder···船/chuán/ship|海/hǎi/sea
farmer·🧑‍🌾·farmer·农民·nóngmín·job·harder··农夫·牛/niú/cow|菜/cài/vegetables
hairdresser·💇·hairdresser·理发师·lǐfàshī·job·harder·barber|hair dresser|hair stylist··头发/tóufa/hair|剪/jiǎn/to cut
vampire·🧛·vampire·吸血鬼·xīxuèguǐ·job·harder·dracula··血/xuè/blood|晚上/wǎnshang/night
queen·👸·queen·女王·nǚwáng·job·harder·princess·王后·英国/yīngguó/Britain|国王/guówáng/king
school·🏫·school·学校·xuéxiào·place·easy·primary school|classroom··学生/xuésheng/student
beach·🏖️·beach·海边·hǎibiān·place·easy·seaside|the seaside|sea·海滩|沙滩·游泳/yóuyǒng/to swim
hospital·🏥·hospital·医院·yīyuàn·place·easy·clinic··医生/yīshēng/doctor
zoo·🦓·zoo·动物园·dòngwùyuán·place·easy·safari park··动物/dòngwù/animal
supermarket·🛒·supermarket·超市·chāoshì·place·easy·shop|grocery store|store··买/mǎi/to buy
airport·🛫·airport·机场·jīchǎng·place·easy···飞机/fēijī/plane
cinema·🎬·cinema·电影院·diànyǐngyuàn·place·easy·movie theater|movie theatre|the movies|movies|the pictures··电影/diànyǐng/film
swimming-pool·🏊·swimming pool·游泳池·yóuyǒngchí·place·easy·pool|swimming··游泳/yóuyǒng/to swim
library·📖·library·图书馆·túshūguǎn·place·harder···书/shū/book|安静/ānjìng/quiet
eiffel-tower·🗼·Eiffel Tower·埃菲尔铁塔·āifēi'ěr tiětǎ·place·harder·paris tower··巴黎/bālí/Paris|法国/fǎguó/France
great-wall·🧱·Great Wall of China·长城·chángchéng·place·harder·great wall|wall of china|chinese wall··中国/zhōngguó/China|长/cháng/long
statue-of-liberty·🗽·Statue of Liberty·自由女神像·zìyóu nǚshén xiàng·place·harder·liberty statue|lady liberty·自由女神·纽约/niǔyuē/New York|美国/měiguó/America
pyramids·🔺·pyramids·金字塔·jīnzìtǎ·place·harder·pyramid|egyptian pyramids··埃及/āijí/Egypt|沙漠/shāmò/desert
big-ben·🕰️·Big Ben·大本钟·dàběnzhōng·place·harder·clock tower|elizabeth tower··伦敦/lúndūn/London|钟/zhōng/clock
castle·🏰·castle·城堡·chéngbǎo·place·harder·fort|fortress··国王/guówáng/king|老/lǎo/old
prison·🔒·prison·监狱·jiānyù·place·harder·jail|gaol··坏/huài/bad|警察/jǐngchá/police
graveyard·🪦·graveyard·墓地·mùdì·place·harder·cemetery|grave··死/sǐ/to die|人/rén/person
funfair·🎡·funfair·游乐园·yóulèyuán·place·harder·theme park|amusement park|fair|fun fair|fairground|disneyland··玩/wán/to play|孩子/háizi/child
sun·☀️·sun·太阳·tàiyáng·nature·easy·the sun|sunshine··热/rè/hot
moon·🌙·moon·月亮·yuèliang·nature·easy·the moon·月球·晚上/wǎnshang/night
rain·🌧️·rain·雨·yǔ·nature·easy·raining|rainy·下雨·伞/sǎn/umbrella
snow·❄️·snow·雪·xuě·nature·easy·snowing|snowflake·下雪·冬天/dōngtiān/winter
tree·🌳·tree·树·shù·nature·easy·trees·大树·绿色/lǜsè/green
flower·🌸·flower·花·huā·nature·easy·flowers|blossom··漂亮/piàoliang/pretty
rainbow·🌈·rainbow·彩虹·cǎihóng·nature·harder···颜色/yánsè/colour|雨/yǔ/rain
volcano·🌋·volcano·火山·huǒshān·nature·harder···山/shān/mountain|火/huǒ/fire
desert·🏜️·desert·沙漠·shāmò·nature·harder·sahara··水/shuǐ/water|热/rè/hot
mountain·⛰️·mountain·山·shān·nature·harder·hill|everest|mount everest··高/gāo/high|爬/pá/to climb
island·🏝️·island·岛·dǎo·nature·harder·desert island··海/hǎi/sea|水/shuǐ/water
star·⭐·star·星星·xīngxing·nature·harder·stars·星·晚上/wǎnshang/night|天/tiān/sky
lightning·⚡·lightning·闪电·shǎndiàn·nature·harder·thunder|thunder and lightning|storm|thunderstorm··雨/yǔ/rain|光/guāng/light
`;

const list = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean);

export const SECRETS: readonly Secret[] = ROWS.trim()
  .split('\n')
  .map((row) => {
    const [id, emoji, en, zh, py, cat, level, ok, also, no] = row.split('·');
    return {
      id, emoji, en, zh, py,
      cat: cat as SecretCategory,
      level: level as PartyLevel,
      ok: list(ok),
      also: list(also),
      no: list(no).map((w) => {
        const [wz, wp, we] = w.split('/');
        return { zh: wz, py: wp, en: we };
      }),
    };
  });

export function findSecret(id: string): Secret | null {
  return SECRETS.find((x) => x.id === id) ?? null;
}

/** A secret not used in this room yet (all used → any but the last ones), by `rnd` → 0 ≤ x < 1. */
export function pickSecret(level: PartyLevel, used: readonly string[], rnd: () => number): Secret {
  const pool = SECRETS.filter((x) => x.level === level);
  const fresh = pool.filter((x) => !used.includes(x.id));
  const from = fresh.length ? fresh : pool.filter((x) => x.id !== used[used.length - 1]);
  return from[Math.min(from.length - 1, Math.floor(rnd() * from.length))];
}

export const CHOICE_COUNT = 6;

/** 👶 The pictures a young player taps: the secret among others of its kind, shuffled. */
export function choicesFor(secret: Secret, rnd: () => number): { emoji: string; en: string }[] {
  const shuffle = <T>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(rnd() * (i + 1)));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const same = shuffle(SECRETS.filter((x) => x.id !== secret.id && x.cat === secret.cat));
  return shuffle([secret, ...same.slice(0, CHOICE_COUNT - 1)]).map(({ emoji, en }) => ({ emoji, en }));
}
