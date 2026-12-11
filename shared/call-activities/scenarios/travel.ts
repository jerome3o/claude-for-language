/**
 * 旅游 · A trip to China — the travel scenario games (DATA only; the engine deals the rounds).
 *
 * From his tutor's list of travel situations (旅游场景), in the order of a trip (travel_step 1–14).
 * Steps 6 (Didi / hotel) and 11 (haggling / souvenirs) already exist as games and are skipped.
 *
 * The student's card is an English TASK (he makes the Chinese himself); the tutor's console is
 * natural Chinese. Every field is answered only by the OTHER side's lines. Real cities and sights are
 * fine; hotels, shops and people are fictional. Pinyin follows the card standard (tone marks, words
 * joined, 一 / 不 tone changes written, no other sandhi).
 */

import type { ActivityWord, ScenarioField, ScenarioLine, ScenarioOption, ScenarioSpec } from '../types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });
const l = (icon: string, hanzi: string, pinyin: string, english: string): ScenarioLine => ({ icon, hanzi, pinyin, english });
const choice = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string): ScenarioField =>
  ({ id, by, label, type: 'choice', options, answer });
const multi = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string[]): ScenarioField =>
  ({ id, by, label, type: 'multi', options, answer });
const num = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string, unit: ActivityWord): ScenarioField =>
  ({ id, by, label, type: 'number', answer, unit });
const digits = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string, unit: ActivityWord): ScenarioField =>
  ({ id, by, label, type: 'number', answer, unit, digits: true });
const time = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField =>
  ({ id, by, label, type: 'time', answer });

// ---- shared units ----
const YUAN = w('元', 'yuán', 'yuan');
const DAYS = w('天', 'tiān', 'days');
const PEOPLE = w('人', 'rén', 'people');
const TICKETS = w('张', 'zhāng', 'tickets');
const BAGS = w('件', 'jiàn', 'bags');
const KG = w('公斤', 'gōngjīn', 'kg');
const MINUTES = w('分钟', 'fēnzhōng', 'minutes');
const HOURS = w('小时', 'xiǎoshí', 'hours');
const YEAR = w('年', 'nián', 'year');
const CARRIAGE = w('号车厢', 'hào chēxiāng', 'carriage');
const WINDOW_NO = w('号窗口', 'hào chuāngkǒu', 'desk no.');
const SKEWERS = w('串', 'chuàn', 'skewers');
const STARS = w('颗星', 'kē xīng', 'stars');

// ---- shared option sets ----
const INTERESTS = [
  o('history', '历史', 'lìshǐ', 'history'),
  o('food', '美食', 'měishí', 'food'),
  o('nature', '自然风光', 'zìrán fēngguāng', 'nature and scenery'),
  o('shopping', '购物', 'gòuwù', 'shopping'),
  o('nightlife', '夜生活', 'yèshēnghuó', 'nightlife'),
  o('photos', '摄影', 'shèyǐng', 'photography'),
];

const SEAT_PREF = [
  o('window', '靠窗', 'kào chuāng', 'a window seat'),
  o('aisle', '靠过道', 'kào guòdào', 'an aisle seat'),
  o('middle', '中间', 'zhōngjiān', 'a middle seat'),
  o('any', '都可以', 'dōu kěyǐ', 'doesn’t mind'),
];

const TRAIN_CLASS = [
  o('second', '二等座', 'èrděngzuò', 'second class'),
  o('first', '一等座', 'yīděngzuò', 'first class'),
  o('business', '商务座', 'shāngwùzuò', 'business class'),
  o('standing', '无座', 'wúzuò', 'standing, no seat'),
];

const DYNASTIES = [
  o('qin', '秦朝', 'Qíncháo', 'the Qin dynasty'),
  o('han', '汉朝', 'Hàncháo', 'the Han dynasty'),
  o('tang', '唐朝', 'Tángcháo', 'the Tang dynasty'),
  o('song', '宋朝', 'Sòngcháo', 'the Song dynasty'),
  o('ming', '明朝', 'Míngcháo', 'the Ming dynasty'),
  o('qing', '清朝', 'Qīngcháo', 'the Qing dynasty'),
];

const SPICE = [
  o('none', '不辣', 'bú là', 'not spicy'),
  o('mild', '微辣', 'wēi là', 'a little spicy'),
  o('medium', '中辣', 'zhōng là', 'medium spicy'),
  o('hot', '特辣', 'tè là', 'extra hot'),
];

// =====================================================================================
// Step 1 · 🧭 安排行程 — plan the itinerary and the budget
// =====================================================================================

