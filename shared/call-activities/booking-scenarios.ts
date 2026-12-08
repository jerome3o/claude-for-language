/**
 * 📞 Book by phone (打电话预订) — the scenarios (DATA; the rules are in ./booking.ts). Each is a fictional
 * place with its booking form (the fields and their options) and a ladder of calls, easy → hard: first
 * the day, the time, how many and the name; then a phone number, a spelled surname, seats and allergies
 * with a first choice that is already full; then dishes to order ahead, a birthday cake, an extra bed…
 * The details of each call are dealt per session (`bookingDeal`), so the same call plays differently.
 *
 * Card lines are templates: `{x}` is the dealt value (a day, a time, a number) in hanzi / pinyin / English.
 * Pinyin follows the card standard (tone marks, words joined, 一 / 不 tone changes written).
 */

import type { ActivityWord, BookingField, BookingSpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });

const SURNAME: BookingField = { id: 'surname', type: 'surname', label: w('姓', 'xìng', 'Surname'), say: w('我姓{x}。', 'Wǒ xìng {x}.', 'Book it under the name {x}.') };
const PHONE: BookingField = { id: 'phone', type: 'phone', label: w('电话', 'diànhuà', 'Phone'), say: w('我的电话是{x}。', 'Wǒ de diànhuà shì {x}.', 'My number is {x}.') };
const IF_NOT = w('没有的话，{x}也行', 'méiyǒu de huà, {x} yě xíng', 'if not, {x} is fine too');
const AHEAD = w('要提前一天订', 'yào tíqián yì tiān dìng', 'order a day ahead');

