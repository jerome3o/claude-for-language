/**
 * P3 · 交通 / 住 / 健康 — scenario games (DATA only; the rules and the deal are in the engine).
 *
 * Getting around (subway & bus, shared bikes), home (renting a flat, repairs, parcels) and health
 * (the doctor, the pharmacy, hospital registration). Asking the way (`directions`) and Didi
 * (`errand-didi`) already exist and are not repeated here.
 *
 * The student's card reads in English as a TASK (he makes the Chinese himself); the tutor's console is
 * natural Chinese with English. Every field is answered only from the other side's lines. Places are
 * fictional and plain; no brands. Pinyin follows the card standard (tone marks, words joined,
 * 一 / 不 tone changes written, codes and room numbers read digit by digit with 1 as yāo).
 */

import type { ActivityWord, ScenarioField, ScenarioLine, ScenarioOption, ScenarioSpec } from '../types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const l = (icon: string, hanzi: string, pinyin: string, english: string): ScenarioLine => ({ icon, hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });
const choice = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string): ScenarioField => ({ id, by, label, type: 'choice', options, answer });
const multi = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string[]): ScenarioField => ({ id, by, label, type: 'multi', options, answer });
const num = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string, unit?: ActivityWord): ScenarioField => ({ id, by, label, type: 'number', answer, ...(unit ? { unit } : {}) });
const digits = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField => ({ id, by, label, type: 'number', answer, digits: true });
const time = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField => ({ id, by, label, type: 'time', answer });

const YUAN = w('元', 'yuán', 'yuan');
const STOPS = w('站', 'zhàn', 'stops');
const MINUTES = w('分钟', 'fēnzhōng', 'minutes');
const DAYS = w('天', 'tiān', 'days');
const DEGREES = w('度', 'dù', '°C');
const FLOOR = w('楼', 'lóu', 'floor');

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🚇 坐地铁 — subway & bus
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const SUBWAY_DEST = w('乘客要去哪儿？', 'Chéngkè yào qù nǎr?', 'Where does the passenger want to go?');
const FIRST_LINE = w('先坐几号线？', 'Xiān zuò jǐ hào xiàn?', 'Which line first?');
const TOTAL_STOPS = w('一共坐几站？', 'Yígòng zuò jǐ zhàn?', 'How many stops in total?');
const WHICH_EXIT = w('从哪个口出去？', 'Cóng nǎge kǒu chūqù?', 'Which exit?');
const EXITS = [
  o('a', 'A口', 'A kǒu', 'Exit A'),
  o('b', 'B口', 'B kǒu', 'Exit B'),
  o('c', 'C口', 'C kǒu', 'Exit C'),
  o('d', 'D口', 'D kǒu', 'Exit D'),
];