const ITINERARY: ScenarioSpec = {
  id: 'sc-travel-itinerary',
  kind: 'scenario',
  emoji: '🧭',
  category: 'travel',
  travel_step: 1,
  title: 'Plan the itinerary',
  title_zh: '安排行程',
  level: 'intermediate',
  topic: 'Planning a trip and a budget',
  summary: 'At a travel agency: tell the agent your days, budget and interests — she plans the route, and you note the order of the sights and the cost.',
  role_names: { a: 'Traveller', b: 'Travel agent' },
  tutor_role: 'b',
  roles: { a: w('游客', 'yóukè', 'Traveller'), b: w('旅行社顾问', 'lǚxíngshè gùwèn', 'Travel agent') },
  setup: {
    a: w('你在旅行社安排一次中国旅行。告诉顾问你想要什么，再记下她的安排。', 'Nǐ zài lǚxíngshè ānpái yí cì Zhōngguó lǚxíng. Gàosu gùwèn nǐ xiǎng yào shénme, zài jìxià tā de ānpái.', 'You’re at a travel agency planning a trip to China. Tell the agent what you want, then note her plan.'),
    b: w('一位外国游客来旅行社咨询。问清楚他玩几天、预算多少、对什么感兴趣，再介绍你的路线。', 'Yí wèi wàiguó yóukè lái lǚxíngshè zīxún. Wèn qīngchu tā wán jǐ tiān, yùsuàn duōshao, duì shénme gǎn xìngqù, zài jièshào nǐ de lùxiàn.', 'A foreign visitor comes in for advice. Find out his days, budget and interests, then present your route.'),
  },
  phrases: {
    a: [
      w('我打算玩十天。', 'Wǒ dǎsuàn wán shí tiān.', 'I’m planning to spend ten days.'),
      w('我的预算是一万块左右。', 'Wǒ de yùsuàn shì yíwàn kuài zuǒyòu.', 'My budget is about ¥10,000.'),
      w('我对历史很感兴趣。', 'Wǒ duì lìshǐ hěn gǎn xìngqù.', 'I’m very interested in history.'),
      w('第一天先去哪儿？然后呢？', 'Dì yī tiān xiān qù nǎr? Ránhòu ne?', 'Where do we go first on day one? And then?'),
      w('一共多少钱？包不包酒店？', 'Yígòng duōshao qián? Bāo bu bāo jiǔdiàn?', 'How much altogether? Is the hotel included?'),
      w('有没有便宜一点的？', 'Yǒu méiyǒu piányi yìdiǎn de?', 'Is there anything a bit cheaper?'),
      w('下雨的话怎么办？', 'Xià yǔ dehuà zěnme bàn?', 'What happens if it rains?'),
    ],
    b: [
      w('您打算玩几天？', 'Nín dǎsuàn wán jǐ tiān?', 'How many days are you planning?'),
      w('您的预算大概多少？', 'Nín de yùsuàn dàgài duōshao?', 'Roughly what’s your budget?'),
      w('您对什么感兴趣？', 'Nín duì shénme gǎn xìngqù?', 'What are you interested in?'),
      w('我给您推荐一条路线。', 'Wǒ gěi nín tuījiàn yì tiáo lùxiàn.', 'Let me suggest a route.'),
      w('第一天先去这儿，然后去那儿。', 'Dì yī tiān xiān qù zhèr, ránhòu qù nàr.', 'On day one, first here, then there.'),
      w('这个价格包酒店和门票。', 'Zhège jiàgé bāo jiǔdiàn hé ménpiào.', 'This price includes the hotel and tickets.'),
      w('这样就超预算了。', 'Zhèyàng jiù chāo yùsuàn le.', 'That would go over your budget.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('北京五日游', 'Běijīng wǔ rì yóu', 'Five days in Beijing'),
      card: [
        l('📅', '去北京玩五天。', 'Qù Běijīng wán wǔ tiān.', 'Trip: Beijing, 5 days.'),
        l('💰', '预算：每人八千块。', 'Yùsuàn: měi rén bāqiān kuài.', 'Budget: ¥8,000 per person.'),
        l('🏯', '你对历史很感兴趣，不喜欢购物。', 'Nǐ duì lìshǐ hěn gǎn xìngqù, bù xǐhuan gòuwù.', 'You love history. Shopping doesn’t interest you.'),
        l('❓', '问清楚第一天去哪儿，每人一共多少钱。', 'Wèn qīngchu dì yī tiān qù nǎr, měi rén yígòng duōshao qián.', 'Find out where you go on day 1 and what the plan costs per person.'),
      ],
      console: [
        l('🧭', '北京五日游，历史路线。', 'Běijīng wǔ rì yóu, lìshǐ lùxiàn.', 'Beijing in 5 days: the history route.'),
        l('📍', '第一天先去长城，第二天去故宫。', 'Dì yī tiān xiān qù Chángchéng, dì èr tiān qù Gùgōng.', 'Day 1: the Great Wall. Day 2: the Forbidden City.'),
        l('📅', '第三天天坛，第四天颐和园，第五天自由活动。', 'Dì sān tiān Tiāntán, dì sì tiān Yíhéyuán, dì wǔ tiān zìyóu huódòng.', 'Day 3: the Temple of Heaven. Day 4: the Summer Palace. Day 5: free time.'),
        l('💴', '每人六千八，包酒店和门票，不包机票。', 'Měi rén liùqiān bā, bāo jiǔdiàn hé ménpiào, bù bāo jīpiào.', '¥6,800 per person: hotel and tickets included, flights not.'),
      ],
      fields: [
        num('days', 'b', w('他打算玩几天？', 'Tā dǎsuàn wán jǐ tiān?', 'How many days is he staying?'), '5', DAYS),
        num('budget', 'b', w('他的预算是每人多少钱？', 'Tā de yùsuàn shì měi rén duōshao qián?', 'His budget per person?'), '8000', YUAN),
        multi('likes', 'b', w('他对什么感兴趣？', 'Tā duì shénme gǎn xìngqù?', 'What is he interested in?'), INTERESTS, ['history']),
        choice('day1', 'a', w('第一天去哪儿？', 'Dì yī tiān qù nǎr?', 'Where do you go on day 1?'), [
          o('wall', '长城', 'Chángchéng', 'the Great Wall'),
          o('palace', '故宫', 'Gùgōng', 'the Forbidden City'),
          o('temple', '天坛', 'Tiāntán', 'the Temple of Heaven'),
          o('summer', '颐和园', 'Yíhéyuán', 'the Summer Palace'),
          o('warriors', '兵马俑', 'Bīngmǎyǒng', 'the Terracotta Warriors'),
        ], 'wall'),
        num('cost', 'a', w('每人多少钱？', 'Měi rén duōshao qián?', 'How much per person?'), '6800', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('北京和西安七日游', 'Běijīng hé Xī\'ān qī rì yóu', 'Beijing and Xi’an in a week'),
      card: [
        l('📅', '玩七天，去北京和西安。', 'Wán qī tiān, qù Běijīng hé Xī\'ān.', 'Trip: 7 days, Beijing and Xi’an.'),
        l('💰', '预算：每人一万二。', 'Yùsuàn: měi rén yíwàn èr.', 'Budget: ¥12,000 per person.'),
        l('🥢', '你喜欢历史，也特别喜欢吃。', 'Nǐ xǐhuan lìshǐ, yě tèbié xǐhuan chī.', 'You love history, and you really love food.'),
        l('❓', '问清楚先去哪个城市，在西安玩几天，每人多少钱。', 'Wèn qīngchu xiān qù nǎge chéngshì, zài Xī\'ān wán jǐ tiān, měi rén duōshao qián.', 'Find out which city comes first, how many days in Xi’an, and the cost per person.'),
      ],
      console: [
        l('🚄', '先在北京玩三天，然后坐高铁去西安，玩四天。', 'Xiān zài Běijīng wán sān tiān, ránhòu zuò gāotiě qù Xī\'ān, wán sì tiān.', 'First 3 days in Beijing, then the high-speed train to Xi’an for 4 days.'),
        l('🏺', '在西安一定要去看兵马俑，晚上去回民街吃小吃。', 'Zài Xī\'ān yídìng yào qù kàn Bīngmǎyǒng, wǎnshang qù Huímín Jiē chī xiǎochī.', 'In Xi’an: the Terracotta Warriors, and street food on Muslim Street in the evening.'),
        l('💴', '每人一万零八百，包高铁票、酒店和门票。', 'Měi rén yíwàn líng bābǎi, bāo gāotiě piào, jiǔdiàn hé ménpiào.', '¥10,800 per person: trains, hotels and tickets included.'),
        l('🌞', '七月的西安很热，要带帽子。', 'Qīyuè de Xī\'ān hěn rè, yào dài màozi.', 'Xi’an is very hot in July — bring a hat.'),
      ],
      fields: [
        num('days', 'b', w('他打算玩几天？', 'Tā dǎsuàn wán jǐ tiān?', 'How many days is he staying?'), '7', DAYS),
        multi('likes', 'b', w('他对什么感兴趣？', 'Tā duì shénme gǎn xìngqù?', 'What is he interested in?'), INTERESTS, ['history', 'food']),
        choice('first', 'a', w('先去哪个城市？', 'Xiān qù nǎge chéngshì?', 'Which city first?'), [
          o('beijing', '北京', 'Běijīng', 'Beijing'),
          o('xian', '西安', 'Xī\'ān', 'Xi’an'),
          o('shanghai', '上海', 'Shànghǎi', 'Shanghai'),
          o('chengdu', '成都', 'Chéngdū', 'Chengdu'),
        ], 'beijing'),
        num('xian_days', 'a', w('在西安玩几天？', 'Zài Xī\'ān wán jǐ tiān?', 'How many days in Xi’an?'), '4', DAYS),
        num('cost', 'a', w('每人多少钱？', 'Měi rén duōshao qián?', 'How much per person?'), '10800', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('成都，预算不够', 'Chéngdū, yùsuàn bú gòu', 'Chengdu on a tight budget'),
      card: [
        l('📅', '去成都玩四天。', 'Qù Chéngdū wán sì tiān.', 'Trip: Chengdu, 4 days.'),
        l('💰', '预算：每人只有三千块。', 'Yùsuàn: měi rén zhǐyǒu sānqiān kuài.', 'Budget: only ¥3,000 per person.'),
        l('🌿', '你喜欢大自然，也爱吃美食。', 'Nǐ xǐhuan dàzìrán, yě ài chī měishí.', 'You love nature, and good food.'),
        l('❗', '太贵的话，请她推荐便宜一点的。', 'Tài guì dehuà, qǐng tā tuījiàn piányi yìdiǎn de.', 'If it’s over your budget, ask for something cheaper.'),
      ],
      console: [
        l('🐼', '成都四日游：熊猫基地、都江堰、青城山，晚上吃火锅。', 'Chéngdū sì rì yóu: Xióngmāo Jīdì, Dūjiāngyàn, Qīngchéng Shān, wǎnshang chī huǒguō.', 'Chengdu in 4 days: the panda base, Dujiangyan, Mount Qingcheng, hotpot in the evenings.'),
        l('💴', '四天的路线每人四千二。', 'Sì tiān de lùxiàn měi rén sìqiān èr.', 'The 4-day route: ¥4,200 per person.'),
        l('📉', '便宜一点的：玩三天，不去青城山，每人两千九。', 'Piányi yìdiǎn de: wán sān tiān, bú qù Qīngchéng Shān, měi rén liǎngqiān jiǔ.', 'Cheaper: 3 days without Mount Qingcheng — ¥2,900 per person.'),
        l('⏰', '第一天早上先去看熊猫，熊猫上午最活跃。', 'Dì yī tiān zǎoshang xiān qù kàn xióngmāo, xióngmāo shàngwǔ zuì huóyuè.', 'Day 1: the pandas first thing — they’re most active in the morning.'),
      ],
      fields: [
        num('budget', 'b', w('他的预算是每人多少钱？', 'Tā de yùsuàn shì měi rén duōshao qián?', 'His budget per person?'), '3000', YUAN),
        multi('likes', 'b', w('他对什么感兴趣？', 'Tā duì shénme gǎn xìngqù?', 'What is he interested in?'), INTERESTS, ['nature', 'food']),
        num('days', 'a', w('便宜的路线玩几天？', 'Piányi de lùxiàn wán jǐ tiān?', 'How many days is the cheaper route?'), '3', DAYS),
        choice('skip', 'a', w('便宜的路线不去哪儿？', 'Piányi de lùxiàn bú qù nǎr?', 'What does the cheaper route leave out?'), [
          o('qingcheng', '青城山', 'Qīngchéng Shān', 'Mount Qingcheng'),
          o('pandas', '熊猫基地', 'Xióngmāo Jīdì', 'the panda base'),
          o('dujiangyan', '都江堰', 'Dūjiāngyàn', 'Dujiangyan'),
          o('hotpot', '吃火锅', 'chī huǒguō', 'the hotpot dinners'),
        ], 'qingcheng'),
        num('cost', 'a', w('便宜的路线每人多少钱？', 'Piányi de lùxiàn měi rén duōshao qián?', 'The cheaper route, per person?'), '2900', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('桂林和阳朔', 'Guìlín hé Yángshuò', 'Guilin and Yangshuo'),
      card: [
        l('👥', '你和朋友两个人，去桂林和阳朔玩六天。', 'Nǐ hé péngyou liǎng gè rén, qù Guìlín hé Yángshuò wán liù tiān.', 'You and a friend, 2 people: Guilin and Yangshuo, 6 days.'),
        l('📸', '你们喜欢自然风光和摄影。', 'Nǐmen xǐhuan zìrán fēngguāng hé shèyǐng.', 'You both love scenery and photography.'),
        l('📅', '你们六月去。', 'Nǐmen liùyuè qù.', 'You’re going in June.'),
        l('❓', '问清楚第一天做什么，下雨怎么办，两个人一共多少钱。', 'Wèn qīngchu dì yī tiān zuò shénme, xià yǔ zěnme bàn, liǎng gè rén yígòng duōshao qián.', 'Find out what you do on day 1, what happens if it rains, and the total for two.'),
      ],
      console: [
        l('🚢', '第一天坐船游漓江，从桂林到阳朔，大概四个小时。', 'Dì yī tiān zuò chuán yóu Lí Jiāng, cóng Guìlín dào Yángshuò, dàgài sì gè xiǎoshí.', 'Day 1: a boat down the Li River from Guilin to Yangshuo, about 4 hours.'),
        l('☔', '六月是雨季，下大雨的话，坐船就改到第二天。', 'Liùyuè shì yǔjì, xià dàyǔ dehuà, zuò chuán jiù gǎi dào dì èr tiān.', 'June is the rainy season: in heavy rain the boat trip moves to the next day.'),
        l('🚲', '第二天在阳朔骑自行车，第三天早上去山上看日出。', 'Dì èr tiān zài Yángshuò qí zìxíngchē, dì sān tiān zǎoshang qù shān shang kàn rìchū.', 'Day 2: cycling in Yangshuo. Day 3: sunrise from a hilltop.'),
        l('💴', '两个人一共一万三千六。', 'Liǎng gè rén yígòng yíwàn sānqiān liù.', 'Two people: ¥13,600 in total.'),
      ],
      fields: [
        num('people', 'b', w('几个人？', 'Jǐ gè rén?', 'How many people?'), '2', PEOPLE),
        num('days', 'b', w('他们打算玩几天？', 'Tāmen dǎsuàn wán jǐ tiān?', 'How many days are they staying?'), '6', DAYS),
        choice('day1', 'a', w('第一天做什么？', 'Dì yī tiān zuò shénme?', 'What do you do on day 1?'), [
          o('boat', '坐船游漓江', 'zuò chuán yóu Lí Jiāng', 'a boat down the Li River'),
          o('bike', '骑自行车', 'qí zìxíngchē', 'cycling'),
          o('sunrise', '看日出', 'kàn rìchū', 'watching the sunrise'),
          o('cooking', '学做菜', 'xué zuò cài', 'a cooking class'),
        ], 'boat'),
        choice('rain', 'a', w('下大雨怎么办？', 'Xià dàyǔ zěnme bàn?', 'What happens if it pours?'), [
          o('nextday', '改到第二天', 'gǎi dào dì èr tiān', 'it moves to the next day'),
          o('refund', '退钱', 'tuì qián', 'you get your money back'),
          o('coach', '改坐大巴', 'gǎi zuò dàbā', 'you go by coach instead'),
          o('anyway', '照常出发', 'zhàocháng chūfā', 'it goes ahead anyway'),
        ], 'nextday'),
        num('total', 'a', w('两个人一共多少钱？', 'Liǎng gè rén yígòng duōshao qián?', 'The total for two?'), '13600', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('杭州：周末还是平时？', 'Hángzhōu: zhōumò háishi píngshí?', 'Hangzhou: weekend or weekdays?'),
      card: [
        l('📅', '去杭州玩三天。', 'Qù Hángzhōu wán sān tiān.', 'Trip: Hangzhou, 3 days.'),
        l('💰', '预算：每人四千。', 'Yùsuàn: měi rén sìqiān.', 'Budget: ¥4,000 per person.'),
        l('📆', '这个周末去，或者下个星期早一点去，都可以。', 'Zhège zhōumò qù, huòzhě xià gè xīngqī zǎo yìdiǎn qù, dōu kěyǐ.', 'You can go this weekend, or early next week.'),
        l('🤫', '你喜欢安静，最怕人多。', 'Nǐ xǐhuan ānjìng, zuì pà rén duō.', 'You like peace and quiet, and you hate crowds.'),
      ],
      console: [
        l('🍵', '杭州三日游：西湖、灵隐寺、龙井茶园。', 'Hángzhōu sān rì yóu: Xī Hú, Língyǐn Sì, Lóngjǐng cháyuán.', 'Hangzhou in 3 days: West Lake, Lingyin Temple, the Longjing tea fields.'),
        l('👥', '周末人特别多，酒店也贵：每人三千六。', 'Zhōumò rén tèbié duō, jiǔdiàn yě guì: měi rén sānqiān liù.', 'Weekends: very crowded, and hotels cost more — ¥3,600 per person.'),
        l('🙂', '下星期一到星期三人少，每人两千八。', 'Xià xīngqīyī dào xīngqīsān rén shǎo, měi rén liǎngqiān bā.', 'Next Monday to Wednesday: far fewer people, ¥2,800 per person.'),
        l('🚲', '第一天先去西湖骑自行车，下午去茶园喝龙井。', 'Dì yī tiān xiān qù Xī Hú qí zìxíngchē, xiàwǔ qù cháyuán hē Lóngjǐng.', 'Day 1: cycle round West Lake, then Longjing tea at the tea fields in the afternoon.'),
      ],
      fields: [
        num('days', 'b', w('他打算玩几天？', 'Tā dǎsuàn wán jǐ tiān?', 'How many days is he staying?'), '3', DAYS),
        num('budget', 'b', w('他的预算是每人多少钱？', 'Tā de yùsuàn shì měi rén duōshao qián?', 'His budget per person?'), '4000', YUAN),
        choice('when', 'a', w('你们什么时候去？', 'Nǐmen shénme shíhou qù?', 'When do you go?'), [
          o('weekend', '这个周末', 'zhège zhōumò', 'this weekend'),
          o('weekdays', '下星期一到星期三', 'xià xīngqīyī dào xīngqīsān', 'next Monday to Wednesday'),
          o('nextweekend', '下个周末', 'xià gè zhōumò', 'next weekend'),
          o('friday', '下星期五到星期日', 'xià xīngqīwǔ dào xīngqīrì', 'next Friday to Sunday'),
        ], 'weekdays'),
        num('cost', 'a', w('每人多少钱？', 'Měi rén duōshao qián?', 'How much per person?'), '2800', YUAN),
        choice('first', 'a', w('第一天先去哪儿？', 'Dì yī tiān xiān qù nǎr?', 'Where do you go first on day 1?'), [
          o('westlake', '西湖', 'Xī Hú', 'West Lake'),
          o('lingyin', '灵隐寺', 'Língyǐn Sì', 'Lingyin Temple'),
          o('tea', '龙井茶园', 'Lóngjǐng cháyuán', 'the Longjing tea fields'),
          o('leifeng', '雷峰塔', 'Léifēng Tǎ', 'Leifeng Pagoda'),
        ], 'westlake'),
      ],
    },
  ],
};

// =====================================================================================
// Step 2 · 🎟 订高铁票 — book high-speed-rail tickets (and a flight)
// =====================================================================================

const DATES = {
  today: o('today', '今天', 'jīntiān', 'today'),
  tomorrow: o('tomorrow', '明天', 'míngtiān', 'tomorrow'),
  dayafter: o('dayafter', '后天', 'hòutiān', 'the day after tomorrow'),
  fri: o('fri', '这个周五', 'zhège zhōuwǔ', 'this Friday'),
  sat: o('sat', '这个周六', 'zhège zhōuliù', 'this Saturday'),
  sun: o('sun', '这个周日', 'zhège zhōurì', 'this Sunday'),
};

const DESTS = {
  xian: o('xian', '西安', "Xī'ān", 'Xi’an'),
  shanghai: o('shanghai', '上海', 'Shànghǎi', 'Shanghai'),
  hangzhou: o('hangzhou', '杭州', 'Hángzhōu', 'Hangzhou'),
  nanjing: o('nanjing', '南京', 'Nánjīng', 'Nanjing'),
  chengdu: o('chengdu', '成都', 'Chéngdū', 'Chengdu'),
  qingdao: o('qingdao', '青岛', 'Qīngdǎo', 'Qingdao'),
};

const TRAIN_BOOKING: ScenarioSpec = {
  id: 'sc-travel-train-tickets',
  kind: 'scenario',
  emoji: '🎫',
  category: 'travel',
  travel_step: 2,
  title: 'Book train tickets',
  title_zh: '订高铁票',
  level: 'intermediate',
  topic: 'Buying high-speed-rail and plane tickets',
  summary: 'At the ticket window: say when and where you’re going and which seat you want — the clerk finds the train, and you note the train number, the time and the price.',
  role_names: { a: 'Passenger', b: 'Ticket clerk' },
  tutor_role: 'b',
  roles: { a: w('乘客', 'chéngkè', 'Passenger'), b: w('售票员', 'shòupiàoyuán', 'Ticket clerk') },
  setup: {
    a: w('你在火车站的售票窗口。按任务卡买票，再记下车次、时间和票价。', 'Nǐ zài huǒchēzhàn de shòupiào chuāngkǒu. Àn rènwùkǎ mǎi piào, zài jìxià chēcì, shíjiān hé piàojià.', 'You’re at the station ticket window. Buy the tickets on your card, then note the train, the time and the price.'),
    b: w('你是火车站的售票员。问清楚他哪天走、去哪儿、几个人、要什么座位，再告诉他车次、时间和票价。', 'Nǐ shì huǒchēzhàn de shòupiàoyuán. Wèn qīngchu tā nǎ tiān zǒu, qù nǎr, jǐ gè rén, yào shénme zuòwèi, zài gàosu tā chēcì, shíjiān hé piàojià.', 'You sell tickets at the station. Find out when and where he’s going, how many, which seats — then give him the train, the time and the price.'),
  },
  phrases: {
    a: [
      w('我想订一张明天去西安的高铁票。', "Wǒ xiǎng dìng yì zhāng míngtiān qù Xī'ān de gāotiě piào.", 'I’d like to book a high-speed train ticket to Xi’an for tomorrow.'),
      w('有上午的车吗？', 'Yǒu shàngwǔ de chē ma?', 'Are there any morning trains?'),
      w('几点发车？几点到？', 'Jǐ diǎn fāchē? Jǐ diǎn dào?', 'What time does it leave? When does it get in?'),
      w('二等座多少钱一张？', 'Èrděngzuò duōshao qián yì zhāng?', 'How much is a second-class ticket?'),
      w('我要靠窗的座位。', 'Wǒ yào kào chuāng de zuòwèi.', 'I’d like a window seat.'),
      w('是哪趟车？', 'Shì nǎ tàng chē?', 'Which train is it?'),
      w('那换一天吧。', 'Nà huàn yì tiān ba.', 'Let’s try another day, then.'),
    ],
    b: [
      w('您去哪儿？哪天走？', 'Nín qù nǎr? Nǎ tiān zǒu?', 'Where to, and which day?'),
      w('要几张？', 'Yào jǐ zhāng?', 'How many tickets?'),
      w('要二等座还是一等座？', 'Yào èrděngzuò háishi yīděngzuò?', 'Second class or first class?'),
      w('这趟车卖完了。', 'Zhè tàng chē mài wán le.', 'This train is sold out.'),
      w('请出示一下您的护照。', 'Qǐng chūshì yíxià nín de hùzhào.', 'Your passport, please.'),
      w('请核对一下车票信息。', 'Qǐng héduì yíxià chēpiào xìnxī.', 'Please check the ticket details.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('明天上午去西安', "Míngtiān shàngwǔ qù Xī'ān", 'Tomorrow morning to Xi’an'),
      card: [
        l('🎫', '买一张明天从北京去西安的高铁票。', "Mǎi yì zhāng míngtiān cóng Běijīng qù Xī'ān de gāotiě piào.", 'Buy 1 high-speed train ticket: Beijing to Xi’an, tomorrow.'),
        l('⏰', '要上午的车，二等座。', 'Yào shàngwǔ de chē, èrděngzuò.', 'You want a morning train, second class.'),
        l('📝', '记下车次、发车时间和票价。', 'Jìxià chēcì, fāchē shíjiān hé piàojià.', 'Note the train number, the departure time and the price.'),
      ],
      console: [
        l('📅', '明天，北京西到西安北。', "Míngtiān, Běijīng Xī dào Xī'ān Běi.", 'Tomorrow, Beijing West to Xi’an North.'),
        l('🚄', 'G87次，08:15发车，12:43到，二等座515.5元，还有票。', 'G bā qī cì, bā diǎn shíwǔ fāchē, shí\'èr diǎn sìshísān dào, èrděngzuò wǔbǎi yīshíwǔ diǎn wǔ yuán, hái yǒu piào.', 'G87: leaves 08:15, arrives 12:43, second class ¥515.5 — seats left.'),
        l('🚫', 'G89次，10:20发车，二等座卖完了，只有一等座，826元。', 'G bā jiǔ cì, shí diǎn èrshí fāchē, èrděngzuò mài wán le, zhǐyǒu yīděngzuò, bābǎi èrshíliù yuán.', 'G89: leaves 10:20 — second class sold out, only first class at ¥826.'),
        l('🚄', 'G651次，14:30发车，二等座还有。', 'G liù wǔ yāo cì, shísì diǎn sānshí fāchē, èrděngzuò hái yǒu.', 'G651: leaves 14:30, second class available.'),
      ],
      fields: [
        choice('dest', 'b', w('他去哪儿？', 'Tā qù nǎr?', 'Where is he going?'), [DESTS.xian, DESTS.shanghai, DESTS.nanjing, DESTS.chengdu], 'xian'),
        choice('class', 'b', w('他要什么座位？', 'Tā yào shénme zuòwèi?', 'Which class does he want?'), TRAIN_CLASS, 'second'),
        choice('train', 'a', w('哪趟车？', 'Nǎ tàng chē?', 'Which train?'), [
          o('g87', 'G87次', 'G bā qī cì', 'G87'),
          o('g89', 'G89次', 'G bā jiǔ cì', 'G89'),
          o('g651', 'G651次', 'G liù wǔ yāo cì', 'G651'),
          o('g871', 'G871次', 'G bā qī yāo cì', 'G871'),
        ], 'g87'),
        time('dep', 'a', w('几点发车？', 'Jǐ diǎn fāchē?', 'What time does it leave?'), '08:15'),
        num('price', 'a', w('票价多少？', 'Piàojià duōshao?', 'How much is the ticket?'), '515.5', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('两张去杭州的一等座', 'Liǎng zhāng qù Hángzhōu de yīděngzuò', 'Two first-class tickets to Hangzhou'),
      card: [
        l('🎫', '买两张后天从上海去杭州的票。', 'Mǎi liǎng zhāng hòutiān cóng Shànghǎi qù Hángzhōu de piào.', 'Buy 2 tickets: Shanghai to Hangzhou, the day after tomorrow.'),
        l('💺', '要一等座。', 'Yào yīděngzuò.', 'First class.'),
        l('⏰', '下午四点以前要到杭州。', 'Xiàwǔ sì diǎn yǐqián yào dào Hángzhōu.', 'You must be in Hangzhou before 4 pm.'),
        l('📝', '记下车次、发车时间和每张票的价格。', 'Jìxià chēcì, fāchē shíjiān hé měi zhāng piào de jiàgé.', 'Note the train, the departure time and the price per ticket.'),
      ],
      console: [
        l('📅', '后天，上海虹桥到杭州东。', 'Hòutiān, Shànghǎi Hóngqiáo dào Hángzhōu Dōng.', 'The day after tomorrow, Shanghai Hongqiao to Hangzhou East.'),
        l('🚫', 'G7349次，11:40发车，一等座卖完了。', 'G qī sān sì jiǔ cì, shíyī diǎn sìshí fāchē, yīděngzuò mài wán le.', 'G7349: leaves 11:40 — first class sold out.'),
        l('🚄', 'G7351次，13:05发车，14:02到，一等座117元一张。', 'G qī sān wǔ yāo cì, shísān diǎn líng wǔ fāchē, shísì diǎn líng èr dào, yīděngzuò yìbǎi yīshíqī yuán yì zhāng.', 'G7351: leaves 13:05, arrives 14:02, first class ¥117 each.'),
        l('🚄', 'G7355次，15:20发车，16:18到，一等座还有。', 'G qī sān wǔ wǔ cì, shíwǔ diǎn èrshí fāchē, shíliù diǎn shíbā dào, yīděngzuò hái yǒu.', 'G7355: leaves 15:20, arrives 16:18, first class available.'),
      ],
      fields: [
        choice('date', 'b', w('他哪天走？', 'Tā nǎ tiān zǒu?', 'Which day is he travelling?'), [DATES.today, DATES.tomorrow, DATES.dayafter, DATES.sat], 'dayafter'),
        num('count', 'b', w('要几张？', 'Yào jǐ zhāng?', 'How many tickets?'), '2', TICKETS),
        choice('train', 'a', w('哪趟车？', 'Nǎ tàng chē?', 'Which train?'), [
          o('g7351', 'G7351次', 'G qī sān wǔ yāo cì', 'G7351'),
          o('g7349', 'G7349次', 'G qī sān sì jiǔ cì', 'G7349'),
          o('g7355', 'G7355次', 'G qī sān wǔ wǔ cì', 'G7355'),
          o('g7531', 'G7531次', 'G qī wǔ sān yāo cì', 'G7531'),
        ], 'g7351'),
        time('dep', 'a', w('几点发车？', 'Jǐ diǎn fāchē?', 'What time does it leave?'), '13:05'),
        num('price', 'a', w('一张多少钱？', 'Yì zhāng duōshao qián?', 'How much per ticket?'), '117', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('靠窗的座位', 'Kào chuāng de zuòwèi', 'A window seat'),
      card: [
        l('🎫', '买一张这个周六从北京去上海的票，二等座。', 'Mǎi yì zhāng zhège zhōuliù cóng Běijīng qù Shànghǎi de piào, èrděngzuò.', 'Buy 1 ticket: Beijing to Shanghai, this Saturday, second class.'),
        l('🌅', '早上的车就行。', 'Zǎoshang de chē jiù xíng.', 'An early train is fine.'),
        l('🪟', '你一定要靠窗的座位。', 'Nǐ yídìng yào kào chuāng de zuòwèi.', 'You really want a window seat.'),
        l('📝', '记下车厢号、座位号和票价。', 'Jìxià chēxiāng hào, zuòwèi hào hé piàojià.', 'Note the carriage, the seat and the price.'),
      ],
      console: [
        l('🚄', '这个周六，G1次，北京南07:00发车，11:29到上海虹桥。', 'Zhège zhōuliù, G yāo cì, Běijīng Nán qī diǎn fāchē, shíyī diǎn èrshíjiǔ dào Shànghǎi Hóngqiáo.', 'This Saturday: G1, leaves Beijing South 07:00, arrives Shanghai Hongqiao 11:29.'),
        l('💴', '二等座553.5元。', 'Èrděngzuò wǔbǎi wǔshísān diǎn wǔ yuán.', 'Second class: ¥553.5.'),
        l('💺', '高铁座位：A和F靠窗，C和D靠过道，B在中间。', 'Gāotiě zuòwèi: A hé F kào chuāng, C hé D kào guòdào, B zài zhōngjiān.', 'Seats: A and F are by the window, C and D on the aisle, B in the middle.'),
        l('🪟', '靠窗的只剩一个了：5车12F。', 'Kào chuāng de zhǐ shèng yí gè le: wǔ chē shí\'èr F.', 'Only one window seat left: carriage 5, seat 12F.'),
      ],
      fields: [
        choice('date', 'b', w('他哪天走？', 'Tā nǎ tiān zǒu?', 'Which day is he travelling?'), [DATES.fri, DATES.sat, DATES.sun, DATES.tomorrow], 'sat'),
        choice('seat_pref', 'b', w('他想要什么样的座位？', 'Tā xiǎng yào shénmeyàng de zuòwèi?', 'What kind of seat does he want?'), SEAT_PREF, 'window'),
        num('carriage', 'a', w('几号车厢？', 'Jǐ hào chēxiāng?', 'Which carriage?'), '5', CARRIAGE),
        choice('seat', 'a', w('座位号是多少？', 'Zuòwèi hào shì duōshao?', 'Which seat?'), [
          o('s12f', '12F', 'shí\'èr F', '12F'),
          o('s12a', '12A', 'shí\'èr A', '12A'),
          o('s12d', '12D', 'shí\'èr D', '12D'),
          o('s21f', '21F', 'èrshíyī F', '21F'),
          o('s15f', '15F', 'shíwǔ F', '15F'),
        ], 's12f'),
        num('price', 'a', w('票价多少？', 'Piàojià duōshao?', 'How much is the ticket?'), '553.5', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('坐飞机去桂林', 'Zuò fēijī qù Guìlín', 'Flying to Guilin'),
      card: [
        l('🛫', '订一张这个周五从北京飞桂林的机票，经济舱。', 'Dìng yì zhāng zhège zhōuwǔ cóng Běijīng fēi Guìlín de jīpiào, jīngjìcāng.', 'Book 1 flight: Beijing to Guilin, this Friday, economy.'),
        l('🧳', '你要托运一个大箱子。', 'Nǐ yào tuōyùn yí gè dà xiāngzi.', 'You’re checking 1 big suitcase.'),
        l('💰', '算上行李，要最便宜的。', 'Suàn shang xíngli, yào zuì piányi de.', 'You want the cheapest option once the bag is included.'),
        l('📝', '记下起飞时间、票价和能免费托运几公斤。', 'Jìxià qǐfēi shíjiān, piàojià hé néng miǎnfèi tuōyùn jǐ gōngjīn.', 'Note the take-off time, the price and how many kilos you can check for free.'),
      ],
      console: [
        l('📅', '这个周五，北京飞桂林。', 'Zhège zhōuwǔ, Běijīng fēi Guìlín.', 'This Friday, Beijing to Guilin.'),
        l('🛫', '早上09:50起飞：1280元，不含托运行李，托运一件加150元。', 'Zǎoshang jiǔ diǎn wǔshí qǐfēi: yìqiān èrbǎi bāshí yuán, bù hán tuōyùn xíngli, tuōyùn yí jiàn jiā yìbǎi wǔshí yuán.', '09:50 flight: ¥1,280 without a checked bag — ¥150 more per bag.'),
        l('🛫', '下午15:20起飞：980元，含20公斤托运行李。', 'Xiàwǔ sān diǎn èrshí qǐfēi: jiǔbǎi bāshí yuán, hán èrshí gōngjīn tuōyùn xíngli.', '15:20 flight: ¥980, including a 20 kg checked bag.'),
        l('🚫', '晚上21:40还有一班，经济舱卖完了。', 'Wǎnshang jiǔ diǎn sìshí hái yǒu yì bān, jīngjìcāng mài wán le.', 'There’s also a 21:40 flight — economy sold out.'),
      ],
      fields: [
        choice('date', 'b', w('他哪天走？', 'Tā nǎ tiān zǒu?', 'Which day is he flying?'), [DATES.tomorrow, DATES.fri, DATES.sat, DATES.sun], 'fri'),
        num('bags', 'b', w('他托运几件行李？', 'Tā tuōyùn jǐ jiàn xíngli?', 'How many bags is he checking?'), '1', BAGS),
        time('dep', 'a', w('几点起飞？', 'Jǐ diǎn qǐfēi?', 'What time does it take off?'), '15:20'),
        num('price', 'a', w('机票多少钱？', 'Jīpiào duōshao qián?', 'How much is the ticket?'), '980', YUAN),
        num('kg', 'a', w('能免费托运几公斤？', 'Néng miǎnfèi tuōyùn jǐ gōngjīn?', 'How many kilos can you check for free?'), '20', KG),
      ],
    },
    {
      id: 'r5',
      title: w('周六卖完了', 'Zhōuliù mài wán le', 'Saturday’s sold out'),
      card: [
        l('🎫', '买三张这个周六从北京去南京的票，二等座。', 'Mǎi sān zhāng zhège zhōuliù cóng Běijīng qù Nánjīng de piào, èrděngzuò.', 'Buy 3 tickets: Beijing to Nanjing, this Saturday, second class.'),
        l('🔁', '周六没有的话，周日也行。', 'Zhōuliù méiyǒu dehuà, zhōurì yě xíng.', 'If Saturday is full, Sunday is OK.'),
        l('⏰', '但是下午六点以前一定要到南京。', 'Dànshì xiàwǔ liù diǎn yǐqián yídìng yào dào Nánjīng.', 'But you must get to Nanjing before 6 pm.'),
        l('📝', '记下车次、到站时间和票价。', 'Jìxià chēcì, dào zhàn shíjiān hé piàojià.', 'Note the train, the arrival time and the price per ticket.'),
      ],
      console: [
        l('🚫', '这个周六去南京的二等座都卖完了。', 'Zhège zhōuliù qù Nánjīng de èrděngzuò dōu mài wán le.', 'This Saturday: second class to Nanjing is sold out.'),
        l('🚄', '周日G15次，13:00发车，17:08到南京南，二等座443.5元一张。', 'Zhōurì G yāo wǔ cì, shísān diǎn fāchē, shíqī diǎn líng bā dào Nánjīng Nán, èrděngzuò sìbǎi sìshísān diǎn wǔ yuán yì zhāng.', 'Sunday, G15: leaves 13:00, arrives Nanjing South 17:08, second class ¥443.5 each.'),
        l('🚄', '周日G17次，14:00发车，18:05到，二等座还有。', 'Zhōurì G yāo qī cì, shísì diǎn fāchē, shíbā diǎn líng wǔ dào, èrděngzuò hái yǒu.', 'Sunday, G17: leaves 14:00, arrives 18:05, second class available.'),
      ],
      fields: [
        num('count', 'b', w('要几张？', 'Yào jǐ zhāng?', 'How many tickets?'), '3', TICKETS),
        choice('dest', 'b', w('他去哪儿？', 'Tā qù nǎr?', 'Where is he going?'), [DESTS.nanjing, DESTS.shanghai, DESTS.hangzhou, DESTS.qingdao], 'nanjing'),
        choice('train', 'a', w('哪趟车？', 'Nǎ tàng chē?', 'Which train?'), [
          o('g15', 'G15次', 'G yāo wǔ cì', 'G15'),
          o('g17', 'G17次', 'G yāo qī cì', 'G17'),
          o('g51', 'G51次', 'G wǔ yāo cì', 'G51'),
          o('g13', 'G13次', 'G yāo sān cì', 'G13'),
        ], 'g15'),
        time('arr', 'a', w('几点到南京？', 'Jǐ diǎn dào Nánjīng?', 'What time does it get to Nanjing?'), '17:08'),
        num('price', 'a', w('一张多少钱？', 'Yì zhāng duōshao qián?', 'How much per ticket?'), '443.5', YUAN),
      ],
    },
  ],
};

// =====================================================================================
// Step 3 · 🧳 机场值机 — airport check-in, baggage and security
// =====================================================================================

const CHECKIN: ScenarioSpec = {
  id: 'sc-travel-checkin',
  kind: 'scenario',
  emoji: '🧳',
  category: 'travel',
  travel_step: 3,
  title: 'Airport check-in',
  title_zh: '机场值机',
  level: 'intermediate',
  topic: 'Checking in for a flight: seats, bags and the gate',
  summary: 'At the check-in desk: ask for the seat you want and check your bags — the agent weighs them, says what can’t go in the hold, and gives you the seat, the gate and the boarding time.',
  role_names: { a: 'Passenger', b: 'Check-in agent' },
  tutor_role: 'b',
  roles: { a: w('旅客', 'lǚkè', 'Passenger'), b: w('值机员', 'zhíjīyuán', 'Check-in agent') },
  setup: {
    a: w('你在机场的值机柜台。要你想要的座位，托运行李，再记下座位、登机口和登机时间。', 'Nǐ zài jīchǎng de zhíjī guìtái. Yào nǐ xiǎng yào de zuòwèi, tuōyùn xíngli, zài jìxià zuòwèi, dēngjīkǒu hé dēngjī shíjiān.', 'You’re at the airline check-in desk. Ask for the seat you want, check your bags, then note your seat, gate and boarding time.'),
    b: w('你是值机员。问他要什么座位、托运几件行李、行李里有什么，再告诉他座位号、登机口和登机时间。', 'Nǐ shì zhíjīyuán. Wèn tā yào shénme zuòwèi, tuōyùn jǐ jiàn xíngli, xíngli li yǒu shénme, zài gàosu tā zuòwèi hào, dēngjīkǒu hé dēngjī shíjiān.', 'You’re the check-in agent. Ask which seat he wants, how many bags he’s checking and what’s in them, then give him the seat, the gate and the boarding time.'),
  },
  phrases: {
    a: [
      w('我要一个靠窗的座位，这个箱子要托运。', 'Wǒ yào yí gè kào chuāng de zuòwèi, zhège xiāngzi yào tuōyùn.', 'I’d like a window seat, and this case is going in the hold.'),
      w('有靠过道的座位吗？', 'Yǒu kào guòdào de zuòwèi ma?', 'Is there an aisle seat?'),
      w('我们两个能坐在一起吗？', 'Wǒmen liǎng gè néng zuò zài yìqǐ ma?', 'Can the two of us sit together?'),
      w('超重了要交多少钱？', 'Chāozhòng le yào jiāo duōshao qián?', 'How much do I pay if it’s overweight?'),
      w('在几号登机口登机？', 'Zài jǐ hào dēngjīkǒu dēngjī?', 'Which gate do I board at?'),
      w('几点开始登机？', 'Jǐ diǎn kāishǐ dēngjī?', 'What time does boarding start?'),
      w('这个可以随身带吗？', 'Zhège kěyǐ suíshēn dài ma?', 'Can I take this in the cabin?'),
    ],
    b: [
      w('请出示您的护照。', 'Qǐng chūshì nín de hùzhào.', 'Your passport, please.'),
      w('您要靠窗还是靠过道？', 'Nín yào kào chuāng háishi kào guòdào?', 'Window or aisle?'),
      w('有几件行李要托运？', 'Yǒu jǐ jiàn xíngli yào tuōyùn?', 'How many bags are you checking?'),
      w('请把箱子放上来。', 'Qǐng bǎ xiāngzi fàng shànglai.', 'Please put the case on the belt.'),
      w('您的行李超重了。', 'Nín de xíngli chāozhòng le.', 'Your bag is overweight.'),
      w('箱子里有充电宝吗？', 'Xiāngzi li yǒu chōngdiànbǎo ma?', 'Is there a power bank in the case?'),
      w('这是您的登机牌。', 'Zhè shì nín de dēngjīpái.', 'Here’s your boarding pass.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('靠窗的座位', 'Kào chuāng de zuòwèi', 'A window seat'),
      card: [
        l('🛫', '你坐飞机去成都，要一个靠窗的座位。', 'Nǐ zuò fēijī qù Chéngdū, yào yí gè kào chuāng de zuòwèi.', 'You’re flying to Chengdu. Ask for a window seat.'),
        l('🧳', '托运一个箱子，大概二十公斤；双肩包自己带。', 'Tuōyùn yí gè xiāngzi, dàgài èrshí gōngjīn; shuāngjiānbāo zìjǐ dài.', 'Check 1 suitcase, about 20 kg. Your backpack stays with you.'),
        l('📝', '记下座位号、登机口和登机时间。', 'Jìxià zuòwèi hào, dēngjīkǒu hé dēngjī shíjiān.', 'Note your seat, gate and boarding time.'),
      ],
      console: [
        l('🛫', '去成都的航班10:20起飞，09:40开始登机。', 'Qù Chéngdū de hángbān shí diǎn èrshí qǐfēi, jiǔ diǎn sìshí kāishǐ dēngjī.', 'The Chengdu flight takes off at 10:20; boarding starts at 09:40.'),
        l('🧳', '经济舱可以免费托运23公斤。', 'Jīngjìcāng kěyǐ miǎnfèi tuōyùn èrshísān gōngjīn.', 'Economy: 23 kg checked free.'),
        l('💺', '靠窗的还有：32A。', 'Kào chuāng de hái yǒu: sānshí\'èr A.', 'Window seat available: 32A.'),
        l('🚪', '登机口B23，过了安检往左走。', 'Dēngjīkǒu B èrshísān, guò le ānjiǎn wǎng zuǒ zǒu.', 'Gate B23: turn left after security.'),
      ],
      fields: [
        choice('seat_pref', 'b', w('他要什么座位？', 'Tā yào shénme zuòwèi?', 'Which seat does he want?'), SEAT_PREF, 'window'),
        num('bags', 'b', w('他托运几件行李？', 'Tā tuōyùn jǐ jiàn xíngli?', 'How many bags is he checking?'), '1', BAGS),
        choice('seat', 'a', w('你的座位号？', 'Nǐ de zuòwèi hào?', 'Your seat?'), [
          o('s32a', '32A', 'sānshí\'èr A', '32A'),
          o('s23a', '23A', 'èrshísān A', '23A'),
          o('s32c', '32C', 'sānshí\'èr C', '32C'),
          o('s33a', '33A', 'sānshísān A', '33A'),
        ], 's32a'),
        choice('gate', 'a', w('几号登机口？', 'Jǐ hào dēngjīkǒu?', 'Which gate?'), [
          o('b23', 'B23', 'B èrshísān', 'B23'),
          o('b32', 'B32', 'B sānshí\'èr', 'B32'),
          o('d23', 'D23', 'D èrshísān', 'D23'),
          o('b13', 'B13', 'B shísān', 'B13'),
        ], 'b23'),
        time('boarding', 'a', w('几点开始登机？', 'Jǐ diǎn kāishǐ dēngjī?', 'When does boarding start?'), '09:40'),
      ],
    },
    {
      id: 'r2',
      title: w('行李超重了', 'Xíngli chāozhòng le', 'An overweight case'),
      card: [
        l('🛫', '你坐飞机去西安，想要靠过道的座位。', "Nǐ zuò fēijī qù Xī'ān, xiǎng yào kào guòdào de zuòwèi.", 'You’re flying to Xi’an. You’d like an aisle seat.'),
        l('🧳', '托运一个大箱子，里面有很多礼物。', 'Tuōyùn yí gè dà xiāngzi, lǐmiàn yǒu hěn duō lǐwù.', 'Check 1 big suitcase — it’s full of presents.'),
        l('❓', '超重的话，问清楚超了几公斤、要交多少钱。', 'Chāozhòng dehuà, wèn qīngchu chāo le jǐ gōngjīn, yào jiāo duōshao qián.', 'If it’s overweight, find out by how many kilos and how much you pay.'),
      ],
      console: [
        l('🧳', '箱子称出来26公斤，经济舱只能免费托运23公斤。', 'Xiāngzi chēng chūlai èrshíliù gōngjīn, jīngjìcāng zhǐ néng miǎnfèi tuōyùn èrshísān gōngjīn.', 'The case weighs 26 kg; economy allows 23 kg free.'),
        l('💴', '超重每公斤100块：超了3公斤，一共300块。', 'Chāozhòng měi gōngjīn yìbǎi kuài: chāo le sān gōngjīn, yígòng sānbǎi kuài.', 'Overweight: ¥100 a kilo — 3 kg over, ¥300 in total.'),
        l('🎒', '也可以拿出一点东西，放到随身行李里。', 'Yě kěyǐ ná chū yìdiǎn dōngxi, fàng dào suíshēn xíngli li.', 'Or he can move a few things into his hand luggage.'),
        l('💺', '座位：27C，靠过道。', 'Zuòwèi: èrshíqī C, kào guòdào.', 'Seat: 27C, on the aisle.'),
      ],
      fields: [
        choice('seat_pref', 'b', w('他要什么座位？', 'Tā yào shénme zuòwèi?', 'Which seat does he want?'), SEAT_PREF, 'aisle'),
        num('bags', 'b', w('他托运几件行李？', 'Tā tuōyùn jǐ jiàn xíngli?', 'How many bags is he checking?'), '1', BAGS),
        num('over', 'a', w('超了几公斤？', 'Chāo le jǐ gōngjīn?', 'How many kilos over?'), '3', KG),
        num('fee', 'a', w('要交多少钱？', 'Yào jiāo duōshao qián?', 'How much do you pay?'), '300', YUAN),
        choice('seat', 'a', w('你的座位号？', 'Nǐ de zuòwèi hào?', 'Your seat?'), [
          o('s27c', '27C', 'èrshíqī C', '27C'),
          o('s27a', '27A', 'èrshíqī A', '27A'),
          o('s72c', '72C', 'qīshí\'èr C', '72C'),
          o('s27d', '27D', 'èrshíqī D', '27D'),
        ], 's27c'),
      ],
    },
    {
      id: 'r3',
      title: w('箱子里有充电宝', 'Xiāngzi li yǒu chōngdiànbǎo', 'A power bank in the case'),
      card: [
        l('🛫', '你坐飞机去广州，什么座位都可以。', 'Nǐ zuò fēijī qù Guǎngzhōu, shénme zuòwèi dōu kěyǐ.', 'You’re flying to Guangzhou. Any seat is fine.'),
        l('🧳', '你托运的箱子里有衣服、一个充电宝和两瓶葡萄酒。', 'Nǐ tuōyùn de xiāngzi li yǒu yīfu, yí gè chōngdiànbǎo hé liǎng píng pútaojiǔ.', 'Your checked case has clothes, a power bank and 2 bottles of wine in it.'),
        l('❓', '问问这些东西能不能托运。', 'Wènwen zhèxiē dōngxi néng bu néng tuōyùn.', 'Ask whether all of that can go in the hold.'),
      ],
      console: [
        l('🔋', '充电宝不能托运，必须拿出来随身带。', 'Chōngdiànbǎo bù néng tuōyùn, bìxū ná chūlai suíshēn dài.', 'Power banks can’t go in the hold — they must come out and go in the cabin.'),
        l('🍷', '酒可以托运，但是要包好。', 'Jiǔ kěyǐ tuōyùn, dànshì yào bāo hǎo.', 'Wine can be checked if it’s wrapped well.'),
        l('🚪', '登机口A12，11:05开始登机。', 'Dēngjīkǒu A shí\'èr, shíyī diǎn líng wǔ kāishǐ dēngjī.', 'Gate A12, boarding from 11:05.'),
        l('🛫', '航班11:45起飞。', 'Hángbān shíyī diǎn sìshíwǔ qǐfēi.', 'The flight leaves at 11:45.'),
      ],
      fields: [
        choice('seat_pref', 'b', w('他要什么座位？', 'Tā yào shénme zuòwèi?', 'Which seat does he want?'), SEAT_PREF, 'any'),
        multi('inside', 'b', w('箱子里有什么？', 'Xiāngzi li yǒu shénme?', 'What’s in his case?'), [
          o('clothes', '衣服', 'yīfu', 'clothes'),
          o('power', '充电宝', 'chōngdiànbǎo', 'a power bank'),
          o('wine', '葡萄酒', 'pútaojiǔ', 'wine'),
          o('laptop', '笔记本电脑', 'bǐjìběn diànnǎo', 'a laptop'),
          o('lighter', '打火机', 'dǎhuǒjī', 'a lighter'),
        ], ['clothes', 'power', 'wine']),
        choice('take_out', 'a', w('什么要拿出来？', 'Shénme yào ná chūlai?', 'What has to come out of the case?'), [
          o('power', '充电宝', 'chōngdiànbǎo', 'the power bank'),
          o('wine', '葡萄酒', 'pútaojiǔ', 'the wine'),
          o('clothes', '衣服', 'yīfu', 'the clothes'),
          o('nothing', '什么都不用拿', 'shénme dōu bú yòng ná', 'nothing'),
        ], 'power'),
        choice('gate', 'a', w('几号登机口？', 'Jǐ hào dēngjīkǒu?', 'Which gate?'), [
          o('a12', 'A12', 'A shí\'èr', 'A12'),
          o('a21', 'A21', 'A èrshíyī', 'A21'),
          o('a2', 'A2', 'A èr', 'A2'),
          o('b12', 'B12', 'B shí\'èr', 'B12'),
        ], 'a12'),
        time('boarding', 'a', w('几点开始登机？', 'Jǐ diǎn kāishǐ dēngjī?', 'When does boarding start?'), '11:05'),
      ],
    },
    {
      id: 'r4',
      title: w('两个人坐一起', 'Liǎng gè rén zuò yìqǐ', 'Sitting together'),
      card: [
        l('👥', '你和朋友一起坐飞机去昆明，想坐在一起。', 'Nǐ hé péngyou yìqǐ zuò fēijī qù Kūnmíng, xiǎng zuò zài yìqǐ.', 'You and a friend are flying to Kunming and want to sit together.'),
        l('💺', '你想靠过道，你朋友想靠窗。', 'Nǐ xiǎng kào guòdào, nǐ péngyou xiǎng kào chuāng.', 'You’d like the aisle; your friend wants the window.'),
        l('🧳', '托运两个箱子，一人一个。', 'Tuōyùn liǎng gè xiāngzi, yì rén yí gè.', 'Check 2 suitcases, one each.'),
        l('📝', '记下你的座位号和登机口。', 'Jìxià nǐ de zuòwèi hào hé dēngjīkǒu.', 'Note your seat and the gate.'),
      ],
      console: [
        l('💺', '能坐在一起的只剩41A和41B了：一个靠窗，一个在中间。', 'Néng zuò zài yìqǐ de zhǐ shèng sìshíyī A hé sìshíyī B le: yí gè kào chuāng, yí gè zài zhōngjiān.', 'The only two seats together are 41A and 41B: a window seat and a middle seat.'),
        l('🙋', '他朋友坐41A靠窗的话，他就坐41B。', 'Tā péngyou zuò sìshíyī A kào chuāng dehuà, tā jiù zuò sìshíyī B.', 'If his friend takes 41A by the window, he gets 41B.'),
        l('🚪', '登机口D5，14:10开始登机。', 'Dēngjīkǒu D wǔ, shísì diǎn shí kāishǐ dēngjī.', 'Gate D5, boarding from 14:10.'),
      ],
      fields: [
        num('bags', 'b', w('他们托运几件行李？', 'Tāmen tuōyùn jǐ jiàn xíngli?', 'How many bags are they checking?'), '2', BAGS),
        choice('seat_pref', 'b', w('他自己想要什么座位？', 'Tā zìjǐ xiǎng yào shénme zuòwèi?', 'Which seat does he want for himself?'), SEAT_PREF, 'aisle'),
        choice('seat', 'a', w('你的座位号？', 'Nǐ de zuòwèi hào?', 'Your seat?'), [
          o('s41b', '41B', 'sìshíyī B', '41B'),
          o('s41a', '41A', 'sìshíyī A', '41A'),
          o('s41c', '41C', 'sìshíyī C', '41C'),
          o('s14b', '14B', 'shísì B', '14B'),
        ], 's41b'),
        choice('gate', 'a', w('几号登机口？', 'Jǐ hào dēngjīkǒu?', 'Which gate?'), [
          o('d5', 'D5', 'D wǔ', 'D5'),
          o('d15', 'D15', 'D shíwǔ', 'D15'),
          o('b5', 'B5', 'B wǔ', 'B5'),
          o('d50', 'D50', 'D wǔshí', 'D50'),
        ], 'd5'),
      ],
    },
    {
      id: 'r5',
      title: w('航班延误', 'Hángbān yánwù', 'A delayed flight'),
      card: [
        l('🛫', '你坐飞机去哈尔滨，要靠窗的座位。', 'Nǐ zuò fēijī qù Hā\'ěrbīn, yào kào chuāng de zuòwèi.', 'You’re flying to Harbin. You want a window seat.'),
        l('🎿', '托运一个箱子和一副滑雪板。', 'Tuōyùn yí gè xiāngzi hé yí fù huáxuěbǎn.', 'Check a suitcase and a pair of skis.'),
        l('❓', '问问航班准不准时。', 'Wènwen hángbān zhǔn bu zhǔnshí.', 'Ask if the flight is on time.'),
      ],
      console: [
        l('⏳', '航班延误了一个小时：起飞改到11:35，11:00开始登机。', 'Hángbān yánwù le yí gè xiǎoshí: qǐfēi gǎi dào shíyī diǎn sānshíwǔ, shíyī diǎn kāishǐ dēngjī.', 'The flight is delayed an hour: take-off now 11:35, boarding from 11:00.'),
        l('🚪', '登机口也换了：从C08换到C15。', 'Dēngjīkǒu yě huàn le: cóng C líng bā huàn dào C shíwǔ.', 'The gate has changed too: from C08 to C15.'),
        l('🎿', '滑雪板算一件行李，不用另外交钱。', 'Huáxuěbǎn suàn yí jiàn xíngli, bú yòng lìngwài jiāo qián.', 'The skis count as one bag — no extra charge.'),
        l('💺', '座位：18F，靠窗。', 'Zuòwèi: shíbā F, kào chuāng.', 'Seat: 18F, by the window.'),
      ],
      fields: [
        choice('seat_pref', 'b', w('他要什么座位？', 'Tā yào shénme zuòwèi?', 'Which seat does he want?'), SEAT_PREF, 'window'),
        num('bags', 'b', w('他托运几件行李？', 'Tā tuōyùn jǐ jiàn xíngli?', 'How many bags is he checking?'), '2', BAGS),
        time('takeoff', 'a', w('现在几点起飞？', 'Xiànzài jǐ diǎn qǐfēi?', 'What time does it take off now?'), '11:35'),
        choice('gate', 'a', w('现在在几号登机口？', 'Xiànzài zài jǐ hào dēngjīkǒu?', 'Which gate now?'), [
          o('c15', 'C15', 'C shíwǔ', 'C15'),
          o('c08', 'C08', 'C líng bā', 'C08'),
          o('c51', 'C51', 'C wǔshíyī', 'C51'),
          o('c05', 'C05', 'C líng wǔ', 'C05'),
        ], 'c15'),
        num('ski_fee', 'a', w('滑雪板要另外交多少钱？', 'Huáxuěbǎn yào lìngwài jiāo duōshao qián?', 'How much extra for the skis?'), '0', YUAN),
      ],
    },
  ],
};

// =====================================================================================
// Step 4 · 🛂 入境和海关 — immigration and customs
// =====================================================================================

const PURPOSES = [
  o('tourism', '旅游', 'lǚyóu', 'a holiday'),
  o('business', '出差', 'chūchāi', 'business'),
  o('study', '留学', 'liúxué', 'study'),
  o('friend', '看朋友', 'kàn péngyou', 'visiting a friend'),
  o('transit', '转机', 'zhuǎnjī', 'transit'),
  o('work', '工作', 'gōngzuò', 'work'),
];

const STAYS = {
  five: o('five', '五天', 'wǔ tiān', '5 days'),
  week: o('week', '一个星期', 'yí gè xīngqī', 'a week'),
  ten: o('ten', '十天', 'shí tiān', '10 days'),
  twoweeks: o('twoweeks', '两个星期', 'liǎng gè xīngqī', '2 weeks'),
  month: o('month', '一个月', 'yí gè yuè', 'a month'),
  half: o('half', '半年', 'bàn nián', '6 months'),
};

const JOBS = [
  o('teacher', '老师', 'lǎoshī', 'teacher'),
  o('engineer', '工程师', 'gōngchéngshī', 'engineer'),
  o('student', '学生', 'xuésheng', 'student'),
  o('doctor', '医生', 'yīshēng', 'doctor'),
  o('designer', '设计师', 'shèjìshī', 'designer'),
];

const IMMIGRATION: ScenarioSpec = {
  id: 'sc-travel-immigration',
  kind: 'scenario',
  emoji: '🛂',
  category: 'travel',
  travel_step: 4,
  title: 'Immigration & customs',
  title_zh: '入境和海关',
  level: 'intermediate',
  topic: 'Passport control and customs on arrival',
  summary: 'At passport control: answer the officer — why you’re here, how long, where you’re staying, your job — and note what she tells you to do next.',
  role_names: { a: 'Arriving passenger', b: 'Border officer' },
  tutor_role: 'b',
  roles: { a: w('入境旅客', 'rùjìng lǚkè', 'Arriving passenger'), b: w('边检民警', 'biānjiǎn mínjǐng', 'Border officer') },
  setup: {
    a: w('你刚到中国，在办入境手续。回答民警的问题，再记下她让你接下来做什么。', 'Nǐ gāng dào Zhōngguó, zài bàn rùjìng shǒuxù. Huídá mínjǐng de wèntí, zài jìxià tā ràng nǐ jiēxiàlái zuò shénme.', 'You’ve just landed in China and you’re at passport control. Answer the officer’s questions, then note what she tells you to do next.'),
    b: w('你是边检民警。问他来中国做什么、待多久、住在哪儿、做什么工作，再告诉他下一步做什么。', 'Nǐ shì biānjiǎn mínjǐng. Wèn tā lái Zhōngguó zuò shénme, dāi duōjiǔ, zhù zài nǎr, zuò shénme gōngzuò, zài gàosu tā xià yí bù zuò shénme.', 'You’re the border officer. Ask why he’s come, how long he’s staying, where and what he does for a living — then tell him the next step.'),
  },
  phrases: {
    a: [
      w('我来旅游，打算待两个星期。', 'Wǒ lái lǚyóu, dǎsuàn dāi liǎng gè xīngqī.', 'I’m here on holiday, for about two weeks.'),
      w('我住在市中心的一家酒店。', 'Wǒ zhù zài shì zhōngxīn de yì jiā jiǔdiàn.', 'I’m staying at a hotel in the city centre.'),
      w('我在一家公司工作。', 'Wǒ zài yì jiā gōngsī gōngzuò.', 'I work for a company.'),
      w('这是我的回程机票。', 'Zhè shì wǒ de huíchéng jīpiào.', 'Here’s my return ticket.'),
      w('我需要填入境卡吗？', 'Wǒ xūyào tián rùjìngkǎ ma?', 'Do I need to fill in an arrival card?'),
      w('不好意思，您能说慢一点吗？', 'Bù hǎoyìsi, nín néng shuō màn yìdiǎn ma?', 'Sorry, could you speak a bit more slowly?'),
      w('我有东西要申报。', 'Wǒ yǒu dōngxi yào shēnbào.', 'I have something to declare.'),
    ],
    b: [
      w('请出示护照和入境卡。', 'Qǐng chūshì hùzhào hé rùjìngkǎ.', 'Passport and arrival card, please.'),
      w('您来中国做什么？', 'Nín lái Zhōngguó zuò shénme?', 'What brings you to China?'),
      w('您打算待多久？', 'Nín dǎsuàn dāi duōjiǔ?', 'How long are you staying?'),
      w('您住在哪儿？', 'Nín zhù zài nǎr?', 'Where are you staying?'),
      w('您是做什么工作的？', 'Nín shì zuò shénme gōngzuò de?', 'What do you do for a living?'),
      w('请看一下镜头。', 'Qǐng kàn yíxià jìngtóu.', 'Please look at the camera.'),
      w('有没有要申报的东西？', 'Yǒu méiyǒu yào shēnbào de dōngxi?', 'Anything to declare?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('来旅游', 'Lái lǚyóu', 'Here on holiday'),
      card: [
        l('🌴', '你来中国旅游，待一个月。', 'Nǐ lái Zhōngguó lǚyóu, dāi yí gè yuè.', 'You’re here on holiday, for a month.'),
        l('🏨', '你住在江边酒店。', 'Nǐ zhù zài Jiāngbiān Jiǔdiàn.', 'You’re staying at Jiāngbiān Jiǔdiàn, the Riverside Hotel.'),
        l('📚', '你是英语老师。', 'Nǐ shì Yīngyǔ lǎoshī.', 'You’re an English teacher.'),
        l('📝', '这是你第一次来中国。记下民警让你做什么。', 'Zhè shì nǐ dì yī cì lái Zhōngguó. Jìxià mínjǐng ràng nǐ zuò shénme.', 'It’s your first time in China. Note what the officer tells you to do.'),
      ],
      console: [
        l('🛂', '第一次来中国的外国人，要先录指纹。', 'Dì yī cì lái Zhōngguó de wàiguórén, yào xiān lù zhǐwén.', 'First-time foreign visitors must give their fingerprints first.'),
        l('👈', '录指纹的自助机在左边。', 'Lù zhǐwén de zìzhùjī zài zuǒbian.', 'The fingerprint machines are on the left.'),
        l('🔁', '录完直接回到这个窗口，不用重新排队。', 'Lù wán zhíjiē huí dào zhège chuāngkǒu, bú yòng chóngxīn páiduì.', 'Then come straight back to this desk — no need to queue again.'),
      ],
      fields: [
        choice('purpose', 'b', w('他来中国做什么？', 'Tā lái Zhōngguó zuò shénme?', 'Why has he come?'), PURPOSES, 'tourism'),
        choice('stay', 'b', w('他待多久？', 'Tā dāi duōjiǔ?', 'How long is he staying?'), [STAYS.week, STAYS.ten, STAYS.twoweeks, STAYS.month], 'month'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What’s his job?'), JOBS, 'teacher'),
        choice('next', 'a', w('你先做什么？', 'Nǐ xiān zuò shénme?', 'What do you do first?'), [
          o('prints', '去左边的机器录指纹', 'qù zuǒbian de jīqì lù zhǐwén', 'give fingerprints at the machines on the left'),
          o('prints_right', '去右边的机器录指纹', 'qù yòubian de jīqì lù zhǐwén', 'give fingerprints at the machines on the right'),
          o('card', '去填入境卡', 'qù tián rùjìngkǎ', 'fill in an arrival card'),
          o('customs', '直接去海关', 'zhíjiē qù hǎiguān', 'go straight to customs'),
        ], 'prints'),
        choice('queue', 'a', w('然后呢？', 'Ránhòu ne?', 'And after that?'), [
          o('back', '直接回这个窗口', 'zhíjiē huí zhège chuāngkǒu', 'come straight back to this desk'),
          o('again', '重新排队', 'chóngxīn páiduì', 'queue again'),
          o('other', '去别的窗口', 'qù bié de chuāngkǒu', 'go to another desk'),
        ], 'back'),
      ],
    },
    {
      id: 'r2',
      title: w('来出差', 'Lái chūchāi', 'A business trip'),
      card: [
        l('💼', '你来出差，参加一个五天的展会。', 'Nǐ lái chūchāi, cānjiā yí gè wǔ tiān de zhǎnhuì.', 'You’re here on business: a 5-day trade fair.'),
        l('🏢', '你住在公司的公寓。', 'Nǐ zhù zài gōngsī de gōngyù.', 'You’re staying in your company’s flat.'),
        l('🔧', '你是工程师。', 'Nǐ shì gōngchéngshī.', 'You’re an engineer.'),
        l('📄', '你没有填入境卡。', 'Nǐ méiyǒu tián rùjìngkǎ.', 'You haven’t filled in an arrival card.'),
      ],
      console: [
        l('📄', '没有入境卡的话，先去那边的桌子填一张。', 'Méiyǒu rùjìngkǎ dehuà, xiān qù nàbiān de zhuōzi tián yì zhāng.', 'No arrival card? Fill one in at the table over there first.'),
        l('📝', '入境卡上要写在中国的地址和电话。', 'Rùjìngkǎ shang yào xiě zài Zhōngguó de dìzhǐ hé diànhuà.', 'The card needs his address and phone number in China.'),
        l('🪟', '填好以后去3号窗口，那儿人少。', 'Tián hǎo yǐhòu qù sān hào chuāngkǒu, nàr rén shǎo.', 'When it’s done, go to desk 3 — it’s quieter.'),
      ],
      fields: [
        choice('purpose', 'b', w('他来中国做什么？', 'Tā lái Zhōngguó zuò shénme?', 'Why has he come?'), PURPOSES, 'business'),
        choice('stay', 'b', w('他待多久？', 'Tā dāi duōjiǔ?', 'How long is he staying?'), [STAYS.five, STAYS.week, STAYS.ten, STAYS.month], 'five'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What’s his job?'), JOBS, 'engineer'),
        multi('write', 'a', w('入境卡上要写什么？', 'Rùjìngkǎ shang yào xiě shénme?', 'What must go on the arrival card?'), [
          o('address', '在中国的地址', 'zài Zhōngguó de dìzhǐ', 'your address in China'),
          o('phone', '在中国的电话', 'zài Zhōngguó de diànhuà', 'your phone number in China'),
          o('salary', '工资', 'gōngzī', 'your salary'),
          o('parents', '父母的名字', 'fùmǔ de míngzi', 'your parents’ names'),
        ], ['address', 'phone']),
        num('desk', 'a', w('填好以后去几号窗口？', 'Tián hǎo yǐhòu qù jǐ hào chuāngkǒu?', 'Which desk afterwards?'), '3', WINDOW_NO),
      ],
    },
    {
      id: 'r3',
      title: w('海关申报', 'Hǎiguān shēnbào', 'Something to declare'),
      card: [
        l('👋', '你来看朋友，待十天，住在朋友家。', 'Nǐ lái kàn péngyou, dāi shí tiān, zhù zài péngyou jiā.', 'You’re visiting a friend for 10 days, staying at their home.'),
        l('🧳', '你带了两瓶葡萄酒、一些礼物和八千美元现金。', 'Nǐ dài le liǎng píng pútaojiǔ, yìxiē lǐwù hé bāqiān měiyuán xiànjīn.', 'You’re carrying 2 bottles of wine, some presents and US$8,000 in cash.'),
        l('❓', '问问要不要申报，走哪个通道。', 'Wènwen yào bu yào shēnbào, zǒu nǎge tōngdào.', 'Ask whether you need to declare anything, and which channel to use.'),
      ],
      console: [
        l('💵', '带的现金超过五千美元，要申报。', 'Dài de xiànjīn chāoguò wǔqiān měiyuán, yào shēnbào.', 'Cash over US$5,000 must be declared.'),
        l('🍷', '两瓶葡萄酒没问题，不用申报。', 'Liǎng píng pútaojiǔ méi wèntí, bú yòng shēnbào.', 'Two bottles of wine are fine — nothing to declare.'),
        l('🟥', '要申报的走红色通道，没有的走绿色通道。', 'Yào shēnbào de zǒu hóngsè tōngdào, méiyǒu de zǒu lǜsè tōngdào.', 'Something to declare: the red channel. Nothing: the green channel.'),
      ],
      fields: [
        choice('purpose', 'b', w('他来中国做什么？', 'Tā lái Zhōngguó zuò shénme?', 'Why has he come?'), PURPOSES, 'friend'),
        choice('stay', 'b', w('他待多久？', 'Tā dāi duōjiǔ?', 'How long is he staying?'), [STAYS.five, STAYS.ten, STAYS.twoweeks, STAYS.month], 'ten'),
        num('cash', 'b', w('他带了多少美元现金？', 'Tā dài le duōshao měiyuán xiànjīn?', 'How much cash is he carrying?'), '8000', w('美元', 'měiyuán', 'US dollars')),
        choice('declare', 'a', w('要申报什么？', 'Yào shēnbào shénme?', 'What must you declare?'), [
          o('cash', '现金', 'xiànjīn', 'the cash'),
          o('wine', '葡萄酒', 'pútaojiǔ', 'the wine'),
          o('gifts', '礼物', 'lǐwù', 'the presents'),
          o('nothing', '什么都不用', 'shénme dōu bú yòng', 'nothing'),
        ], 'cash'),
        choice('channel', 'a', w('走哪个通道？', 'Zǒu nǎge tōngdào?', 'Which channel?'), [
          o('red', '红色通道', 'hóngsè tōngdào', 'the red channel'),
          o('green', '绿色通道', 'lǜsè tōngdào', 'the green channel'),
          o('transit', '转机通道', 'zhuǎnjī tōngdào', 'the transfer channel'),
        ], 'red'),
      ],
    },
    {
      id: 'r4',
      title: w('来留学', 'Lái liúxué', 'Coming to study'),
      card: [
        l('🎓', '你来中国的大学学半年中文。', 'Nǐ lái Zhōngguó de dàxué xué bàn nián Zhōngwén.', 'You’re here to study Chinese at a university for 6 months.'),
        l('🏫', '你住在学校宿舍。', 'Nǐ zhù zài xuéxiào sùshè.', 'You’re living in the university dorm.'),
        l('📝', '问清楚入境以后还要办什么手续。', 'Wèn qīngchu rùjìng yǐhòu hái yào bàn shénme shǒuxù.', 'Find out what paperwork you still need to do after arriving.'),
      ],
      console: [
        l('🪪', '学习签证：入境以后三十天内要去办居留许可。', 'Xuéxí qiānzhèng: rùjìng yǐhòu sānshí tiān nèi yào qù bàn jūliú xǔkě.', 'Study visa: he must apply for a residence permit within 30 days of arriving.'),
        l('🏫', '住学校宿舍的话，学校帮他做住宿登记。', 'Zhù xuéxiào sùshè dehuà, xuéxiào bāng tā zuò zhùsù dēngjì.', 'In a university dorm, the university registers where he lives.'),
        l('👮', '住在外面的话，要自己去派出所登记。', 'Zhù zài wàimiàn dehuà, yào zìjǐ qù pàichūsuǒ dēngjì.', 'Living off campus, he’d have to register at the police station himself.'),
      ],
      fields: [
        choice('purpose', 'b', w('他来中国做什么？', 'Tā lái Zhōngguó zuò shénme?', 'Why has he come?'), PURPOSES, 'study'),
        choice('stay', 'b', w('他待多久？', 'Tā dāi duōjiǔ?', 'How long is he staying?'), [STAYS.month, STAYS.half, STAYS.twoweeks, STAYS.ten], 'half'),
        choice('where', 'b', w('他住在哪儿？', 'Tā zhù zài nǎr?', 'Where is he staying?'), [
          o('dorm', '学校宿舍', 'xuéxiào sùshè', 'a university dorm'),
          o('hotel', '酒店', 'jiǔdiàn', 'a hotel'),
          o('flat', '自己租的房子', 'zìjǐ zū de fángzi', 'a flat he rents'),
          o('friend', '朋友家', 'péngyou jiā', 'a friend’s home'),
        ], 'dorm'),
        num('days', 'a', w('几天内要办居留许可？', 'Jǐ tiān nèi yào bàn jūliú xǔkě?', 'Within how many days do you need a residence permit?'), '30', DAYS),
        choice('register', 'a', w('谁帮你做住宿登记？', 'Shéi bāng nǐ zuò zhùsù dēngjì?', 'Who registers where you live?'), [
          o('school', '学校', 'xuéxiào', 'the university'),
          o('me', '自己去派出所', 'zìjǐ qù pàichūsuǒ', 'you, at the police station'),
          o('landlord', '房东', 'fángdōng', 'the landlord'),
          o('embassy', '大使馆', 'dàshǐguǎn', 'your embassy'),
        ], 'school'),
      ],
    },
    {
      id: 'r5',
      title: w('过境免签', 'Guòjìng miǎnqiān', 'Visa-free transit'),
      card: [
        l('🛫', '你没有签证：你是转机的，五天以后飞首尔。', 'Nǐ méiyǒu qiānzhèng: nǐ shì zhuǎnjī de, wǔ tiān yǐhòu fēi Shǒu\'ěr.', 'You have no visa: you’re in transit, flying on to Seoul in 5 days.'),
        l('🏨', '你住在上海的一家酒店。', 'Nǐ zhù zài Shànghǎi de yì jiā jiǔdiàn.', 'You’re staying at a hotel in Shanghai.'),
        l('🎨', '你是设计师。', 'Nǐ shì shèjìshī.', 'You’re a designer.'),
        l('🎫', '给她看你去首尔的机票。', 'Gěi tā kàn nǐ qù Shǒu\'ěr de jīpiào.', 'Show her your ticket to Seoul.'),
      ],
      console: [
        l('🛂', '他可以用过境免签，最多可以待240个小时，就是十天。', 'Tā kěyǐ yòng guòjìng miǎnqiān, zuì duō kěyǐ dāi èrbǎi sìshí gè xiǎoshí, jiù shì shí tiān.', 'He can use visa-free transit: up to 240 hours, that’s 10 days.'),
        l('🪟', '过境免签要去8号窗口办。', 'Guòjìng miǎnqiān yào qù bā hào chuāngkǒu bàn.', 'Visa-free transit is handled at desk 8.'),
        l('🌏', '只能在规定的地区活动。', 'Zhǐ néng zài guīdìng de dìqū huódòng.', 'He may only travel within the permitted area.'),
      ],
      fields: [
        choice('purpose', 'b', w('他来中国做什么？', 'Tā lái Zhōngguó zuò shénme?', 'Why has he come?'), PURPOSES, 'transit'),
        choice('stay', 'b', w('他待多久？', 'Tā dāi duōjiǔ?', 'How long is he staying?'), [STAYS.five, STAYS.week, STAYS.ten, STAYS.twoweeks], 'five'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What’s his job?'), JOBS, 'designer'),
        num('hours', 'a', w('最多能待多少个小时？', 'Zuì duō néng dāi duōshao gè xiǎoshí?', 'How many hours can you stay at most?'), '240', HOURS),
        num('desk', 'a', w('去几号窗口？', 'Qù jǐ hào chuāngkǒu?', 'Which desk do you go to?'), '8', WINDOW_NO),
      ],
    },
  ],
};

// =====================================================================================
// Step 5 · 📱 刚下飞机 — SIM card, changing money, the taxi rank
// =====================================================================================

const ARRIVAL: ScenarioSpec = {
  id: 'sc-travel-arrival',
  kind: 'scenario',
  emoji: '📱',
  category: 'travel',
  travel_step: 5,
  title: 'Arrival: SIM, cash & taxi',
  title_zh: '刚下飞机',
  level: 'intermediate',
  topic: 'Getting a SIM card, changing money and the taxi rank',
  summary: 'Just landed: buy a SIM card, change money or join the taxi queue — tell the staff what you need, and note the plan, the rate, the fee or the fare.',
  role_names: { a: 'Traveller', b: 'Airport staff' },
  tutor_role: 'b',
  roles: { a: w('旅客', 'lǚkè', 'Traveller'), b: w('机场工作人员', 'jīchǎng gōngzuò rényuán', 'Airport staff') },
  setup: {
    a: w('你刚下飞机。按任务卡办事：买电话卡、换钱或者打车，再记下工作人员说的价格和时间。', 'Nǐ gāng xià fēijī. Àn rènwùkǎ bàn shì: mǎi diànhuàkǎ, huàn qián huòzhě dǎchē, zài jìxià gōngzuò rényuán shuō de jiàgé hé shíjiān.', 'You’ve just landed. Do the task on your card — a SIM card, changing money or a taxi — and note the prices and times the staff give you.'),
    b: w('你在机场工作：卖电话卡、换钱，或者在出租车站排队。问清楚他要什么，再告诉他价格和怎么办。', 'Nǐ zài jīchǎng gōngzuò: mài diànhuàkǎ, huàn qián, huòzhě zài chūzūchē zhàn páiduì. Wèn qīngchu tā yào shénme, zài gàosu tā jiàgé hé zěnme bàn.', 'You work at the airport: selling SIM cards, changing money or running the taxi rank. Find out what he needs, then give him the price and what to do.'),
  },
  phrases: {
    a: [
      w('我想买一张电话卡。', 'Wǒ xiǎng mǎi yì zhāng diànhuàkǎ.', 'I’d like to buy a SIM card.'),
      w('有没有流量多一点的套餐？', 'Yǒu méiyǒu liúliàng duō yìdiǎn de tàocān?', 'Is there a plan with more data?'),
      w('今天的汇率是多少？', 'Jīntiān de huìlǜ shì duōshao?', 'What’s today’s exchange rate?'),
      w('要手续费吗？', 'Yào shǒuxùfèi ma?', 'Is there a fee?'),
      w('我想换一些人民币。', 'Wǒ xiǎng huàn yìxiē rénmínbì.', 'I’d like to change some money into RMB.'),
      w('去市中心大概多少钱？', 'Qù shì zhōngxīn dàgài duōshao qián?', 'Roughly how much is it to the city centre?'),
      w('要多长时间？', 'Yào duō cháng shíjiān?', 'How long does it take?'),
    ],
    b: [
      w('您要什么样的套餐？', 'Nín yào shénmeyàng de tàocān?', 'What kind of plan do you need?'),
      w('您在中国待多久？', 'Nín zài Zhōngguó dāi duōjiǔ?', 'How long are you in China?'),
      w('办卡要用护照。', 'Bàn kǎ yào yòng hùzhào.', 'You need your passport for a SIM card.'),
      w('您换多少？换什么钱？', 'Nín huàn duōshao? Huàn shénme qián?', 'How much, and which currency?'),
      w('请在这儿签个字。', 'Qǐng zài zhèr qiān gè zì.', 'Please sign here.'),
      w('您去哪儿？有几件行李？', 'Nín qù nǎr? Yǒu jǐ jiàn xíngli?', 'Where to, and how many bags?'),
      w('请在这边排队。', 'Qǐng zài zhèbiān páiduì.', 'Please queue over here.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('买电话卡', 'Mǎi diànhuàkǎ', 'Buying a SIM card'),
      card: [
        l('📱', '买一张电话卡。你在中国待十天。', 'Mǎi yì zhāng diànhuàkǎ. Nǐ zài Zhōngguó dāi shí tiān.', 'Buy a SIM card. You’re in China for 10 days.'),
        l('🌏', '你要很多流量，看地图、看视频；打电话不重要。', 'Nǐ yào hěn duō liúliàng, kàn dìtú, kàn shìpín; dǎ diànhuà bú zhòngyào.', 'You need lots of data for maps and videos; calls don’t matter.'),
        l('💰', '不要超过一百五十块。', 'Bú yào chāoguò yìbǎi wǔshí kuài.', 'Spend no more than ¥150.'),
        l('📝', '记下你买的套餐多少钱、有多少流量。', 'Jìxià nǐ mǎi de tàocān duōshao qián, yǒu duōshao liúliàng.', 'Note the price of the plan you buy and how much data it has.'),
      ],
      console: [
        l('💳', 'A套餐：59块，7天，20G流量。', 'A tàocān: wǔshíjiǔ kuài, qī tiān, èrshí G liúliàng.', 'Plan A: ¥59, 7 days, 20 GB.'),
        l('📲', 'B套餐：99块，30天，40G流量，100分钟通话。', 'B tàocān: jiǔshíjiǔ kuài, sānshí tiān, sìshí G liúliàng, yìbǎi fēnzhōng tōnghuà.', 'Plan B: ¥99, 30 days, 40 GB, 100 minutes of calls.'),
        l('📶', 'C套餐：199块，30天，100G流量，500分钟通话。', 'C tàocān: yìbǎi jiǔshíjiǔ kuài, sānshí tiān, yìbǎi G liúliàng, wǔbǎi fēnzhōng tōnghuà.', 'Plan C: ¥199, 30 days, 100 GB, 500 minutes of calls.'),
        l('🪪', '办卡要护照，五分钟就好。', 'Bàn kǎ yào hùzhào, wǔ fēnzhōng jiù hǎo.', 'Passport needed; it takes five minutes.'),
      ],
      fields: [
        num('days', 'b', w('他在中国待几天？', 'Tā zài Zhōngguó dāi jǐ tiān?', 'How many days is he in China?'), '10', DAYS),
        choice('need', 'b', w('他最需要什么？', 'Tā zuì xūyào shénme?', 'What does he need most?'), [
          o('data', '流量', 'liúliàng', 'data'),
          o('calls', '打电话', 'dǎ diànhuà', 'calls'),
          o('texts', '发短信', 'fā duǎnxìn', 'texts'),
          o('both', '流量和电话都要', 'liúliàng hé diànhuà dōu yào', 'data and calls'),
        ], 'data'),
        num('price', 'a', w('你买的套餐多少钱？', 'Nǐ mǎi de tàocān duōshao qián?', 'How much is the plan you bought?'), '99', YUAN),
        num('data', 'a', w('有多少流量？', 'Yǒu duōshao liúliàng?', 'How much data does it have?'), '40', w('G流量', 'G liúliàng', 'GB of data')),
      ],
    },
    {
      id: 'r2',
      title: w('换英镑', 'Huàn yīngbàng', 'Changing pounds'),
      card: [
        l('💷', '把五百英镑换成人民币。', 'Bǎ wǔbǎi yīngbàng huàn chéng rénmínbì.', 'Change £500 into RMB.'),
        l('❓', '问问今天的汇率，有没有手续费。', 'Wènwen jīntiān de huìlǜ, yǒu méiyǒu shǒuxùfèi.', 'Ask today’s rate and whether there’s a fee.'),
        l('📝', '记下汇率和手续费。', 'Jìxià huìlǜ hé shǒuxùfèi.', 'Note the rate and the fee.'),
      ],
      console: [
        l('💷', '今天的汇率：一英镑换9.05元人民币。', 'Jīntiān de huìlǜ: yì yīngbàng huàn jiǔ diǎn líng wǔ yuán rénmínbì.', 'Today’s rate: £1 = ¥9.05.'),
        l('💵', '一美元换7.12元，一欧元换7.68元。', 'Yì měiyuán huàn qī diǎn yī èr yuán, yì ōuyuán huàn qī diǎn liù bā yuán.', 'US$1 = ¥7.12; €1 = ¥7.68.'),
        l('🧾', '手续费每笔50块。', 'Shǒuxùfèi měi bǐ wǔshí kuài.', 'Fee: ¥50 per exchange.'),
        l('🪪', '要看一下护照，再填一张单子。', 'Yào kàn yíxià hùzhào, zài tián yì zhāng dānzi.', 'Passport needed, and a form to fill in.'),
      ],
      fields: [
        choice('currency', 'b', w('他换什么钱？', 'Tā huàn shénme qián?', 'Which currency is he changing?'), [
          o('gbp', '英镑', 'yīngbàng', 'pounds'),
          o('usd', '美元', 'měiyuán', 'US dollars'),
          o('eur', '欧元', 'ōuyuán', 'euros'),
          o('hkd', '港币', 'gǎngbì', 'Hong Kong dollars'),
        ], 'gbp'),
        num('amount', 'b', w('他换多少？', 'Tā huàn duōshao?', 'How much is he changing?'), '500', w('英镑', 'yīngbàng', 'pounds')),
        num('rate', 'a', w('一英镑换多少人民币？', 'Yì yīngbàng huàn duōshao rénmínbì?', 'How many yuan to the pound?'), '9.05', YUAN),
        num('fee', 'a', w('手续费多少？', 'Shǒuxùfèi duōshao?', 'How much is the fee?'), '50', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('护照没带', 'Hùzhào méi dài', 'No passport on you'),
      card: [
        l('📱', '买一张三十天的电话卡。', 'Mǎi yì zhāng sānshí tiān de diànhuàkǎ.', 'Buy a 30-day SIM card.'),
        l('🪪', '你的护照放在酒店了，手机里只有护照的照片。', 'Nǐ de hùzhào fàng zài jiǔdiàn le, shǒujī li zhǐyǒu hùzhào de zhàopiàn.', 'Your passport is back at the hotel — you only have a photo of it on your phone.'),
        l('❓', '问问能不能办，不能的话几点关门。', 'Wènwen néng bu néng bàn, bù néng dehuà jǐ diǎn guānmén.', 'Ask if they can do it, and if not, what time they close.'),
      ],
      console: [
        l('📶', '三十天的套餐：99块，40G流量。', 'Sānshí tiān de tàocān: jiǔshíjiǔ kuài, sìshí G liúliàng.', 'The 30-day plan: ¥99, 40 GB.'),
        l('🚫', '办卡必须用护照原件，照片和复印件都不行。', 'Bàn kǎ bìxū yòng hùzhào yuánjiàn, zhàopiàn hé fùyìnjiàn dōu bù xíng.', 'A SIM needs the original passport — photos and photocopies won’t do.'),
        l('⏰', '我们开到晚上九点，拿了护照再来。', 'Wǒmen kāi dào wǎnshang jiǔ diǎn, ná le hùzhào zài lái.', 'We’re open till 9 pm — come back with the passport.'),
      ],
      fields: [
        num('days', 'b', w('他要多少天的套餐？', 'Tā yào duōshao tiān de tàocān?', 'How many days does his plan need?'), '30', DAYS),
        choice('has', 'b', w('他带了什么证件？', 'Tā dài le shénme zhèngjiàn?', 'What ID does he have on him?'), [
          o('photo', '护照的照片', 'hùzhào de zhàopiàn', 'a photo of his passport'),
          o('passport', '护照', 'hùzhào', 'his passport'),
          o('copy', '护照复印件', 'hùzhào fùyìnjiàn', 'a photocopy of his passport'),
          o('licence', '驾照', 'jiàzhào', 'his driving licence'),
        ], 'photo'),
        choice('bring', 'a', w('你要带什么来？', 'Nǐ yào dài shénme lái?', 'What do you need to bring?'), [
          o('original', '护照原件', 'hùzhào yuánjiàn', 'the original passport'),
          o('copy', '护照复印件', 'hùzhào fùyìnjiàn', 'a photocopy of the passport'),
          o('receipt', '酒店的收据', 'jiǔdiàn de shōujù', 'the hotel receipt'),
          o('ticket', '机票', 'jīpiào', 'your plane ticket'),
        ], 'original'),
        time('close', 'a', w('他们几点关门？', 'Tāmen jǐ diǎn guānmén?', 'What time do they close?'), '21:00'),
      ],
    },
    {
      id: 'r4',
      title: w('不换欧元', 'Bú huàn ōuyuán', 'No euros here'),
      card: [
        l('💶', '把三百欧元换成人民币。', 'Bǎ sānbǎi ōuyuán huàn chéng rénmínbì.', 'Change €300 into RMB.'),
        l('❓', '这儿不能换的话，问问去哪儿换、几点关门。', 'Zhèr bù néng huàn dehuà, wènwen qù nǎr huàn, jǐ diǎn guānmén.', 'If they can’t do it here, ask where you can and what time it closes.'),
      ],
      console: [
        l('🚫', '我们这儿只换美元和港币，不换欧元。', 'Wǒmen zhèr zhǐ huàn měiyuán hé gǎngbì, bú huàn ōuyuán.', 'We only change US and Hong Kong dollars here, not euros.'),
        l('🏦', '二楼有一家银行，可以换欧元，开到晚上八点。', 'Èr lóu yǒu yì jiā yínháng, kěyǐ huàn ōuyuán, kāi dào wǎnshang bā diǎn.', 'There’s a bank on the 2nd floor that changes euros — open till 8 pm.'),
        l('🏧', '出口旁边的取款机今天坏了。', 'Chūkǒu pángbiān de qǔkuǎnjī jīntiān huài le.', 'The cash machine by the exit is out of order today.'),
      ],
      fields: [
        choice('currency', 'b', w('他换什么钱？', 'Tā huàn shénme qián?', 'Which currency is he changing?'), [
          o('eur', '欧元', 'ōuyuán', 'euros'),
          o('usd', '美元', 'měiyuán', 'US dollars'),
          o('gbp', '英镑', 'yīngbàng', 'pounds'),
          o('jpy', '日元', 'rìyuán', 'yen'),
        ], 'eur'),
        num('amount', 'b', w('他换多少？', 'Tā huàn duōshao?', 'How much is he changing?'), '300', w('欧元', 'ōuyuán', 'euros')),
        choice('where', 'a', w('去哪儿换？', 'Qù nǎr huàn?', 'Where can you change it?'), [
          o('bank', '二楼的银行', 'èr lóu de yínháng', 'the bank on the 2nd floor'),
          o('atm', '出口旁边的取款机', 'chūkǒu pángbiān de qǔkuǎnjī', 'the cash machine by the exit'),
          o('hotel', '酒店前台', 'jiǔdiàn qiántái', 'the hotel front desk'),
          o('bank3', '三楼的银行', 'sān lóu de yínháng', 'the bank on the 3rd floor'),
        ], 'bank'),
        time('close', 'a', w('几点关门？', 'Jǐ diǎn guānmén?', 'What time does it close?'), '20:00'),
      ],
    },
    {
      id: 'r5',
      title: w('出租车站排队', 'Chūzūchē zhàn páiduì', 'At the taxi rank'),
      card: [
        l('🚕', '你在机场出租车站排队，有两个大箱子。', 'Nǐ zài jīchǎng chūzūchē zhàn páiduì, yǒu liǎng gè dà xiāngzi.', 'You’re queuing at the airport taxi rank with 2 big suitcases.'),
        l('🏨', '你去市中心的江边酒店。', 'Nǐ qù shì zhōngxīn de Jiāngbiān Jiǔdiàn.', 'You’re going to Jiāngbiān Jiǔdiàn, the Riverside Hotel, in the city centre.'),
        l('❓', '问问大概多少钱、要多长时间、在哪儿上车。', 'Wènwen dàgài duōshao qián, yào duō cháng shíjiān, zài nǎr shàng chē.', 'Ask roughly how much it is, how long it takes, and where to get in.'),
      ],
      console: [
        l('💴', '去市中心打表大概120块，四十分钟左右。', 'Qù shì zhōngxīn dǎbiǎo dàgài yìbǎi èrshí kuài, sìshí fēnzhōng zuǒyòu.', 'To the city centre on the meter: about ¥120, around 40 minutes.'),
        l('💸', '过路费15块，另外付。', 'Guòlùfèi shíwǔ kuài, lìngwài fù.', 'Road toll ¥15, paid on top.'),
        l('🧳', '行李多的去5号车道，坐大一点的车。', 'Xíngli duō de qù wǔ hào chēdào, zuò dà yìdiǎn de chē.', 'Lots of luggage: lane 5, for a bigger car.'),
      ],
      fields: [
        choice('dest', 'b', w('他去哪儿？', 'Tā qù nǎr?', 'Where is he going?'), [
          o('hotel', '江边酒店', 'Jiāngbiān Jiǔdiàn', 'the Riverside Hotel'),
          o('station', '火车站', 'huǒchēzhàn', 'the railway station'),
          o('park', '人民公园', 'Rénmín Gōngyuán', 'People’s Park'),
          o('university', '大学', 'dàxué', 'the university'),
        ], 'hotel'),
        num('bags', 'b', w('他有几件行李？', 'Tā yǒu jǐ jiàn xíngli?', 'How many bags has he got?'), '2', BAGS),
        num('fare', 'a', w('打表大概多少钱？', 'Dǎbiǎo dàgài duōshao qián?', 'Roughly how much on the meter?'), '120', YUAN),
        num('minutes', 'a', w('要多长时间？', 'Yào duō cháng shíjiān?', 'How long does it take?'), '40', MINUTES),
        num('lane', 'a', w('去几号车道？', 'Qù jǐ hào chēdào?', 'Which lane?'), '5', w('号车道', 'hào chēdào', 'lane')),
      ],
    },
  ],
};

// =====================================================================================
// Step 7 · 🚅 坐高铁 — at the station: the gate, the carriage, changing to a later train
// =====================================================================================

const HSR: ScenarioSpec = {
  id: 'sc-travel-hsr',
  kind: 'scenario',
  emoji: '🚅',
  category: 'travel',
  travel_step: 7,
  title: 'Taking the high-speed train',
  title_zh: '坐高铁',
  level: 'intermediate',
  topic: 'At the station and on board: gates, carriages, changing trains',
  summary: 'At the station and on board: find your gate and carriage, change to a later train or sort out a missed one — the staff have the timetable, and you note the train, the time and what it costs.',
  role_names: { a: 'Passenger', b: 'Rail staff' },
  tutor_role: 'b',
  roles: { a: w('乘客', 'chéngkè', 'Passenger'), b: w('铁路工作人员', 'tiělù gōngzuò rényuán', 'Rail staff') },
  setup: {
    a: w('你在高铁站，有时候在车上。按任务卡问工作人员，再记下她告诉你的车次、时间和地方。', 'Nǐ zài gāotiězhàn, yǒu shíhou zài chē shang. Àn rènwùkǎ wèn gōngzuò rényuán, zài jìxià tā gàosu nǐ de chēcì, shíjiān hé dìfang.', 'You’re at the high-speed rail station, or on the train. Ask the staff what your card says, then note the train, times and places they give you.'),
    b: w('你在高铁站工作，有时候也是车上的乘务员。帮他找检票口和车厢，需要的话帮他改签。', 'Nǐ zài gāotiězhàn gōngzuò, yǒu shíhou yě shì chē shang de chéngwùyuán. Bāng tā zhǎo jiǎnpiàokǒu hé chēxiāng, xūyào dehuà bāng tā gǎiqiān.', 'You work at the station, and sometimes on board as the train attendant. Help him find his gate and carriage, and change his ticket if he needs to.'),
  },
  phrases: {
    a: [
      w('请问5号车厢在哪儿？我想改签到下午。', 'Qǐngwèn wǔ hào chēxiāng zài nǎr? Wǒ xiǎng gǎiqiān dào xiàwǔ.', 'Excuse me, where’s carriage 5? I’d like to change to an afternoon train.'),
      w('在几号检票口检票？', 'Zài jǐ hào jiǎnpiàokǒu jiǎnpiào?', 'Which gate do I board at?'),
      w('外国护照能刷闸机吗？', 'Wàiguó hùzhào néng shuā zhájī ma?', 'Does a foreign passport work at the barriers?'),
      w('我没赶上车，怎么办？', 'Wǒ méi gǎnshàng chē, zěnme bàn?', 'I’ve missed my train — what do I do?'),
      w('改签要手续费吗？', 'Gǎiqiān yào shǒuxùfèi ma?', 'Is there a fee to change the ticket?'),
      w('不好意思，这是我的座位。', 'Bù hǎoyìsi, zhè shì wǒ de zuòwèi.', 'Excuse me, this is my seat.'),
      w('几点到站？', 'Jǐ diǎn dào zhàn?', 'What time do we get in?'),
    ],
    b: [
      w('您坐哪趟车？', 'Nín zuò nǎ tàng chē?', 'Which train are you on?'),
      w('请出示一下车票和护照。', 'Qǐng chūshì yíxià chēpiào hé hùzhào.', 'Your ticket and passport, please.'),
      w('您在二楼候车。', 'Nín zài èr lóu hòuchē.', 'You wait upstairs, on the 2nd floor.'),
      w('改签可以，补差价就行。', 'Gǎiqiān kěyǐ, bǔ chājià jiù xíng.', 'You can change it — just pay the difference.'),
      w('您走错车厢了。', 'Nín zǒu cuò chēxiāng le.', 'You’re in the wrong carriage.'),
      w('请往前走。', 'Qǐng wǎng qián zǒu.', 'Please keep walking forward.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('找检票口和车厢', 'Zhǎo jiǎnpiàokǒu hé chēxiāng', 'Find your gate and carriage'),
      card: [
        l('🎫', '你的车票：G671次去西安，14:00发车，5车12F。', "Nǐ de chēpiào: G liù qī yāo cì qù Xī'ān, shísì diǎn fāchē, wǔ chē shí'èr F.", 'Your ticket: G671 to Xi’an, 14:00, carriage 5, seat 12F.'),
        l('🛂', '你用外国护照。', 'Nǐ yòng wàiguó hùzhào.', 'You’re travelling on a foreign passport.'),
        l('❓', '问问在哪个检票口、怎么进站、5号车厢停在哪儿。', 'Wènwen zài nǎge jiǎnpiàokǒu, zěnme jìn zhàn, wǔ hào chēxiāng tíng zài nǎr.', 'Ask which gate, how to get through, and where carriage 5 stops on the platform.'),
      ],
      console: [
        l('🚪', 'G671次在A6检票口检票，开车前十五分钟开始。', 'G liù qī yāo cì zài A liù jiǎnpiàokǒu jiǎnpiào, kāichē qián shíwǔ fēnzhōng kāishǐ.', 'G671 boards at gate A6, from 15 minutes before departure.'),
        l('🛂', '外国护照刷不了闸机，要走旁边的人工通道。', 'Wàiguó hùzhào shuā bu liǎo zhájī, yào zǒu pángbiān de réngōng tōngdào.', 'Foreign passports don’t open the barriers — use the staffed lane at the side.'),
        l('🚅', '到了站台看地上的号码，5号车厢停在站台中间。', 'Dào le zhàntái kàn dìshang de hàomǎ, wǔ hào chēxiāng tíng zài zhàntái zhōngjiān.', 'On the platform, follow the numbers on the ground: carriage 5 stops in the middle.'),
      ],
      fields: [
        choice('train', 'b', w('他坐哪趟车？', 'Tā zuò nǎ tàng chē?', 'Which train is he on?'), [
          o('g671', 'G671次', 'G liù qī yāo cì', 'G671'),
          o('g617', 'G617次', 'G liù yāo qī cì', 'G617'),
          o('g761', 'G761次', 'G qī liù yāo cì', 'G761'),
          o('g67', 'G67次', 'G liù qī cì', 'G67'),
        ], 'g671'),
        num('carriage', 'b', w('他在几号车厢？', 'Tā zài jǐ hào chēxiāng?', 'Which carriage is he in?'), '5', CARRIAGE),
        choice('gate', 'a', w('几号检票口？', 'Jǐ hào jiǎnpiàokǒu?', 'Which gate?'), [
          o('a6', 'A6', 'A liù', 'A6'),
          o('a9', 'A9', 'A jiǔ', 'A9'),
          o('b6', 'B6', 'B liù', 'B6'),
          o('a16', 'A16', 'A shíliù', 'A16'),
        ], 'a6'),
        choice('lane', 'a', w('怎么进站？', 'Zěnme jìn zhàn?', 'How do you get through?'), [
          o('staffed', '走人工通道', 'zǒu réngōng tōngdào', 'the staffed lane'),
          o('barrier', '刷闸机', 'shuā zhájī', 'scan at the barriers'),
          o('vip', '走贵宾通道', 'zǒu guìbīn tōngdào', 'the VIP entrance'),
        ], 'staffed'),
        choice('where', 'a', w('5号车厢停在哪儿？', 'Wǔ hào chēxiāng tíng zài nǎr?', 'Where does carriage 5 stop?'), [
          o('middle', '站台中间', 'zhàntái zhōngjiān', 'in the middle of the platform'),
          o('front', '站台前面', 'zhàntái qiánmiàn', 'at the front of the platform'),
          o('back', '站台后面', 'zhàntái hòumiàn', 'at the back of the platform'),
        ], 'middle'),
      ],
    },
    {
      id: 'r2',
      title: w('改签到下午', 'Gǎiqiān dào xiàwǔ', 'Changing to an afternoon train'),
      card: [
        l('🎫', '你的车票：G655次去西安，10:30发车。', "Nǐ de chēpiào: G liù wǔ wǔ cì qù Xī'ān, shí diǎn sānshí fāchē.", 'Your ticket: G655 to Xi’an, leaving 10:30.'),
        l('😰', '你赶不上了，想改签到下午。', 'Nǐ gǎn bu shàng le, xiǎng gǎiqiān dào xiàwǔ.', 'You won’t make it — change to an afternoon train.'),
        l('💰', '最多只想多付三十块。', 'Zuì duō zhǐ xiǎng duō fù sānshí kuài.', 'You don’t want to pay more than ¥30 extra.'),
      ],
      console: [
        l('🚅', '下午有两趟：G659次14:10，二等座还有；G661次16:45，只剩一等座。', 'Xiàwǔ yǒu liǎng tàng: G liù wǔ jiǔ cì shísì diǎn shí, èrděngzuò hái yǒu; G liù liù yāo cì shíliù diǎn sìshíwǔ, zhǐ shèng yīděngzuò.', 'Two this afternoon: G659 at 14:10, second class available; G661 at 16:45, first class only.'),
        l('💴', '改签到G659不收手续费，补差价12块。', 'Gǎiqiān dào G liù wǔ jiǔ bù shōu shǒuxùfèi, bǔ chājià shí\'èr kuài.', 'Changing to G659: no fee, ¥12 in fare difference.'),
        l('💴', '改签到G661的一等座，要补差价318块。', 'Gǎiqiān dào G liù liù yāo de yīděngzuò, yào bǔ chājià sānbǎi yīshíbā kuài.', 'Changing to G661 first class: ¥318 more.'),
        l('❗', '改签只能改一次。', 'Gǎiqiān zhǐ néng gǎi yí cì.', 'A ticket can only be changed once.'),
      ],
      fields: [
        choice('old_train', 'b', w('他原来坐哪趟车？', 'Tā yuánlái zuò nǎ tàng chē?', 'Which train was he booked on?'), [
          o('g655', 'G655次', 'G liù wǔ wǔ cì', 'G655'),
          o('g565', 'G565次', 'G wǔ liù wǔ cì', 'G565'),
          o('g665', 'G665次', 'G liù liù wǔ cì', 'G665'),
          o('g659', 'G659次', 'G liù wǔ jiǔ cì', 'G659'),
        ], 'g655'),
        choice('when', 'b', w('他想改到什么时候？', 'Tā xiǎng gǎi dào shénme shíhou?', 'When does he want to travel instead?'), [
          o('morning', '上午', 'shàngwǔ', 'later this morning'),
          o('afternoon', '下午', 'xiàwǔ', 'this afternoon'),
          o('evening', '晚上', 'wǎnshang', 'this evening'),
          o('tomorrow', '明天', 'míngtiān', 'tomorrow'),
        ], 'afternoon'),
        choice('new_train', 'a', w('你改到哪趟车？', 'Nǐ gǎi dào nǎ tàng chē?', 'Which train are you changing to?'), [
          o('g659', 'G659次', 'G liù wǔ jiǔ cì', 'G659'),
          o('g661', 'G661次', 'G liù liù yāo cì', 'G661'),
          o('g695', 'G695次', 'G liù jiǔ wǔ cì', 'G695'),
          o('g569', 'G569次', 'G wǔ liù jiǔ cì', 'G569'),
        ], 'g659'),
        time('dep', 'a', w('新的车几点开？', 'Xīn de chē jǐ diǎn kāi?', 'What time does the new train leave?'), '14:10'),
        num('extra', 'a', w('要补多少钱？', 'Yào bǔ duōshao qián?', 'How much extra do you pay?'), '12', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('没赶上车', 'Méi gǎnshàng chē', 'A missed train'),
      card: [
        l('😱', '你没赶上09:30去上海的G21次，现在是09:50。', 'Nǐ méi gǎnshàng jiǔ diǎn sānshí qù Shànghǎi de G èr yāo cì, xiànzài shì jiǔ diǎn wǔshí.', 'You’ve just missed G21 to Shanghai at 09:30. It’s now 09:50.'),
        l('📍', '今天一定要到上海。', 'Jīntiān yídìng yào dào Shànghǎi.', 'You must get to Shanghai today.'),
        l('💺', '你不想站四个多小时。', 'Nǐ bù xiǎng zhàn sì gè duō xiǎoshí.', 'You don’t want to stand for four-plus hours.'),
      ],
      console: [
        l('🪟', '开车以后当天还能改签，要去人工窗口办。', 'Kāichē yǐhòu dàngtiān hái néng gǎiqiān, yào qù réngōng chuāngkǒu bàn.', 'After departure he can still change it the same day — at a staffed ticket window.'),
        l('🚅', '今天最早的是11:05的G25次，只有无座。', 'Jīntiān zuì zǎo de shì shíyī diǎn líng wǔ de G èr wǔ cì, zhǐyǒu wúzuò.', 'Earliest today: G25 at 11:05, standing only.'),
        l('💺', '下一趟是13:00的G27次，二等座还有。', 'Xià yí tàng shì shísān diǎn de G èr qī cì, èrděngzuò hái yǒu.', 'Next: G27 at 13:00, second-class seats available.'),
      ],
      fields: [
        choice('missed', 'b', w('他没赶上哪趟车？', 'Tā méi gǎnshàng nǎ tàng chē?', 'Which train did he miss?'), [
          o('g21', 'G21次', 'G èr yāo cì', 'G21'),
          o('g12', 'G12次', 'G yāo èr cì', 'G12'),
          o('g25', 'G25次', 'G èr wǔ cì', 'G25'),
          o('g27', 'G27次', 'G èr qī cì', 'G27'),
        ], 'g21'),
        choice('seat', 'b', w('他能接受无座吗？', 'Tā néng jiēshòu wúzuò ma?', 'Will he take a standing ticket?'), [
          o('seat', '一定要有座位', 'yídìng yào yǒu zuòwèi', 'no — he needs a seat'),
          o('standing', '无座也行', 'wúzuò yě xíng', 'yes, standing is fine'),
          o('first', '只要一等座', 'zhǐ yào yīděngzuò', 'first class only'),
        ], 'seat'),
        choice('where', 'a', w('去哪儿改签？', 'Qù nǎr gǎiqiān?', 'Where do you change the ticket?'), [
          o('window', '人工窗口', 'réngōng chuāngkǒu', 'a staffed ticket window'),
          o('machine', '自动售票机', 'zìdòng shòupiàojī', 'a ticket machine'),
          o('phone', '在手机上', 'zài shǒujī shang', 'on your phone'),
          o('train', '上车以后', 'shàng chē yǐhòu', 'on the train'),
        ], 'window'),
        choice('new_train', 'a', w('你改到哪趟车？', 'Nǐ gǎi dào nǎ tàng chē?', 'Which train are you changing to?'), [
          o('g27', 'G27次', 'G èr qī cì', 'G27'),
          o('g25', 'G25次', 'G èr wǔ cì', 'G25'),
          o('g72', 'G72次', 'G qī èr cì', 'G72'),
          o('g21', 'G21次', 'G èr yāo cì', 'G21'),
        ], 'g27'),
        time('dep', 'a', w('新的车几点开？', 'Xīn de chē jǐ diǎn kāi?', 'What time does the new train leave?'), '13:00'),
      ],
    },
    {
      id: 'r4',
      title: w('几点停止检票？', 'Jǐ diǎn tíngzhǐ jiǎnpiào?', 'When does boarding close?'),
      card: [
        l('🎫', '你的车14:20开，在B3检票口。', 'Nǐ de chē shísì diǎn èrshí kāi, zài B sān jiǎnpiàokǒu.', 'Your train leaves at 14:20 from gate B3.'),
        l('🛂', '你用外国护照。', 'Nǐ yòng wàiguó hùzhào.', 'You’re travelling on a foreign passport.'),
        l('❓', '问问外国人在哪儿检票、开车前多久停止检票、安检要排多久。', 'Wènwen wàiguórén zài nǎr jiǎnpiào, kāichē qián duōjiǔ tíngzhǐ jiǎnpiào, ānjiǎn yào pái duōjiǔ.', 'Ask where foreigners go through the gate, how long before departure boarding closes, and how long the security queue is.'),
      ],
      console: [
        l('🛂', '外国护照走人工通道，在检票口的最右边。', 'Wàiguó hùzhào zǒu réngōng tōngdào, zài jiǎnpiàokǒu de zuì yòubian.', 'Foreign passports: the staffed lane, at the far right of the gate.'),
        l('⏰', '开车前五分钟停止检票。', 'Kāichē qián wǔ fēnzhōng tíngzhǐ jiǎnpiào.', 'Boarding closes 5 minutes before departure.'),
        l('👥', '现在安检人多，要排二十分钟左右。', 'Xiànzài ānjiǎn rén duō, yào pái èrshí fēnzhōng zuǒyòu.', 'Security is busy right now — about a 20-minute queue.'),
      ],
      fields: [
        time('dep', 'b', w('他的车几点开？', 'Tā de chē jǐ diǎn kāi?', 'What time does his train leave?'), '14:20'),
        choice('id', 'b', w('他用什么证件？', 'Tā yòng shénme zhèngjiàn?', 'What ID is he using?'), [
          o('passport', '外国护照', 'wàiguó hùzhào', 'a foreign passport'),
          o('idcard', '中国身份证', 'Zhōngguó shēnfènzhèng', 'a Chinese ID card'),
          o('permit', '居留许可', 'jūliú xǔkě', 'a residence permit'),
        ], 'passport'),
        choice('lane', 'a', w('人工通道在哪儿？', 'Réngōng tōngdào zài nǎr?', 'Where’s the staffed lane?'), [
          o('right', '检票口最右边', 'jiǎnpiàokǒu zuì yòubian', 'at the far right of the gate'),
          o('left', '检票口最左边', 'jiǎnpiàokǒu zuì zuǒbian', 'at the far left of the gate'),
          o('middle', '检票口中间', 'jiǎnpiàokǒu zhōngjiān', 'in the middle of the gate'),
          o('upstairs', '楼上', 'lóu shang', 'upstairs'),
        ], 'right'),
        num('closes', 'a', w('开车前几分钟停止检票？', 'Kāichē qián jǐ fēnzhōng tíngzhǐ jiǎnpiào?', 'How many minutes before departure does boarding close?'), '5', MINUTES),
        num('queue', 'a', w('安检要排多久？', 'Ānjiǎn yào pái duōjiǔ?', 'How long is the security queue?'), '20', MINUTES),
      ],
    },
    {
      id: 'r5',
      title: w('有人坐了我的座位', 'Yǒu rén zuò le wǒ de zuòwèi', 'Someone’s in my seat'),
      card: [
        l('🚅', '你在车上。你的票是8车3C。', 'Nǐ zài chē shang. Nǐ de piào shì bā chē sān C.', 'You’re on the train. Your ticket: carriage 8, seat 3C.'),
        l('😕', '有人坐在你的座位上。', 'Yǒu rén zuò zài nǐ de zuòwèi shang.', 'Someone is sitting in your seat.'),
        l('❓', '找乘务员帮忙，再问问几点到南京南、餐车在几号车厢。', 'Zhǎo chéngwùyuán bāngmáng, zài wènwen jǐ diǎn dào Nánjīng Nán, cānchē zài jǐ hào chēxiāng.', 'Get the train attendant to help, then ask when you reach Nanjing South and which carriage the dining car is.'),
      ],
      console: [
        l('🎫', '你现在是车上的乘务员。', 'Nǐ xiànzài shì chē shang de chéngwùyuán.', 'You’re the train attendant now.'),
        l('🔎', '坐在他座位上的那位乘客拿的是9车的票，座位号一样，他走错车厢了。', 'Zuò zài tā zuòwèi shang de nà wèi chéngkè ná de shì jiǔ chē de piào, zuòwèi hào yíyàng, tā zǒu cuò chēxiāng le.', 'The man in his seat has a ticket for carriage 9, same seat number — he’s in the wrong carriage.'),
        l('⏰', '到南京南是16:42。', 'Dào Nánjīng Nán shì shíliù diǎn sìshí\'èr.', 'Arrival at Nanjing South: 16:42.'),
        l('🍱', '餐车在5号车厢。', 'Cānchē zài wǔ hào chēxiāng.', 'The dining car is carriage 5.'),
      ],
      fields: [
        num('carriage', 'b', w('他的票是几号车厢？', 'Tā de piào shì jǐ hào chēxiāng?', 'Which carriage is his ticket for?'), '8', CARRIAGE),
        choice('seat', 'b', w('他的座位号是多少？', 'Tā de zuòwèi hào shì duōshao?', 'What’s his seat number?'), [
          o('s3c', '3C', 'sān C', '3C'),
          o('s3d', '3D', 'sān D', '3D'),
          o('s8c', '8C', 'bā C', '8C'),
          o('s13c', '13C', 'shísān C', '13C'),
        ], 's3c'),
        num('other', 'a', w('那位乘客应该去几号车厢？', 'Nà wèi chéngkè yīnggāi qù jǐ hào chēxiāng?', 'Which carriage should the other man be in?'), '9', CARRIAGE),
        time('arr', 'a', w('几点到南京南？', 'Jǐ diǎn dào Nánjīng Nán?', 'What time do you reach Nanjing South?'), '16:42'),
        num('dining', 'a', w('餐车在几号车厢？', 'Cānchē zài jǐ hào chēxiāng?', 'Which carriage is the dining car?'), '5', CARRIAGE),
      ],
    },
  ],
};

// =====================================================================================
// Step 8 · 🎟 景点买票 — tickets, concessions, opening hours, audio guides
// =====================================================================================

const SIGHTS: ScenarioSpec = {
  id: 'sc-travel-sights',
  kind: 'scenario',
  emoji: '📸',
  category: 'travel',
  travel_step: 8,
  title: 'Tickets at a sight',
  title_zh: '景点买票',
  level: 'elementary',
  topic: 'Buying tickets at a sight: prices, discounts and opening hours',
  summary: 'At the ticket office of a famous sight: say who’s in your group — the staff know the prices, the discounts and the opening hours, and you note what you pay and when to go in.',
  role_names: { a: 'Visitor', b: 'Ticket office' },
  tutor_role: 'b',
  roles: { a: w('游客', 'yóukè', 'Visitor'), b: w('售票处', 'shòupiàochù', 'Ticket office') },
  setup: {
    a: w('你在一个有名的景点买票。告诉工作人员你们有谁，再记下票价和时间。', 'Nǐ zài yí gè yǒumíng de jǐngdiǎn mǎi piào. Gàosu gōngzuò rényuán nǐmen yǒu shéi, zài jìxià piàojià hé shíjiān.', 'You’re buying tickets at a famous sight. Tell the staff who’s in your group, then note the prices and times.'),
    b: w('你在景点的售票处工作。问清楚有几个人，有没有学生、老人和小孩，再告诉他票价和开放时间。', 'Nǐ zài jǐngdiǎn de shòupiàochù gōngzuò. Wèn qīngchu yǒu jǐ gè rén, yǒu méiyǒu xuésheng, lǎorén hé xiǎohái, zài gàosu tā piàojià hé kāifàng shíjiān.', 'You work in the ticket office. Find out how many there are and whether there are students, seniors or children, then give the prices and opening hours.'),
  },
  phrases: {
    a: [
      w('有学生票吗？能帮我们拍张照吗？', 'Yǒu xuéshengpiào ma? Néng bāng wǒmen pāi zhāng zhào ma?', 'Are there student tickets? Could you take a photo of us?'),
      w('门票多少钱一张？', 'Ménpiào duōshao qián yì zhāng?', 'How much is a ticket?'),
      w('几点关门？', 'Jǐ diǎn guānmén?', 'What time do you close?'),
      w('最晚几点能进去？', 'Zuì wǎn jǐ diǎn néng jìnqu?', 'What’s the latest we can go in?'),
      w('小孩要买票吗？', 'Xiǎohái yào mǎi piào ma?', 'Do children need a ticket?'),
      w('我要四张成人票。', 'Wǒ yào sì zhāng chéngrén piào.', 'Four adult tickets, please.'),
      w('这儿可以拍照吗？', 'Zhèr kěyǐ pāizhào ma?', 'Can we take photos here?'),
    ],
    b: [
      w('你们几个人？', 'Nǐmen jǐ gè rén?', 'How many of you?'),
      w('有学生证吗？', 'Yǒu xuéshengzhèng ma?', 'Do you have a student card?'),
      w('小孩多高？', 'Xiǎohái duō gāo?', 'How tall is the child?'),
      w('老人和学生有优惠。', 'Lǎorén hé xuésheng yǒu yōuhuì.', 'There are discounts for seniors and students.'),
      w('扫码或者现金都可以。', 'Sǎo mǎ huòzhě xiànjīn dōu kěyǐ.', 'You can scan to pay or use cash.'),
      w('祝你们玩得开心！', 'Zhù nǐmen wán de kāixīn!', 'Enjoy your visit!'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('学生证的照片', 'Xuéshengzhèng de zhàopiàn', 'A photo of a student card'),
      card: [
        l('👥', '买三张票：你的两个朋友是大人，你是学生。', 'Mǎi sān zhāng piào: nǐ de liǎng gè péngyou shì dàrén, nǐ shì xuésheng.', 'Buy 3 tickets: two adult friends, and you — a student.'),
        l('📱', '你的学生证忘在酒店了，手机里只有照片。', 'Nǐ de xuéshengzhèng wàng zài jiǔdiàn le, shǒujī li zhǐyǒu zhàopiàn.', 'Your student card is at the hotel; you’ve only got a photo of it on your phone.'),
        l('❓', '问问票价，最晚几点能进去。', 'Wènwen piàojià, zuì wǎn jǐ diǎn néng jìnqu.', 'Ask the prices and the latest time you can go in.'),
      ],
      console: [
        l('🎫', '天坛门票：大人34块，学生半价17块。', 'Tiāntán ménpiào: dàrén sānshísì kuài, xuésheng bànjià shíqī kuài.', 'Temple of Heaven: adults ¥34, students half price at ¥17.'),
        l('🪪', '学生票要看学生证原件，手机里的照片不行。', 'Xuéshengpiào yào kàn xuéshengzhèng yuánjiàn, shǒujī li de zhàopiàn bù xíng.', 'Student tickets need the actual card — a photo on a phone won’t do.'),
        l('⏰', '早上八点开门，下午五点半关门，四点半停止入场。', 'Zǎoshang bā diǎn kāimén, xiàwǔ wǔ diǎn bàn guānmén, sì diǎn bàn tíngzhǐ rùchǎng.', 'Opens 8 am, closes 5:30 pm; last entry 4:30 pm.'),
      ],
      fields: [
        num('adults', 'b', w('几个大人？', 'Jǐ gè dàrén?', 'How many adults?'), '2', PEOPLE),
        choice('card', 'b', w('他的学生证呢？', 'Tā de xuéshengzhèng ne?', 'What about his student card?'), [
          o('photo', '只有手机里的照片', 'zhǐyǒu shǒujī li de zhàopiàn', 'only a photo on his phone'),
          o('card', '带了学生证', 'dài le xuéshengzhèng', 'he has it with him'),
          o('none', '没有学生证', 'méiyǒu xuéshengzhèng', 'he has no student card'),
          o('expired', '学生证过期了', 'xuéshengzhèng guòqī le', 'it has expired'),
        ], 'photo'),
        num('my_price', 'a', w('你自己的票多少钱？', 'Nǐ zìjǐ de piào duōshao qián?', 'How much is your own ticket?'), '34', YUAN),
        time('last', 'a', w('最晚几点能进去？', 'Zuì wǎn jǐ diǎn néng jìnqu?', 'What’s the latest you can go in?'), '16:30'),
      ],
    },
    {
      id: 'r2',
      title: w('老人和小孩', 'Lǎorén hé xiǎohái', 'Grandma and a little one'),
      card: [
        l('👪', '你和妈妈、儿子一起去看兵马俑。', 'Nǐ hé māma, érzi yìqǐ qù kàn Bīngmǎyǒng.', 'You’re visiting the Terracotta Warriors with your mum and your son.'),
        l('👵', '妈妈六十六岁。', 'Māma liùshíliù suì.', 'Your mum is 66.'),
        l('🧒', '儿子一米一。', 'Érzi yì mǐ yī.', 'Your son is 1.1 m tall.'),
        l('❓', '问问一共多少钱。', 'Wènwen yígòng duōshao qián.', 'Ask how much it is altogether.'),
      ],
      console: [
        l('🎫', '兵马俑门票：成人120块。', 'Bīngmǎyǒng ménpiào: chéngrén yìbǎi èrshí kuài.', 'Terracotta Warriors: adults ¥120.'),
        l('👵', '六十岁以上的老人半价，60块。', 'Liùshí suì yǐshàng de lǎorén bànjià, liùshí kuài.', 'Over-60s: half price, ¥60.'),
        l('🧒', '一米二以下的儿童免票，一米二到一米五买半价票。', 'Yì mǐ èr yǐxià de értóng miǎnpiào, yì mǐ èr dào yì mǐ wǔ mǎi bànjià piào.', 'Children under 1.2 m go free; from 1.2 m to 1.5 m they pay half.'),
        l('🎧', '要讲解员的话，一次150块。', 'Yào jiǎngjiěyuán dehuà, yí cì yìbǎi wǔshí kuài.', 'A human guide is ¥150 a tour, if wanted.'),
      ],
      fields: [
        num('mum_age', 'b', w('他妈妈多大？', 'Tā māma duō dà?', 'How old is his mum?'), '66', w('岁', 'suì', 'years old')),
        num('son_height', 'b', w('他儿子多高？', 'Tā érzi duō gāo?', 'How tall is his son?'), '1.1', w('米', 'mǐ', 'metres')),
        choice('son_ticket', 'a', w('儿子的票呢？', 'Érzi de piào ne?', 'What about your son’s ticket?'), [
          o('free', '免票', 'miǎnpiào', 'free'),
          o('half', '半价', 'bànjià', 'half price'),
          o('full', '全价', 'quánjià', 'full price'),
        ], 'free'),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '180', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('星期一闭馆', 'Xīngqīyī bìguǎn', 'Closed on Mondays'),
      card: [
        l('🏺', '你们三个人想星期一上午去省博物馆。', 'Nǐmen sān gè rén xiǎng xīngqīyī shàngwǔ qù Shěng Bówùguǎn.', 'The three of you want to visit the Provincial Museum on Monday morning.'),
        l('❓', '问问门票和开放时间。', 'Wènwen ménpiào hé kāifàng shíjiān.', 'Ask about tickets and opening hours.'),
      ],
      console: [
        l('🚫', '博物馆每个星期一闭馆。', 'Bówùguǎn měi gè xīngqīyī bìguǎn.', 'The museum is closed every Monday.'),
        l('🎫', '门票免费，但是要提前一天在网上预约。', 'Ménpiào miǎnfèi, dànshì yào tíqián yì tiān zài wǎngshang yùyuē.', 'Entry is free, but you must book online a day ahead.'),
        l('⏰', '星期二到星期日，早上九点开门，下午五点关门。', 'Xīngqī\'èr dào xīngqīrì, zǎoshang jiǔ diǎn kāimén, xiàwǔ wǔ diǎn guānmén.', 'Tuesday to Sunday: 9 am to 5 pm.'),
      ],
      fields: [
        choice('day', 'b', w('他们想哪天去？', 'Tāmen xiǎng nǎ tiān qù?', 'Which day do they want to go?'), [
          o('mon', '星期一', 'xīngqīyī', 'Monday'),
          o('tue', '星期二', 'xīngqī\'èr', 'Tuesday'),
          o('sat', '星期六', 'xīngqīliù', 'Saturday'),
          o('sun', '星期天', 'xīngqītiān', 'Sunday'),
        ], 'mon'),
        num('people', 'b', w('他们几个人？', 'Tāmen jǐ gè rén?', 'How many of them?'), '3', PEOPLE),
        choice('tickets', 'a', w('门票怎么样？', 'Ménpiào zěnmeyàng?', 'What about tickets?'), [
          o('free_book', '免费，要提前一天网上预约', 'miǎnfèi, yào tíqián yì tiān wǎngshang yùyuē', 'free, but book online a day ahead'),
          o('free', '免费，直接进', 'miǎnfèi, zhíjiē jìn', 'free, just walk in'),
          o('paid', '三十块一张', 'sānshí kuài yì zhāng', '¥30 each'),
          o('paid_book', '三十块，要网上预约', 'sānshí kuài, yào wǎngshang yùyuē', '¥30, book online'),
        ], 'free_book'),
        time('opens', 'a', w('几点开门？', 'Jǐ diǎn kāimén?', 'What time does it open?'), '09:00'),
        time('closes', 'a', w('几点关门？', 'Jǐ diǎn guānmén?', 'What time does it close?'), '17:00'),
      ],
    },
    {
      id: 'r4',
      title: w('语音导览', 'Yǔyīn dǎolǎn', 'Audio guides'),
      card: [
        l('🛕', '你和朋友在西安的大雁塔。', "Nǐ hé péngyou zài Xī'ān de Dàyàn Tǎ.", 'You and a friend are at the Big Wild Goose Pagoda in Xi’an.'),
        l('🎧', '租两个英文的语音导览。', 'Zū liǎng gè Yīngwén de yǔyīn dǎolǎn.', 'Rent 2 audio guides in English.'),
        l('📸', '问问哪儿不能拍照。', 'Wènwen nǎr bù néng pāizhào.', 'Ask where you can’t take photos.'),
      ],
      console: [
        l('🎧', '语音导览二十块一个，押金每个一百，还的时候退。', 'Yǔyīn dǎolǎn èrshí kuài yí gè, yājīn měi gè yìbǎi, huán de shíhou tuì.', 'Audio guides: ¥20 each, plus a ¥100 deposit each, refunded when you return them.'),
        l('🌐', '有中文、英文、日语和韩语的。', 'Yǒu Zhōngwén, Yīngwén, Rìyǔ hé Hányǔ de.', 'Available in Chinese, English, Japanese and Korean.'),
        l('📵', '塔里面不能拍照，外面随便拍。', 'Tǎ lǐmiàn bù néng pāizhào, wàimiàn suíbiàn pāi.', 'No photos inside the pagoda; outside is fine.'),
      ],
      fields: [
        choice('language', 'b', w('他要什么语言的？', 'Tā yào shénme yǔyán de?', 'Which language does he want?'), [
          o('en', '英文', 'Yīngwén', 'English'),
          o('ja', '日语', 'Rìyǔ', 'Japanese'),
          o('ko', '韩语', 'Hányǔ', 'Korean'),
          o('fr', '法语', 'Fǎyǔ', 'French'),
        ], 'en'),
        num('count', 'b', w('他要几个？', 'Tā yào jǐ gè?', 'How many does he want?'), '2', w('个', 'gè', 'guides')),
        num('price', 'a', w('一个多少钱？', 'Yí gè duōshao qián?', 'How much is one?'), '20', YUAN),
        num('deposit', 'a', w('押金每个多少？', 'Yājīn měi gè duōshao?', 'How much is the deposit for each?'), '100', YUAN),
        choice('no_photos', 'a', w('哪儿不能拍照？', 'Nǎr bù néng pāizhào?', 'Where can’t you take photos?'), [
          o('inside', '塔里面', 'tǎ lǐmiàn', 'inside the pagoda'),
          o('garden', '花园里', 'huāyuán li', 'in the garden'),
          o('square', '广场上', 'guǎngchǎng shang', 'on the square'),
          o('everywhere', '哪儿都不能拍', 'nǎr dōu bù néng pāi', 'anywhere at all'),
        ], 'inside'),
      ],
    },
    {
      id: 'r5',
      title: w('联票还是单买？', 'Liánpiào háishi dān mǎi?', 'Combined ticket or single tickets?'),
      card: [
        l('🏯', '这个景区有寺庙、园林和塔。你只想看寺庙和园林。', 'Zhège jǐngqū yǒu sìmiào, yuánlín hé tǎ. Nǐ zhǐ xiǎng kàn sìmiào hé yuánlín.', 'This site has a temple, a garden and a tower. You only want the temple and the garden.'),
        l('💰', '买最便宜的票，只买你一个人的。', 'Mǎi zuì piányi de piào, zhǐ mǎi nǐ yí gè rén de.', 'Buy the cheapest tickets — just for you.'),
        l('⏰', '现在是下午一点。', 'Xiànzài shì xiàwǔ yì diǎn.', 'It’s 1 pm now.'),
      ],
      console: [
        l('🎫', '单买：寺庙40块，园林30块，塔50块。', 'Dān mǎi: sìmiào sìshí kuài, yuánlín sānshí kuài, tǎ wǔshí kuài.', 'Single tickets: temple ¥40, garden ¥30, tower ¥50.'),
        l('🎫', '联票：三个地方都能去，100块。', 'Liánpiào: sān gè dìfang dōu néng qù, yìbǎi kuài.', 'Combined ticket for all three: ¥100.'),
        l('🔧', '园林今天下午两点关门，要维修。', 'Yuánlín jīntiān xiàwǔ liǎng diǎn guānmén, yào wéixiū.', 'The garden closes at 2 pm today for repairs.'),
        l('👉', '要去园林的话，先去园林，再去寺庙。', 'Yào qù yuánlín dehuà, xiān qù yuánlín, zài qù sìmiào.', 'If he wants the garden, he should do it first, then the temple.'),
      ],
      fields: [
        multi('places', 'b', w('他想看哪些地方？', 'Tā xiǎng kàn nǎxiē dìfang?', 'Which places does he want to see?'), [
          o('temple', '寺庙', 'sìmiào', 'the temple'),
          o('garden', '园林', 'yuánlín', 'the garden'),
          o('tower', '塔', 'tǎ', 'the tower'),
          o('museum', '博物馆', 'bówùguǎn', 'the museum'),
        ], ['temple', 'garden']),
        num('total', 'a', w('你一共付多少钱？', 'Nǐ yígòng fù duōshao qián?', 'How much do you pay in total?'), '70', YUAN),
        time('garden_close', 'a', w('园林今天几点关门？', 'Yuánlín jīntiān jǐ diǎn guānmén?', 'What time does the garden close today?'), '14:00'),
        choice('first', 'a', w('先去哪儿？', 'Xiān qù nǎr?', 'Where do you go first?'), [
          o('garden', '园林', 'yuánlín', 'the garden'),
          o('temple', '寺庙', 'sìmiào', 'the temple'),
          o('tower', '塔', 'tǎ', 'the tower'),
        ], 'garden'),
      ],
    },
  ],
};

// =====================================================================================
// Step 9 · 🏯 听导游讲历史 — a tour guide: dates, dynasties and why it’s famous
// =====================================================================================

const GROUP_SIZE = w('他们一共几个人？', 'Tāmen yígòng jǐ gè rén?', 'How many are in his group?');

const COUNTRIES = {
  uk: o('uk', '英国', 'Yīngguó', 'the UK'),
  us: o('us', '美国', 'Měiguó', 'the USA'),
  canada: o('canada', '加拿大', 'Jiānádà', 'Canada'),
  australia: o('australia', '澳大利亚', 'Àodàlìyà', 'Australia'),
  germany: o('germany', '德国', 'Déguó', 'Germany'),
  ireland: o('ireland', '爱尔兰', 'Ài\'ěrlán', 'Ireland'),
  nz: o('nz', '新西兰', 'Xīnxīlán', 'New Zealand'),
};

const GUIDE: ScenarioSpec = {
  id: 'sc-travel-guide',
  kind: 'scenario',
  emoji: '🏯',
  category: 'travel',
  travel_step: 9,
  title: 'Ask the tour guide',
  title_zh: '听导游讲历史',
  level: 'intermediate',
  topic: 'History at famous sights: years, dynasties and why they’re famous',
  summary: 'On a guided tour: tell the guide about your group, then ask about the place — she has the facts (the year, the dynasty, how big, why it’s famous) and you note them.',
  role_names: { a: 'Tourist', b: 'Tour guide' },
  tutor_role: 'b',
  roles: { a: w('游客', 'yóukè', 'Tourist'), b: w('导游', 'dǎoyóu', 'Tour guide') },
  setup: {
    a: w('你在跟导游参观一个有名的地方。先告诉导游你们的情况，再问历史问题，记下答案。', 'Nǐ zài gēn dǎoyóu cānguān yí gè yǒumíng de dìfang. Xiān gàosu dǎoyóu nǐmen de qíngkuàng, zài wèn lìshǐ wèntí, jìxià dá\'àn.', 'You’re on a guided tour of a famous place. Tell the guide about your group, then ask your history questions and note the answers.'),
    b: w('你是导游。先问问游客的情况，再回答他的问题。答案都在你的讲解卡上。', 'Nǐ shì dǎoyóu. Xiān wènwen yóukè de qíngkuàng, zài huídá tā de wèntí. Dá\'àn dōu zài nǐ de jiǎngjiěkǎ shang.', 'You’re the guide. Ask about his group first, then answer his questions — the facts are on your notes.'),
  },
  phrases: {
    a: [
      w('这座寺庙是什么时候建的？', 'Zhè zuò sìmiào shì shénme shíhou jiàn de?', 'When was this temple built?'),
      w('是哪个朝代的？', 'Shì nǎge cháodài de?', 'Which dynasty is it from?'),
      w('一共有多长？', 'Yígòng yǒu duō cháng?', 'How long is it altogether?'),
      w('为什么这么有名？', 'Wèi shénme zhème yǒumíng?', 'Why is it so famous?'),
      w('是谁建的？', 'Shì shéi jiàn de?', 'Who built it?'),
      w('有多高？', 'Yǒu duō gāo?', 'How tall is it?'),
      w('我们几点在哪儿集合？', 'Wǒmen jǐ diǎn zài nǎr jíhé?', 'What time and where do we meet up?'),
    ],
    b: [
      w('大家好，我是今天的导游。', 'Dàjiā hǎo, wǒ shì jīntiān de dǎoyóu.', 'Hello everyone, I’m your guide today.'),
      w('你们从哪儿来？', 'Nǐmen cóng nǎr lái?', 'Where are you from?'),
      w('你们有多长时间？', 'Nǐmen yǒu duō cháng shíjiān?', 'How much time do you have?'),
      w('这个问题问得好。', 'Zhège wèntí wèn de hǎo.', 'Good question.'),
      w('大家跟着我走，别走散了。', 'Dàjiā gēnzhe wǒ zǒu, bié zǒu sàn le.', 'Follow me, everyone — stay together.'),
      w('还有什么问题吗？', 'Hái yǒu shénme wèntí ma?', 'Any more questions?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('故宫', 'Gùgōng', 'The Forbidden City'),
      card: [
        l('👥', '你和三个朋友在故宫，一共四个人。', 'Nǐ hé sān gè péngyou zài Gùgōng, yígòng sì gè rén.', 'You and 3 friends are at the Forbidden City — 4 of you.'),
        l('⏰', '你们下午三点要走。', 'Nǐmen xiàwǔ sān diǎn yào zǒu.', 'You have to leave at 3 pm.'),
        l('❓', '问问：故宫哪年建成的？哪个朝代？住过多少个皇帝？', 'Wènwen: Gùgōng nǎ nián jiànchéng de? Nǎge cháodài? Zhù guo duōshao gè huángdì?', 'Ask: when was it finished, in which dynasty, and how many emperors lived here?'),
      ],
      console: [
        l('🏯', '故宫是明朝永乐皇帝修建的，1420年建成。', 'Gùgōng shì Míngcháo Yǒnglè huángdì xiūjiàn de, yī sì èr líng nián jiànchéng.', 'Built under the Yongle Emperor of the Ming dynasty, finished in 1420.'),
        l('👑', '明朝和清朝一共有24个皇帝在这儿住过。', 'Míngcháo hé Qīngcháo yígòng yǒu èrshísì gè huángdì zài zhèr zhù guo.', 'In all, 24 Ming and Qing emperors lived here.'),
        l('🚪', '传说有九千九百九十九间半房，其实是八千七百多间。', 'Chuánshuō yǒu jiǔqiān jiǔbǎi jiǔshíjiǔ jiān bàn fáng, qíshí shì bāqiān qībǎi duō jiān.', 'Legend says 9,999 and a half rooms; really it’s just over 8,700.'),
        l('🎨', '1925年成了博物馆。', 'Yī jiǔ èr wǔ nián chéng le bówùguǎn.', 'It became a museum in 1925.'),
      ],
      fields: [
        num('group', 'b', GROUP_SIZE, '4', PEOPLE),
        time('leave', 'b', w('他们几点要走？', 'Tāmen jǐ diǎn yào zǒu?', 'What time do they have to leave?'), '15:00'),
        num('year', 'a', w('故宫哪年建成的？', 'Gùgōng nǎ nián jiànchéng de?', 'When was it finished?'), '1420', YEAR),
        choice('dynasty', 'a', w('哪个朝代？', 'Nǎge cháodài?', 'Which dynasty?'), DYNASTIES, 'ming'),
        num('emperors', 'a', w('一共住过多少个皇帝？', 'Yígòng zhù guo duōshao gè huángdì?', 'How many emperors lived here?'), '24', w('个皇帝', 'gè huángdì', 'emperors')),
      ],
    },
    {
      id: 'r2',
      title: w('八达岭长城', 'Bādálǐng Chángchéng', 'The Great Wall at Badaling'),
      card: [
        l('🧱', '你一个人在八达岭长城。', 'Nǐ yí gè rén zài Bādálǐng Chángchéng.', 'You’re at Badaling on the Great Wall, on your own.'),
        l('🍁', '你是加拿大人。', 'Nǐ shì Jiānádàrén.', 'You’re Canadian.'),
        l('❓', '问问：这段长城是哪个朝代修的？谁把长城连起来的？一共多长？在太空上真的能看见吗？', 'Wènwen: zhè duàn Chángchéng shì nǎge cháodài xiū de? Shéi bǎ Chángchéng lián qǐlai de? Yígòng duō cháng? Zài tàikōng shang zhēn de néng kànjiàn ma?', 'Ask: which dynasty built this part? Who joined the walls up? How long is it? Can you really see it from space?'),
      ],
      console: [
        l('🧱', '八达岭这一段是明朝修的。', 'Bādálǐng zhè yí duàn shì Míngcháo xiū de.', 'The Badaling section was built in the Ming dynasty.'),
        l('📜', '最早的长城是春秋战国的时候修的，秦始皇把它们连了起来。', 'Zuì zǎo de Chángchéng shì Chūnqiū Zhànguó de shíhou xiū de, Qín Shǐhuáng bǎ tāmen lián le qǐlai.', 'The first walls went up in the Spring and Autumn and Warring States periods; Qin Shi Huang joined them up.'),
        l('📏', '各个朝代的长城加起来有两万多公里。', 'Gè gè cháodài de Chángchéng jiā qǐlai yǒu liǎngwàn duō gōnglǐ.', 'The walls of every dynasty add up to over 20,000 km.'),
        l('🚀', '在太空上用眼睛是看不见长城的，这是个误会。', 'Zài tàikōng shang yòng yǎnjing shì kàn bu jiàn Chángchéng de, zhè shì gè wùhuì.', 'You can’t see it from space with the naked eye — that’s a myth.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Where is he from?'), [COUNTRIES.canada, COUNTRIES.uk, COUNTRIES.australia, COUNTRIES.us, COUNTRIES.germany], 'canada'),
        choice('dynasty', 'a', w('这段长城是哪个朝代修的？', 'Zhè duàn Chángchéng shì nǎge cháodài xiū de?', 'Which dynasty built this part?'), DYNASTIES, 'ming'),
        choice('joined', 'a', w('谁把长城连起来的？', 'Shéi bǎ Chángchéng lián qǐlai de?', 'Who joined the walls up?'), [
          o('qinshihuang', '秦始皇', 'Qín Shǐhuáng', 'Qin Shi Huang'),
          o('yongle', '永乐皇帝', 'Yǒnglè huángdì', 'the Yongle Emperor'),
          o('qianlong', '乾隆皇帝', 'Qiánlóng huángdì', 'the Qianlong Emperor'),
          o('kangxi', '康熙皇帝', 'Kāngxī huángdì', 'the Kangxi Emperor'),
        ], 'qinshihuang'),
        choice('length', 'a', w('长城一共多长？', 'Chángchéng yígòng duō cháng?', 'How long is the wall altogether?'), [
          o('km2000', '两千多公里', 'liǎngqiān duō gōnglǐ', 'over 2,000 km'),
          o('km6000', '六千多公里', 'liùqiān duō gōnglǐ', 'over 6,000 km'),
          o('km20000', '两万多公里', 'liǎngwàn duō gōnglǐ', 'over 20,000 km'),
          o('km50000', '五万多公里', 'wǔwàn duō gōnglǐ', 'over 50,000 km'),
        ], 'km20000'),
        choice('space', 'a', w('在太空上能看见吗？', 'Zài tàikōng shang néng kànjiàn ma?', 'Can you see it from space?'), [
          o('no', '看不见，这是误会', 'kàn bu jiàn, zhè shì wùhuì', 'no — it’s a myth'),
          o('yes', '能看见', 'néng kànjiàn', 'yes'),
          o('night', '晚上能看见', 'wǎnshang néng kànjiàn', 'only at night'),
          o('moon', '从月亮上都能看见', 'cóng yuèliang shang dōu néng kànjiàn', 'yes, even from the Moon'),
        ], 'no'),
      ],
    },
    {
      id: 'r3',
      title: w('兵马俑', 'Bīngmǎyǒng', 'The Terracotta Warriors'),
      card: [
        l('👪', '你和爸爸妈妈在兵马俑，一共三个人。', 'Nǐ hé bàba māma zài Bīngmǎyǒng, yígòng sān gè rén.', 'You and your parents are at the Terracotta Warriors — 3 of you.'),
        l('🥱', '你爸妈有点儿累，时间不多。', 'Nǐ bà mā yǒudiǎnr lèi, shíjiān bù duō.', 'Your parents are tired, so you don’t have long.'),
        l('❓', '问问：兵马俑是哪年发现的？谁发现的？一共有多少个？时间少的话先看哪个坑？', 'Wènwen: Bīngmǎyǒng shì nǎ nián fāxiàn de? Shéi fāxiàn de? Yígòng yǒu duōshao gè? Shíjiān shǎo dehuà xiān kàn nǎge kēng?', 'Ask: when were they found, who found them, how many are there, and which pit to see first when you’re short of time?'),
      ],
      console: [
        l('🏺', '兵马俑是1974年发现的。', 'Bīngmǎyǒng shì yī jiǔ qī sì nián fāxiàn de.', 'The warriors were found in 1974.'),
        l('🌾', '是几个农民打井的时候发现的。', 'Shì jǐ gè nóngmín dǎ jǐng de shíhou fāxiàn de.', 'Some farmers found them while digging a well.'),
        l('👑', '是秦始皇的，两千两百多年以前做的。', 'Shì Qín Shǐhuáng de, liǎngqiān liǎngbǎi duō nián yǐqián zuò de.', 'They belong to Qin Shi Huang, made over 2,200 years ago.'),
        l('💂', '一共大概有八千个，每个的脸都不一样。', 'Yígòng dàgài yǒu bāqiān gè, měi gè de liǎn dōu bù yíyàng.', 'About 8,000 in all, and every face is different.'),
        l('📍', '时间少的话，先看一号坑，最大。', 'Shíjiān shǎo dehuà, xiān kàn yī hào kēng, zuì dà.', 'Short of time? See Pit 1 first — it’s the biggest.'),
      ],
      fields: [
        num('group', 'b', GROUP_SIZE, '3', PEOPLE),
        num('year', 'a', w('哪年发现的？', 'Nǎ nián fāxiàn de?', 'When were they found?'), '1974', YEAR),
        choice('who', 'a', w('谁发现的？', 'Shéi fāxiàn de?', 'Who found them?'), [
          o('farmers', '打井的农民', 'dǎ jǐng de nóngmín', 'farmers digging a well'),
          o('archaeologists', '考古学家', 'kǎogǔxuéjiā', 'archaeologists'),
          o('soldiers', '士兵', 'shìbīng', 'soldiers'),
          o('builders', '修路的工人', 'xiū lù de gōngrén', 'road builders'),
        ], 'farmers'),
        num('count', 'a', w('一共大概有多少个？', 'Yígòng dàgài yǒu duōshao gè?', 'About how many are there?'), '8000', w('个', 'gè', 'figures')),
        choice('pit', 'a', w('先看哪个坑？', 'Xiān kàn nǎge kēng?', 'Which pit first?'), [
          o('pit1', '一号坑', 'yī hào kēng', 'Pit 1'),
          o('pit2', '二号坑', 'èr hào kēng', 'Pit 2'),
          o('pit3', '三号坑', 'sān hào kēng', 'Pit 3'),
        ], 'pit1'),
      ],
    },
    {
      id: 'r4',
      title: w('大雁塔', 'Dàyàn Tǎ', 'The Big Wild Goose Pagoda'),
      card: [
        l('🛕', '你一个人在西安的大雁塔。', "Nǐ yí gè rén zài Xī'ān de Dàyàn Tǎ.", 'You’re at the Big Wild Goose Pagoda in Xi’an, on your own.'),
        l('🙏', '你对佛教很感兴趣。', 'Nǐ duì Fójiào hěn gǎn xìngqù.', 'You’re very interested in Buddhism.'),
        l('❓', '问问：塔是哪年建的？哪个朝代？为什么建？有多高？', 'Wènwen: tǎ shì nǎ nián jiàn de? Nǎge cháodài? Wèi shénme jiàn? Yǒu duō gāo?', 'Ask: when was it built, in which dynasty, why, and how tall is it?'),
      ],
      console: [
        l('🛕', '大雁塔是唐朝的时候建的，652年。', 'Dàyàn Tǎ shì Tángcháo de shíhou jiàn de, liù wǔ èr nián.', 'Built in the Tang dynasty, in 652.'),
        l('📜', '是为了放玄奘从印度带回来的佛经。', 'Shì wèile fàng Xuánzàng cóng Yìndù dài huílai de fójīng.', 'To keep the Buddhist scriptures the monk Xuanzang brought back from India.'),
        l('📏', '塔高64.5米，一共七层。', 'Tǎ gāo liùshísì diǎn wǔ mǐ, yígòng qī céng.', 'It’s 64.5 m tall, with seven storeys.'),
        l('⛲', '晚上北广场有音乐喷泉。', 'Wǎnshang běi guǎngchǎng yǒu yīnyuè pēnquán.', 'In the evening there’s a musical fountain on the north square.'),
      ],
      fields: [
        choice('interest', 'b', w('他对什么感兴趣？', 'Tā duì shénme gǎn xìngqù?', 'What is he interested in?'), [
          o('buddhism', '佛教', 'Fójiào', 'Buddhism'),
          o('food', '美食', 'měishí', 'food'),
          o('shopping', '购物', 'gòuwù', 'shopping'),
          o('photos', '摄影', 'shèyǐng', 'photography'),
        ], 'buddhism'),
        num('year', 'a', w('哪年建的？', 'Nǎ nián jiàn de?', 'When was it built?'), '652', YEAR),
        choice('dynasty', 'a', w('哪个朝代？', 'Nǎge cháodài?', 'Which dynasty?'), DYNASTIES, 'tang'),
        choice('why', 'a', w('为什么建这座塔？', 'Wèi shénme jiàn zhè zuò tǎ?', 'Why was it built?'), [
          o('scriptures', '放佛经', 'fàng fójīng', 'to keep Buddhist scriptures'),
          o('tomb', '当皇帝的墓', 'dāng huángdì de mù', 'as an emperor’s tomb'),
          o('watch', '看敌人', 'kàn dírén', 'to watch for enemies'),
          o('gift', '送给皇后', 'sòng gěi huánghòu', 'as a gift for the empress'),
        ], 'scriptures'),
        num('height', 'a', w('塔有多高？', 'Tǎ yǒu duō gāo?', 'How tall is it?'), '64.5', w('米', 'mǐ', 'metres')),
      ],
    },
    {
      id: 'r5',
      title: w('颐和园', 'Yíhéyuán', 'The Summer Palace'),
      card: [
        l('👥', '你们一共六个人在颐和园。', 'Nǐmen yígòng liù gè rén zài Yíhéyuán.', 'There are 6 of you at the Summer Palace.'),
        l('⏳', '你们只有两个小时。', 'Nǐmen zhǐyǒu liǎng gè xiǎoshí.', 'You only have 2 hours.'),
        l('❓', '问问：颐和园是哪年开始建的？后来谁重建的？长廊有多长？', 'Wènwen: Yíhéyuán shì nǎ nián kāishǐ jiàn de? Hòulái shéi chóngjiàn de? Chángláng yǒu duō cháng?', 'Ask: when was it started, who rebuilt it later, and how long is the Long Corridor?'),
      ],
      console: [
        l('🏯', '颐和园是清朝乾隆皇帝的时候开始建的，1750年。', 'Yíhéyuán shì Qīngcháo Qiánlóng huángdì de shíhou kāishǐ jiàn de, yī qī wǔ líng nián.', 'Building started in 1750, under the Qianlong Emperor of the Qing dynasty.'),
        l('🔥', '1860年被英法联军烧了，1888年慈禧太后重建，改名叫颐和园。', 'Yī bā liù líng nián bèi Yīng-Fǎ liánjūn shāo le, yī bā bā bā nián Cíxǐ tàihòu chóngjiàn, gǎi míng jiào Yíhéyuán.', 'Burned by British and French troops in 1860; rebuilt by Empress Dowager Cixi in 1888 and given its present name.'),
        l('🎨', '长廊有728米长，上面有一万四千多幅画。', 'Chángláng yǒu qībǎi èrshíbā mǐ cháng, shàngmiàn yǒu yíwàn sìqiān duō fú huà.', 'The Long Corridor is 728 m long, with over 14,000 paintings.'),
        l('🚤', '时间少的话，可以坐船游昆明湖。', 'Shíjiān shǎo dehuà, kěyǐ zuò chuán yóu Kūnmíng Hú.', 'Short of time? Take a boat across Kunming Lake.'),
      ],
      fields: [
        num('group', 'b', GROUP_SIZE, '6', PEOPLE),
        num('hours', 'b', w('他们有多长时间？', 'Tāmen yǒu duō cháng shíjiān?', 'How much time do they have?'), '2', HOURS),
        num('year', 'a', w('哪年开始建的？', 'Nǎ nián kāishǐ jiàn de?', 'When was it started?'), '1750', YEAR),
        choice('rebuilt', 'a', w('后来谁重建的？', 'Hòulái shéi chóngjiàn de?', 'Who rebuilt it later?'), [
          o('cixi', '慈禧太后', 'Cíxǐ tàihòu', 'Empress Dowager Cixi'),
          o('qianlong', '乾隆皇帝', 'Qiánlóng huángdì', 'the Qianlong Emperor'),
          o('kangxi', '康熙皇帝', 'Kāngxī huángdì', 'the Kangxi Emperor'),
          o('puyi', '溥仪', 'Pǔyí', 'Puyi'),
        ], 'cixi'),
        num('corridor', 'a', w('长廊有多长？', 'Chángláng yǒu duō cháng?', 'How long is the Long Corridor?'), '728', w('米', 'mǐ', 'metres')),
      ],
    },
  ],
};

// =====================================================================================
// Step 10 · 🍢 逛小吃街 — a snack street: what is it, spicy or not, how many
// =====================================================================================

const SNACKS: ScenarioSpec = {
  id: 'sc-travel-snacks',
  kind: 'scenario',
  emoji: '🍢',
  category: 'travel',
  travel_step: 10,
  title: 'Snack street',
  title_zh: '逛小吃街',
  level: 'elementary',
  topic: 'Street food: what it is, how spicy, how much',
  summary: 'On a snack street: point and ask what it is, whether it’s spicy and how much — the stall owner knows, and notes how many you want and how spicy.',
  role_names: { a: 'Tourist', b: 'Stall owner' },
  tutor_role: 'b',
  roles: { a: w('游客', 'yóukè', 'Tourist'), b: w('摊主', 'tānzhǔ', 'Stall owner') },
  setup: {
    a: w('你在逛小吃街。问问这是什么、辣不辣、多少钱，再买你想要的。', 'Nǐ zài guàng xiǎochī jiē. Wènwen zhè shì shénme, là bu là, duōshao qián, zài mǎi nǐ xiǎng yào de.', 'You’re wandering down a snack street. Ask what things are, whether they’re spicy and how much — then buy what you want.'),
    b: w('你在小吃街摆摊。告诉他这是什么、辣不辣、多少钱，再记下他要什么、要几个。', 'Nǐ zài xiǎochī jiē bǎi tān. Gàosu tā zhè shì shénme, là bu là, duōshao qián, zài jìxià tā yào shénme, yào jǐ gè.', 'You run a stall on the snack street. Tell him what it is, how spicy and how much, then note what he wants and how many.'),
  },
  phrases: {
    a: [
      w('这是什么？辣不辣？来一串尝尝。', 'Zhè shì shénme? Là bu là? Lái yí chuàn chángchang.', 'What’s this? Is it spicy? I’ll try one.'),
      w('多少钱一串？', 'Duōshao qián yí chuàn?', 'How much a skewer?'),
      w('能不能不放辣？', 'Néng bu néng bú fàng là?', 'Can you make it without chilli?'),
      w('别太辣。', 'Bié tài là.', 'Not too spicy, please.'),
      w('是甜的还是咸的？', 'Shì tián de háishi xián de?', 'Is it sweet or savoury?'),
      w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'),
      w('我带走。', 'Wǒ dàizǒu.', 'To take away, please.'),
    ],
    b: [
      w('来看看，刚烤好的！', 'Lái kànkan, gāng kǎo hǎo de!', 'Come and have a look — fresh off the grill!'),
      w('要辣的吗？', 'Yào là de ma?', 'Do you want it spicy?'),
      w('要几串？', 'Yào jǐ chuàn?', 'How many skewers?'),
      w('在这儿吃还是带走？', 'Zài zhèr chī háishi dàizǒu?', 'Eat here or take away?'),
      w('这个卖完了。', 'Zhège mài wán le.', 'That one’s sold out.'),
      w('扫这个码付钱。', 'Sǎo zhège mǎ fù qián.', 'Scan this code to pay.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('烤肉串', 'Kǎoròu chuàn', 'Meat skewers'),
      card: [
        l('👉', '你指着烤肉串，问问是什么肉、辣不辣。', 'Nǐ zhǐzhe kǎoròu chuàn, wènwen shì shénme ròu, là bu là.', 'Point at the meat skewers: ask what meat it is and whether it’s spicy.'),
        l('🚫', '你一点儿辣都不能吃。', 'Nǐ yìdiǎnr là dōu bù néng chī.', 'You can’t eat anything spicy at all.'),
        l('🔢', '买四串。', 'Mǎi sì chuàn.', 'Buy 4.'),
      ],
      console: [
        l('🍢', '这是羊肉串，五块一串。', 'Zhè shì yángròu chuàn, wǔ kuài yí chuàn.', 'These are lamb skewers, ¥5 each.'),
        l('🔥', '本来有点儿辣，可以不放辣椒面。', 'Běnlái yǒudiǎnr là, kěyǐ bú fàng làjiāomiàn.', 'They’re normally a bit spicy, but can be done without chilli powder.'),
        l('🐄', '旁边是牛肉串，八块一串。', 'Pángbiān shì niúròu chuàn, bā kuài yí chuàn.', 'Next to them: beef skewers, ¥8 each.'),
      ],
      fields: [
        num('count', 'b', w('他要几串？', 'Tā yào jǐ chuàn?', 'How many does he want?'), '4', SKEWERS),
        choice('spice', 'b', w('他要多辣？', 'Tā yào duō là?', 'How spicy does he want them?'), SPICE, 'none'),
        choice('meat', 'a', w('这是什么肉？', 'Zhè shì shénme ròu?', 'What meat is it?'), [
          o('lamb', '羊肉', 'yángròu', 'lamb'),
          o('beef', '牛肉', 'niúròu', 'beef'),
          o('chicken', '鸡肉', 'jīròu', 'chicken'),
          o('pork', '猪肉', 'zhūròu', 'pork'),
        ], 'lamb'),
        num('price', 'a', w('一串多少钱？', 'Yí chuàn duōshao qián?', 'How much is one skewer?'), '5', YUAN),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '20', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('黑黑的豆腐', 'Hēihēi de dòufu', 'The black tofu'),
      card: [
        l('❓', '问问那个黑黑的、方方的东西是什么。', 'Wènwen nàge hēihēi de, fāngfāng de dōngxi shì shénme.', 'Ask what the black, square things are.'),
        l('🔥', '买一份，要一点点辣。', 'Mǎi yí fèn, yào yìdiǎndiǎn là.', 'Buy one portion — just a little spicy.'),
        l('🥡', '你要带走。', 'Nǐ yào dàizǒu.', 'It’s to take away.'),
        l('📝', '记下一份有几块、多少钱。', 'Jìxià yí fèn yǒu jǐ kuài, duōshao qián.', 'Note how many pieces are in a portion and the price.'),
      ],
      console: [
        l('⬛', '这是臭豆腐，长沙的特色小吃。', 'Zhè shì chòudòufu, Chángshā de tèsè xiǎochī.', 'It’s stinky tofu, a Changsha speciality.'),
        l('👃', '闻着臭，吃着香。', 'Wénzhe chòu, chīzhe xiāng.', 'Smells awful, tastes great.'),
        l('💴', '一份有六块，十块钱。', 'Yí fèn yǒu liù kuài, shí kuài qián.', 'Six pieces a portion, ¥10.'),
        l('🧄', '可以加辣椒、香菜和葱。', 'Kěyǐ jiā làjiāo, xiāngcài hé cōng.', 'Chilli, coriander and spring onion can go on top.'),
      ],
      fields: [
        choice('spice', 'b', w('他要多辣？', 'Tā yào duō là?', 'How spicy does he want it?'), SPICE, 'mild'),
        choice('takeaway', 'b', w('他在这儿吃还是带走？', 'Tā zài zhèr chī háishi dàizǒu?', 'Eating here or taking away?'), [
          o('takeaway', '带走', 'dàizǒu', 'taking away'),
          o('here', '在这儿吃', 'zài zhèr chī', 'eating here'),
          o('delivery', '送到酒店', 'sòng dào jiǔdiàn', 'delivered to his hotel'),
        ], 'takeaway'),
        choice('what', 'a', w('这是什么？', 'Zhè shì shénme?', 'What is it?'), [
          o('stinky', '臭豆腐', 'chòudòufu', 'stinky tofu'),
          o('fried', '炸豆腐', 'zhá dòufu', 'fried tofu'),
          o('sesame', '黑芝麻糕', 'hēi zhīma gāo', 'black sesame cake'),
          o('aubergine', '烤茄子', 'kǎo qiézi', 'grilled aubergine'),
        ], 'stinky'),
        num('pieces', 'a', w('一份有几块？', 'Yí fèn yǒu jǐ kuài?', 'How many pieces in a portion?'), '6', w('块', 'kuài', 'pieces')),
        num('price', 'a', w('一份多少钱？', 'Yí fèn duōshao qián?', 'How much is a portion?'), '10', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('冰糖葫芦', 'Bīngtáng húlu', 'Candied fruit on a stick'),
      card: [
        l('🍡', '你想买糖葫芦。', 'Nǐ xiǎng mǎi tánghúlu.', 'You want some tanghulu, candied fruit on a stick.'),
        l('🍓', '草莓的不超过十五块，就买草莓的。', 'Cǎoméi de bù chāoguò shíwǔ kuài, jiù mǎi cǎoméi de.', 'If the strawberry one is ¥15 or less, get strawberry.'),
        l('🔢', '买两串。', 'Mǎi liǎng chuàn.', 'Buy 2.'),
      ],
      console: [
        l('🍡', '冰糖葫芦：山楂的八块，草莓的十二块，橘子的十块。', 'Bīngtáng húlu: shānzhā de bā kuài, cǎoméi de shí\'èr kuài, júzi de shí kuài.', 'Tanghulu: hawthorn ¥8, strawberry ¥12, mandarin ¥10.'),
        l('❗', '草莓的只剩两串了。', 'Cǎoméi de zhǐ shèng liǎng chuàn le.', 'Only 2 strawberry ones left.'),
        l('🍬', '外面是冰糖，很甜，一点儿也不辣。', 'Wàimiàn shì bīngtáng, hěn tián, yìdiǎnr yě bú là.', 'The coating is rock sugar — very sweet, not spicy at all.'),
      ],
      fields: [
        choice('flavour', 'b', w('他要什么口味的？', 'Tā yào shénme kǒuwèi de?', 'Which flavour does he want?'), [
          o('strawberry', '草莓', 'cǎoméi', 'strawberry'),
          o('hawthorn', '山楂', 'shānzhā', 'hawthorn'),
          o('mandarin', '橘子', 'júzi', 'mandarin'),
          o('grape', '葡萄', 'pútao', 'grape'),
        ], 'strawberry'),
        num('count', 'b', w('他要几串？', 'Tā yào jǐ chuàn?', 'How many does he want?'), '2', SKEWERS),
        num('price', 'a', w('草莓的多少钱一串？', 'Cǎoméi de duōshao qián yí chuàn?', 'How much is a strawberry one?'), '12', YUAN),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '24', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('鱿鱼卖完了', 'Yóuyú mài wán le', 'The squid’s sold out'),
      card: [
        l('🦑', '你想要三串烤鱿鱼。', 'Nǐ xiǎng yào sān chuàn kǎo yóuyú.', 'You want 3 grilled squid skewers.'),
        l('🔁', '没有的话，换一种不辣的，也买三串。', 'Méiyǒu dehuà, huàn yì zhǒng bú là de, yě mǎi sān chuàn.', 'If there’s none, pick something that isn’t spicy — still 3.'),
      ],
      console: [
        l('🚫', '烤鱿鱼卖完了。', 'Kǎo yóuyú mài wán le.', 'The grilled squid has sold out.'),
        l('🍗', '烤鸡翅：中辣，八块一串。', 'Kǎo jīchì: zhōng là, bā kuài yí chuàn.', 'Grilled chicken wings: medium spicy, ¥8 a skewer.'),
        l('🍘', '烤年糕：不辣，甜的，四块一串。', 'Kǎo niángāo: bú là, tián de, sì kuài yí chuàn.', 'Grilled rice cakes: not spicy, sweet, ¥4 a skewer.'),
        l('🌽', '烤玉米：特辣，七块一根。', 'Kǎo yùmǐ: tè là, qī kuài yì gēn.', 'Grilled corn: extra hot, ¥7 a cob.'),
      ],
      fields: [
        choice('wanted', 'b', w('他本来想要什么？', 'Tā běnlái xiǎng yào shénme?', 'What did he want at first?'), [
          o('squid', '烤鱿鱼', 'kǎo yóuyú', 'grilled squid'),
          o('wings', '烤鸡翅', 'kǎo jīchì', 'grilled chicken wings'),
          o('ricecake', '烤年糕', 'kǎo niángāo', 'grilled rice cakes'),
          o('corn', '烤玉米', 'kǎo yùmǐ', 'grilled corn'),
        ], 'squid'),
        num('count', 'b', w('他要几串？', 'Tā yào jǐ chuàn?', 'How many does he want?'), '3', SKEWERS),
        choice('bought', 'a', w('你最后买了什么？', 'Nǐ zuìhòu mǎi le shénme?', 'What did you end up buying?'), [
          o('ricecake', '烤年糕', 'kǎo niángāo', 'grilled rice cakes'),
          o('wings', '烤鸡翅', 'kǎo jīchì', 'grilled chicken wings'),
          o('corn', '烤玉米', 'kǎo yùmǐ', 'grilled corn'),
          o('squid', '烤鱿鱼', 'kǎo yóuyú', 'grilled squid'),
        ], 'ricecake'),
        num('price', 'a', w('一串多少钱？', 'Yí chuàn duōshao qián?', 'How much a skewer?'), '4', YUAN),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '12', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('煎饼果子', 'Jiānbing guǒzi', 'A jianbing pancake'),
      card: [
        l('🥞', '买一个煎饼果子。', 'Mǎi yí gè jiānbing guǒzi.', 'Buy a jianbing, a breakfast pancake.'),
        l('🍳', '加一个鸡蛋，不要香菜，不要葱。', 'Jiā yí gè jīdàn, bú yào xiāngcài, bú yào cōng.', 'Add an egg. No coriander, no spring onion.'),
        l('❓', '问问一共多少钱、要等多久。', 'Wènwen yígòng duōshao qián, yào děng duōjiǔ.', 'Ask the total and how long it will take.'),
      ],
      console: [
        l('🥞', '煎饼果子一个八块。', 'Jiānbing guǒzi yí gè bā kuài.', 'Jianbing: ¥8 each.'),
        l('➕', '加鸡蛋加两块，加火腿肠加三块。', 'Jiā jīdàn jiā liǎng kuài, jiā huǒtuǐcháng jiā sān kuài.', 'Extra egg: ¥2 more. Sausage: ¥3 more.'),
        l('⏳', '现做的，要等五分钟。', 'Xiàn zuò de, yào děng wǔ fēnzhōng.', 'Made to order — a 5-minute wait.'),
      ],
      fields: [
        multi('extras', 'b', w('他要加什么？', 'Tā yào jiā shénme?', 'What does he want added?'), [
          o('egg', '鸡蛋', 'jīdàn', 'an egg'),
          o('sausage', '火腿肠', 'huǒtuǐcháng', 'a sausage'),
          o('cracker', '薄脆', 'báocuì', 'a crispy cracker'),
          o('lettuce', '生菜', 'shēngcài', 'lettuce'),
        ], ['egg']),
        multi('without', 'b', w('他不要什么？', 'Tā bú yào shénme?', 'What does he want left out?'), [
          o('coriander', '香菜', 'xiāngcài', 'coriander'),
          o('onion', '葱', 'cōng', 'spring onion'),
          o('chilli', '辣酱', 'làjiàng', 'chilli sauce'),
          o('sesame', '芝麻', 'zhīma', 'sesame'),
        ], ['coriander', 'onion']),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '10', YUAN),
        num('wait', 'a', w('要等几分钟？', 'Yào děng jǐ fēnzhōng?', 'How many minutes’ wait?'), '5', MINUTES),
      ],
    },
  ],
};

// =====================================================================================
// Step 12 · 🚨 旅途中遇到麻烦 — lost wallet / passport / bag, dead phone, the police
// =====================================================================================

const PROBLEMS: ScenarioSpec = {
  id: 'sc-travel-problems',
  kind: 'scenario',
  emoji: '🚨',
  category: 'travel',
  travel_step: 12,
  title: 'Trouble on the trip',
  title_zh: '旅途中遇到麻烦',
  level: 'intermediate',
  topic: 'Reporting a loss or a theft, getting help when lost',
  summary: 'Something has gone wrong — a lost wallet, passport or bag, a stolen phone, a dead battery: explain it to the police officer, who takes it down and tells you the report number and what to do next.',
  role_names: { a: 'Traveller', b: 'Police officer' },
  tutor_role: 'b',
  roles: { a: w('游客', 'yóukè', 'Traveller'), b: w('民警', 'mínjǐng', 'Police officer') },
  setup: {
    a: w('你在旅行中遇到了麻烦。跟民警说清楚，再记下她告诉你的事。', 'Nǐ zài lǚxíng zhōng yùdào le máfan. Gēn mínjǐng shuō qīngchu, zài jìxià tā gàosu nǐ de shì.', 'Something’s gone wrong on your trip. Explain it to the police officer, then note what she tells you.'),
    b: w('你是派出所的民警。问清楚出了什么事、什么时候、在哪儿、有什么东西，做好记录，再告诉他下一步。', 'Nǐ shì pàichūsuǒ de mínjǐng. Wèn qīngchu chū le shénme shì, shénme shíhou, zài nǎr, yǒu shénme dōngxi, zuò hǎo jìlù, zài gàosu tā xià yí bù.', 'You’re an officer at the police station. Find out what happened, when, where and what was lost, write it down, then tell him the next step.'),
  },
  phrases: {
    a: [
      w('我的钱包丢了，附近有派出所吗？', 'Wǒ de qiánbāo diū le, fùjìn yǒu pàichūsuǒ ma?', 'I’ve lost my wallet — is there a police station nearby?'),
      w('我的手机被偷了。', 'Wǒ de shǒujī bèi tōu le.', 'My phone has been stolen.'),
      w('我迷路了，手机也没电了。', 'Wǒ mílù le, shǒujī yě méi diàn le.', 'I’m lost, and my phone’s dead.'),
      w('里面有现金和银行卡。', 'Lǐmiàn yǒu xiànjīn hé yínhángkǎ.', 'There was cash and a bank card in it.'),
      w('我把包忘在出租车上了。', 'Wǒ bǎ bāo wàng zài chūzūchē shang le.', 'I left my bag in a taxi.'),
      w('能给我一个回执吗？', 'Néng gěi wǒ yí gè huízhí ma?', 'Could I have a report slip?'),
      w('我什么时候再来？', 'Wǒ shénme shíhou zài lái?', 'When should I come back?'),
    ],
    b: [
      w('别着急，慢慢说。', 'Bié zháojí, mànmàn shuō.', 'Don’t worry — take your time.'),
      w('什么时候丢的？在哪儿丢的？', 'Shénme shíhou diū de? Zài nǎr diū de?', 'When and where did you lose it?'),
      w('里面有什么东西？', 'Lǐmiàn yǒu shénme dōngxi?', 'What was in it?'),
      w('留一下您的电话。', 'Liú yíxià nín de diànhuà.', 'Please leave your phone number.'),
      w('这是您的回执，上面有回执号。', 'Zhè shì nín de huízhí, shàngmiàn yǒu huízhí hào.', 'Here’s your slip — the report number is on it.'),
      w('有消息我们给您打电话。', 'Yǒu xiāoxi wǒmen gěi nín dǎ diànhuà.', 'We’ll call you if there’s news.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('钱包丢了', 'Qiánbāo diū le', 'A lost wallet'),
      card: [
        l('👛', '你的钱包丢了，大概是今天下午三点，在地铁2号线上。', 'Nǐ de qiánbāo diū le, dàgài shì jīntiān xiàwǔ sān diǎn, zài dìtiě èr hào xiàn shang.', 'You lost your wallet at about 3 pm today, on Metro Line 2.'),
        l('💳', '里面有八百块现金、一张银行卡和酒店的房卡。', 'Lǐmiàn yǒu bābǎi kuài xiànjīn, yì zhāng yínhángkǎ hé jiǔdiàn de fángkǎ.', 'Inside: ¥800 in cash, a bank card and your hotel key card.'),
        l('📞', '你的手机号：139 1024 6627。', 'Nǐ de shǒujī hào: yāo sān jiǔ yāo líng èr sì liù liù èr qī.', 'Your phone number: 139 1024 6627.'),
        l('📝', '记下回执号，问问什么时候再来。', 'Jìxià huízhí hào, wènwen shénme shíhou zài lái.', 'Note the report number, and ask when to come back.'),
      ],
      console: [
        l('🧾', '回执号：20731。', 'Huízhí hào: èr líng qī sān yāo.', 'Report number: 20731.'),
        l('📹', '我们先查地铁的监控，三天以后再来问。', 'Wǒmen xiān chá dìtiě de jiānkòng, sān tiān yǐhòu zài lái wèn.', 'We’ll check the metro CCTV first — come back and ask in 3 days.'),
        l('💳', '银行卡要马上打电话挂失。', 'Yínhángkǎ yào mǎshàng dǎ diànhuà guàshī.', 'He should phone his bank to stop the card straight away.'),
      ],
      fields: [
        choice('where', 'b', w('在哪儿丢的？', 'Zài nǎr diū de?', 'Where did he lose it?'), [
          o('line2', '地铁2号线', 'dìtiě èr hào xiàn', 'Metro Line 2'),
          o('line1', '地铁1号线', 'dìtiě yī hào xiàn', 'Metro Line 1'),
          o('line12', '地铁12号线', 'dìtiě shí\'èr hào xiàn', 'Metro Line 12'),
          o('bus2', '2路公交车', 'èr lù gōngjiāochē', 'the no. 2 bus'),
        ], 'line2'),
        multi('inside', 'b', w('钱包里有什么？', 'Qiánbāo li yǒu shénme?', 'What was in the wallet?'), [
          o('cash', '现金', 'xiànjīn', 'cash'),
          o('bank', '银行卡', 'yínhángkǎ', 'a bank card'),
          o('key', '房卡', 'fángkǎ', 'a hotel key card'),
          o('passport', '护照', 'hùzhào', 'his passport'),
          o('phone', '手机', 'shǒujī', 'his phone'),
        ], ['cash', 'bank', 'key']),
        digits('phone', 'b', w('他的手机尾号是多少？', 'Tā de shǒujī wěihào shì duōshao?', 'The last 4 digits of his phone?'), '6627', w('尾号', 'wěihào', 'last 4 digits')),
        digits('report', 'a', w('回执号是多少？', 'Huízhí hào shì duōshao?', 'What’s the report number?'), '20731', w('号', 'hào', 'no.')),
        num('back', 'a', w('几天以后再来？', 'Jǐ tiān yǐhòu zài lái?', 'Come back in how many days?'), '3', DAYS),
      ],
    },
    {
      id: 'r2',
      title: w('护照丢了', 'Hùzhào diū le', 'A lost passport'),
      card: [
        l('🛂', '你的护照丢了，可能是昨天落在出租车上了。', 'Nǐ de hùzhào diū le, kěnéng shì zuótiān là zài chūzūchē shang le.', 'You’ve lost your passport — you probably left it in a taxi yesterday.'),
        l('🌍', '你是英国人。', 'Nǐ shì Yīngguórén.', 'You’re British.'),
        l('❓', '问问要怎么办，先做什么，后做什么。', 'Wènwen yào zěnme bàn, xiān zuò shénme, hòu zuò shénme.', 'Ask what you need to do, and in what order.'),
      ],
      console: [
        l('📄', '先在派出所开一个护照报失证明，明天下午来拿。', 'Xiān zài pàichūsuǒ kāi yí gè hùzhào bàoshī zhèngmíng, míngtiān xiàwǔ lái ná.', 'First we write a police report of the lost passport — he collects it tomorrow afternoon.'),
        l('🏢', '然后拿证明去他们国家的大使馆补办护照。', 'Ránhòu ná zhèngmíng qù tāmen guójiā de dàshǐguǎn bǔbàn hùzhào.', 'Then he takes it to his country’s embassy for a new passport.'),
        l('🪪', '拿到新护照以后，再去出入境管理局办签证。', 'Ná dào xīn hùzhào yǐhòu, zài qù chūrùjìng guǎnlǐjú bàn qiānzhèng.', 'With the new passport, he goes to the Exit-Entry Bureau for a new visa.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Where is he from?'), [
          o('uk', '英国', 'Yīngguó', 'the UK'),
          o('us', '美国', 'Měiguó', 'the USA'),
          o('ireland', '爱尔兰', 'Ài\'ěrlán', 'Ireland'),
          o('australia', '澳大利亚', 'Àodàlìyà', 'Australia'),
        ], 'uk'),
        choice('where', 'b', w('可能丢在哪儿了？', 'Kěnéng diū zài nǎr le?', 'Where might he have lost it?'), [
          o('taxi', '出租车上', 'chūzūchē shang', 'in a taxi'),
          o('hotel', '酒店里', 'jiǔdiàn li', 'at the hotel'),
          o('restaurant', '饭馆里', 'fànguǎn li', 'in a restaurant'),
          o('metro', '地铁上', 'dìtiě shang', 'on the metro'),
        ], 'taxi'),
        choice('first', 'a', w('第一步做什么？', 'Dì yī bù zuò shénme?', 'What’s the first step?'), [
          o('report', '在派出所开报失证明', 'zài pàichūsuǒ kāi bàoshī zhèngmíng', 'get a police report of the loss'),
          o('embassy', '直接去大使馆', 'zhíjiē qù dàshǐguǎn', 'go straight to the embassy'),
          o('airport', '去机场问问', 'qù jīchǎng wènwen', 'ask at the airport'),
          o('taxi', '给出租车公司打电话', 'gěi chūzūchē gōngsī dǎ diànhuà', 'phone the taxi company'),
        ], 'report'),
        choice('collect', 'a', w('证明什么时候拿？', 'Zhèngmíng shénme shíhou ná?', 'When do you collect the report?'), [
          o('tmr_pm', '明天下午', 'míngtiān xiàwǔ', 'tomorrow afternoon'),
          o('tmr_am', '明天上午', 'míngtiān shàngwǔ', 'tomorrow morning'),
          o('tonight', '今天晚上', 'jīntiān wǎnshang', 'this evening'),
          o('three', '三天以后', 'sān tiān yǐhòu', 'in 3 days'),
        ], 'tmr_pm'),
        choice('visa', 'a', w('签证去哪儿办？', 'Qiānzhèng qù nǎr bàn?', 'Where do you get the new visa?'), [
          o('bureau', '出入境管理局', 'chūrùjìng guǎnlǐjú', 'the Exit-Entry Bureau'),
          o('embassy', '大使馆', 'dàshǐguǎn', 'the embassy'),
          o('police', '派出所', 'pàichūsuǒ', 'the police station'),
          o('airport', '机场', 'jīchǎng', 'the airport'),
        ], 'bureau'),
      ],
    },
    {
      id: 'r3',
      title: w('迷路了，手机没电', 'Mílù le, shǒujī méi diàn', 'Lost, with a dead phone'),
      card: [
        l('😵', '你迷路了，手机也没电了。', 'Nǐ mílù le, shǒujī yě méi diàn le.', 'You’re lost, and your phone is dead.'),
        l('🏨', '你住在和平路上的阳光宾馆。', 'Nǐ zhù zài Hépíng Lù shang de Yángguāng Bīnguǎn.', 'You’re staying at Yángguāng Bīnguǎn, the Sunshine Hotel, on Hépíng Lù.'),
        l('💵', '你身上有现金。', 'Nǐ shēnshang yǒu xiànjīn.', 'You have some cash on you.'),
        l('❓', '问问怎么回宾馆。', 'Wènwen zěnme huí bīnguǎn.', 'Ask how to get back to your hotel.'),
      ],
      console: [
        l('🧭', '和平路离这儿三站路。', 'Hépíng Lù lí zhèr sān zhàn lù.', 'Peace Road is three stops from here.'),
        l('🚌', '在马路对面坐13路公交车，到人民广场站下车，往前走两分钟就到。', 'Zài mǎlù duìmiàn zuò shísān lù gōngjiāochē, dào Rénmín Guǎngchǎng zhàn xià chē, wǎng qián zǒu liǎng fēnzhōng jiù dào.', 'Take the no. 13 bus from across the road, get off at People’s Square, then it’s a two-minute walk.'),
        l('💴', '车票两块，可以投现金。', 'Chēpiào liǎng kuài, kěyǐ tóu xiànjīn.', 'The fare is ¥2 — cash is fine.'),
        l('🔋', '便利店能借充电宝，但是要用手机扫码，他用不了。', 'Biànlìdiàn néng jiè chōngdiànbǎo, dànshì yào yòng shǒujī sǎo mǎ, tā yòng bu liǎo.', 'The corner shop rents power banks, but you scan with a phone — no good to him.'),
      ],
      fields: [
        choice('hotel', 'b', w('他住在哪个宾馆？', 'Tā zhù zài nǎge bīnguǎn?', 'Which hotel is he staying at?'), [
          o('sunshine', '阳光宾馆', 'Yángguāng Bīnguǎn', 'the Sunshine Hotel'),
          o('riverside', '江边酒店', 'Jiāngbiān Jiǔdiàn', 'the Riverside Hotel'),
          o('garden', '花园宾馆', 'Huāyuán Bīnguǎn', 'the Garden Hotel'),
          o('peoples', '人民宾馆', 'Rénmín Bīnguǎn', 'the People’s Hotel'),
        ], 'sunshine'),
        multi('problem', 'b', w('他遇到了什么问题？', 'Tā yùdào le shénme wèntí?', 'What’s wrong?'), [
          o('lost', '迷路了', 'mílù le', 'he’s lost'),
          o('battery', '手机没电了', 'shǒujī méi diàn le', 'his phone is dead'),
          o('wallet', '钱包被偷了', 'qiánbāo bèi tōu le', 'his wallet was stolen'),
          o('sick', '生病了', 'shēngbìng le', 'he’s ill'),
        ], ['lost', 'battery']),
        num('bus', 'a', w('坐几路车？', 'Zuò jǐ lù chē?', 'Which bus number?'), '13', w('路', 'lù', 'bus no.')),
        choice('stop', 'a', w('在哪站下车？', 'Zài nǎ zhàn xià chē?', 'Which stop do you get off at?'), [
          o('square', '人民广场站', 'Rénmín Guǎngchǎng zhàn', 'People’s Square'),
          o('park', '人民公园站', 'Rénmín Gōngyuán zhàn', 'People’s Park'),
          o('station', '火车站', 'huǒchēzhàn', 'the railway station'),
          o('river', '江边站', 'Jiāngbiān zhàn', 'Riverside'),
        ], 'square'),
        num('fare', 'a', w('车票多少钱？', 'Chēpiào duōshao qián?', 'How much is the fare?'), '2', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('包忘在出租车上了', 'Bāo wàng zài chūzūchē shang le', 'A bag left in a taxi'),
      card: [
        l('🎒', '你二十分钟以前把双肩包忘在出租车上了。', 'Nǐ èrshí fēnzhōng yǐqián bǎ shuāngjiānbāo wàng zài chūzūchē shang le.', 'Twenty minutes ago you left your backpack in a taxi.'),
        l('🧾', '你有发票，上面的车牌号是京B·7K391。', 'Nǐ yǒu fāpiào, shàngmiàn de chēpáihào shì Jīng B qī K sān jiǔ yāo.', 'You have the receipt: the number plate on it is Jīng B·7K391.'),
        l('💻', '包里有笔记本电脑和相机。', 'Bāo li yǒu bǐjìběn diànnǎo hé xiàngjī.', 'Inside: your laptop and your camera.'),
      ],
      console: [
        l('📞', '有发票就好办，我给出租车公司打电话。', 'Yǒu fāpiào jiù hǎo bàn, wǒ gěi chūzūchē gōngsī dǎ diànhuà.', 'With the receipt it’s easy — I’ll call the taxi company.'),
        l('🚕', '司机找到包了，会送到派出所来，大概一个小时以后到。', 'Sījī zhǎodào bāo le, huì sòng dào pàichūsuǒ lái, dàgài yí gè xiǎoshí yǐhòu dào.', 'The driver has found the bag and will bring it here to the police station in about an hour.'),
        l('🪪', '来拿包的时候要带护照。', 'Lái ná bāo de shíhou yào dài hùzhào.', 'He must bring his passport to collect it.'),
      ],
      fields: [
        choice('plate', 'b', w('车牌号是多少？', 'Chēpáihào shì duōshao?', 'What’s the number plate?'), [
          o('p7k391', '京B·7K391', 'Jīng B qī K sān jiǔ yāo', 'Jīng B·7K391'),
          o('p7k931', '京B·7K931', 'Jīng B qī K jiǔ sān yāo', 'Jīng B·7K931'),
          o('d7k391', '京D·7K391', 'Jīng D qī K sān jiǔ yāo', 'Jīng D·7K391'),
          o('p1k397', '京B·1K397', 'Jīng B yāo K sān jiǔ qī', 'Jīng B·1K397'),
        ], 'p7k391'),
        multi('inside', 'b', w('包里有什么？', 'Bāo li yǒu shénme?', 'What’s in the bag?'), [
          o('laptop', '笔记本电脑', 'bǐjìběn diànnǎo', 'a laptop'),
          o('camera', '相机', 'xiàngjī', 'a camera'),
          o('passport', '护照', 'hùzhào', 'his passport'),
          o('wallet', '钱包', 'qiánbāo', 'his wallet'),
        ], ['laptop', 'camera']),
        choice('when', 'a', w('包什么时候能到？', 'Bāo shénme shíhou néng dào?', 'When will the bag arrive?'), [
          o('hour', '一个小时以后', 'yí gè xiǎoshí yǐhòu', 'in about an hour'),
          o('twenty', '二十分钟以后', 'èrshí fēnzhōng yǐhòu', 'in 20 minutes'),
          o('three', '三个小时以后', 'sān gè xiǎoshí yǐhòu', 'in 3 hours'),
          o('tomorrow', '明天', 'míngtiān', 'tomorrow'),
        ], 'hour'),
        choice('where', 'a', w('包送到哪儿？', 'Bāo sòng dào nǎr?', 'Where is the bag being brought?'), [
          o('police', '派出所', 'pàichūsuǒ', 'the police station'),
          o('company', '出租车公司', 'chūzūchē gōngsī', 'the taxi company'),
          o('hotel', '你住的酒店', 'nǐ zhù de jiǔdiàn', 'your hotel'),
        ], 'police'),
        choice('bring', 'a', w('拿包要带什么？', 'Ná bāo yào dài shénme?', 'What must you bring to collect it?'), [
          o('passport', '护照', 'hùzhào', 'your passport'),
          o('receipt', '发票', 'fāpiào', 'the receipt'),
          o('money', '钱', 'qián', 'money for the driver'),
          o('photo', '包的照片', 'bāo de zhàopiàn', 'a photo of the bag'),
        ], 'passport'),
      ],
    },
    {
      id: 'r5',
      title: w('手机被偷了', 'Shǒujī bèi tōu le', 'A stolen phone'),
      card: [
        l('📱', '你的手机晚上九点左右在夜市被偷了。', 'Nǐ de shǒujī wǎnshang jiǔ diǎn zuǒyòu zài yèshì bèi tōu le.', 'Your phone was stolen at the night market at about 9 pm.'),
        l('🖤', '黑色的手机，红色的手机壳。', 'Hēisè de shǒujī, hóngsè de shǒujīké.', 'A black phone in a red case.'),
        l('🏨', '你可以留酒店的电话：0571 8802 3365。', 'Nǐ kěyǐ liú jiǔdiàn de diànhuà: líng wǔ qī yāo bā bā líng èr sān sān liù wǔ.', 'You can leave your hotel’s number: 0571 8802 3365.'),
        l('❓', '问问先做什么、什么时候能有消息。', 'Wènwen xiān zuò shénme, shénme shíhou néng yǒu xiāoxi.', 'Ask what to do first and when you’ll hear back.'),
      ],
      console: [
        l('📵', '先去营业厅把电话卡挂失，别让别人用。', 'Xiān qù yíngyètīng bǎ diànhuàkǎ guàshī, bié ràng biérén yòng.', 'First he should block his SIM at a phone shop so no one else can use it.'),
        l('📹', '我们会查夜市的监控。', 'Wǒmen huì chá yèshì de jiānkòng.', 'We’ll check the night-market CCTV.'),
        l('🧾', '回执号：31846。一个星期以后打电话来问。', 'Huízhí hào: sān yāo bā sì liù. Yí gè xīngqī yǐhòu dǎ diànhuà lái wèn.', 'Report number 31846. Ring us in a week to ask.'),
      ],
      fields: [
        choice('phone', 'b', w('手机是什么样的？', 'Shǒujī shì shénmeyàng de?', 'What does the phone look like?'), [
          o('black_red', '黑色的手机，红色的壳', 'hēisè de shǒujī, hóngsè de ké', 'black, in a red case'),
          o('red_black', '红色的手机，黑色的壳', 'hóngsè de shǒujī, hēisè de ké', 'red, in a black case'),
          o('white_red', '白色的手机，红色的壳', 'báisè de shǒujī, hóngsè de ké', 'white, in a red case'),
          o('black_none', '黑色的手机，没有壳', 'hēisè de shǒujī, méiyǒu ké', 'black, no case'),
        ], 'black_red'),
        digits('hotel_tail', 'b', w('酒店电话的后四位？', 'Jiǔdiàn diànhuà de hòu sì wèi?', 'The last 4 digits of the hotel’s number?'), '3365', w('后四位', 'hòu sì wèi', 'last 4 digits')),
        choice('first', 'a', w('先做什么？', 'Xiān zuò shénme?', 'What do you do first?'), [
          o('block', '挂失电话卡', 'guàshī diànhuàkǎ', 'block your SIM card'),
          o('newphone', '买新手机', 'mǎi xīn shǒujī', 'buy a new phone'),
          o('market', '回夜市找', 'huí yèshì zhǎo', 'go back and search the market'),
          o('bank', '给银行打电话', 'gěi yínháng dǎ diànhuà', 'call your bank'),
        ], 'block'),
        digits('report', 'a', w('回执号是多少？', 'Huízhí hào shì duōshao?', 'What’s the report number?'), '31846', w('号', 'hào', 'no.')),
        choice('call', 'a', w('什么时候打电话问？', 'Shénme shíhou dǎ diànhuà wèn?', 'When do you ring to ask?'), [
          o('week', '一个星期以后', 'yí gè xīngqī yǐhòu', 'in a week'),
          o('three', '三天以后', 'sān tiān yǐhòu', 'in 3 days'),
          o('tomorrow', '明天', 'míngtiān', 'tomorrow'),
          o('month', '一个月以后', 'yí gè yuè yǐhòu', 'in a month'),
        ], 'week'),
      ],
    },
  ],
};

// =====================================================================================
// Step 13 · 💬 和当地人聊天 — chatting with locals: where you’re from, impressions of China
// =====================================================================================

const IMP = {
  food: o('food', '东西好吃', 'dōngxi hǎochī', 'the food is great'),
  trains: o('trains', '高铁又快又方便', 'gāotiě yòu kuài yòu fāngbiàn', 'the trains are fast and easy'),
  friendly: o('friendly', '人很热情', 'rén hěn rèqíng', 'people are friendly'),
  crowded: o('crowded', '人太多了', 'rén tài duō le', 'it’s too crowded'),
  safe: o('safe', '很安全', 'hěn ānquán', 'it’s very safe'),
  phonepay: o('phonepay', '用手机付钱很方便', 'yòng shǒujī fù qián hěn fāngbiàn', 'paying by phone is easy'),
  fastlife: o('fastlife', '生活节奏快', 'shēnghuó jiézòu kuài', 'life is fast-paced'),
  bigcities: o('bigcities', '城市特别大', 'chéngshì tèbié dà', 'the cities are huge'),
  traffic: o('traffic', '堵车太厉害', 'dǔchē tài lìhai', 'the traffic is terrible'),
};

const IMPRESSIONS_LABEL = w('他觉得中国怎么样？', 'Tā juéde Zhōngguó zěnmeyàng?', 'What does he think of China?');
const COUNTRY_LABEL = w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Where is he from?');

const CHAT: ScenarioSpec = {
  id: 'sc-travel-chat',
  kind: 'scenario',
  emoji: '💬',
  category: 'travel',
  travel_step: 13,
  title: 'Chat with a local',
  title_zh: '和当地人聊天',
  level: 'intermediate',
  topic: 'Small talk: where you’re from and what you think of China',
  summary: 'Small talk on a train, in a taxi, a café or a park: each of you notes the other’s facts — his country and impressions of China, her home town and what it’s famous for.',
  role_names: { a: 'Visitor', b: 'Local' },
  tutor_role: 'b',
  roles: { a: w('外国游客', 'wàiguó yóukè', 'Visitor'), b: w('当地人', 'dāngdìrén', 'Local') },
  setup: {
    a: w('你和一个当地人聊起来了。介绍你自己和你的旅行，再记下对方说的家乡的事。', 'Nǐ hé yí gè dāngdìrén liáo qǐlai le. Jièshào nǐ zìjǐ hé nǐ de lǚxíng, zài jìxià duìfāng shuō de jiāxiāng de shì.', 'You get chatting with a local. Tell them about yourself and your trip, then note what they tell you about their home town.'),
    b: w('你是当地人，在和一位外国游客聊天。记下他从哪儿来、觉得中国怎么样，也说说你自己和你的家乡。', 'Nǐ shì dāngdìrén, zài hé yí wèi wàiguó yóukè liáotiān. Jìxià tā cóng nǎr lái, juéde Zhōngguó zěnmeyàng, yě shuōshuo nǐ zìjǐ hé nǐ de jiāxiāng.', 'You’re a local chatting with a foreign visitor. Note where he’s from and what he thinks of China, and tell him about yourself and your home town.'),
  },
  phrases: {
    a: [
      w('跟我们那儿比，这里的生活节奏快多了。', 'Gēn wǒmen nàr bǐ, zhèlǐ de shēnghuó jiézòu kuài duō le.', 'Compared with back home, life here is much faster.'),
      w('你是本地人吗？', 'Nǐ shì běndìrén ma?', 'Are you from here?'),
      w('你老家在哪儿？', 'Nǐ lǎojiā zài nǎr?', 'Where’s your home town?'),
      w('你们那儿有什么好吃的？', 'Nǐmen nàr yǒu shénme hǎochī de?', 'What’s good to eat where you’re from?'),
      w('我最喜欢的是这里的美食。', 'Wǒ zuì xǐhuan de shì zhèlǐ de měishí.', 'What I like best is the food here.'),
      w('你推荐我去哪儿玩？', 'Nǐ tuījiàn wǒ qù nǎr wán?', 'Where would you recommend I go?'),
      w('你去过国外吗？', 'Nǐ qùguo guówài ma?', 'Have you been abroad?'),
    ],
    b: [
      w('你是哪国人？', 'Nǐ shì nǎ guó rén?', 'Where are you from?'),
      w('来中国多久了？', 'Lái Zhōngguó duōjiǔ le?', 'How long have you been in China?'),
      w('你觉得中国怎么样？', 'Nǐ juéde Zhōngguó zěnmeyàng?', 'What do you think of China?'),
      w('吃得惯吗？', 'Chī de guàn ma?', 'Are you used to the food?'),
      w('你的中文说得真好！', 'Nǐ de Zhōngwén shuō de zhēn hǎo!', 'Your Chinese is really good!'),
      w('有空来我们那儿玩。', 'Yǒu kòng lái wǒmen nàr wán.', 'Come and visit us some time.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('高铁上的阿姨', 'Gāotiě shang de āyí', 'The lady on the train'),
      card: [
        l('🦘', '你是澳大利亚人，来中国十天了。', 'Nǐ shì Àodàlìyàrén, lái Zhōngguó shí tiān le.', 'You’re Australian, and you’ve been in China for 10 days.'),
        l('😋', '你觉得中国菜特别好吃，高铁又快又方便。', 'Nǐ juéde Zhōngguó cài tèbié hǎochī, gāotiě yòu kuài yòu fāngbiàn.', 'You think the food is amazing and the high-speed trains are fast and easy.'),
        l('❓', '问问她是哪儿人，她的家乡什么最有名。', 'Wènwen tā shì nǎr rén, tā de jiāxiāng shénme zuì yǒumíng.', 'Ask where she’s from and what her home town is most famous for.'),
      ],
      console: [
        l('🚄', '你是高铁上坐在他旁边的阿姨。', 'Nǐ shì gāotiě shang zuò zài tā pángbiān de āyí.', 'You’re the older lady sitting next to him on the train.'),
        l('🏠', '我是成都人，现在在北京帮女儿带孩子。', 'Wǒ shì Chéngdūrén, xiànzài zài Běijīng bāng nǚ\'ér dài háizi.', 'I’m from Chengdu; I’m in Beijing helping my daughter with the baby.'),
        l('🐼', '成都最有名的是火锅和大熊猫。', 'Chéngdū zuì yǒumíng de shì huǒguō hé dàxióngmāo.', 'Chengdu is most famous for hotpot and giant pandas.'),
        l('🀄', '跟北京比，成都的生活慢多了，大家喜欢喝茶、打麻将。', 'Gēn Běijīng bǐ, Chéngdū de shēnghuó màn duō le, dàjiā xǐhuan hē chá, dǎ májiàng.', 'Compared with Beijing, life in Chengdu is much slower — people love tea and mahjong.'),
      ],
      fields: [
        choice('country', 'b', COUNTRY_LABEL, [COUNTRIES.australia, COUNTRIES.uk, COUNTRIES.nz, COUNTRIES.canada, COUNTRIES.us], 'australia'),
        num('days', 'b', w('他来中国多久了？', 'Tā lái Zhōngguó duōjiǔ le?', 'How long has he been in China?'), '10', DAYS),
        multi('impressions', 'b', IMPRESSIONS_LABEL, [IMP.food, IMP.trains, IMP.friendly, IMP.crowded, IMP.safe, IMP.phonepay], ['food', 'trains']),
        choice('hometown', 'a', w('她是哪儿人？', 'Tā shì nǎr rén?', 'Where is she from?'), [
          o('chengdu', '成都', 'Chéngdū', 'Chengdu'),
          o('chongqing', '重庆', 'Chóngqìng', 'Chongqing'),
          o('xian', '西安', "Xī'ān", 'Xi’an'),
          o('hangzhou', '杭州', 'Hángzhōu', 'Hangzhou'),
        ], 'chengdu'),
        multi('famous', 'a', w('她的家乡什么最有名？', 'Tā de jiāxiāng shénme zuì yǒumíng?', 'What is her home town famous for?'), [
          o('hotpot', '火锅', 'huǒguō', 'hotpot'),
          o('pandas', '大熊猫', 'dàxióngmāo', 'giant pandas'),
          o('duck', '烤鸭', 'kǎoyā', 'roast duck'),
          o('dumplings', '小笼包', 'xiǎolóngbāo', 'soup dumplings'),
          o('tea', '龙井茶', 'Lóngjǐng chá', 'Longjing tea'),
        ], ['hotpot', 'pandas']),
      ],
    },
    {
      id: 'r2',
      title: w('西安的出租车司机', "Xī'ān de chūzūchē sījī", 'A taxi driver in Xi’an'),
      card: [
        l('🍁', '你是加拿大人，今天是来中国的第三天。', 'Nǐ shì Jiānádàrén, jīntiān shì lái Zhōngguó de dì sān tiān.', 'You’re Canadian; today is your third day in China.'),
        l('🙂', '你觉得这儿的人很热情，就是人太多了。', 'Nǐ juéde zhèr de rén hěn rèqíng, jiù shì rén tài duō le.', 'You find people really friendly — it’s just too crowded.'),
        l('❓', '问问司机：西安有什么历史？来西安一定要吃什么？他开了多少年出租车？', "Wènwen sījī: Xī'ān yǒu shénme lìshǐ? Lái Xī'ān yídìng yào chī shénme? Tā kāi le duōshao nián chūzūchē?", 'Ask the driver about Xi’an’s history, what you must eat here, and how long he’s been driving a taxi.'),
      ],
      console: [
        l('🚕', '你是西安的出租车司机，开了二十年出租车了。', "Nǐ shì Xī'ān de chūzūchē sījī, kāi le èrshí nián chūzūchē le.", 'You’re a Xi’an taxi driver; you’ve driven a cab for 20 years.'),
        l('🏯', '西安当过十三个朝代的首都。', "Xī'ān dāng guo shísān gè cháodài de shǒudū.", 'Xi’an was the capital of 13 dynasties.'),
        l('🥙', '来西安一定要吃肉夹馍和羊肉泡馍。', "Lái Xī'ān yídìng yào chī ròujiāmó hé yángròu pàomó.", 'In Xi’an you must eat roujiamo and lamb paomo.'),
        l('🚲', '外国人最喜欢城墙，可以在上面骑自行车。', 'Wàiguórén zuì xǐhuan chéngqiáng, kěyǐ zài shàngmiàn qí zìxíngchē.', 'Foreigners love the city wall most — you can cycle along the top.'),
      ],
      fields: [
        choice('country', 'b', COUNTRY_LABEL, [COUNTRIES.canada, COUNTRIES.us, COUNTRIES.uk, COUNTRIES.australia, COUNTRIES.ireland], 'canada'),
        multi('impressions', 'b', IMPRESSIONS_LABEL, [IMP.food, IMP.friendly, IMP.crowded, IMP.safe, IMP.traffic, IMP.trains], ['friendly', 'crowded']),
        num('dynasties', 'a', w('西安当过几个朝代的首都？', "Xī'ān dāng guo jǐ gè cháodài de shǒudū?", 'Xi’an was the capital for how many dynasties?'), '13', w('个朝代', 'gè cháodài', 'dynasties')),
        multi('eat', 'a', w('一定要吃什么？', 'Yídìng yào chī shénme?', 'What must you eat?'), [
          o('roujiamo', '肉夹馍', 'ròujiāmó', 'roujiamo, meat in a flatbread'),
          o('paomo', '羊肉泡馍', 'yángròu pàomó', 'paomo, lamb soup with bread'),
          o('hotpot', '火锅', 'huǒguō', 'hotpot'),
          o('duck', '烤鸭', 'kǎoyā', 'roast duck'),
          o('dumplings', '小笼包', 'xiǎolóngbāo', 'soup dumplings'),
        ], ['roujiamo', 'paomo']),
        num('years', 'a', w('他开了多少年出租车？', 'Tā kāi le duōshao nián chūzūchē?', 'How many years has he driven a taxi?'), '20', w('年', 'nián', 'years')),
      ],
    },
    {
      id: 'r3',
      title: w('咖啡馆里的姑娘', 'Kāfēiguǎn li de gūniang', 'A young woman in a café'),
      card: [
        l('💼', '你是英国人，来上海工作三个月。', 'Nǐ shì Yīngguórén, lái Shànghǎi gōngzuò sān gè yuè.', 'You’re British, working in Shanghai for 3 months.'),
        l('⚡', '你觉得跟你老家比，这里的生活节奏快多了。', 'Nǐ juéde gēn nǐ lǎojiā bǐ, zhèlǐ de shēnghuó jiézòu kuài duō le.', 'You find life here much faster than back home.'),
        l('📱', '你觉得用手机付钱特别方便。', 'Nǐ juéde yòng shǒujī fù qián tèbié fāngbiàn.', 'You love how easy it is to pay by phone.'),
        l('❓', '问问她是哪儿人、来上海几年了、觉得上海怎么样。', 'Wènwen tā shì nǎr rén, lái Shànghǎi jǐ nián le, juéde Shànghǎi zěnmeyàng.', 'Ask where she’s from, how many years she’s been in Shanghai and what she thinks of it.'),
      ],
      console: [
        l('☕', '你是咖啡馆里坐在他旁边的年轻姑娘。', 'Nǐ shì kāfēiguǎn li zuò zài tā pángbiān de niánqīng gūniang.', 'You’re the young woman next to him in a café.'),
        l('⛄', '我老家在哈尔滨，冬天零下三十度。', 'Wǒ lǎojiā zài Hā\'ěrbīn, dōngtiān língxià sānshí dù.', 'I’m from Harbin — it gets to minus 30 in winter.'),
        l('🌆', '我来上海工作五年了。', 'Wǒ lái Shànghǎi gōngzuò wǔ nián le.', 'I’ve been working in Shanghai for 5 years.'),
        l('💸', '上海什么都好，就是房租太贵，我一个月要付五千。', 'Shànghǎi shénme dōu hǎo, jiù shì fángzū tài guì, wǒ yí gè yuè yào fù wǔqiān.', 'Shanghai’s great, except the rent — I pay ¥5,000 a month.'),
      ],
      fields: [
        choice('country', 'b', COUNTRY_LABEL, [COUNTRIES.uk, COUNTRIES.ireland, COUNTRIES.us, COUNTRIES.australia, COUNTRIES.germany], 'uk'),
        multi('impressions', 'b', IMPRESSIONS_LABEL, [IMP.fastlife, IMP.phonepay, IMP.food, IMP.safe, IMP.crowded, IMP.traffic], ['fastlife', 'phonepay']),
        choice('hometown', 'a', w('她老家在哪儿？', 'Tā lǎojiā zài nǎr?', 'Where is she from?'), [
          o('harbin', '哈尔滨', "Hā'ěrbīn", 'Harbin'),
          o('shanghai', '上海', 'Shànghǎi', 'Shanghai'),
          o('beijing', '北京', 'Běijīng', 'Beijing'),
          o('qingdao', '青岛', 'Qīngdǎo', 'Qingdao'),
        ], 'harbin'),
        num('years', 'a', w('她来上海几年了？', 'Tā lái Shànghǎi jǐ nián le?', 'How many years has she been in Shanghai?'), '5', w('年', 'nián', 'years')),
        num('rent', 'a', w('她一个月房租多少？', 'Tā yí gè yuè fángzū duōshao?', 'How much is her rent a month?'), '5000', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('西湖边的老人', 'Xī Hú biān de lǎorén', 'An old man by West Lake'),
      card: [
        l('🥝', '你是新西兰人，第一次来中国。', 'Nǐ shì Xīnxīlánrén, dì yī cì lái Zhōngguó.', 'You’re from New Zealand; it’s your first time in China.'),
        l('📚', '你退休以前是老师。', 'Nǐ tuìxiū yǐqián shì lǎoshī.', 'You’re a retired teacher.'),
        l('🌆', '你觉得中国的城市特别大，而且很安全。', 'Nǐ juéde Zhōngguó de chéngshì tèbié dà, érqiě hěn ānquán.', 'You think Chinese cities are huge, and very safe.'),
        l('❓', '问问他每天早上在湖边做什么、几点来、以前做什么工作。', 'Wènwen tā měi tiān zǎoshang zài hú biān zuò shénme, jǐ diǎn lái, yǐqián zuò shénme gōngzuò.', 'Ask what he does by the lake every morning, what time he comes, and what his job was.'),
      ],
      console: [
        l('🌅', '你是西湖边的一位退休老人，在杭州住了一辈子。', 'Nǐ shì Xī Hú biān de yí wèi tuìxiū lǎorén, zài Hángzhōu zhù le yíbèizi.', 'You’re a retired man by West Lake who’s lived in Hangzhou all his life.'),
        l('🥋', '我每天早上六点来湖边打太极拳。', 'Wǒ měi tiān zǎoshang liù diǎn lái hú biān dǎ tàijíquán.', 'Every morning at 6 I come to the lake to do tai chi.'),
        l('🚂', '我年轻的时候是火车司机。', 'Wǒ niánqīng de shíhou shì huǒchē sījī.', 'When I was young I was a train driver.'),
        l('🍵', '杭州最有名的是西湖和龙井茶。', 'Hángzhōu zuì yǒumíng de shì Xī Hú hé Lóngjǐng chá.', 'Hangzhou is famous for West Lake and Longjing tea.'),
      ],
      fields: [
        choice('country', 'b', COUNTRY_LABEL, [COUNTRIES.nz, COUNTRIES.australia, COUNTRIES.uk, COUNTRIES.canada, COUNTRIES.ireland], 'nz'),
        multi('impressions', 'b', IMPRESSIONS_LABEL, [IMP.bigcities, IMP.safe, IMP.food, IMP.crowded, IMP.friendly, IMP.traffic], ['bigcities', 'safe']),
        choice('activity', 'a', w('他每天早上做什么？', 'Tā měi tiān zǎoshang zuò shénme?', 'What does he do every morning?'), [
          o('taichi', '打太极拳', 'dǎ tàijíquán', 'tai chi'),
          o('dance', '跳广场舞', 'tiào guǎngchǎngwǔ', 'square dancing'),
          o('run', '跑步', 'pǎobù', 'jogging'),
          o('fish', '钓鱼', 'diàoyú', 'fishing'),
        ], 'taichi'),
        time('when', 'a', w('他几点来湖边？', 'Tā jǐ diǎn lái hú biān?', 'What time does he come to the lake?'), '06:00'),
        choice('old_job', 'a', w('他年轻的时候做什么工作？', 'Tā niánqīng de shíhou zuò shénme gōngzuò?', 'What was his job when he was young?'), [
          o('train', '火车司机', 'huǒchē sījī', 'a train driver'),
          o('teacher', '老师', 'lǎoshī', 'a teacher'),
          o('taxi', '出租车司机', 'chūzūchē sījī', 'a taxi driver'),
          o('chef', '厨师', 'chúshī', 'a chef'),
        ], 'train'),
      ],
    },
    {
      id: 'r5',
      title: w('想练英语的大学生', 'Xiǎng liàn Yīngyǔ de dàxuéshēng', 'A student who wants to practise English'),
      card: [
        l('🗽', '你是美国人，来北京开五天的会。', 'Nǐ shì Měiguórén, lái Běijīng kāi wǔ tiān de huì.', 'You’re American, in Beijing for a 5-day conference.'),
        l('💻', '你是软件工程师。', 'Nǐ shì ruǎnjiàn gōngchéngshī.', 'You’re a software engineer.'),
        l('🚗', '你觉得北京的菜很好吃，但是堵车太厉害了。', 'Nǐ juéde Běijīng de cài hěn hǎochī, dànshì dǔchē tài lìhai le.', 'You think the food in Beijing is great, but the traffic is terrible.'),
        l('❓', '问问她学什么、几年级、以后有什么打算。', 'Wènwen tā xué shénme, jǐ niánjí, yǐhòu yǒu shénme dǎsuàn.', 'Ask what she studies, what year she’s in, and what her plans are.'),
      ],
      console: [
        l('🎓', '你是北京的大学生，想练练英语。', 'Nǐ shì Běijīng de dàxuéshēng, xiǎng liànlian Yīngyǔ.', 'You’re a Beijing university student keen to practise English.'),
        l('💻', '我是学计算机的，今年大三。', 'Wǒ shì xué jìsuànjī de, jīnnián dà sān.', 'I study computer science — I’m in my third year.'),
        l('🛫', '我明年想去美国读研究生。', 'Wǒ míngnián xiǎng qù Měiguó dú yánjiūshēng.', 'Next year I want to do a master’s in America.'),
        l('❓', '想问问他：美国的生活费贵不贵？', 'Xiǎng wènwen tā: Měiguó de shēnghuófèi guì bu guì?', 'You’d like to ask him: is living in America expensive?'),
      ],
      fields: [
        choice('country', 'b', COUNTRY_LABEL, [COUNTRIES.us, COUNTRIES.canada, COUNTRIES.uk, COUNTRIES.australia, COUNTRIES.germany], 'us'),
        multi('impressions', 'b', IMPRESSIONS_LABEL, [IMP.food, IMP.traffic, IMP.crowded, IMP.safe, IMP.fastlife, IMP.friendly], ['food', 'traffic']),
        choice('major', 'a', w('她学什么？', 'Tā xué shénme?', 'What does she study?'), [
          o('cs', '计算机', 'jìsuànjī', 'computer science'),
          o('english', '英语', 'Yīngyǔ', 'English'),
          o('medicine', '医学', 'yīxué', 'medicine'),
          o('law', '法律', 'fǎlǜ', 'law'),
        ], 'cs'),
        choice('year', 'a', w('她几年级？', 'Tā jǐ niánjí?', 'What year is she in?'), [
          o('y1', '大一', 'dà yī', 'first year'),
          o('y2', '大二', 'dà èr', 'second year'),
          o('y3', '大三', 'dà sān', 'third year'),
          o('y4', '大四', 'dà sì', 'fourth year'),
        ], 'y3'),
        choice('plan', 'a', w('她明年有什么打算？', 'Tā míngnián yǒu shénme dǎsuàn?', 'What’s her plan for next year?'), [
          o('us', '去美国读研究生', 'qù Měiguó dú yánjiūshēng', 'a master’s in America'),
          o('uk', '去英国读研究生', 'qù Yīngguó dú yánjiūshēng', 'a master’s in the UK'),
          o('job', '在北京找工作', 'zài Běijīng zhǎo gōngzuò', 'find a job in Beijing'),
          o('travel', '去国外旅游', 'qù guówài lǚyóu', 'travel abroad'),
        ], 'us'),
      ],
    },
  ],
};

// =====================================================================================
// Step 14 · ⭐ 写评价 — the hotel review form, filled in from what he says
// =====================================================================================

const GOOD = {
  staff: o('staff', '服务热情', 'fúwù rèqíng', 'friendly staff'),
  breakfast: o('breakfast', '早餐好吃', 'zǎocān hǎochī', 'a good breakfast'),
  location: o('location', '位置方便', 'wèizhì fāngbiàn', 'a handy location'),
  view: o('view', '江景漂亮', 'jiāngjǐng piàoliang', 'a lovely river view'),
  clean: o('clean', '房间干净', 'fángjiān gānjìng', 'clean rooms'),
  cheap: o('cheap', '价格便宜', 'jiàgé piányi', 'a good price'),
  bed: o('bed', '床很舒服', 'chuáng hěn shūfu', 'a comfy bed'),
};

const BAD = {
  noisy: o('noisy', '晚上太吵', 'wǎnshang tài chǎo', 'noisy at night'),
  dirty: o('dirty', '房间不干净', 'fángjiān bù gānjìng', 'the room wasn’t clean'),
  aircon: o('aircon', '空调坏了', 'kōngtiáo huài le', 'the air-con was broken'),
  wifi: o('wifi', '网速太慢', 'wǎngsù tài màn', 'slow Wi-Fi'),
  early: o('early', '早餐结束得太早', 'zǎocān jiéshù de tài zǎo', 'breakfast ends too early'),
  pricey: o('pricey', '价格太贵', 'jiàgé tài guì', 'too expensive'),
  overbooked: o('overbooked', '订了房却没有房间', 'dìng le fáng què méiyǒu fángjiān', 'booked, but no room'),
  far: o('far', '换的酒店太远', 'huàn de jiǔdiàn tài yuǎn', 'the other hotel was too far'),
};

const STARS_LABEL = w('他给几颗星？', 'Tā gěi jǐ kē xīng?', 'How many stars does he give?');
const GOOD_LABEL = w('满意的地方', 'Mǎnyì de dìfang', 'What was good?');
const BAD_LABEL = w('不满意的地方', 'Bù mǎnyì de dìfang', 'What wasn’t good?');

const REVIEW: ScenarioSpec = {
  id: 'sc-travel-review',
  kind: 'scenario',
  emoji: '⭐',
  category: 'travel',
  travel_step: 14,
  title: 'Hotel feedback',
  title_zh: '写评价',
  level: 'intermediate',
  topic: 'Giving feedback: star ratings, what was good and bad',
  summary: 'Checking out: tell the manager how your stay was — she fills in the hotel’s review form from what you say (stars, good, bad), and you note what she offers to make up for it.',
  role_names: { a: 'Guest', b: 'Hotel manager' },
  tutor_role: 'b',
  roles: { a: w('客人', 'kèrén', 'Guest'), b: w('酒店经理', 'jiǔdiàn jīnglǐ', 'Hotel manager') },
  setup: {
    a: w('你要退房了，经理请你说说住得怎么样。说说你给几颗星、哪儿好、哪儿不好，再记下她给你的补偿或者优惠。', 'Nǐ yào tuìfáng le, jīnglǐ qǐng nǐ shuōshuo zhù de zěnmeyàng. Shuōshuo nǐ gěi jǐ kē xīng, nǎr hǎo, nǎr bù hǎo, zài jìxià tā gěi nǐ de bǔcháng huòzhě yōuhuì.', 'You’re checking out and the manager asks how your stay was. Give your star rating, say what was good and what wasn’t, then note what she offers you.'),
    b: w('你是酒店经理。客人要退房了，按他说的填好评价表：几颗星、哪些地方好、哪些不好，再告诉他酒店能为他做什么。', 'Nǐ shì jiǔdiàn jīnglǐ. Kèrén yào tuìfáng le, àn tā shuō de tián hǎo píngjiàbiǎo: jǐ kē xīng, nǎxiē dìfang hǎo, nǎxiē bù hǎo, zài gàosu tā jiǔdiàn néng wèi tā zuò shénme.', 'You’re the hotel manager. A guest is checking out: fill in the review form from what he says — stars, what was good, what wasn’t — then tell him what the hotel can do for him.'),
  },
  phrases: {
    a: [
      w('这次旅行让我印象最深的是江边的夜景。', 'Zhè cì lǚxíng ràng wǒ yìnxiàng zuì shēn de shì jiāngbiān de yèjǐng.', 'What struck me most on this trip was the river at night.'),
      w('总的来说，我很满意。', 'Zǒng de lái shuō, wǒ hěn mǎnyì.', 'All in all, I’m very happy.'),
      w('服务员都很热情。', 'Fúwùyuán dōu hěn rèqíng.', 'The staff were all really friendly.'),
      w('晚上有点儿吵，我没睡好。', 'Wǎnshang yǒudiǎnr chǎo, wǒ méi shuì hǎo.', 'It was a bit noisy at night — I didn’t sleep well.'),
      w('房间不太干净。', 'Fángjiān bú tài gānjìng.', 'The room wasn’t very clean.'),
      w('我会推荐给朋友的。', 'Wǒ huì tuījiàn gěi péngyou de.', 'I’ll recommend it to my friends.'),
      w('我想发个朋友圈。', 'Wǒ xiǎng fā gè péngyouquān.', 'I’d like to post about it on WeChat Moments.'),
    ],
    b: [
      w('您这次住得怎么样？', 'Nín zhè cì zhù de zěnmeyàng?', 'How was your stay?'),
      w('您给我们打几颗星？', 'Nín gěi wǒmen dǎ jǐ kē xīng?', 'How many stars would you give us?'),
      w('您最满意的是哪方面？', 'Nín zuì mǎnyì de shì nǎ fāngmiàn?', 'What were you happiest with?'),
      w('有什么需要改进的地方吗？', 'Yǒu shénme xūyào gǎijìn de dìfang ma?', 'Is there anything we could do better?'),
      w('真不好意思，给您添麻烦了。', 'Zhēn bù hǎoyìsi, gěi nín tiān máfan le.', 'I’m so sorry for the trouble.'),
      w('欢迎下次再来！', 'Huānyíng xià cì zài lái!', 'Do come again!'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('四颗星', 'Sì kē xīng', 'Four stars'),
      card: [
        l('🏨', '你住了三个晚上，给四颗星。', 'Nǐ zhù le sān gè wǎnshang, gěi sì kē xīng.', 'You stayed 3 nights. Give it 4 stars.'),
        l('👍', '好的地方：服务员很热情，早餐很好吃。', 'Hǎo de dìfang: fúwùyuán hěn rèqíng, zǎocān hěn hǎochī.', 'Good: the staff were friendly and breakfast was great.'),
        l('👎', '不好的地方：房间对着马路，晚上很吵。', 'Bù hǎo de dìfang: fángjiān duìzhe mǎlù, wǎnshang hěn chǎo.', 'Not so good: your room faced the street and it was noisy at night.'),
        l('📝', '记下经理给你的优惠。', 'Jìxià jīnglǐ gěi nǐ de yōuhuì.', 'Note what the manager offers you.'),
      ],
      console: [
        l('📋', '评价表：星级、满意的地方、不满意的地方。', 'Píngjiàbiǎo: xīngjí, mǎnyì de dìfang, bù mǎnyì de dìfang.', 'Review form: stars, what was good, what wasn’t.'),
        l('🤫', '客人说吵的话：下次给他安排朝院子的安静房间。', 'Kèrén shuō chǎo dehuà: xià cì gěi tā ānpái cháo yuànzi de ānjìng fángjiān.', 'If he says it was noisy: next time he gets a quiet room facing the courtyard.'),
        l('🎁', '老客人下次入住打八折。', 'Lǎo kèrén xià cì rùzhù dǎ bā zhé.', 'Returning guests get 20% off their next stay.'),
      ],
      fields: [
        num('stars', 'b', STARS_LABEL, '4', STARS),
        multi('good', 'b', GOOD_LABEL, [GOOD.staff, GOOD.breakfast, GOOD.location, GOOD.view, GOOD.clean], ['staff', 'breakfast']),
        multi('bad', 'b', BAD_LABEL, [BAD.noisy, BAD.dirty, BAD.aircon, BAD.wifi, BAD.pricey], ['noisy']),
        choice('discount', 'a', w('下次有什么优惠？', 'Xià cì yǒu shénme yōuhuì?', 'What’s the offer for next time?'), [
          o('off20', '打八折', 'dǎ bā zhé', '20% off'),
          o('off10', '打九折', 'dǎ jiǔ zhé', '10% off'),
          o('night', '免费住一晚', 'miǎnfèi zhù yì wǎn', 'a free night'),
          o('breakfast', '免费早餐', 'miǎnfèi zǎocān', 'free breakfast'),
        ], 'off20'),
        choice('room', 'a', w('下次给你什么房间？', 'Xià cì gěi nǐ shénme fángjiān?', 'What room will you get next time?'), [
          o('courtyard', '朝院子的安静房间', 'cháo yuànzi de ānjìng fángjiān', 'a quiet room facing the courtyard'),
          o('high', '高楼层的房间', 'gāo lóucéng de fángjiān', 'a room on a high floor'),
          o('big', '大一点的房间', 'dà yìdiǎn de fángjiān', 'a bigger room'),
          o('river', '江景房', 'jiāngjǐngfáng', 'a river-view room'),
        ], 'courtyard'),
      ],
    },
    {
      id: 'r2',
      title: w('两颗星', 'Liǎng kē xīng', 'Two stars'),
      card: [
        l('🏨', '你住了两个晚上，给两颗星。', 'Nǐ zhù le liǎng gè wǎnshang, gěi liǎng kē xīng.', 'You stayed 2 nights. Give it 2 stars.'),
        l('👍', '好的地方：位置很方便，就在地铁站旁边。', 'Hǎo de dìfang: wèizhì hěn fāngbiàn, jiù zài dìtiězhàn pángbiān.', 'Good: the location — right next to the metro.'),
        l('👎', '不好的地方：空调坏了，房间也不干净。', 'Bù hǎo de dìfang: kōngtiáo huài le, fángjiān yě bù gānjìng.', 'Bad: the air-con was broken and the room wasn’t clean.'),
        l('❓', '问问酒店能怎么补偿你。', 'Wènwen jiǔdiàn néng zěnme bǔcháng nǐ.', 'Ask what the hotel can do to make up for it.'),
      ],
      console: [
        l('📋', '前台有记录，空调的问题确实是我们的错。', 'Qiántái yǒu jìlù, kōngtiáo de wèntí quèshí shì wǒmen de cuò.', 'The front desk logged it: the air-con really was our fault.'),
        l('💴', '可以退一晚的房费：380块。', 'Kěyǐ tuì yì wǎn de fángfèi: sānbǎi bāshí kuài.', 'We can refund one night: ¥380.'),
        l('🔁', '他不要退钱的话，也可以下次免费住一晚。', 'Tā bú yào tuì qián dehuà, yě kěyǐ xià cì miǎnfèi zhù yì wǎn.', 'If he’d rather not have a refund, he can have a free night next time.'),
      ],
      fields: [
        num('stars', 'b', STARS_LABEL, '2', STARS),
        multi('good', 'b', GOOD_LABEL, [GOOD.location, GOOD.staff, GOOD.breakfast, GOOD.view, GOOD.cheap], ['location']),
        multi('bad', 'b', BAD_LABEL, [BAD.aircon, BAD.dirty, BAD.noisy, BAD.wifi, BAD.pricey], ['aircon', 'dirty']),
        num('refund', 'a', w('可以退多少钱？', 'Kěyǐ tuì duōshao qián?', 'How much can they refund?'), '380', YUAN),
        choice('instead', 'a', w('不退钱的话，还可以怎么样？', 'Bú tuì qián dehuà, hái kěyǐ zěnmeyàng?', 'What’s the option instead of a refund?'), [
          o('night', '下次免费住一晚', 'xià cì miǎnfèi zhù yì wǎn', 'a free night next time'),
          o('dinner', '免费吃一顿晚饭', 'miǎnfèi chī yí dùn wǎnfàn', 'a free dinner'),
          o('upgrade', '升级到套房', 'shēngjí dào tàofáng', 'an upgrade to a suite'),
          o('gift', '送一个礼物', 'sòng yí gè lǐwù', 'a gift'),
        ], 'night'),
      ],
    },
    {
      id: 'r3',
      title: w('发朋友圈', 'Fā péngyouquān', 'A post on WeChat Moments'),
      card: [
        l('🏨', '你住了四个晚上，给五颗星。', 'Nǐ zhù le sì gè wǎnshang, gěi wǔ kē xīng.', 'You stayed 4 nights. Give it 5 stars.'),
        l('👍', '最好的地方：江景特别漂亮，床也很舒服。', 'Zuì hǎo de dìfang: jiāngjǐng tèbié piàoliang, chuáng yě hěn shūfu.', 'Best things: the gorgeous river view, and a really comfy bed.'),
        l('📱', '你要发朋友圈，问问酒店有没有活动。', 'Nǐ yào fā péngyouquān, wènwen jiǔdiàn yǒu méiyǒu huódòng.', 'You’re going to post on WeChat Moments — ask if the hotel has an offer for that.'),
      ],
      console: [
        l('📱', '发朋友圈带上酒店的位置，集满二十个赞，送一份下午茶。', 'Fā péngyouquān dài shang jiǔdiàn de wèizhì, jí mǎn èrshí gè zàn, sòng yí fèn xiàwǔchá.', 'Post on Moments tagged with the hotel and get 20 likes: a free afternoon tea.'),
        l('🍰', '下午茶在三楼，下午两点到五点。', 'Xiàwǔchá zài sān lóu, xiàwǔ liǎng diǎn dào wǔ diǎn.', 'Afternoon tea is on the 3rd floor, 2 to 5 pm.'),
        l('🐼', '集满五十个赞，再送一个熊猫玩具。', 'Jí mǎn wǔshí gè zàn, zài sòng yí gè xióngmāo wánjù.', 'At 50 likes, a toy panda as well.'),
      ],
      fields: [
        num('stars', 'b', STARS_LABEL, '5', STARS),
        multi('good', 'b', GOOD_LABEL, [GOOD.view, GOOD.bed, GOOD.staff, GOOD.breakfast, GOOD.cheap, GOOD.location], ['view', 'bed']),
        num('likes', 'a', w('集多少个赞能送下午茶？', 'Jí duōshao gè zàn néng sòng xiàwǔchá?', 'How many likes for the afternoon tea?'), '20', w('个赞', 'gè zàn', 'likes')),
        num('floor', 'a', w('下午茶在几楼？', 'Xiàwǔchá zài jǐ lóu?', 'Which floor is the afternoon tea on?'), '3', w('楼', 'lóu', 'floor')),
        time('ends', 'a', w('下午茶几点结束？', 'Xiàwǔchá jǐ diǎn jiéshù?', 'What time does afternoon tea end?'), '17:00'),
      ],
    },
    {
      id: 'r4',
      title: w('三颗星', 'Sān kē xīng', 'Three stars'),
      card: [
        l('🏨', '你住了一个星期，给三颗星。', 'Nǐ zhù le yí gè xīngqī, gěi sān kē xīng.', 'You stayed a week. Give it 3 stars.'),
        l('👍', '好的地方：房间干净，价格便宜。', 'Hǎo de dìfang: fángjiān gānjìng, jiàgé piányi.', 'Good: clean rooms and a good price.'),
        l('👎', '不好的地方：网速太慢；早餐结束得太早，你总是赶不上。', 'Bù hǎo de dìfang: wǎngsù tài màn; zǎocān jiéshù de tài zǎo, nǐ zǒngshì gǎn bu shàng.', 'Bad: the Wi-Fi is slow, and breakfast ends too early — you kept missing it.'),
      ],
      console: [
        l('🍳', '早餐平时到九点，周末到十点半。', 'Zǎocān píngshí dào jiǔ diǎn, zhōumò dào shí diǎn bàn.', 'Breakfast runs till 9 on weekdays and till 10:30 at weekends.'),
        l('🥡', '起得晚的话，前一天晚上跟前台说，可以给他准备早餐盒。', 'Qǐ de wǎn dehuà, qián yì tiān wǎnshang gēn qiántái shuō, kěyǐ gěi tā zhǔnbèi zǎocānhé.', 'Late risers can ask reception the night before for a breakfast box.'),
        l('📶', '网慢的话，可以换到十楼以上，那边信号好。', 'Wǎng màn dehuà, kěyǐ huàn dào shí lóu yǐshàng, nàbiān xìnhào hǎo.', 'If the Wi-Fi is slow, he can move above the 10th floor — the signal is better there.'),
      ],
      fields: [
        num('stars', 'b', STARS_LABEL, '3', STARS),
        multi('good', 'b', GOOD_LABEL, [GOOD.clean, GOOD.cheap, GOOD.staff, GOOD.location, GOOD.view], ['clean', 'cheap']),
        multi('bad', 'b', BAD_LABEL, [BAD.wifi, BAD.early, BAD.noisy, BAD.dirty, BAD.pricey], ['wifi', 'early']),
        time('weekend', 'a', w('周末早餐到几点？', 'Zhōumò zǎocān dào jǐ diǎn?', 'Till what time is breakfast at weekends?'), '10:30'),
        choice('box', 'a', w('想要早餐盒怎么办？', 'Xiǎng yào zǎocānhé zěnme bàn?', 'How do you get a breakfast box?'), [
          o('night', '前一天晚上跟前台说', 'qián yì tiān wǎnshang gēn qiántái shuō', 'tell reception the night before'),
          o('morning', '当天早上打电话', 'dàngtiān zǎoshang dǎ diànhuà', 'phone that morning'),
          o('app', '在手机上订', 'zài shǒujī shang dìng', 'order on your phone'),
          o('none', '没有早餐盒', 'méiyǒu zǎocānhé', 'there are no breakfast boxes'),
        ], 'night'),
      ],
    },
    {
      id: 'r5',
      title: w('订了房却没有房间', 'Dìng le fáng què méiyǒu fángjiān', 'Booked, but no room'),
      card: [
        l('😡', '你订了三个晚上，可是第一天晚上酒店没有房间了，把你送到了另一家酒店。', 'Nǐ dìng le sān gè wǎnshang, kěshì dì yī tiān wǎnshang jiǔdiàn méiyǒu fángjiān le, bǎ nǐ sòng dào le lìng yì jiā jiǔdiàn.', 'You booked 3 nights, but on the first night they had no room and sent you to another hotel.'),
        l('🚕', '那家酒店很远，你打车花了六十块。', 'Nà jiā jiǔdiàn hěn yuǎn, nǐ dǎchē huā le liùshí kuài.', 'That hotel was far away — the taxi cost you ¥60.'),
        l('⭐', '给一颗星。', 'Gěi yì kē xīng.', 'Give it 1 star.'),
        l('❓', '问问酒店怎么解决。', 'Wènwen jiǔdiàn zěnme jiějué.', 'Ask how the hotel will put it right.'),
      ],
      console: [
        l('🙇', '那天确实超订了，是我们的错。', 'Nà tiān quèshí chāodìng le, shì wǒmen de cuò.', 'We did overbook that night — our fault.'),
        l('💴', '第一晚的房费420块全退，打车的钱也给他报销。', 'Dì yī wǎn de fángfèi sìbǎi èrshí kuài quán tuì, dǎchē de qián yě gěi tā bàoxiāo.', 'We refund the first night in full, ¥420, and pay back his taxi fare.'),
        l('🎁', '再送一张五百块的代金券，一年内有效。', 'Zài sòng yì zhāng wǔbǎi kuài de dàijīnquàn, yì nián nèi yǒuxiào.', 'Plus a ¥500 voucher, valid for a year.'),
      ],
      fields: [
        num('stars', 'b', STARS_LABEL, '1', STARS),
        multi('bad', 'b', BAD_LABEL, [BAD.overbooked, BAD.far, BAD.dirty, BAD.noisy, BAD.pricey], ['overbooked', 'far']),
        num('taxi', 'b', w('他打车花了多少钱？', 'Tā dǎchē huā le duōshao qián?', 'How much did his taxi cost?'), '60', YUAN),
        num('refund', 'a', w('房费退多少？', 'Fángfèi tuì duōshao?', 'How much of the room rate is refunded?'), '420', YUAN),
        num('voucher', 'a', w('代金券多少钱？', 'Dàijīnquàn duōshao qián?', 'How much is the voucher worth?'), '500', YUAN),
      ],
    },
  ],
};

/** The travel games, in the order of a trip (steps 6 and 11 are the older Didi / hotel and haggle games). */
export const TRAVEL_SCENARIOS: ScenarioSpec[] = [
  ITINERARY,
  TRAIN_BOOKING,
  CHECKIN,
  IMMIGRATION,
  ARRIVAL,
  HSR,
  SIGHTS,
  GUIDE,
  SNACKS,
  PROBLEMS,
  CHAT,
  REVIEW,
];
