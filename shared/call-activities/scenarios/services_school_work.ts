/**
 * 🏦 办事 · 🎓 学校和工作 — scenario games for errands & services and for school & work (DATA only; the
 * engine deals and scores them). Pack P4 `services_school_work` (Dec 2026).
 *
 * Model sentences from his tutor: 我想换五百欧元的人民币。我想办一张电话卡，要流量多的。寄到上海要几天？
 * 剪短一点儿，不要太短。办一张年卡多少钱？老师，我明天想请一天假。你参加了什么社团？我以前在一家贸易公司工作过。
 * 关于这个问题，我想补充一下。
 *
 * The student's card is a TASK in English (he makes the Chinese himself); the tutor's console is Chinese with
 * English. Every field is answered only by the OTHER side's lines: a `by: 'b'` field from the student's card,
 * a `by: 'a'` field from the tutor's console. Places and people are plain and fictional. Pinyin follows the
 * card standard (tone marks, words joined, 一 / 不 tone changes written).
 */

import type { ActivityWord, ScenarioField, ScenarioLine, ScenarioOption, ScenarioSpec } from '../types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });
const l = (icon: string, hanzi: string, pinyin: string, english: string): ScenarioLine => ({ icon, hanzi, pinyin, english });

const choice = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string): ScenarioField => ({ id, by, label, type: 'choice', options, answer });
const multi = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string[]): ScenarioField => ({ id, by, label, type: 'multi', options, answer });
const num = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string, unit?: ActivityWord): ScenarioField => (unit ? { id, by, label, type: 'number', answer, unit } : { id, by, label, type: 'number', answer });
const digits = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField => ({ id, by, label, type: 'number', answer, digits: true });
const time = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField => ({ id, by, label, type: 'time', answer });

// ------------------------------------------------------------------ shared units, labels, options

const YUAN = w('元', 'yuán', 'yuan');
const DAYS = w('天', 'tiān', 'days');
const WEEKS = w('个星期', 'gè xīngqī', 'weeks');
const MONTHS = w('个月', 'gè yuè', 'months');
const YEARS = w('年', 'nián', 'years');
const MINUTES = w('分钟', 'fēnzhōng', 'minutes');
const HOURS = w('个小时', 'gè xiǎoshí', 'hours');
const GB = w('个G', 'gè G', 'GB');
const KG = w('公斤', 'gōngjīn', 'kg');

const PHONE_TAIL = w('您的手机号最后四位是多少？', 'Nín de shǒujīhào zuìhòu sì wèi shì duōshao?', 'What are the last four digits of his phone number?');
const TOTAL = w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?');
const BUDGET = w('您最多想花多少钱？', 'Nín zuìduō xiǎng huā duōshao qián?', 'What’s the most he wants to spend?');

const MON = o('mon', '星期一', 'xīngqīyī', 'Monday');
const TUE = o('tue', '星期二', "xīngqī'èr", 'Tuesday');
const WED = o('wed', '星期三', 'xīngqīsān', 'Wednesday');
const THU = o('thu', '星期四', 'xīngqīsì', 'Thursday');
const FRI = o('fri', '星期五', 'xīngqīwǔ', 'Friday');
const SAT = o('sat', '星期六', 'xīngqīliù', 'Saturday');
const SUN = o('sun', '星期天', 'xīngqītiān', 'Sunday');
const WEEKDAYS = [MON, TUE, WED, THU, FRI];

// ------------------------------------------------------------------ 🏦 在银行 · bank

const CURRENCIES = [
  o('eur', '欧元', 'ōuyuán', 'Euros'),
  o('usd', '美元', 'měiyuán', 'US dollars'),
  o('gbp', '英镑', 'yīngbàng', 'British pounds'),
  o('jpy', '日元', 'rìyuán', 'Japanese yen'),
  o('hkd', '港币', 'gǎngbì', 'Hong Kong dollars'),
];
const COUNTERS = [
  o('c2', '二号窗口', 'èr hào chuāngkǒu', 'Counter 2'),
  o('c3', '三号窗口', 'sān hào chuāngkǒu', 'Counter 3'),
  o('c5', '五号窗口', 'wǔ hào chuāngkǒu', 'Counter 5'),
  o('c8', '八号窗口', 'bā hào chuāngkǒu', 'Counter 8'),
];
const ID_DOCS = [
  o('passport', '护照', 'hùzhào', 'Passport'),
  o('permit', '居留许可', 'jūliú xǔkě', 'Residence permit'),
  o('licence', '驾照', 'jiàzhào', 'Driving licence'),
  o('student', '学生证', 'xuéshengzhèng', 'Student card'),
];
const L_CURRENCY = w('您要换什么外币？', 'Nín yào huàn shénme wàibì?', 'Which currency is he changing?');
const L_AMOUNT = w('您要换多少？', 'Nín yào huàn duōshao?', 'How much is he changing?');
const L_RATE = w('今天的汇率是多少？', 'Jīntiān de huìlǜ shì duōshao?', 'What’s today’s exchange rate?');
const RATE_UNIT = w('元人民币', 'yuán rénmínbì', 'yuan for one');
const L_COUNTER = w('去几号窗口？', 'Qù jǐ hào chuāngkǒu?', 'Which counter?');
const L_ID = w('要带什么证件？', 'Yào dài shénme zhèngjiàn?', 'What ID do you need?');