const SUBWAY: ScenarioSpec = {
  id: 'sc-subway',
  kind: 'scenario',
  title: 'Take the subway',
  title_zh: '坐地铁',
  level: 'elementary',
  topic: 'Getting around by subway and bus',
  summary: 'One needs to get across town with a task card in English, the other is at the station help desk with the line map — which line, where to change, how many stops and which exit.',
  role_names: { a: 'Passenger', b: 'Station staff' },
  tutor_role: 'b',
  emoji: '🚇',
  category: 'transport',
  roles: { a: w('乘客', 'chéngkè', 'Passenger'), b: w('地铁站工作人员', 'dìtiězhàn gōngzuò rényuán', 'Station staff') },
  setup: {
    a: w('你在地铁站的服务台，想问问怎么去一个地方。', 'Nǐ zài dìtiězhàn de fúwùtái, xiǎng wènwen zěnme qù yí gè dìfang.', 'You’re at the help desk in a subway station. Ask how to get where you’re going and note the answers.'),
    b: w('你在地铁站服务台。乘客问你怎么走，你看线路图告诉他。', 'Nǐ zài dìtiězhàn fúwùtái. Chéngkè wèn nǐ zěnme zǒu, nǐ kàn xiànlùtú gàosu tā.', 'You’re at the station help desk. A passenger asks the way — read the line map on your console and tell them.'),
  },
  phrases: {
    a: [
      w('请问，去火车站怎么走？', 'Qǐngwèn, qù Huǒchēzhàn zěnme zǒu?', 'Excuse me, how do I get to the Railway Station?'),
      w('坐几号线？', 'Zuò jǐ hào xiàn?', 'Which line do I take?'),
      w('去火车站在哪儿换车？', 'Qù Huǒchēzhàn zài nǎr huànchē?', 'Where do I change for the Railway Station?'),
      w('要坐几站？', 'Yào zuò jǐ zhàn?', 'How many stops is it?'),
      w('从哪个口出去？', 'Cóng nǎge kǒu chūqù?', 'Which exit do I take?'),
      w('末班车是几点？', 'Mòbānchē shì jǐ diǎn?', 'What time is the last train?'),
      w('能再说一遍吗？', 'Néng zài shuō yí biàn ma?', 'Could you say that again?'),
    ],
    b: [
      w('您要去哪儿？', 'Nín yào qù nǎr?', 'Where are you going?'),
      w('先坐二号线，往江边方向。', 'Xiān zuò èr hào xiàn, wǎng Jiāngbiān fāngxiàng.', 'First take Line 2, towards Riverside.'),
      w('在人民广场换四号线。', 'Zài Rénmín Guǎngchǎng huàn sì hào xiàn.', 'Change to Line 4 at People’s Square.'),
      w('坐五站就到了。', 'Zuò wǔ zhàn jiù dào le.', 'It’s five stops.'),
      w('从B口出去。', 'Cóng B kǒu chūqù.', 'Take exit B.'),
      w('不用换车，直达。', 'Bú yòng huànchē, zhídá.', 'No need to change — it goes straight there.'),
      w('您坐反了，要去对面坐。', 'Nín zuò fǎn le, yào qù duìmiàn zuò.', 'You’re going the wrong way — take it from the other platform.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('去火车站', 'qù Huǒchēzhàn', 'To the Railway Station'),
      card: [
        l('🎯', '我要去火车站坐火车。', 'Wǒ yào qù Huǒchēzhàn zuò huǒchē.', 'You need to get to the Railway Station to catch a train.'),
        l('❓', '坐几号线？在哪儿换车？', 'Zuò jǐ hào xiàn? Zài nǎr huànchē?', 'Ask which line to take and where to change.'),
        l('❓', '一共几站？从哪个口出去？', 'Yígòng jǐ zhàn? Cóng nǎge kǒu chūqù?', 'Ask how many stops in total and which exit to use.'),
      ],
      console: [
        l('📍', '这儿是大学城站。', 'Zhèr shì Dàxuéchéng zhàn.', 'This is University Town station.'),
        l('🚆', '去火车站：先坐二号线，往江边方向，在人民广场换四号线。', 'Qù Huǒchēzhàn: xiān zuò èr hào xiàn, wǎng Jiāngbiān fāngxiàng, zài Rénmín Guǎngchǎng huàn sì hào xiàn.', 'To the Railway Station: Line 2 towards Riverside, then change to Line 4 at People’s Square.'),
        l('🔢', '二号线坐三站，四号线坐四站，一共七站，从B口出去。', 'Èr hào xiàn zuò sān zhàn, sì hào xiàn zuò sì zhàn, yígòng qī zhàn, cóng B kǒu chūqù.', 'Three stops on Line 2 and four on Line 4 — seven in all; take exit B.'),
        l('✈️', '去机场：先坐一号线，在科技馆换机场线，一共十一站，从A口出去。', 'Qù Jīchǎng: xiān zuò yī hào xiàn, zài Kējìguǎn huàn jīchǎng xiàn, yígòng shíyī zhàn, cóng A kǒu chūqù.', 'To the airport: Line 1, change to the Airport Line at Science Museum — eleven stops in all; take exit A.'),
      ],
      fields: [
        choice('dest', 'b', SUBWAY_DEST, [
          o('station', '火车站', 'Huǒchēzhàn', 'the Railway Station'),
          o('airport', '机场', 'Jīchǎng', 'the Airport'),
          o('zoo', '动物园', 'Dòngwùyuán', 'the Zoo'),
          o('sports', '体育中心', 'Tǐyù Zhōngxīn', 'the Sports Centre'),
          o('oldstreet', '老街', 'Lǎojiē', 'Old Street'),
        ], 'station'),
        choice('line', 'a', FIRST_LINE, [
          o('l1', '一号线', 'yī hào xiàn', 'Line 1'),
          o('l2', '二号线', 'èr hào xiàn', 'Line 2'),
          o('l4', '四号线', 'sì hào xiàn', 'Line 4'),
          o('l5', '五号线', 'wǔ hào xiàn', 'Line 5'),
        ], 'l2'),
        choice('change', 'a', w('在哪儿换车？', 'Zài nǎr huànchē?', 'Where do you change?'), [
          o('square', '人民广场', 'Rénmín Guǎngchǎng', 'People’s Square'),
          o('riverside', '江边', 'Jiāngbiān', 'Riverside'),
          o('museum', '科技馆', 'Kējìguǎn', 'Science Museum'),
          o('none', '不用换车', 'bú yòng huànchē', 'No change'),
        ], 'square'),
        num('stops', 'a', TOTAL_STOPS, '7', STOPS),
        choice('exit', 'a', WHICH_EXIT, EXITS, 'b'),
      ],
    },
    {
      id: 'r2',
      title: w('带孩子去动物园', 'dài háizi qù Dòngwùyuán', 'To the Zoo with a child'),
      card: [
        l('🎯', '我想带侄子去动物园。', 'Wǒ xiǎng dài zhízi qù Dòngwùyuán.', 'You’re taking your nephew to the Zoo.'),
        l('📏', '他身高一米二。', 'Tā shēngāo yì mǐ èr.', 'He is 1.2 metres tall.'),
        l('❓', '坐几号线？要换车吗？小孩要买票吗？', 'Zuò jǐ hào xiàn? Yào huànchē ma? Xiǎohái yào mǎi piào ma?', 'Ask which line, whether you have to change, and whether he needs a ticket.'),
      ],
      console: [
        l('🦁', '去动物园：坐三号线，往西山方向，不用换车，坐九站。', 'Qù Dòngwùyuán: zuò sān hào xiàn, wǎng Xīshān fāngxiàng, bú yòng huànchē, zuò jiǔ zhàn.', 'To the Zoo: Line 3 towards West Hill — no change, nine stops.'),
        l('🔬', '去科技馆：先坐五号线，在人民广场换一号线。', 'Qù Kējìguǎn: xiān zuò wǔ hào xiàn, zài Rénmín Guǎngchǎng huàn yī hào xiàn.', 'To the Science Museum: Line 5, then change to Line 1 at People’s Square.'),
        l('🧒', '小孩一米三以下免费，不用买票。', 'Xiǎohái yì mǐ sān yǐxià miǎnfèi, bú yòng mǎi piào.', 'Children under 1.3 m ride free — no ticket.'),
        l('🎫', '一米三以上要买全票。', 'Yì mǐ sān yǐshàng yào mǎi quánpiào.', 'Over 1.3 m they need a full ticket.'),
        l('🚪', '动物园从D口出去，过马路就是。', 'Dòngwùyuán cóng D kǒu chūqù, guò mǎlù jiù shì.', 'For the Zoo take exit D — it’s just across the road.'),
      ],
      fields: [
        choice('dest', 'b', SUBWAY_DEST, [
          o('station', '火车站', 'Huǒchēzhàn', 'the Railway Station'),
          o('zoo', '动物园', 'Dòngwùyuán', 'the Zoo'),
          o('museum', '科技馆', 'Kējìguǎn', 'the Science Museum'),
          o('sports', '体育中心', 'Tǐyù Zhōngxīn', 'the Sports Centre'),
        ], 'zoo'),
        num('height', 'b', w('孩子多高？', 'Háizi duō gāo?', 'How tall is the child?'), '1.2', w('米', 'mǐ', 'metres')),
        choice('line', 'a', w('坐几号线？', 'Zuò jǐ hào xiàn?', 'Which line?'), [
          o('l1', '一号线', 'yī hào xiàn', 'Line 1'),
          o('l3', '三号线', 'sān hào xiàn', 'Line 3'),
          o('l6', '六号线', 'liù hào xiàn', 'Line 6'),
          o('l8', '八号线', 'bā hào xiàn', 'Line 8'),
        ], 'l3'),
        choice('change', 'a', w('在哪儿换车？', 'Zài nǎr huànchē?', 'Where do you change?'), [
          o('square', '人民广场', 'Rénmín Guǎngchǎng', 'People’s Square'),
          o('sports', '体育中心', 'Tǐyù Zhōngxīn', 'Sports Centre'),
          o('riverside', '江边', 'Jiāngbiān', 'Riverside'),
          o('none', '不用换车', 'bú yòng huànchē', 'No change'),
        ], 'none'),
        choice('ticket', 'a', w('孩子要买票吗？', 'Háizi yào mǎi piào ma?', 'Does the child need a ticket?'), [
          o('free', '不用买票', 'bú yòng mǎi piào', 'No — he rides free'),
          o('half', '买半票', 'mǎi bànpiào', 'A half-price ticket'),
          o('full', '买全票', 'mǎi quánpiào', 'A full ticket'),
        ], 'free'),
      ],
    },
    {
      id: 'r3',
      title: w('晚上去机场', 'wǎnshang qù Jīchǎng', 'To the airport, late at night'),
      card: [
        l('🌙', '现在晚上十点一刻，我今天晚上要去机场。', 'Xiànzài wǎnshang shí diǎn yí kè, wǒ jīntiān wǎnshang yào qù Jīchǎng.', 'It’s 10:15 pm. You have to get to the airport tonight.'),
        l('❓', '怎么走？在哪儿换车？', 'Zěnme zǒu? Zài nǎr huànchē?', 'Ask the way and where to change.'),
        l('⏰', '末班车几点？票多少钱？', 'Mòbānchē jǐ diǎn? Piào duōshao qián?', 'Ask what time the last train is and how much the ticket is.'),
      ],
      console: [
        l('✈️', '去机场：先坐二号线到江边，在江边换机场线。', 'Qù Jīchǎng: xiān zuò èr hào xiàn dào Jiāngbiān, zài Jiāngbiān huàn jīchǎng xiàn.', 'To the airport: Line 2 to Riverside, then change to the Airport Line there.'),
        l('🚆', '去火车站：先坐二号线，在人民广场换四号线。', 'Qù Huǒchēzhàn: xiān zuò èr hào xiàn, zài Rénmín Guǎngchǎng huàn sì hào xiàn.', 'To the Railway Station: Line 2, then change to Line 4 at People’s Square.'),
        l('⏰', '机场线末班车晚上十点四十，现在去还来得及。', 'Jīchǎng xiàn mòbānchē wǎnshang shí diǎn sìshí, xiànzài qù hái láidejí.', 'The last Airport Line train is at 10:40 pm — you can still make it.'),
        l('🎫', '票价：到机场七块，到火车站四块。', 'Piàojià: dào Jīchǎng qī kuài, dào Huǒchēzhàn sì kuài.', 'Fares: ¥7 to the airport, ¥4 to the Railway Station.'),
      ],
      fields: [
        choice('dest', 'b', SUBWAY_DEST, [
          o('station', '火车站', 'Huǒchēzhàn', 'the Railway Station'),
          o('airport', '机场', 'Jīchǎng', 'the airport'),
          o('oldstreet', '老街', 'Lǎojiē', 'Old Street'),
          o('lake', '东湖', 'Dōnghú', 'East Lake'),
        ], 'airport'),
        choice('line', 'a', FIRST_LINE, [
          o('l2', '二号线', 'èr hào xiàn', 'Line 2'),
          o('l5', '五号线', 'wǔ hào xiàn', 'Line 5'),
          o('l6', '六号线', 'liù hào xiàn', 'Line 6'),
          o('airport', '机场线', 'jīchǎng xiàn', 'the Airport Line'),
        ], 'l2'),
        choice('change', 'a', w('在哪儿换机场线？', 'Zài nǎr huàn jīchǎng xiàn?', 'Where do you change to the Airport Line?'), [
          o('square', '人民广场', 'Rénmín Guǎngchǎng', 'People’s Square'),
          o('riverside', '江边', 'Jiāngbiān', 'Riverside'),
          o('museum', '科技馆', 'Kējìguǎn', 'Science Museum'),
          o('station', '火车站', 'Huǒchēzhàn', 'Railway Station'),
        ], 'riverside'),
        time('last', 'a', w('末班车几点？', 'Mòbānchē jǐ diǎn?', 'What time is the last train?'), '22:40'),
        num('fare', 'a', w('票价多少钱？', 'Piàojià duōshao qián?', 'How much is the fare?'), '7', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('地铁不停，坐公交', 'dìtiě bù tíng, zuò gōngjiāo', 'The train won’t stop — take the bus'),
      card: [
        l('🎯', '我想去老街。', 'Wǒ xiǎng qù Lǎojiē.', 'You want to go to Old Street.'),
        l('❓', '怎么走最方便？', 'Zěnme zǒu zuì fāngbiàn?', 'Ask the best way to get there.'),
        l('📝', '记下来：坐几路车？在哪儿坐？坐几站？多少钱？', 'Jì xiàlái: zuò jǐ lù chē? Zài nǎr zuò? Zuò jǐ zhàn? Duōshao qián?', 'Note down: which bus, where to catch it, how many stops and the fare.'),
      ],
      console: [
        l('🚧', '今天三号线在维修，老街站和东湖站都不停车。', 'Jīntiān sān hào xiàn zài wéixiū, Lǎojiē zhàn hé Dōnghú zhàn dōu bù tíngchē.', 'Line 3 has repairs today — trains don’t stop at Old Street or East Lake.'),
        l('🚌', '去老街：坐十八路公交车，在B口外面坐，坐六站。', 'Qù Lǎojiē: zuò shíbā lù gōngjiāochē, zài B kǒu wàimiàn zuò, zuò liù zhàn.', 'To Old Street: bus No. 18 from outside exit B, six stops.'),
        l('🚌', '去东湖：坐二十八路，在C口外面坐，坐十站。', 'Qù Dōnghú: zuò èrshíbā lù, zài C kǒu wàimiàn zuò, zuò shí zhàn.', 'To East Lake: bus No. 28 from outside exit C, ten stops.'),
        l('💰', '公交车都是两块钱，可以刷地铁卡。', 'Gōngjiāochē dōu shì liǎng kuài qián, kěyǐ shuā dìtiěkǎ.', 'Every bus is ¥2 — your subway card works.'),
      ],
      fields: [
        choice('dest', 'b', SUBWAY_DEST, [
          o('oldstreet', '老街', 'Lǎojiē', 'Old Street'),
          o('zoo', '动物园', 'Dòngwùyuán', 'the Zoo'),
          o('museum', '科技馆', 'Kējìguǎn', 'the Science Museum'),
          o('lake', '东湖', 'Dōnghú', 'East Lake'),
        ], 'oldstreet'),
        num('bus', 'a', w('坐几路公交车？', 'Zuò jǐ lù gōngjiāochē?', 'Which bus number?'), '18', w('路', 'lù', 'bus no.')),
        choice('stop', 'a', w('在哪儿坐车？', 'Zài nǎr zuò chē?', 'Where do you catch it?'), [
          o('a', 'A口外面', 'A kǒu wàimiàn', 'Outside exit A'),
          o('b', 'B口外面', 'B kǒu wàimiàn', 'Outside exit B'),
          o('c', 'C口外面', 'C kǒu wàimiàn', 'Outside exit C'),
          o('across', '马路对面', 'mǎlù duìmiàn', 'Across the road'),
        ], 'b'),
        num('stops', 'a', w('坐几站？', 'Zuò jǐ zhàn?', 'How many stops?'), '6', STOPS),
        num('fare', 'a', w('多少钱？', 'Duōshao qián?', 'How much is it?'), '2', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('坐反了', 'zuò fǎn le', 'Wrong direction'),
      card: [
        l('🎯', '我要去体育中心看比赛。', 'Wǒ yào qù Tǐyù Zhōngxīn kàn bǐsài.', 'You’re going to the Sports Centre to watch a match.'),
        l('🧭', '我在一号线往东湖方向的站台。', 'Wǒ zài yī hào xiàn wǎng Dōnghú fāngxiàng de zhàntái.', 'You’re on the Line 1 platform for trains towards East Lake (Dōnghú). Check it’s right.'),
        l('❓', '坐几站？从哪个口出去？', 'Zuò jǐ zhàn? Cóng nǎge kǒu chūqù?', 'Ask how many stops and which exit.'),
      ],
      console: [
        l('🏟️', '去体育中心：坐一号线，往西山方向，坐四站，从C口出去。', 'Qù Tǐyù Zhōngxīn: zuò yī hào xiàn, wǎng Xīshān fāngxiàng, zuò sì zhàn, cóng C kǒu chūqù.', 'To the Sports Centre: Line 1 towards West Hill, four stops, exit C.'),
        l('🌊', '去东湖：坐一号线，往东湖方向，坐五站，从A口出去。', 'Qù Dōnghú: zuò yī hào xiàn, wǎng Dōnghú fāngxiàng, zuò wǔ zhàn, cóng A kǒu chūqù.', 'To East Lake: Line 1 towards East Lake, five stops, exit A.'),
        l('↩️', '坐反了的话，从楼梯上去，到对面的站台。', 'Zuò fǎn le de huà, cóng lóutī shàngqù, dào duìmiàn de zhàntái.', 'If they’re on the wrong side, go up the stairs and over to the other platform.'),
      ],
      fields: [
        choice('dest', 'b', SUBWAY_DEST, [
          o('station', '火车站', 'Huǒchēzhàn', 'the Railway Station'),
          o('sports', '体育中心', 'Tǐyù Zhōngxīn', 'the Sports Centre'),
          o('lake', '东湖', 'Dōnghú', 'East Lake'),
          o('zoo', '动物园', 'Dòngwùyuán', 'the Zoo'),
        ], 'sports'),
        choice('platform', 'b', w('他现在在哪个方向的站台？', 'Tā xiànzài zài nǎge fāngxiàng de zhàntái?', 'Which platform is he on now?'), [
          o('lake', '往东湖方向', 'wǎng Dōnghú fāngxiàng', 'Towards East Lake'),
          o('hill', '往西山方向', 'wǎng Xīshān fāngxiàng', 'Towards West Hill'),
          o('airport', '往机场方向', 'wǎng Jīchǎng fāngxiàng', 'Towards the Airport'),
        ], 'lake'),
        choice('direction', 'a', w('应该坐哪个方向？', 'Yīnggāi zuò nǎge fāngxiàng?', 'Which direction should you take?'), [
          o('lake', '往东湖方向', 'wǎng Dōnghú fāngxiàng', 'Towards East Lake'),
          o('hill', '往西山方向', 'wǎng Xīshān fāngxiàng', 'Towards West Hill'),
          o('airport', '往机场方向', 'wǎng Jīchǎng fāngxiàng', 'Towards the Airport'),
        ], 'hill'),
        num('stops', 'a', w('坐几站？', 'Zuò jǐ zhàn?', 'How many stops?'), '4', STOPS),
        choice('exit', 'a', WHICH_EXIT, EXITS, 'c'),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🚲 共享单车 — shared bikes
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const BIKE_NO = w('车号是多少？', 'Chēhào shì duōshao?', 'What’s the bike number?');
const BIKE_PROBLEM = w('车有什么问题？', 'Chē yǒu shénme wèntí?', 'What’s wrong with the bike?');
const BIKE_PROBLEMS = [
  o('lock', '锁打不开', 'suǒ dǎ bù kāi', 'The lock won’t open'),
  o('wontlock', '锁不上', 'suǒ bú shàng', 'It won’t lock'),
  o('brakes', '刹车坏了', 'shāchē huài le', 'The brakes don’t work'),
  o('tyre', '车胎没气了', 'chētāi méi qì le', 'A flat tyre'),
];
const CHARGE = w('这次收钱吗？', 'Zhè cì shōu qián ma?', 'Is this ride charged?');
const CHARGES = [
  o('free', '不收钱', 'bù shōu qián', 'No charge'),
  o('one50', '收一块五', 'shōu yí kuài wǔ', '¥1.50'),
  o('three', '收三块', 'shōu sān kuài', '¥3'),
];

const SHARED_BIKE: ScenarioSpec = {
  id: 'sc-shared-bike',
  kind: 'scenario',
  title: 'Ride a shared bike',
  title_zh: '骑共享单车',
  level: 'elementary',
  topic: 'Shared bikes',
  summary: 'One rides a shared bike with a task card in English, the other is on the bike company’s helpline — how to unlock it, the price, where you can’t park, and what to do when something goes wrong.',
  role_names: { a: 'Rider', b: 'Bike helpline' },
  tutor_role: 'b',
  emoji: '🚲',
  category: 'transport',
  roles: { a: w('骑车的人', 'qí chē de rén', 'Rider'), b: w('单车客服', 'dānchē kèfú', 'Bike helpline') },
  setup: {
    a: w('你想骑共享单车，有问题，给客服打电话。', 'Nǐ xiǎng qí gòngxiǎng dānchē, yǒu wèntí, gěi kèfú dǎ diànhuà.', 'You’re using a shared bike and something isn’t clear — call the helpline and note what they say.'),
    b: w('你是共享单车的客服，接电话，帮他解决问题。', 'Nǐ shì gòngxiǎng dānchē de kèfú, jiē diànhuà, bāng tā jiějué wèntí.', 'You’re on the shared-bike helpline. Answer the call and sort out the problem.'),
  },
  phrases: {
    a: [
      w('这个车怎么开锁？', 'Zhège chē zěnme kāisuǒ?', 'How do I unlock this bike?'),
      w('骑半个小时多少钱？', 'Qí bàn gè xiǎoshí duōshao qián?', 'How much is half an hour?'),
      w('要交押金吗？', 'Yào jiāo yājīn ma?', 'Do I have to pay a deposit?'),
      w('车可以停在哪儿？', 'Chē kěyǐ tíng zài nǎr?', 'Where can I park it?'),
      w('锁打不开。', 'Suǒ dǎ bù kāi.', 'The lock won’t open.'),
      w('我的车号是八六二零四七一。', 'Wǒ de chēhào shì bā liù èr líng sì qī yāo.', 'My bike number is 8620471.'),
      w('这次能不收钱吗？', 'Zhè cì néng bù shōu qián ma?', 'Could you not charge me this time?'),
    ],
    b: [
      w('您好，单车客服，有什么可以帮您？', 'Nín hǎo, dānchē kèfú, yǒu shénme kěyǐ bāng nín?', 'Hello, bike helpline — how can I help?'),
      w('请告诉我车号。', 'Qǐng gàosu wǒ chēhào.', 'Please tell me the bike number.'),
      w('扫这个码就能开锁。', 'Sǎo zhège mǎ jiù néng kāisuǒ.', 'Scan this code and it unlocks.'),
      w('每三十分钟一块五。', 'Měi sānshí fēnzhōng yí kuài wǔ.', '¥1.50 every 30 minutes.'),
      w('不用交押金。', 'Bú yòng jiāo yājīn.', 'No deposit.'),
      w('地铁站口不能停车。', 'Dìtiězhàn kǒu bù néng tíngchē.', 'You can’t park at the subway entrance.'),
      w('请停在白线里面。', 'Qǐng tíng zài báixiàn lǐmiàn.', 'Please park inside the white lines.'),
      w('钱我帮您退回去。', 'Qián wǒ bāng nín tuì huíqù.', 'I’ll refund the money.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('第一次骑', 'dì yī cì qí', 'First ride'),
      card: [
        l('🚲', '我第一次骑共享单车，怎么开锁？', 'Wǒ dì yī cì qí gòngxiǎng dānchē, zěnme kāisuǒ?', 'It’s your first time on a shared bike. Ask how to unlock it.'),
        l('🔢', '车号是8620471。', 'Chēhào shì bā liù èr líng sì qī yāo.', 'The bike number is 8620471.'),
        l('💰', '多少钱？要押金吗？', 'Duōshao qián? Yào yājīn ma?', 'Ask the price and whether there’s a deposit.'),
        l('🚇', '我要骑到地铁站，那儿能停车吗？', 'Wǒ yào qí dào dìtiězhàn, nàr néng tíngchē ma?', 'You’re riding to the subway station — ask where to leave the bike there.'),
      ],
      console: [
        l('📱', '扫车把上的二维码，就能开锁。', 'Sǎo chēbǎ shang de èrwéimǎ, jiù néng kāisuǒ.', 'Scan the QR code on the handlebars and it unlocks.'),
        l('💰', '每三十分钟一块五。', 'Měi sānshí fēnzhōng yí kuài wǔ.', '¥1.50 every 30 minutes.'),
        l('🆓', '免押金，不用交钱。', 'Miǎn yājīn, bú yòng jiāo qián.', 'No deposit to pay.'),
        l('🚫', '地铁站口不能停，停在旁边的白线里。', 'Dìtiězhàn kǒu bù néng tíng, tíng zài pángbiān de báixiàn li.', 'Not right at the station entrance — park inside the white lines next to it.'),
        l('⚠️', '停错了要交二十块调度费。', 'Tíng cuò le yào jiāo èrshí kuài diàodùfèi.', 'Park in the wrong place and there’s a ¥20 fee.'),
      ],
      fields: [
        digits('bike', 'b', BIKE_NO, '8620471'),
        choice('unlock', 'a', w('怎么开锁？', 'Zěnme kāisuǒ?', 'How do you unlock it?'), [
          o('scan', '扫二维码', 'sǎo èrwéimǎ', 'Scan the QR code'),
          o('type', '输入车号', 'shūrù chēhào', 'Type in the bike number'),
          o('bluetooth', '打开蓝牙', 'dǎkāi lányá', 'Turn on Bluetooth'),
          o('card', '刷卡', 'shuā kǎ', 'Tap a card'),
        ], 'scan'),
        num('price', 'a', w('每三十分钟多少钱？', 'Měi sānshí fēnzhōng duōshao qián?', 'How much every 30 minutes?'), '1.5', YUAN),
        choice('deposit', 'a', w('押金多少？', 'Yājīn duōshao?', 'How much is the deposit?'), [
          o('none', '免押金', 'miǎn yājīn', 'No deposit'),
          o('d99', '九十九块', 'jiǔshíjiǔ kuài', '¥99'),
          o('d199', '一百九十九块', 'yìbǎi jiǔshíjiǔ kuài', '¥199'),
        ], 'none'),
        choice('park', 'a', w('到了地铁站，车停在哪儿？', 'Dào le dìtiězhàn, chē tíng zài nǎr?', 'Where do you leave it at the station?'), [
          o('entrance', '地铁站口', 'dìtiězhàn kǒu', 'Right at the station entrance'),
          o('lines', '旁边的白线里', 'pángbiān de báixiàn li', 'In the white lines next to it'),
          o('road', '马路边上', 'mǎlù biān shang', 'At the side of the road'),
          o('busstop', '公交车站旁边', 'gōngjiāochē zhàn pángbiān', 'Next to the bus stop'),
        ], 'lines'),
      ],
    },
    {
      id: 'r2',
      title: w('锁打不开', 'suǒ dǎ bù kāi', 'The lock won’t open'),
      card: [
        l('🔒', '我扫了码，可是锁打不开。', 'Wǒ sǎo le mǎ, kěshì suǒ dǎ bù kāi.', 'You scanned the code but the lock won’t open.'),
        l('🔢', '车号是3157092。', 'Chēhào shì sān yāo wǔ qī líng jiǔ èr.', 'The bike number is 3157092.'),
        l('⏰', '我很着急，九点要上课。', 'Wǒ hěn zháojí, jiǔ diǎn yào shàngkè.', 'You’re in a hurry — your class starts at nine. Ask what to do.'),
      ],
      console: [
        l('🔓', '锁打不开：一般是蓝牙没开。先打开手机蓝牙，再扫一次。', 'Suǒ dǎ bù kāi: yìbān shì lányá méi kāi. Xiān dǎkāi shǒujī lányá, zài sǎo yí cì.', 'Lock won’t open: usually Bluetooth is off. First turn on Bluetooth and scan again.'),
        l('🔁', '还是打不开，就换一辆车。', 'Háishi dǎ bù kāi, jiù huàn yí liàng chē.', 'Still won’t open? Take another bike.'),
        l('🔒', '锁不上：把锁用力推到底，听到“咔”的一声就好了。', 'Suǒ bú shàng: bǎ suǒ yònglì tuī dào dǐ, tīngdào “kā” de yì shēng jiù hǎo le.', 'Won’t lock: push the lock all the way until it clicks.'),
        l('🆓', '没骑走的车不收钱。', 'Méi qí zǒu de chē bù shōu qián.', 'No charge for a bike that wasn’t ridden.'),
      ],
      fields: [
        digits('bike', 'b', BIKE_NO, '3157092'),
        choice('problem', 'b', BIKE_PROBLEM, BIKE_PROBLEMS, 'lock'),
        choice('first', 'a', w('先做什么？', 'Xiān zuò shénme?', 'What should you try first?'), [
          o('bluetooth', '打开蓝牙再扫', 'dǎkāi lányá zài sǎo', 'Turn on Bluetooth and scan again'),
          o('pull', '用力拉锁', 'yònglì lā suǒ', 'Pull the lock hard'),
          o('app', '重新下载软件', 'chóngxīn xiàzài ruǎnjiàn', 'Reinstall the app'),
          o('wait', '等十分钟', 'děng shí fēnzhōng', 'Wait ten minutes'),
        ], 'bluetooth'),
        choice('then', 'a', w('还打不开怎么办？', 'Hái dǎ bù kāi zěnme bàn?', 'And if it still won’t open?'), [
          o('another', '换一辆车', 'huàn yí liàng chē', 'Take another bike'),
          o('mechanic', '等师傅来修', 'děng shīfu lái xiū', 'Wait for a mechanic'),
          o('walk', '走路去', 'zǒulù qù', 'Walk'),
        ], 'another'),
        choice('charge', 'a', CHARGE, CHARGES, 'free'),
      ],
    },
    {
      id: 'r3',
      title: w('不能还车', 'bù néng huán chē', 'Can’t end the ride'),
      card: [
        l('📍', '我到了人民公园东门，可是不能还车。', 'Wǒ dào le Rénmín Gōngyuán dōng mén, kěshì bù néng huán chē.', 'You’ve reached the east gate of People’s Park, but the app won’t let you end the ride.'),
        l('📱', '手机上说我不在停车区。', 'Shǒujī shang shuō wǒ bú zài tíngchēqū.', 'The app says you’re outside the parking area.'),
        l('❓', '应该停在哪儿？远不远？', 'Yīnggāi tíng zài nǎr? Yuǎn bu yuǎn?', 'Ask where you can park and how far it is.'),
      ],
      console: [
        l('🚫', '那儿不是停车区。', 'Nàr bú shì tíngchēqū.', 'That spot isn’t a parking area.'),
        l('🅿️', '往北走一百米，路口有一个停车点。', 'Wǎng běi zǒu yìbǎi mǐ, lùkǒu yǒu yí gè tíngchēdiǎn.', 'Go 100 metres north — there’s a parking spot at the crossroads.'),
        l('⚠️', '停在停车区外面，要交二十块调度费。', 'Tíng zài tíngchēqū wàimiàn, yào jiāo èrshí kuài diàodùfèi.', 'Leave it outside a parking area and there’s a ¥20 fee.'),
        l('📱', '停好以后，在手机上点“还车”。', 'Tíng hǎo yǐhòu, zài shǒujī shang diǎn “huán chē”.', 'Once it’s parked, tap “End ride” in the app.'),
      ],
      fields: [
        choice('where', 'b', w('他现在在哪儿？', 'Tā xiànzài zài nǎr?', 'Where is he now?'), [
          o('east', '人民公园东门', 'Rénmín Gōngyuán dōng mén', 'People’s Park, east gate'),
          o('west', '人民公园西门', 'Rénmín Gōngyuán xī mén', 'People’s Park, west gate'),
          o('subway', '地铁站B口', 'dìtiězhàn B kǒu', 'Subway exit B'),
          o('library', '市图书馆', 'Shì Túshūguǎn', 'the City Library'),
        ], 'east'),
        choice('way', 'a', w('往哪边走？', 'Wǎng nǎbiān zǒu?', 'Which way do you go?'), [
          o('north', '往北', 'wǎng běi', 'North'),
          o('south', '往南', 'wǎng nán', 'South'),
          o('east', '往东', 'wǎng dōng', 'East'),
          o('west', '往西', 'wǎng xī', 'West'),
        ], 'north'),
        num('metres', 'a', w('走多远？', 'Zǒu duō yuǎn?', 'How far?'), '100', w('米', 'mǐ', 'metres')),
        num('fee', 'a', w('停在外面要交多少钱？', 'Tíng zài wàimiàn yào jiāo duōshao qián?', 'What’s the fee if you leave it outside?'), '20', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('刹车坏了', 'shāchē huài le', 'The brakes don’t work'),
      card: [
        l('⚠️', '我骑了十分钟，发现刹车坏了。', 'Wǒ qí le shí fēnzhōng, fāxiàn shāchē huài le.', 'You rode for 10 minutes, then found the brakes don’t work.'),
        l('🔢', '车号是5208836。', 'Chēhào shì wǔ èr líng bā bā sān liù.', 'The bike number is 5208836.'),
        l('🙏', '这次能不收钱吗？', 'Zhè cì néng bù shōu qián ma?', 'Ask them not to charge you for this ride.'),
      ],
      console: [
        l('🛑', '车坏了，比如刹车坏了、车胎没气了，就别骑了。', 'Chē huài le, bǐrú shāchē huài le, chētāi méi qì le, jiù bié qí le.', 'If the bike is faulty — say the brakes or a flat tyre — stop riding it.'),
        l('🆓', '车坏了这次不收钱，钱一会儿退回您的账户。', 'Chē huài le zhè cì bù shōu qián, qián yíhuìr tuì huí nín de zhànghù.', 'A faulty bike means no charge — the money goes back to your account shortly.'),
        l('🎁', '我们再送您一张五块的骑行券。', 'Wǒmen zài sòng nín yì zhāng wǔ kuài de qíxíngquàn.', 'We’ll also give you a ¥5 ride voucher.'),
        l('🔧', '请把车锁好，在手机上点“报修”。', 'Qǐng bǎ chē suǒ hǎo, zài shǒujī shang diǎn “bàoxiū”.', 'Please lock it and tap “Report a fault” in the app.'),
      ],
      fields: [
        digits('bike', 'b', BIKE_NO, '5208836'),
        choice('problem', 'b', BIKE_PROBLEM, BIKE_PROBLEMS, 'brakes'),
        num('minutes', 'b', w('他骑了多长时间？', 'Tā qí le duō cháng shíjiān?', 'How long did he ride?'), '10', MINUTES),
        choice('charge', 'a', CHARGE, CHARGES, 'free'),
        num('voucher', 'a', w('骑行券多少钱？', 'Qíxíngquàn duōshao qián?', 'How much is the ride voucher worth?'), '5', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('忘了锁车', 'wàng le suǒ chē', 'Forgot to lock it'),
      card: [
        l('😱', '我昨天忘了锁车，扣了我十二块钱。', 'Wǒ zuótiān wàng le suǒ chē, kòu le wǒ shí\'èr kuài qián.', 'Yesterday you forgot to lock the bike. The app has taken ¥12.'),
        l('⏱️', '我只骑了二十分钟。', 'Wǒ zhǐ qí le èrshí fēnzhōng.', 'You only rode for 20 minutes.'),
        l('📍', '车在图书馆西门。', 'Chē zài túshūguǎn xī mén.', 'You left it at the library’s west gate.'),
      ],
      console: [
        l('⏳', '这辆车还在计费。', 'Zhè liàng chē hái zài jìfèi.', 'The bike is still running up charges.'),
        l('🔒', '我帮您远程关锁。', 'Wǒ bāng nín yuǎnchéng guān suǒ.', 'I’ll lock it remotely for you.'),
        l('💰', '按骑车的时间算：三十分钟以内一块五，三十分钟到一个小时三块。', 'Àn qí chē de shíjiān suàn: sānshí fēnzhōng yǐnèi yí kuài wǔ, sānshí fēnzhōng dào yí gè xiǎoshí sān kuài.', 'Charged by riding time: under 30 minutes ¥1.50; 30 minutes to an hour ¥3.'),
        l('↩️', '多扣的钱三天之内退给您。', 'Duō kòu de qián sān tiān zhīnèi tuì gěi nín.', 'The extra is refunded within three days.'),
      ],
      fields: [
        choice('where', 'b', w('车在哪儿？', 'Chē zài nǎr?', 'Where is the bike?'), [
          o('libwest', '图书馆西门', 'túshūguǎn xī mén', 'the library’s west gate'),
          o('libnorth', '图书馆北门', 'túshūguǎn běi mén', 'the library’s north gate'),
          o('park', '人民公园东门', 'Rénmín Gōngyuán dōng mén', 'People’s Park, east gate'),
          o('subway', '地铁站A口', 'dìtiězhàn A kǒu', 'Subway exit A'),
        ], 'libwest'),
        num('minutes', 'b', w('他骑了多长时间？', 'Tā qí le duō cháng shíjiān?', 'How long did he ride?'), '20', MINUTES),
        choice('action', 'a', w('客服怎么办？', 'Kèfú zěnme bàn?', 'What does the helpline do?'), [
          o('remote', '远程关锁', 'yuǎnchéng guān suǒ', 'Locks it remotely'),
          o('send', '派人去锁', 'pài rén qù suǒ', 'Sends someone to lock it'),
          o('goback', '让你回去锁', 'ràng nǐ huíqù suǒ', 'Asks you to go back and lock it'),
        ], 'remote'),
        num('pay', 'a', w('最后要付多少钱？', 'Zuìhòu yào fù duōshao qián?', 'How much do you pay in the end?'), '1.5', YUAN),
        num('refund', 'a', w('几天之内退钱？', 'Jǐ tiān zhīnèi tuì qián?', 'Refunded within how many days?'), '3', DAYS),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🏠 租房子 — renting a flat
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const FLAT_TYPE = w('他要什么样的房子？', 'Tā yào shénmeyàng de fángzi?', 'What kind of flat does he want?');
const FLAT_TYPES = [
  o('one', '一室一厅', 'yí shì yì tīng', 'One bedroom and a living room'),
  o('two', '两室一厅', 'liǎng shì yì tīng', 'Two bedrooms and a living room'),
  o('three', '三室一厅', 'sān shì yì tīng', 'Three bedrooms and a living room'),
  o('room', '合租单间', 'hézū dānjiān', 'A room in a shared flat'),
];
const RENT = w('房租多少钱一个月？', 'Fángzū duōshao qián yí gè yuè?', 'How much is the rent a month?');
const PAY_TERMS = w('押金和房租怎么付？', 'Yājīn hé fángzū zěnme fù?', 'How are the deposit and rent paid?');
const TERMS = [
  o('y1f1', '押一付一', 'yā yī fù yī', 'One month’s deposit, rent monthly'),
  o('y1f3', '押一付三', 'yā yī fù sān', 'One month’s deposit, rent three months at a time'),
  o('y2f3', '押二付三', 'yā èr fù sān', 'Two months’ deposit, rent three months at a time'),
  o('y1f6', '押一付六', 'yā yī fù liù', 'One month’s deposit, rent six months at a time'),
];
const BILLS = w('包水电吗？', 'Bāo shuǐdiàn ma?', 'Are water and electricity included?');
const BILL_OPTIONS = [
  o('yes', '包水电', 'bāo shuǐdiàn', 'Included'),
  o('no', '不包水电', 'bù bāo shuǐdiàn', 'Not included'),
  o('water', '只包水', 'zhǐ bāo shuǐ', 'Only water is included'),
];

const RENTING: ScenarioSpec = {
  id: 'sc-renting',
  kind: 'scenario',
  title: 'Rent a flat',
  title_zh: '租房子',
  level: 'intermediate',
  topic: 'Renting a flat',
  summary: 'One is looking for a flat with a task card in English, the other is the letting agent with the listings — the rent, the deposit, the bills, the floor and when to view it.',
  role_names: { a: 'Flat hunter', b: 'Letting agent' },
  tutor_role: 'b',
  emoji: '🏠',
  category: 'home',
  roles: { a: w('租房的人', 'zū fáng de rén', 'Flat hunter'), b: w('中介', 'zhōngjiè', 'Letting agent') },
  setup: {
    a: w('你想租房子，给中介打电话。', 'Nǐ xiǎng zū fángzi, gěi zhōngjiè dǎ diànhuà.', 'You want to rent a flat. Call the letting agent: say what you need and note the details.'),
    b: w('你是房屋中介。先问清楚他要什么样的房子，再介绍你的房子。', 'Nǐ shì fángwū zhōngjiè. Xiān wèn qīngchu tā yào shénmeyàng de fángzi, zài jièshào nǐ de fángzi.', 'You’re a letting agent. Find out what they need, then describe the flat on your console.'),
  },
  phrases: {
    a: [
      w('我想租一套一室一厅。', 'Wǒ xiǎng zū yí tào yí shì yì tīng.', 'I’d like to rent a one-bedroom flat.'),
      w('房租多少钱一个月？包水电吗？', 'Fángzū duōshao qián yí gè yuè? Bāo shuǐdiàn ma?', 'How much is the rent a month? Are water and electricity included?'),
      w('押金是多少？怎么付？', 'Yājīn shì duōshao? Zěnme fù?', 'How much is the deposit? How do I pay?'),
      w('在几楼？有电梯吗？', 'Zài jǐ lóu? Yǒu diàntī ma?', 'Which floor is it on? Is there a lift?'),
      w('离地铁站远吗？', 'Lí dìtiězhàn yuǎn ma?', 'Is it far from the subway station?'),
      w('什么时候可以看房？', 'Shénme shíhou kěyǐ kàn fáng?', 'When can I see the flat?'),
      w('我的预算是四千左右。', 'Wǒ de yùsuàn shì sìqiān zuǒyòu.', 'My budget is about ¥4,000.'),
    ],
    b: [
      w('您想租什么样的房子？', 'Nín xiǎng zū shénmeyàng de fángzi?', 'What kind of flat are you looking for?'),
      w('您的预算是多少？', 'Nín de yùsuàn shì duōshao?', 'What’s your budget?'),
      w('押一付三。', 'Yā yī fù sān.', 'One month’s deposit, and the rent three months at a time.'),
      w('水电费自己付。', 'Shuǐdiànfèi zìjǐ fù.', 'You pay the water and electricity yourself.'),
      w('房子在十二楼，有电梯。', 'Fángzi zài shí\'èr lóu, yǒu diàntī.', 'It’s on the 12th floor, with a lift.'),
      w('走路到地铁站五分钟。', 'Zǒulù dào dìtiězhàn wǔ fēnzhōng.', 'It’s a five-minute walk to the subway.'),
      w('您什么时候方便看房？', 'Nín shénme shíhou fāngbiàn kàn fáng?', 'When would suit you for a viewing?'),
      w('至少签一年。', 'Zhìshǎo qiān yì nián.', 'The lease is at least one year.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('一室一厅', 'yí shì yì tīng', 'A one-bedroom flat'),
      card: [
        l('🏠', '我想租一套一室一厅。', 'Wǒ xiǎng zū yí tào yí shì yì tīng.', 'You want a flat with one bedroom and a living room.'),
        l('💰', '我的预算最多四千一个月。', 'Wǒ de yùsuàn zuìduō sìqiān yí gè yuè.', 'Your budget is ¥4,000 a month at most.'),
        l('❓', '房租多少？押金怎么付？包水电吗？', 'Fángzū duōshao? Yājīn zěnme fù? Bāo shuǐdiàn ma?', 'Ask the rent, how the deposit works and whether water and electricity are included.'),
      ],
      console: [
        l('🏢', '阳光小区：一室一厅，四十五平米，十二楼，有电梯。', 'Yángguāng Xiǎoqū: yí shì yì tīng, sìshíwǔ píngmǐ, shí\'èr lóu, yǒu diàntī.', 'Sunshine Estate: one-bed, 45 m², 12th floor, with a lift.'),
        l('💰', '房租三千八一个月。', 'Fángzū sānqiān bā yí gè yuè.', 'Rent ¥3,800 a month.'),
        l('📄', '押一付三。', 'Yā yī fù sān.', 'One month’s deposit, rent three months at a time.'),
        l('💡', '水电费自己付，物业费包了。', 'Shuǐdiànfèi zìjǐ fù, wùyèfèi bāo le.', 'Water and electricity not included; the service charge is.'),
        l('🏢', '还有一套两室一厅，五千二一个月。', 'Hái yǒu yí tào liǎng shì yì tīng, wǔqiān èr yí gè yuè.', 'There’s also a two-bed at ¥5,200 a month.'),
      ],
      fields: [
        choice('type', 'b', FLAT_TYPE, FLAT_TYPES, 'one'),
        num('budget', 'b', w('他的预算最多多少？', 'Tā de yùsuàn zuìduō duōshao?', 'What’s his top budget?'), '4000', YUAN),
        num('rent', 'a', RENT, '3800', YUAN),
        choice('terms', 'a', PAY_TERMS, TERMS, 'y1f3'),
        choice('bills', 'a', BILLS, BILL_OPTIONS, 'no'),
      ],
    },
    {
      id: 'r2',
      title: w('合租一个房间', 'hézū yí gè fángjiān', 'A room in a shared flat'),
      card: [
        l('🛏️', '我想合租，租一个房间就行。', 'Wǒ xiǎng hézū, zū yí gè fángjiān jiù xíng.', 'Money is tight: you only want one room in a shared flat.'),
        l('📅', '我想下个月十五号搬进去。', 'Wǒ xiǎng xià gè yuè shíwǔ hào bān jìnqù.', 'You want to move in on the 15th of next month.'),
        l('❓', '房租多少？包水电吗？押金怎么付？', 'Fángzū duōshao? Bāo shuǐdiàn ma? Yājīn zěnme fù?', 'Ask the rent, the bills and how the deposit works.'),
      ],
      console: [
        l('🏢', '江边小区，三室一厅，出租一个单间。', 'Jiāngbiān Xiǎoqū, sān shì yì tīng, chūzū yí gè dānjiān.', 'Riverside Estate: one room to let in a three-bed flat.'),
        l('🌿', '房间有阳台，跟两个人合租。', 'Fángjiān yǒu yángtái, gēn liǎng gè rén hézū.', 'The room has a balcony; you share with two others.'),
        l('💰', '一千九一个月，包水电，网费另付。', 'Yìqiān jiǔ yí gè yuè, bāo shuǐdiàn, wǎngfèi lìng fù.', '¥1,900 a month, water and electricity included, internet extra.'),
        l('📄', '押一付一。', 'Yā yī fù yī.', 'One month’s deposit, rent paid monthly.'),
        l('📅', '这个月底以后随时可以搬进去。', 'Zhège yuè dǐ yǐhòu suíshí kěyǐ bān jìnqù.', 'You can move in any time from the end of this month.'),
      ],
      fields: [
        choice('type', 'b', FLAT_TYPE, FLAT_TYPES, 'room'),
        num('movein', 'b', w('他下个月几号搬进去？', 'Tā xià gè yuè jǐ hào bān jìnqù?', 'Which day next month does he move in?'), '15', w('号', 'hào', 'th')),
        num('rent', 'a', RENT, '1900', YUAN),
        choice('bills', 'a', BILLS, BILL_OPTIONS, 'yes'),
        choice('terms', 'a', PAY_TERMS, TERMS, 'y1f1'),
      ],
    },
    {
      id: 'r3',
      title: w('已经租出去了', 'yǐjīng zū chūqù le', 'Already let'),
      card: [
        l('📱', '我在网上看到阳光小区有一套两室一厅，四千五一个月。', 'Wǒ zài wǎngshang kàndào Yángguāng Xiǎoqū yǒu yí tào liǎng shì yì tīng, sìqiān wǔ yí gè yuè.', 'Online you saw a two-bed flat in Sunshine Estate for ¥4,500 a month. Ask about it.'),
        l('👫', '我们两个人住。', 'Wǒmen liǎng gè rén zhù.', 'There are two of you.'),
        l('❓', '如果没有了，问问别的房子：多少钱？几楼？有电梯吗？', 'Rúguǒ méiyǒu le, wènwen bié de fángzi: duōshao qián? Jǐ lóu? Yǒu diàntī ma?', 'If it’s gone, ask about another: the rent, the floor and whether there’s a lift.'),
      ],
      console: [
        l('❌', '阳光小区那套已经租出去了。', 'Yángguāng Xiǎoqū nà tào yǐjīng zū chūqù le.', 'The Sunshine Estate flat is already let.'),
        l('🏢', '可以看看这套：东湖小区，两室一厅，五千二一个月。', 'Kěyǐ kànkan zhè tào: Dōnghú Xiǎoqū, liǎng shì yì tīng, wǔqiān èr yí gè yuè.', 'Try this one: East Lake Estate, two-bed, ¥5,200 a month.'),
        l('🪜', '在七楼，没有电梯。', 'Zài qī lóu, méiyǒu diàntī.', 'It’s on the 7th floor, no lift.'),
        l('📄', '押一付三，不包水电。', 'Yā yī fù sān, bù bāo shuǐdiàn.', 'One month’s deposit, rent three months at a time; bills not included.'),
      ],
      fields: [
        num('people', 'b', w('几个人住？', 'Jǐ gè rén zhù?', 'How many people will live there?'), '2', w('个人', 'gè rén', 'people')),
        num('adprice', 'b', w('他在网上看到的房子多少钱？', 'Tā zài wǎngshang kàndào de fángzi duōshao qián?', 'What was the rent in the ad he saw?'), '4500', YUAN),
        choice('status', 'a', w('网上那套还在吗？', 'Wǎngshang nà tào hái zài ma?', 'Is the flat from the ad still available?'), [
          o('yes', '还在', 'hái zài', 'Still available'),
          o('let', '已经租出去了', 'yǐjīng zū chūqù le', 'Already let'),
          o('later', '下个月才空出来', 'xià gè yuè cái kòng chūlái', 'Free from next month'),
        ], 'let'),
        num('rent', 'a', w('新的那套多少钱一个月？', 'Xīn de nà tào duōshao qián yí gè yuè?', 'How much is the other flat a month?'), '5200', YUAN),
        choice('floor', 'a', w('新的那套在几楼？有电梯吗？', 'Xīn de nà tào zài jǐ lóu? Yǒu diàntī ma?', 'Which floor is the other flat on? Is there a lift?'), [
          o('f7lift', '七楼，有电梯', 'qī lóu, yǒu diàntī', '7th floor, with a lift'),
          o('f7stairs', '七楼，没有电梯', 'qī lóu, méiyǒu diàntī', '7th floor, no lift'),
          o('f17lift', '十七楼，有电梯', 'shíqī lóu, yǒu diàntī', '17th floor, with a lift'),
          o('f1', '一楼', 'yī lóu', 'Ground floor'),
        ], 'f7stairs'),
      ],
    },
    {
      id: 'r4',
      title: w('约时间看房', 'yuē shíjiān kàn fáng', 'Book a viewing'),
      card: [
        l('🏠', '我想看看江边小区那套一室一厅。', 'Wǒ xiǎng kànkan Jiāngbiān Xiǎoqū nà tào yí shì yì tīng.', 'You like the one-bed in Riverside Estate. Book a viewing.'),
        l('📅', '我工作日都上班，只有星期天有空。', 'Wǒ gōngzuòrì dōu shàngbān, zhǐ yǒu xīngqītiān yǒu kòng.', 'You work all week — you’re only free on Sunday.'),
        l('❓', '几点？在哪儿见？要带什么？', 'Jǐ diǎn? Zài nǎr jiàn? Yào dài shénme?', 'Ask the time, where to meet and what to bring.'),
      ],
      console: [
        l('📅', '房东只有两个时间：星期六上午十点，或者星期天下午三点。', 'Fángdōng zhǐ yǒu liǎng gè shíjiān: xīngqīliù shàngwǔ shí diǎn, huòzhě xīngqītiān xiàwǔ sān diǎn.', 'The landlord can only do Saturday 10 am or Sunday 3 pm.'),
        l('📍', '在小区南门见，我穿蓝色的衣服。', 'Zài xiǎoqū nán mén jiàn, wǒ chuān lánsè de yīfu.', 'Meet at the estate’s south gate — I’ll be wearing blue.'),
        l('🛂', '看房请带护照，房东要看一下。', 'Kàn fáng qǐng dài hùzhào, fángdōng yào kàn yíxià.', 'Please bring your passport — the landlord wants to see it.'),
        l('💰', '房租四千二，押一付三。', 'Fángzū sìqiān èr, yā yī fù sān.', 'Rent ¥4,200, one month’s deposit, rent three months at a time.'),
      ],
      fields: [
        choice('day', 'b', w('他哪天有空？', 'Tā nǎ tiān yǒu kòng?', 'Which day is he free?'), [
          o('sat', '星期六', 'xīngqīliù', 'Saturday'),
          o('sun', '星期天', 'xīngqītiān', 'Sunday'),
          o('weekday', '工作日晚上', 'gōngzuòrì wǎnshang', 'Weekday evenings'),
        ], 'sun'),
        time('time', 'a', w('几点看房？', 'Jǐ diǎn kàn fáng?', 'What time is the viewing?'), '15:00'),
        choice('meet', 'a', w('在哪儿见？', 'Zài nǎr jiàn?', 'Where do you meet?'), [
          o('south', '小区南门', 'xiǎoqū nán mén', 'The estate’s south gate'),
          o('north', '小区北门', 'xiǎoqū běi mén', 'The estate’s north gate'),
          o('subway', '地铁站C口', 'dìtiězhàn C kǒu', 'Subway exit C'),
          o('office', '中介公司门口', 'zhōngjiè gōngsī ménkǒu', 'Outside the agency'),
        ], 'south'),
        choice('bring', 'a', w('要带什么？', 'Yào dài shénme?', 'What do you need to bring?'), [
          o('passport', '护照', 'hùzhào', 'Your passport'),
          o('cash', '现金', 'xiànjīn', 'Cash'),
          o('photo', '照片', 'zhàopiàn', 'A photo'),
          o('bankcard', '银行卡', 'yínhángkǎ', 'A bank card'),
        ], 'passport'),
      ],
    },
    {
      id: 'r5',
      title: w('能养猫吗', 'néng yǎng māo ma', 'Can I keep a cat?'),
      card: [
        l('🐱', '我养了一只猫，可以带过去吗？', 'Wǒ yǎng le yì zhī māo, kěyǐ dài guòqù ma?', 'You have a cat. Ask if you can bring it.'),
        l('📄', '我只想签六个月。', 'Wǒ zhǐ xiǎng qiān liù gè yuè.', 'You only want to sign for six months.'),
        l('❓', '押金怎么付？', 'Yājīn zěnme fù?', 'Ask how the deposit works.'),
      ],
      console: [
        l('🐱', '房东说可以养猫。', 'Fángdōng shuō kěyǐ yǎng māo.', 'The landlord says cats are fine.'),
        l('🐶', '可是不能养狗。', 'Kěshì bù néng yǎng gǒu.', 'But no dogs.'),
        l('📄', '养宠物的话押金要多交一个月：押二付三。', 'Yǎng chǒngwù de huà yājīn yào duō jiāo yí gè yuè: yā èr fù sān.', 'With a pet the deposit is one month more: two months’ deposit, rent three months at a time.'),
        l('✍️', '至少签一年，不能签半年。', 'Zhìshǎo qiān yì nián, bù néng qiān bàn nián.', 'The lease is at least a year — not six months.'),
        l('💰', '房租四千三一个月。', 'Fángzū sìqiān sān yí gè yuè.', 'Rent ¥4,300 a month.'),
      ],
      fields: [
        choice('pet', 'b', w('他养什么宠物？', 'Tā yǎng shénme chǒngwù?', 'What pet does he have?'), [
          o('cat', '一只猫', 'yì zhī māo', 'A cat'),
          o('dog', '一只狗', 'yì zhī gǒu', 'A dog'),
          o('none', '没有宠物', 'méiyǒu chǒngwù', 'No pet'),
        ], 'cat'),
        num('months', 'b', w('他想签几个月？', 'Tā xiǎng qiān jǐ gè yuè?', 'How many months does he want to sign for?'), '6', w('个月', 'gè yuè', 'months')),
        choice('petok', 'a', w('能带猫吗？', 'Néng dài māo ma?', 'Can you bring the cat?'), [
          o('yes', '可以', 'kěyǐ', 'Yes'),
          o('no', '不可以', 'bù kěyǐ', 'No'),
          o('ask', '还要问房东', 'hái yào wèn fángdōng', 'Still has to ask the landlord'),
        ], 'yes'),
        choice('terms', 'a', PAY_TERMS, TERMS, 'y2f3'),
        choice('lease', 'a', w('最少签多久？', 'Zuì shǎo qiān duō jiǔ?', 'What’s the shortest lease?'), [
          o('half', '半年', 'bàn nián', 'Six months'),
          o('one', '一年', 'yì nián', 'One year'),
          o('two', '两年', 'liǎng nián', 'Two years'),
        ], 'one'),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🔧 报修 — landlord repairs
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const BROKEN = w('什么东西坏了？', 'Shénme dōngxi huài le?', 'What’s broken?');
const BROKEN_THINGS = [
  o('light', '灯', 'dēng', 'The light'),
  o('aircon', '空调', 'kōngtiáo', 'The air-con'),
  o('heater', '热水器', 'rèshuǐqì', 'The water heater'),
  o('toilet', '马桶', 'mǎtǒng', 'The toilet'),
  o('washer', '洗衣机', 'xǐyījī', 'The washing machine'),
  o('fridge', '冰箱', 'bīngxiāng', 'The fridge'),
];
const WHERE_ROOM = w('在哪个房间？', 'Zài nǎge fángjiān?', 'Which room?');
const ROOMS = [
  o('bathroom', '卫生间', 'wèishēngjiān', 'The bathroom'),
  o('kitchen', '厨房', 'chúfáng', 'The kitchen'),
  o('bedroom', '卧室', 'wòshì', 'The bedroom'),
  o('living', '客厅', 'kètīng', 'The living room'),
  o('balcony', '阳台', 'yángtái', 'The balcony'),
];
const SINCE = w('什么时候开始的？', 'Shénme shíhou kāishǐ de?', 'Since when?');
const SINCE_OPTIONS = [
  o('lastnight', '昨天晚上', 'zuótiān wǎnshang', 'Last night'),
  o('yesterday', '昨天', 'zuótiān', 'Yesterday'),
  o('thismorning', '今天早上', 'jīntiān zǎoshang', 'This morning'),
  o('threedays', '三天前', 'sān tiān qián', 'Three days ago'),
  o('lastweek', '上个星期', 'shàng gè xīngqī', 'Last week'),
];
const REPAIR_TIME = w('师傅几点来？', 'Shīfu jǐ diǎn lái?', 'What time does the repairman come?');
const WHO_PAYS = w('谁付钱？', 'Shéi fù qián?', 'Who pays?');
const PAYERS = [
  o('landlord', '房东付', 'fángdōng fù', 'The landlord'),
  o('tenant', '你自己付', 'nǐ zìjǐ fù', 'You do'),
  o('half', '一人一半', 'yì rén yíbàn', 'Half each'),
];

const REPAIRS: ScenarioSpec = {
  id: 'sc-repairs',
  kind: 'scenario',
  title: 'Get something fixed',
  title_zh: '找房东修东西',
  level: 'intermediate',
  topic: 'Reporting repairs to the landlord',
  summary: 'One rents a flat and something’s broken (task card in English), the other is the landlord — what, where and since when, then when the repairman comes and who pays.',
  role_names: { a: 'Tenant', b: 'Landlord' },
  tutor_role: 'b',
  emoji: '🔧',
  category: 'home',
  roles: { a: w('租客', 'zūkè', 'Tenant'), b: w('房东', 'fángdōng', 'Landlord') },
  setup: {
    a: w('你租的房子里有东西坏了，给房东打电话。', 'Nǐ zū de fángzi li yǒu dōngxi huài le, gěi fángdōng dǎ diànhuà.', 'Something in your rented flat is broken. Call the landlord: say what, where and since when, and note what they tell you.'),
    b: w('你是房东。租客打电话说东西坏了。先记下来，再告诉他什么时候来修、谁付钱。', 'Nǐ shì fángdōng. Zūkè dǎ diànhuà shuō dōngxi huài le. Xiān jì xiàlái, zài gàosu tā shénme shíhou lái xiū, shéi fù qián.', 'You’re the landlord. Your tenant calls about something broken: note it, then say when it will be fixed and who pays.'),
  },
  phrases: {
    a: [
      w('卫生间的灯坏了，能来修一下吗？', 'Wèishēngjiān de dēng huài le, néng lái xiū yíxià ma?', 'The bathroom light is broken — could someone come and fix it?'),
      w('空调不制冷了。', 'Kōngtiáo bú zhìlěng le.', 'The air-con isn’t cooling any more.'),
      w('从昨天晚上开始的。', 'Cóng zuótiān wǎnshang kāishǐ de.', 'It started last night.'),
      w('师傅什么时候来？', 'Shīfu shénme shíhou lái?', 'When will the repairman come?'),
      w('修理费谁付？', 'Xiūlǐfèi shéi fù?', 'Who pays for the repair?'),
      w('我明天上午不在家。', 'Wǒ míngtiān shàngwǔ bú zài jiā.', 'I’m not at home tomorrow morning.'),
      w('钥匙放在哪儿？', 'Yàoshi fàng zài nǎr?', 'Where should I leave the key?'),
    ],
    b: [
      w('什么东西坏了？', 'Shénme dōngxi huài le?', 'What’s broken?'),
      w('什么时候开始的？', 'Shénme shíhou kāishǐ de?', 'When did it start?'),
      w('我叫师傅明天上午十点过去。', 'Wǒ jiào shīfu míngtiān shàngwǔ shí diǎn guòqù.', 'I’ll send a repairman tomorrow at 10 am.'),
      w('你家里有人吗？', 'Nǐ jiā li yǒu rén ma?', 'Will someone be at home?'),
      w('钱我来付。', 'Qián wǒ lái fù.', 'I’ll pay.'),
      w('这个得你自己付。', 'Zhège děi nǐ zìjǐ fù.', 'You’ll have to pay for this one.'),
      w('你先别用了。', 'Nǐ xiān bié yòng le.', 'Don’t use it for now.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('卫生间的灯', 'wèishēngjiān de dēng', 'The bathroom light'),
      card: [
        l('💡', '卫生间的灯坏了。', 'Wèishēngjiān de dēng huài le.', 'The light in the bathroom is broken.'),
        l('🌙', '从昨天晚上开始就不亮了。', 'Cóng zuótiān wǎnshang kāishǐ jiù bú liàng le.', 'It stopped working last night.'),
        l('❓', '什么时候能来修？谁付钱？', 'Shénme shíhou néng lái xiū? Shéi fù qián?', 'Ask when someone can come and who pays.'),
      ],
      console: [
        l('💡', '灯或者插座坏了：电工师傅明天上午十点去，钱我来付。', 'Dēng huòzhě chāzuò huài le: diàngōng shīfu míngtiān shàngwǔ shí diǎn qù, qián wǒ lái fù.', 'A light or a socket: the electrician comes tomorrow at 10 am, and I pay.'),
        l('🚰', '水管漏水：水管师傅今天晚上八点去，钱我来付。', 'Shuǐguǎn lòu shuǐ: shuǐguǎn shīfu jīntiān wǎnshang bā diǎn qù, qián wǒ lái fù.', 'A leaking pipe: the plumber comes tonight at 8, and I pay.'),
        l('📞', '师傅姓王，到了会给你打电话。', 'Shīfu xìng Wáng, dào le huì gěi nǐ dǎ diànhuà.', 'The repairman is called Wang; he’ll ring when he arrives.'),
      ],
      fields: [
        choice('what', 'b', BROKEN, BROKEN_THINGS, 'light'),
        choice('where', 'b', WHERE_ROOM, ROOMS, 'bathroom'),
        choice('since', 'b', SINCE, SINCE_OPTIONS, 'lastnight'),
        time('time', 'a', REPAIR_TIME, '10:00'),
        choice('pays', 'a', WHO_PAYS, PAYERS, 'landlord'),
      ],
    },
    {
      id: 'r2',
      title: w('空调不制冷', 'kōngtiáo bú zhìlěng', 'The air-con isn’t cooling'),
      card: [
        l('🥵', '卧室的空调不制冷了，今天三十五度！', 'Wòshì de kōngtiáo bú zhìlěng le, jīntiān sānshíwǔ dù!', 'The air-con in your bedroom isn’t cooling — and it’s 35 degrees today!'),
        l('📅', '三天前开始的。', 'Sān tiān qián kāishǐ de.', 'It started three days ago.'),
        l('🏢', '明天我九点到六点上班，家里没人。', 'Míngtiān wǒ jiǔ diǎn dào liù diǎn shàngbān, jiā li méi rén.', 'Tomorrow you’re at work 9 to 6 and nobody is home. Ask what to do with the key.'),
      ],
      console: [
        l('❄️', '空调坏了：空调师傅明天下午两点能去。', 'Kōngtiáo huài le: kōngtiáo shīfu míngtiān xiàwǔ liǎng diǎn néng qù.', 'Air-con: the air-con man can come tomorrow at 2 pm.'),
        l('🧊', '冰箱坏了：师傅后天上午十点去。', 'Bīngxiāng huài le: shīfu hòutiān shàngwǔ shí diǎn qù.', 'Fridge: the repairman comes the day after tomorrow at 10 am.'),
        l('🔑', '你不在家的话，把钥匙放在楼下保安那儿。', 'Nǐ bú zài jiā de huà, bǎ yàoshi fàng zài lóu xià bǎo\'ān nàr.', 'If you’re out, leave the key with the security guard downstairs.'),
        l('💰', '家电是我配的，钱我来付。', 'Jiādiàn shì wǒ pèi de, qián wǒ lái fù.', 'I supplied the appliances, so I’ll pay.'),
      ],
      fields: [
        choice('what', 'b', BROKEN, BROKEN_THINGS, 'aircon'),
        choice('where', 'b', WHERE_ROOM, ROOMS, 'bedroom'),
        choice('since', 'b', SINCE, SINCE_OPTIONS, 'threedays'),
        time('time', 'a', REPAIR_TIME, '14:00'),
        choice('key', 'a', w('钥匙放在哪儿？', 'Yàoshi fàng zài nǎr?', 'Where do you leave the key?'), [
          o('guard', '楼下保安那儿', 'lóu xià bǎo\'ān nàr', 'With the security guard downstairs'),
          o('mat', '门口的地垫下面', 'ménkǒu de dìdiàn xiàmiàn', 'Under the doormat'),
          o('neighbour', '邻居家', 'línjū jiā', 'At the neighbour’s'),
          o('landlord', '房东家', 'fángdōng jiā', 'At the landlord’s'),
        ], 'guard'),
      ],
    },
    {
      id: 'r3',
      title: w('没有热水', 'méiyǒu rèshuǐ', 'No hot water'),
      card: [
        l('🚿', '卫生间的热水器坏了，没有热水。', 'Wèishēngjiān de rèshuǐqì huài le, méiyǒu rèshuǐ.', 'The water heater in the bathroom has broken — no hot water.'),
        l('🌅', '今天早上开始的。', 'Jīntiān zǎoshang kāishǐ de.', 'It started this morning.'),
        l('❓', '我晚上想洗澡，什么时候能修好？', 'Wǒ wǎnshang xiǎng xǐzǎo, shénme shíhou néng xiū hǎo?', 'You want a shower tonight. Ask when it’ll be sorted and who pays.'),
      ],
      console: [
        l('🔥', '热水器坏了：用了十年了，不修了，换一个新的。', 'Rèshuǐqì huài le: yòng le shí nián le, bù xiū le, huàn yí gè xīn de.', 'Water heater: it’s ten years old — no repair, I’ll get a new one.'),
        l('🚚', '新热水器今天晚上七点半送到，装好要一个小时，钱我出。', 'Xīn rèshuǐqì jīntiān wǎnshang qī diǎn bàn sòng dào, zhuāng hǎo yào yí gè xiǎoshí, qián wǒ chū.', 'The new heater arrives at 7:30 tonight; fitting takes an hour. I pay.'),
        l('🫧', '洗衣机坏了：明天上午叫师傅去修。', 'Xǐyījī huài le: míngtiān shàngwǔ jiào shīfu qù xiū.', 'Washing machine: I’ll send a repairman tomorrow morning.'),
      ],
      fields: [
        choice('what', 'b', BROKEN, BROKEN_THINGS, 'heater'),
        choice('since', 'b', SINCE, SINCE_OPTIONS, 'thismorning'),
        choice('fix', 'a', w('修还是换？', 'Xiū háishi huàn?', 'Repair or replace?'), [
          o('repair', '修一下', 'xiū yíxià', 'Repair it'),
          o('replace', '换一个新的', 'huàn yí gè xīn de', 'Replace it with a new one'),
          o('leave', '先不管', 'xiān bùguǎn', 'Leave it for now'),
        ], 'replace'),
        time('time', 'a', w('新的几点送到？', 'Xīn de jǐ diǎn sòng dào?', 'What time does the new one arrive?'), '19:30'),
        choice('pays', 'a', WHO_PAYS, PAYERS, 'landlord'),
      ],
    },
    {
      id: 'r4',
      title: w('马桶堵了', 'mǎtǒng dǔ le', 'The toilet is blocked'),
      card: [
        l('🚽', '马桶堵了。', 'Mǎtǒng dǔ le.', 'The toilet is blocked.'),
        l('😬', '昨天开始的，我朋友把纸巾扔进去了。', 'Zuótiān kāishǐ de, wǒ péngyou bǎ zhǐjīn rēng jìnqù le.', 'It started yesterday — a friend flushed paper towels.'),
        l('❓', '什么时候能来修？', 'Shénme shíhou néng lái xiū?', 'Ask when someone can come, who pays and how much.'),
      ],
      console: [
        l('🚽', '马桶或者下水道堵了：通下水道的师傅今天下午五点去。', 'Mǎtǒng huòzhě xiàshuǐdào dǔ le: tōng xiàshuǐdào de shīfu jīntiān xiàwǔ wǔ diǎn qù.', 'A blocked toilet or drain: the plumber comes today at 5 pm.'),
        l('🙅', '要是你们自己弄堵的，钱得你们自己付，上门费八十块。', 'Yàoshi nǐmen zìjǐ nòng dǔ de, qián děi nǐmen zìjǐ fù, shàngménfèi bāshí kuài.', 'If you blocked it yourselves, you pay: ¥80 for the visit.'),
        l('🚰', '水龙头漏水：明天上午去修，钱我来付。', 'Shuǐlóngtóu lòu shuǐ: míngtiān shàngwǔ qù xiū, qián wǒ lái fù.', 'A dripping tap: fixed tomorrow morning, and I pay.'),
      ],
      fields: [
        choice('what', 'b', BROKEN, BROKEN_THINGS, 'toilet'),
        choice('since', 'b', SINCE, SINCE_OPTIONS, 'yesterday'),
        time('time', 'a', REPAIR_TIME, '17:00'),
        choice('pays', 'a', WHO_PAYS, PAYERS, 'tenant'),
        num('cost', 'a', w('要付多少钱？', 'Yào fù duōshao qián?', 'How much is it?'), '80', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('洗衣机漏水', 'xǐyījī lòu shuǐ', 'The washing machine is leaking'),
      card: [
        l('🫧', '阳台上的洗衣机漏水了。', 'Yángtái shang de xǐyījī lòu shuǐ le.', 'The washing machine on the balcony is leaking.'),
        l('📅', '上个星期就开始漏了，现在地上都是水。', 'Shàng gè xīngqī jiù kāishǐ lòu le, xiànzài dì shang dōu shì shuǐ.', 'It started last week; now there’s water all over the floor.'),
        l('🗓️', '我只有星期六有空。', 'Wǒ zhǐ yǒu xīngqīliù yǒu kòng.', 'You’re only free on Saturday. Ask who will come and when.'),
      ],
      console: [
        l('📄', '洗衣机、冰箱、空调都还在保修期，让厂家的师傅去修。', 'Xǐyījī, bīngxiāng, kōngtiáo dōu hái zài bǎoxiūqī, ràng chǎngjiā de shīfu qù xiū.', 'The washing machine, fridge and air-con are all under warranty — the manufacturer’s repairman will come.'),
        l('📅', '厂家只有星期六上午九点或者星期天下午两点有空。', 'Chǎngjiā zhǐ yǒu xīngqīliù shàngwǔ jiǔ diǎn huòzhě xīngqītiān xiàwǔ liǎng diǎn yǒu kòng.', 'They can only do Saturday 9 am or Sunday 2 pm.'),
        l('🆓', '保修期里修不要钱。', 'Bǎoxiūqī li xiū bú yào qián.', 'Under warranty the repair is free.'),
        l('✋', '你先别用了。', 'Nǐ xiān bié yòng le.', 'Don’t use it for now.'),
      ],
      fields: [
        choice('what', 'b', BROKEN, BROKEN_THINGS, 'washer'),
        choice('where', 'b', WHERE_ROOM, ROOMS, 'balcony'),
        choice('since', 'b', SINCE, SINCE_OPTIONS, 'lastweek'),
        choice('who', 'a', w('谁来修？', 'Shéi lái xiū?', 'Who comes to fix it?'), [
          o('landlord', '房东自己', 'fángdōng zìjǐ', 'The landlord'),
          o('maker', '厂家的师傅', 'chǎngjiā de shīfu', 'The manufacturer’s repairman'),
          o('estate', '物业的师傅', 'wùyè de shīfu', 'The building’s maintenance man'),
        ], 'maker'),
        time('time', 'a', REPAIR_TIME, '09:00'),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 📦 取快递 — parcels
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const PHONE_TAIL = w('他手机尾号是多少？', 'Tā shǒujī wěihào shì duōshao?', 'What are the last four digits of his phone?');
const PICKUP_CODE = w('取件码是多少？', 'Qǔjiànmǎ shì duōshao?', 'What’s the pickup code?');
const BOX_NO = w('几号柜？', 'Jǐ hào guì?', 'Which box number?');
const LOCKER = w('在哪个快递柜？', 'Zài nǎge kuàidìguì?', 'Which parcel locker?');
const LOCKERS = [
  o('south', '南门的快递柜', 'nán mén de kuàidìguì', 'The locker at the south gate'),
  o('north', '北门的快递柜', 'běi mén de kuàidìguì', 'The locker at the north gate'),
  o('east', '东门的快递柜', 'dōng mén de kuàidìguì', 'The locker at the east gate'),
  o('guard', '门卫室', 'ménwèishì', 'The gatehouse'),
];

const PARCEL: ScenarioSpec = {
  id: 'sc-parcel',
  kind: 'scenario',
  title: 'Pick up a parcel',
  title_zh: '取快递',
  level: 'elementary',
  topic: 'Parcels and lockers',
  summary: 'One is waiting for a parcel with a task card in English, the other is the courier with the delivery list — where it is, the locker, the box number, the pickup code and the time.',
  role_names: { a: 'Recipient', b: 'Courier' },
  tutor_role: 'b',
  emoji: '📦',
  category: 'home',
  roles: { a: w('收件人', 'shōujiànrén', 'Recipient'), b: w('快递员', 'kuàidìyuán', 'Courier') },
  setup: {
    a: w('你在等快递，给快递员打电话问一问。', 'Nǐ zài děng kuàidì, gěi kuàidìyuán dǎ diànhuà wèn yi wèn.', 'You’re waiting for a parcel. Call the courier and find out where it is.'),
    b: w('你是快递员。有人打电话问他的快递，你看派件单告诉他。', 'Nǐ shì kuàidìyuán. Yǒu rén dǎ diànhuà wèn tā de kuàidì, nǐ kàn pàijiàndān gàosu tā.', 'You’re the courier. Someone calls about their parcel — check your delivery list and tell them.'),
  },
  phrases: {
    a: [
      w('我的快递到了吗？', 'Wǒ de kuàidì dào le ma?', 'Has my parcel arrived?'),
      w('我手机尾号是三八一五。', 'Wǒ shǒujī wěihào shì sān bā yāo wǔ.', 'The last four digits of my phone are 3815.'),
      w('放在哪个快递柜？', 'Fàng zài nǎge kuàidìguì?', 'Which locker is it in?'),
      w('取件码是多少？', 'Qǔjiànmǎ shì duōshao?', 'What’s the pickup code?'),
      w('我现在不在家，能放在门卫室吗？', 'Wǒ xiànzài bú zài jiā, néng fàng zài ménwèishì ma?', 'I’m not at home — could you leave it at the gatehouse?'),
      w('我住五号楼一二零三。', 'Wǒ zhù wǔ hào lóu yāo èr líng sān.', 'I live in Building 5, flat 1203.'),
      w('什么时候能送到？', 'Shénme shíhou néng sòng dào?', 'When can you deliver it?'),
    ],
    b: [
      w('您手机尾号是多少？', 'Nín shǒujī wěihào shì duōshao?', 'What are the last four digits of your phone?'),
      w('放在快递柜里了。', 'Fàng zài kuàidìguì li le.', 'It’s in the locker.'),
      w('在小区南门的快递柜，二十三号柜。', 'Zài xiǎoqū nán mén de kuàidìguì, èrshísān hào guì.', 'The locker at the estate’s south gate, box 23.'),
      w('东西太大了，放不进快递柜。', 'Dōngxi tài dà le, fàng bú jìn kuàidìguì.', 'It’s too big for the locker.'),
      w('晚上八点以前去取。', 'Wǎnshang bā diǎn yǐqián qù qǔ.', 'Collect it before 8 pm.'),
      w('需要您本人签收。', 'Xūyào nín běnrén qiānshōu.', 'You need to sign for it yourself.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('放在快递柜里', 'fàng zài kuàidìguì li', 'In the locker'),
      card: [
        l('📦', '我的快递今天到了吗？', 'Wǒ de kuàidì jīntiān dào le ma?', 'Your parcel should have arrived today. Ask where it is.'),
        l('📱', '我手机尾号是3815。', 'Wǒ shǒujī wěihào shì sān bā yāo wǔ.', 'The last four digits of your phone are 3815.'),
        l('📝', '记下来：哪个快递柜？几号柜？取件码？', 'Jì xiàlái: nǎge kuàidìguì? Jǐ hào guì? Qǔjiànmǎ?', 'Note the locker, the box number and the pickup code.'),
      ],
      console: [
        l('📦', '小盒子，今天下午三点放进快递柜了。', 'Xiǎo hézi, jīntiān xiàwǔ sān diǎn fàng jìn kuàidìguì le.', 'A small box, put in a locker at 3 pm today.'),
        l('📍', '北门的快递柜满了，所以放在南门的快递柜。', 'Běi mén de kuàidìguì mǎn le, suǒyǐ fàng zài nán mén de kuàidìguì.', 'The north gate locker was full, so it’s in the south gate one.'),
        l('🔢', '二十三号柜。', 'Èrshísān hào guì.', 'Box 23.'),
        l('🔑', '取件码：082317。', 'Qǔjiànmǎ: líng bā èr sān yāo qī.', 'Pickup code: 082317.'),
      ],
      fields: [
        digits('tail', 'b', PHONE_TAIL, '3815'),
        choice('locker', 'a', LOCKER, LOCKERS, 'south'),
        num('box', 'a', BOX_NO, '23', w('号柜', 'hào guì', 'box')),
        digits('code', 'a', PICKUP_CODE, '082317'),
      ],
    },
    {
      id: 'r2',
      title: w('不在家', 'bú zài jiā', 'Not at home'),
      card: [
        l('🏃', '快递员要送快递，可是我现在不在家。', 'Kuàidìyuán yào sòng kuàidì, kěshì wǒ xiànzài bú zài jiā.', 'The courier is about to deliver, but you’re not at home.'),
        l('🏠', '能放在门卫室吗？', 'Néng fàng zài ménwèishì ma?', 'Ask them to leave it at the gatehouse.'),
        l('🔢', '我住五号楼1203。', 'Wǒ zhù wǔ hào lóu yāo èr líng sān.', 'You live in Building 5, flat 1203.'),
      ],
      console: [
        l('🚪', '放门口不行，小区不让放。', 'Fàng ménkǒu bù xíng, xiǎoqū bú ràng fàng.', 'Not outside the door — the estate doesn’t allow it.'),
        l('🏠', '可以放门卫室，在西门，晚上十点关门。', 'Kěyǐ fàng ménwèishì, zài xī mén, wǎnshang shí diǎn guān mén.', 'The gatehouse is fine — it’s at the west gate and closes at 10 pm.'),
        l('🗣️', '在门卫室取的时候，说房间号就行，不用取件码。', 'Zài ménwèishì qǔ de shíhou, shuō fángjiān hào jiù xíng, bú yòng qǔjiànmǎ.', 'At the gatehouse just give your flat number — no code needed.'),
        l('📦', '也可以放快递柜，在南门，取件码发到手机上。', 'Yě kěyǐ fàng kuàidìguì, zài nán mén, qǔjiànmǎ fā dào shǒujī shang.', 'Or a locker at the south gate — the code is sent to your phone.'),
      ],
      fields: [
        choice('leave', 'b', w('他想让你放在哪儿？', 'Tā xiǎng ràng nǐ fàng zài nǎr?', 'Where does he want it left?'), [
          o('door', '放门口', 'fàng ménkǒu', 'Outside his door'),
          o('guard', '放门卫室', 'fàng ménwèishì', 'At the gatehouse'),
          o('locker', '放快递柜', 'fàng kuàidìguì', 'In a locker'),
          o('tomorrow', '明天再送', 'míngtiān zài sòng', 'Deliver tomorrow'),
        ], 'guard'),
        digits('flat', 'b', w('他住几号房间？', 'Tā zhù jǐ hào fángjiān?', 'What’s his flat number?'), '1203'),
        choice('gate', 'a', w('哪个门的门卫室？', 'Nǎge mén de ménwèishì?', 'Which gate’s gatehouse?'), [
          o('east', '东门', 'dōng mén', 'East gate'),
          o('west', '西门', 'xī mén', 'West gate'),
          o('south', '南门', 'nán mén', 'South gate'),
          o('north', '北门', 'běi mén', 'North gate'),
        ], 'west'),
        time('closes', 'a', w('门卫室几点关门？', 'Ménwèishì jǐ diǎn guān mén?', 'What time does the gatehouse close?'), '22:00'),
        choice('say', 'a', w('取的时候说什么？', 'Qǔ de shíhou shuō shénme?', 'What do you give when you collect it?'), [
          o('flat', '说房间号', 'shuō fángjiān hào', 'Your flat number'),
          o('code', '说取件码', 'shuō qǔjiànmǎ', 'The pickup code'),
          o('passport', '给他看护照', 'gěi tā kàn hùzhào', 'Show your passport'),
        ], 'flat'),
      ],
    },
    {
      id: 'r3',
      title: w('东西太大了', 'dōngxi tài dà le', 'Too big for the locker'),
      card: [
        l('📚', '我在网上买了一个小书架，什么时候到？', 'Wǒ zài wǎngshang mǎi le yí gè xiǎo shūjià, shénme shíhou dào?', 'You bought a small bookcase online. Ask when it’ll arrive.'),
        l('🏢', '我住八号楼1502。', 'Wǒ zhù bā hào lóu yāo wǔ líng èr.', 'You live in Building 8, flat 1502.'),
        l('❓', '要我在家吗？', 'Yào wǒ zài jiā ma?', 'Ask if you need to be at home.'),
      ],
      console: [
        l('📏', '这个太大了，放不进快递柜，要送上门。', 'Zhège tài dà le, fàng bú jìn kuàidìguì, yào sòng shàng mén.', 'It’s too big for a locker — it’ll be delivered to the door.'),
        l('📅', '明天下午三点左右送到。', 'Míngtiān xiàwǔ sān diǎn zuǒyòu sòng dào.', 'It’ll arrive tomorrow at about 3 pm.'),
        l('✍️', '需要本人签收，一定要在家。', 'Xūyào běnrén qiānshōu, yídìng yào zài jiā.', 'You must sign for it yourself — be at home.'),
        l('📞', '到了先给你打电话。', 'Dào le xiān gěi nǐ dǎ diànhuà.', 'I’ll call you when I get there.'),
      ],
      fields: [
        choice('item', 'b', w('他买了什么？', 'Tā mǎi le shénme?', 'What did he buy?'), [
          o('bookcase', '书架', 'shūjià', 'A bookcase'),
          o('chair', '椅子', 'yǐzi', 'A chair'),
          o('lamp', '台灯', 'táidēng', 'A desk lamp'),
          o('desk', '书桌', 'shūzhuō', 'A desk'),
        ], 'bookcase'),
        num('building', 'b', w('他住几号楼？', 'Tā zhù jǐ hào lóu?', 'Which building does he live in?'), '8', w('号楼', 'hào lóu', 'building')),
        digits('flat', 'b', w('他住几号房间？', 'Tā zhù jǐ hào fángjiān?', 'What’s his flat number?'), '1502'),
        time('time', 'a', w('几点送到？', 'Jǐ diǎn sòng dào?', 'What time will it arrive?'), '15:00'),
        choice('sign', 'a', w('要在家吗？', 'Yào zài jiā ma?', 'Do you need to be in?'), [
          o('sign', '要本人签收', 'yào běnrén qiānshōu', 'Yes — you must sign for it'),
          o('door', '放门口就行', 'fàng ménkǒu jiù xíng', 'No — it can be left outside the door'),
          o('locker', '放快递柜', 'fàng kuàidìguì', 'No — it goes in a locker'),
        ], 'sign'),
      ],
    },
    {
      id: 'r4',
      title: w('放错柜子了', 'fàng cuò guìzi le', 'The wrong locker'),
      card: [
        l('😕', '手机上说放在快递柜里了，可是南门十七号柜是空的。', 'Shǒujī shang shuō fàng zài kuàidìguì li le, kěshì nán mén shíqī hào guì shì kōng de.', 'The app says your parcel is in a locker, but box 17 at the south gate is empty.'),
        l('👟', '是一双鞋。', 'Shì yì shuāng xié.', 'It’s a pair of shoes.'),
        l('📱', '我手机尾号是6029。', 'Wǒ shǒujī wěihào shì liù líng èr jiǔ.', 'The last four digits of your phone are 6029.'),
      ],
      console: [
        l('🙇', '不好意思，我放错了，放在北门的快递柜了。', 'Bù hǎoyìsi, wǒ fàng cuò le, fàng zài běi mén de kuàidìguì le.', 'Sorry — I put it in the north gate locker by mistake.'),
        l('🔢', '四十一号柜。', 'Sìshíyī hào guì.', 'Box 41.'),
        l('🔑', '我给你发一个新的取件码：519064。', 'Wǒ gěi nǐ fā yí gè xīn de qǔjiànmǎ: wǔ yāo jiǔ líng liù sì.', 'I’ll send you a new pickup code: 519064.'),
        l('❌', '原来的取件码不能用了。', 'Yuánlái de qǔjiànmǎ bù néng yòng le.', 'The old code won’t work any more.'),
      ],
      fields: [
        digits('tail', 'b', PHONE_TAIL, '6029'),
        choice('item', 'b', w('快递里是什么？', 'Kuàidì li shì shénme?', 'What’s in the parcel?'), [
          o('shoes', '一双鞋', 'yì shuāng xié', 'A pair of shoes'),
          o('book', '一本书', 'yì běn shū', 'A book'),
          o('clothes', '一件衣服', 'yí jiàn yīfu', 'A piece of clothing'),
          o('case', '一个手机壳', 'yí gè shǒujīké', 'A phone case'),
        ], 'shoes'),
        choice('locker', 'a', LOCKER, LOCKERS, 'north'),
        num('box', 'a', BOX_NO, '41', w('号柜', 'hào guì', 'box')),
        digits('code', 'a', w('新的取件码是多少？', 'Xīn de qǔjiànmǎ shì duōshao?', 'What’s the new pickup code?'), '519064'),
      ],
    },
    {
      id: 'r5',
      title: w('放太久了', 'fàng tài jiǔ le', 'Left too long'),
      card: [
        l('📦', '我的快递在快递柜里放了两天了。', 'Wǒ de kuàidì zài kuàidìguì li fàng le liǎng tiān le.', 'Your parcel has been in the locker for two days.'),
        l('😓', '取件码找不到了。', 'Qǔjiànmǎ zhǎo bú dào le.', 'You’ve lost the pickup code.'),
        l('📱', '我手机尾号是7740。', 'Wǒ shǒujī wěihào shì qī qī sì líng.', 'The last four digits of your phone are 7740. Ask if you have to pay anything.'),
      ],
      console: [
        l('⏳', '快递柜免费放十八个小时，超时要交超时费。', 'Kuàidìguì miǎnfèi fàng shíbā gè xiǎoshí, chāoshí yào jiāo chāoshífèi.', 'Lockers are free for 18 hours; after that there’s a fee.'),
        l('💰', '超时费三块，在柜子上扫码付。', 'Chāoshífèi sān kuài, zài guìzi shang sǎo mǎ fù.', 'The fee is ¥3 — scan the code on the locker to pay.'),
        l('📍', '在东门的快递柜，五号柜。', 'Zài dōng mén de kuàidìguì, wǔ hào guì.', 'It’s in the east gate locker, box 5.'),
        l('🔑', '我再发一次取件码：330712。', 'Wǒ zài fā yí cì qǔjiànmǎ: sān sān líng qī yāo èr.', 'I’ll resend the code: 330712.'),
      ],
      fields: [
        digits('tail', 'b', PHONE_TAIL, '7740'),
        num('days', 'b', w('快递放了几天了？', 'Kuàidì fàng le jǐ tiān le?', 'How many days has it been there?'), '2', DAYS),
        num('fee', 'a', w('超时费多少钱？', 'Chāoshífèi duōshao qián?', 'How much is the overdue fee?'), '3', YUAN),
        num('box', 'a', BOX_NO, '5', w('号柜', 'hào guì', 'box')),
        digits('code', 'a', PICKUP_CODE, '330712'),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🩺 看医生 — the doctor
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const SYMPTOMS = w('他哪儿不舒服？', 'Tā nǎr bù shūfu?', 'What are his symptoms?');
const SYM = {
  headache: o('headache', '头疼', 'tóuténg', 'Headache'),
  fever: o('fever', '发烧', 'fāshāo', 'Fever'),
  cough: o('cough', '咳嗽', 'késou', 'Cough'),
  throat: o('throat', '嗓子疼', 'sǎngzi téng', 'Sore throat'),
  nose: o('nose', '流鼻涕', 'liú bítì', 'Runny nose'),
  stomach: o('stomach', '肚子疼', 'dùzi téng', 'Stomach ache'),
  diarrhoea: o('diarrhoea', '拉肚子', 'lā dùzi', 'Diarrhoea'),
  sick: o('sick', '恶心', 'ěxin', 'Feeling sick'),
  eyes: o('eyes', '眼睛痒', 'yǎnjing yǎng', 'Itchy eyes'),
  sneeze: o('sneeze', '打喷嚏', 'dǎ pēntì', 'Sneezing'),
};
const HOW_LONG = w('多长时间了？', 'Duō cháng shíjiān le?', 'How long has it been?');
const DURATIONS = [
  o('oneday', '一天', 'yì tiān', 'One day'),
  o('threedays', '三天', 'sān tiān', 'Three days'),
  o('week', '一个星期', 'yí gè xīngqī', 'A week'),
  o('month', '一个月', 'yí gè yuè', 'A month'),
];
const DIAGNOSIS = w('医生说是什么病？', 'Yīshēng shuō shì shénme bìng?', 'What does the doctor say it is?');

const DOCTOR: ScenarioSpec = {
  id: 'sc-doctor',
  kind: 'scenario',
  title: 'See a doctor',
  title_zh: '看医生',
  level: 'intermediate',
  topic: 'Symptoms and the doctor’s advice',
  summary: 'One feels ill with a task card in English, the other is the doctor — the symptoms and since when, then what it is, what to do and when to come back.',
  role_names: { a: 'Patient', b: 'Doctor' },
  tutor_role: 'b',
  emoji: '🩺',
  category: 'health',
  roles: { a: w('病人', 'bìngrén', 'Patient'), b: w('医生', 'yīshēng', 'Doctor') },
  setup: {
    a: w('你不舒服，去医院看医生。', 'Nǐ bù shūfu, qù yīyuàn kàn yīshēng.', 'You feel ill and you’re seeing a doctor. Describe your symptoms, then note what the doctor says.'),
    b: w('你是医生。先问病人哪儿不舒服、多长时间了，再告诉他是什么病、怎么办。', 'Nǐ shì yīshēng. Xiān wèn bìngrén nǎr bù shūfu, duō cháng shíjiān le, zài gàosu tā shì shénme bìng, zěnme bàn.', 'You’re the doctor. Ask about the symptoms and how long, then give the diagnosis and advice on your console.'),
  },
  phrases: {
    a: [
      w('我头疼，还有点儿发烧。', 'Wǒ tóuténg, hái yǒudiǎnr fāshāo.', 'I have a headache and a bit of a fever.'),
      w('我咳嗽，嗓子也疼。', 'Wǒ késou, sǎngzi yě téng.', 'I have a cough, and my throat hurts too.'),
      w('已经三天了。', 'Yǐjīng sān tiān le.', 'It’s been three days.'),
      w('我对青霉素过敏。', 'Wǒ duì qīngméisù guòmǐn.', 'I’m allergic to penicillin.'),
      w('严重吗？', 'Yánzhòng ma?', 'Is it serious?'),
      w('有什么不能吃的吗？', 'Yǒu shénme bù néng chī de ma?', 'Is there anything I shouldn’t eat?'),
      w('什么时候再来？', 'Shénme shíhou zài lái?', 'When should I come back?'),
    ],
    b: [
      w('你哪儿不舒服？', 'Nǐ nǎr bù shūfu?', 'What seems to be the problem?'),
      w('多长时间了？', 'Duō cháng shíjiān le?', 'How long has it been?'),
      w('发烧吗？多少度？', 'Fāshāo ma? Duōshao dù?', 'Do you have a fever? How high?'),
      w('你对什么药过敏吗？', 'Nǐ duì shénme yào guòmǐn ma?', 'Are you allergic to any medicine?'),
      w('是感冒，不严重。', 'Shì gǎnmào, bù yánzhòng.', 'It’s a cold — nothing serious.'),
      w('多喝水，好好休息。', 'Duō hē shuǐ, hǎohǎo xiūxi.', 'Drink plenty of water and get some rest.'),
      w('三天以后还不好，再来看看。', 'Sān tiān yǐhòu hái bù hǎo, zài lái kànkan.', 'If it’s no better in three days, come back.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('感冒发烧', 'gǎnmào fāshāo', 'A cold with a fever'),
      card: [
        l('🤒', '我头疼，还有点儿发烧。', 'Wǒ tóuténg, hái yǒudiǎnr fāshāo.', 'You have a headache and a slight fever.'),
        l('📅', '昨天开始的，一天了。', 'Zuótiān kāishǐ de, yì tiān le.', 'It started yesterday — one day.'),
        l('🌡️', '今天早上三十八度五。', 'Jīntiān zǎoshang sānshíbā dù wǔ.', 'This morning your temperature was 38.5 °C.'),
        l('❓', '严重吗？要休息几天？', 'Yánzhòng ma? Yào xiūxi jǐ tiān?', 'Ask if it’s serious and how many days to rest.'),
      ],
      console: [
        l('🩺', '是感冒，不严重。', 'Shì gǎnmào, bù yánzhòng.', 'It’s a cold — nothing serious.'),
        l('💊', '不用打针，吃点儿感冒药就行。', 'Bú yòng dǎzhēn, chī diǎnr gǎnmàoyào jiù xíng.', 'No injection needed — just some cold medicine.'),
        l('🛌', '多喝水，在家休息两天。', 'Duō hē shuǐ, zài jiā xiūxi liǎng tiān.', 'Drink plenty of water and rest at home for two days.'),
        l('🔁', '如果三天以后还不好，再来。', 'Rúguǒ sān tiān yǐhòu hái bù hǎo, zài lái.', 'If it’s no better in three days, come back.'),
      ],
      fields: [
        multi('symptoms', 'b', SYMPTOMS, [SYM.headache, SYM.fever, SYM.cough, SYM.throat, SYM.nose, SYM.stomach], ['headache', 'fever']),
        choice('howlong', 'b', HOW_LONG, DURATIONS, 'oneday'),
        num('temp', 'b', w('他发烧多少度？', 'Tā fāshāo duōshao dù?', 'What’s his temperature?'), '38.5', DEGREES),
        choice('diagnosis', 'a', DIAGNOSIS, [
          o('cold', '感冒', 'gǎnmào', 'A cold'),
          o('flu', '流感', 'liúgǎn', 'Flu'),
          o('allergy', '过敏', 'guòmǐn', 'An allergy'),
          o('stomach', '肠胃炎', 'chángwèiyán', 'A stomach bug'),
        ], 'cold'),
        num('rest', 'a', w('在家休息几天？', 'Zài jiā xiūxi jǐ tiān?', 'How many days’ rest at home?'), '2', DAYS),
      ],
    },
    {
      id: 'r2',
      title: w('嗓子发炎', 'sǎngzi fāyán', 'A throat infection'),
      card: [
        l('😷', '我咳嗽，嗓子也很疼。', 'Wǒ késou, sǎngzi yě hěn téng.', 'You have a cough and a sore throat.'),
        l('📅', '已经一个星期了。', 'Yǐjīng yí gè xīngqī le.', 'It’s been a week already.'),
        l('❓', '是什么病？药吃几天？有什么不能吃的？', 'Shì shénme bìng? Yào chī jǐ tiān? Yǒu shénme bù néng chī de?', 'Ask what it is, how many days to take the medicine and what you shouldn’t eat.'),
      ],
      console: [
        l('🩺', '嗓子发炎了。', 'Sǎngzi fāyán le.', 'It’s a throat infection.'),
        l('💊', '给你开消炎药，吃五天。', 'Gěi nǐ kāi xiāoyányào, chī wǔ tiān.', 'I’ll prescribe antibiotics — take them for five days.'),
        l('🌶️', '这几天别吃辣的。', 'Zhè jǐ tiān bié chī là de.', 'No spicy food for the next few days.'),
        l('🫖', '多喝温水，少说话。', 'Duō hē wēnshuǐ, shǎo shuōhuà.', 'Drink warm water and talk less.'),
        l('🩻', '吃完药还不好的话，来拍个片子。', 'Chī wán yào hái bù hǎo de huà, lái pāi gè piānzi.', 'If it’s no better after the medicine, come back for an X-ray.'),
      ],
      fields: [
        multi('symptoms', 'b', SYMPTOMS, [SYM.headache, SYM.fever, SYM.cough, SYM.throat, SYM.nose, SYM.diarrhoea], ['cough', 'throat']),
        choice('howlong', 'b', HOW_LONG, DURATIONS, 'week'),
        choice('diagnosis', 'a', DIAGNOSIS, [
          o('cold', '感冒', 'gǎnmào', 'A cold'),
          o('throat', '嗓子发炎', 'sǎngzi fāyán', 'A throat infection'),
          o('flu', '流感', 'liúgǎn', 'Flu'),
          o('allergy', '过敏', 'guòmǐn', 'An allergy'),
        ], 'throat'),
        num('days', 'a', w('药吃几天？', 'Yào chī jǐ tiān?', 'How many days of medicine?'), '5', DAYS),
        choice('avoid', 'a', w('这几天别吃什么？', 'Zhè jǐ tiān bié chī shénme?', 'What should you avoid for now?'), [
          o('spicy', '辣的', 'là de', 'Spicy food'),
          o('sweet', '甜的', 'tián de', 'Sweet things'),
          o('seafood', '海鲜', 'hǎixiān', 'Seafood'),
          o('fruit', '水果', 'shuǐguǒ', 'Fruit'),
        ], 'spicy'),
      ],
    },
    {
      id: 'r3',
      title: w('吃坏肚子了', 'chī huài dùzi le', 'An upset stomach'),
      card: [
        l('🤢', '我肚子疼，还拉肚子。', 'Wǒ dùzi téng, hái lā dùzi.', 'You have stomach ache and diarrhoea.'),
        l('🦐', '昨天晚上吃了海鲜，然后就开始了。', 'Zuótiān wǎnshang chī le hǎixiān, ránhòu jiù kāishǐ le.', 'It started after a seafood dinner last night.'),
        l('❓', '要检查吗？在哪儿检查？能吃什么？', 'Yào jiǎnchá ma? Zài nǎr jiǎnchá? Néng chī shénme?', 'Ask if you need a test, where, and what you can eat.'),
      ],
      console: [
        l('🩺', '可能是肠胃炎，先去验个血。', 'Kěnéng shì chángwèiyán, xiān qù yàn gè xuè.', 'Probably a stomach bug — get a blood test first.'),
        l('🧪', '验血在二楼，结果半个小时出来。', 'Yàn xuè zài èr lóu, jiéguǒ bàn gè xiǎoshí chūlái.', 'Blood tests are on the 2nd floor; results in half an hour.'),
        l('🥣', '这两天只喝粥，别吃凉的。', 'Zhè liǎng tiān zhǐ hē zhōu, bié chī liáng de.', 'Only rice porridge for a couple of days — nothing cold.'),
        l('🔁', '拿到结果再回来找我。', 'Ná dào jiéguǒ zài huílái zhǎo wǒ.', 'Come back to me with the results.'),
      ],
      fields: [
        multi('symptoms', 'b', SYMPTOMS, [SYM.headache, SYM.fever, SYM.stomach, SYM.diarrhoea, SYM.sick, SYM.cough], ['stomach', 'diarrhoea']),
        choice('ate', 'b', w('他吃了什么？', 'Tā chī le shénme?', 'What did he eat?'), [
          o('seafood', '海鲜', 'hǎixiān', 'Seafood'),
          o('hotpot', '火锅', 'huǒguō', 'Hotpot'),
          o('bbq', '烧烤', 'shāokǎo', 'Barbecue'),
          o('icecream', '冰淇淋', 'bīngqílín', 'Ice cream'),
        ], 'seafood'),
        choice('test', 'a', w('要做什么检查？', 'Yào zuò shénme jiǎnchá?', 'What test do you need?'), [
          o('blood', '验血', 'yàn xuè', 'A blood test'),
          o('xray', '拍片子', 'pāi piānzi', 'An X-ray'),
          o('urine', '验尿', 'yàn niào', 'A urine test'),
        ], 'blood'),
        num('floor', 'a', w('在几楼检查？', 'Zài jǐ lóu jiǎnchá?', 'Which floor is the test on?'), '2', FLOOR),
        choice('eat', 'a', w('这两天吃什么？', 'Zhè liǎng tiān chī shénme?', 'What should you eat for now?'), [
          o('porridge', '只喝粥', 'zhǐ hē zhōu', 'Only rice porridge'),
          o('fruit', '多吃水果', 'duō chī shuǐguǒ', 'Lots of fruit'),
          o('milk', '多喝牛奶', 'duō hē niúnǎi', 'Lots of milk'),
          o('cold', '吃凉的', 'chī liáng de', 'Cold food'),
        ], 'porridge'),
      ],
    },
    {
      id: 'r4',
      title: w('对青霉素过敏', 'duì qīngméisù guòmǐn', 'Allergic to penicillin'),
      card: [
        l('🤒', '我发烧，嗓子很疼。', 'Wǒ fāshāo, sǎngzi hěn téng.', 'You have a fever and a very sore throat.'),
        l('📅', '已经三天了。', 'Yǐjīng sān tiān le.', 'It’s been three days.'),
        l('⚠️', '我对青霉素过敏。', 'Wǒ duì qīngméisù guòmǐn.', 'Important: you’re allergic to penicillin. Tell the doctor.'),
      ],
      console: [
        l('🩺', '是扁桃体发炎。', 'Shì biǎntáotǐ fāyán.', 'It’s tonsillitis.'),
        l('💊', '一般用青霉素或者头孢；对这两种药过敏的话，换别的消炎药。', 'Yìbān yòng qīngméisù huòzhě tóubāo; duì zhè liǎng zhǒng yào guòmǐn de huà, huàn bié de xiāoyányào.', 'Usually penicillin or a cephalosporin — if they’re allergic to either, use another antibiotic.'),
        l('💉', '要输两天液，每天上午来。', 'Yào shū liǎng tiān yè, měi tiān shàngwǔ lái.', 'Two days on a drip — come every morning.'),
        l('🛌', '这几天别去上班。', 'Zhè jǐ tiān bié qù shàngbān.', 'Don’t go to work for the next few days.'),
      ],
      fields: [
        multi('symptoms', 'b', SYMPTOMS, [SYM.headache, SYM.fever, SYM.cough, SYM.throat, SYM.nose, SYM.stomach], ['fever', 'throat']),
        choice('howlong', 'b', HOW_LONG, DURATIONS, 'threedays'),
        choice('allergy', 'b', w('他对什么过敏？', 'Tā duì shénme guòmǐn?', 'What is he allergic to?'), [
          o('penicillin', '青霉素', 'qīngméisù', 'Penicillin'),
          o('cephalo', '头孢', 'tóubāo', 'Cephalosporins'),
          o('seafood', '海鲜', 'hǎixiān', 'Seafood'),
          o('pollen', '花粉', 'huāfěn', 'Pollen'),
          o('none', '没有过敏', 'méiyǒu guòmǐn', 'Nothing'),
        ], 'penicillin'),
        choice('diagnosis', 'a', DIAGNOSIS, [
          o('cold', '感冒', 'gǎnmào', 'A cold'),
          o('tonsils', '扁桃体发炎', 'biǎntáotǐ fāyán', 'Tonsillitis'),
          o('flu', '流感', 'liúgǎn', 'Flu'),
          o('allergy', '过敏', 'guòmǐn', 'An allergy'),
        ], 'tonsils'),
        num('drip', 'a', w('输几天液？', 'Shū jǐ tiān yè?', 'How many days on a drip?'), '2', DAYS),
      ],
    },
    {
      id: 'r5',
      title: w('脚扭了', 'jiǎo niǔ le', 'A twisted ankle'),
      card: [
        l('🏀', '我今天早上打篮球，右脚扭了。', 'Wǒ jīntiān zǎoshang dǎ lánqiú, yòu jiǎo niǔ le.', 'You twisted your right ankle playing basketball this morning.'),
        l('🦶', '脚肿了，走路很疼。', 'Jiǎo zhǒng le, zǒulù hěn téng.', 'It’s swollen and hurts when you walk.'),
        l('❓', '骨折了吗？要冰敷还是热敷？多久不能运动？', 'Gǔzhé le ma? Yào bīngfū háishi rèfū? Duō jiǔ bù néng yùndòng?', 'Ask if it’s broken, whether to use ice or heat, and how long without sport.'),
      ],
      console: [
        l('🩻', '拍了片子，没有骨折。', 'Pāi le piānzi, méiyǒu gǔzhé.', 'The X-ray shows it’s not broken.'),
        l('🧊', '先冰敷，别热敷。', 'Xiān bīngfū, bié rèfū.', 'Ice it — no heat.'),
        l('🚫', '七天之内别运动。', 'Qī tiān zhīnèi bié yùndòng.', 'No sport for seven days.'),
        l('🔁', '两个星期以后再来复查。', 'Liǎng gè xīngqī yǐhòu zài lái fùchá.', 'Come back for a check-up in two weeks.'),
      ],
      fields: [
        choice('where', 'b', w('哪儿受伤了？', 'Nǎr shòushāng le?', 'Where is he hurt?'), [
          o('leftfoot', '左脚', 'zuǒ jiǎo', 'Left foot'),
          o('rightfoot', '右脚', 'yòu jiǎo', 'Right foot'),
          o('lefthand', '左手', 'zuǒ shǒu', 'Left hand'),
          o('righthand', '右手', 'yòu shǒu', 'Right hand'),
        ], 'rightfoot'),
        choice('how', 'b', w('怎么受伤的？', 'Zěnme shòushāng de?', 'How did it happen?'), [
          o('basketball', '打篮球', 'dǎ lánqiú', 'Playing basketball'),
          o('running', '跑步', 'pǎobù', 'Running'),
          o('hiking', '爬山', 'pá shān', 'Hiking'),
          o('football', '踢足球', 'tī zúqiú', 'Playing football'),
        ], 'basketball'),
        choice('broken', 'a', w('骨折了吗？', 'Gǔzhé le ma?', 'Is it broken?'), [
          o('yes', '骨折了', 'gǔzhé le', 'Yes, it’s broken'),
          o('no', '没有骨折', 'méiyǒu gǔzhé', 'No, it’s not broken'),
          o('unknown', '还不知道', 'hái bù zhīdào', 'Not known yet'),
        ], 'no'),
        choice('treat', 'a', w('冰敷还是热敷？', 'Bīngfū háishi rèfū?', 'Ice or heat?'), [
          o('ice', '冰敷', 'bīngfū', 'Ice'),
          o('heat', '热敷', 'rèfū', 'Heat'),
          o('neither', '都不用', 'dōu bú yòng', 'Neither'),
        ], 'ice'),
        num('nosport', 'a', w('几天不能运动？', 'Jǐ tiān bù néng yùndòng?', 'How many days without sport?'), '7', DAYS),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 💊 去药店 — the pharmacy
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const TIMES_A_DAY = w('一天吃几次？', 'Yì tiān chī jǐ cì?', 'How many times a day?');
const TIMES = [
  o('once', '一天一次', 'yì tiān yí cì', 'Once a day'),
  o('twice', '一天两次', 'yì tiān liǎng cì', 'Twice a day'),
  o('three', '一天三次', 'yì tiān sān cì', 'Three times a day'),
  o('four', '一天四次', 'yì tiān sì cì', 'Four times a day'),
];
const WHEN_TAKE = w('什么时候吃？', 'Shénme shíhou chī?', 'When do you take it?');
const MEALS = [
  o('before', '饭前', 'fàn qián', 'Before meals'),
  o('after', '饭后', 'fàn hòu', 'After meals'),
  o('bed', '睡前', 'shuì qián', 'At bedtime'),
];
const TABLETS = w('片', 'piàn', 'tablets');
const ML = w('毫升', 'háoshēng', 'ml');

const PHARMACY: ScenarioSpec = {
  id: 'sc-pharmacy',
  kind: 'scenario',
  title: 'At the pharmacy',
  title_zh: '去药店买药',
  level: 'elementary',
  topic: 'Buying medicine',
  summary: 'One buys medicine with a task card in English, the other is behind the pharmacy counter — how many times a day, how much each time, before or after meals, and the price.',
  role_names: { a: 'Customer', b: 'Pharmacy assistant' },
  tutor_role: 'b',
  emoji: '💊',
  category: 'health',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('药店店员', 'yàodiàn diànyuán', 'Pharmacy assistant') },
  setup: {
    a: w('你不舒服，去药店买药。', 'Nǐ bù shūfu, qù yàodiàn mǎi yào.', 'You’re not feeling well and go to a pharmacy. Say what’s wrong, then note how to take the medicine.'),
    b: w('你在药店工作。问他哪儿不舒服，给他拿药，告诉他怎么吃。', 'Nǐ zài yàodiàn gōngzuò. Wèn tā nǎr bù shūfu, gěi tā ná yào, gàosu tā zěnme chī.', 'You work in a pharmacy. Ask what’s wrong, find the medicine and explain how to take it.'),
  },
  phrases: {
    a: [
      w('有治感冒的药吗？一天吃几次？', 'Yǒu zhì gǎnmào de yào ma? Yì tiān chī jǐ cì?', 'Do you have anything for a cold? How many times a day do I take it?'),
      w('一次吃几片？', 'Yí cì chī jǐ piàn?', 'How many tablets each time?'),
      w('饭前吃还是饭后吃？', 'Fàn qián chī háishi fàn hòu chī?', 'Before or after meals?'),
      w('多少钱一盒？', 'Duōshao qián yì hé?', 'How much is a box?'),
      w('吃了会困吗？', 'Chī le huì kùn ma?', 'Will it make me sleepy?'),
      w('我要两盒。', 'Wǒ yào liǎng hé.', 'I’ll take two boxes.'),
      w('给小孩吃可以吗？', 'Gěi xiǎohái chī kěyǐ ma?', 'Is it OK for a child?'),
    ],
    b: [
      w('你哪儿不舒服？', 'Nǐ nǎr bù shūfu?', 'What’s the matter?'),
      w('一天三次，一次两片。', 'Yì tiān sān cì, yí cì liǎng piàn.', 'Three times a day, two tablets each time.'),
      w('饭后吃。', 'Fàn hòu chī.', 'Take it after meals.'),
      w('这个药吃了会困，别开车。', 'Zhège yào chī le huì kùn, bié kāichē.', 'This one makes you drowsy — don’t drive.'),
      w('这个卖完了，你试试这个。', 'Zhège mài wán le, nǐ shìshi zhège.', 'That’s sold out — try this one.'),
      w('一盒二十八块。', 'Yì hé èrshíbā kuài.', 'It’s ¥28 a box.'),
      w('你要几盒？', 'Nǐ yào jǐ hé?', 'How many boxes would you like?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('感冒药', 'gǎnmàoyào', 'Cold medicine'),
      card: [
        l('🤧', '我感冒了，流鼻涕，头疼。有治感冒的药吗？', 'Wǒ gǎnmào le, liú bítì, tóuténg. Yǒu zhì gǎnmào de yào ma?', 'You have a cold: a runny nose and a headache. Ask for cold medicine.'),
        l('📦', '我要两盒。', 'Wǒ yào liǎng hé.', 'You want two boxes.'),
        l('❓', '怎么吃？一共多少钱？', 'Zěnme chī? Yígòng duōshao qián?', 'Ask how to take it and how much it is altogether.'),
      ],
      console: [
        l('💊', '感冒药：一天三次，一次两片。', 'Gǎnmàoyào: yì tiān sān cì, yí cì liǎng piàn.', 'Cold medicine: three times a day, two tablets each time.'),
        l('🍚', '饭后吃。', 'Fàn hòu chī.', 'After meals.'),
        l('💰', '一盒二十八块。', 'Yì hé èrshíbā kuài.', '¥28 a box.'),
        l('😴', '吃了可能有点儿困。', 'Chī le kěnéng yǒudiǎnr kùn.', 'It may make you a little drowsy.'),
      ],
      fields: [
        multi('symptoms', 'b', w('他有什么症状？', 'Tā yǒu shénme zhèngzhuàng?', 'What are his symptoms?'), [SYM.nose, SYM.headache, SYM.fever, SYM.cough, SYM.throat], ['nose', 'headache']),
        num('boxes', 'b', w('他要几盒？', 'Tā yào jǐ hé?', 'How many boxes does he want?'), '2', w('盒', 'hé', 'boxes')),
        choice('times', 'a', TIMES_A_DAY, TIMES, 'three'),
        num('each', 'a', w('一次吃几片？', 'Yí cì chī jǐ piàn?', 'How many tablets each time?'), '2', TABLETS),
        num('total', 'a', w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), '56', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('止咳糖浆', 'zhǐké tángjiāng', 'Cough syrup'),
      card: [
        l('😷', '我咳嗽很厉害，晚上更厉害。', 'Wǒ késou hěn lìhai, wǎnshang gèng lìhai.', 'You have a bad cough — worst at night.'),
        l('📅', '已经三天了。', 'Yǐjīng sān tiān le.', 'It’s been three days.'),
        l('🥄', '我不想吃药片，有糖浆吗？', 'Wǒ bù xiǎng chī yàopiàn, yǒu tángjiāng ma?', 'You don’t want tablets — ask for a syrup, and how to take it.'),
      ],
      console: [
        l('🧴', '止咳糖浆：一天三次，一次十毫升。', 'Zhǐké tángjiāng: yì tiān sān cì, yí cì shí háoshēng.', 'Cough syrup: three times a day, 10 ml each time.'),
        l('🍚', '饭后喝，喝完以后半个小时之内别喝水。', 'Fàn hòu hē, hē wán yǐhòu bàn gè xiǎoshí zhīnèi bié hē shuǐ.', 'After meals; no water for half an hour afterwards.'),
        l('💰', '一瓶三十五块。', 'Yì píng sānshíwǔ kuài.', '¥35 a bottle.'),
        l('🏥', '一个星期还不好，去医院看看。', 'Yí gè xīngqī hái bù hǎo, qù yīyuàn kànkan.', 'If it’s no better in a week, see a doctor.'),
      ],
      fields: [
        num('days', 'b', w('咳嗽几天了？', 'Késou jǐ tiān le?', 'How many days has he been coughing?'), '3', DAYS),
        choice('worse', 'b', w('什么时候咳得最厉害？', 'Shénme shíhou ké de zuì lìhai?', 'When is the cough worst?'), [
          o('night', '晚上', 'wǎnshang', 'At night'),
          o('morning', '早上', 'zǎoshang', 'In the morning'),
          o('afternoon', '下午', 'xiàwǔ', 'In the afternoon'),
        ], 'night'),
        choice('times', 'a', TIMES_A_DAY, TIMES, 'three'),
        num('dose', 'a', w('一次喝多少？', 'Yí cì hē duōshao?', 'How much each time?'), '10', ML),
        choice('when', 'a', WHEN_TAKE, MEALS, 'after'),
      ],
    },
    {
      id: 'r3',
      title: w('卖完了', 'mài wán le', 'Sold out'),
      card: [
        l('🚽', '我今天早上开始拉肚子，不发烧。', 'Wǒ jīntiān zǎoshang kāishǐ lā dùzi, bù fāshāo.', 'You’ve had diarrhoea since this morning. No fever.'),
        l('💊', '朋友让我买黄连素。', 'Péngyou ràng wǒ mǎi huángliánsù.', 'A friend told you to buy berberine — huángliánsù. Ask for it.'),
        l('❓', '怎么吃？饭前还是饭后？', 'Zěnme chī? Fàn qián háishi fàn hòu?', 'Ask how to take whatever they give you.'),
      ],
      console: [
        l('❌', '黄连素卖完了。', 'Huángliánsù mài wán le.', 'Berberine is sold out.'),
        l('📦', '你试试这个止泻冲剂。', 'Nǐ shìshi zhège zhǐxiè chōngjì.', 'Try this anti-diarrhoea powder.'),
        l('💊', '一天两次，一次一袋，用温水冲。', 'Yì tiān liǎng cì, yí cì yí dài, yòng wēnshuǐ chōng.', 'Twice a day, one sachet each time, mixed with warm water.'),
        l('🍚', '饭前吃。', 'Fàn qián chī.', 'Before meals.'),
        l('🏥', '发烧的话要去医院。', 'Fāshāo de huà yào qù yīyuàn.', 'With a fever, go to the hospital.'),
      ],
      fields: [
        choice('since', 'b', w('什么时候开始的？', 'Shénme shíhou kāishǐ de?', 'When did it start?'), [
          o('lastnight', '昨天晚上', 'zuótiān wǎnshang', 'Last night'),
          o('morning', '今天早上', 'jīntiān zǎoshang', 'This morning'),
          o('noon', '今天中午', 'jīntiān zhōngwǔ', 'This lunchtime'),
        ], 'morning'),
        choice('fever', 'b', w('他发烧吗？', 'Tā fāshāo ma?', 'Does he have a fever?'), [
          o('yes', '发烧', 'fāshāo', 'Yes'),
          o('no', '不发烧', 'bù fāshāo', 'No'),
          o('unsure', '不知道', 'bù zhīdào', 'He doesn’t know'),
        ], 'no'),
        choice('stock', 'a', w('黄连素有吗？', 'Huángliánsù yǒu ma?', 'Do they have berberine?'), [
          o('yes', '有', 'yǒu', 'Yes'),
          o('soldout', '卖完了', 'mài wán le', 'Sold out'),
          o('tomorrow', '明天到', 'míngtiān dào', 'Arriving tomorrow'),
        ], 'soldout'),
        choice('times', 'a', TIMES_A_DAY, TIMES, 'twice'),
        choice('when', 'a', WHEN_TAKE, MEALS, 'before'),
      ],
    },
    {
      id: 'r4',
      title: w('过敏药', 'guòmǐnyào', 'Allergy tablets'),
      card: [
        l('🤧', '我眼睛很痒，一直打喷嚏。', 'Wǒ yǎnjing hěn yǎng, yìzhí dǎ pēntì.', 'Your eyes are itchy and you keep sneezing.'),
        l('🚗', '我每天早上开车上班，这个药吃了会困吗？', 'Wǒ měi tiān zǎoshang kāichē shàngbān, zhège yào chī le huì kùn ma?', 'You drive to work every morning — ask if the medicine makes you sleepy.'),
        l('❓', '怎么吃？多少钱？', 'Zěnme chī? Duōshao qián?', 'Ask how to take it and the price.'),
      ],
      console: [
        l('💊', '过敏药：一天一次，一次一片。', 'Guòmǐnyào: yì tiān yí cì, yí cì yí piàn.', 'Allergy tablets: once a day, one tablet.'),
        l('😴', '吃了会困，所以晚上睡前吃。', 'Chī le huì kùn, suǒyǐ wǎnshang shuì qián chī.', 'They make you drowsy, so take them at bedtime.'),
        l('🚗', '吃了药别开车。', 'Chī le yào bié kāichē.', 'Don’t drive after taking one.'),
        l('💰', '一盒四十六块，十片。', 'Yì hé sìshíliù kuài, shí piàn.', '¥46 for a box of ten.'),
      ],
      fields: [
        multi('symptoms', 'b', w('他有什么症状？', 'Tā yǒu shénme zhèngzhuàng?', 'What are his symptoms?'), [SYM.eyes, SYM.sneeze, SYM.fever, SYM.cough, SYM.headache], ['eyes', 'sneeze']),
        choice('drives', 'b', w('他什么时候开车？', 'Tā shénme shíhou kāichē?', 'When does he drive?'), [
          o('morning', '每天早上', 'měi tiān zǎoshang', 'Every morning'),
          o('evening', '每天晚上', 'měi tiān wǎnshang', 'Every evening'),
          o('weekend', '周末', 'zhōumò', 'At weekends'),
        ], 'morning'),
        choice('times', 'a', TIMES_A_DAY, TIMES, 'once'),
        choice('when', 'a', WHEN_TAKE, MEALS, 'bed'),
        num('price', 'a', w('一盒多少钱？', 'Yì hé duōshao qián?', 'How much is a box?'), '46', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('给孩子买退烧药', 'gěi háizi mǎi tuìshāoyào', 'Fever medicine for a child'),
      card: [
        l('👦', '我朋友的儿子发烧了，他七岁。', 'Wǒ péngyou de érzi fāshāo le, tā qī suì.', 'Your friend’s son has a fever. He’s seven.'),
        l('🌡️', '他现在三十八度八。', 'Tā xiànzài sānshíbā dù bā.', 'His temperature is 38.8 °C.'),
        l('❓', '一次吃多少？隔多久吃一次？', 'Yí cì chī duōshao? Gé duō jiǔ chī yí cì?', 'Ask for children’s fever medicine: how much each time and how often.'),
      ],
      console: [
        l('🧴', '儿童退烧药，按年龄吃：', 'Értóng tuìshāoyào, àn niánlíng chī:', 'Children’s fever medicine — the dose depends on age:'),
        l('👶', '三到五岁，一次五毫升。', 'Sān dào wǔ suì, yí cì wǔ háoshēng.', 'Age 3 to 5: 5 ml each time.'),
        l('🧒', '六到八岁，一次八毫升。', 'Liù dào bā suì, yí cì bā háoshēng.', 'Age 6 to 8: 8 ml each time.'),
        l('⏱️', '两次之间至少隔六个小时，一天最多四次。', 'Liǎng cì zhījiān zhìshǎo gé liù gè xiǎoshí, yì tiān zuìduō sì cì.', 'At least six hours between doses, no more than four a day.'),
        l('🏥', '超过三十九度，马上去医院。', 'Chāoguò sānshíjiǔ dù, mǎshàng qù yīyuàn.', 'Over 39 °C, go straight to hospital.'),
      ],
      fields: [
        num('age', 'b', w('孩子几岁？', 'Háizi jǐ suì?', 'How old is the child?'), '7', w('岁', 'suì', 'years old')),
        num('temp', 'b', w('孩子发烧多少度？', 'Háizi fāshāo duōshao dù?', 'What’s the child’s temperature?'), '38.8', DEGREES),
        num('dose', 'a', w('一次吃多少？', 'Yí cì chī duōshao?', 'How much each time?'), '8', ML),
        num('hours', 'a', w('至少隔几个小时？', 'Zhìshǎo gé jǐ gè xiǎoshí?', 'At least how many hours between doses?'), '6', w('小时', 'xiǎoshí', 'hours')),
        num('hospital', 'a', w('超过多少度要去医院？', 'Chāoguò duōshao dù yào qù yīyuàn?', 'Above what temperature should he go to hospital?'), '39', DEGREES),
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 🏥 医院挂号 — hospital registration
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const DEPT = w('他要挂哪个科？', 'Tā yào guà nǎge kē?', 'Which department does he want?');
const DEPTS = [
  o('internal', '内科', 'nèikē', 'Internal medicine'),
  o('surgery', '外科', 'wàikē', 'Surgery'),
  o('eye', '眼科', 'yǎnkē', 'Eye clinic'),
  o('skin', '皮肤科', 'pífūkē', 'Dermatology'),
  o('dental', '口腔科', 'kǒuqiāngkē', 'Dental clinic'),
];
const APPT_TYPE = w('他要挂什么号？', 'Tā yào guà shénme hào?', 'What kind of appointment does he want?');
const APPT_TYPES = [
  o('regular', '普通号', 'pǔtōnghào', 'A regular appointment'),
  o('specialist', '专家号', 'zhuānjiāhào', 'A specialist appointment'),
  o('emergency', '急诊', 'jízhěn', 'A&E'),
];
const REG_FEE = w('挂号费多少钱？', 'Guàhàofèi duōshao qián?', 'How much is the registration fee?');
const QUEUE_NO = w('你是几号？', 'Nǐ shì jǐ hào?', 'What’s your queue number?');
const VISIT = w('他是第一次来吗？', 'Tā shì dì yī cì lái ma?', 'Is this his first visit?');
const VISITS = [
  o('first', '第一次来', 'dì yī cì lái', 'First visit'),
  o('followup', '来复诊', 'lái fùzhěn', 'A follow-up visit'),
  o('results', '来拿检查结果', 'lái ná jiǎnchá jiéguǒ', 'Collecting test results'),
];

const HOSPITAL: ScenarioSpec = {
  id: 'sc-hospital-registration',
  kind: 'scenario',
  title: 'Register at a hospital',
  title_zh: '医院挂号',
  level: 'intermediate',
  topic: 'Hospital registration',
  summary: 'One registers at a hospital with a task card in English, the other is at the registration desk — which department, what kind of appointment, the fee, the queue number and where to go.',
  role_names: { a: 'Patient', b: 'Registration desk' },
  tutor_role: 'b',
  emoji: '🏥',
  category: 'health',
  roles: { a: w('病人', 'bìngrén', 'Patient'), b: w('挂号处', 'guàhàochù', 'Registration desk') },
  setup: {
    a: w('你在医院挂号处，要挂号看病。', 'Nǐ zài yīyuàn guàhàochù, yào guàhào kànbìng.', 'You’re at the hospital registration desk. Say what you need, then note the fee, your number and where to go.'),
    b: w('你在医院挂号处工作。问清楚他要挂什么号，告诉他多少钱、几号、在哪儿看。', 'Nǐ zài yīyuàn guàhàochù gōngzuò. Wèn qīngchu tā yào guà shénme hào, gàosu tā duōshao qián, jǐ hào, zài nǎr kàn.', 'You work at the registration desk. Find out what they need, then give the fee, the queue number and where to go.'),
  },
  phrases: {
    a: [
      w('我想挂一个内科的号。', 'Wǒ xiǎng guà yí gè nèikē de hào.', 'I’d like an appointment in internal medicine.'),
      w('我是第一次来。', 'Wǒ shì dì yī cì lái.', 'It’s my first time here.'),
      w('我要挂专家号。', 'Wǒ yào guà zhuānjiāhào.', 'I’d like a specialist appointment.'),
      w('挂号费多少钱？', 'Guàhàofèi duōshao qián?', 'How much is the registration fee?'),
      w('在几楼看？', 'Zài jǐ lóu kàn?', 'Which floor do I go to?'),
      w('前面还有几个人？', 'Qiánmiàn hái yǒu jǐ gè rén?', 'How many people are ahead of me?'),
      w('我没有身份证，用护照可以吗？', 'Wǒ méiyǒu shēnfènzhèng, yòng hùzhào kěyǐ ma?', 'I don’t have a Chinese ID card — is a passport OK?'),
    ],
    b: [
      w('你挂哪个科？', 'Nǐ guà nǎge kē?', 'Which department?'),
      w('第一次来要先办一张就诊卡。', 'Dì yī cì lái yào xiān bàn yì zhāng jiùzhěnkǎ.', 'On a first visit you need a patient card first.'),
      w('请给我你的护照。', 'Qǐng gěi wǒ nǐ de hùzhào.', 'Your passport, please.'),
      w('普通号二十，专家号五十。', 'Pǔtōnghào èrshí, zhuānjiāhào wǔshí.', 'A regular appointment is ¥20, a specialist ¥50.'),
      w('你是三十八号。', 'Nǐ shì sānshíbā hào.', 'You’re number 38.'),
      w('在三楼，三零五诊室。', 'Zài sān lóu, sān líng wǔ zhěnshì.', 'Third floor, room 305.'),
      w('今天的专家号挂满了。', 'Jīntiān de zhuānjiāhào guà mǎn le.', 'Today’s specialist appointments are all gone.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('挂内科', 'guà nèikē', 'Internal medicine'),
      card: [
        l('🏥', '我想挂一个内科的号。', 'Wǒ xiǎng guà yí gè nèikē de hào.', 'You want an appointment in internal medicine (nèikē).'),
        l('🎫', '普通号就行。', 'Pǔtōnghào jiù xíng.', 'A regular appointment is fine — not a specialist.'),
        l('❓', '多少钱？我是几号？在哪个诊室？', 'Duōshao qián? Wǒ shì jǐ hào? Zài nǎge zhěnshì?', 'Ask the fee, your queue number and which consulting room.'),
      ],
      console: [
        l('💰', '普通号二十块，专家号五十块。', 'Pǔtōnghào èrshí kuài, zhuānjiāhào wǔshí kuài.', 'Regular ¥20, specialist ¥50.'),
        l('🗺️', '内科：三楼，305诊室。', 'Nèikē: sān lóu, sān líng wǔ zhěnshì.', 'Internal medicine: 3rd floor, room 305.'),
        l('🗺️', '外科：二楼，206诊室。', 'Wàikē: èr lóu, èr líng liù zhěnshì.', 'Surgery: 2nd floor, room 206.'),
        l('🗺️', '眼科：四楼，412诊室。', 'Yǎnkē: sì lóu, sì yāo èr zhěnshì.', 'Eye clinic: 4th floor, room 412.'),
        l('🔢', '下一个号是三十八号。', 'Xià yí gè hào shì sānshíbā hào.', 'The next queue number is 38.'),
      ],
      fields: [
        choice('dept', 'b', DEPT, DEPTS, 'internal'),
        choice('type', 'b', APPT_TYPE, APPT_TYPES, 'regular'),
        num('fee', 'a', REG_FEE, '20', YUAN),
        num('queue', 'a', QUEUE_NO, '38', w('号', 'hào', 'no.')),
        digits('room', 'a', w('在几号诊室？', 'Zài jǐ hào zhěnshì?', 'Which consulting room?'), '305'),
      ],
    },
    {
      id: 'r2',
      title: w('专家号满了', 'zhuānjiāhào mǎn le', 'No specialist today'),
      card: [
        l('👁️', '我眼睛又红又疼，想挂眼科。', 'Wǒ yǎnjing yòu hóng yòu téng, xiǎng guà yǎnkē.', 'Your eyes are red and sore. You want the eye clinic (yǎnkē).'),
        l('🎫', '我想挂今天的专家号。', 'Wǒ xiǎng guà jīntiān de zhuānjiāhào.', 'You want a specialist appointment today.'),
        l('📅', '今天没有的话，明天上午也行。', 'Jīntiān méiyǒu de huà, míngtiān shàngwǔ yě xíng.', 'If there’s none today, tomorrow morning is fine. Ask the time and the fee.'),
      ],
      console: [
        l('❌', '今天的专家号都挂满了。', 'Jīntiān de zhuānjiāhào dōu guà mǎn le.', 'Today’s specialist appointments are all gone.'),
        l('📅', '明天上午还有，八点半开始看。', 'Míngtiān shàngwǔ hái yǒu, bā diǎn bàn kāishǐ kàn.', 'There are some tomorrow morning, starting at 8:30.'),
        l('💰', '专家号五十块。', 'Zhuānjiāhào wǔshí kuài.', 'A specialist appointment is ¥50.'),
        l('⏳', '今天的普通号还有，二十块，可是要等两个小时。', 'Jīntiān de pǔtōnghào hái yǒu, èrshí kuài, kěshì yào děng liǎng gè xiǎoshí.', 'Today there are still regular ones at ¥20, but it’s a two-hour wait.'),
      ],
      fields: [
        choice('dept', 'b', DEPT, DEPTS, 'eye'),
        choice('type', 'b', APPT_TYPE, APPT_TYPES, 'specialist'),
        choice('today', 'a', w('今天的专家号还有吗？', 'Jīntiān de zhuānjiāhào hái yǒu ma?', 'Are there specialist appointments today?'), [
          o('yes', '还有', 'hái yǒu', 'Yes'),
          o('full', '挂满了', 'guà mǎn le', 'No — all gone'),
          o('afternoon', '下午才有', 'xiàwǔ cái yǒu', 'Only this afternoon'),
        ], 'full'),
        time('time', 'a', w('明天几点开始看？', 'Míngtiān jǐ diǎn kāishǐ kàn?', 'What time do they start tomorrow?'), '08:30'),
        num('fee', 'a', REG_FEE, '50', YUAN),
      ],
    },
    {
      id: 'r3',
      title: w('不知道挂哪个科', 'bù zhīdào guà nǎge kē', 'Which department?'),
      card: [
        l('🔪', '我做饭的时候切到手了，还在流血。', 'Wǒ zuò fàn de shíhou qiē dào shǒu le, hái zài liú xuè.', 'You cut your hand while cooking. It’s still bleeding a bit.'),
        l('🤷', '我不知道挂哪个科。', 'Wǒ bù zhīdào guà nǎge kē.', 'You don’t know which department to go to — ask.'),
        l('🛂', '我用护照，护照号最后四位是4472。', 'Wǒ yòng hùzhào, hùzhào hào zuìhòu sì wèi shì sì sì qī èr.', 'You’re registering with your passport; its last four digits are 4472.'),
      ],
      console: [
        l('📋', '手脚受伤挂外科，眼睛不舒服挂眼科，发烧咳嗽挂内科。', 'Shǒu jiǎo shòushāng guà wàikē, yǎnjing bù shūfu guà yǎnkē, fāshāo késou guà nèikē.', 'Hand or foot injuries: surgery. Eyes: eye clinic. Fever and coughs: internal medicine.'),
        l('🗺️', '外科在二楼，206诊室；内科在三楼，305诊室。', 'Wàikē zài èr lóu, èr líng liù zhěnshì; nèikē zài sān lóu, sān líng wǔ zhěnshì.', 'Surgery: 2nd floor, room 206. Internal medicine: 3rd floor, room 305.'),
        l('💰', '普通号二十块。', 'Pǔtōnghào èrshí kuài.', 'A regular appointment is ¥20.'),
      ],
      fields: [
        choice('what', 'b', w('他怎么了？', 'Tā zěnme le?', 'What’s happened to him?'), [
          o('cut', '切到手了', 'qiē dào shǒu le', 'He cut his hand'),
          o('fell', '摔倒了', 'shuāidǎo le', 'He fell over'),
          o('eyes', '眼睛疼', 'yǎnjing téng', 'Sore eyes'),
          o('fever', '发烧', 'fāshāo', 'A fever'),
        ], 'cut'),
        digits('passport', 'b', w('护照号最后四位是多少？', 'Hùzhào hào zuìhòu sì wèi shì duōshao?', 'What are the last four digits of his passport?'), '4472'),
        choice('dept', 'a', w('挂哪个科？', 'Guà nǎge kē?', 'Which department?'), [DEPTS[0], DEPTS[1], DEPTS[2], DEPTS[3]], 'surgery'),
        digits('room', 'a', w('在几号诊室？', 'Zài jǐ hào zhěnshì?', 'Which consulting room?'), '206'),
        num('fee', 'a', REG_FEE, '20', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('第一次来', 'dì yī cì lái', 'First visit'),
      card: [
        l('🔴', '我胳膊上起了红点，很痒，想挂皮肤科。', 'Wǒ gēbo shang qǐ le hóng diǎn, hěn yǎng, xiǎng guà pífūkē.', 'You have an itchy red rash on your arm. You want dermatology (pífūkē).'),
        l('🆕', '我第一次来这个医院。', 'Wǒ dì yī cì lái zhège yīyuàn.', 'It’s your first time at this hospital.'),
        l('🛂', '我没有身份证，只有护照。', 'Wǒ méiyǒu shēnfènzhèng, zhǐ yǒu hùzhào.', 'You don’t have a Chinese ID card — only a passport. Ask what you need to do.'),
      ],
      console: [
        l('💳', '第一次来要先办就诊卡，工本费十块。', 'Dì yī cì lái yào xiān bàn jiùzhěnkǎ, gōngběnfèi shí kuài.', 'First visit: get a patient card first — ¥10.'),
        l('🛂', '外国人用护照办卡就行。', 'Wàiguórén yòng hùzhào bàn kǎ jiù xíng.', 'Foreigners can use a passport for the card.'),
        l('🔁', '以前来过的，用原来的就诊卡挂号就行。', 'Yǐqián lái guo de, yòng yuánlái de jiùzhěnkǎ guàhào jiù xíng.', 'Patients who’ve been before just register with their old card.'),
        l('💰', '普通号二十五块。', 'Pǔtōnghào èrshíwǔ kuài.', 'A regular appointment is ¥25.'),
        l('🔢', '下一个号是五十六号，前面还有二十个人。', 'Xià yí gè hào shì wǔshíliù hào, qiánmiàn hái yǒu èrshí gè rén.', 'The next number is 56 — twenty people ahead.'),
        l('🗺️', '内科三楼，外科二楼，眼科四楼，皮肤科五楼。', 'Nèikē sān lóu, wàikē èr lóu, yǎnkē sì lóu, pífūkē wǔ lóu.', 'Internal medicine 3rd floor, surgery 2nd, eye clinic 4th, dermatology 5th.'),
      ],
      fields: [
        choice('dept', 'b', DEPT, DEPTS, 'skin'),
        choice('visit', 'b', VISIT, VISITS, 'first'),
        num('cardfee', 'a', w('办就诊卡多少钱？', 'Bàn jiùzhěnkǎ duōshao qián?', 'How much is the patient card?'), '10', YUAN),
        num('queue', 'a', QUEUE_NO, '56', w('号', 'hào', 'no.')),
        num('floor', 'a', w('在几楼看？', 'Zài jǐ lóu kàn?', 'Which floor?'), '5', FLOOR),
      ],
    },
    {
      id: 'r5',
      title: w('晚上看急诊', 'wǎnshang kàn jízhěn', 'A&E in the evening'),
      card: [
        l('🌙', '现在晚上九点，我牙疼得厉害，脸都肿了。', 'Xiànzài wǎnshang jiǔ diǎn, wǒ yá téng de lìhai, liǎn dōu zhǒng le.', 'It’s 9 pm. You have terrible toothache — your face is swollen.'),
        l('🦷', '我想挂口腔科。', 'Wǒ xiǎng guà kǒuqiāngkē.', 'You want the dental clinic (kǒuqiāngkē).'),
        l('📅', '今天下午开始疼的。', 'Jīntiān xiàwǔ kāishǐ téng de.', 'It started this afternoon. Ask where to go and the fee.'),
      ],
      console: [
        l('🌙', '各个科下午五点就下班了。', 'Gè gè kē xiàwǔ wǔ diǎn jiù xiàbān le.', 'All the departments close at 5 pm.'),
        l('🚑', '晚上只能看急诊。', 'Wǎnshang zhǐ néng kàn jízhěn.', 'In the evening it’s A&E only.'),
        l('🗺️', '急诊在一楼，往右走到头。', 'Jízhěn zài yī lóu, wǎng yòu zǒu dào tóu.', 'A&E is on the ground floor — turn right and go to the end.'),
        l('💰', '急诊挂号费三十块。', 'Jízhěn guàhàofèi sānshí kuài.', 'The A&E fee is ¥30.'),
        l('📅', '明天早上八点各个科开门。', 'Míngtiān zǎoshang bā diǎn gè gè kē kāimén.', 'The departments open at 8 tomorrow morning.'),
      ],
      fields: [
        choice('problem', 'b', w('他哪儿不舒服？', 'Tā nǎr bù shūfu?', 'What’s wrong with him?'), [
          o('tooth', '牙疼', 'yá téng', 'Toothache'),
          o('head', '头疼', 'tóu téng', 'Headache'),
          o('stomach', '肚子疼', 'dùzi téng', 'Stomach ache'),
          o('eyes', '眼睛疼', 'yǎnjing téng', 'Sore eyes'),
        ], 'tooth'),
        choice('since', 'b', w('什么时候开始疼的？', 'Shénme shíhou kāishǐ téng de?', 'When did the pain start?'), [
          o('afternoon', '今天下午', 'jīntiān xiàwǔ', 'This afternoon'),
          o('morning', '今天早上', 'jīntiān zǎoshang', 'This morning'),
          o('lastnight', '昨天晚上', 'zuótiān wǎnshang', 'Last night'),
        ], 'afternoon'),
        choice('open', 'a', w('口腔科现在能看吗？', 'Kǒuqiāngkē xiànzài néng kàn ma?', 'Can you see the dental clinic now?'), [
          o('yes', '能看', 'néng kàn', 'Yes'),
          o('closed', '下班了', 'xiàbān le', 'No — it’s closed'),
          o('wait', '要等一个小时', 'yào děng yí gè xiǎoshí', 'After an hour’s wait'),
        ], 'closed'),
        choice('where', 'a', w('现在去哪儿看？', 'Xiànzài qù nǎr kàn?', 'Where do you go now?'), [
          o('ae', '急诊', 'jízhěn', 'A&E'),
          o('dental', '口腔科', 'kǒuqiāngkē', 'The dental clinic'),
          o('internal', '内科', 'nèikē', 'Internal medicine'),
          o('surgery', '外科', 'wàikē', 'Surgery'),
        ], 'ae'),
        num('fee', 'a', REG_FEE, '30', YUAN),
      ],
    },
  ],
};

export const TRANSPORT_HOME_HEALTH_SCENARIOS: ScenarioSpec[] = [
  SUBWAY,
  SHARED_BIKE,
  RENTING,
  REPAIRS,
  PARCEL,
  DOCTOR,
  PHARMACY,
  HOSPITAL,
];