/** 竹园饭店 — book a table. */
const RESTAURANT: BookingSpec = {
  id: 'booking-restaurant',
  kind: 'booking',
  title: 'Book a table by phone',
  title_zh: '打电话订位',
  level: 'elementary',
  topic: 'Restaurant booking',
  summary: 'One calls a restaurant to book a table, the other takes the call with the booking screen: the day, the time, how many, the name — then a phone number, seats, allergies and dishes to order ahead.',
  role_names: { a: 'Caller', b: 'Restaurant' },
  tutor_role: 'b',
  venue: 'restaurant',
  business: w('竹园饭店', 'Zhúyuán Fàndiàn', 'Bamboo Garden Restaurant'),
  window: 7,
  fields: [
    { id: 'day', type: 'day', label: w('日期', 'rìqī', 'Date'), say: w('想订{x}的位子', 'xiǎng dìng {x} de wèizi', 'a table for {x}') },
    {
      id: 'time',
      type: 'time',
      label: w('时间', 'shíjiān', 'Time'),
      say: w('{x}', '{x}', 'at {x}'),
      flex_say: w('{x}也可以', '{x} yě kěyǐ', '{x} is fine too'),
      slots: ['11:30', '12:00', '12:30', '13:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'],
      grid: true,
    },
    { id: 'party', type: 'count', label: w('人数', 'rénshù', 'Party size'), say: w('一共{x}个人', 'yígòng {x} gè rén', '{x} people'), min: 1, max: 12 },
    SURNAME,
    PHONE,
    {
      id: 'seating',
      type: 'choice',
      label: w('座位', 'zuòwèi', 'Seating'),
      flex_say: IF_NOT,
      stock: true,
      options: [
        { id: 'hall', ...w('大厅', 'dàtīng', 'main hall'), say: w('坐大厅就行', 'zuò dàtīng jiù xíng', 'the main hall is fine') },
        { id: 'window', ...w('靠窗', 'kào chuāng', 'by the window'), say: w('想要靠窗的位子', 'xiǎng yào kào chuāng de wèizi', 'a table by the window') },
        { id: 'room', ...w('包间', 'bāojiān', 'private room'), say: w('想要一个包间', 'xiǎng yào yí gè bāojiān', 'a private room'), note: w('最低消费八百块', 'zuìdī xiāofèi bābǎi kuài', 'minimum spend ¥800') },
      ],
    },
    {
      id: 'diet',
      type: 'multi',
      label: w('忌口', 'jìkǒu', 'Dietary needs'),
      options: [
        { id: 'veg', ...w('吃素', 'chīsù', 'vegetarian'), say: w('有一个人吃素', 'yǒu yí gè rén chīsù', 'one of us is vegetarian') },
        { id: 'peanut', ...w('花生过敏', 'huāshēng guòmǐn', 'peanut allergy'), say: w('有一个人对花生过敏', 'yǒu yí gè rén duì huāshēng guòmǐn', 'one of us is allergic to peanuts') },
        { id: 'spicy', ...w('不吃辣', 'bù chī là', 'no spicy food'), say: w('我们都不吃辣', 'wǒmen dōu bù chī là', 'none of us eats spicy food') },
        { id: 'seafood', ...w('海鲜过敏', 'hǎixiān guòmǐn', 'seafood allergy'), say: w('有一个人对海鲜过敏', 'yǒu yí gè rén duì hǎixiān guòmǐn', 'one of us is allergic to seafood') },
        { id: 'beef', ...w('不吃牛肉', 'bù chī niúròu', 'no beef'), say: w('有一个人不吃牛肉', 'yǒu yí gè rén bù chī niúròu', 'one of us doesn’t eat beef') },
      ],
    },
    {
      id: 'preorder',
      type: 'multi',
      label: w('提前点菜', 'tíqián diǎn cài', 'Dishes ordered ahead'),
      options: [
        { id: 'duck', ...w('北京烤鸭', 'Běijīng kǎoyā', 'Peking duck'), say: w('提前订一只烤鸭', 'tíqián dìng yì zhī kǎoyā', 'order a Peking duck ahead'), note: AHEAD },
        { id: 'chicken', ...w('叫花鸡', 'jiàohuājī', 'beggar’s chicken'), say: w('提前订一只叫花鸡', 'tíqián dìng yì zhī jiàohuājī', 'order a beggar’s chicken ahead'), note: AHEAD },
        { id: 'soup', ...w('佛跳墙', 'fótiàoqiáng', 'Buddha-jumps-over-the-wall soup'), say: w('提前订一份佛跳墙', 'tíqián dìng yí fèn fótiàoqiáng', 'order the Buddha-jumps-over-the-wall soup ahead'), note: AHEAD },
      ],
    },
    {
      id: 'extras',
      type: 'multi',
      label: w('特别要求', 'tèbié yāoqiú', 'Special requests'),
      options: [
        { id: 'cake', ...w('生日蛋糕', 'shēngrì dàngāo', 'birthday cake'), say: w('帮我们准备一个生日蛋糕', 'bāng wǒmen zhǔnbèi yí gè shēngrì dàngāo', 'have a birthday cake ready for us') },
        { id: 'highchair', ...w('儿童椅', 'értóngyǐ', 'high chair'), say: w('要一把儿童椅，我们带宝宝来', 'yào yì bǎ értóngyǐ, wǒmen dài bǎobao lái', 'a high chair — we’re bringing a baby') },
        { id: 'parking', ...w('停车位', 'tíngchēwèi', 'parking space'), say: w('留一个停车位', 'liú yí gè tíngchēwèi', 'keep a parking space for us') },
      ],
    },
  ],
  calls: [
    {
      title: 'A simple booking',
      title_zh: '简单订位',
      ask: ['day', 'time', 'party', 'surname'],
      days: [2, 6],
      count: [2, 4],
      times: ['18:00', '18:30', '19:00', '19:30'],
    },
    {
      title: 'Dinner with friends',
      title_zh: '和朋友聚餐',
      ask: ['day', 'time', 'party', 'surname', 'phone', 'seating', 'diet'],
      days: [1, 6],
      count: [4, 6],
      times: ['18:00', '18:30', '19:00', '19:30'],
      pick: { seating: ['window', 'hall'], diet: ['veg', 'peanut', 'spicy', 'beef'] },
      multi: { diet: [1, 2] },
      flex: ['time', 'seating'],
      full: ['time'],
      spell: true,
    },
    {
      title: 'A birthday meal',
      title_zh: '生日聚餐',
      ask: ['day', 'time', 'party', 'surname', 'phone', 'seating', 'diet', 'preorder', 'extras'],
      days: [2, 6],
      count: [6, 10],
      times: ['12:00', '12:30', '18:00', '18:30', '19:00'],
      pick: { seating: ['room', 'window'] },
      multi: { diet: [1, 2], preorder: [1, 2], extras: [1, 2] },
      flex: ['time', 'seating'],
      full: ['time', 'seating'],
      spell: true,
    },
  ],
  staff_phrases: [
    w('您好，竹园饭店。', 'Nín hǎo, Zhúyuán Fàndiàn.', 'Hello, Bamboo Garden Restaurant.'),
    w('请问您要订哪天？', 'Qǐngwèn nín yào dìng nǎ tiān?', 'Which day would you like to book?'),
    w('请问几位？', 'Qǐngwèn jǐ wèi?', 'How many people?'),
    w('您想几点来？', 'Nín xiǎng jǐ diǎn lái?', 'What time would you like to come?'),
    w('七点没有位子了，七点半可以吗？', 'Qī diǎn méiyǒu wèizi le, qī diǎn bàn kěyǐ ma?', 'There are no tables at seven — is half past seven OK?'),
    w('您贵姓？', 'Nín guìxìng?', 'May I have your surname?'),
    w('是哪个字？', 'Shì nǎge zì?', 'Which character is it?'),
    w('请留一个电话号码。', 'Qǐng liú yí gè diànhuà hàomǎ.', 'Please leave a phone number.'),
    w('您想坐大厅还是包间？', 'Nín xiǎng zuò dàtīng háishi bāojiān?', 'The main hall or a private room?'),
    w('包间最低消费八百块。', 'Bāojiān zuìdī xiāofèi bābǎi kuài.', 'The private room has a minimum spend of ¥800.'),
    w('有没有什么忌口？', 'Yǒu méiyǒu shénme jìkǒu?', 'Anything you don’t eat?'),
    w('有人过敏吗？', 'Yǒu rén guòmǐn ma?', 'Is anyone allergic to anything?'),
    w('烤鸭要提前一天订。', 'Kǎoyā yào tíqián yì tiān dìng.', 'Peking duck has to be ordered a day ahead.'),
    w('还有别的要求吗？', 'Hái yǒu bié de yāoqiú ma?', 'Anything else?'),
    w('我跟您确认一下。', 'Wǒ gēn nín quèrèn yíxià.', 'Let me read that back to you.'),
    w('好的，给您订好了。', 'Hǎo de, gěi nín dìng hǎo le.', 'Done — you’re booked.'),
  ],
  caller_phrases: [
    w('喂，你好，我想订一个位子。', 'Wéi, nǐ hǎo, wǒ xiǎng dìng yí gè wèizi.', 'Hello, I’d like to book a table.'),
    w('有靠窗的位子吗？', 'Yǒu kào chuāng de wèizi ma?', 'Is there a table by the window?'),
    w('七点半也可以。', 'Qī diǎn bàn yě kěyǐ.', 'Half past seven is fine too.'),
    w('我姓张，弓长张。', 'Wǒ xìng Zhāng, gōng cháng Zhāng.', 'My surname is Zhang — 弓 + 长.'),
    w('可以提前订一只烤鸭吗？', 'Kěyǐ tíqián dìng yì zhī kǎoyā ma?', 'Can I order a Peking duck ahead?'),
    w('麻烦你再说一遍。', 'Máfan nǐ zài shuō yí biàn.', 'Could you say that again, please?'),
    w('好的，谢谢，再见！', 'Hǎo de, xièxie, zàijiàn!', 'Great, thanks, bye!'),
  ],
};