const BANK: ScenarioSpec = {
  id: 'sc-bank',
  kind: 'scenario',
  title: 'At the bank',
  title_zh: '在银行换钱',
  level: 'elementary',
  topic: 'Changing money and opening an account',
  summary: 'One changes money or opens an account with a task card, the other is the bank clerk with today’s rates, the rules and the counters.',
  role_names: { a: 'Customer', b: 'Bank clerk' },
  tutor_role: 'b',
  emoji: '🏦',
  category: 'services',
  roles: { a: w('客户', 'kèhù', 'Customer'), b: w('银行职员', 'yínháng zhíyuán', 'Bank clerk') },
  setup: {
    a: w('你在银行，想换钱或者开户。', 'Nǐ zài yínháng, xiǎng huàn qián huòzhě kāihù.', 'You’re at the bank to change money or open an account.'),
    b: w('你是银行柜台的职员，你知道今天的汇率和手续。', 'Nǐ shì yínháng guìtái de zhíyuán, nǐ zhīdào jīntiān de huìlǜ hé shǒuxù.', 'You’re a clerk at the bank counter: you know today’s rates and the procedures.'),
  },
  phrases: {
    a: [
      w('我想换五百欧元的人民币。', 'Wǒ xiǎng huàn wǔbǎi ōuyuán de rénmínbì.', 'I’d like to change €500 into RMB.'),
      w('今天的汇率是多少？', 'Jīntiān de huìlǜ shì duōshao?', 'What’s today’s exchange rate?'),
      w('要手续费吗？', 'Yào shǒuxùfèi ma?', 'Is there a fee?'),
      w('需要带什么证件？', 'Xūyào dài shénme zhèngjiàn?', 'What ID do I need?'),
      w('我想开一个账户。', 'Wǒ xiǎng kāi yí gè zhànghù.', 'I’d like to open an account.'),
      w('我应该去几号窗口？', 'Wǒ yīnggāi qù jǐ hào chuāngkǒu?', 'Which counter should I go to?'),
      w('复印件可以吗？', 'Fùyìnjiàn kěyǐ ma?', 'Is a photocopy OK?'),
    ],
    b: [
      w('您好，请问您办什么业务？', 'Nín hǎo, qǐngwèn nín bàn shénme yèwù?', 'Hello, what can I do for you?'),
      w('您要换多少？', 'Nín yào huàn duōshao?', 'How much would you like to change?'),
      w('请出示一下您的护照。', 'Qǐng chūshì yíxià nín de hùzhào.', 'Please show me your passport.'),
      w('请先取号，等一下叫号。', 'Qǐng xiān qǔ hào, děng yíxià jiào hào.', 'Please take a number and wait to be called.'),
      w('换现金不收手续费。', 'Huàn xiànjīn bù shōu shǒuxùfèi.', 'There’s no fee for cash.'),
      w('请在这儿签字。', 'Qǐng zài zhèr qiānzì.', 'Please sign here.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('换五百欧元', 'huàn wǔbǎi ōuyuán', 'Changing €500'),
      card: [
        l('💶', '把五百欧元换成人民币，要现金。', 'Bǎ wǔbǎi ōuyuán huànchéng rénmínbì, yào xiànjīn.', 'Change €500 into RMB, in cash.'),
        l('📈', '问今天的汇率。', 'Wèn jīntiān de huìlǜ.', 'Ask today’s exchange rate.'),
        l('🛂', '问要带什么证件。', 'Wèn yào dài shénme zhèngjiàn.', 'Ask what ID you need.'),
        l('🚪', '问要去几号窗口。', 'Wèn yào qù jǐ hào chuāngkǒu.', 'Ask which counter to go to.'),
      ],
      console: [
        l('📈', '今天欧元的汇率：7.82', 'Jīntiān ōuyuán de huìlǜ: qī diǎn bā èr', 'Today’s euro rate: 7.82 yuan'),
        l('🛂', '换外币要看护照原件', 'Huàn wàibì yào kàn hùzhào yuánjiàn', 'Changing money needs the original passport'),
        l('🚪', '外币兑换在五号窗口', 'Wàibì duìhuàn zài wǔ hào chuāngkǒu', 'Foreign exchange is at counter 5'),
        l('💴', '换现金不收手续费', 'Huàn xiànjīn bù shōu shǒuxùfèi', 'No fee for changing cash'),
      ],
      fields: [
        choice('currency', 'b', L_CURRENCY, CURRENCIES, 'eur'),
        num('amount', 'b', L_AMOUNT, '500'),
        num('rate', 'a', L_RATE, '7.82', RATE_UNIT),
        choice('id_doc', 'a', L_ID, ID_DOCS, 'passport'),
        choice('counter', 'a', L_COUNTER, COUNTERS, 'c5'),
      ],
    },
    {
      id: 'r2',
      title: w('护照复印件', 'hùzhào fùyìnjiàn', 'Only a photocopy'),
      card: [
        l('💵', '把八百美元换成人民币。', 'Bǎ bābǎi měiyuán huànchéng rénmínbì.', 'Change $800 into RMB.'),
        l('📄', '你今天只带了护照的复印件。问可不可以。', 'Nǐ jīntiān zhǐ dài le hùzhào de fùyìnjiàn. Wèn kě bu kěyǐ.', 'You only brought a photocopy of your passport today. Ask if that’s OK.'),
        l('⏰', '如果不行，问银行今天几点关门。', 'Rúguǒ bù xíng, wèn yínháng jīntiān jǐ diǎn guānmén.', 'If not, ask what time the bank closes today.'),
      ],
      console: [
        l('📈', '今天美元的汇率：7.18', 'Jīntiān měiyuán de huìlǜ: qī diǎn yī bā', 'Today’s dollar rate: 7.18 yuan'),
        l('🛂', '复印件不行，一定要护照原件', 'Fùyìnjiàn bù xíng, yídìng yào hùzhào yuánjiàn', 'A photocopy won’t do: it must be the original passport'),
        l('⏰', '今天下午五点关门', 'Jīntiān xiàwǔ wǔ diǎn guānmén', 'Closes at 5 pm today'),
        l('📅', '星期六上午也开门，九点到十一点半', 'Xīngqīliù shàngwǔ yě kāimén, jiǔ diǎn dào shíyī diǎn bàn', 'Also open on Saturday morning, 9:00 to 11:30'),
      ],
      fields: [
        choice('currency', 'b', L_CURRENCY, CURRENCIES, 'usd'),
        num('amount', 'b', L_AMOUNT, '800'),
        choice('copy_ok', 'a', w('复印件可以吗？', 'Fùyìnjiàn kěyǐ ma?', 'Is a photocopy OK?'), [
          o('ok', '可以', 'kěyǐ', 'Yes, that’s fine'),
          o('original', '不行，要原件', 'bù xíng, yào yuánjiàn', 'No, it must be the original'),
          o('plus_permit', '可以，但是还要居留许可', 'kěyǐ, dànshì hái yào jūliú xǔkě', 'Yes, with a residence permit too'),
          o('manager', '要问一下经理', 'yào wèn yíxià jīnglǐ', 'The manager has to decide'),
        ], 'original'),
        time('closes', 'a', w('银行今天几点关门？', 'Yínháng jīntiān jǐ diǎn guānmén?', 'What time does the bank close today?'), '17:00'),
      ],
    },
    {
      id: 'r3',
      title: w('开一个账户', 'kāi yí gè zhànghù', 'Opening an account'),
      card: [
        l('🏦', '你想开一个银行账户，以后工资打到这个账户里。', 'Nǐ xiǎng kāi yí gè yínháng zhànghù, yǐhòu gōngzī dǎ dào zhège zhànghù lǐ.', 'Open a bank account: your salary will be paid into it.'),
        l('📱', '你的手机号最后四位是0386。', 'Nǐ de shǒujīhào zuìhòu sì wèi shì líng sān bā liù.', 'Your phone number ends in 0386.'),
        l('❓', '问办卡要不要钱，在哪个窗口办，要等多久。', 'Wèn bàn kǎ yào bu yào qián, zài nǎge chuāngkǒu bàn, yào děng duōjiǔ.', 'Ask if the card costs anything, which counter to go to and how long the wait is.'),
      ],
      console: [
        l('🛂', '开户要护照和中国的手机号', 'Kāihù yào hùzhào hé Zhōngguó de shǒujīhào', 'Opening an account needs a passport and a Chinese phone number'),
        l('💳', '银行卡工本费十块', 'Yínhángkǎ gōngběnfèi shí kuài', 'Card fee: ¥10'),
        l('🚪', '开户在二号窗口', 'Kāihù zài èr hào chuāngkǒu', 'Accounts are opened at counter 2'),
        l('⏳', '前面还有六个人，大概等二十五分钟', 'Qiánmiàn hái yǒu liù gè rén, dàgài děng èrshíwǔ fēnzhōng', 'Six people ahead: about a 25-minute wait'),
      ],
      fields: [
        choice('purpose', 'b', w('这个账户主要做什么用？', 'Zhège zhànghù zhǔyào zuò shénme yòng?', 'What’s the account mainly for?'), [
          o('salary', '发工资', 'fā gōngzī', 'His salary'),
          o('tuition', '交学费', 'jiāo xuéfèi', 'Paying tuition'),
          o('savings', '存钱', 'cún qián', 'Savings'),
          o('rent', '交房租', 'jiāo fángzū', 'Paying rent'),
        ], 'salary'),
        digits('phone', 'b', PHONE_TAIL, '0386'),
        num('fee', 'a', w('办卡要多少钱？', 'Bàn kǎ yào duōshao qián?', 'How much is the card?'), '10', YUAN),
        choice('counter', 'a', L_COUNTER, COUNTERS, 'c2'),
        num('wait', 'a', w('要等多久？', 'Yào děng duōjiǔ?', 'How long is the wait?'), '25', MINUTES),
      ],
    },
    {
      id: 'r4',
      title: w('这儿不换英镑', 'zhèr bú huàn yīngbàng', 'No pounds here'),
      card: [
        l('💷', '把三百英镑换成人民币。', 'Bǎ sānbǎi yīngbàng huànchéng rénmínbì.', 'Change £300 into RMB.'),
        l('❓', '如果这儿不能换，问哪儿能换，那儿几点关门，怎么去。', 'Rúguǒ zhèr bù néng huàn, wèn nǎr néng huàn, nàr jǐ diǎn guānmén, zěnme qù.', 'If they can’t do it here, ask where you can, when it closes and how to get there.'),
      ],
      console: [
        l('🚫', '我们支行只换欧元和美元，不换英镑', 'Wǒmen zhīháng zhǐ huàn ōuyuán hé měiyuán, bú huàn yīngbàng', 'This branch only changes euros and dollars, not pounds'),
        l('🏢', '人民路的总行可以换英镑', 'Rénmín Lù de zǒngháng kěyǐ huàn yīngbàng', 'The main branch on Renmin Road can change pounds'),
        l('⏰', '总行下午四点半关门', 'Zǒngháng xiàwǔ sì diǎn bàn guānmén', 'The main branch closes at 4:30 pm'),
        l('🚇', '坐地铁两站就到', 'Zuò dìtiě liǎng zhàn jiù dào', 'It’s two stops on the subway'),
      ],
      fields: [
        choice('currency', 'b', L_CURRENCY, CURRENCIES, 'gbp'),
        num('amount', 'b', L_AMOUNT, '300'),
        choice('where', 'a', w('哪儿可以换？', 'Nǎr kěyǐ huàn?', 'Where can you change it?'), [
          o('main', '人民路的总行', 'Rénmín Lù de zǒngháng', 'The main branch on Renmin Road'),
          o('station', '火车站的分行', 'huǒchēzhàn de fēnháng', 'The branch at the railway station'),
          o('airport', '机场', 'jīchǎng', 'The airport'),
          o('tomorrow', '这儿，明天再来', 'zhèr, míngtiān zài lái', 'Here, if you come back tomorrow'),
        ], 'main'),
        time('closes', 'a', w('那儿几点关门？', 'Nàr jǐ diǎn guānmén?', 'What time does it close?'), '16:30'),
        num('stops', 'a', w('坐地铁几站？', 'Zuò dìtiě jǐ zhàn?', 'How many subway stops?'), '2', w('站', 'zhàn', 'stops')),
      ],
    },
    {
      id: 'r5',
      title: w('换回欧元', 'huàn huí ōuyuán', 'Changing back to euros'),
      card: [
        l('🛫', '你下个星期回国，想把两千块人民币换回欧元。', 'Nǐ xià gè xīngqī huíguó, xiǎng bǎ liǎngqiān kuài rénmínbì huàn huí ōuyuán.', 'You fly home next week. Change ¥2,000 back into euros.'),
        l('❓', '问汇率，要带什么，去几号窗口。', 'Wèn huìlǜ, yào dài shénme, qù jǐ hào chuāngkǒu.', 'Ask the rate, what you need to bring and which counter to go to.'),
      ],
      console: [
        l('📈', '卖出欧元：一欧元七块九毛五', 'Màichū ōuyuán: yì ōuyuán qī kuài jiǔ máo wǔ', 'Selling euros: ¥7.95 for one euro'),
        l('🧾', '换回外币要带护照和上次的兑换单', 'Huàn huí wàibì yào dài hùzhào hé shàng cì de duìhuàndān', 'Changing back needs the passport and the receipt from when the money was changed'),
        l('🚪', '在三号窗口办', 'Zài sān hào chuāngkǒu bàn', 'Done at counter 3'),
      ],
      fields: [
        num('amount', 'b', L_AMOUNT, '2000', YUAN),
        choice('to', 'b', w('您要换成什么钱？', 'Nín yào huànchéng shénme qián?', 'Which currency does he want?'), CURRENCIES, 'eur'),
        num('rate', 'a', w('一欧元要多少人民币？', 'Yì ōuyuán yào duōshao rénmínbì?', 'How much RMB for one euro?'), '7.95', YUAN),
        multi('bring', 'a', w('要带什么？', 'Yào dài shénme?', 'What do you need to bring?'), [
          o('passport', '护照', 'hùzhào', 'Passport'),
          o('receipt', '上次的兑换单', 'shàng cì de duìhuàndān', 'The exchange receipt from last time'),
          o('permit', '居留许可', 'jūliú xǔkě', 'Residence permit'),
          o('card', '银行卡', 'yínhángkǎ', 'Bank card'),
          o('ticket', '机票', 'jīpiào', 'Plane ticket'),
        ], ['passport', 'receipt']),
        choice('counter', 'a', L_COUNTER, COUNTERS, 'c3'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 📱 办电话卡 · SIM card

const L_MONTHLY = w('每个月多少钱？', 'Měi gè yuè duōshao qián?', 'How much a month?');
const L_DATA = w('有多少流量？', 'Yǒu duōshao liúliàng?', 'How much data?');

const SIM: ScenarioSpec = {
  id: 'sc-sim-card',
  kind: 'scenario',
  title: 'Get a SIM card',
  title_zh: '办电话卡',
  level: 'elementary',
  topic: 'Phone plans, data and top-ups',
  summary: 'One needs a SIM card, a top-up or more data, the other works in the phone shop with the plans and the prices.',
  role_names: { a: 'Customer', b: 'Phone shop assistant' },
  tutor_role: 'b',
  emoji: '📱',
  category: 'services',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('营业员', 'yíngyèyuán', 'Phone shop assistant') },
  setup: {
    a: w('你在手机营业厅，想办电话卡或者充话费。', 'Nǐ zài shǒujī yíngyètīng, xiǎng bàn diànhuàkǎ huòzhě chōng huàfèi.', 'You’re in a phone shop to get a SIM card or top up.'),
    b: w('你是营业厅的营业员，你知道所有的套餐和价格。', 'Nǐ shì yíngyètīng de yíngyèyuán, nǐ zhīdào suǒyǒu de tàocān hé jiàgé.', 'You work in a phone shop and know all the plans and prices.'),
  },
  phrases: {
    a: [
      w('我想办一张电话卡，要流量多的。', 'Wǒ xiǎng bàn yì zhāng diànhuàkǎ, yào liúliàng duō de.', 'I’d like a SIM card with lots of data.'),
      w('这个套餐一个月多少钱？', 'Zhège tàocān yí gè yuè duōshao qián?', 'How much is this plan a month?'),
      w('有多少流量？', 'Yǒu duōshao liúliàng?', 'How much data is there?'),
      w('能打多少分钟电话？', 'Néng dǎ duōshao fēnzhōng diànhuà?', 'How many minutes of calls?'),
      w('要签合约吗？', 'Yào qiān héyuē ma?', 'Do I have to sign a contract?'),
      w('我想充一百块话费。', 'Wǒ xiǎng chōng yìbǎi kuài huàfèi.', 'I’d like to top up ¥100.'),
      w('我的流量用完了。', 'Wǒ de liúliàng yòngwán le.', 'I’ve used up my data.'),
    ],
    b: [
      w('您想要什么样的套餐？', 'Nín xiǎng yào shénme yàng de tàocān?', 'What kind of plan would you like?'),
      w('您一个月大概用多少流量？', 'Nín yí gè yuè dàgài yòng duōshao liúliàng?', 'About how much data do you use a month?'),
      w('办卡要用护照实名登记。', 'Bàn kǎ yào yòng hùzhào shímíng dēngjì.', 'You need your passport to register the card in your name.'),
      w('您的手机号码是多少？', 'Nín de shǒujī hàomǎ shì duōshao?', 'What’s your phone number?'),
      w('流量不够可以加流量包。', 'Liúliàng bú gòu kěyǐ jiā liúliàngbāo.', 'If you run out of data you can add a data pack.'),
      w('您扫这个码付款就行。', 'Nín sǎo zhège mǎ fùkuǎn jiù xíng.', 'Just scan this code to pay.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('流量多的卡', 'liúliàng duō de kǎ', 'Lots of data'),
      card: [
        l('📶', '你想办一张电话卡，每个月至少要三十个G流量。', 'Nǐ xiǎng bàn yì zhāng diànhuàkǎ, měi gè yuè zhìshǎo yào sānshí gè G liúliàng.', 'Get a SIM card with at least 30 GB of data a month.'),
        l('💰', '每个月最多花八十块。', 'Měi gè yuè zuìduō huā bāshí kuài.', 'Spend ¥80 a month at most.'),
        l('❓', '选一个合适的套餐，问清楚价格、流量和通话时间。', 'Xuǎn yí gè héshì de tàocān, wèn qīngchu jiàgé, liúliàng hé tōnghuà shíjiān.', 'Pick a plan that fits, and check the price, the data and the call minutes.'),
      ],
      console: [
        l('📋', '套餐一：每月三十九块，十个G，一百分钟', 'Tàocān yī: měi yuè sānshíjiǔ kuài, shí gè G, yìbǎi fēnzhōng', 'Plan 1: ¥39 a month, 10 GB, 100 minutes'),
        l('📋', '套餐二：每月六十九块，四十个G，三百分钟', 'Tàocān èr: měi yuè liùshíjiǔ kuài, sìshí gè G, sānbǎi fēnzhōng', 'Plan 2: ¥69 a month, 40 GB, 300 minutes'),
        l('📋', '套餐三：每月一百二十九块，一百个G，一千分钟', 'Tàocān sān: měi yuè yìbǎi èrshíjiǔ kuài, yìbǎi gè G, yìqiān fēnzhōng', 'Plan 3: ¥129 a month, 100 GB, 1,000 minutes'),
        l('📝', '都不用签合约，按月付', 'Dōu búyòng qiān héyuē, àn yuè fù', 'No contracts: pay month by month'),
      ],
      fields: [
        num('data_need', 'b', w('您每个月要多少流量？', 'Nín měi gè yuè yào duōshao liúliàng?', 'How much data does he need a month?'), '30', GB),
        num('budget', 'b', w('您每个月最多想花多少钱？', 'Nín měi gè yuè zuìduō xiǎng huā duōshao qián?', 'What’s the most he’ll spend a month?'), '80', YUAN),
        num('fee', 'a', L_MONTHLY, '69', YUAN),
        num('data', 'a', L_DATA, '40', GB),
        num('minutes', 'a', w('能打多少分钟电话？', 'Néng dǎ duōshao fēnzhōng diànhuà?', 'How many call minutes?'), '300', MINUTES),
      ],
    },
    {
      id: 'r2',
      title: w('只待三个星期', 'zhǐ dāi sān gè xīngqī', 'Only three weeks'),
      card: [
        l('📅', '你在中国只待三个星期，不想签合约。', 'Nǐ zài Zhōngguó zhǐ dāi sān gè xīngqī, bù xiǎng qiān héyuē.', 'You’re in China for only three weeks and don’t want a contract.'),
        l('🧳', '问有没有短期的卡，多少钱，能用多少天，有多少流量。', 'Wèn yǒu méiyǒu duǎnqī de kǎ, duōshao qián, néng yòng duōshao tiān, yǒu duōshao liúliàng.', 'Ask if there’s a short-term card: the price, how many days it lasts and how much data.'),
        l('🛂', '问要带什么证件。', 'Wèn yào dài shénme zhèngjiàn.', 'Ask what ID you need.'),
      ],
      console: [
        l('🎫', '短期卡：一张一百块，三十天有效', 'Duǎnqīkǎ: yì zhāng yìbǎi kuài, sānshí tiān yǒuxiào', 'Short-term card: ¥100, valid for 30 days'),
        l('📶', '包括二十个G流量和两百分钟通话', 'Bāokuò èrshí gè G liúliàng hé liǎngbǎi fēnzhōng tōnghuà', 'Includes 20 GB and 200 minutes'),
        l('🛂', '要用护照实名登记，复印件不行', 'Yào yòng hùzhào shímíng dēngjì, fùyìnjiàn bù xíng', 'Register with a passport; a photocopy won’t do'),
        l('📋', '普通套餐要签一年合约', 'Pǔtōng tàocān yào qiān yì nián héyuē', 'Regular plans need a one-year contract'),
      ],
      fields: [
        num('stay', 'b', w('您在中国待多久？', 'Nín zài Zhōngguó dāi duōjiǔ?', 'How long is he staying in China?'), '3', WEEKS),
        num('price', 'a', w('短期卡多少钱？', 'Duǎnqīkǎ duōshao qián?', 'How much is the short-term card?'), '100', YUAN),
        num('days', 'a', w('能用多少天？', 'Néng yòng duōshao tiān?', 'How many days does it last?'), '30', DAYS),
        num('data', 'a', L_DATA, '20', GB),
        choice('id_doc', 'a', L_ID, ID_DOCS, 'passport'),
      ],
    },
    {
      id: 'r3',
      title: w('充话费', 'chōng huàfèi', 'Topping up'),
      card: [
        l('📱', '你的手机号最后四位是7215。', 'Nǐ de shǒujīhào zuìhòu sì wèi shì qī èr yī wǔ.', 'Your phone number ends in 7215.'),
        l('💰', '充两百块话费。你想刷银行卡。', 'Chōng liǎngbǎi kuài huàfèi. Nǐ xiǎng shuā yínhángkǎ.', 'Top up ¥200. You’d like to pay by bank card.'),
        l('❓', '问现在有没有优惠，你的号码里还有多少钱。', 'Wèn xiànzài yǒu méiyǒu yōuhuì, nǐ de hàomǎ lǐ hái yǒu duōshao qián.', 'Ask if there’s an offer on, and how much credit is left on your number.'),
      ],
      console: [
        l('🎁', '这个月充一百送十块，充两百送三十块', 'Zhège yuè chōng yìbǎi sòng shí kuài, chōng liǎngbǎi sòng sānshí kuài', 'This month: top up ¥100, get ¥10 free; top up ¥200, get ¥30 free'),
        l('💳', '刷卡机坏了，只能扫码或者付现金', 'Shuākǎjī huài le, zhǐ néng sǎo mǎ huòzhě fù xiànjīn', 'The card machine is broken: scan a code or pay cash only'),
        l('🔎', '这个号码还剩八块五', 'Zhège hàomǎ hái shèng bā kuài wǔ', 'This number has ¥8.50 left'),
      ],
      fields: [
        digits('phone', 'b', PHONE_TAIL, '7215'),
        num('amount', 'b', w('您充多少？', 'Nín chōng duōshao?', 'How much is he topping up?'), '200', YUAN),
        num('bonus', 'a', w('送多少钱？', 'Sòng duōshao qián?', 'How much do you get free?'), '30', YUAN),
        num('balance', 'a', w('号码里还有多少钱？', 'Hàomǎ lǐ hái yǒu duōshao qián?', 'How much credit is left?'), '8.5', YUAN),
        multi('pay', 'a', w('可以怎么付钱？', 'Kěyǐ zěnme fù qián?', 'How can you pay?'), [
          o('scan', '扫码', 'sǎo mǎ', 'Scan a code'),
          o('cash', '现金', 'xiànjīn', 'Cash'),
          o('card', '刷银行卡', 'shuā yínhángkǎ', 'Bank card'),
          o('credit', '信用卡', 'xìnyòngkǎ', 'Credit card'),
        ], ['scan', 'cash']),
      ],
    },
    {
      id: 'r4',
      title: w('流量用完了', 'liúliàng yòngwán le', 'Out of data'),
      card: [
        l('📉', '才二十号，你的流量就用完了。', 'Cái èrshí hào, nǐ de liúliàng jiù yòngwán le.', 'It’s only the 20th and you’ve used up your data.'),
        l('📶', '你想加十个G左右的流量。', 'Nǐ xiǎng jiā shí gè G zuǒyòu de liúliàng.', 'Add about 10 GB of data.'),
        l('📱', '你的手机号最后四位是0952。', 'Nǐ de shǒujīhào zuìhòu sì wèi shì líng jiǔ wǔ èr.', 'Your phone number ends in 0952.'),
        l('❓', '问价格，还有每个月的流量什么时候重新开始算。', 'Wèn jiàgé, hái yǒu měi gè yuè de liúliàng shénme shíhou chóngxīn kāishǐ suàn.', 'Ask the price, and when your monthly data starts again.'),
      ],
      console: [
        l('📦', '流量包：五个G十五块', 'Liúliàngbāo: wǔ gè G shíwǔ kuài', 'Data pack: 5 GB for ¥15'),
        l('📦', '十个G二十五块', 'Shí gè G èrshíwǔ kuài', '10 GB for ¥25'),
        l('📦', '二十个G四十块', 'Èrshí gè G sìshí kuài', '20 GB for ¥40'),
        l('📅', '流量包用到月底，下个月一号重新算', 'Liúliàngbāo yòng dào yuèdǐ, xià gè yuè yī hào chóngxīn suàn', 'Packs last until the end of the month; data restarts on the 1st'),
      ],
      fields: [
        digits('phone', 'b', PHONE_TAIL, '0952'),
        num('gb', 'b', w('您要加多少流量？', 'Nín yào jiā duōshao liúliàng?', 'How much data does he want to add?'), '10', GB),
        num('price', 'a', w('多少钱？', 'Duōshao qián?', 'How much does it cost?'), '25', YUAN),
        choice('reset', 'a', w('流量什么时候重新算？', 'Liúliàng shénme shíhou chóngxīn suàn?', 'When does your data restart?'), [
          o('first', '下个月一号', 'xià gè yuè yī hào', 'The 1st of next month'),
          o('fifteenth', '下个月十五号', 'xià gè yuè shíwǔ hào', 'The 15th of next month'),
          o('thirty', '三十天以后', 'sānshí tiān yǐhòu', 'In 30 days'),
          o('now', '马上', 'mǎshàng', 'Straight away'),
        ], 'first'),
      ],
    },
    {
      id: 'r5',
      title: w('补办电话卡', 'bǔbàn diànhuàkǎ', 'Replacing a lost SIM'),
      card: [
        l('😟', '你的手机昨天丢了。你想补一张卡，还要原来的号码。', 'Nǐ de shǒujī zuótiān diū le. Nǐ xiǎng bǔ yì zhāng kǎ, hái yào yuánlái de hàomǎ.', 'You lost your phone yesterday. Get a new SIM with your old number.'),
        l('📱', '你的号码最后四位是3368。', 'Nǐ de hàomǎ zuìhòu sì wèi shì sān sān liù bā.', 'Your number ends in 3368.'),
        l('❓', '问多少钱，新卡什么时候能用。', 'Wèn duōshao qián, xīn kǎ shénme shíhou néng yòng.', 'Ask the cost and when the new card will work.'),
      ],
      console: [
        l('🛂', '补卡要本人带护照来', 'Bǔ kǎ yào běnrén dài hùzhào lái', 'The owner must come in person with a passport'),
        l('💳', '补卡费二十块', 'Bǔkǎfèi èrshí kuài', 'Replacement fee: ¥20'),
        l('⏳', '新卡两个小时以后能用', 'Xīn kǎ liǎng gè xiǎoshí yǐhòu néng yòng', 'The new card works after two hours'),
        l('🔒', '旧卡马上停用', 'Jiù kǎ mǎshàng tíngyòng', 'The old card is blocked straight away'),
      ],
      fields: [
        choice('what', 'b', w('手机怎么了？', 'Shǒujī zěnme le?', 'What happened to his phone?'), [
          o('lost', '丢了', 'diū le', 'Lost'),
          o('stolen', '被偷了', 'bèi tōu le', 'Stolen'),
          o('broken', '坏了', 'huài le', 'Broken'),
          o('water', '进水了', 'jìn shuǐ le', 'Got wet'),
        ], 'lost'),
        digits('phone', 'b', PHONE_TAIL, '3368'),
        num('fee', 'a', w('补卡多少钱？', 'Bǔ kǎ duōshao qián?', 'How much is a replacement?'), '20', YUAN),
        num('hours', 'a', w('新卡多久以后能用？', 'Xīn kǎ duōjiǔ yǐhòu néng yòng?', 'How soon does the new card work?'), '2', HOURS),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 📦 去邮局寄包裹 · post office

const CITIES = [
  o('shanghai', '上海', 'Shànghǎi', 'Shanghai'),
  o('beijing', '北京', 'Běijīng', 'Beijing'),
  o('guangzhou', '广州', 'Guǎngzhōu', 'Guangzhou'),
  o('chengdu', '成都', 'Chéngdū', 'Chengdu'),
  o('hangzhou', '杭州', 'Hángzhōu', 'Hangzhou'),
];
const CONTENTS = [
  o('books', '书', 'shū', 'Books'),
  o('clothes', '衣服', 'yīfu', 'Clothes'),
  o('tea', '茶叶', 'cháyè', 'Tea'),
  o('shoes', '鞋', 'xié', 'Shoes'),
  o('powerbank', '充电宝', 'chōngdiànbǎo', 'A power bank'),
  o('documents', '文件', 'wénjiàn', 'Documents'),
];
const L_DEST = w('寄到哪儿？', 'Jì dào nǎr?', 'Where is it going?');
const L_INSIDE = w('里面是什么？', 'Lǐmiàn shì shénme?', 'What’s inside?');
const L_DAYS = w('要几天到？', 'Yào jǐ tiān dào?', 'How many days to get there?');

const POST: ScenarioSpec = {
  id: 'sc-post-office',
  kind: 'scenario',
  title: 'Send a parcel',
  title_zh: '去邮局寄包裹',
  level: 'elementary',
  topic: 'Sending parcels and documents',
  summary: 'One sends a parcel with a task card, the other is the post office clerk with the prices, the times and the rules.',
  role_names: { a: 'Sender', b: 'Post office clerk' },
  tutor_role: 'b',
  emoji: '📦',
  category: 'services',
  roles: { a: w('寄件人', 'jìjiànrén', 'Sender'), b: w('邮局职员', 'yóujú zhíyuán', 'Post office clerk') },
  setup: {
    a: w('你在邮局，想寄一个包裹。', 'Nǐ zài yóujú, xiǎng jì yí gè bāoguǒ.', 'You’re at the post office to send a parcel.'),
    b: w('你是邮局的职员，你知道价格、时间和规定。', 'Nǐ shì yóujú de zhíyuán, nǐ zhīdào jiàgé, shíjiān hé guīdìng.', 'You’re a post office clerk: you know the prices, the times and the rules.'),
  },
  phrases: {
    a: [
      w('我想寄一个包裹。', 'Wǒ xiǎng jì yí gè bāoguǒ.', 'I’d like to send a parcel.'),
      w('寄到上海要几天？', 'Jì dào Shànghǎi yào jǐ tiān?', 'How many days does it take to Shanghai?'),
      w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'),
      w('里面是书和衣服。', 'Lǐmiàn shì shū hé yīfu.', 'It’s books and clothes inside.'),
      w('有没有快一点儿的？', 'Yǒu méiyǒu kuài yìdiǎnr de?', 'Is there anything faster?'),
      w('可以保价吗？', 'Kěyǐ bǎojià ma?', 'Can I insure it?'),
      w('我没有箱子。', 'Wǒ méiyǒu xiāngzi.', 'I don’t have a box.'),
    ],
    b: [
      w('寄到哪儿？', 'Jì dào nǎr?', 'Where’s it going?'),
      w('里面是什么东西？', 'Lǐmiàn shì shénme dōngxi?', 'What’s inside?'),
      w('我称一下。', 'Wǒ chēng yíxià.', 'Let me weigh it.'),
      w('电池和充电宝不能寄。', 'Diànchí hé chōngdiànbǎo bù néng jì.', 'Batteries and power banks can’t be sent.'),
      w('普通包裹便宜，快递快一点儿。', 'Pǔtōng bāoguǒ piányi, kuàidì kuài yìdiǎnr.', 'Standard post is cheaper; express is faster.'),
      w('请填一下这张单子。', 'Qǐng tián yíxià zhè zhāng dānzi.', 'Please fill in this form.'),
      w('收件人的电话是多少？', 'Shōujiànrén de diànhuà shì duōshao?', 'What’s the recipient’s phone number?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('寄书到上海', 'jì shū dào Shànghǎi', 'Books to Shanghai'),
      card: [
        l('📚', '你想把一箱书寄到上海。', 'Nǐ xiǎng bǎ yì xiāng shū jì dào Shànghǎi.', 'Send a box of books to Shanghai.'),
        l('⏰', '三天以内要到。', 'Sān tiān yǐnèi yào dào.', 'It has to arrive within three days.'),
        l('❓', '问多重、多少钱、几天到。', 'Wèn duō zhòng, duōshao qián, jǐ tiān dào.', 'Ask the weight, the price and how many days it takes.'),
      ],
      console: [
        l('📦', '称重：三点二公斤', 'Chēngzhòng: sān diǎn èr gōngjīn', 'Weight: 3.2 kg'),
        l('🐢', '普通包裹：五天到，三十八块', 'Pǔtōng bāoguǒ: wǔ tiān dào, sānshíbā kuài', 'Standard: 5 days, ¥38'),
        l('🚀', '快递：两天到，六十五块', 'Kuàidì: liǎng tiān dào, liùshíwǔ kuài', 'Express: 2 days, ¥65'),
      ],
      fields: [
        choice('dest', 'b', L_DEST, CITIES, 'shanghai'),
        choice('inside', 'b', L_INSIDE, CONTENTS, 'books'),
        num('weight', 'a', w('包裹多重？', 'Bāoguǒ duō zhòng?', 'How heavy is the parcel?'), '3.2', KG),
        num('price', 'a', TOTAL, '65', YUAN),
        num('days', 'a', L_DAYS, '2', DAYS),
      ],
    },
    {
      id: 'r2',
      title: w('充电宝不能寄', 'chōngdiànbǎo bù néng jì', 'No power banks'),
      card: [
        l('👕', '你想把一些衣服和一个充电宝寄到成都。', 'Nǐ xiǎng bǎ yìxiē yīfu hé yí gè chōngdiànbǎo jì dào Chéngdū.', 'Send some clothes and a power bank to Chengdu.'),
        l('💰', '要最便宜的。', 'Yào zuì piányi de.', 'You want the cheapest way.'),
      ],
      console: [
        l('🔋', '充电宝不能寄，要拿出来', 'Chōngdiànbǎo bù néng jì, yào ná chūlái', 'Power banks can’t be sent: it has to come out'),
        l('🐢', '普通包裹：四天到，二十五块', 'Pǔtōng bāoguǒ: sì tiān dào, èrshíwǔ kuài', 'Standard: 4 days, ¥25'),
        l('🚀', '快递：明天到，四十五块', 'Kuàidì: míngtiān dào, sìshíwǔ kuài', 'Express: arrives tomorrow, ¥45'),
      ],
      fields: [
        choice('dest', 'b', L_DEST, CITIES, 'chengdu'),
        multi('inside', 'b', L_INSIDE, CONTENTS, ['clothes', 'powerbank']),
        choice('powerbank', 'a', w('充电宝怎么办？', 'Chōngdiànbǎo zěnme bàn?', 'What about the power bank?'), [
          o('out', '拿出来，不能寄', 'ná chūlái, bù néng jì', 'Take it out: it can’t be sent'),
          o('extra', '多付十块', 'duō fù shí kuài', 'Pay ¥10 extra'),
          o('express', '只能寄快递', 'zhǐ néng jì kuàidì', 'Send it by express only'),
          o('ok', '没问题', 'méi wèntí', 'No problem'),
        ], 'out'),
        num('price', 'a', TOTAL, '25', YUAN),
        num('days', 'a', L_DAYS, '4', DAYS),
      ],
    },
    {
      id: 'r3',
      title: w('寄到德国', 'jì dào Déguó', 'To Germany'),
      card: [
        l('🎁', '你想给德国的朋友寄一条丝巾和一盒茶叶。', 'Nǐ xiǎng gěi Déguó de péngyou jì yì tiáo sījīn hé yì hé cháyè.', 'Send a silk scarf and a box of tea to a friend in Germany.'),
        l('💰', '东西大概值六百块。问能不能保价。', 'Dōngxi dàgài zhí liùbǎi kuài. Wèn néng bu néng bǎojià.', 'It’s worth about ¥600. Ask about insuring it.'),
        l('❓', '问空运多少钱，几天到。', 'Wèn kōngyùn duōshao qián, jǐ tiān dào.', 'Ask how much airmail costs and how many days it takes.'),
      ],
      console: [
        l('🛫', '空运：十天左右到，两百八十块', 'Kōngyùn: shí tiān zuǒyòu dào, liǎngbǎi bāshí kuài', 'Airmail: about 10 days, ¥280'),
        l('🚢', '海运：两个月左右，一百二十块', 'Hǎiyùn: liǎng gè yuè zuǒyòu, yìbǎi èrshí kuài', 'Sea mail: about 2 months, ¥120'),
        l('🔒', '保价费：五百块以下五块，五百到一千块十块', 'Bǎojiàfèi: wǔbǎi kuài yǐxià wǔ kuài, wǔbǎi dào yìqiān kuài shí kuài', 'Insurance: ¥5 for items under ¥500, ¥10 for ¥500 to ¥1,000'),
      ],
      fields: [
        choice('country', 'b', w('寄到哪个国家？', 'Jì dào nǎge guójiā?', 'Which country?'), [
          o('de', '德国', 'Déguó', 'Germany'),
          o('fr', '法国', 'Fǎguó', 'France'),
          o('uk', '英国', 'Yīngguó', 'The UK'),
          o('nl', '荷兰', 'Hélán', 'The Netherlands'),
        ], 'de'),
        num('value', 'b', w('东西值多少钱？', 'Dōngxi zhí duōshao qián?', 'What’s it worth?'), '600', YUAN),
        num('price', 'a', w('空运多少钱？', 'Kōngyùn duōshao qián?', 'How much is airmail?'), '280', YUAN),
        num('days', 'a', L_DAYS, '10', DAYS),
        num('insurance', 'a', w('保价要多少钱？', 'Bǎojià yào duōshao qián?', 'How much is the insurance?'), '10', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('没有箱子', 'méiyǒu xiāngzi', 'No box'),
      card: [
        l('👟', '你想把两双鞋寄到北京，要最便宜的。', 'Nǐ xiǎng bǎ liǎng shuāng xié jì dào Běijīng, yào zuì piányi de.', 'Send two pairs of shoes to Beijing, the cheapest way.'),
        l('📦', '你没有箱子。', 'Nǐ méiyǒu xiāngzi.', 'You don’t have a box.'),
        l('❓', '问箱子多少钱，寄费多少，几天到。', 'Wèn xiāngzi duōshao qián, jìfèi duōshao, jǐ tiān dào.', 'Ask how much a box is, the postage and how many days it takes.'),
      ],
      console: [
        l('📦', '箱子：小号五块，大号八块。两双鞋要用大号的', 'Xiāngzi: xiǎohào wǔ kuài, dàhào bā kuài. Liǎng shuāng xié yào yòng dàhào de', 'Boxes: small ¥5, large ¥8. Two pairs of shoes need a large one'),
        l('🐢', '普通包裹：五天到，二十三块', 'Pǔtōng bāoguǒ: wǔ tiān dào, èrshísān kuài', 'Standard: 5 days, ¥23'),
        l('🚀', '快递：两天到，四十块', 'Kuàidì: liǎng tiān dào, sìshí kuài', 'Express: 2 days, ¥40'),
      ],
      fields: [
        choice('dest', 'b', L_DEST, CITIES, 'beijing'),
        choice('speed', 'b', w('要快的还是便宜的？', 'Yào kuài de háishi piányi de?', 'Fast or cheap?'), [
          o('cheap', '便宜的', 'piányi de', 'The cheapest'),
          o('fast', '快的', 'kuài de', 'The fastest'),
          o('tomorrow', '明天能到的', 'míngtiān néng dào de', 'One that arrives tomorrow'),
        ], 'cheap'),
        num('box', 'a', w('箱子多少钱？', 'Xiāngzi duōshao qián?', 'How much is the box?'), '8', YUAN),
        num('postage', 'a', w('寄费多少？', 'Jìfèi duōshao?', 'How much is the postage?'), '23', YUAN),
        num('days', 'a', L_DAYS, '5', DAYS),
      ],
    },
    {
      id: 'r5',
      title: w('寄合同到广州', 'jì hétong dào Guǎngzhōu', 'A contract to Guangzhou'),
      card: [
        l('📄', '你要把一份合同寄到广州，明天一定要到。', 'Nǐ yào bǎ yí fèn hétong jì dào Guǎngzhōu, míngtiān yídìng yào dào.', 'Send a contract to Guangzhou. It must arrive tomorrow.'),
        l('📱', '收件人的手机号最后四位是4471。', 'Shōujiànrén de shǒujīhào zuìhòu sì wèi shì sì sì qī yī.', 'The recipient’s phone number ends in 4471.'),
        l('❓', '问多少钱，今天最晚几点寄，明天什么时候到。', 'Wèn duōshao qián, jīntiān zuì wǎn jǐ diǎn jì, míngtiān shénme shíhou dào.', 'Ask the price, the latest time you can send it today, and when it arrives tomorrow.'),
      ],
      console: [
        l('📄', '文件快递：十八块', 'Wénjiàn kuàidì: shíbā kuài', 'Document express: ¥18'),
        l('⏰', '下午四点以前寄，明天下午到', 'Xiàwǔ sì diǎn yǐqián jì, míngtiān xiàwǔ dào', 'Sent before 4 pm, it arrives tomorrow afternoon'),
        l('🌙', '四点以后寄，后天到', 'Sì diǎn yǐhòu jì, hòutiān dào', 'After 4 pm, it arrives the day after tomorrow'),
      ],
      fields: [
        choice('dest', 'b', L_DEST, CITIES, 'guangzhou'),
        digits('phone', 'b', w('收件人电话最后四位是多少？', 'Shōujiànrén diànhuà zuìhòu sì wèi shì duōshao?', 'Last four digits of the recipient’s phone?'), '4471'),
        num('price', 'a', TOTAL, '18', YUAN),
        time('latest', 'a', w('今天最晚几点寄？', 'Jīntiān zuì wǎn jǐ diǎn jì?', 'Latest time to send it today?'), '16:00'),
        choice('arrives', 'a', w('什么时候到？', 'Shénme shíhou dào?', 'When does it arrive?'), [
          o('tmr_am', '明天上午', 'míngtiān shàngwǔ', 'Tomorrow morning'),
          o('tmr_pm', '明天下午', 'míngtiān xiàwǔ', 'Tomorrow afternoon'),
          o('tonight', '今天晚上', 'jīntiān wǎnshang', 'This evening'),
          o('day_after', '后天', 'hòutiān', 'The day after tomorrow'),
        ], 'tmr_pm'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 💈 理发 · haircut

const WASH = [
  o('yes', '要洗头', 'yào xǐ tóu', 'Yes, a wash'),
  o('no', '不洗头', 'bù xǐ tóu', 'No wash'),
  o('dry', '只吹干', 'zhǐ chuīgān', 'Just a blow-dry'),
];
const L_WASH = w('要不要洗头？', 'Yào bu yào xǐ tóu?', 'Does he want a wash?');
const L_WAIT = w('要等多久？', 'Yào děng duōjiǔ?', 'How long is the wait?');
const HAIR_COLOURS = [
  o('light_brown', '浅棕色', 'qiǎn zōngsè', 'Light brown'),
  o('dark_brown', '深棕色', 'shēn zōngsè', 'Dark brown'),
  o('black', '黑色', 'hēisè', 'Black'),
  o('red', '酒红色', 'jiǔhóngsè', 'Wine red'),
  o('blonde', '金色', 'jīnsè', 'Blonde'),
];

const HAIRCUT: ScenarioSpec = {
  id: 'sc-haircut',
  kind: 'scenario',
  title: 'Get a haircut',
  title_zh: '理发',
  level: 'elementary',
  topic: 'At the hairdresser’s',
  summary: 'One explains the haircut he wants, the other is the hairdresser with the prices, the stylists and the queue.',
  role_names: { a: 'Customer', b: 'Hairdresser' },
  tutor_role: 'b',
  emoji: '💈',
  category: 'services',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('理发师', 'lǐfàshī', 'Hairdresser') },
  setup: {
    a: w('你在理发店，想剪头发。', 'Nǐ zài lǐfàdiàn, xiǎng jiǎn tóufa.', 'You’re at the hairdresser’s for a haircut.'),
    b: w('你是理发师，你知道价格和要等多久。', 'Nǐ shì lǐfàshī, nǐ zhīdào jiàgé hé yào děng duōjiǔ.', 'You’re the hairdresser: you know the prices and the wait.'),
  },
  phrases: {
    a: [
      w('剪短一点儿，不要太短。', 'Jiǎn duǎn yìdiǎnr, bú yào tài duǎn.', 'A bit shorter, but not too short.'),
      w('两边剪短一点儿，上面不要动。', 'Liǎngbiān jiǎn duǎn yìdiǎnr, shàngmiàn bú yào dòng.', 'Shorter on the sides, leave the top.'),
      w('我要洗头。', 'Wǒ yào xǐ tóu.', 'I’d like a wash.'),
      w('剪头发多少钱？', 'Jiǎn tóufa duōshao qián?', 'How much is a haircut?'),
      w('要等多久？', 'Yào děng duōjiǔ?', 'How long is the wait?'),
      w('后面可以打薄一点儿吗？', 'Hòumiàn kěyǐ dǎbáo yìdiǎnr ma?', 'Can you thin out the back a bit?'),
      w('你们有会员卡吗？', 'Nǐmen yǒu huìyuánkǎ ma?', 'Do you have a membership card?'),
    ],
    b: [
      w('您想怎么剪？', 'Nín xiǎng zěnme jiǎn?', 'How would you like it cut?'),
      w('剪掉多少？这么多可以吗？', 'Jiǎndiào duōshao? Zhème duō kěyǐ ma?', 'How much off? Is this much OK?'),
      w('要不要洗头？', 'Yào bu yào xǐ tóu?', 'Would you like a wash?'),
      w('前面还有三个人。', 'Qiánmiàn hái yǒu sān gè rén.', 'There are three people ahead of you.'),
      w('您看这样可以吗？', 'Nín kàn zhèyàng kěyǐ ma?', 'Is this all right?'),
      w('洗剪吹一起比较划算。', 'Xǐ jiǎn chuī yìqǐ bǐjiào huásuàn.', 'Wash, cut and blow-dry together is better value.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('修一下', 'xiū yíxià', 'Just a trim'),
      card: [
        l('💇', '剪短两厘米左右，不要太短。', 'Jiǎn duǎn liǎng límǐ zuǒyòu, bú yào tài duǎn.', 'Take about 2 cm off: not too short.'),
        l('🚿', '你要洗头。', 'Nǐ yào xǐ tóu.', 'You’d like a wash.'),
        l('❓', '问多少钱，要等多久。', 'Wèn duōshao qián, yào děng duōjiǔ.', 'Ask the price and how long the wait is.'),
      ],
      console: [
        l('💰', '只剪：三十八块', 'Zhǐ jiǎn: sānshíbā kuài', 'Cut only: ¥38'),
        l('🚿', '洗剪吹：五十八块', 'Xǐ jiǎn chuī: wǔshíbā kuài', 'Wash, cut and blow-dry: ¥58'),
        l('⏳', '前面还有两个人，大概等二十分钟', 'Qiánmiàn hái yǒu liǎng gè rén, dàgài děng èrshí fēnzhōng', 'Two people ahead: about 20 minutes'),
      ],
      fields: [
        num('cm', 'b', w('剪掉多少？', 'Jiǎndiào duōshao?', 'How much off?'), '2', w('厘米', 'límǐ', 'cm')),
        choice('wash', 'b', L_WASH, WASH, 'yes'),
        num('price', 'a', TOTAL, '58', YUAN),
        num('wait', 'a', L_WAIT, '20', MINUTES),
      ],
    },
    {
      id: 'r2',
      title: w('两边短，上面长', 'liǎngbiān duǎn, shàngmiàn cháng', 'Short sides, long top'),
      card: [
        l('💇', '两边和后面剪短，上面留长一点儿。', 'Liǎngbiān hé hòumiàn jiǎn duǎn, shàngmiàn liú cháng yìdiǎnr.', 'Short on the sides and back, keep the top a bit longer.'),
        l('🚫', '不洗头，你早上洗过了。', 'Bù xǐ tóu, nǐ zǎoshang xǐ guo le.', 'No wash: you washed it this morning.'),
        l('⏰', '你最多能等半个小时。等不了的话，约明天上午。', 'Nǐ zuìduō néng děng bàn gè xiǎoshí. Děng bu liǎo de huà, yuē míngtiān shàngwǔ.', 'You can wait 30 minutes at most. If it’s longer, book for tomorrow morning.'),
      ],
      console: [
        l('💰', '只剪：三十五块', 'Zhǐ jiǎn: sānshíwǔ kuài', 'Cut only: ¥35'),
        l('⏳', '今天前面有五个人，要等一个小时左右', 'Jīntiān qiánmiàn yǒu wǔ gè rén, yào děng yí gè xiǎoshí zuǒyòu', 'Five people ahead today: about an hour'),
        l('📅', '明天上午只有十点半有空', 'Míngtiān shàngwǔ zhǐyǒu shí diǎn bàn yǒu kòng', 'Tomorrow morning only 10:30 is free'),
      ],
      fields: [
        choice('style', 'b', w('您想怎么剪？', 'Nín xiǎng zěnme jiǎn?', 'What style does he want?'), [
          o('sides', '两边短，上面长', 'liǎngbiān duǎn, shàngmiàn cháng', 'Short sides, longer top'),
          o('all_short', '全部剪短', 'quánbù jiǎn duǎn', 'Short all over'),
          o('trim', '只修一下', 'zhǐ xiū yíxià', 'Just a trim'),
          o('top', '上面短，两边长', 'shàngmiàn duǎn, liǎngbiān cháng', 'Short top, longer sides'),
        ], 'sides'),
        choice('wash', 'b', L_WASH, WASH, 'no'),
        num('price', 'a', TOTAL, '35', YUAN),
        num('wait', 'a', L_WAIT, '1', HOURS),
        time('booking', 'a', w('约明天几点？', 'Yuē míngtiān jǐ diǎn?', 'What time tomorrow?'), '10:30'),
      ],
    },
    {
      id: 'r3',
      title: w('打薄、剪层次', 'dǎbáo, jiǎn céngcì', 'Layers and thinning'),
      card: [
        l('💇', '你想剪层次，后面打薄，长度不要变。', 'Nǐ xiǎng jiǎn céngcì, hòumiàn dǎbáo, chángdù bú yào biàn.', 'You want layers and the back thinned out: keep the length.'),
        l('💰', '你最多花一百块。', 'Nǐ zuìduō huā yìbǎi kuài.', 'Spend ¥100 at most.'),
        l('❓', '问谁给你剪，多少钱。', 'Wèn shéi gěi nǐ jiǎn, duōshao qián.', 'Ask who will cut your hair and how much it is.'),
      ],
      console: [
        l('👩', '设计师小周：六十八块', 'Shèjìshī Xiǎo Zhōu: liùshíbā kuài', 'Stylist Xiao Zhou: ¥68'),
        l('👨', '李总监：一百二十八块', 'Lǐ zǒngjiān: yìbǎi èrshíbā kuài', 'Senior stylist Li: ¥128'),
        l('✨', '打薄不另外收钱', 'Dǎbáo bú lìngwài shōu qián', 'Thinning costs nothing extra'),
      ],
      fields: [
        multi('wants', 'b', w('您想怎么剪？', 'Nín xiǎng zěnme jiǎn?', 'What does he want done?'), [
          o('layers', '剪层次', 'jiǎn céngcì', 'Layers'),
          o('thin', '后面打薄', 'hòumiàn dǎbáo', 'Thin out the back'),
          o('shorter', '剪短', 'jiǎn duǎn', 'Shorter'),
          o('dye', '染发', 'rǎnfà', 'Colour'),
          o('perm', '烫发', 'tàngfà', 'A perm'),
        ], ['layers', 'thin']),
        num('budget', 'b', BUDGET, '100', YUAN),
        choice('who', 'a', w('谁给你剪？', 'Shéi gěi nǐ jiǎn?', 'Who will cut your hair?'), [
          o('zhou', '设计师小周', 'shèjìshī Xiǎo Zhōu', 'Stylist Xiao Zhou'),
          o('li', '李总监', 'Lǐ zǒngjiān', 'Senior stylist Li'),
          o('wang', '学徒小王', 'xuétú Xiǎo Wáng', 'Trainee Xiao Wang'),
        ], 'zhou'),
        num('price', 'a', TOTAL, '68', YUAN),
      ],
    },
    {
      id: 'r4',
      title: w('剪发加染发', 'jiǎnfà jiā rǎnfà', 'Cut and colour'),
      card: [
        l('🎨', '你想剪短一点儿，再染成浅棕色。', 'Nǐ xiǎng jiǎn duǎn yìdiǎnr, zài rǎnchéng qiǎn zōngsè.', 'A bit shorter, and dye it light brown.'),
        l('❓', '问一共多少钱，要多长时间。', 'Wèn yígòng duōshao qián, yào duō cháng shíjiān.', 'Ask the total and how long it takes.'),
      ],
      console: [
        l('💰', '剪发加染发一共三百二十八块', 'Jiǎnfà jiā rǎnfà yígòng sānbǎi èrshíbā kuài', 'Cut and colour: ¥328 altogether'),
        l('⏳', '一共要两个半小时', 'Yígòng yào liǎng gè bàn xiǎoshí', 'It takes two and a half hours'),
        l('🎨', '浅棕色今天没有了，只有黑色和深棕色', 'Qiǎn zōngsè jīntiān méiyǒu le, zhǐyǒu hēisè hé shēn zōngsè', 'Light brown has run out today: only black and dark brown'),
      ],
      fields: [
        choice('colour', 'b', w('您想染什么颜色？', 'Nín xiǎng rǎn shénme yánsè?', 'What colour does he want?'), HAIR_COLOURS, 'light_brown'),
        num('total', 'a', TOTAL, '328', YUAN),
        num('hours', 'a', w('要多长时间？', 'Yào duō cháng shíjiān?', 'How long does it take?'), '2.5', HOURS),
        multi('available', 'a', w('今天有什么颜色？', 'Jīntiān yǒu shénme yánsè?', 'Which colours are available today?'), HAIR_COLOURS, ['black', 'dark_brown']),
      ],
    },
    {
      id: 'r5',
      title: w('办会员卡', 'bàn huìyuánkǎ', 'A membership card'),
      card: [
        l('📅', '你每个月都来剪一次头发，只剪不洗。', 'Nǐ měi gè yuè dōu lái jiǎn yí cì tóufa, zhǐ jiǎn bù xǐ.', 'You come for a cut every month: cut only, no wash.'),
        l('💳', '问会员卡怎么办，会员剪一次多少钱。', 'Wèn huìyuánkǎ zěnme bàn, huìyuán jiǎn yí cì duōshao qián.', 'Ask how the membership card works and what a member pays for a cut.'),
      ],
      console: [
        l('💳', '会员卡：充五百送一百', 'Huìyuánkǎ: chōng wǔbǎi sòng yìbǎi', 'Membership: pay in ¥500, get ¥100 extra'),
        l('💰', '只剪：平时五十，会员四十', 'Zhǐ jiǎn: píngshí wǔshí, huìyuán sìshí', 'Cut only: ¥50 normally, ¥40 for members'),
        l('🚿', '洗剪吹：平时七十，会员五十六', 'Xǐ jiǎn chuī: píngshí qīshí, huìyuán wǔshíliù', 'Wash, cut and blow-dry: ¥70 normally, ¥56 for members'),
      ],
      fields: [
        choice('often', 'b', w('您多久来一次？', 'Nín duōjiǔ lái yí cì?', 'How often does he come?'), [
          o('month', '每个月一次', 'měi gè yuè yí cì', 'Once a month'),
          o('two_months', '两个月一次', 'liǎng gè yuè yí cì', 'Every two months'),
          o('week', '每个星期一次', 'měi gè xīngqī yí cì', 'Once a week'),
          o('two_weeks', '两个星期一次', 'liǎng gè xīngqī yí cì', 'Every two weeks'),
        ], 'month'),
        choice('wash', 'b', L_WASH, WASH, 'no'),
        num('topup', 'a', w('会员卡要充多少？', 'Huìyuánkǎ yào chōng duōshao?', 'How much do you pay into the card?'), '500', YUAN),
        num('bonus', 'a', w('送多少？', 'Sòng duōshao?', 'How much extra do you get?'), '100', YUAN),
        num('member_price', 'a', w('会员只剪多少钱？', 'Huìyuán zhǐ jiǎn duōshao qián?', 'What does a member pay for a cut only?'), '40', YUAN),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 💪 办健身卡 · gym

const CARD_TYPES = [
  o('month', '月卡', 'yuèkǎ', 'Monthly card'),
  o('quarter', '季卡', 'jìkǎ', 'Quarterly card'),
  o('year', '年卡', 'niánkǎ', 'Annual card'),
  o('visits', '次卡', 'cìkǎ', 'Pay-per-visit card'),
];
const L_CARD = w('您想办什么卡？', 'Nín xiǎng bàn shénme kǎ?', 'Which card does he want?');
const L_COMES = w('您一般几点来？', 'Nín yìbān jǐ diǎn lái?', 'What time does he usually come?');

const GYM: ScenarioSpec = {
  id: 'sc-gym',
  kind: 'scenario',
  title: 'Join a gym',
  title_zh: '办健身卡',
  level: 'elementary',
  topic: 'Gym membership',
  summary: 'One wants to join a gym, the other is at the front desk with the cards, the prices, the hours and the trainers.',
  role_names: { a: 'Customer', b: 'Gym receptionist' },
  tutor_role: 'b',
  emoji: '💪',
  category: 'services',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('健身房前台', 'jiànshēnfáng qiántái', 'Gym receptionist') },
  setup: {
    a: w('你想办一张健身卡。', 'Nǐ xiǎng bàn yì zhāng jiànshēnkǎ.', 'You want to join a gym.'),
    b: w('你在健身房前台工作，你知道各种卡的价格和时间。', 'Nǐ zài jiànshēnfáng qiántái gōngzuò, nǐ zhīdào gè zhǒng kǎ de jiàgé hé shíjiān.', 'You work at the gym’s front desk: you know the cards, the prices and the hours.'),
  },
  phrases: {
    a: [
      w('办一张年卡多少钱？', 'Bàn yì zhāng niánkǎ duōshao qián?', 'How much is an annual card?'),
      w('你们几点开门，几点关门？', 'Nǐmen jǐ diǎn kāimén, jǐ diǎn guānmén?', 'What time do you open and close?'),
      w('可以免费试一次吗？', 'Kěyǐ miǎnfèi shì yí cì ma?', 'Can I have a free trial?'),
      w('有游泳池吗？', 'Yǒu yóuyǒngchí ma?', 'Is there a swimming pool?'),
      w('私教课多少钱一节？', 'Sījiào kè duōshao qián yì jié?', 'How much is a personal training session?'),
      w('我一般早上来锻炼。', 'Wǒ yìbān zǎoshang lái duànliàn.', 'I usually train in the morning.'),
      w('要交押金吗？', 'Yào jiāo yājīn ma?', 'Is there a deposit?'),
    ],
    b: [
      w('我们有月卡、季卡和年卡。', 'Wǒmen yǒu yuèkǎ, jìkǎ hé niánkǎ.', 'We have monthly, quarterly and annual cards.'),
      w('您平时什么时候来锻炼？', 'Nín píngshí shénme shíhou lái duànliàn?', 'When do you usually come to train?'),
      w('您可以先免费体验一次。', 'Nín kěyǐ xiān miǎnfèi tǐyàn yí cì.', 'You can try it once for free first.'),
      w('年卡比较划算。', 'Niánkǎ bǐjiào huásuàn.', 'The annual card is better value.'),
      w('您想练什么？', 'Nín xiǎng liàn shénme?', 'What would you like to work on?'),
      w('请留一下您的电话。', 'Qǐng liú yíxià nín de diànhuà.', 'Please leave your phone number.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('办年卡', 'bàn niánkǎ', 'An annual card'),
      card: [
        l('💳', '你想办一张年卡。', 'Nǐ xiǎng bàn yì zhāng niánkǎ.', 'You want an annual card.'),
        l('⏰', '你一般早上六点半来，上班以前锻炼。', 'Nǐ yìbān zǎoshang liù diǎn bàn lái, shàngbān yǐqián duànliàn.', 'You usually come at 6:30 am, before work.'),
        l('❓', '问年卡多少钱，平时几点开门，几点关门。', 'Wèn niánkǎ duōshao qián, píngshí jǐ diǎn kāimén, jǐ diǎn guānmén.', 'Ask the price and the weekday opening and closing times.'),
      ],
      console: [
        l('💳', '月卡三百五，季卡八百八，年卡两千六百八', 'Yuèkǎ sānbǎi wǔ, jìkǎ bābǎi bā, niánkǎ liǎngqiān liùbǎi bā', 'Monthly ¥350, quarterly ¥880, annual ¥2,680'),
        l('⏰', '平时早上六点开门，晚上十点关门', 'Píngshí zǎoshang liù diǎn kāimén, wǎnshang shí diǎn guānmén', 'Weekdays: open 6 am, close 10 pm'),
        l('📅', '周末早上八点开门，晚上九点关门', 'Zhōumò zǎoshang bā diǎn kāimén, wǎnshang jiǔ diǎn guānmén', 'Weekends: open 8 am, close 9 pm'),
      ],
      fields: [
        choice('card', 'b', L_CARD, CARD_TYPES, 'year'),
        time('comes', 'b', L_COMES, '06:30'),
        num('price', 'a', w('年卡多少钱？', 'Niánkǎ duōshao qián?', 'How much is the annual card?'), '2680', YUAN),
        time('opens', 'a', w('平时几点开门？', 'Píngshí jǐ diǎn kāimén?', 'What time does it open on weekdays?'), '06:00'),
        time('closes', 'a', w('平时几点关门？', 'Píngshí jǐ diǎn guānmén?', 'What time does it close on weekdays?'), '22:00'),
      ],
    },
    {
      id: 'r2',
      title: w('先免费体验', 'xiān miǎnfèi tǐyàn', 'A free trial first'),
      card: [
        l('🤔', '你还没决定办不办卡，想先免费试一次。', 'Nǐ hái méi juédìng bàn bu bàn kǎ, xiǎng xiān miǎnfèi shì yí cì.', 'You haven’t decided yet: ask for a free trial first.'),
        l('📅', '你星期六下午有空。', 'Nǐ xīngqīliù xiàwǔ yǒu kòng.', 'You’re free on Saturday afternoon.'),
        l('📱', '你的手机号最后四位是5180。', 'Nǐ de shǒujīhào zuìhòu sì wèi shì wǔ yī bā líng.', 'Your phone number ends in 5180.'),
        l('❓', '问几点来，要带什么。', 'Wèn jǐ diǎn lái, yào dài shénme.', 'Ask what time to come and what to bring.'),
      ],
      console: [
        l('🎫', '免费体验一次，要先预约', 'Miǎnfèi tǐyàn yí cì, yào xiān yùyuē', 'One free trial: booking needed'),
        l('📅', '星期六下午只有三点还有位子', 'Xīngqīliù xiàwǔ zhǐyǒu sān diǎn hái yǒu wèizi', 'Saturday afternoon: only 3 pm has a space'),
        l('🎒', '要带运动鞋和毛巾', 'Yào dài yùndòngxié hé máojīn', 'Bring trainers and a towel'),
      ],
      fields: [
        choice('day', 'b', w('您哪天有空？', 'Nín nǎ tiān yǒu kòng?', 'Which day is he free?'), [WED, FRI, SAT, SUN], 'sat'),
        digits('phone', 'b', PHONE_TAIL, '5180'),
        time('trial', 'a', w('几点来？', 'Jǐ diǎn lái?', 'What time should you come?'), '15:00'),
        multi('bring', 'a', w('要带什么？', 'Yào dài shénme?', 'What do you need to bring?'), [
          o('shoes', '运动鞋', 'yùndòngxié', 'Trainers'),
          o('towel', '毛巾', 'máojīn', 'A towel'),
          o('passport', '护照', 'hùzhào', 'Passport'),
          o('swimsuit', '泳衣', 'yǒngyī', 'Swimwear'),
          o('lock', '锁', 'suǒ', 'A padlock'),
        ], ['shoes', 'towel']),
      ],
    },
    {
      id: 'r3',
      title: w('想游泳', 'xiǎng yóuyǒng', 'For the pool'),
      card: [
        l('🏊', '你主要想游泳。办三个月的卡就够了。', 'Nǐ zhǔyào xiǎng yóuyǒng. Bàn sān gè yuè de kǎ jiù gòu le.', 'You mainly want to swim. A three-month card is enough.'),
        l('❓', '问价格，游泳池现在能不能用，卡从什么时候开始算。', 'Wèn jiàgé, yóuyǒngchí xiànzài néng bu néng yòng, kǎ cóng shénme shíhou kāishǐ suàn.', 'Ask the price, whether the pool is open now, and when the card starts.'),
      ],
      console: [
        l('💳', '季卡九百八十块', 'Jìkǎ jiǔbǎi bāshí kuài', 'Quarterly card: ¥980'),
        l('🚧', '游泳池在装修，下个月十五号开放', 'Yóuyǒngchí zài zhuāngxiū, xià gè yuè shíwǔ hào kāifàng', 'The pool is being renovated; it reopens on the 15th of next month'),
        l('💡', '可以先买卡，游泳池开放那天再开卡', 'Kěyǐ xiān mǎi kǎ, yóuyǒngchí kāifàng nà tiān zài kāi kǎ', 'He can buy the card now and start it the day the pool opens'),
      ],
      fields: [
        choice('card', 'b', L_CARD, CARD_TYPES, 'quarter'),
        choice('activity', 'b', w('您主要想练什么？', 'Nín zhǔyào xiǎng liàn shénme?', 'What does he mainly want to do?'), [
          o('swim', '游泳', 'yóuyǒng', 'Swimming'),
          o('weights', '力量训练', 'lìliàng xùnliàn', 'Weights'),
          o('yoga', '瑜伽', 'yújiā', 'Yoga'),
          o('running', '跑步', 'pǎobù', 'Running'),
        ], 'swim'),
        num('price', 'a', w('多少钱？', 'Duōshao qián?', 'How much is it?'), '980', YUAN),
        num('reopens', 'a', w('游泳池下个月几号开放？', 'Yóuyǒngchí xià gè yuè jǐ hào kāifàng?', 'What date next month does the pool reopen?'), '15', w('号', 'hào', 'th')),
        choice('starts', 'a', w('卡从什么时候开始算？', 'Kǎ cóng shénme shíhou kāishǐ suàn?', 'When does the card start?'), [
          o('today', '今天', 'jīntiān', 'Today'),
          o('pool', '游泳池开放那天', 'yóuyǒngchí kāifàng nà tiān', 'The day the pool opens'),
          o('next_month', '下个月一号', 'xià gè yuè yī hào', 'The 1st of next month'),
        ], 'pool'),
      ],
    },
    {
      id: 'r4',
      title: w('请私教', 'qǐng sījiào', 'A personal trainer'),
      card: [
        l('🏃', '你想三个月减五公斤，想请一个私教。', 'Nǐ xiǎng sān gè yuè jiǎn wǔ gōngjīn, xiǎng qǐng yí gè sījiào.', 'You want to lose 5 kg in three months with a personal trainer.'),
        l('💰', '私教课你最多花三千块。', 'Sījiào kè nǐ zuìduō huā sānqiān kuài.', 'You can spend ¥3,000 at most on training.'),
        l('❓', '问买几节最合适，一共多少钱，教练哪天有空。', 'Wèn mǎi jǐ jié zuì héshì, yígòng duōshao qián, jiàoliàn nǎ tiān yǒu kòng.', 'Ask how many sessions to buy, the total price and which days the trainer is free.'),
      ],
      console: [
        l('💪', '私教课：一节三百', 'Sījiào kè: yì jié sānbǎi', 'Personal training: ¥300 a session'),
        l('📦', '十节两千五，二十节四千六', 'Shí jié liǎngqiān wǔ, èrshí jié sìqiān liù', '10 sessions ¥2,500; 20 sessions ¥4,600'),
        l('👨', '张教练：星期一、三、五晚上有空', 'Zhāng jiàoliàn: xīngqīyī, sān, wǔ wǎnshang yǒu kòng', 'Coach Zhang: free on Monday, Wednesday and Friday evenings'),
      ],
      fields: [
        num('goal', 'b', w('您想减多少公斤？', 'Nín xiǎng jiǎn duōshao gōngjīn?', 'How many kg does he want to lose?'), '5', KG),
        num('budget', 'b', BUDGET, '3000', YUAN),
        num('sessions', 'a', w('买几节？', 'Mǎi jǐ jié?', 'How many sessions?'), '10', w('节', 'jié', 'sessions')),
        num('price', 'a', w('这些课一共多少钱？', 'Zhèxiē kè yígòng duōshao qián?', 'How much do those sessions cost altogether?'), '2500', YUAN),
        multi('days', 'a', w('教练哪天有空？', 'Jiàoliàn nǎ tiān yǒu kòng?', 'Which days is the trainer free?'), WEEKDAYS, ['mon', 'wed', 'fri']),
      ],
    },
    {
      id: 'r5',
      title: w('只办一个月', 'zhǐ bàn yí gè yuè', 'Just one month'),
      card: [
        l('🧳', '你来这儿出差，只待一个月。', 'Nǐ lái zhèr chūchāi, zhǐ dāi yí gè yuè.', 'You’re here on a business trip for one month only.'),
        l('🌙', '你下班很晚，一般晚上十一点去锻炼。', 'Nǐ xiàbān hěn wǎn, yìbān wǎnshang shíyī diǎn qù duànliàn.', 'You finish work late and usually train at 11 pm.'),
        l('❓', '问月卡多少钱，有没有押金，晚上开到几点。', 'Wèn yuèkǎ duōshao qián, yǒu méiyǒu yājīn, wǎnshang kāi dào jǐ diǎn.', 'Ask the price of a monthly card, whether there’s a deposit, and how late it’s open.'),
      ],
      console: [
        l('💳', '月卡三百九十九', 'Yuèkǎ sānbǎi jiǔshíjiǔ', 'Monthly card: ¥399'),
        l('🔑', '第一次办卡要交一百块押金，退卡的时候退', 'Dì yī cì bàn kǎ yào jiāo yìbǎi kuài yājīn, tuì kǎ de shíhou tuì', 'First card: ¥100 deposit, returned when the card is handed back'),
        l('🌙', '我们二十四小时开门', 'Wǒmen èrshísì xiǎoshí kāimén', 'We’re open 24 hours'),
        l('🚪', '晚上十点以后没有前台，刷卡进门', 'Wǎnshang shí diǎn yǐhòu méiyǒu qiántái, shuā kǎ jìn mén', 'After 10 pm there’s no front desk: swipe the card to get in'),
      ],
      fields: [
        num('stay', 'b', w('您在这儿待多久？', 'Nín zài zhèr dāi duōjiǔ?', 'How long is he here for?'), '1', MONTHS),
        time('comes', 'b', L_COMES, '23:00'),
        num('price', 'a', w('月卡多少钱？', 'Yuèkǎ duōshao qián?', 'How much is a monthly card?'), '399', YUAN),
        num('deposit', 'a', w('押金多少？', 'Yājīn duōshao?', 'How much is the deposit?'), '100', YUAN),
        choice('hours', 'a', w('开到几点？', 'Kāi dào jǐ diǎn?', 'How late is it open?'), [
          o('h24', '二十四小时', 'èrshísì xiǎoshí', 'Open 24 hours'),
          o('h22', '到晚上十点', 'dào wǎnshang shí diǎn', 'Until 10 pm'),
          o('h23', '到晚上十一点', 'dào wǎnshang shíyī diǎn', 'Until 11 pm'),
          o('h2330', '到晚上十一点半', 'dào wǎnshang shíyī diǎn bàn', 'Until 11:30 pm'),
        ], 'h24'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🙋 跟老师请假 · leave & questions

const L_WHY_LEAVE = w('为什么请假？', 'Wèishénme qǐngjià?', 'Why does he need the time off?');
const L_LEAVE_DAY = w('你哪天要请假？', 'Nǐ nǎ tiān yào qǐngjià?', 'Which day does he need off?');

const LEAVE: ScenarioSpec = {
  id: 'sc-ask-leave',
  kind: 'scenario',
  title: 'Ask the teacher for leave',
  title_zh: '跟老师请假',
  level: 'elementary',
  topic: 'Class, time off and questions to the teacher',
  summary: 'One asks the teacher for time off or for help, the other is the teacher with the timetable, the homework and the deadlines.',
  role_names: { a: 'Student', b: 'Teacher' },
  tutor_role: 'b',
  emoji: '🙋',
  category: 'school_work',
  roles: { a: w('学生', 'xuésheng', 'Student'), b: w('老师', 'lǎoshī', 'Teacher') },
  setup: {
    a: w('你是语言学校的学生，你要跟老师请假或者问问题。', 'Nǐ shì yǔyán xuéxiào de xuésheng, nǐ yào gēn lǎoshī qǐngjià huòzhě wèn wèntí.', 'You’re a student at a language school: you need time off, or have a question for the teacher.'),
    b: w('你是老师，你知道课表、作业和考试。', 'Nǐ shì lǎoshī, nǐ zhīdào kèbiǎo, zuòyè hé kǎoshì.', 'You’re the teacher: you know the timetable, the homework and the tests.'),
  },
  phrases: {
    a: [
      w('老师，我明天想请一天假。', 'Lǎoshī, wǒ míngtiān xiǎng qǐng yì tiān jià.', 'Teacher, I’d like to take tomorrow off.'),
      w('我发烧了，不能来上课。', 'Wǒ fāshāo le, bù néng lái shàngkè.', 'I’ve got a fever and can’t come to class.'),
      w('我会错过什么？', 'Wǒ huì cuòguò shénme?', 'What will I miss?'),
      w('作业是什么？什么时候交？', 'Zuòyè shì shénme? Shénme shíhou jiāo?', 'What’s the homework, and when is it due?'),
      w('我可以晚两天交吗？', 'Wǒ kěyǐ wǎn liǎng tiān jiāo ma?', 'Can I hand it in two days late?'),
      w('老师，我有一个问题想问您。', 'Lǎoshī, wǒ yǒu yí gè wèntí xiǎng wèn nín.', 'Teacher, I have a question for you.'),
      w('您什么时候有空？', 'Nín shénme shíhou yǒu kòng?', 'When are you free?'),
    ],
    b: [
      w('你哪天要请假？', 'Nǐ nǎ tiān yào qǐngjià?', 'Which day do you need off?'),
      w('怎么了？为什么请假？', 'Zěnme le? Wèishénme qǐngjià?', 'What’s wrong? Why do you need the time off?'),
      w('明天有听写，你回来以后补一下。', 'Míngtiān yǒu tīngxiě, nǐ huílai yǐhòu bǔ yíxià.', 'There’s a dictation tomorrow; make it up when you’re back.'),
      w('作业是这一课的练习。', 'Zuòyè shì zhè yí kè de liànxí.', 'The homework is this lesson’s exercises.'),
      w('你几点能回来？', 'Nǐ jǐ diǎn néng huílai?', 'What time can you be back?'),
      w('好好休息，早点儿好起来。', 'Hǎohǎo xiūxi, zǎo diǎnr hǎo qǐlai.', 'Rest well and get better soon.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('发烧请一天假', 'fāshāo qǐng yì tiān jià', 'A day off with a fever'),
      card: [
        l('🤒', '你发烧了。明天星期四，你想请一天假。', 'Nǐ fāshāo le. Míngtiān xīngqīsì, nǐ xiǎng qǐng yì tiān jià.', 'You’ve got a fever. Ask for tomorrow, Thursday, off.'),
        l('❓', '问明天会错过什么，作业是什么，什么时候交。', 'Wèn míngtiān huì cuòguò shénme, zuòyè shì shénme, shénme shíhou jiāo.', 'Ask what you’ll miss, what the homework is and when it’s due.'),
      ],
      console: [
        l('📅', '星期四上午：口语课，还有第六课的听写', 'Xīngqīsì shàngwǔ: kǒuyǔ kè, hái yǒu dì liù kè de tīngxiě', 'Thursday morning: speaking class and the Lesson 6 dictation'),
        l('📝', '作业：练习册第三十五页', 'Zuòyè: liànxícè dì sānshíwǔ yè', 'Homework: workbook page 35'),
        l('📮', '下星期一交', 'Xià xīngqīyī jiāo', 'Due next Monday'),
      ],
      fields: [
        choice('day', 'b', L_LEAVE_DAY, WEEKDAYS, 'thu'),
        choice('why', 'b', L_WHY_LEAVE, [
          o('fever', '发烧', 'fāshāo', 'A fever'),
          o('tooth', '牙疼', 'yá téng', 'Toothache'),
          o('visa', '去办签证', 'qù bàn qiānzhèng', 'A visa appointment'),
          o('family', '家里有事', 'jiā lǐ yǒu shì', 'Family matters'),
        ], 'fever'),
        multi('miss', 'a', w('明天会错过什么？', 'Míngtiān huì cuòguò shénme?', 'What will you miss?'), [
          o('speaking', '口语课', 'kǒuyǔ kè', 'Speaking class'),
          o('dictation', '听写', 'tīngxiě', 'A dictation'),
          o('exam', '考试', 'kǎoshì', 'An exam'),
          o('writing', '写作课', 'xiězuò kè', 'Writing class'),
          o('reading', '阅读课', 'yuèdú kè', 'Reading class'),
        ], ['speaking', 'dictation']),
        num('page', 'a', w('作业是第几页？', 'Zuòyè shì dì jǐ yè?', 'Which page is the homework?'), '35', w('页', 'yè', 'page')),
        choice('due', 'a', w('什么时候交？', 'Shénme shíhou jiāo?', 'When is it due?'), [
          o('next_mon', '下星期一', 'xià xīngqīyī', 'Next Monday'),
          o('fri', '这个星期五', 'zhège xīngqīwǔ', 'This Friday'),
          o('next_tue', '下星期二', "xià xīngqī'èr", 'Next Tuesday'),
          o('tomorrow', '明天', 'míngtiān', 'Tomorrow'),
        ], 'next_mon'),
      ],
    },
    {
      id: 'r2',
      title: w('期中考试那天', 'qīzhōng kǎoshì nà tiān', 'On the day of the midterm'),
      card: [
        l('🛂', '星期五上午你要去出入境管理局办签证。', 'Xīngqīwǔ shàngwǔ nǐ yào qù chūrùjìng guǎnlǐjú bàn qiānzhèng.', 'On Friday morning you have to go to the immigration office about your visa.'),
        l('⏰', '你会错过九点的课，十一点能回来。', 'Nǐ huì cuòguò jiǔ diǎn de kè, shíyī diǎn néng huílai.', 'You’ll miss the 9 o’clock class but can be back by 11.'),
        l('❓', '问那节课有什么安排，错过了怎么办。', 'Wèn nà jié kè yǒu shénme ānpái, cuòguò le zěnme bàn.', 'Ask what’s happening in that class, and what to do about missing it.'),
      ],
      console: [
        l('📝', '星期五九点是期中考试', 'Xīngqīwǔ jiǔ diǎn shì qīzhōng kǎoshì', 'Friday at 9 am is the midterm exam'),
        l('📅', '可以补考：下星期二下午两点', "Kěyǐ bǔkǎo: xià xīngqī'èr xiàwǔ liǎng diǎn", 'A make-up exam is possible: next Tuesday at 2 pm'),
        l('🏫', '补考在三〇五教室', 'Bǔkǎo zài sān líng wǔ jiàoshì', 'The make-up is in room 305'),
      ],
      fields: [
        choice('day', 'b', L_LEAVE_DAY, WEEKDAYS, 'fri'),
        time('back', 'b', w('你几点能回来？', 'Nǐ jǐ diǎn néng huílai?', 'What time can he be back?'), '11:00'),
        choice('what', 'a', w('那节课有什么？', 'Nà jié kè yǒu shénme?', 'What’s in that class?'), [
          o('midterm', '期中考试', 'qīzhōng kǎoshì', 'The midterm exam'),
          o('dictation', '听写', 'tīngxiě', 'A dictation'),
          o('film', '看电影', 'kàn diànyǐng', 'Watching a film'),
          o('review', '复习', 'fùxí', 'Revision'),
        ], 'midterm'),
        choice('makeup_day', 'a', w('哪天补考？', 'Nǎ tiān bǔkǎo?', 'Which day is the make-up exam?'), WEEKDAYS, 'tue'),
        time('makeup_time', 'a', w('补考几点？', 'Bǔkǎo jǐ diǎn?', 'What time is the make-up exam?'), '14:00'),
      ],
    },
    {
      id: 'r3',
      title: w('作文晚交', 'zuòwén wǎn jiāo', 'A late essay'),
      card: [
        l('🤧', '你上个星期病了，作文还没写完。', 'Nǐ shàng gè xīngqī bìng le, zuòwén hái méi xiěwán.', 'You were ill last week and haven’t finished your essay.'),
        l('📅', '请老师让你星期五再交。', 'Qǐng lǎoshī ràng nǐ xīngqīwǔ zài jiāo.', 'Ask if you can hand it in on Friday instead.'),
        l('❓', '再问一下作文要写多少字，怎么交。', 'Zài wèn yíxià zuòwén yào xiě duōshao zì, zěnme jiāo.', 'Check how many characters it has to be and how to hand it in.'),
      ],
      console: [
        l('📝', '作文题目：我的周末，要写八百字', 'Zuòwén tímù: wǒ de zhōumò, yào xiě bābǎi zì', 'Essay title: My Weekend, 800 characters'),
        l('📅', '本来星期一交。最晚只能星期三交，星期四要讲评', 'Běnlái xīngqīyī jiāo. Zuì wǎn zhǐ néng xīngqīsān jiāo, xīngqīsì yào jiǎngpíng', 'It was due on Monday. Wednesday at the latest: the essays are discussed in class on Thursday'),
        l('📧', '发邮件给我，不用打印', 'Fā yóujiàn gěi wǒ, búyòng dǎyìn', 'Email it to me: no need to print it'),
      ],
      fields: [
        choice('why', 'b', w('为什么没写完？', 'Wèishénme méi xiěwán?', 'Why isn’t it finished?'), [
          o('ill', '生病了', 'shēngbìng le', 'He was ill'),
          o('travel', '去旅行了', 'qù lǚxíng le', 'He was travelling'),
          o('work', '工作太忙', 'gōngzuò tài máng', 'Too busy at work'),
          o('forgot', '忘了', 'wàng le', 'He forgot'),
        ], 'ill'),
        choice('asked', 'b', w('他想哪天交？', 'Tā xiǎng nǎ tiān jiāo?', 'Which day does he ask for?'), WEEKDAYS, 'fri'),
        num('chars', 'a', w('要写多少字？', 'Yào xiě duōshao zì?', 'How many characters?'), '800', w('字', 'zì', 'characters')),
        choice('deadline', 'a', w('最晚哪天交？', 'Zuì wǎn nǎ tiān jiāo?', 'What’s the latest day to hand it in?'), WEEKDAYS, 'wed'),
        choice('how', 'a', w('怎么交？', 'Zěnme jiāo?', 'How do you hand it in?'), [
          o('email', '发邮件', 'fā yóujiàn', 'By email'),
          o('print', '打印出来交给老师', 'dǎyìn chūlái jiāo gěi lǎoshī', 'Printed, to the teacher'),
          o('office', '放在办公室', 'fàng zài bàngōngshì', 'Left in the office'),
          o('handwritten', '手写', 'shǒuxiě', 'Handwritten'),
        ], 'email'),
      ],
    },
    {
      id: 'r4',
      title: w('问语法问题', 'wèn yǔfǎ wèntí', 'A grammar question'),
      card: [
        l('🤯', '你不太懂“把”字句，想找老师问问。', 'Nǐ bú tài dǒng “bǎ” zìjù, xiǎng zhǎo lǎoshī wènwen.', 'You don’t really understand bǎ sentences and want to ask the teacher.'),
        l('📅', '你星期二下午三点以后有空。', "Nǐ xīngqī'èr xiàwǔ sān diǎn yǐhòu yǒu kòng.", 'You’re free on Tuesday after 3 pm.'),
        l('❓', '问老师什么时候、在哪儿可以去找她，先看什么。', 'Wèn lǎoshī shénme shíhou, zài nǎr kěyǐ qù zhǎo tā, xiān kàn shénme.', 'Ask when and where you can go and see her, and what to read first.'),
      ],
      console: [
        l('🕓', '答疑时间：星期二下午四点到五点，星期四中午', "Dáyí shíjiān: xīngqī'èr xiàwǔ sì diǎn dào wǔ diǎn, xīngqīsì zhōngwǔ", 'Office hours: Tuesday 4 to 5 pm, Thursday at noon'),
        l('🚪', '在三〇八办公室', 'Zài sān líng bā bàngōngshì', 'In office 308'),
        l('📖', '可以先看看课本第八课', 'Kěyǐ xiān kànkan kèběn dì bā kè', 'He could read Lesson 8 in the textbook first'),
      ],
      fields: [
        choice('topic', 'b', w('你想问什么？', 'Nǐ xiǎng wèn shénme?', 'What’s his question about?'), [
          o('ba', '把字句', 'bǎ zìjù', 'bǎ sentences'),
          o('le', '了的用法', 'le de yòngfǎ', 'How to use le'),
          o('complement', '补语', 'bǔyǔ', 'Complements'),
          o('tones', '声调', 'shēngdiào', 'Tones'),
        ], 'ba'),
        choice('free_day', 'b', w('你哪天有空？', 'Nǐ nǎ tiān yǒu kòng?', 'Which day is he free?'), WEEKDAYS, 'tue'),
        time('time', 'a', w('几点去找老师？', 'Jǐ diǎn qù zhǎo lǎoshī?', 'What time can you go and see her?'), '16:00'),
        num('office', 'a', w('在几号办公室？', 'Zài jǐ hào bàngōngshì?', 'Which office number?'), '308'),
        num('lesson', 'a', w('先看第几课？', 'Xiān kàn dì jǐ kè?', 'Which lesson should you read first?'), '8'),
      ],
    },
    {
      id: 'r5',
      title: w('请三天假', 'qǐng sān tiān jià', 'Three days off'),
      card: [
        l('🧳', '下个星期你爸爸妈妈从国外来看你。', 'Xià gè xīngqī nǐ bàba māma cóng guówài lái kàn nǐ.', 'Your parents are coming from abroad to visit you next week.'),
        l('📅', '你想请三天假：星期一到星期三。', 'Nǐ xiǎng qǐng sān tiān jià: xīngqīyī dào xīngqīsān.', 'Ask for three days off: Monday to Wednesday.'),
        l('❓', '问要办什么手续，去哪儿办，会错过什么。', 'Wèn yào bàn shénme shǒuxù, qù nǎr bàn, huì cuòguò shénme.', 'Ask what you need to do to arrange it, where, and what you’ll miss.'),
      ],
      console: [
        l('📝', '请两天以上的假要写请假条', 'Qǐng liǎng tiān yǐshàng de jià yào xiě qǐngjiàtiáo', 'Two days or more off: write a leave request note'),
        l('📌', '请假条要班主任签字，交到教务处', 'Qǐngjiàtiáo yào bānzhǔrèn qiānzì, jiāo dào jiàowùchù', 'The head teacher signs it; it goes to the academic office'),
        l('🚪', '教务处在二〇五', 'Jiàowùchù zài èr líng wǔ', 'The academic office is room 205'),
        l('📚', '星期三有小测验，回来以后补', 'Xīngqīsān yǒu xiǎo cèyàn, huílai yǐhòu bǔ', 'There’s a quiz on Wednesday: make it up when back'),
      ],
      fields: [
        num('days', 'b', w('你要请几天假？', 'Nǐ yào qǐng jǐ tiān jià?', 'How many days off does he want?'), '3', DAYS),
        choice('why', 'b', L_WHY_LEAVE, [
          o('parents', '父母来看他', 'fùmǔ lái kàn tā', 'His parents are visiting'),
          o('ill', '生病', 'shēngbìng', 'Illness'),
          o('visa', '办签证', 'bàn qiānzhèng', 'A visa appointment'),
          o('trip', '去旅行', 'qù lǚxíng', 'A trip'),
        ], 'parents'),
        choice('todo', 'a', w('要办什么手续？', 'Yào bàn shénme shǒuxù?', 'What do you have to do?'), [
          o('note', '写请假条', 'xiě qǐngjiàtiáo', 'Write a leave request note'),
          o('phone', '给老师打电话', 'gěi lǎoshī dǎ diànhuà', 'Phone the teacher'),
          o('email', '发邮件', 'fā yóujiàn', 'Send an email'),
          o('nothing', '不用办手续', 'búyòng bàn shǒuxù', 'Nothing'),
        ], 'note'),
        num('room', 'a', w('教务处在几号房间？', 'Jiàowùchù zài jǐ hào fángjiān?', 'Which room is the academic office?'), '205'),
        choice('miss', 'a', w('会错过什么？', 'Huì cuòguò shénme?', 'What will you miss?'), [
          o('quiz', '小测验', 'xiǎo cèyàn', 'A quiz'),
          o('midterm', '期中考试', 'qīzhōng kǎoshì', 'The midterm exam'),
          o('museum', '参观博物馆', 'cānguān bówùguǎn', 'A museum visit'),
          o('class_meeting', '班会', 'bānhuì', 'A class meeting'),
        ], 'quiz'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🎭 选课和参加社团 · courses & clubs

const INTERESTS = [
  o('calligraphy', '书法', 'shūfǎ', 'Calligraphy'),
  o('painting', '国画', 'guóhuà', 'Chinese painting'),
  o('taichi', '太极拳', 'tàijíquán', 'Tai chi'),
  o('erhu', '二胡', 'èrhú', 'Erhu'),
  o('photography', '摄影', 'shèyǐng', 'Photography'),
];
const L_INTEREST = w('你对什么感兴趣？', 'Nǐ duì shénme gǎn xìngqù?', 'What is he interested in?');
const L_FEE = w('会费多少？', 'Huìfèi duōshao?', 'How much is the fee?');

const CLUBS: ScenarioSpec = {
  id: 'sc-clubs',
  kind: 'scenario',
  title: 'Courses and clubs',
  title_zh: '选课和参加社团',
  level: 'intermediate',
  topic: 'Choosing courses and joining university clubs',
  summary: 'One is a new student choosing a course or a club, the other is a senior student who knows when, where and how much.',
  role_names: { a: 'New student', b: 'Senior student' },
  tutor_role: 'b',
  emoji: '🎭',
  category: 'school_work',
  roles: { a: w('新生', 'xīnshēng', 'New student'), b: w('学姐', 'xuéjiě', 'Senior student') },
  setup: {
    a: w('你是大学新生，想选课或者参加一个社团。', 'Nǐ shì dàxué xīnshēng, xiǎng xuǎn kè huòzhě cānjiā yí gè shètuán.', 'You’re a new university student choosing a course or a club.'),
    b: w('你是高年级的学姐，在社团招新的摊位帮忙。', 'Nǐ shì gāo niánjí de xuéjiě, zài shètuán zhāoxīn de tānwèi bāngmáng.', 'You’re a senior student helping at the club fair.'),
  },
  phrases: {
    a: [
      w('你参加了什么社团？', 'Nǐ cānjiā le shénme shètuán?', 'Which clubs have you joined?'),
      w('我对书法很感兴趣。', 'Wǒ duì shūfǎ hěn gǎn xìngqù.', 'I’m really interested in calligraphy.'),
      w('你们什么时候活动？', 'Nǐmen shénme shíhou huódòng?', 'When do you meet?'),
      w('在哪儿活动？', 'Zài nǎr huódòng?', 'Where do you meet?'),
      w('要交会费吗？', 'Yào jiāo huìfèi ma?', 'Is there a membership fee?'),
      w('我以前没学过，可以参加吗？', 'Wǒ yǐqián méi xué guo, kěyǐ cānjiā ma?', 'I’ve never done it before. Can I join?'),
      w('这门课有几个学分？', 'Zhè mén kè yǒu jǐ gè xuéfēn?', 'How many credits is this course?'),
    ],
    b: [
      w('你对什么感兴趣？', 'Nǐ duì shénme gǎn xìngqù?', 'What are you interested in?'),
      w('你以前学过吗？', 'Nǐ yǐqián xué guo ma?', 'Have you done it before?'),
      w('零基础也没关系。', 'Líng jīchǔ yě méi guānxi.', 'It doesn’t matter if you’re a complete beginner.'),
      w('我们每个星期活动一次。', 'Wǒmen měi gè xīngqī huódòng yí cì.', 'We meet once a week.'),
      w('会费一个学期交一次。', 'Huìfèi yí gè xuéqī jiāo yí cì.', 'The fee is paid once a term.'),
      w('你先在这儿填个表吧。', 'Nǐ xiān zài zhèr tián gè biǎo ba.', 'Fill in this form here first.'),
      w('你还差几个学分？', 'Nǐ hái chà jǐ gè xuéfēn?', 'How many more credits do you need?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('书法社', 'shūfǎ shè', 'The calligraphy club'),
      card: [
        l('📜', '你对书法很感兴趣，但是从来没写过毛笔字。', 'Nǐ duì shūfǎ hěn gǎn xìngqù, dànshì cónglái méi xiě guo máobǐzì.', 'You’re keen on calligraphy but have never used a brush.'),
        l('📅', '你工作日晚上都有空，星期三除外。', 'Nǐ gōngzuòrì wǎnshang dōu yǒu kòng, xīngqīsān chúwài.', 'You’re free every weekday evening except Wednesday.'),
        l('❓', '问什么时候活动，会费多少，笔和纸要不要自己买。', 'Wèn shénme shíhou huódòng, huìfèi duōshao, bǐ hé zhǐ yào bu yào zìjǐ mǎi.', 'Ask when they meet, the fee, and whether you buy your own brush and paper.'),
      ],
      console: [
        l('📜', '书法社：每个星期四晚上七点', 'Shūfǎ shè: měi gè xīngqīsì wǎnshang qī diǎn', 'Calligraphy club: every Thursday at 7 pm'),
        l('🏫', '在图书馆三楼的活动室', 'Zài túshūguǎn sān lóu de huódòngshì', 'In the activity room on the library’s third floor'),
        l('💰', '会费一个学期六十块', 'Huìfèi yí gè xuéqī liùshí kuài', 'Fee: ¥60 a term'),
        l('🖌', '笔墨纸都是社团的，不用自己买', 'Bǐ mò zhǐ dōu shì shètuán de, búyòng zìjǐ mǎi', 'Brushes, ink and paper are provided'),
      ],
      fields: [
        choice('interest', 'b', L_INTEREST, INTERESTS, 'calligraphy'),
        choice('experience', 'b', w('你以前学过吗？', 'Nǐ yǐqián xué guo ma?', 'Has he done it before?'), [
          o('never', '没学过', 'méi xué guo', 'Never'),
          o('little', '学过一点儿', 'xué guo yìdiǎnr', 'A little'),
          o('years', '学过好几年', 'xué guo hǎo jǐ nián', 'For years'),
        ], 'never'),
        choice('day', 'a', w('星期几活动？', 'Xīngqī jǐ huódòng?', 'Which day do they meet?'), WEEKDAYS, 'thu'),
        time('time', 'a', w('几点活动？', 'Jǐ diǎn huódòng?', 'What time?'), '19:00'),
        num('fee', 'a', L_FEE, '60', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('篮球社满了', 'lánqiú shè mǎn le', 'The basketball club is full'),
      card: [
        l('🏀', '你想参加篮球社。你打了五年篮球。', 'Nǐ xiǎng cānjiā lánqiú shè. Nǐ dǎ le wǔ nián lánqiú.', 'You want to join the basketball club. You’ve played for five years.'),
        l('❓', '问怎么参加，什么时候，在哪儿。', 'Wèn zěnme cānjiā, shénme shíhou, zài nǎr.', 'Ask how to join, when and where.'),
      ],
      console: [
        l('🚫', '篮球社人满了，不能直接报名', 'Lánqiú shè rén mǎn le, bù néng zhíjiē bàomíng', 'The basketball club is full: no direct sign-up'),
        l('🏀', '有经验的可以参加选拔：这个星期六上午十点', 'Yǒu jīngyàn de kěyǐ cānjiā xuǎnbá: zhège xīngqīliù shàngwǔ shí diǎn', 'Experienced players can try out: this Saturday at 10 am'),
        l('🏟', '在体育馆二号场', 'Zài tǐyùguǎn èr hào chǎng', 'In the sports hall, court 2'),
        l('👟', '要穿球鞋，自己带水', 'Yào chuān qiúxié, zìjǐ dài shuǐ', 'Wear sports shoes and bring water'),
      ],
      fields: [
        choice('club', 'b', w('你想参加什么社团？', 'Nǐ xiǎng cānjiā shénme shètuán?', 'Which club does he want?'), [
          o('basketball', '篮球社', 'lánqiú shè', 'Basketball'),
          o('football', '足球社', 'zúqiú shè', 'Football'),
          o('volleyball', '排球社', 'páiqiú shè', 'Volleyball'),
          o('badminton', '羽毛球社', 'yǔmáoqiú shè', 'Badminton'),
        ], 'basketball'),
        num('years', 'b', w('你打了几年？', 'Nǐ dǎ le jǐ nián?', 'How many years has he played?'), '5', YEARS),
        choice('how', 'a', w('怎么才能参加？', 'Zěnme cái néng cānjiā?', 'How can you join?'), [
          o('tryout', '参加选拔', 'cānjiā xuǎnbá', 'Go to a try-out'),
          o('form', '填表就行', 'tián biǎo jiù xíng', 'Just fill in a form'),
          o('next_term', '下个学期再报名', 'xià gè xuéqī zài bàomíng', 'Sign up next term'),
          o('pay', '交会费就行', 'jiāo huìfèi jiù xíng', 'Just pay the fee'),
        ], 'tryout'),
        choice('day', 'a', w('哪天？', 'Nǎ tiān?', 'Which day?'), [THU, FRI, SAT, SUN], 'sat'),
        time('time', 'a', w('几点？', 'Jǐ diǎn?', 'What time?'), '10:00'),
      ],
    },
    {
      id: 'r3',
      title: w('选一门课', 'xuǎn yì mén kè', 'Picking a course'),
      card: [
        l('🎓', '这个学期你还差两个学分。', 'Zhège xuéqī nǐ hái chà liǎng gè xuéfēn.', 'You still need two credits this term.'),
        l('📖', '你想选中国文化或者历史方面的课。', 'Nǐ xiǎng xuǎn Zhōngguó wénhuà huòzhě lìshǐ fāngmiàn de kè.', 'You want a course on Chinese culture or history.'),
        l('🌅', '你上午要上汉语课，所以只能选下午或者晚上的课。', 'Nǐ shàngwǔ yào shàng Hànyǔ kè, suǒyǐ zhǐ néng xuǎn xiàwǔ huòzhě wǎnshang de kè.', 'You have Chinese classes in the mornings, so it must be an afternoon or evening course.'),
      ],
      console: [
        l('📚', '中国历史：两个学分，星期一上午九点', 'Zhōngguó lìshǐ: liǎng gè xuéfēn, xīngqīyī shàngwǔ jiǔ diǎn', 'Chinese History: 2 credits, Monday 9 am'),
        l('🏮', '中国文化：两个学分，星期三下午两点', 'Zhōngguó wénhuà: liǎng gè xuéfēn, xīngqīsān xiàwǔ liǎng diǎn', 'Chinese Culture: 2 credits, Wednesday 2 pm'),
        l('🎬', '中国电影：一个学分，星期五晚上七点', 'Zhōngguó diànyǐng: yí gè xuéfēn, xīngqīwǔ wǎnshang qī diǎn', 'Chinese Film: 1 credit, Friday 7 pm'),
        l('🏫', '文化课在教学楼二〇一', 'Wénhuà kè zài jiàoxuélóu èr líng yī', 'The culture course is in room 201 of the teaching building'),
      ],
      fields: [
        choice('subject', 'b', w('你想学哪方面的？', 'Nǐ xiǎng xué nǎ fāngmiàn de?', 'What subject does he want?'), [
          o('culture_history', '中国文化或者历史', 'Zhōngguó wénhuà huòzhě lìshǐ', 'Chinese culture or history'),
          o('literature', '中国文学', 'Zhōngguó wénxué', 'Chinese literature'),
          o('economy', '中国经济', 'Zhōngguó jīngjì', 'The Chinese economy'),
          o('art', '中国艺术', 'Zhōngguó yìshù', 'Chinese art'),
        ], 'culture_history'),
        choice('when', 'b', w('你什么时候能上课？', 'Nǐ shénme shíhou néng shàngkè?', 'When can he take classes?'), [
          o('pm_eve', '下午或者晚上', 'xiàwǔ huòzhě wǎnshang', 'Afternoons or evenings'),
          o('am', '只有上午', 'zhǐyǒu shàngwǔ', 'Mornings only'),
          o('weekend', '只有周末', 'zhǐyǒu zhōumò', 'Weekends only'),
          o('any', '什么时候都行', 'shénme shíhou dōu xíng', 'Any time'),
        ], 'pm_eve'),
        choice('course', 'a', w('选哪门课？', 'Xuǎn nǎ mén kè?', 'Which course?'), [
          o('history', '中国历史', 'Zhōngguó lìshǐ', 'Chinese History'),
          o('culture', '中国文化', 'Zhōngguó wénhuà', 'Chinese Culture'),
          o('film', '中国电影', 'Zhōngguó diànyǐng', 'Chinese Film'),
          o('calligraphy', '书法', 'shūfǎ', 'Calligraphy'),
        ], 'culture'),
        time('time', 'a', w('几点上课？', 'Jǐ diǎn shàngkè?', 'What time is the class?'), '14:00'),
        num('room', 'a', w('在几号教室？', 'Zài jǐ hào jiàoshì?', 'Which room?'), '201'),
      ],
    },
    {
      id: 'r4',
      title: w('摄影社', 'shèyǐng shè', 'The photography club'),
      card: [
        l('📷', '你很喜欢拍照，有自己的相机。', 'Nǐ hěn xǐhuan pāizhào, yǒu zìjǐ de xiàngjī.', 'You love taking photos and have your own camera.'),
        l('❓', '问摄影社多久出去拍一次，下次去哪儿，会费多少。', 'Wèn shèyǐng shè duōjiǔ chūqù pāi yí cì, xià cì qù nǎr, huìfèi duōshao.', 'Ask how often the club goes out shooting, where they’re going next, and the fee.'),
      ],
      console: [
        l('📷', '摄影社每两个星期出去拍一次', 'Shèyǐng shè měi liǎng gè xīngqī chūqù pāi yí cì', 'The photography club goes out every two weeks'),
        l('🌳', '下次活动：这个星期天早上去人民公园拍日出', 'Xià cì huódòng: zhège xīngqītiān zǎoshang qù Rénmín Gōngyuán pāi rìchū', 'Next outing: this Sunday morning, the sunrise at People’s Park'),
        l('💰', '会费一个学期八十块', 'Huìfèi yí gè xuéqī bāshí kuài', 'Fee: ¥80 a term'),
        l('📸', '没有相机的可以借社团的', 'Méiyǒu xiàngjī de kěyǐ jiè shètuán de', 'Members without a camera can borrow one'),
      ],
      fields: [
        choice('interest', 'b', L_INTEREST, INTERESTS, 'photography'),
        choice('camera', 'b', w('你有相机吗？', 'Nǐ yǒu xiàngjī ma?', 'Does he have a camera?'), [
          o('own', '有自己的相机', 'yǒu zìjǐ de xiàngjī', 'Yes, his own'),
          o('phone', '只有手机', 'zhǐyǒu shǒujī', 'Only a phone'),
          o('borrow', '想借一个', 'xiǎng jiè yí gè', 'He wants to borrow one'),
        ], 'own'),
        choice('often', 'a', w('多久出去拍一次？', 'Duōjiǔ chūqù pāi yí cì?', 'How often do they go out?'), [
          o('week', '每个星期', 'měi gè xīngqī', 'Every week'),
          o('two_weeks', '每两个星期', 'měi liǎng gè xīngqī', 'Every two weeks'),
          o('month', '每个月', 'měi gè yuè', 'Every month'),
          o('term', '一个学期一次', 'yí gè xuéqī yí cì', 'Once a term'),
        ], 'two_weeks'),
        choice('where', 'a', w('下次去哪儿？', 'Xià cì qù nǎr?', 'Where are they going next?'), [
          o('park', '人民公园', 'Rénmín Gōngyuán', 'People’s Park'),
          o('river', '江边', 'jiāngbiān', 'The riverside'),
          o('oldstreet', '老街', 'lǎo jiē', 'The Old Street'),
          o('campus', '学校里', 'xuéxiào lǐ', 'On campus'),
        ], 'park'),
        num('fee', 'a', L_FEE, '80', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('语言交换', 'yǔyán jiāohuàn', 'Language exchange'),
      card: [
        l('💬', '你想多跟中国同学练习口语。你学了两年汉语。', 'Nǐ xiǎng duō gēn Zhōngguó tóngxué liànxí kǒuyǔ. Nǐ xué le liǎng nián Hànyǔ.', 'You want more speaking practice with Chinese students. You’ve studied Chinese for two years.'),
        l('🔤', '你可以帮他们练习英语。', 'Nǐ kěyǐ bāng tāmen liànxí Yīngyǔ.', 'You can help them practise English in return.'),
        l('❓', '问语言交换哪几天、几点、在哪儿，要不要钱。', 'Wèn yǔyán jiāohuàn nǎ jǐ tiān, jǐ diǎn, zài nǎr, yào bu yào qián.', 'Ask which days, what time and where the language exchange is, and if it costs anything.'),
      ],
      console: [
        l('💬', '语言交换社：每个星期二和星期五中午十二点', "Yǔyán jiāohuàn shè: měi gè xīngqī'èr hé xīngqīwǔ zhōngwǔ shí'èr diǎn", 'Language exchange club: every Tuesday and Friday at 12 noon'),
        l('☕', '在第二食堂楼上的咖啡厅', 'Zài dì èr shítáng lóu shàng de kāfēitīng', 'In the café above Canteen 2'),
        l('🆓', '不要钱，扫码进群就行', 'Bú yào qián, sǎo mǎ jìn qún jiù xíng', 'Free: just scan the code to join the group'),
        l('🌍', '现在最缺会说英语和法语的同学', 'Xiànzài zuì quē huì shuō Yīngyǔ hé Fǎyǔ de tóngxué', 'Most needed right now: English and French speakers'),
      ],
      fields: [
        choice('language', 'b', w('你可以帮大家练习什么语言？', 'Nǐ kěyǐ bāng dàjiā liànxí shénme yǔyán?', 'Which language can he help with?'), [
          o('en', '英语', 'Yīngyǔ', 'English'),
          o('fr', '法语', 'Fǎyǔ', 'French'),
          o('de', '德语', 'Déyǔ', 'German'),
          o('es', '西班牙语', 'Xībānyáyǔ', 'Spanish'),
        ], 'en'),
        num('years', 'b', w('你学了几年汉语？', 'Nǐ xué le jǐ nián Hànyǔ?', 'How long has he studied Chinese?'), '2', YEARS),
        multi('days', 'a', w('哪几天？', 'Nǎ jǐ tiān?', 'Which days?'), WEEKDAYS, ['tue', 'fri']),
        time('time', 'a', w('几点？', 'Jǐ diǎn?', 'What time?'), '12:00'),
        num('fee', 'a', w('要交多少钱？', 'Yào jiāo duōshao qián?', 'How much does it cost?'), '0', YUAN),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 💼 面试 · job interview

const L_YEARS = w('你做了几年？', 'Nǐ zuò le jǐ nián?', 'How many years’ experience does he have?');
const L_START = w('你什么时候可以开始上班？', 'Nǐ shénme shíhou kěyǐ kāishǐ shàngbān?', 'When can he start?');
const L_EXPECT = w('你希望月薪多少？', 'Nǐ xīwàng yuèxīn duōshao?', 'What monthly salary does he expect?');
const L_RANGE = w('月薪是多少？', 'Yuèxīn shì duōshao?', 'What’s the monthly salary?');
const L_NEXT = w('下一步是什么？', 'Xià yí bù shì shénme?', 'What’s the next step?');
const STARTS = [
  o('next_1st', '下个月一号', 'xià gè yuè yī hào', 'The 1st of next month'),
  o('now', '马上', 'mǎshàng', 'Straight away'),
  o('next_mon', '下个星期一', 'xià gè xīngqīyī', 'Next Monday'),
  o('two_weeks', '两个星期以后', 'liǎng gè xīngqī yǐhòu', 'In two weeks'),
  o('one_month', '一个月以后', 'yí gè yuè yǐhòu', 'In a month'),
];
const RANGES = [
  o('r10_12', '一万到一万二', 'yíwàn dào yíwàn èr', '¥10,000 to ¥12,000'),
  o('r12_15', '一万二到一万五', 'yíwàn èr dào yíwàn wǔ', '¥12,000 to ¥15,000'),
  o('r15_18', '一万五到一万八', 'yíwàn wǔ dào yíwàn bā', '¥15,000 to ¥18,000'),
  o('r15_20', '一万五到两万', 'yíwàn wǔ dào liǎngwàn', '¥15,000 to ¥20,000'),
  o('r18_20', '一万八到两万', 'yíwàn bā dào liǎngwàn', '¥18,000 to ¥20,000'),
];
const NEXT_STEPS = [
  o('second', '跟经理第二次面试', 'gēn jīnglǐ dì èr cì miànshì', 'A second interview with the manager'),
  o('test', '笔试', 'bǐshì', 'A written test'),
  o('email', '等邮件通知结果', 'děng yóujiàn tōngzhī jiéguǒ', 'Wait for the result by email'),
  o('trial', '试讲', 'shìjiǎng', 'Give a trial lesson'),
  o('portfolio', '发作品集', 'fā zuòpǐnjí', 'Send a portfolio'),
  o('report', '带学生证和简历来报到', 'dài xuéshengzhèng hé jiǎnlì lái bàodào', 'Come in with a student card and CV'),
];

const INTERVIEW: ScenarioSpec = {
  id: 'sc-job-interview',
  kind: 'scenario',
  title: 'A job interview',
  title_zh: '面试',
  level: 'intermediate',
  topic: 'Job interviews',
  summary: 'A real two-way interview: the candidate talks about his experience and asks about the job, the interviewer notes his answers and explains the hours, the pay and the next step.',
  role_names: { a: 'Candidate', b: 'Interviewer' },
  tutor_role: 'b',
  emoji: '💼',
  category: 'school_work',
  roles: { a: w('应聘者', 'yìngpìnzhě', 'Candidate'), b: w('面试官', 'miànshìguān', 'Interviewer') },
  setup: {
    a: w('你来面试一份工作。介绍你自己，也问清楚工作的情况。', 'Nǐ lái miànshì yí fèn gōngzuò. Jièshào nǐ zìjǐ, yě wèn qīngchu gōngzuò de qíngkuàng.', 'You’re at a job interview. Talk about yourself, and find out about the job.'),
    b: w('你是面试官。记下应聘者的情况，也回答他的问题。', 'Nǐ shì miànshìguān. Jìxià yìngpìnzhě de qíngkuàng, yě huídá tā de wèntí.', 'You’re the interviewer. Note down the candidate’s details and answer his questions.'),
  },
  phrases: {
    a: [
      w('我以前在一家贸易公司工作过。', 'Wǒ yǐqián zài yì jiā màoyì gōngsī gōngzuò guo.', 'I used to work at a trading company.'),
      w('我在那儿做了三年。', 'Wǒ zài nàr zuò le sān nián.', 'I worked there for three years.'),
      w('我下个月一号就可以上班。', 'Wǒ xià gè yuè yī hào jiù kěyǐ shàngbān.', 'I can start on the 1st of next month.'),
      w('我希望月薪一万五左右。', 'Wǒ xīwàng yuèxīn yíwàn wǔ zuǒyòu.', 'I’m hoping for around ¥15,000 a month.'),
      w('请问每天几点上班，几点下班？', 'Qǐngwèn měi tiān jǐ diǎn shàngbān, jǐ diǎn xiàbān?', 'What are the working hours?'),
      w('这个职位的工资是多少？', 'Zhège zhíwèi de gōngzī shì duōshao?', 'What’s the salary for this job?'),
      w('下一步是什么？', 'Xià yí bù shì shénme?', 'What’s the next step?'),
      w('需要经常加班吗？', 'Xūyào jīngcháng jiābān ma?', 'Is there a lot of overtime?'),
    ],
    b: [
      w('请先简单介绍一下你自己。', 'Qǐng xiān jiǎndān jièshào yíxià nǐ zìjǐ.', 'Please briefly introduce yourself first.'),
      w('你以前做过什么工作？', 'Nǐ yǐqián zuò guo shénme gōngzuò?', 'What work have you done before?'),
      w('你做了几年？', 'Nǐ zuò le jǐ nián?', 'How many years did you do it?'),
      w('你什么时候可以开始上班？', 'Nǐ shénme shíhou kěyǐ kāishǐ shàngbān?', 'When could you start?'),
      w('你期望的工资是多少？', 'Nǐ qīwàng de gōngzī shì duōshao?', 'What salary are you expecting?'),
      w('工资要看你的经验。', 'Gōngzī yào kàn nǐ de jīngyàn.', 'The salary depends on your experience.'),
      w('你还有什么问题吗？', 'Nǐ hái yǒu shénme wèntí ma?', 'Do you have any questions?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('市场助理', 'shìchǎng zhùlǐ', 'Marketing assistant'),
      card: [
        l('🏢', '你以前在一家贸易公司做市场工作，做了三年。', 'Nǐ yǐqián zài yì jiā màoyì gōngsī zuò shìchǎng gōngzuò, zuò le sān nián.', 'You worked in marketing at a trading company for three years.'),
        l('📅', '你下个月一号可以开始上班。', 'Nǐ xià gè yuè yī hào kěyǐ kāishǐ shàngbān.', 'You can start on the 1st of next month.'),
        l('💰', '你希望月薪一万六。', 'Nǐ xīwàng yuèxīn yíwàn liù.', 'You’re hoping for ¥16,000 a month.'),
        l('❓', '问上班时间、工资和下一步。', 'Wèn shàngbān shíjiān, gōngzī hé xià yí bù.', 'Ask about the hours, the salary and the next step.'),
      ],
      console: [
        l('💼', '职位：市场助理', 'Zhíwèi: shìchǎng zhùlǐ', 'Job: marketing assistant'),
        l('⏰', '上班时间：早上九点到下午六点，周末休息', 'Shàngbān shíjiān: zǎoshang jiǔ diǎn dào xiàwǔ liù diǎn, zhōumò xiūxi', 'Hours: 9 am to 6 pm, weekends off'),
        l('💰', '月薪：一万二到一万五', 'Yuèxīn: yíwàn èr dào yíwàn wǔ', 'Salary: ¥12,000 to ¥15,000 a month'),
        l('👔', '下一步：下星期二跟部门经理第二次面试', "Xià yí bù: xià xīngqī'èr gēn bùmén jīnglǐ dì èr cì miànshì", 'Next step: a second interview with the department manager next Tuesday'),
      ],
      fields: [
        num('years', 'b', L_YEARS, '3', YEARS),
        choice('start', 'b', L_START, STARTS, 'next_1st'),
        num('expect', 'b', L_EXPECT, '16000', YUAN),
        choice('range', 'a', L_RANGE, RANGES, 'r12_15'),
        choice('next', 'a', L_NEXT, NEXT_STEPS, 'second'),
      ],
    },
    {
      id: 'r2',
      title: w('兼职英语老师', 'jiānzhí Yīngyǔ lǎoshī', 'Part-time English teacher'),
      card: [
        l('🏫', '你以前在一家语言学校教英语，教了两年。', 'Nǐ yǐqián zài yì jiā yǔyán xuéxiào jiāo Yīngyǔ, jiāo le liǎng nián.', 'You taught English at a language school for two years.'),
        l('📅', '你两个星期以后可以开始。', 'Nǐ liǎng gè xīngqī yǐhòu kěyǐ kāishǐ.', 'You can start in two weeks.'),
        l('💰', '你希望一节课两百块。', 'Nǐ xīwàng yì jié kè liǎngbǎi kuài.', 'You’re hoping for ¥200 a lesson.'),
        l('❓', '问一个星期有几节课，一节课多少钱，下一步做什么。', 'Wèn yí gè xīngqī yǒu jǐ jié kè, yì jié kè duōshao qián, xià yí bù zuò shénme.', 'Ask how many lessons a week, the pay per lesson and the next step.'),
      ],
      console: [
        l('💼', '职位：兼职英语老师，教小学生', 'Zhíwèi: jiānzhí Yīngyǔ lǎoshī, jiāo xiǎoxuéshēng', 'Job: part-time English teacher for primary school children'),
        l('📅', '每个星期二十节课，主要在周末', 'Měi gè xīngqī èrshí jié kè, zhǔyào zài zhōumò', '20 lessons a week, mostly at weekends'),
        l('💰', '一节课一百八到两百二', 'Yì jié kè yìbǎi bā dào liǎngbǎi èr', '¥180 to ¥220 a lesson'),
        l('🎤', '下一步：明天上午来试讲二十分钟', 'Xià yí bù: míngtiān shàngwǔ lái shìjiǎng èrshí fēnzhōng', 'Next step: a 20-minute trial lesson tomorrow morning'),
      ],
      fields: [
        num('years', 'b', L_YEARS, '2', YEARS),
        choice('start', 'b', L_START, STARTS, 'two_weeks'),
        num('expect', 'b', w('你希望一节课多少钱？', 'Nǐ xīwàng yì jié kè duōshao qián?', 'What pay per lesson does he expect?'), '200', YUAN),
        num('lessons', 'a', w('一个星期几节课？', 'Yí gè xīngqī jǐ jié kè?', 'How many lessons a week?'), '20', w('节', 'jié', 'lessons')),
        choice('next', 'a', L_NEXT, NEXT_STEPS, 'trial'),
      ],
    },
    {
      id: 'r3',
      title: w('酒店前台', 'jiǔdiàn qiántái', 'Hotel receptionist'),
      card: [
        l('🏨', '你以前在酒店做前台，做了四年。', 'Nǐ yǐqián zài jiǔdiàn zuò qiántái, zuò le sì nián.', 'You worked on a hotel front desk for four years.'),
        l('🌙', '你不想上夜班。', 'Nǐ bù xiǎng shàng yèbān.', 'You don’t want night shifts.'),
        l('❓', '问早班几点上班，一个月休息几天，什么时候知道结果。', 'Wèn zǎobān jǐ diǎn shàngbān, yí gè yuè xiūxi jǐ tiān, shénme shíhou zhīdào jiéguǒ.', 'Ask what time the early shift starts, how many days off a month, and when you’ll hear back.'),
      ],
      console: [
        l('💼', '职位：江边酒店前台', 'Zhíwèi: Jiāngbiān Jiǔdiàn qiántái', 'Job: front desk at the Riverside Hotel'),
        l('⏰', '两班倒：早班七点到下午三点，晚班三点到晚上十一点，没有夜班', 'Liǎng bān dǎo: zǎobān qī diǎn dào xiàwǔ sān diǎn, wǎnbān sān diǎn dào wǎnshang shíyī diǎn, méiyǒu yèbān', 'Two shifts: early 7 am to 3 pm, late 3 pm to 11 pm; no night shift'),
        l('💰', '月薪七千到九千，一个月休息八天', 'Yuèxīn qīqiān dào jiǔqiān, yí gè yuè xiūxi bā tiān', 'Salary ¥7,000 to ¥9,000 a month; 8 days off a month'),
        l('📧', '下一步：星期五以前发邮件通知结果', 'Xià yí bù: xīngqīwǔ yǐqián fā yóujiàn tōngzhī jiéguǒ', 'Next step: the result by email before Friday'),
      ],
      fields: [
        num('years', 'b', L_YEARS, '4', YEARS),
        choice('night', 'b', w('可以上夜班吗？', 'Kěyǐ shàng yèbān ma?', 'Is he OK with night shifts?'), [
          o('no', '不想上夜班', 'bù xiǎng shàng yèbān', 'No night shifts'),
          o('yes', '可以', 'kěyǐ', 'Yes'),
          o('sometimes', '偶尔可以', "ǒu'ěr kěyǐ", 'Now and then'),
        ], 'no'),
        time('early', 'a', w('早班几点上班？', 'Zǎobān jǐ diǎn shàngbān?', 'What time does the early shift start?'), '07:00'),
        num('days_off', 'a', w('一个月休息几天？', 'Yí gè yuè xiūxi jǐ tiān?', 'How many days off a month?'), '8', DAYS),
        choice('next', 'a', L_NEXT, NEXT_STEPS, 'email'),
      ],
    },
    {
      id: 'r4',
      title: w('平面设计师', 'píngmiàn shèjìshī', 'Graphic designer'),
      card: [
        l('🎨', '你是平面设计师，有五年经验。', 'Nǐ shì píngmiàn shèjìshī, yǒu wǔ nián jīngyàn.', 'You’re a graphic designer with five years’ experience.'),
        l('📅', '你现在的公司要提前一个月说，所以一个月以后才能上班。', 'Nǐ xiànzài de gōngsī yào tíqián yí gè yuè shuō, suǒyǐ yí gè yuè yǐhòu cái néng shàngbān.', 'Your current job needs a month’s notice, so you can only start in a month.'),
        l('💰', '你希望月薪一万八。', 'Nǐ xīwàng yuèxīn yíwàn bā.', 'You’re hoping for ¥18,000 a month.'),
        l('❓', '问工资，要不要加班，下一步。', 'Wèn gōngzī, yào bu yào jiābān, xià yí bù.', 'Ask about the salary, overtime and the next step.'),
      ],
      console: [
        l('💰', '月薪一万五到两万', 'Yuèxīn yíwàn wǔ dào liǎngwàn', '¥15,000 to ¥20,000 a month'),
        l('⏰', '一般不加班，项目忙的时候星期六要来', 'Yìbān bù jiābān, xiàngmù máng de shíhou xīngqīliù yào lái', 'Usually no overtime; Saturdays when a project is busy'),
        l('📁', '下一步：三天之内把作品集发给人事部', 'Xià yí bù: sān tiān zhī nèi bǎ zuòpǐnjí fā gěi rénshìbù', 'Next step: send a portfolio to HR within three days'),
        l('📅', '我们希望新人越早来越好', 'Wǒmen xīwàng xīnrén yuè zǎo lái yuè hǎo', 'We’d like the new hire to start as soon as possible'),
      ],
      fields: [
        choice('start', 'b', L_START, STARTS, 'one_month'),
        num('expect', 'b', L_EXPECT, '18000', YUAN),
        choice('range', 'a', L_RANGE, RANGES, 'r15_20'),
        choice('overtime', 'a', w('要加班吗？', 'Yào jiābān ma?', 'Is there overtime?'), [
          o('busy_sat', '忙的时候星期六加班', 'máng de shíhou xīngqīliù jiābān', 'Saturdays when it’s busy'),
          o('every_day', '每天加班', 'měi tiān jiābān', 'Every day'),
          o('never', '从来不加班', 'cónglái bù jiābān', 'Never'),
          o('evenings', '经常晚上加班', 'jīngcháng wǎnshang jiābān', 'Often in the evenings'),
        ], 'busy_sat'),
        choice('next', 'a', L_NEXT, NEXT_STEPS, 'portfolio'),
      ],
    },
    {
      id: 'r5',
      title: w('暑期实习', 'shǔqī shíxí', 'A summer internship'),
      card: [
        l('🎓', '你是大学生，学经济。', 'Nǐ shì dàxuéshēng, xué jīngjì.', 'You’re a university student, studying economics.'),
        l('📅', '你想实习三个月，一个星期能来四天。', 'Nǐ xiǎng shíxí sān gè yuè, yí gè xīngqī néng lái sì tiān.', 'You want a three-month internship and can come in four days a week.'),
        l('❓', '问每天几点到，一天补贴多少，下一步做什么。', 'Wèn měi tiān jǐ diǎn dào, yì tiān bǔtiē duōshao, xià yí bù zuò shénme.', 'Ask what time to arrive each day, the daily allowance and the next step.'),
      ],
      console: [
        l('💼', '职位：财务部实习生', 'Zhíwèi: cáiwùbù shíxíshēng', 'Job: intern in the finance department'),
        l('⏰', '每天早上八点半到，下午五点半走', 'Měi tiān zǎoshang bā diǎn bàn dào, xiàwǔ wǔ diǎn bàn zǒu', 'Arrive at 8:30 am, leave at 5:30 pm'),
        l('💰', '实习补贴一天一百五', 'Shíxí bǔtiē yì tiān yìbǎi wǔ', 'Allowance: ¥150 a day'),
        l('📋', '下一步：下星期一带学生证和简历来报到', 'Xià yí bù: xià xīngqīyī dài xuéshengzhèng hé jiǎnlì lái bàodào', 'Next step: come in next Monday with a student card and CV'),
      ],
      fields: [
        choice('major', 'b', w('你学什么专业？', 'Nǐ xué shénme zhuānyè?', 'What does he study?'), [
          o('economics', '经济', 'jīngjì', 'Economics'),
          o('law', '法律', 'fǎlǜ', 'Law'),
          o('chinese', '中文', 'Zhōngwén', 'Chinese'),
          o('computing', '计算机', 'jìsuànjī', 'Computer science'),
        ], 'economics'),
        num('days', 'b', w('一个星期能来几天？', 'Yí gè xīngqī néng lái jǐ tiān?', 'How many days a week can he come?'), '4', DAYS),
        time('arrive', 'a', w('每天几点到？', 'Měi tiān jǐ diǎn dào?', 'What time do you arrive each day?'), '08:30'),
        num('allowance', 'a', w('一天补贴多少？', 'Yì tiān bǔtiē duōshao?', 'What’s the daily allowance?'), '150', YUAN),
        choice('next', 'a', L_NEXT, NEXT_STEPS, 'report'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 📅 开会和写邮件 · meetings & emails

const MEETINGS: ScenarioSpec = {
  id: 'sc-meetings',
  kind: 'scenario',
  title: 'Meetings and emails at work',
  title_zh: '开会和写邮件',
  level: 'advanced',
  topic: 'Arranging meetings with colleagues',
  summary: 'One is a team member with updates and points to raise, the other is the manager arranging the meeting: the time, the room, who comes, the agenda and the deadlines.',
  role_names: { a: 'Team member', b: 'Manager' },
  tutor_role: 'b',
  emoji: '📅',
  category: 'school_work',
  roles: { a: w('同事', 'tóngshì', 'Team member'), b: w('经理', 'jīnglǐ', 'Manager') },
  setup: {
    a: w('你和经理商量会议的安排，也要说你的情况和意见。', 'Nǐ hé jīnglǐ shāngliang huìyì de ānpái, yě yào shuō nǐ de qíngkuàng hé yìjiàn.', 'You’re sorting out a meeting with your manager, and giving your own updates and views.'),
    b: w('你是经理，在安排会议。你要把安排说清楚，也要记下同事的意见。', 'Nǐ shì jīnglǐ, zài ānpái huìyì. Nǐ yào bǎ ānpái shuō qīngchu, yě yào jìxià tóngshì de yìjiàn.', 'You’re the manager arranging a meeting: explain the plan clearly and note down your colleague’s points.'),
  },
  phrases: {
    a: [
      w('关于这个问题，我想补充一下。', 'Guānyú zhège wèntí, wǒ xiǎng bǔchōng yíxià.', 'On this point, I’d like to add something.'),
      w('会议改到几点了？', 'Huìyì gǎi dào jǐ diǎn le?', 'What time has the meeting moved to?'),
      w('在哪个会议室？', 'Zài nǎge huìyìshì?', 'Which meeting room?'),
      w('那天上午我有安排，能不能改到下午？', 'Nà tiān shàngwǔ wǒ yǒu ānpái, néng bu néng gǎi dào xiàwǔ?', 'I’ve got something on that morning. Could we move it to the afternoon?'),
      w('报告最晚什么时候交？', 'Bàogào zuì wǎn shénme shíhou jiāo?', 'When is the report due at the latest?'),
      w('我建议把这个问题放到下次会议讨论。', 'Wǒ jiànyì bǎ zhège wèntí fàng dào xià cì huìyì tǎolùn.', 'I suggest we leave this for the next meeting.'),
      w('我会后把会议纪要发给大家。', 'Wǒ huì hòu bǎ huìyì jìyào fā gěi dàjiā.', 'I’ll send everyone the minutes after the meeting.'),
    ],
    b: [
      w('这次会议主要讨论两个问题。', 'Zhè cì huìyì zhǔyào tǎolùn liǎng gè wèntí.', 'This meeting will mainly cover two issues.'),
      w('会议时间有变化，请大家注意。', 'Huìyì shíjiān yǒu biànhuà, qǐng dàjiā zhùyì.', 'Please note the meeting time has changed.'),
      w('你那边的进度怎么样？', 'Nǐ nàbiān de jìndù zěnmeyàng?', 'How are things going on your side?'),
      w('还有什么需要补充的吗？', 'Hái yǒu shénme xūyào bǔchōng de ma?', 'Anything to add?'),
      w('你的意思是先试一试再说？', 'Nǐ de yìsi shì xiān shì yi shì zài shuō?', 'You mean we should try it out first?'),
      w('那就这么定了。', 'Nà jiù zhème dìng le.', 'Then that’s settled.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('会议改时间了', 'huìyì gǎi shíjiān le', 'The meeting has moved'),
      card: [
        l('📞', '经理打电话说明天的周会改时间了。问清楚新的时间、地点和谁参加。', 'Jīnglǐ dǎ diànhuà shuō míngtiān de zhōuhuì gǎi shíjiān le. Wèn qīngchu xīn de shíjiān, dìdiǎn hé shéi cānjiā.', 'Your manager rings: tomorrow’s weekly meeting has moved. Find out the new time, the room and who’s coming.'),
        l('🦷', '你明天上午要去看牙，十点以后才能到公司。', 'Nǐ míngtiān shàngwǔ yào qù kàn yá, shí diǎn yǐhòu cái néng dào gōngsī.', 'You’re at the dentist tomorrow morning and can’t be in before 10.'),
        l('➕', '你想加一个议题：供应商的货晚到了一个星期。', 'Nǐ xiǎng jiā yí gè yìtí: gōngyìngshāng de huò wǎn dào le yí gè xīngqī.', 'You want to add an item: the supplier’s delivery is a week late.'),
      ],
      console: [
        l('🕑', '原来是明天上午九点，因为客户来访，改到下午两点半', 'Yuánlái shì míngtiān shàngwǔ jiǔ diǎn, yīnwèi kèhù láifǎng, gǎi dào xiàwǔ liǎng diǎn bàn', 'It was at 9 am tomorrow; a client visit has moved it to 2:30 pm'),
        l('🚪', '地点：五楼小会议室，大会议室给客户用', 'Dìdiǎn: wǔ lóu xiǎo huìyìshì, dà huìyìshì gěi kèhù yòng', 'Room: the small meeting room on the 5th floor; the large one is for the client'),
        l('👥', '参加：我们组、销售部，还有财务部的王姐', 'Cānjiā: wǒmen zǔ, xiāoshòubù, hái yǒu cáiwùbù de Wáng jiě', 'Attending: our team, Sales, and Ms Wang from Finance'),
        l('📋', '议程：一、上个季度的销售总结；二、新产品的定价', 'Yìchéng: yī, shàng gè jìdù de xiāoshòu zǒngjié; èr, xīn chǎnpǐn de dìngjià', 'Agenda: 1. last quarter’s sales review; 2. pricing the new product'),
      ],
      fields: [
        time('time', 'a', w('会议改到几点？', 'Huìyì gǎi dào jǐ diǎn?', 'What’s the new time?'), '14:30'),
        choice('room', 'a', w('在哪个会议室？', 'Zài nǎge huìyìshì?', 'Which room?'), [
          o('big5', '五楼大会议室', 'wǔ lóu dà huìyìshì', 'The large meeting room, 5th floor'),
          o('small5', '五楼小会议室', 'wǔ lóu xiǎo huìyìshì', 'The small meeting room, 5th floor'),
          o('big3', '三楼大会议室', 'sān lóu dà huìyìshì', 'The large meeting room, 3rd floor'),
          o('office', '经理办公室', 'jīnglǐ bàngōngshì', 'The manager’s office'),
          o('online', '线上开会', 'xiànshàng kāihuì', 'Online'),
        ], 'small5'),
        multi('who', 'a', w('谁参加？', 'Shéi cānjiā?', 'Who’s attending?'), [
          o('team', '我们组', 'wǒmen zǔ', 'Our team'),
          o('sales', '销售部', 'xiāoshòubù', 'Sales'),
          o('finance', '财务部', 'cáiwùbù', 'Finance'),
          o('hr', '人事部', 'rénshìbù', 'HR'),
          o('client', '客户', 'kèhù', 'The client'),
        ], ['team', 'sales', 'finance']),
        choice('item', 'b', w('他想加什么议题？', 'Tā xiǎng jiā shénme yìtí?', 'What item does he want to add?'), [
          o('supplier', '供应商晚到货', 'gōngyìngshāng wǎn dào huò', 'The supplier’s late delivery'),
          o('budget', '预算不够', 'yùsuàn bú gòu', 'Not enough budget'),
          o('hiring', '招新人', 'zhāo xīnrén', 'Hiring'),
          o('price', '产品价格', 'chǎnpǐn jiàgé', 'Product pricing'),
        ], 'supplier'),
        num('late', 'b', w('货晚到了多久？', 'Huò wǎn dào le duōjiǔ?', 'How late is the delivery?'), '1', WEEKS),
      ],
    },
    {
      id: 'r2',
      title: w('季度报告', 'jìdù bàogào', 'The quarterly report'),
      card: [
        l('📊', '经理要你写季度报告。销售数据星期一才到，所以你最早下星期三能写完。', 'Jīnglǐ yào nǐ xiě jìdù bàogào. Xiāoshòu shùjù xīngqīyī cái dào, suǒyǐ nǐ zuì zǎo xià xīngqīsān néng xiěwán.', 'Your manager wants the quarterly report. The sales figures only arrive on Monday, so next Wednesday is the earliest you can finish.'),
        l('❓', '问报告最晚几点交，季度会几点开，你要讲多久。', 'Wèn bàogào zuì wǎn jǐ diǎn jiāo, jìdùhuì jǐ diǎn kāi, nǐ yào jiǎng duōjiǔ.', 'Ask the latest time you can hand in the report, when the quarterly meeting starts, and how long you’ll present.'),
      ],
      console: [
        l('📅', '季度会：下星期四上午十点，要用他的报告', 'Jìdùhuì: xià xīngqīsì shàngwǔ shí diǎn, yào yòng tā de bàogào', 'Quarterly meeting: next Thursday at 10 am; it needs his report'),
        l('⏰', '报告最晚下星期三中午十二点交，你要先看一遍', "Bàogào zuì wǎn xià xīngqīsān zhōngwǔ shí'èr diǎn jiāo, nǐ yào xiān kàn yí biàn", 'The report is due by 12 noon next Wednesday at the latest: you want to read it first'),
        l('🎤', '会上他讲十五分钟，然后大家提问', 'Huì shàng tā jiǎng shíwǔ fēnzhōng, ránhòu dàjiā tíwèn', 'He presents for 15 minutes, then questions'),
      ],
      fields: [
        choice('why', 'b', w('为什么不能早点儿交？', 'Wèishénme bù néng zǎo diǎnr jiāo?', 'Why can’t he hand it in earlier?'), [
          o('data', '销售数据星期一才到', 'xiāoshòu shùjù xīngqīyī cái dào', 'The sales figures only arrive on Monday'),
          o('trip', '他要出差', 'tā yào chūchāi', 'He’s away on business'),
          o('ill', '他病了', 'tā bìng le', 'He’s ill'),
          o('client', '客户还没回复', 'kèhù hái méi huífù', 'The client hasn’t replied'),
        ], 'data'),
        choice('earliest', 'b', w('他最早哪天能写完？', 'Tā zuì zǎo nǎ tiān néng xiěwán?', 'What’s the earliest day he can finish?'), WEEKDAYS, 'wed'),
        time('deadline', 'a', w('报告最晚几点交？', 'Bàogào zuì wǎn jǐ diǎn jiāo?', 'What time is the report due?'), '12:00'),
        time('meeting', 'a', w('季度会几点开？', 'Jìdùhuì jǐ diǎn kāi?', 'What time is the quarterly meeting?'), '10:00'),
        num('minutes', 'a', w('你要讲多久？', 'Nǐ yào jiǎng duōjiǔ?', 'How long do you present for?'), '15', MINUTES),
      ],
    },
    {
      id: 'r3',
      title: w('客户来访', 'kèhù láifǎng', 'A client visit'),
      card: [
        l('📧', '你要给大家写邮件，通知客户来访的安排。', 'Nǐ yào gěi dàjiā xiě yóujiàn, tōngzhī kèhù láifǎng de ānpái.', 'You’re writing the email to everyone about a client visit.'),
        l('❓', '问经理：哪天、几点、来几个人、在哪个会议室。', 'Wèn jīnglǐ: nǎ tiān, jǐ diǎn, lái jǐ gè rén, zài nǎge huìyìshì.', 'Ask your manager: what day, what time, how many people, and which room.'),
        l('🔧', '你知道三〇一会议室的投影仪坏了，下个月才能修好。', 'Nǐ zhīdào sān líng yī huìyìshì de tóuyǐngyí huài le, xià gè yuè cái néng xiūhǎo.', 'You know the projector in meeting room 301 is broken and won’t be fixed until next month.'),
      ],
      console: [
        l('📅', '客户下星期二上午十点到', "Kèhù xià xīngqī'èr shàngwǔ shí diǎn dào", 'The client arrives next Tuesday at 10 am'),
        l('👥', '来四个人：总经理、两个工程师和一个翻译', 'Lái sì gè rén: zǒngjīnglǐ, liǎng gè gōngchéngshī hé yí gè fānyì', 'Four people: their CEO, two engineers and an interpreter'),
        l('🚪', '定的是三〇一会议室。如果不能用，就改到六楼大会议室', 'Dìng de shì sān líng yī huìyìshì. Rúguǒ bù néng yòng, jiù gǎi dào liù lóu dà huìyìshì', 'Room 301 is booked. If it can’t be used, move to the large meeting room on the 6th floor'),
        l('🍱', '中午在公司请客户吃饭', 'Zhōngwǔ zài gōngsī qǐng kèhù chī fàn', 'Lunch for the client at the office'),
      ],
      fields: [
        choice('day', 'a', w('客户哪天来？', 'Kèhù nǎ tiān lái?', 'Which day is the client coming?'), WEEKDAYS, 'tue'),
        time('time', 'a', w('客户几点到？', 'Kèhù jǐ diǎn dào?', 'What time does the client arrive?'), '10:00'),
        num('people', 'a', w('客户来几个人？', 'Kèhù lái jǐ gè rén?', 'How many people are coming?'), '4', w('个人', 'gè rén', 'people')),
        choice('room', 'a', w('最后在哪个会议室？', 'Zuìhòu zài nǎge huìyìshì?', 'Which room in the end?'), [
          o('r301', '三〇一会议室', 'sān líng yī huìyìshì', 'Meeting room 301'),
          o('big6', '六楼大会议室', 'liù lóu dà huìyìshì', 'The large meeting room, 6th floor'),
          o('small6', '六楼小会议室', 'liù lóu xiǎo huìyìshì', 'The small meeting room, 6th floor'),
          o('r302', '三〇二会议室', 'sān líng èr huìyìshì', 'Meeting room 302'),
        ], 'big6'),
        choice('problem', 'b', w('他说有什么问题？', 'Tā shuō yǒu shénme wèntí?', 'What problem does he mention?'), [
          o('projector', '三〇一的投影仪坏了', 'sān líng yī de tóuyǐngyí huài le', 'Room 301’s projector is broken'),
          o('aircon', '空调坏了', 'kōngtiáo huài le', 'The air conditioning is broken'),
          o('booked', '会议室被别人定了', 'huìyìshì bèi biérén dìng le', 'Someone else has booked the room'),
          o('small', '会议室太小', 'huìyìshì tài xiǎo', 'The room is too small'),
        ], 'projector'),
      ],
    },
    {
      id: 'r4',
      title: w('新产品上市', 'xīn chǎnpǐn shàngshì', 'The product launch'),
      card: [
        l('💡', '会上讨论新产品上市。关于这个问题，你想补充两点。', 'Huì shàng tǎolùn xīn chǎnpǐn shàngshì. Guānyú zhège wèntí, nǐ xiǎng bǔchōng liǎng diǎn.', 'The meeting is about the new product launch. You want to add two points.'),
        l('🏬', '第一，先在两个城市试卖一个月。', 'Dì yī, xiān zài liǎng gè chéngshì shìmài yí gè yuè.', 'One: test-sell it in two cities for a month first.'),
        l('🏭', '第二，工厂的生产慢了，上市时间应该推迟到六月。', 'Dì èr, gōngchǎng de shēngchǎn màn le, shàngshì shíjiān yīnggāi tuīchí dào liùyuè.', 'Two: the factory is behind, so the launch should move to June.'),
        l('❓', '问预算、谁和你一起负责、下次会议几点开。', 'Wèn yùsuàn, shéi hé nǐ yìqǐ fùzé, xià cì huìyì jǐ diǎn kāi.', 'Ask the budget, who’s in charge with you, and what time the next meeting is.'),
      ],
      console: [
        l('📅', '原计划五月一号上市', 'Yuán jìhuà wǔyuè yī hào shàngshì', 'Original plan: launch on 1 May'),
        l('💰', '市场预算：五十万', 'Shìchǎng yùsuàn: wǔshí wàn', 'Marketing budget: ¥500,000'),
        l('👥', '负责人：他和市场部的小陈', 'Fùzérén: tā hé shìchǎngbù de Xiǎo Chén', 'In charge: him and Xiao Chen from Marketing'),
        l('📆', '下次会议：两个星期以后，星期一上午九点半', 'Xià cì huìyì: liǎng gè xīngqī yǐhòu, xīngqīyī shàngwǔ jiǔ diǎn bàn', 'Next meeting: in two weeks, Monday at 9:30 am'),
      ],
      fields: [
        multi('points', 'b', w('他补充了哪两点？', 'Tā bǔchōng le nǎ liǎng diǎn?', 'Which two points did he add?'), [
          o('test', '先在两个城市试卖', 'xiān zài liǎng gè chéngshì shìmài', 'Test-sell in two cities first'),
          o('delay', '推迟上市', 'tuīchí shàngshì', 'Delay the launch'),
          o('budget', '增加预算', 'zēngjiā yùsuàn', 'Increase the budget'),
          o('ads', '多做广告', 'duō zuò guǎnggào', 'More advertising'),
          o('factory', '换工厂', 'huàn gōngchǎng', 'Change factory'),
        ], ['test', 'delay']),
        choice('month', 'b', w('他建议几月上市？', 'Tā jiànyì jǐ yuè shàngshì?', 'Which month does he suggest for the launch?'), [
          o('april', '四月', 'sìyuè', 'April'),
          o('may', '五月', 'wǔyuè', 'May'),
          o('june', '六月', 'liùyuè', 'June'),
          o('july', '七月', 'qīyuè', 'July'),
        ], 'june'),
        num('budget', 'a', w('预算是多少？', 'Yùsuàn shì duōshao?', 'What’s the budget?'), '500000', YUAN),
        choice('partner', 'a', w('谁和你一起负责？', 'Shéi hé nǐ yìqǐ fùzé?', 'Who’s in charge with you?'), [
          o('chen', '小陈', 'Xiǎo Chén', 'Xiao Chen'),
          o('cheng', '小程', 'Xiǎo Chéng', 'Xiao Cheng'),
          o('wang', '王姐', 'Wáng jiě', 'Ms Wang'),
          o('li', '李经理', 'Lǐ jīnglǐ', 'Manager Li'),
        ], 'chen'),
        time('next', 'a', w('下次会议几点？', 'Xià cì huìyì jǐ diǎn?', 'What time is the next meeting?'), '09:30'),
      ],
    },
    {
      id: 'r5',
      title: w('休假前交接', 'xiūjià qián jiāojiē', 'Handover before leave'),
      card: [
        l('🌴', '你从星期五开始休假两个星期。', 'Nǐ cóng xīngqīwǔ kāishǐ xiūjià liǎng gè xīngqī.', 'You’re on leave for two weeks from Friday.'),
        l('🤝', '你的客户交给小王负责，资料都在共享文件夹里。', 'Nǐ de kèhù jiāo gěi Xiǎo Wáng fùzé, zīliào dōu zài gòngxiǎng wénjiànjiā lǐ.', 'Xiao Wang will look after your clients; the files are all in the shared folder.'),
        l('❓', '问交接会议的时间和地点，交接邮件要抄送谁。', 'Wèn jiāojiē huìyì de shíjiān hé dìdiǎn, jiāojiē yóujiàn yào chāosòng shéi.', 'Ask when and where the handover meeting is, and who to copy in on the handover email.'),
      ],
      console: [
        l('🕓', '交接会议：星期四下午四点，二〇八会议室', 'Jiāojiē huìyì: xīngqīsì xiàwǔ sì diǎn, èr líng bā huìyìshì', 'Handover meeting: Thursday at 4 pm, room 208'),
        l('📧', '交接邮件：星期四中午以前发给我', 'Jiāojiē yóujiàn: xīngqīsì zhōngwǔ yǐqián fā gěi wǒ', 'Handover email: to me by Thursday noon'),
        l('📎', '抄送人事部和财务部', 'Chāosòng rénshìbù hé cáiwùbù', 'Copy in HR and Finance'),
      ],
      fields: [
        choice('who', 'b', w('谁接他的客户？', 'Shéi jiē tā de kèhù?', 'Who takes over his clients?'), [
          o('wang', '小王', 'Xiǎo Wáng', 'Xiao Wang'),
          o('huang', '小黄', 'Xiǎo Huáng', 'Xiao Huang'),
          o('chen', '小陈', 'Xiǎo Chén', 'Xiao Chen'),
          o('li', '李经理', 'Lǐ jīnglǐ', 'Manager Li'),
        ], 'wang'),
        num('weeks', 'b', w('他休假多久？', 'Tā xiūjià duōjiǔ?', 'How long is his leave?'), '2', WEEKS),
        time('time', 'a', w('交接会议几点？', 'Jiāojiē huìyì jǐ diǎn?', 'What time is the handover meeting?'), '16:00'),
        num('room', 'a', w('在几号会议室？', 'Zài jǐ hào huìyìshì?', 'Which meeting room?'), '208'),
        multi('cc', 'a', w('邮件要抄送谁？', 'Yóujiàn yào chāosòng shéi?', 'Who do you copy in?'), [
          o('hr', '人事部', 'rénshìbù', 'HR'),
          o('finance', '财务部', 'cáiwùbù', 'Finance'),
          o('wang', '小王', 'Xiǎo Wáng', 'Xiao Wang'),
          o('ceo', '总经理', 'zǒngjīnglǐ', 'The CEO'),
          o('client', '客户', 'kèhù', 'The clients'),
        ], ['hr', 'finance']),
      ],
    },
  ],
};

export const SERVICES_SCHOOL_WORK_SCENARIOS: ScenarioSpec[] = [BANK, SIM, POST, HAIRCUT, GYM, LEAVE, CLUBS, INTERVIEW, MEETINGS];
