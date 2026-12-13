/**
 * 📍 Let's meet (约个时间见面) — the content (DATA; the rules are in ./meet.ts). Things to do together, the (fictional)
 * places they happen at with their meeting spots, things to bring and why, what the friend's diary is busy with, three
 * levels (easy → hard) and both phrasebooks. The card lines themselves are built per deal (`meetDeal`).
 *
 * Pinyin follows the card standard: tone marks, spaces between words, names capitalised, 一 / 不 written with their tone
 * changes in the phrasebooks (the deal's lines get theirs from `applyYiBuToneChanges`).
 */

import type { ActivityWord, MeetSpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });

export const MEET_SPEC: MeetSpec = {
  id: 'meet-friend',
  kind: 'meet',
  emoji: '📍',
  title: 'Let’s meet',
  title_zh: '约个时间见面',
  level: 'elementary',
  topic: 'Making plans',
  category: 'social',
  summary: 'One invites a friend out with a plan card — what, which day, what time, where and exactly where to meet; the friend checks the diary, says when they’re busy, and writes the plan down. Then both check it.',
  role_names: { a: 'Inviter', b: 'Friend' },
  tutor_role: 'b',
  plans: [
    { id: 'film', emoji: '🎬', ...w('看电影', 'kàn diànyǐng', 'see a film'), places: ['star-cinema', 'east-cinema'], times: ['14:00', '15:30', '18:30', '19:00', '19:15', '19:30', '20:00', '21:00'], period: 'evening' },
    { id: 'coffee', emoji: '☕', ...w('喝咖啡', 'hē kāfēi', 'have a coffee'), places: ['corner-cafe', 'deer-cafe'], times: ['10:00', '10:30', '11:30', '14:00', '14:30', '15:00', '15:15', '16:00'], period: 'afternoon' },
    { id: 'hotpot', emoji: '🍲', ...w('吃火锅', 'chī huǒguō', 'have hotpot'), places: ['wang-hotpot', 'sichuan-hotpot'], times: ['11:00', '12:00', '17:30', '18:00', '18:30', '19:00', '19:15', '20:00'], period: 'evening' },
    { id: 'park', emoji: '🌳', ...w('逛公园', 'guàng gōngyuán', 'go for a walk in the park'), places: ['people-park', 'lake-park'], times: ['09:00', '09:30', '10:00', '10:30', '11:00', '15:00', '16:00', '16:30'], period: 'morning' },
    { id: 'museum', emoji: '🏛', ...w('去博物馆', 'qù bówùguǎn', 'go to the museum'), places: ['city-museum', 'science-museum'], times: ['09:30', '10:00', '10:30', '11:00', '14:00', '14:15', '15:00', '16:00'], period: 'afternoon' },
    { id: 'shopping', emoji: '🛍', ...w('逛街', 'guàngjiē', 'go shopping'), places: ['east-mall', 'walk-street'], times: ['10:00', '10:30', '11:00', '11:30', '14:00', '14:30', '15:00', '16:00', '19:00'], period: 'afternoon' },
  ],
  places: [
    {
      id: 'star-cinema', emoji: '🎬', ...w('星光电影院', 'Xīngguāng Diànyǐngyuàn', 'Starlight Cinema'),
      spots: [
        { id: 'star-door', ...w('电影院门口', 'diànyǐngyuàn ménkǒu', 'outside the cinema') },
        { id: 'star-tickets', ...w('售票处', 'shòupiàochù', 'at the ticket desk') },
        { id: 'star-metro', ...w('地铁站A出口', 'dìtiězhàn A chūkǒu', 'at Exit A of the metro station') },
      ],
    },
    {
      id: 'east-cinema', emoji: '🎞', ...w('东方影城', 'Dōngfāng Yǐngchéng', 'Eastern Cineplex'),
      spots: [
        { id: 'east-cinema-door', ...w('影城门口', 'yǐngchéng ménkǒu', 'outside the cineplex') },
        { id: 'east-cinema-hall', ...w('一楼大厅', 'yī lóu dàtīng', 'in the hall on the ground floor') },
        { id: 'east-cinema-metro', ...w('地铁站B出口', 'dìtiězhàn B chūkǒu', 'at Exit B of the metro station') },
      ],
    },
    {
      id: 'corner-cafe', emoji: '☕', ...w('街角咖啡店', 'Jiējiǎo Kāfēidiàn', 'Corner Café'),
      spots: [
        { id: 'corner-inside', ...w('咖啡店里面', 'kāfēidiàn lǐmiàn', 'inside the café') },
        { id: 'corner-door', ...w('咖啡店门口', 'kāfēidiàn ménkǒu', 'outside the café') },
        { id: 'corner-bus', ...w('公交站', 'gōngjiāozhàn', 'at the bus stop') },
      ],
    },
    {
      id: 'deer-cafe', emoji: '🦌', ...w('小鹿咖啡', 'Xiǎolù Kāfēi', 'Little Deer Coffee'),
      spots: [
        { id: 'deer-inside', ...w('店里面', 'diàn lǐmiàn', 'inside') },
        { id: 'deer-window', ...w('靠窗的位子', 'kào chuāng de wèizi', 'at a table by the window') },
        { id: 'deer-door', ...w('店门口', 'diàn ménkǒu', 'outside the door') },
      ],
    },
    {
      id: 'wang-hotpot', emoji: '🍲', ...w('老王火锅', 'Lǎo Wáng Huǒguō', 'Old Wang’s Hotpot'),
      spots: [
        { id: 'wang-door', ...w('火锅店门口', 'huǒguōdiàn ménkǒu', 'outside the hotpot place') },
        { id: 'wang-inside', ...w('店里面', 'diàn lǐmiàn', 'inside — whoever gets there first gets a table') },
        { id: 'wang-metro', ...w('地铁站C出口', 'dìtiězhàn C chūkǒu', 'at Exit C of the metro station') },
      ],
    },
    {
      id: 'sichuan-hotpot', emoji: '🌶', ...w('老四川火锅', 'Lǎo Sìchuān Huǒguō', 'Old Sichuan Hotpot'),
      spots: [
        { id: 'sichuan-door', ...w('店门口', 'diàn ménkǒu', 'outside the door') },
        { id: 'sichuan-crossing', ...w('路口', 'lùkǒu', 'at the crossing') },
      ],
    },
    {
      id: 'people-park', emoji: '🌳', ...w('人民公园', 'Rénmín Gōngyuán', 'People’s Park'),
      spots: [
        { id: 'people-south', ...w('南门', 'nánmén', 'at the south gate') },
        { id: 'people-north', ...w('北门', 'běimén', 'at the north gate') },
        { id: 'people-lake', ...w('湖边', 'húbiān', 'by the lake') },
      ],
    },
    {
      id: 'lake-park', emoji: '🦆', ...w('湖滨公园', 'Húbīn Gōngyuán', 'Lakeside Park'),
      spots: [
        { id: 'lake-east', ...w('东门', 'dōngmén', 'at the east gate') },
        { id: 'lake-carpark', ...w('停车场', 'tíngchēchǎng', 'in the car park') },
        { id: 'lake-tree', ...w('大树下面', 'dà shù xiàmiàn', 'under the big tree') },
      ],
    },
    {
      id: 'city-museum', emoji: '🏛', ...w('市博物馆', 'Shì Bówùguǎn', 'City Museum'),
      spots: [
        { id: 'museum-door', ...w('博物馆门口', 'bówùguǎn ménkǒu', 'outside the museum') },
        { id: 'museum-tickets', ...w('售票处', 'shòupiàochù', 'at the ticket desk') },
        { id: 'museum-metro', ...w('地铁站D出口', 'dìtiězhàn D chūkǒu', 'at Exit D of the metro station') },
      ],
    },
    {
      id: 'science-museum', emoji: '🔭', ...w('科技馆', 'Kējìguǎn', 'Science Museum'),
      spots: [
        { id: 'science-door', ...w('科技馆门口', 'kējìguǎn ménkǒu', 'outside the science museum') },
        { id: 'science-hall', ...w('一楼大厅', 'yī lóu dàtīng', 'in the hall on the ground floor') },
      ],
    },
    {
      id: 'east-mall', emoji: '🛍', ...w('东方商场', 'Dōngfāng Shāngchǎng', 'Eastern Mall'),
      spots: [
        { id: 'mall-door', ...w('商场门口', 'shāngchǎng ménkǒu', 'outside the mall') },
        { id: 'mall-cafe', ...w('一楼咖啡店', 'yī lóu kāfēidiàn', 'in the café on the ground floor') },
        { id: 'mall-metro', ...w('地铁站A出口', 'dìtiězhàn A chūkǒu', 'at Exit A of the metro station') },
      ],
    },
    {
      id: 'walk-street', emoji: '🚶', ...w('步行街', 'Bùxíngjiē', 'the pedestrian street'),
      spots: [
        { id: 'street-crossing', ...w('路口', 'lùkǒu', 'at the crossing') },
        { id: 'street-clock', ...w('大钟下面', 'dà zhōng xiàmiàn', 'under the big clock') },
      ],
    },
  ],
  things: [
    { id: 'umbrella', emoji: '☂️', ...w('伞', 'sǎn', 'an umbrella'), why: w('天气预报说会下雨', 'tiānqì yùbào shuō huì xià yǔ', 'the forecast says rain') },
    { id: 'jacket', emoji: '🧥', ...w('外套', 'wàitào', 'a jacket'), why: w('天气预报说会降温', 'tiānqì yùbào shuō huì jiàngwēn', 'the forecast says it’ll get colder') },
    { id: 'student-card', emoji: '🎓', ...w('学生证', 'xuéshēngzhèng', 'their student card'), why: w('学生票便宜一半', 'xuéshēng piào piányi yíbàn', 'student tickets are half price'), plans: ['film', 'museum'] },
    { id: 'id-card', emoji: '🪪', ...w('身份证', 'shēnfènzhèng', 'their ID card'), why: w('进门要看身份证', 'jìn mén yào kàn shēnfènzhèng', 'they check ID at the door'), plans: ['museum'] },
    { id: 'water', emoji: '💧', ...w('水', 'shuǐ', 'some water'), why: w('我们要走很多路', 'wǒmen yào zǒu hěn duō lù', 'we’ll walk a lot'), plans: ['park', 'shopping', 'museum'] },
    { id: 'cash', emoji: '🪙', ...w('零钱', 'língqián', 'some small change'), why: w('那儿只收现金', 'nàr zhǐ shōu xiànjīn', 'they only take cash there'), plans: ['hotpot', 'park'] },
    { id: 'power-bank', emoji: '🔋', ...w('充电宝', 'chōngdiànbǎo', 'a power bank'), why: w('我们要玩一天', 'wǒmen yào wán yì tiān', 'we’ll be out all day'), plans: ['shopping', 'park'] },
  ],
  busy: [
    w('上课', 'shàngkè', 'class'),
    w('加班', 'jiābān', 'working late'),
    w('开会', 'kāihuì', 'a meeting'),
    w('看牙医', 'kàn yáyī', 'the dentist'),
    w('健身', 'jiànshēn', 'the gym'),
    w('陪妈妈', 'péi māma', 'time with Mum'),
    w('上钢琴课', 'shàng gāngqín kè', 'a piano lesson'),
    w('同事聚餐', 'tóngshì jùcān', 'dinner with colleagues'),
    w('打篮球', 'dǎ lánqiú', 'basketball'),
  ],
  levels: [
    {
      title: w('约朋友', 'yuē péngyou', 'Make a plan'),
      days: 'week',
      spot: false,
      bring: 'never',
      clash: false,
      patterns: ['plain', 'plain', 'two_times'],
    },
    {
      title: w('在哪儿见？', 'Zài nǎr jiàn?', 'Where shall we meet?'),
      days: 'week',
      spot: true,
      bring: 'never',
      clash: true,
      patterns: ['day_clash', 'time_clash'],
    },
    {
      title: w('下个星期见', 'xià gè xīngqī jiàn', 'See you next week'),
      days: 'relative',
      spot: true,
      bring: 'always',
      clash: true,
      patterns: ['day_clash', 'time_clash', 'two_times', 'range', 'weekend'],
    },
  ],
  inviter_phrases: [
    w('你什么时候有空？', 'Nǐ shénme shíhou yǒu kòng?', 'When are you free?'),
    w('我们一起去看电影吧！', 'Wǒmen yìqǐ qù kàn diànyǐng ba!', 'Let’s go and see a film!'),
    w('星期六下午你有空吗？', 'Xīngqīliù xiàwǔ nǐ yǒu kòng ma?', 'Are you free on Saturday afternoon?'),
    w('三点怎么样？', 'Sān diǎn zěnmeyàng?', 'How about three o’clock?'),
    w('那天不行的话，星期天也可以。', 'Nà tiān bù xíng de huà, xīngqītiān yě kěyǐ.', 'If that day doesn’t work, Sunday is fine too.'),
    w('我们在哪儿见？', 'Wǒmen zài nǎr jiàn?', 'Where shall we meet?'),
    w('我们在地铁站A出口见吧。', 'Wǒmen zài dìtiězhàn A chūkǒu jiàn ba.', 'Let’s meet at Exit A of the metro station.'),
    w('下午都可以。', 'Xiàwǔ dōu kěyǐ.', 'Any time in the afternoon is fine.'),
    w('记得带伞。', 'Jìde dài sǎn.', 'Remember to bring an umbrella.'),
    w('好，不见不散！', 'Hǎo, bú jiàn bú sàn!', 'Great — see you there!'),
  ],
  friend_phrases: [
    w('好啊！哪天？', 'Hǎo a! Nǎ tiān?', 'Sure! Which day?'),
    w('几点？', 'Jǐ diǎn?', 'What time?'),
    w('那天我有事。', 'Nà tiān wǒ yǒu shì.', 'I’m busy that day.'),
    w('那天我不行，星期天可以吗？', 'Nà tiān wǒ bù xíng, xīngqītiān kěyǐ ma?', 'That day doesn’t work for me — is Sunday OK?'),
    w('三点我要上课，改到五点吧。', 'Sān diǎn wǒ yào shàngkè, gǎi dào wǔ diǎn ba.', 'I have class at three — let’s make it five.'),
    w('我们在哪儿见？', 'Wǒmen zài nǎr jiàn?', 'Where shall we meet?'),
    w('在门口见还是在里面见？', 'Zài ménkǒu jiàn háishi zài lǐmiàn jiàn?', 'Meet outside or inside?'),
    w('要带什么吗？', 'Yào dài shénme ma?', 'Should I bring anything?'),
    w('你是说下个星期三吗？', 'Nǐ shì shuō xià gè xīngqīsān ma?', 'You mean next Wednesday?'),
    w('我确认一下：星期六下午三点，电影院门口见。', 'Wǒ quèrèn yíxià: xīngqīliù xiàwǔ sān diǎn, diànyǐngyuàn ménkǒu jiàn.', 'Let me check: Saturday at 3 pm, outside the cinema.'),
    w('好的，不见不散！', 'Hǎo de, bú jiàn bú sàn!', 'OK — see you there!'),
  ],
};

/** The 📍 Let's meet specs (they join the catalogue). */
export const MEET_SPECS: MeetSpec[] = [MEET_SPEC];