/** 江边酒店 — book a room. */
const HOTEL: BookingSpec = {
  id: 'booking-hotel',
  kind: 'booking',
  title: 'Book a hotel room by phone',
  title_zh: '打电话订房',
  level: 'intermediate',
  topic: 'Hotel booking',
  summary: 'One calls a hotel to book a room, the other is the front desk with the room calendar: check-in, check-out, which room, how many, breakfast, when you arrive, the name and number.',
  role_names: { a: 'Guest', b: 'Front desk' },
  tutor_role: 'b',
  venue: 'hotel',
  business: w('江边酒店', 'Jiāngbiān Jiǔdiàn', 'Riverside Hotel'),
  window: 14,
  fields: [
    { id: 'checkin', type: 'day', label: w('入住', 'rùzhù', 'Check-in'), say: w('{x}入住', '{x} rùzhù', 'checking in {x}') },
    {
      id: 'checkout',
      type: 'checkout',
      label: w('退房', 'tuìfáng', 'Check-out'),
      say: w('{x}退房', '{x} tuìfáng', 'checking out {x}'),
      alt_say: w('住{x}', 'zhù {x}', 'staying {x}'),
    },
    {
      id: 'room',
      type: 'choice',
      label: w('房型', 'fángxíng', 'Room type'),
      flex_say: IF_NOT,
      stock: true,
      options: [
        { id: 'king', ...w('大床房', 'dàchuángfáng', 'double room'), say: w('要一间大床房', 'yào yì jiān dàchuángfáng', 'a double room (one big bed)'), note: w('一晚四百二', 'yì wǎn sìbǎi\'èr', '¥420 a night') },
        { id: 'twin', ...w('双床房', 'shuāngchuángfáng', 'twin room'), say: w('要一间双床房', 'yào yì jiān shuāngchuángfáng', 'a twin room (two beds)'), note: w('一晚三百八', 'yì wǎn sānbǎi bā', '¥380 a night') },
        { id: 'family', ...w('家庭房', 'jiātíngfáng', 'family room'), say: w('要一间家庭房', 'yào yì jiān jiātíngfáng', 'a family room'), note: w('一晚六百八', 'yì wǎn liùbǎi bā', '¥680 a night') },
      ],
    },
    { id: 'guests', type: 'count', label: w('人数', 'rénshù', 'Guests'), say: w('{x}个人住', '{x} gè rén zhù', '{x} people staying'), min: 1, max: 6 },
    {
      id: 'breakfast',
      type: 'choice',
      label: w('早餐', 'zǎocān', 'Breakfast'),
      options: [
        { id: 'yes', ...w('含早餐', 'hán zǎocān', 'with breakfast'), say: w('要含早餐的', 'yào hán zǎocān de', 'with breakfast'), note: w('每位五十八块', 'měi wèi wǔshíbā kuài', '¥58 per person') },
        { id: 'no', ...w('不含早餐', 'bù hán zǎocān', 'no breakfast'), say: w('不要早餐', 'bú yào zǎocān', 'no breakfast') },
      ],
    },
    {
      id: 'arrival',
      type: 'time',
      label: w('到达时间', 'dàodá shíjiān', 'Arrival time'),
      say: w('大概{x}到', 'dàgài {x} dào', 'arriving around {x}'),
      slots: ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00'],
    },
    SURNAME,
    PHONE,
    {
      id: 'extras',
      type: 'multi',
      label: w('特别要求', 'tèbié yāoqiú', 'Special requests'),
      options: [
        { id: 'nosmoke', ...w('无烟房', 'wúyānfáng', 'non-smoking room'), say: w('要无烟房', 'yào wúyānfáng', 'a non-smoking room') },
        { id: 'high', ...w('高楼层', 'gāo lóucéng', 'high floor'), say: w('想住高一点的楼层', 'xiǎng zhù gāo yìdiǎn de lóucéng', 'a room on a higher floor') },
        { id: 'bed', ...w('加床', 'jiā chuáng', 'extra bed'), say: w('要加一张床', 'yào jiā yì zhāng chuáng', 'an extra bed'), note: w('加床一百块', 'jiā chuáng yìbǎi kuài', 'extra bed ¥100') },
        { id: 'pickup', ...w('接机', 'jiējī', 'airport pick-up'), say: w('需要接机', 'xūyào jiējī', 'an airport pick-up'), note: w('接机两百块', 'jiējī liǎngbǎi kuài', 'airport pick-up ¥200') },
      ],
    },
  ],
  calls: [
    {
      title: 'A night or two',
      title_zh: '订一间房',
      ask: ['checkin', 'checkout', 'room', 'surname'],
      days: [1, 7],
      nights: [1, 2],
    },
    {
      title: 'A weekend away',
      title_zh: '周末出游',
      ask: ['checkin', 'checkout', 'room', 'guests', 'breakfast', 'surname', 'phone'],
      days: [1, 8],
      nights: [2, 3],
      count: [2, 2],
      pick: { room: ['king', 'twin'] },
      flex: ['room'],
      full: ['room'],
      spell: true,
    },
    {
      title: 'A family holiday',
      title_zh: '全家旅行',
      ask: ['checkin', 'checkout', 'room', 'guests', 'breakfast', 'arrival', 'surname', 'phone', 'extras'],
      days: [1, 8],
      nights: [3, 5],
      count: [3, 4],
      times: ['19:00', '20:00', '21:00', '22:00', '23:00'],
      pick: { room: ['family', 'king'] },
      multi: { extras: [1, 2] },
      flex: ['room'],
      full: ['room'],
      spell: true,
      checkout_date: true,
    },
  ],
  staff_phrases: [
    w('您好，江边酒店。', 'Nín hǎo, Jiāngbiān Jiǔdiàn.', 'Hello, Riverside Hotel.'),
    w('请问您哪天入住？', 'Qǐngwèn nín nǎ tiān rùzhù?', 'Which day are you checking in?'),
    w('住几晚？', 'Zhù jǐ wǎn?', 'How many nights?'),
    w('您要大床房还是双床房？', 'Nín yào dàchuángfáng háishi shuāngchuángfáng?', 'A double room or a twin room?'),
    w('那天大床房已经订满了。', 'Nà tiān dàchuángfáng yǐjīng dìng mǎn le.', 'The double rooms are fully booked that day.'),
    w('几位入住？', 'Jǐ wèi rùzhù?', 'How many guests?'),
    w('要含早餐吗？早餐每位五十八块。', 'Yào hán zǎocān ma? Zǎocān měi wèi wǔshíbā kuài.', 'With breakfast? It’s ¥58 per person.'),
    w('您大概几点到？', 'Nín dàgài jǐ diǎn dào?', 'Roughly what time will you arrive?'),
    w('入住时间是下午两点以后。', 'Rùzhù shíjiān shì xiàwǔ liǎng diǎn yǐhòu.', 'Check-in is from 2 pm.'),
    w('退房时间是中午十二点。', 'Tuìfáng shíjiān shì zhōngwǔ shí\'èr diǎn.', 'Check-out is at noon.'),
    w('您贵姓？是哪个字？', 'Nín guìxìng? Shì nǎge zì?', 'Your surname? Which character?'),
    w('请留一个电话号码。', 'Qǐng liú yí gè diànhuà hàomǎ.', 'Please leave a phone number.'),
    w('还有别的要求吗？', 'Hái yǒu bié de yāoqiú ma?', 'Anything else?'),
    w('我跟您确认一下。', 'Wǒ gēn nín quèrèn yíxià.', 'Let me read that back to you.'),
    w('好的，给您订好了。', 'Hǎo de, gěi nín dìng hǎo le.', 'Done — you’re booked.'),
  ],
  caller_phrases: [
    w('喂，你好，我想订一间房。', 'Wéi, nǐ hǎo, wǒ xiǎng dìng yì jiān fáng.', 'Hello, I’d like to book a room.'),
    w('我想住三个晚上。', 'Wǒ xiǎng zhù sān gè wǎnshang.', 'I’d like to stay three nights.'),
    w('有没有大床房？', 'Yǒu méiyǒu dàchuángfáng?', 'Do you have a double room?'),
    w('含早餐吗？', 'Hán zǎocān ma?', 'Is breakfast included?'),
    w('我大概晚上十点到。', 'Wǒ dàgài wǎnshang shí diǎn dào.', 'I’ll arrive around 10 pm.'),
    w('麻烦你再说一遍。', 'Máfan nǐ zài shuō yí biàn.', 'Could you say that again, please?'),
    w('好的，谢谢，再见！', 'Hǎo de, xièxie, zàijiàn!', 'Great, thanks, bye!'),
  ],
};

/** The scenarios (they join the catalogue). */
export const BOOKING_SCENARIOS: BookingSpec[] = [RESTAURANT, HOTEL];
