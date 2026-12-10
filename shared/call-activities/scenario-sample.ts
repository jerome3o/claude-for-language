/**
 * A small, stable scenario spec (🧋 milk tea, 4 rounds) for the unit tests and the Lab parity vectors — NOT in
 * the catalogue (the real games are ./scenarios/). Data only — the rules are ./scenario.ts.
 */

import type { ActivityWord, ScenarioField, ScenarioLine, ScenarioOption, ScenarioSpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const l = (icon: string, hanzi: string, pinyin: string, english: string): ScenarioLine => ({ icon, hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });

const YUAN = w('元', 'yuán', 'yuan');
const MINUTES = w('分钟', 'fēnzhōng', 'minutes');

const SIZE = [o('large', '大杯', 'dà bēi', 'large'), o('medium', '中杯', 'zhōng bēi', 'medium'), o('small', '小杯', 'xiǎo bēi', 'small')];
const SUGAR = [o('full', '全糖', 'quán táng', 'full sugar'), o('half', '半糖', 'bàn táng', 'half sugar'), o('less', '少糖', 'shǎo táng', 'less sugar'), o('none', '无糖', 'wú táng', 'no sugar')];
const ICE = [o('normal', '正常冰', 'zhèngcháng bīng', 'normal ice'), o('less', '少冰', 'shǎo bīng', 'less ice'), o('no_ice', '去冰', 'qù bīng', 'no ice'), o('hot', '热的', 'rè de', 'hot')];
const CUPS = [o('c1', '一杯', 'yì bēi', 'one cup'), o('c2', '两杯', 'liǎng bēi', 'two cups'), o('c3', '三杯', 'sān bēi', 'three cups'), o('c4', '四杯', 'sì bēi', 'four cups')];

const f = (id: string, by: 'a' | 'b', label: ActivityWord, rest: Omit<ScenarioField, 'id' | 'by' | 'label'>): ScenarioField => ({ id, by, label, ...rest });

export const SCENARIO_SAMPLE: ScenarioSpec = {
    id: 'sc-sample-milk-tea',
    kind: 'scenario',
    title: 'Ordering milk tea',
    title_zh: '点奶茶',
    level: 'beginner',
    topic: 'Milk tea and drinks',
    summary: 'One orders at a milk-tea shop from an English task card, the other works the counter — size, sugar, ice and what it costs.',
    role_names: { a: 'Customer', b: 'Shop assistant' },
    tutor_role: 'b',
    emoji: '🧋',
    category: 'food',
    roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('店员', 'diànyuán', 'Shop assistant') },
    setup: {
      a: w('你在奶茶店点饮料。', 'Nǐ zài nǎichá diàn diǎn yǐnliào.', 'You’re at a milk-tea shop ordering drinks.'),
      b: w('你是奶茶店的店员，帮客人点单。', 'Nǐ shì nǎichá diàn de diànyuán, bāng kèrén diǎndān.', 'You work the counter at a milk-tea shop and take the order.'),
    },
    phrases: {
      a: [
        w('我要一杯大杯奶茶。', 'Wǒ yào yì bēi dà bēi nǎichá.', 'I’d like a large milk tea.'),
        w('半糖，少冰。', 'Bàn táng, shǎo bīng.', 'Half sugar, less ice.'),
        w('一共多少钱？', 'Yígòng duōshao qián?', 'How much is it altogether?'),
        w('要等多久？', 'Yào děng duōjiǔ?', 'How long is the wait?'),
        w('那换成椰果吧。', 'Nà huànchéng yēguǒ ba.', 'Then make it coconut jelly instead.'),
        w('我下午三点半来拿。', 'Wǒ xiàwǔ sān diǎn bàn lái ná.', 'I’ll come and pick it up at half past three.'),
      ],
      b: [
        w('您好，您要喝点儿什么？', 'Nín hǎo, nín yào hē diǎnr shénme?', 'Hello, what would you like to drink?'),
        w('要大杯还是中杯？', 'Yào dà bēi háishi zhōng bēi?', 'Large or medium?'),
        w('甜度和冰块呢？', 'Tiándù hé bīngkuài ne?', 'And how sweet, how much ice?'),
        w('不好意思，珍珠卖完了。', 'Bù hǎoyìsi, zhēnzhū màiwán le.', 'Sorry, we’re out of pearls.'),
        w('一共二十四块。', 'Yígòng èrshísì kuài.', 'That’s ¥24 altogether.'),
        w('请扫这个二维码付款。', 'Qǐng sǎo zhège èrwéimǎ fùkuǎn.', 'Please scan this QR code to pay.'),
      ],
    },
    rounds: [
      {
        id: 'r1',
        title: w('两杯奶茶', 'liǎng bēi nǎichá', 'Two milk teas'),
        card: [
          l('🧋', '我要两杯奶茶。', 'Wǒ yào liǎng bēi nǎichá.', 'Order 2 milk teas — large ones.'),
          l('🍬', '大杯的，半糖。', 'Dà bēi de, bàn táng.', 'Half sugar in both.'),
          l('🧊', '少冰。', 'Shǎo bīng.', 'Less ice, please.'),
          l('💴', '一共多少钱？', 'Yígòng duōshao qián?', 'Find out how much it is altogether.'),
        ],
        console: [
          l('📋', '奶茶：大杯十六块，中杯十三块。', 'Nǎichá: dà bēi shíliù kuài, zhōng bēi shísān kuài.', 'Milk tea: large ¥16, medium ¥13.'),
          l('🎉', '今天第二杯半价。', 'Jīntiān dì èr bēi bànjià.', 'Today the second cup is half price.'),
          l('📝', '问客人要几杯、多大、甜度和冰块。', 'Wèn kèrén yào jǐ bēi, duō dà, tiándù hé bīngkuài.', 'Ask how many cups, what size, how sweet and how much ice.'),
        ],
        fields: [
          f('cups', 'b', w('几杯', 'jǐ bēi', 'How many cups'), { type: 'choice', options: CUPS, answer: 'c2' }),
          f('size', 'b', w('大杯还是中杯', 'dà bēi háishi zhōng bēi', 'Size'), { type: 'choice', options: SIZE, answer: 'large' }),
          f('sugar', 'b', w('甜度', 'tiándù', 'Sugar'), { type: 'choice', options: SUGAR, answer: 'half' }),
          f('ice', 'b', w('冰块', 'bīngkuài', 'Ice'), { type: 'choice', options: ICE, answer: 'less' }),
          f('total', 'a', w('一共多少钱', 'yígòng duōshao qián', 'Total to pay'), { type: 'number', answer: '24', unit: YUAN }),
        ],
      },
      {
        id: 'r2',
        title: w('珍珠卖完了', 'zhēnzhū màiwán le', 'Out of pearls'),
        card: [
          l('🧋', '我要一杯中杯珍珠奶茶。', 'Wǒ yào yì bēi zhōng bēi zhēnzhū nǎichá.', 'Order 1 medium pearl milk tea.'),
          l('🍬', '无糖，正常冰。', 'Wú táng, zhèngcháng bīng.', 'No sugar, normal ice.'),
          l('🔁', '没有珍珠的话，换成椰果。', 'Méiyǒu zhēnzhū dehuà, huànchéng yēguǒ.', 'If they have no pearls, have coconut jelly instead.'),
          l('⏱', '要等多久？', 'Yào děng duōjiǔ?', 'Find out how long you’ll wait.'),
          l('💴', '多少钱？', 'Duōshao qián?', 'Find out how much it is.'),
        ],
        console: [
          l('📋', '中杯奶茶十三块，加料两块。', 'Zhōng bēi nǎichá shísān kuài, jiā liào liǎng kuài.', 'Medium milk tea ¥13, toppings ¥2 extra.'),
          l('🚫', '珍珠卖完了，有椰果和布丁。', 'Zhēnzhū màiwán le, yǒu yēguǒ hé bùdīng.', 'Out of pearls — there’s coconut jelly and pudding.'),
          l('⏱', '现在人多，要等十五分钟。', 'Xiànzài rén duō, yào děng shíwǔ fēnzhōng.', 'It’s busy: a 15-minute wait.'),
        ],
        fields: [
          f('topping', 'b', w('加什么料', 'jiā shénme liào', 'Topping'), {
            type: 'choice',
            options: [o('pearls', '珍珠', 'zhēnzhū', 'pearls'), o('coconut', '椰果', 'yēguǒ', 'coconut jelly'), o('pudding', '布丁', 'bùdīng', 'pudding'), o('none', '不加', 'bù jiā', 'nothing')],
            answer: 'coconut',
          }),
          f('sugar', 'b', w('甜度', 'tiándù', 'Sugar'), { type: 'choice', options: SUGAR, answer: 'none' }),
          f('ice', 'b', w('冰块', 'bīngkuài', 'Ice'), { type: 'choice', options: ICE, answer: 'normal' }),
          f('wait', 'a', w('要等多久', 'yào děng duōjiǔ', 'How long to wait'), { type: 'number', answer: '15', unit: MINUTES }),
          f('total', 'a', w('多少钱', 'duōshao qián', 'Price'), { type: 'number', answer: '15', unit: YUAN }),
        ],
      },
      {
        id: 'r3',
        title: w('三杯热柠檬茶', 'sān bēi rè níngméng chá', 'Three hot lemon teas'),
        card: [
          l('🍋', '我要三杯柠檬茶，热的。', 'Wǒ yào sān bēi níngméng chá, rè de.', 'Order 3 lemon teas — hot ones.'),
          l('📏', '要大杯的。', 'Yào dà bēi de.', 'You want them large.'),
          l('🥡', '打包带走。', 'Dǎbāo dàizǒu.', 'They’re to take away.'),
          l('💴', '一共多少钱？', 'Yígòng duōshao qián?', 'Find out the total — and what size you actually get.'),
        ],
        console: [
          l('📋', '柠檬茶：中杯九块，大杯十二块。', 'Níngméng chá: zhōng bēi jiǔ kuài, dà bēi shí’èr kuài.', 'Lemon tea: medium ¥9, large ¥12.'),
          l('♨️', '热饮只有中杯。', 'Rè yǐn zhǐyǒu zhōng bēi.', 'Hot drinks only come in medium.'),
          l('📝', '问客人要几杯、冷的还是热的。', 'Wèn kèrén yào jǐ bēi, lěng de háishi rè de.', 'Ask how many and whether cold or hot.'),
        ],
        fields: [
          f('cups', 'b', w('几杯', 'jǐ bēi', 'How many cups'), { type: 'choice', options: CUPS, answer: 'c3' }),
          f('ice', 'b', w('冰块', 'bīngkuài', 'Ice'), { type: 'choice', options: ICE, answer: 'hot' }),
          f('size', 'a', w('什么杯', 'shénme bēi', 'Size you get'), { type: 'choice', options: SIZE, answer: 'medium' }),
          f('total', 'a', w('一共多少钱', 'yígòng duōshao qián', 'Total to pay'), { type: 'number', answer: '27', unit: YUAN }),
        ],
      },
      {
        id: 'r4',
        title: w('下午来拿', 'xiàwǔ lái ná', 'Picking it up later'),
        card: [
          l('🥭', '我要一杯大杯芒果冰沙。', 'Wǒ yào yì bēi dà bēi mángguǒ bīngshā.', 'Order 1 large mango smoothie for a friend.'),
          l('🍬', '少糖。', 'Shǎo táng.', 'Less sugar.'),
          l('🕞', '我下午三点半来拿。', 'Wǒ xiàwǔ sān diǎn bàn lái ná.', 'You’ll come back for it at 3:30 pm.'),
          l('🔢', '我的取餐号是多少？', 'Wǒ de qǔcān hào shì duōshao?', 'Find out your pick-up number and the price.'),
        ],
        console: [
          l('📋', '芒果冰沙：大杯十八块，中杯十五块。', 'Mángguǒ bīngshā: dà bēi shíbā kuài, zhōng bēi shíwǔ kuài.', 'Mango smoothie: large ¥18, medium ¥15.'),
          l('🔢', '这一单的取餐号是零四二五。', 'Zhè yì dān de qǔcān hào shì líng sì èr wǔ.', 'This order’s pick-up number is 0425.'),
          l('🕒', '问客人几点来拿。', 'Wèn kèrén jǐ diǎn lái ná.', 'Ask what time they’ll collect it.'),
        ],
        fields: [
          f('sugar', 'b', w('甜度', 'tiándù', 'Sugar'), { type: 'choice', options: SUGAR, answer: 'less' }),
          f('pickup', 'b', w('几点来拿', 'jǐ diǎn lái ná', 'Pick-up time'), { type: 'time', answer: '15:30' }),
          f('number', 'a', w('取餐号', 'qǔcān hào', 'Pick-up number'), { type: 'number', answer: '0425', digits: true }),
          f('total', 'a', w('多少钱', 'duōshao qián', 'Price'), { type: 'number', answer: '18', unit: YUAN }),
        ],
      },
    ],
};
