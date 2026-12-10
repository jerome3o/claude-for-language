/**
 * P2 food_shopping — scenario games for eating & drinking (吃饭) and shopping & paying (购物). DATA only.
 *
 * Each game is an info gap: the student's card is an English task (he makes the Chinese himself), the
 * tutor's console is natural Chinese with English. A `by: 'b'` field (the tutor notes it) is answered from
 * the student's card; a `by: 'a'` field (the student notes it) is answered from the tutor's console.
 * Places are fictional and plain; 微信 / 支付宝 are named because paying with them is the skill itself.
 * Pinyin follows the card standard (tone marks, words joined, 一 / 不 tone changes written).
 */

import type { ActivityWord, ScenarioLine, ScenarioOption, ScenarioSpec } from '../types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });
const l = (icon: string, hanzi: string, pinyin: string, english: string): ScenarioLine => ({ icon, hanzi, pinyin, english });

const YUAN = w('元', 'yuán', 'yuan');
const MINUTES = w('分钟', 'fēnzhōng', 'minutes');
const JIN = w('斤', 'jīn', 'jin');
const DAYS = w('天', 'tiān', 'days');

// ───────────────────────────── 🍜 点菜 Ordering in a restaurant ─────────────────────────────

const DISH = {
  gongbao: o('gongbao', '宫保鸡丁', 'gōngbǎo jīdīng', 'Kung Pao chicken'),
  yuxiang: o('yuxiang', '鱼香肉丝', 'yúxiāng ròusī', 'fish-fragrant shredded pork'),
  mapo: o('mapo', '麻婆豆腐', 'mápó dòufu', 'mapo tofu'),
  huiguo: o('huiguo', '回锅肉', 'huíguōròu', 'twice-cooked pork'),
  shuizhu: o('shuizhu', '水煮鱼', 'shuǐzhǔyú', 'fish in chilli broth'),
  tudousi: o('tudousi', '酸辣土豆丝', 'suānlà tǔdòusī', 'hot and sour shredded potato'),
  qingcai: o('qingcai', '清炒青菜', 'qīngchǎo qīngcài', 'stir-fried greens'),
  fanqie: o('fanqie', '西红柿炒鸡蛋', 'xīhóngshì chǎo jīdàn', 'tomato and egg'),
  sijidou: o('sijidou', '干煸四季豆', 'gānbiān sìjìdòu', 'dry-fried green beans'),
  koushuiji: o('koushuiji', '口水鸡', 'kǒushuǐjī', 'mouth-watering chicken'),
};

const SPICE = [
  o('none', '不辣', 'bú là', 'not spicy'),
  o('mild', '微辣', 'wēi là', 'mild'),
  o('medium', '中辣', 'zhōng là', 'medium'),
  o('hot', '特辣', 'tè là', 'extra hot'),
];

const RICE_BOWLS = w('碗', 'wǎn', 'bowls');

const RESTAURANT: ScenarioSpec = {
  id: 'sc-restaurant-order',
  kind: 'scenario',
  title: 'Order in a restaurant',
  title_zh: '点菜',
  level: 'elementary',
  topic: 'Eating out',
  summary: 'One orders from an English task card — dishes, how spicy, no coriander, rice, a doggy bag — the other is the waiter with the menu, the prices and what’s sold out.',
  role_names: { a: 'Customer', b: 'Waiter' },
  tutor_role: 'b',
  emoji: '🍜',
  category: 'food',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('服务员', 'fúwùyuán', 'Waiter') },
  setup: {
    a: w('你在一家川菜馆，服务员来点菜了。', 'Nǐ zài yì jiā chuāncàiguǎn, fúwùyuán lái diǎncài le.', 'You’re in a Sichuan restaurant and the waiter has come to take your order.'),
    b: w('你是服务员，客人要点菜。菜单、价格和卖完的菜都在你这儿。', 'Nǐ shì fúwùyuán, kèrén yào diǎncài. Càidān, jiàgé hé mài wán de cài dōu zài nǐ zhèr.', 'You’re the waiter and a customer wants to order. You have the menu, the prices and what’s sold out.'),
  },
  phrases: {
    a: [
      w('来一份宫保鸡丁，少放点儿辣。', 'Lái yí fèn gōngbǎo jīdīng, shǎo fàng diǎnr là.', 'One Kung Pao chicken, not too spicy, please.'),
      w('有什么推荐的吗？', 'Yǒu shénme tuījiàn de ma?', 'What do you recommend?'),
      w('不要放香菜。', 'Bú yào fàng xiāngcài.', 'No coriander, please.'),
      w('这个菜辣不辣？', 'Zhège cài là bu là?', 'Is this dish spicy?'),
      w('再来两碗米饭。', 'Zài lái liǎng wǎn mǐfàn.', 'And two bowls of rice.'),
      w('服务员，帮我打包一下。', 'Fúwùyuán, bāng wǒ dǎbāo yíxià.', 'Excuse me, could you pack this up for me?'),
      w('一共多少钱？', 'Yígòng duōshao qián?', 'How much is it altogether?'),
    ],
    b: [
      w('您好，这是菜单，您先看看。', 'Nín hǎo, zhè shì càidān, nín xiān kànkan.', 'Hello, here’s the menu — have a look.'),
      w('您想吃点儿什么？', 'Nín xiǎng chī diǎnr shénme?', 'What would you like to eat?'),
      w('不好意思，宫保鸡丁卖完了。', 'Bù hǎoyìsi, gōngbǎo jīdīng mài wán le.', 'Sorry, the Kung Pao chicken is sold out.'),
      w('要微辣、中辣还是特辣？', 'Yào wēi là, zhōng là háishi tè là?', 'Mild, medium or extra hot?'),
      w('要几碗米饭？', 'Yào jǐ wǎn mǐfàn?', 'How many bowls of rice?'),
      w('还要别的吗？', 'Hái yào bié de ma?', 'Anything else?'),
      w('打包盒两块钱一个。', 'Dǎbāohé liǎng kuài qián yí gè.', 'Takeaway boxes are ¥2 each.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('两个人的晚饭', 'liǎng gè rén de wǎnfàn', 'Dinner for two'),
      card: [
        l('🍽️', '你和朋友一起吃饭。点宫保鸡丁和麻婆豆腐。', 'Nǐ hé péngyou yìqǐ chīfàn. Diǎn gōngbǎo jīdīng hé mápó dòufu.', 'You’re eating with a friend. Order Kung Pao chicken and mapo tofu.'),
        l('🌶️', '朋友不太能吃辣，都要微辣。', 'Péngyou bú tài néng chī là, dōu yào wēi là.', 'Your friend can’t take much chilli: ask for both dishes mild.'),
        l('🍚', '再要两碗米饭。', 'Zài yào liǎng wǎn mǐfàn.', 'Two bowls of rice as well.'),
        l('💰', '问宫保鸡丁多少钱，一共多少钱。', 'Wèn gōngbǎo jīdīng duōshao qián, yígòng duōshao qián.', 'Find out the price of the Kung Pao chicken and the total.'),
      ],
      console: [
        l('📋', '宫保鸡丁 38元', 'Gōngbǎo jīdīng sānshíbā yuán', 'Kung Pao chicken ¥38'),
        w('麻婆豆腐 22元', 'Mápó dòufu èrshí\'èr yuán', 'Mapo tofu ¥22'),
        w('鱼香肉丝 32元', 'Yúxiāng ròusī sānshí\'èr yuán', 'Fish-fragrant shredded pork ¥32'),
        w('米饭 2元一碗', 'Mǐfàn liǎng yuán yì wǎn', 'Rice ¥2 a bowl'),
        l('🌶️', '辣度：微辣、中辣、特辣，也可以不辣', 'Làdù: wēi là, zhōng là, tè là, yě kěyǐ bú là', 'Spice: mild, medium, extra hot — or not spicy'),
      ],
      fields: [
        { id: 'dishes', by: 'b', label: w('客人点了哪些菜？', 'Kèrén diǎn le nǎxiē cài?', 'Which dishes did the customer order?'), type: 'multi', options: [DISH.gongbao, DISH.mapo, DISH.yuxiang, DISH.huiguo, DISH.tudousi], answer: ['gongbao', 'mapo'] },
        { id: 'spice', by: 'b', label: w('要什么辣度？', 'Yào shénme làdù?', 'How spicy?'), type: 'choice', options: SPICE, answer: 'mild' },
        { id: 'rice', by: 'b', label: w('要几碗米饭？', 'Yào jǐ wǎn mǐfàn?', 'How many bowls of rice?'), type: 'number', unit: RICE_BOWLS, answer: '2' },
        { id: 'price_gongbao', by: 'a', label: w('宫保鸡丁多少钱？', 'Gōngbǎo jīdīng duōshao qián?', 'How much is the Kung Pao chicken?'), type: 'number', unit: YUAN, answer: '38' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '64' },
      ],
    },
    {
      id: 'r2',
      title: w('有个菜卖完了', 'yǒu gè cài mài wán le', 'Something’s sold out'),
      card: [
        l('🍽️', '点宫保鸡丁和酸辣土豆丝。', 'Diǎn gōngbǎo jīdīng hé suānlà tǔdòusī.', 'Order Kung Pao chicken and hot and sour shredded potato.'),
        l('🔄', '要是有菜卖完了，就换成鱼香肉丝。', 'Yàoshi yǒu cài mài wán le, jiù huàn chéng yúxiāng ròusī.', 'If a dish is sold out, swap it for fish-fragrant shredded pork.'),
        l('🌿', '你最讨厌香菜，都别放。', 'Nǐ zuì tǎoyàn xiāngcài, dōu bié fàng.', 'You hate coriander: none in anything.'),
        l('🍚', '一碗米饭。', 'Yì wǎn mǐfàn.', 'One bowl of rice.'),
        l('💰', '问哪个菜卖完了，一共多少钱。', 'Wèn nǎge cài mài wán le, yígòng duōshao qián.', 'Find out which dish is sold out, and the total.'),
      ],
      console: [
        l('❌', '宫保鸡丁今天卖完了', 'Gōngbǎo jīdīng jīntiān mài wán le', 'Kung Pao chicken: sold out today'),
        w('鱼香肉丝 32元', 'Yúxiāng ròusī sānshí\'èr yuán', 'Fish-fragrant shredded pork ¥32'),
        w('酸辣土豆丝 16元', 'Suānlà tǔdòusī shíliù yuán', 'Hot and sour shredded potato ¥16'),
        w('回锅肉 36元', 'Huíguōròu sānshíliù yuán', 'Twice-cooked pork ¥36'),
        w('米饭 2元一碗', 'Mǐfàn liǎng yuán yì wǎn', 'Rice ¥2 a bowl'),
        l('🌿', '鱼香肉丝和土豆丝上面都放香菜', 'Yúxiāng ròusī hé tǔdòusī shàngmian dōu fàng xiāngcài', 'The pork and the potato both come with coriander on top'),
      ],
      fields: [
        { id: 'dishes', by: 'b', label: w('客人最后点了哪些菜？', 'Kèrén zuìhòu diǎn le nǎxiē cài?', 'Which dishes did the customer end up ordering?'), type: 'multi', options: [DISH.gongbao, DISH.yuxiang, DISH.tudousi, DISH.huiguo, DISH.mapo], answer: ['yuxiang', 'tudousi'] },
        {
          id: 'coriander', by: 'b', label: w('香菜呢？', 'Xiāngcài ne?', 'What about coriander?'), type: 'choice',
          options: [
            o('none', '不要香菜', 'bú yào xiāngcài', 'no coriander'),
            o('normal', '正常放', 'zhèngcháng fàng', 'the usual amount'),
            o('extra', '多放香菜', 'duō fàng xiāngcài', 'extra coriander'),
            o('side', '香菜放旁边', 'xiāngcài fàng pángbiān', 'coriander on the side'),
          ],
          answer: 'none',
        },
        { id: 'rice', by: 'b', label: w('要几碗米饭？', 'Yào jǐ wǎn mǐfàn?', 'How many bowls of rice?'), type: 'number', unit: RICE_BOWLS, answer: '1' },
        { id: 'sold_out', by: 'a', label: w('哪个菜卖完了？', 'Nǎge cài mài wán le?', 'Which dish is sold out?'), type: 'choice', options: [DISH.gongbao, DISH.tudousi, DISH.yuxiang, DISH.huiguo], answer: 'gongbao' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '50' },
      ],
    },
    {
      id: 'r3',
      title: w('吃不完，打包', 'chī bu wán, dǎbāo', 'Too much — take it away'),
      card: [
        l('😋', '你吃完了，还剩半份水煮鱼和一点儿四季豆。', 'Nǐ chī wán le, hái shèng bàn fèn shuǐzhǔyú hé yìdiǎnr sìjìdòu.', 'You’ve finished eating. Half the fish in chilli broth and some green beans are left.'),
        l('🥡', '请服务员把鱼和四季豆都打包。', 'Qǐng fúwùyuán bǎ yú hé sìjìdòu dōu dǎbāo.', 'Ask the waiter to pack up both the fish and the beans.'),
        l('🥢', '你要跟室友一起吃，要两双筷子。', 'Nǐ yào gēn shìyǒu yìqǐ chī, yào liǎng shuāng kuàizi.', 'You’ll share it with your flatmate: ask for two pairs of chopsticks.'),
        l('💰', '问打包盒多少钱，现在一共多少钱。', 'Wèn dǎbāohé duōshao qián, xiànzài yígòng duōshao qián.', 'Find out what the boxes cost and the new total.'),
      ],
      console: [
        l('🧾', '这桌点了水煮鱼、干煸四季豆和两碗米饭，一共96元', 'Zhè zhuō diǎn le shuǐzhǔyú, gānbiān sìjìdòu hé liǎng wǎn mǐfàn, yígòng jiǔshíliù yuán', 'This table had the fish in chilli broth, the green beans and two rice: ¥96 so far'),
        l('🥡', '打包盒 2元一个', 'Dǎbāohé liǎng yuán yí gè', 'Takeaway boxes ¥2 each'),
        w('水煮鱼有汤，要用大汤盒，3元', 'Shuǐzhǔyú yǒu tāng, yào yòng dà tānghé, sān yuán', 'The fish has broth, so it needs a big soup box: ¥3'),
        w('筷子免费', 'Kuàizi miǎnfèi', 'Chopsticks are free'),
      ],
      fields: [
        {
          id: 'pack', by: 'b', label: w('客人要打包什么？', 'Kèrén yào dǎbāo shénme?', 'What does the customer want packed up?'), type: 'multi',
          options: [DISH.shuizhu, DISH.sijidou, o('rice', '米饭', 'mǐfàn', 'rice'), DISH.huiguo, DISH.tudousi],
          answer: ['shuizhu', 'sijidou'],
        },
        { id: 'chopsticks', by: 'b', label: w('要几双筷子？', 'Yào jǐ shuāng kuàizi?', 'How many pairs of chopsticks?'), type: 'number', unit: w('双', 'shuāng', 'pairs'), answer: '2' },
        { id: 'boxes', by: 'a', label: w('打包盒一共多少钱？', 'Dǎbāohé yígòng duōshao qián?', 'How much are the boxes altogether?'), type: 'number', unit: YUAN, answer: '5' },
        { id: 'total', by: 'a', label: w('现在一共多少钱？', 'Xiànzài yígòng duōshao qián?', 'What’s the total now?'), type: 'number', unit: YUAN, answer: '101' },
      ],
    },
    {
      id: 'r4',
      title: w('请同事吃饭', 'qǐng tóngshì chīfàn', 'Treating your colleagues'),
      card: [
        l('👥', '你请两个同事吃饭，一共三个人。', 'Nǐ qǐng liǎng gè tóngshì chīfàn, yígòng sān gè rén.', 'You’re treating two colleagues — three of you in all.'),
        l('⭐', '问服务员今天推荐什么，就点那个。', 'Wèn fúwùyuán jīntiān tuījiàn shénme, jiù diǎn nàge.', 'Ask the waiter what today’s special is, and order it.'),
        l('🍽️', '再点麻婆豆腐和清炒青菜。', 'Zài diǎn mápó dòufu hé qīngchǎo qīngcài.', 'Also order mapo tofu and stir-fried greens.'),
        l('🌶️', '都要中辣。', 'Dōu yào zhōng là.', 'Medium spicy for everything.'),
        l('🍚', '每人一碗米饭。问一共多少钱。', 'Měi rén yì wǎn mǐfàn. Wèn yígòng duōshao qián.', 'A bowl of rice each. Find out the total.'),
      ],
      console: [
        l('⭐', '今天推荐：水煮鱼 68元', 'Jīntiān tuījiàn: shuǐzhǔyú liùshíbā yuán', 'Today’s special: fish in chilli broth ¥68'),
        w('回锅肉 36元', 'Huíguōròu sānshíliù yuán', 'Twice-cooked pork ¥36'),
        w('麻婆豆腐 22元', 'Mápó dòufu èrshí\'èr yuán', 'Mapo tofu ¥22'),
        w('清炒青菜 18元', 'Qīngchǎo qīngcài shíbā yuán', 'Stir-fried greens ¥18'),
        w('米饭 2元一碗', 'Mǐfàn liǎng yuán yì wǎn', 'Rice ¥2 a bowl'),
      ],
      fields: [
        { id: 'dishes', by: 'b', label: w('客人点了哪些菜？', 'Kèrén diǎn le nǎxiē cài?', 'Which dishes did the customer order?'), type: 'multi', options: [DISH.shuizhu, DISH.mapo, DISH.qingcai, DISH.huiguo, DISH.gongbao, DISH.fanqie], answer: ['shuizhu', 'mapo', 'qingcai'] },
        { id: 'spice', by: 'b', label: w('要什么辣度？', 'Yào shénme làdù?', 'How spicy?'), type: 'choice', options: SPICE, answer: 'medium' },
        { id: 'rice', by: 'b', label: w('要几碗米饭？', 'Yào jǐ wǎn mǐfàn?', 'How many bowls of rice?'), type: 'number', unit: RICE_BOWLS, answer: '3' },
        { id: 'special', by: 'a', label: w('今天推荐什么菜？', 'Jīntiān tuījiàn shénme cài?', 'What’s today’s special?'), type: 'choice', options: [DISH.shuizhu, DISH.huiguo, DISH.koushuiji, DISH.gongbao], answer: 'shuizhu' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '114' },
      ],
    },
    {
      id: 'r5',
      title: w('对花生过敏', 'duì huāshēng guòmǐn', 'A peanut allergy'),
      card: [
        l('⚠️', '你对花生过敏，先告诉服务员。', 'Nǐ duì huāshēng guòmǐn, xiān gàosu fúwùyuán.', 'You’re allergic to peanuts: tell the waiter first.'),
        l('🍽️', '点口水鸡和西红柿炒鸡蛋。', 'Diǎn kǒushuǐjī hé xīhóngshì chǎo jīdàn.', 'Order mouth-watering chicken and tomato and egg.'),
        l('🌿', '不要放香菜。', 'Bú yào fàng xiāngcài.', 'No coriander.'),
        l('🍚', '你不太饿，不要米饭。', 'Nǐ bú tài è, bú yào mǐfàn.', 'You’re not very hungry: no rice.'),
        l('❓', '问菜单上还有哪个菜有花生，下次别点。再问一共多少钱。', 'Wèn càidān shang hái yǒu nǎge cài yǒu huāshēng, xià cì bié diǎn. Zài wèn yígòng duōshao qián.', 'Ask which other dish on the menu has peanuts, so you can avoid it next time. Then ask the total.'),
      ],
      console: [
        l('🥜', '口水鸡 32元，上面有花生、芝麻、葱花和香菜', 'Kǒushuǐjī sānshí\'èr yuán, shàngmian yǒu huāshēng, zhīma, cōnghuā hé xiāngcài', 'Mouth-watering chicken ¥32 — topped with peanuts, sesame, spring onion and coriander'),
        w('上面的东西都可以不放', 'Shàngmian de dōngxi dōu kěyǐ bú fàng', 'Any of the toppings can be left off'),
        w('西红柿炒鸡蛋 20元', 'Xīhóngshì chǎo jīdàn èrshí yuán', 'Tomato and egg ¥20'),
        w('宫保鸡丁 38元，里面也有花生', 'Gōngbǎo jīdīng sānshíbā yuán, lǐmiàn yě yǒu huāshēng', 'Kung Pao chicken ¥38 — also has peanuts'),
        w('米饭 2元一碗', 'Mǐfàn liǎng yuán yì wǎn', 'Rice ¥2 a bowl'),
      ],
      fields: [
        {
          id: 'avoid', by: 'b', label: w('客人不吃什么？', 'Kèrén bù chī shénme?', 'What must the customer’s food leave out?'), type: 'multi',
          options: [
            o('peanut', '花生', 'huāshēng', 'peanuts'),
            o('coriander', '香菜', 'xiāngcài', 'coriander'),
            o('sesame', '芝麻', 'zhīma', 'sesame'),
            o('scallion', '葱花', 'cōnghuā', 'spring onion'),
            o('chilli', '辣椒', 'làjiāo', 'chilli'),
            o('egg', '鸡蛋', 'jīdàn', 'egg'),
          ],
          answer: ['peanut', 'coriander'],
        },
        { id: 'dishes', by: 'b', label: w('客人点了哪些菜？', 'Kèrén diǎn le nǎxiē cài?', 'Which dishes did the customer order?'), type: 'multi', options: [DISH.koushuiji, DISH.fanqie, DISH.gongbao, DISH.mapo, DISH.qingcai], answer: ['koushuiji', 'fanqie'] },
        { id: 'rice', by: 'b', label: w('要几碗米饭？', 'Yào jǐ wǎn mǐfàn?', 'How many bowls of rice?'), type: 'number', unit: RICE_BOWLS, answer: '0' },
        { id: 'other_peanut', by: 'a', label: w('菜单上还有哪个菜有花生？', 'Càidān shang hái yǒu nǎge cài yǒu huāshēng?', 'Which other dish on the menu has peanuts?'), type: 'choice', options: [DISH.gongbao, DISH.mapo, DISH.yuxiang, DISH.huiguo, DISH.qingcai], answer: 'gongbao' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '52' },
      ],
    },
  ],
};

// ───────────────────────────── 🧋 点奶茶 Milk tea & coffee ─────────────────────────────

const SIZE = [
  o('large', '大杯', 'dà bēi', 'large'),
  o('medium', '中杯', 'zhōng bēi', 'medium'),
  o('small', '小杯', 'xiǎo bēi', 'small'),
];

const SUGAR = [
  o('full', '全糖', 'quán táng', 'full sugar'),
  o('half', '半糖', 'bàn táng', 'half sugar'),
  o('less', '少糖', 'shǎo táng', 'less sugar'),
  o('none', '无糖', 'wú táng', 'no sugar'),
];

const ICE = [
  o('normal', '正常冰', 'zhèngcháng bīng', 'normal ice'),
  o('less', '少冰', 'shǎo bīng', 'less ice'),
  o('no_ice', '去冰', 'qù bīng', 'no ice'),
  o('hot', '热的', 'rè de', 'hot'),
];

const TOPPING = {
  pearls: o('pearls', '珍珠', 'zhēnzhū', 'pearls'),
  coconut: o('coconut', '椰果', 'yēguǒ', 'coconut jelly'),
  pudding: o('pudding', '布丁', 'bùdīng', 'pudding'),
  redbean: o('redbean', '红豆', 'hóngdòu', 'red beans'),
  taro: o('taro', '芋圆', 'yùyuán', 'taro balls'),
};

const PICKUP = w('取餐号是多少？', 'Qǔcān hào shì duōshao?', 'What’s your pickup number?');
const CUPS = w('杯', 'bēi', 'cups');

const MILK_TEA: ScenarioSpec = {
  id: 'sc-milk-tea',
  kind: 'scenario',
  title: 'Order a milk tea',
  title_zh: '点奶茶',
  level: 'elementary',
  topic: 'Drinks',
  summary: 'One orders drinks from an English task card — size, sugar, ice, toppings — the other serves with the price list, today’s deals and what’s run out.',
  role_names: { a: 'Customer', b: 'Server' },
  tutor_role: 'b',
  emoji: '🧋',
  category: 'food',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('店员', 'diànyuán', 'Server') },
  setup: {
    a: w('你在一家奶茶店买喝的。', 'Nǐ zài yì jiā nǎichádiàn mǎi hē de.', 'You’re buying drinks at a milk-tea shop.'),
    b: w('你是店员。价格、优惠和今天没有的东西都在你这儿。', 'Nǐ shì diànyuán. Jiàgé, yōuhuì hé jīntiān méiyǒu de dōngxi dōu zài nǐ zhèr.', 'You’re the server. You have the prices, the deals and what’s run out today.'),
  },
  phrases: {
    a: [
      w('一杯大杯的奶茶，七分糖，少冰。', 'Yì bēi dà bēi de nǎichá, qī fēn táng, shǎo bīng.', 'A large milk tea, 70% sugar, less ice.'),
      w('我要一杯热拿铁。', 'Wǒ yào yì bēi rè nátiě.', 'A hot latte, please.'),
      w('加珍珠。', 'Jiā zhēnzhū.', 'With pearls.'),
      w('大杯多少钱？', 'Dà bēi duōshao qián?', 'How much is a large?'),
      w('今天有什么优惠吗？', 'Jīntiān yǒu shénme yōuhuì ma?', 'Are there any deals today?'),
      w('带走。', 'Dàizǒu.', 'To take away.'),
      w('我的取餐号是多少？', 'Wǒ de qǔcān hào shì duōshao?', 'What’s my pickup number?'),
    ],
    b: [
      w('您好，喝点儿什么？', 'Nín hǎo, hē diǎnr shénme?', 'Hello, what would you like?'),
      w('要大杯还是中杯？', 'Yào dà bēi háishi zhōng bēi?', 'Large or medium?'),
      w('甜度呢？全糖、半糖、少糖还是无糖？', 'Tiándù ne? Quán táng, bàn táng, shǎo táng háishi wú táng?', 'How sweet? Full, half, less or no sugar?'),
      w('要冰的还是热的？', 'Yào bīng de háishi rè de?', 'Iced or hot?'),
      w('要加料吗？', 'Yào jiā liào ma?', 'Any toppings?'),
      w('不好意思，珍珠没有了。', 'Bù hǎoyìsi, zhēnzhū méiyǒu le.', 'Sorry, we’re out of pearls.'),
      w('在这儿喝还是带走？', 'Zài zhèr hē háishi dàizǒu?', 'For here or to take away?'),
      w('您的取餐号是八十八号。', 'Nín de qǔcān hào shì bāshíbā hào.', 'Your pickup number is 88.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('一杯大杯奶茶', 'yì bēi dà bēi nǎichá', 'One large milk tea'),
      card: [
        l('🧋', '点一杯大杯奶茶，少糖，去冰。', 'Diǎn yì bēi dà bēi nǎichá, shǎo táng, qù bīng.', 'Order 1 large milk tea, less sugar, no ice.'),
        l('⚫', '加珍珠。', 'Jiā zhēnzhū.', 'Add pearls.'),
        l('💰', '问一共多少钱，还有你的取餐号。', 'Wèn yígòng duōshao qián, hái yǒu nǐ de qǔcān hào.', 'Find out the total and your pickup number.'),
      ],
      console: [
        l('🧋', '奶茶：大杯15元，中杯12元', 'Nǎichá: dà bēi shíwǔ yuán, zhōng bēi shí\'èr yuán', 'Milk tea: large ¥15, medium ¥12'),
        w('加珍珠多2元', 'Jiā zhēnzhū duō liǎng yuán', 'Pearls: ¥2 extra'),
        w('加布丁多3元', 'Jiā bùdīng duō sān yuán', 'Pudding: ¥3 extra'),
        l('🔢', '取餐号：36', 'Qǔcān hào: sānshíliù', 'Pickup number: 36'),
      ],
      fields: [
        { id: 'size', by: 'b', label: w('要多大杯？', 'Yào duō dà bēi?', 'What size?'), type: 'choice', options: SIZE, answer: 'large' },
        { id: 'sugar', by: 'b', label: w('甜度？', 'Tiándù?', 'How sweet?'), type: 'choice', options: SUGAR, answer: 'less' },
        { id: 'ice', by: 'b', label: w('冰呢？', 'Bīng ne?', 'What about ice?'), type: 'choice', options: ICE, answer: 'no_ice' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '17' },
        { id: 'pickup', by: 'a', label: PICKUP, type: 'number', answer: '36' },
      ],
    },
    {
      id: 'r2',
      title: w('珍珠没有了', 'zhēnzhū méiyǒu le', 'Out of pearls'),
      card: [
        l('🧋', '点两杯中杯奶茶，都要半糖。', 'Diǎn liǎng bēi zhōng bēi nǎichá, dōu yào bàn táng.', 'Order 2 medium milk teas, both half sugar.'),
        l('⚫', '都加珍珠。没有珍珠的话，就加椰果。', 'Dōu jiā zhēnzhū. Méiyǒu zhēnzhū dehuà, jiù jiā yēguǒ.', 'Pearls in both. If there are no pearls, have coconut jelly instead.'),
        l('💰', '问一共多少钱，还有你的取餐号。', 'Wèn yígòng duōshao qián, hái yǒu nǐ de qǔcān hào.', 'Find out the total and your pickup number.'),
      ],
      console: [
        w('中杯奶茶 12元', 'Zhōng bēi nǎichá shí\'èr yuán', 'Medium milk tea ¥12'),
        l('❌', '珍珠今天卖完了', 'Zhēnzhū jīntiān mài wán le', 'Pearls: sold out today'),
        w('加椰果多1元，加布丁多3元', 'Jiā yēguǒ duō yì yuán, jiā bùdīng duō sān yuán', 'Coconut jelly ¥1 extra, pudding ¥3 extra'),
        l('🔢', '取餐号：52', 'Qǔcān hào: wǔshí\'èr', 'Pickup number: 52'),
      ],
      fields: [
        { id: 'cups', by: 'b', label: w('要几杯？', 'Yào jǐ bēi?', 'How many cups?'), type: 'number', unit: CUPS, answer: '2' },
        { id: 'sugar', by: 'b', label: w('甜度？', 'Tiándù?', 'How sweet?'), type: 'choice', options: SUGAR, answer: 'half' },
        { id: 'topping', by: 'b', label: w('最后加什么料？', 'Zuìhòu jiā shénme liào?', 'Which topping in the end?'), type: 'choice', options: [TOPPING.pearls, TOPPING.coconut, TOPPING.pudding, TOPPING.redbean], answer: 'coconut' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '26' },
        { id: 'pickup', by: 'a', label: PICKUP, type: 'number', answer: '52' },
      ],
    },
    {
      id: 'r3',
      title: w('热拿铁和冰美式', 'rè nátiě hé bīng měishì', 'A hot latte and an iced Americano'),
      card: [
        l('☕', '你在咖啡店。给自己点一杯大杯热拿铁。', 'Nǐ zài kāfēidiàn. Gěi zìjǐ diǎn yì bēi dà bēi rè nátiě.', 'You’re in a café. Order a large hot latte for yourself.'),
        l('🧊', '给朋友点一杯中杯冰美式，正常冰。', 'Gěi péngyou diǎn yì bēi zhōng bēi bīng měishì, zhèngcháng bīng.', 'And a medium iced Americano for your friend, normal ice.'),
        l('🚫', '两杯都不加糖。', 'Liǎng bēi dōu bù jiā táng.', 'No sugar in either.'),
        l('💰', '问一共多少钱，还有取餐号。', 'Wèn yígòng duōshao qián, hái yǒu qǔcān hào.', 'Find out the total and your pickup number.'),
      ],
      console: [
        w('拿铁：大杯28元，中杯24元', 'Nátiě: dà bēi èrshíbā yuán, zhōng bēi èrshísì yuán', 'Latte: large ¥28, medium ¥24'),
        w('美式：大杯22元，中杯18元', 'Měishì: dà bēi èrshí\'èr yuán, zhōng bēi shíbā yuán', 'Americano: large ¥22, medium ¥18'),
        l('🎉', '今天第二杯半价，便宜的那杯算半价', 'Jīntiān dì èr bēi bànjià, piányi de nà bēi suàn bànjià', 'Today the second drink is half price — the cheaper one'),
        l('🔢', '取餐号：108', 'Qǔcān hào: yāo líng bā', 'Pickup number: 108'),
      ],
      fields: [
        { id: 'latte_size', by: 'b', label: w('拿铁要多大杯？', 'Nátiě yào duō dà bēi?', 'What size latte?'), type: 'choice', options: SIZE, answer: 'large' },
        { id: 'americano_ice', by: 'b', label: w('美式要冰的还是热的？', 'Měishì yào bīng de háishi rè de?', 'Iced or hot Americano?'), type: 'choice', options: ICE, answer: 'normal' },
        { id: 'sugar', by: 'b', label: w('加糖吗？', 'Jiā táng ma?', 'Any sugar?'), type: 'choice', options: SUGAR, answer: 'none' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '37' },
        { id: 'pickup', by: 'a', label: PICKUP, type: 'number', answer: '108' },
      ],
    },
    {
      id: 'r4',
      title: w('嗓子疼，要温的', 'sǎngzi téng, yào wēn de', 'A sore throat — make it warm'),
      card: [
        l('🍋', '点一杯大杯柠檬茶，无糖。', 'Diǎn yì bēi dà bēi níngméngchá, wú táng.', 'Order a large lemon tea, no sugar.'),
        l('🤒', '你嗓子疼，不要冰的，要温的。', 'Nǐ sǎngzi téng, bú yào bīng de, yào wēn de.', 'You’ve got a sore throat: not iced — ask for it warm.'),
        l('🟣', '加芋圆。', 'Jiā yùyuán.', 'Add taro balls.'),
        l('🪑', '在店里喝，不带走。问一共多少钱和取餐号。', 'Zài diàn lǐ hē, bú dàizǒu. Wèn yígòng duōshao qián hé qǔcān hào.', 'You’re drinking it here, not taking it away. Find out the total and your pickup number.'),
      ],
      console: [
        w('柠檬茶：大杯16元，中杯13元', 'Níngméngchá: dà bēi shíliù yuán, zhōng bēi shísān yuán', 'Lemon tea: large ¥16, medium ¥13'),
        w('柠檬茶有冰的和温的，没有热的', 'Níngméngchá yǒu bīng de hé wēn de, méiyǒu rè de', 'Lemon tea comes iced or warm — not hot'),
        w('加芋圆多4元', 'Jiā yùyuán duō sì yuán', 'Taro balls: ¥4 extra'),
        l('🔢', '取餐号：77', 'Qǔcān hào: qīshíqī', 'Pickup number: 77'),
      ],
      fields: [
        {
          id: 'temp', by: 'b', label: w('要冰的还是温的？', 'Yào bīng de háishi wēn de?', 'Iced or warm?'), type: 'choice',
          options: [
            o('normal', '正常冰', 'zhèngcháng bīng', 'normal ice'),
            o('less', '少冰', 'shǎo bīng', 'less ice'),
            o('no_ice', '去冰', 'qù bīng', 'no ice'),
            o('warm', '温的', 'wēn de', 'warm'),
            o('hot', '热的', 'rè de', 'hot'),
          ],
          answer: 'warm',
        },
        {
          id: 'where', by: 'b', label: w('在这儿喝还是带走？', 'Zài zhèr hē háishi dàizǒu?', 'For here or to take away?'), type: 'choice',
          options: [
            o('here', '在这儿喝', 'zài zhèr hē', 'for here'),
            o('takeaway', '带走', 'dàizǒu', 'to take away'),
            o('delivery', '送外卖', 'sòng wàimài', 'delivery'),
          ],
          answer: 'here',
        },
        { id: 'topping', by: 'b', label: w('加什么料？', 'Jiā shénme liào?', 'Which topping?'), type: 'choice', options: [TOPPING.taro, TOPPING.pearls, TOPPING.redbean, TOPPING.pudding], answer: 'taro' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '20' },
        { id: 'pickup', by: 'a', label: PICKUP, type: 'number', answer: '77' },
      ],
    },
    {
      id: 'r5',
      title: w('给同事带奶茶', 'gěi tóngshì dài nǎichá', 'A tea run for the office'),
      card: [
        l('👥', '给同事买四杯中杯奶茶，都要半糖。', 'Gěi tóngshì mǎi sì bēi zhōng bēi nǎichá, dōu yào bàn táng.', 'Buy 4 medium milk teas for your colleagues, all half sugar.'),
        l('🎉', '问问买几杯有没有优惠。', 'Wènwen mǎi jǐ bēi yǒu méiyǒu yōuhuì.', 'Ask if there’s a deal for buying several.'),
        l('🛍️', '带走，要一个袋子。', 'Dàizǒu, yào yí gè dàizi.', 'Take them away, and ask for one carrier bag.'),
        l('💰', '问一共多少钱。', 'Wèn yígòng duōshao qián.', 'Find out the total.'),
      ],
      console: [
        w('中杯奶茶 12元', 'Zhōng bēi nǎichá shí\'èr yuán', 'Medium milk tea ¥12'),
        l('🎉', '今天买三杯送一杯', 'Jīntiān mǎi sān bēi sòng yì bēi', 'Today: buy three, get one free'),
        w('袋子 1元一个', 'Dàizi yì yuán yí gè', 'Bags ¥1 each'),
        l('🔢', '取餐号：19', 'Qǔcān hào: shíjiǔ', 'Pickup number: 19'),
      ],
      fields: [
        { id: 'cups', by: 'b', label: w('要几杯？', 'Yào jǐ bēi?', 'How many cups?'), type: 'number', unit: CUPS, answer: '4' },
        { id: 'sugar', by: 'b', label: w('甜度？', 'Tiándù?', 'How sweet?'), type: 'choice', options: SUGAR, answer: 'half' },
        {
          id: 'bag', by: 'b', label: w('要袋子吗？', 'Yào dàizi ma?', 'Bags?'), type: 'choice',
          options: [
            o('one', '一个袋子', 'yí gè dàizi', 'one bag'),
            o('two', '两个袋子', 'liǎng gè dàizi', 'two bags'),
            o('none', '不要袋子', 'bú yào dàizi', 'no bag'),
          ],
          answer: 'one',
        },
        {
          id: 'deal', by: 'a', label: w('今天有什么优惠？', 'Jīntiān yǒu shénme yōuhuì?', 'What’s today’s deal?'), type: 'choice',
          options: [
            o('buy3get1', '买三送一', 'mǎi sān sòng yī', 'buy three, get one free'),
            o('second_half', '第二杯半价', 'dì èr bēi bànjià', 'second drink half price'),
            o('ten_off', '打九折', 'dǎ jiǔ zhé', '10% off'),
            o('none', '没有优惠', 'méiyǒu yōuhuì', 'no deal'),
          ],
          answer: 'buy3get1',
        },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '37' },
      ],
    },
  ],
};

// ───────────────────────────── 🛵 打电话叫外卖 Food delivery by phone ─────────────────────────────

const BUILDING = w('号楼', 'hào lóu', 'building no.');

const DELIVERY: ScenarioSpec = {
  id: 'sc-food-delivery',
  kind: 'scenario',
  title: 'Order a delivery by phone',
  title_zh: '打电话叫外卖',
  level: 'intermediate',
  topic: 'Food delivery',
  summary: 'One phones a small restaurant with an English task card — the food, the building, the room, the gate code, where to leave it — the other takes the order with the prices and how long it will take.',
  role_names: { a: 'Customer', b: 'Restaurant' },
  tutor_role: 'b',
  emoji: '🛵',
  category: 'food',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('饭馆', 'fànguǎn', 'Restaurant') },
  setup: {
    a: w('你在家，给附近的饭馆打电话叫外卖。', 'Nǐ zài jiā, gěi fùjìn de fànguǎn dǎ diànhuà jiào wàimài.', 'You’re at home, phoning a restaurant nearby to order a delivery.'),
    b: w('你在饭馆接外卖电话。价格、配送费和送到要多久都在你这儿。', 'Nǐ zài fànguǎn jiē wàimài diànhuà. Jiàgé, pèisòngfèi hé sòngdào yào duōjiǔ dōu zài nǐ zhèr.', 'You take delivery orders at the restaurant. You have the prices, the delivery fee and how long it takes.'),
  },
  phrases: {
    a: [
      w('喂，你好，我想叫个外卖。', 'Wéi, nǐ hǎo, wǒ xiǎng jiào gè wàimài.', 'Hello, I’d like to order a delivery.'),
      w('我住六号楼三单元九零四。', 'Wǒ zhù liù hào lóu sān dānyuán jiǔ líng sì.', 'I live in Building 6, Unit 3, Room 904.'),
      w('楼下门禁密码是一三五七。', 'Lóuxià ménjìn mìmǎ shì yāo sān wǔ qī.', 'The door code downstairs is 1357.'),
      w('外卖放在门口就行。', 'Wàimài fàng zài ménkǒu jiù xíng.', 'Just leave it outside the door.'),
      w('大概多长时间能送到？', 'Dàgài duō cháng shíjiān néng sòngdào?', 'Roughly how long will it take?'),
      w('加上配送费一共多少钱？', 'Jiāshang pèisòngfèi yígòng duōshao qián?', 'How much is it altogether, with delivery?'),
      w('我手机尾号是二九四六。', 'Wǒ shǒujī wěihào shì èr jiǔ sì liù.', 'My phone number ends in 2946.'),
    ],
    b: [
      w('您好，请问要点什么？', 'Nín hǎo, qǐngwèn yào diǎn shénme?', 'Hello, what would you like to order?'),
      w('送到哪儿？', 'Sòng dào nǎr?', 'Where should we deliver it?'),
      w('几号楼几单元？', 'Jǐ hào lóu jǐ dānyuán?', 'Which building and which unit?'),
      w('楼下有门禁吗？', 'Lóuxià yǒu ménjìn ma?', 'Is there a door code downstairs?'),
      w('您手机尾号是多少？', 'Nín shǒujī wěihào shì duōshao?', 'What are the last four digits of your phone?'),
      w('配送费三块。', 'Pèisòngfèi sān kuài.', 'Delivery is ¥3.'),
      w('大概三十五分钟送到。', 'Dàgài sānshíwǔ fēnzhōng sòngdào.', 'It’ll be there in about thirty-five minutes.'),
      w('不好意思，让您久等了。', 'Bù hǎoyìsi, ràng nín jiǔ děng le.', 'Sorry to keep you waiting.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('炒饭和酸辣汤', 'chǎofàn hé suānlàtāng', 'Fried rice and soup'),
      card: [
        l('📞', '给饭馆打电话，点一份蛋炒饭和一份酸辣汤。', 'Gěi fànguǎn dǎ diànhuà, diǎn yí fèn dànchǎofàn hé yí fèn suānlàtāng.', 'Phone the restaurant and order 1 egg fried rice and 1 hot and sour soup.'),
        l('🏢', '地址：阳光小区3号楼2单元1502。', 'Dìzhǐ: Yángguāng Xiǎoqū sān hào lóu èr dānyuán yāo wǔ líng èr.', 'Address: Yángguāng Xiǎoqū (Sunshine Estate), Building 3, Unit 2, Room 1502.'),
        l('🔐', '楼下门禁密码是2580。', 'Lóuxià ménjìn mìmǎ shì èr wǔ bā líng.', 'The door code downstairs is 2580.'),
        l('⏱️', '问要多长时间，加上配送费一共多少钱。', 'Wèn yào duō cháng shíjiān, jiāshang pèisòngfèi yígòng duōshao qián.', 'Ask how long it will take and the total with delivery.'),
      ],
      console: [
        w('蛋炒饭 18元', 'Dànchǎofàn shíbā yuán', 'Egg fried rice ¥18'),
        w('酸辣汤 12元', 'Suānlàtāng shí\'èr yuán', 'Hot and sour soup ¥12'),
        l('🛵', '配送费 5元', 'Pèisòngfèi wǔ yuán', 'Delivery fee ¥5'),
        l('⏱️', '现在单子多，大概40分钟送到', 'Xiànzài dānzi duō, dàgài sìshí fēnzhōng sòngdào', 'Busy right now — about 40 minutes'),
      ],
      fields: [
        { id: 'building', by: 'b', label: w('几号楼？', 'Jǐ hào lóu?', 'Which building?'), type: 'number', unit: BUILDING, answer: '3' },
        { id: 'room', by: 'b', label: w('房间号是多少？', 'Fángjiān hào shì duōshao?', 'Room number?'), type: 'number', digits: true, answer: '1502' },
        { id: 'code', by: 'b', label: w('门禁密码是多少？', 'Ménjìn mìmǎ shì duōshao?', 'Door code?'), type: 'number', digits: true, answer: '2580' },
        { id: 'minutes', by: 'a', label: w('多长时间送到？', 'Duō cháng shíjiān sòngdào?', 'How long until it arrives?'), type: 'number', unit: MINUTES, answer: '40' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '35' },
      ],
    },
    {
      id: 'r2',
      title: w('放在门口就行', 'fàng zài ménkǒu jiù xíng', 'Just leave it at the door'),
      card: [
        l('🥟', '点两份猪肉白菜饺子。', 'Diǎn liǎng fèn zhūròu báicài jiǎozi.', 'Order 2 portions of pork and cabbage dumplings.'),
        l('🏢', '地址：江边花园12号楼803。', 'Dìzhǐ: Jiāngbiān Huāyuán shí\'èr hào lóu bā líng sān.', 'Address: Jiāngbiān Huāyuán (Riverside Gardens), Building 12, Room 803.'),
        l('💻', '你要开视频会议：外卖放在门口就行，别敲门。', 'Nǐ yào kāi shìpín huìyì: wàimài fàng zài ménkǒu jiù xíng, bié qiāo mén.', 'You’ll be in a video meeting: they should leave it at the door and not knock.'),
        l('📱', '你的手机尾号是4671。', 'Nǐ de shǒujī wěihào shì sì liù qī yāo.', 'Your phone number ends in 4671.'),
        l('⏱️', '问一共多少钱，多长时间送到。', 'Wèn yígòng duōshao qián, duō cháng shíjiān sòngdào.', 'Ask the total and how long it will take.'),
      ],
      console: [
        w('猪肉白菜饺子 22元一份，一份15个', 'Zhūròu báicài jiǎozi èrshí\'èr yuán yí fèn, yí fèn shíwǔ gè', 'Pork and cabbage dumplings ¥22 a portion, 15 per portion'),
        l('🛵', '配送费 5元，满40元免配送费', 'Pèisòngfèi wǔ yuán, mǎn sìshí yuán miǎn pèisòngfèi', 'Delivery ¥5 — free on orders of ¥40 or more'),
        l('⏱️', '大概半个小时送到', 'Dàgài bàn gè xiǎoshí sòngdào', 'About half an hour'),
      ],
      fields: [
        { id: 'building', by: 'b', label: w('几号楼？', 'Jǐ hào lóu?', 'Which building?'), type: 'number', unit: BUILDING, answer: '12' },
        {
          id: 'drop', by: 'b', label: w('外卖怎么交给顾客？', 'Wàimài zěnme jiāo gěi gùkè?', 'How should the food be handed over?'), type: 'choice',
          options: [
            o('door', '放在门口，别敲门', 'fàng zài ménkǒu, bié qiāo mén', 'leave it at the door, don’t knock'),
            o('knock', '敲门，当面给', 'qiāo mén, dāngmiàn gěi', 'knock and hand it over'),
            o('call', '到楼下打电话', 'dào lóuxià dǎ diànhuà', 'call from downstairs'),
            o('guard', '放在门卫', 'fàng zài ménwèi', 'leave it with the guard'),
          ],
          answer: 'door',
        },
        { id: 'phone', by: 'b', label: w('手机尾号是多少？', 'Shǒujī wěihào shì duōshao?', 'Last four digits of the phone?'), type: 'number', digits: true, answer: '4671' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '44' },
        { id: 'minutes', by: 'a', label: w('多长时间送到？', 'Duō cháng shíjiān sòngdào?', 'How long until it arrives?'), type: 'number', unit: MINUTES, answer: '30' },
      ],
    },
    {
      id: 'r3',
      title: w('小区北门进', 'xiǎoqū běi mén jìn', 'In through the north gate'),
      card: [
        l('🍜', '点一碗牛肉面，要特辣，再要一瓶可乐。', 'Diǎn yì wǎn niúròumiàn, yào tè là, zài yào yì píng kělè.', 'Order a bowl of beef noodles, extra hot, and a bottle of cola.'),
        l('🏢', '地址：绿湖小区7号楼1单元601。', 'Dìzhǐ: Lǜhú Xiǎoqū qī hào lóu yī dānyuán liù líng yāo.', 'Address: Lǜhú Xiǎoqū (Green Lake Estate), Building 7, Unit 1, Room 601.'),
        l('🚧', '南门不让外卖进，要走北门，门禁密码是3916。', 'Nán mén bú ràng wàimài jìn, yào zǒu běi mén, ménjìn mìmǎ shì sān jiǔ yāo liù.', 'Riders can’t get in at the south gate: they must use the north gate, code 3916.'),
        l('⏱️', '问一共多少钱，多长时间送到。', 'Wèn yígòng duōshao qián, duō cháng shíjiān sòngdào.', 'Ask the total and how long it will take.'),
      ],
      console: [
        w('牛肉面 26元', 'Niúròumiàn èrshíliù yuán', 'Beef noodles ¥26'),
        w('可乐 4元一瓶', 'Kělè sì yuán yì píng', 'Cola ¥4 a bottle'),
        l('🛵', '配送费 4元', 'Pèisòngfèi sì yuán', 'Delivery fee ¥4'),
        l('⏱️', '大概25分钟送到', 'Dàgài èrshíwǔ fēnzhōng sòngdào', 'About 25 minutes'),
      ],
      fields: [
        { id: 'spice', by: 'b', label: w('要什么辣度？', 'Yào shénme làdù?', 'How spicy?'), type: 'choice', options: SPICE, answer: 'hot' },
        {
          id: 'gate', by: 'b', label: w('从小区哪个门进？', 'Cóng xiǎoqū nǎge mén jìn?', 'Which gate of the estate?'), type: 'choice',
          options: [
            o('north', '北门', 'běi mén', 'the north gate'),
            o('south', '南门', 'nán mén', 'the south gate'),
            o('east', '东门', 'dōng mén', 'the east gate'),
            o('west', '西门', 'xī mén', 'the west gate'),
          ],
          answer: 'north',
        },
        { id: 'code', by: 'b', label: w('门禁密码是多少？', 'Ménjìn mìmǎ shì duōshao?', 'Gate code?'), type: 'number', digits: true, answer: '3916' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '34' },
        { id: 'minutes', by: 'a', label: w('多长时间送到？', 'Duō cháng shíjiān sòngdào?', 'How long until it arrives?'), type: 'number', unit: MINUTES, answer: '25' },
      ],
    },
    {
      id: 'r4',
      title: w('外卖还没到', 'wàimài hái méi dào', 'Where’s my food?'),
      card: [
        l('😤', '你五十分钟以前点的外卖还没到，打电话问问。', 'Nǐ wǔshí fēnzhōng yǐqián diǎn de wàimài hái méi dào, dǎ diànhuà wènwen.', 'You ordered 50 minutes ago and the food still hasn’t come. Phone the restaurant.'),
        l('📱', '你的手机尾号是0839。', 'Nǐ de shǒujī wěihào shì líng bā sān jiǔ.', 'Your phone number ends in 0839.'),
        l('🏢', '送到5号楼1203。', 'Sòng dào wǔ hào lóu yāo èr líng sān.', 'It should come to Building 5, Room 1203.'),
        l('❓', '问出了什么问题，还要多久，他们怎么补偿你。', 'Wèn chū le shénme wèntí, hái yào duōjiǔ, tāmen zěnme bǔcháng nǐ.', 'Find out what went wrong, how much longer it will be, and what they’ll do to make up for it.'),
      ],
      console: [
        l('🔎', '查到这个单子了：骑手送错了，送到了15号楼', 'Chá dào zhège dānzi le: qíshǒu sòng cuò le, sòng dào le shíwǔ hào lóu', 'Found the order: the rider went to the wrong place — Building 15'),
        l('⏱️', '骑手说还要10分钟', 'Qíshǒu shuō hái yào shí fēnzhōng', 'The rider says 10 more minutes'),
        l('🎁', '可以送他一瓶饮料，表示歉意', 'Kěyǐ sòng tā yì píng yǐnliào, biǎoshì qiànyì', 'You can give him a free drink to say sorry'),
      ],
      fields: [
        { id: 'phone', by: 'b', label: w('手机尾号是多少？', 'Shǒujī wěihào shì duōshao?', 'Last four digits of the phone?'), type: 'number', digits: true, answer: '0839' },
        { id: 'room', by: 'b', label: w('房间号是多少？', 'Fángjiān hào shì duōshao?', 'Room number?'), type: 'number', digits: true, answer: '1203' },
        { id: 'wrong_building', by: 'a', label: w('骑手送到了几号楼？', 'Qíshǒu sòng dào le jǐ hào lóu?', 'Which building did the rider go to?'), type: 'number', unit: BUILDING, answer: '15' },
        { id: 'minutes', by: 'a', label: w('还要多长时间？', 'Hái yào duō cháng shíjiān?', 'How much longer?'), type: 'number', unit: MINUTES, answer: '10' },
        {
          id: 'sorry', by: 'a', label: w('饭馆怎么补偿？', 'Fànguǎn zěnme bǔcháng?', 'What does the restaurant offer to make up for it?'), type: 'choice',
          options: [
            o('drink', '送一瓶饮料', 'sòng yì píng yǐnliào', 'a free drink'),
            o('free_delivery', '免配送费', 'miǎn pèisòngfèi', 'free delivery'),
            o('discount', '打八折', 'dǎ bā zhé', '20% off'),
            o('nothing', '没有补偿', 'méiyǒu bǔcháng', 'nothing'),
          ],
          answer: 'drink',
        },
      ],
    },
    {
      id: 'r5',
      title: w('送到公司', 'sòng dào gōngsī', 'Lunch to the office'),
      card: [
        l('🍱', '给你和两个同事点三份红烧肉盒饭。', 'Gěi nǐ hé liǎng gè tóngshì diǎn sān fèn hóngshāoròu héfàn.', 'Order 3 braised pork lunch boxes for you and two colleagues.'),
        l('🏢', '送到公司：星光大厦18楼1806。', 'Sòng dào gōngsī: Xīngguāng Dàshà shíbā lóu yāo bā líng liù.', 'Deliver to your office: Xīngguāng Dàshà (Starlight Tower), 18th floor, Room 1806.'),
        l('🛗', '电梯要刷卡，让骑手放在一楼前台。', 'Diàntī yào shuākǎ, ràng qíshǒu fàng zài yī lóu qiántái.', 'The lifts need a card, so the rider should leave it at the ground-floor front desk.'),
        l('⏰', '问一共多少钱，几点能送到。', 'Wèn yígòng duōshao qián, jǐ diǎn néng sòngdào.', 'Ask the total and what time it will arrive.'),
      ],
      console: [
        w('红烧肉盒饭 28元一份', 'Hóngshāoròu héfàn èrshíbā yuán yí fèn', 'Braised pork lunch box ¥28'),
        l('🎉', '两份以上每份便宜3元', 'Liǎng fèn yǐshàng měi fèn piányi sān yuán', 'Two or more: ¥3 off each'),
        l('🛵', '配送费 6元', 'Pèisòngfèi liù yuán', 'Delivery fee ¥6'),
        l('⏰', '现在十二点，二十分钟以后送到', 'Xiànzài shí\'èr diǎn, èrshí fēnzhōng yǐhòu sòngdào', 'It’s 12:00 now — it’ll be there in 20 minutes'),
      ],
      fields: [
        { id: 'portions', by: 'b', label: w('要几份？', 'Yào jǐ fèn?', 'How many portions?'), type: 'number', unit: w('份', 'fèn', 'portions'), answer: '3' },
        { id: 'floor', by: 'b', label: w('几楼？', 'Jǐ lóu?', 'Which floor?'), type: 'number', unit: w('楼', 'lóu', 'floor'), answer: '18' },
        {
          id: 'drop', by: 'b', label: w('外卖放在哪儿？', 'Wàimài fàng zài nǎr?', 'Where should the food be left?'), type: 'choice',
          options: [
            o('front_desk', '一楼前台', 'yī lóu qiántái', 'the ground-floor front desk'),
            o('office_door', '办公室门口', 'bàngōngshì ménkǒu', 'outside the office'),
            o('lift', '电梯口', 'diàntī kǒu', 'by the lifts'),
            o('guard', '大门门卫', 'dàmén ménwèi', 'with the guard at the main gate'),
          ],
          answer: 'front_desk',
        },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '81' },
        { id: 'arrive', by: 'a', label: w('几点送到？', 'Jǐ diǎn sòngdào?', 'What time will it arrive?'), type: 'time', answer: '12:20' },
      ],
    },
  ],
};

// ───────────────────────────── 🥢 去朋友家吃饭 Dinner at a friend's home ─────────────────────────────

const LEAVE = w('客人几点走？', 'Kèrén jǐ diǎn zǒu?', 'What time does the guest leave?');

const DINNER: ScenarioSpec = {
  id: 'sc-dinner-guest',
  kind: 'scenario',
  title: 'Dinner at a friend’s home',
  title_zh: '去朋友家吃饭',
  level: 'intermediate',
  topic: 'Being a guest',
  summary: 'One is the dinner guest with an English card — what they can’t eat, what they’d like, when they must leave — the other is the host offering food and drink, who knows what’s in every dish.',
  role_names: { a: 'Guest', b: 'Host' },
  tutor_role: 'b',
  emoji: '🥢',
  category: 'food',
  roles: { a: w('客人', 'kèrén', 'Guest'), b: w('主人', 'zhǔrén', 'Host') },
  setup: {
    a: w('你去中国朋友家吃晚饭。', 'Nǐ qù Zhōngguó péngyou jiā chī wǎnfàn.', 'You’re having dinner at a Chinese friend’s home.'),
    b: w('你请朋友来家里吃晚饭。桌上有什么菜、菜里有什么，你都知道。', 'Nǐ qǐng péngyou lái jiā lǐ chī wǎnfàn. Zhuō shang yǒu shénme cài, cài lǐ yǒu shénme, nǐ dōu zhīdào.', 'You’ve invited a friend round for dinner. You know every dish on the table and what’s in it.'),
  },
  phrases: {
    a: [
      w('您太客气了，我吃饱了。', 'Nín tài kèqi le, wǒ chī bǎo le.', 'You’re too kind — I’m full.'),
      w('真好吃！这是怎么做的？', 'Zhēn hǎochī! Zhè shì zěnme zuò de?', 'Delicious! How did you make this?'),
      w('不好意思，我对海鲜过敏。', 'Bù hǎoyìsi, wǒ duì hǎixiān guòmǐn.', 'Sorry, I’m allergic to seafood.'),
      w('我不喝酒，喝点儿茶就行。', 'Wǒ bù hē jiǔ, hē diǎnr chá jiù xíng.', 'I don’t drink — some tea is fine.'),
      w('那我就不客气了。', 'Nà wǒ jiù bú kèqi le.', 'Then I’ll help myself.'),
      w('一点儿小礼物，请收下。', 'Yìdiǎnr xiǎo lǐwù, qǐng shōuxia.', 'A little something for you.'),
      w('时间不早了，我该走了。', 'Shíjiān bù zǎo le, wǒ gāi zǒu le.', 'It’s getting late — I should go.'),
      w('谢谢你的招待。', 'Xièxie nǐ de zhāodài.', 'Thank you for having me.'),
    ],
    b: [
      w('快请进，别客气！', 'Kuài qǐng jìn, bié kèqi!', 'Come in, make yourself at home!'),
      w('你喝点儿什么？茶还是啤酒？', 'Nǐ hē diǎnr shénme? Chá háishi píjiǔ?', 'What would you like to drink? Tea or beer?'),
      w('你有什么不吃的吗？', 'Nǐ yǒu shénme bù chī de ma?', 'Is there anything you don’t eat?'),
      w('尝尝这个，这是我的拿手菜。', 'Chángchang zhège, zhè shì wǒ de náshǒucài.', 'Try this — it’s my speciality.'),
      w('多吃点儿，别客气。', 'Duō chī diǎnr, bié kèqi.', 'Have some more, don’t be shy.'),
      w('再来一碗吧？', 'Zài lái yì wǎn ba?', 'Have another bowl?'),
      w('再坐一会儿吧！', 'Zài zuò yíhuìr ba!', 'Stay a little longer!'),
      w('路上小心，到家给我发个微信。', 'Lù shang xiǎoxīn, dào jiā gěi wǒ fā gè Wēixìn.', 'Take care on the way — message me when you’re home.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('第一次去朋友家', 'dì yī cì qù péngyou jiā', 'First visit'),
      card: [
        l('🦐', '你对虾过敏，不能吃虾。', 'Nǐ duì xiā guòmǐn, bù néng chī xiā.', 'You’re allergic to prawns and can’t eat them.'),
        l('🍵', '你不喝酒，喝茶就行。', 'Nǐ bù hē jiǔ, hē chá jiù xíng.', 'You don’t drink alcohol: tea is fine.'),
        l('🚇', '你晚上九点半得走，要赶地铁。', 'Nǐ wǎnshang jiǔ diǎn bàn děi zǒu, yào gǎn dìtiě.', 'You must leave at 9:30 pm to catch the subway.'),
        l('❓', '问哪个菜是主人的拿手菜，吃完饭还有什么。', 'Wèn nǎge cài shì zhǔrén de náshǒucài, chī wán fàn hái yǒu shénme.', 'Find out which dish is the host’s speciality, and what comes after dinner.'),
      ],
      console: [
        l('🍲', '今天做了：红烧鱼、油焖大虾、西红柿炒鸡蛋、拍黄瓜', 'Jīntiān zuò le: hóngshāoyú, yóumèn dàxiā, xīhóngshì chǎo jīdàn, pāi huánggua', 'Tonight: braised fish, braised prawns, tomato and egg, smashed cucumber'),
        l('⭐', '你的拿手菜是红烧鱼，鱼是早上在菜市场买的', 'Nǐ de náshǒucài shì hóngshāoyú, yú shì zǎoshang zài càishìchǎng mǎi de', 'Your speciality is the braised fish — bought at the market this morning'),
        l('🥤', '喝的有：啤酒、红酒、绿茶、橙汁', 'Hē de yǒu: píjiǔ, hóngjiǔ, lǜchá, chéngzhī', 'Drinks: beer, red wine, green tea, orange juice'),
        l('🍉', '吃完饭有西瓜', 'Chī wán fàn yǒu xīguā', 'Watermelon after dinner'),
      ],
      fields: [
        {
          id: 'allergy', by: 'b', label: w('客人对什么过敏？', 'Kèrén duì shénme guòmǐn?', 'What is the guest allergic to?'), type: 'choice',
          options: [o('prawn', '虾', 'xiā', 'prawns'), o('peanut', '花生', 'huāshēng', 'peanuts'), o('fish', '鱼', 'yú', 'fish'), o('egg', '鸡蛋', 'jīdàn', 'eggs'), o('milk', '牛奶', 'niúnǎi', 'milk')],
          answer: 'prawn',
        },
        {
          id: 'drink', by: 'b', label: w('客人喝什么？', 'Kèrén hē shénme?', 'What does the guest drink?'), type: 'choice',
          options: [o('beer', '啤酒', 'píjiǔ', 'beer'), o('wine', '红酒', 'hóngjiǔ', 'red wine'), o('tea', '绿茶', 'lǜchá', 'green tea'), o('juice', '橙汁', 'chéngzhī', 'orange juice')],
          answer: 'tea',
        },
        { id: 'leave', by: 'b', label: LEAVE, type: 'time', answer: '21:30' },
        {
          id: 'speciality', by: 'a', label: w('主人的拿手菜是什么？', 'Zhǔrén de náshǒucài shì shénme?', 'What’s the host’s speciality?'), type: 'choice',
          options: [o('fish', '红烧鱼', 'hóngshāoyú', 'braised fish'), o('prawns', '油焖大虾', 'yóumèn dàxiā', 'braised prawns'), o('tomato_egg', '西红柿炒鸡蛋', 'xīhóngshì chǎo jīdàn', 'tomato and egg'), o('cucumber', '拍黄瓜', 'pāi huánggua', 'smashed cucumber')],
          answer: 'fish',
        },
        {
          id: 'after', by: 'a', label: w('吃完饭有什么？', 'Chī wán fàn yǒu shénme?', 'What comes after dinner?'), type: 'choice',
          options: [o('watermelon', '西瓜', 'xīguā', 'watermelon'), o('mooncake', '月饼', 'yuèbing', 'mooncakes'), o('ice_cream', '冰淇淋', 'bīngqílín', 'ice cream'), o('cake', '蛋糕', 'dàngāo', 'cake')],
          answer: 'watermelon',
        },
      ],
    },
    {
      id: 'r2',
      title: w('我吃素', 'wǒ chī sù', 'I’m vegetarian'),
      card: [
        l('🥦', '你吃素，不吃肉，也不吃鱼。客气地告诉主人。', 'Nǐ chī sù, bù chī ròu, yě bù chī yú. Kèqi de gàosu zhǔrén.', 'You’re vegetarian — no meat, no fish. Tell the host politely.'),
        l('🎁', '你带了一盒茶叶当礼物。', 'Nǐ dài le yì hé cháyè dàng lǐwù.', 'You’ve brought a box of tea as a gift.'),
        l('🍺', '可以喝一杯啤酒。', 'Kěyǐ hē yì bēi píjiǔ.', 'You’re happy to have a glass of beer.'),
        l('🕙', '你晚上十点一刻要走。', 'Nǐ wǎnshang shí diǎn yí kè yào zǒu.', 'You need to leave at a quarter past ten.'),
        l('❓', '问哪些菜里没有肉。', 'Wèn nǎxiē cài lǐ méiyǒu ròu.', 'Find out which dishes have no meat.'),
      ],
      console: [
        w('麻婆豆腐里有肉末', 'Mápó dòufu lǐ yǒu ròumò', 'The mapo tofu has minced pork in it'),
        w('地三鲜：茄子、土豆、青椒，没有肉', 'Dìsānxiān: qiézi, tǔdòu, qīngjiāo, méiyǒu ròu', 'Dì sān xiān — aubergine, potato and green pepper, no meat'),
        w('清炒西兰花，没有肉', 'Qīngchǎo xīlánhuā, méiyǒu ròu', 'Stir-fried broccoli, no meat'),
        w('红烧排骨', 'Hóngshāo páigǔ', 'Braised spare ribs'),
        l('🥟', '饺子：一半是韭菜鸡蛋的，一半是猪肉白菜的', 'Jiǎozi: yíbàn shì jiǔcài jīdàn de, yíbàn shì zhūròu báicài de', 'Dumplings: half chive and egg, half pork and cabbage'),
      ],
      fields: [
        {
          id: 'diet', by: 'b', label: w('客人有什么不吃的？', 'Kèrén yǒu shénme bù chī de?', 'What doesn’t the guest eat?'), type: 'choice',
          options: [
            o('vegetarian', '不吃肉也不吃鱼', 'bù chī ròu yě bù chī yú', 'no meat and no fish'),
            o('no_spicy', '不吃辣', 'bù chī là', 'nothing spicy'),
            o('no_seafood', '不吃海鲜', 'bù chī hǎixiān', 'no seafood'),
            o('no_pork', '不吃猪肉', 'bù chī zhūròu', 'no pork'),
            o('anything', '什么都吃', 'shénme dōu chī', 'eats everything'),
          ],
          answer: 'vegetarian',
        },
        {
          id: 'gift', by: 'b', label: w('客人带了什么礼物？', 'Kèrén dài le shénme lǐwù?', 'What gift did the guest bring?'), type: 'choice',
          options: [o('tea', '茶叶', 'cháyè', 'tea'), o('fruit', '水果', 'shuǐguǒ', 'fruit'), o('wine', '红酒', 'hóngjiǔ', 'red wine'), o('flowers', '花', 'huā', 'flowers'), o('cake', '蛋糕', 'dàngāo', 'a cake')],
          answer: 'tea',
        },
        {
          id: 'drink', by: 'b', label: w('客人喝什么？', 'Kèrén hē shénme?', 'What does the guest drink?'), type: 'choice',
          options: [o('beer', '啤酒', 'píjiǔ', 'beer'), o('baijiu', '白酒', 'báijiǔ', 'baijiu'), o('tea', '茶', 'chá', 'tea'), o('cola', '可乐', 'kělè', 'cola')],
          answer: 'beer',
        },
        { id: 'leave', by: 'b', label: LEAVE, type: 'time', answer: '22:15' },
        {
          id: 'no_meat', by: 'a', label: w('哪些菜里没有肉？', 'Nǎxiē cài lǐ méiyǒu ròu?', 'Which dishes have no meat?'), type: 'multi',
          options: [
            o('mapo', '麻婆豆腐', 'mápó dòufu', 'mapo tofu'),
            o('disanxian', '地三鲜', 'dìsānxiān', 'aubergine, potato and pepper'),
            o('broccoli', '清炒西兰花', 'qīngchǎo xīlánhuā', 'stir-fried broccoli'),
            o('ribs', '红烧排骨', 'hóngshāo páigǔ', 'braised spare ribs'),
            o('chive_dumplings', '韭菜鸡蛋饺子', 'jiǔcài jīdàn jiǎozi', 'chive and egg dumplings'),
            o('pork_dumplings', '猪肉白菜饺子', 'zhūròu báicài jiǎozi', 'pork and cabbage dumplings'),
          ],
          answer: ['disanxian', 'broccoli', 'chive_dumplings'],
        },
      ],
    },
    {
      id: 'r3',
      title: w('我吃饱了', 'wǒ chī bǎo le', 'I’m full!'),
      card: [
        l('🍚', '你已经吃了两碗饭，吃饱了。主人再给，你也客气地说不要了。', 'Nǐ yǐjīng chī le liǎng wǎn fàn, chī bǎo le. Zhǔrén zài gěi, nǐ yě kèqi de shuō bú yào le.', 'You’ve had two bowls of rice and you’re full. If the host offers more, decline politely.'),
        l('🥣', '不过你想再喝一点儿汤。', 'Búguò nǐ xiǎng zài hē yìdiǎnr tāng.', 'But you’d like a little more soup.'),
        l('🌿', '你不吃香菜。', 'Nǐ bù chī xiāngcài.', 'You don’t eat coriander.'),
        l('✈️', '明天一早要坐飞机，你晚上八点四十五走。', 'Míngtiān yì zǎo yào zuò fēijī, nǐ wǎnshang bā diǎn sìshíwǔ zǒu.', 'You have an early flight tomorrow, so you leave at 8:45 pm.'),
        l('❓', '问汤是谁做的，做了多长时间。', 'Wèn tāng shì shéi zuò de, zuò le duō cháng shíjiān.', 'Ask who made the soup and how long it took.'),
      ],
      console: [
        l('🥣', '汤是你妈妈做的，炖了三个小时', 'Tāng shì nǐ māma zuò de, dùn le sān gè xiǎoshí', 'Your mum made the soup — it simmered for three hours'),
        w('还有很多饺子和米饭，你想让客人多吃点儿', 'Hái yǒu hěn duō jiǎozi hé mǐfàn, nǐ xiǎng ràng kèrén duō chī diǎnr', 'There are plenty of dumplings and rice left — you want the guest to eat more'),
        w('汤上面撒了葱花、香菜和胡椒，哪样不要都可以去掉', 'Tāng shàngmian sǎ le cōnghuā, xiāngcài hé hújiāo, nǎ yàng bú yào dōu kěyǐ qù diào', 'The soup is topped with spring onion, coriander and pepper — you can leave any of them out'),
      ],
      fields: [
        {
          id: 'wants', by: 'b', label: w('客人还想吃什么？', 'Kèrén hái xiǎng chī shénme?', 'What else does the guest want?'), type: 'choice',
          options: [o('soup', '汤', 'tāng', 'soup'), o('rice', '米饭', 'mǐfàn', 'rice'), o('dumplings', '饺子', 'jiǎozi', 'dumplings'), o('nothing', '什么都不要', 'shénme dōu bú yào', 'nothing')],
          answer: 'soup',
        },
        {
          id: 'avoid', by: 'b', label: w('客人不吃什么？', 'Kèrén bù chī shénme?', 'What doesn’t the guest eat?'), type: 'choice',
          options: [o('coriander', '香菜', 'xiāngcài', 'coriander'), o('scallion', '葱花', 'cōnghuā', 'spring onion'), o('pepper', '胡椒', 'hújiāo', 'pepper'), o('chilli', '辣椒', 'làjiāo', 'chilli')],
          answer: 'coriander',
        },
        { id: 'leave', by: 'b', label: LEAVE, type: 'time', answer: '20:45' },
        {
          id: 'cook', by: 'a', label: w('汤是谁做的？', 'Tāng shì shéi zuò de?', 'Who made the soup?'), type: 'choice',
          options: [o('mum', '主人的妈妈', 'zhǔrén de māma', 'the host’s mum'), o('host', '主人自己', 'zhǔrén zìjǐ', 'the host'), o('husband', '主人的丈夫', 'zhǔrén de zhàngfu', 'the host’s husband'), o('grandma', '主人的奶奶', 'zhǔrén de nǎinai', 'the host’s grandma')],
          answer: 'mum',
        },
        { id: 'hours', by: 'a', label: w('汤做了多长时间？', 'Tāng zuò le duō cháng shíjiān?', 'How long did the soup take?'), type: 'number', unit: w('小时', 'xiǎoshí', 'hours'), answer: '3' },
      ],
    },
    {
      id: 'r4',
      title: w('开车来的', 'kāichē lái de', 'You drove here'),
      card: [
        l('🍷', '你带了一瓶红酒当礼物。', 'Nǐ dài le yì píng hóngjiǔ dàng lǐwù.', 'You’ve brought a bottle of red wine as a gift.'),
        l('🥜', '你对花生过敏。', 'Nǐ duì huāshēng guòmǐn.', 'You’re allergic to peanuts.'),
        l('🚗', '你是开车来的，不能喝酒，想喝橙汁。', 'Nǐ shì kāichē lái de, bù néng hē jiǔ, xiǎng hē chéngzhī.', 'You drove here, so no alcohol: you’d like orange juice.'),
        l('🕘', '你九点要去接人，九点就得走。', 'Nǐ jiǔ diǎn yào qù jiē rén, jiǔ diǎn jiù děi zǒu.', 'You have to pick someone up, so you must leave at 9 pm.'),
        l('❓', '问哪些菜里有花生。', 'Wèn nǎxiē cài lǐ yǒu huāshēng.', 'Find out which dishes have peanuts in them.'),
      ],
      console: [
        w('宫保鸡丁：鸡肉、花生、辣椒', 'Gōngbǎo jīdīng: jīròu, huāshēng, làjiāo', 'Kung Pao chicken: chicken, peanuts, chillies'),
        w('凉拌菠菜：菠菜、芝麻、花生碎', 'Liángbàn bōcài: bōcài, zhīma, huāshēng suì', 'Spinach salad: spinach, sesame, crushed peanuts'),
        w('糖醋排骨：排骨、糖、醋、芝麻', 'Tángcù páigǔ: páigǔ, táng, cù, zhīma', 'Sweet and sour ribs: ribs, sugar, vinegar, sesame'),
        w('清蒸鱼：鱼、葱、姜', 'Qīngzhēng yú: yú, cōng, jiāng', 'Steamed fish: fish, spring onion, ginger'),
        l('🥤', '喝的有：啤酒、白酒、可乐、橙汁', 'Hē de yǒu: píjiǔ, báijiǔ, kělè, chéngzhī', 'Drinks: beer, baijiu, cola, orange juice'),
      ],
      fields: [
        {
          id: 'gift', by: 'b', label: w('客人带了什么礼物？', 'Kèrén dài le shénme lǐwù?', 'What gift did the guest bring?'), type: 'choice',
          options: [o('wine', '红酒', 'hóngjiǔ', 'red wine'), o('tea', '茶叶', 'cháyè', 'tea'), o('fruit', '水果', 'shuǐguǒ', 'fruit'), o('flowers', '花', 'huā', 'flowers'), o('chocolate', '巧克力', 'qiǎokèlì', 'chocolates')],
          answer: 'wine',
        },
        {
          id: 'allergy', by: 'b', label: w('客人对什么过敏？', 'Kèrén duì shénme guòmǐn?', 'What is the guest allergic to?'), type: 'choice',
          options: [o('peanut', '花生', 'huāshēng', 'peanuts'), o('sesame', '芝麻', 'zhīma', 'sesame'), o('fish', '鱼', 'yú', 'fish'), o('prawn', '虾', 'xiā', 'prawns'), o('egg', '鸡蛋', 'jīdàn', 'eggs')],
          answer: 'peanut',
        },
        {
          id: 'drink', by: 'b', label: w('客人喝什么？', 'Kèrén hē shénme?', 'What does the guest drink?'), type: 'choice',
          options: [o('beer', '啤酒', 'píjiǔ', 'beer'), o('baijiu', '白酒', 'báijiǔ', 'baijiu'), o('cola', '可乐', 'kělè', 'cola'), o('juice', '橙汁', 'chéngzhī', 'orange juice')],
          answer: 'juice',
        },
        { id: 'leave', by: 'b', label: LEAVE, type: 'time', answer: '21:00' },
        {
          id: 'peanut_dishes', by: 'a', label: w('哪些菜里有花生？', 'Nǎxiē cài lǐ yǒu huāshēng?', 'Which dishes have peanuts?'), type: 'multi',
          options: [
            o('gongbao', '宫保鸡丁', 'gōngbǎo jīdīng', 'Kung Pao chicken'),
            o('spinach', '凉拌菠菜', 'liángbàn bōcài', 'spinach salad'),
            o('ribs', '糖醋排骨', 'tángcù páigǔ', 'sweet and sour ribs'),
            o('fish', '清蒸鱼', 'qīngzhēng yú', 'steamed fish'),
          ],
          answer: ['gongbao', 'spinach'],
        },
      ],
    },
    {
      id: 'r5',
      title: w('再坐一会儿吧', 'zài zuò yíhuìr ba', 'Stay a little longer!'),
      card: [
        l('🕘', '现在九点了。说你该走了，明天要上班。', 'Xiànzài jiǔ diǎn le. Shuō nǐ gāi zǒu le, míngtiān yào shàngbān.', 'It’s 9 pm. Say you should go — you’ve got work tomorrow.'),
        l('🪑', '如果主人留你，就再坐半个小时。', 'Rúguǒ zhǔrén liú nǐ, jiù zài zuò bàn gè xiǎoshí.', 'If the host asks you to stay, stay half an hour more.'),
        l('🍉', '你想吃点儿水果，但是吃不下蛋糕了。', 'Nǐ xiǎng chī diǎnr shuǐguǒ, dànshì chī bu xià dàngāo le.', 'You’d like some fruit, but you’ve no room for cake.'),
        l('🚇', '问地铁站远不远，末班地铁几点。', 'Wèn dìtiězhàn yuǎn bu yuǎn, mòbān dìtiě jǐ diǎn.', 'Ask how far the subway station is and when the last train leaves.'),
      ],
      console: [
        l('🪑', '你想让客人再坐一会儿', 'Nǐ xiǎng ràng kèrén zài zuò yíhuìr', 'You want your guest to stay a bit longer'),
        l('🍰', '有切好的西瓜，还有你自己做的蛋糕', 'Yǒu qiē hǎo de xīguā, hái yǒu nǐ zìjǐ zuò de dàngāo', 'There’s sliced watermelon, and a cake you baked'),
        l('🚶', '地铁站走路十分钟', 'Dìtiězhàn zǒulù shí fēnzhōng', 'The subway station is a 10-minute walk'),
        l('🚇', '末班地铁是晚上十一点零五分', 'Mòbān dìtiě shì wǎnshang shíyī diǎn líng wǔ fēn', 'The last train is at 11:05 pm'),
      ],
      fields: [
        { id: 'leave', by: 'b', label: LEAVE, type: 'time', answer: '21:30' },
        {
          id: 'eats', by: 'b', label: w('客人吃了什么？', 'Kèrén chī le shénme?', 'What did the guest have?'), type: 'choice',
          options: [o('watermelon', '西瓜', 'xīguā', 'watermelon'), o('cake', '蛋糕', 'dàngāo', 'cake'), o('both', '西瓜和蛋糕', 'xīguā hé dàngāo', 'watermelon and cake'), o('neither', '都没吃', 'dōu méi chī', 'neither')],
          answer: 'watermelon',
        },
        { id: 'walk', by: 'a', label: w('走到地铁站要多长时间？', 'Zǒu dào dìtiězhàn yào duō cháng shíjiān?', 'How long is the walk to the subway?'), type: 'number', unit: MINUTES, answer: '10' },
        { id: 'last_train', by: 'a', label: w('末班地铁几点？', 'Mòbān dìtiě jǐ diǎn?', 'When is the last train?'), type: 'time', answer: '23:05' },
      ],
    },
  ],
};

// ───────────────────────────── 🍎 菜市场 Market & supermarket ─────────────────────────────

const PER_JIN = w('元一斤', 'yuán yì jīn', 'yuan a jin');

const MARKET: ScenarioSpec = {
  id: 'sc-wet-market',
  kind: 'scenario',
  title: 'Buy fruit & veg at the market',
  title_zh: '菜市场买东西',
  level: 'elementary',
  topic: 'Food shopping',
  summary: 'One shops from an English list — how many 斤 of what — the other runs the stall with the price per 斤, today’s deals and what’s sold out; both work out the total.',
  role_names: { a: 'Customer', b: 'Stallholder' },
  tutor_role: 'b',
  emoji: '🍎',
  category: 'shopping',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('摊主', 'tānzhǔ', 'Stallholder') },
  setup: {
    a: w('你在菜市场买水果和菜。', 'Nǐ zài càishìchǎng mǎi shuǐguǒ hé cài.', 'You’re buying fruit and vegetables at the market.'),
    b: w('你在菜市场卖东西，每样多少钱一斤都在你这儿。', 'Nǐ zài càishìchǎng mài dōngxi, měi yàng duōshao qián yì jīn dōu zài nǐ zhèr.', 'You run a market stall. You have the price per jin of everything.'),
  },
  phrases: {
    a: [
      w('苹果多少钱一斤？', 'Píngguǒ duōshao qián yì jīn?', 'How much are the apples per jin?'),
      w('给我来四斤。', 'Gěi wǒ lái sì jīn.', 'I’ll have four jin.'),
      w('能尝一个吗？', 'Néng cháng yí gè ma?', 'Can I try one?'),
      w('帮我挑几个甜的。', 'Bāng wǒ tiāo jǐ gè tián de.', 'Pick me some sweet ones.'),
      w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'),
      w('有袋子吗？', 'Yǒu dàizi ma?', 'Do you have a bag?'),
    ],
    b: [
      w('要点儿什么？', 'Yào diǎnr shénme?', 'What can I get you?'),
      w('今天的葡萄特别甜。', 'Jīntiān de pútao tèbié tián.', 'The grapes are really sweet today.'),
      w('要几斤？', 'Yào jǐ jīn?', 'How many jin?'),
      w('两块五一斤。', 'Liǎng kuài wǔ yì jīn.', '¥2.50 a jin.'),
      w('两斤一两，算你两斤。', 'Liǎng jīn yì liǎng, suàn nǐ liǎng jīn.', 'Two jin one liang — call it two jin.'),
      w('还要别的吗？', 'Hái yào bié de ma?', 'Anything else?'),
      w('扫这个码付钱。', 'Sǎo zhège mǎ fù qián.', 'Scan this code to pay.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('苹果和香蕉', 'píngguǒ hé xiāngjiāo', 'Apples and bananas'),
      card: [
        l('🍎', '买三斤苹果。', 'Mǎi sān jīn píngguǒ.', 'Buy 3 jin of apples.'),
        l('🍌', '买两斤香蕉。', 'Mǎi liǎng jīn xiāngjiāo.', 'Buy 2 jin of bananas.'),
        l('💰', '问每样多少钱一斤，一共多少钱。', 'Wèn měi yàng duōshao qián yì jīn, yígòng duōshao qián.', 'Ask the price per jin of each, and the total.'),
      ],
      console: [
        l('🍎', '苹果 6块一斤', 'Píngguǒ liù kuài yì jīn', 'Apples ¥6 a jin'),
        l('🍌', '香蕉 3块5一斤', 'Xiāngjiāo sān kuài wǔ yì jīn', 'Bananas ¥3.50 a jin'),
        l('🍊', '橙子 5块一斤', 'Chéngzi wǔ kuài yì jīn', 'Oranges ¥5 a jin'),
        l('🍐', '梨 4块一斤', 'Lí sì kuài yì jīn', 'Pears ¥4 a jin'),
      ],
      fields: [
        { id: 'apples', by: 'b', label: w('要几斤苹果？', 'Yào jǐ jīn píngguǒ?', 'How many jin of apples?'), type: 'number', unit: JIN, answer: '3' },
        { id: 'bananas', by: 'b', label: w('要几斤香蕉？', 'Yào jǐ jīn xiāngjiāo?', 'How many jin of bananas?'), type: 'number', unit: JIN, answer: '2' },
        { id: 'apple_price', by: 'a', label: w('苹果多少钱一斤？', 'Píngguǒ duōshao qián yì jīn?', 'How much are apples per jin?'), type: 'number', unit: PER_JIN, answer: '6' },
        { id: 'banana_price', by: 'a', label: w('香蕉多少钱一斤？', 'Xiāngjiāo duōshao qián yì jīn?', 'How much are bananas per jin?'), type: 'number', unit: PER_JIN, answer: '3.5' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '25' },
      ],
    },
    {
      id: 'r2',
      title: w('草莓卖完了', 'cǎoméi mài wán le', 'No strawberries left'),
      card: [
        l('🍓', '买两斤草莓。没有的话，就买两斤葡萄。', 'Mǎi liǎng jīn cǎoméi. Méiyǒu dehuà, jiù mǎi liǎng jīn pútao.', 'Buy 2 jin of strawberries. If there are none, buy 2 jin of grapes instead.'),
        l('🍉', '再买一个西瓜，要小的。', 'Zài mǎi yí gè xīguā, yào xiǎo de.', 'And a watermelon — a small one.'),
        l('💰', '问西瓜多重，一共多少钱。', 'Wèn xīguā duō zhòng, yígòng duōshao qián.', 'Ask how much the watermelon weighs, and the total.'),
      ],
      console: [
        l('❌', '草莓今天卖完了', 'Cǎoméi jīntiān mài wán le', 'Strawberries: sold out today'),
        l('🍇', '葡萄 8块一斤', 'Pútao bā kuài yì jīn', 'Grapes ¥8 a jin'),
        l('🍉', '西瓜 2块一斤，整个卖', 'Xīguā liǎng kuài yì jīn, zhěng gè mài', 'Watermelon ¥2 a jin, sold whole'),
        w('小西瓜一个6斤，大西瓜一个10斤', 'Xiǎo xīguā yí gè liù jīn, dà xīguā yí gè shí jīn', 'A small watermelon weighs 6 jin, a big one 10 jin'),
      ],
      fields: [
        {
          id: 'fruit', by: 'b', label: w('顾客最后买了什么？', 'Gùkè zuìhòu mǎi le shénme?', 'What did the customer buy in the end?'), type: 'multi',
          options: [
            o('strawberry', '草莓', 'cǎoméi', 'strawberries'),
            o('grapes', '葡萄', 'pútao', 'grapes'),
            o('watermelon', '西瓜', 'xīguā', 'watermelon'),
            o('cherry', '樱桃', 'yīngtáo', 'cherries'),
            o('peach', '桃子', 'táozi', 'peaches'),
          ],
          answer: ['grapes', 'watermelon'],
        },
        {
          id: 'melon_size', by: 'b', label: w('要大西瓜还是小西瓜？', 'Yào dà xīguā háishi xiǎo xīguā?', 'A big or a small watermelon?'), type: 'choice',
          options: [o('small', '小的', 'xiǎo de', 'small'), o('big', '大的', 'dà de', 'big'), o('half', '半个', 'bàn gè', 'half a melon')],
          answer: 'small',
        },
        { id: 'melon_weight', by: 'a', label: w('西瓜多重？', 'Xīguā duō zhòng?', 'How much does the watermelon weigh?'), type: 'number', unit: JIN, answer: '6' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '28' },
      ],
    },
    {
      id: 'r3',
      title: w('买菜做饭', 'mǎi cài zuò fàn', 'Shopping for dinner'),
      card: [
        l('🍅', '你今晚做西红柿炒鸡蛋。买一斤西红柿，十个鸡蛋。', 'Nǐ jīnwǎn zuò xīhóngshì chǎo jīdàn. Mǎi yì jīn xīhóngshì, shí gè jīdàn.', 'You’re cooking tomato and egg tonight. Buy 1 jin of tomatoes and 10 eggs.'),
        l('🧅', '再买一块钱的葱。', 'Zài mǎi yí kuài qián de cōng.', 'And ¥1 worth of spring onions.'),
        l('💰', '问鸡蛋多少钱一个，一共多少钱。', 'Wèn jīdàn duōshao qián yí gè, yígòng duōshao qián.', 'Ask how much the eggs are each, and the total.'),
      ],
      console: [
        l('🍅', '西红柿 4块一斤', 'Xīhóngshì sì kuài yì jīn', 'Tomatoes ¥4 a jin'),
        l('🥚', '鸡蛋按个卖，8毛一个', 'Jīdàn àn gè mài, bā máo yí gè', 'Eggs sold singly, 80 fen each'),
        w('葱 1块钱一把', 'Cōng yí kuài qián yì bǎ', 'Spring onions ¥1 a bunch'),
        w('姜和蒜 2块钱一份', 'Jiāng hé suàn liǎng kuài qián yí fèn', 'Ginger and garlic ¥2 a pack'),
      ],
      fields: [
        { id: 'tomatoes', by: 'b', label: w('要几斤西红柿？', 'Yào jǐ jīn xīhóngshì?', 'How many jin of tomatoes?'), type: 'number', unit: JIN, answer: '1' },
        { id: 'eggs', by: 'b', label: w('要几个鸡蛋？', 'Yào jǐ gè jīdàn?', 'How many eggs?'), type: 'number', unit: w('个', 'gè', 'eggs'), answer: '10' },
        {
          id: 'extra', by: 'b', label: w('还买了什么？', 'Hái mǎi le shénme?', 'What else did the customer buy?'), type: 'choice',
          options: [o('scallion', '葱', 'cōng', 'spring onions'), o('garlic', '蒜', 'suàn', 'garlic'), o('ginger', '姜', 'jiāng', 'ginger'), o('chilli', '辣椒', 'làjiāo', 'chillies')],
          answer: 'scallion',
        },
        { id: 'egg_price', by: 'a', label: w('鸡蛋多少钱一个？', 'Jīdàn duōshao qián yí gè?', 'How much is one egg?'), type: 'number', unit: YUAN, answer: '0.8' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '13' },
      ],
    },
    {
      id: 'r4',
      title: w('超市肉柜', 'chāoshì ròuguì', 'At the supermarket meat counter'),
      card: [
        l('🥩', '你在超市。买半斤牛肉，一斤猪肉。', 'Nǐ zài chāoshì. Mǎi bàn jīn niúròu, yì jīn zhūròu.', 'You’re at the supermarket. Buy half a jin of beef and 1 jin of pork.'),
        l('🔪', '请他们把猪肉绞成肉馅。', 'Qǐng tāmen bǎ zhūròu jiǎo chéng ròuxiàn.', 'Ask them to mince the pork.'),
        l('💳', '你有会员卡，拿出来给他们看。', 'Nǐ yǒu huìyuánkǎ, ná chūlai gěi tāmen kàn.', 'You have a member’s card — show it.'),
        l('💰', '问牛肉多少钱一斤，一共多少钱。', 'Wèn niúròu duōshao qián yì jīn, yígòng duōshao qián.', 'Ask the price of beef per jin, and the total.'),
      ],
      console: [
        l('🐄', '牛肉 45块一斤，会员40块一斤', 'Niúròu sìshíwǔ kuài yì jīn, huìyuán sìshí kuài yì jīn', 'Beef ¥45 a jin — ¥40 for members'),
        l('🐖', '猪肉 16块一斤', 'Zhūròu shíliù kuài yì jīn', 'Pork ¥16 a jin'),
        w('可以免费绞肉馅、切片、切丁', 'Kěyǐ miǎnfèi jiǎo ròuxiàn, qiē piàn, qiē dīng', 'Mincing, slicing or dicing is free'),
      ],
      fields: [
        { id: 'beef', by: 'b', label: w('要几斤牛肉？', 'Yào jǐ jīn niúròu?', 'How many jin of beef?'), type: 'number', unit: JIN, answer: '0.5' },
        {
          id: 'pork_cut', by: 'b', label: w('猪肉怎么切？', 'Zhūròu zěnme qiē?', 'How should the pork be cut?'), type: 'choice',
          options: [o('mince', '绞成肉馅', 'jiǎo chéng ròuxiàn', 'minced'), o('slice', '切片', 'qiē piàn', 'sliced'), o('dice', '切丁', 'qiē dīng', 'diced'), o('whole', '不用切', 'búyòng qiē', 'left whole')],
          answer: 'mince',
        },
        {
          id: 'member', by: 'b', label: w('顾客有会员卡吗？', 'Gùkè yǒu huìyuánkǎ ma?', 'Does the customer have a member’s card?'), type: 'choice',
          options: [o('yes', '有', 'yǒu', 'yes'), o('no', '没有', 'méiyǒu', 'no'), o('forgot', '忘在家里了', 'wàng zài jiā lǐ le', 'left it at home')],
          answer: 'yes',
        },
        { id: 'beef_price', by: 'a', label: w('会员买牛肉多少钱一斤？', 'Huìyuán mǎi niúròu duōshao qián yì jīn?', 'How much is beef per jin for members?'), type: 'number', unit: PER_JIN, answer: '40' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '36' },
      ],
    },
    {
      id: 'r5',
      title: w('买水果送人', 'mǎi shuǐguǒ sòng rén', 'Fruit for a visit'),
      card: [
        l('🍊', '你要去看朋友的父母。买五斤橙子，两斤荔枝。', 'Nǐ yào qù kàn péngyou de fùmǔ. Mǎi wǔ jīn chéngzi, liǎng jīn lìzhī.', 'You’re visiting a friend’s parents. Buy 5 jin of oranges and 2 jin of lychees.'),
        l('📱', '用支付宝付钱。', 'Yòng Zhīfùbǎo fù qián.', 'Pay with Alipay.'),
        l('💰', '问橙子多少钱一斤，一共多少钱。', 'Wèn chéngzi duōshao qián yì jīn, yígòng duōshao qián.', 'Ask the price of oranges per jin, and the total.'),
      ],
      console: [
        l('🍊', '橙子 5块一斤，买四斤以上4块5一斤', 'Chéngzi wǔ kuài yì jīn, mǎi sì jīn yǐshàng sì kuài wǔ yì jīn', 'Oranges ¥5 a jin — ¥4.50 a jin for 4 jin or more'),
        l('🔴', '荔枝 15块一斤', 'Lìzhī shíwǔ kuài yì jīn', 'Lychees ¥15 a jin'),
        l('✂️', '零头可以抹掉，不收毛票', 'Língtóu kěyǐ mǒ diào, bù shōu máopiào', 'You knock off the small change: no jiao'),
        w('微信、支付宝、现金都可以', 'Wēixìn, Zhīfùbǎo, xiànjīn dōu kěyǐ', 'WeChat, Alipay or cash are all fine'),
      ],
      fields: [
        { id: 'oranges', by: 'b', label: w('要几斤橙子？', 'Yào jǐ jīn chéngzi?', 'How many jin of oranges?'), type: 'number', unit: JIN, answer: '5' },
        { id: 'lychees', by: 'b', label: w('要几斤荔枝？', 'Yào jǐ jīn lìzhī?', 'How many jin of lychees?'), type: 'number', unit: JIN, answer: '2' },
        {
          id: 'pay', by: 'b', label: w('顾客怎么付钱？', 'Gùkè zěnme fù qián?', 'How does the customer pay?'), type: 'choice',
          options: [o('alipay', '支付宝', 'Zhīfùbǎo', 'Alipay'), o('wechat', '微信', 'Wēixìn', 'WeChat'), o('cash', '现金', 'xiànjīn', 'cash'), o('card', '刷卡', 'shuākǎ', 'bank card')],
          answer: 'alipay',
        },
        { id: 'orange_price', by: 'a', label: w('橙子多少钱一斤？', 'Chéngzi duōshao qián yì jīn?', 'How much are oranges per jin?'), type: 'number', unit: PER_JIN, answer: '4.5' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '52' },
      ],
    },
  ],
};

// ───────────────────────────── 👕 试衣服 Trying on clothes ─────────────────────────────

const DISCOUNT = {
  ninety: o('ninety', '九折', 'jiǔ zhé', '10% off'),
  eightyfive: o('eightyfive', '八五折', 'bā wǔ zhé', '15% off'),
  eighty: o('eighty', '八折', 'bā zhé', '20% off'),
  seventyfive: o('seventyfive', '七五折', 'qī wǔ zhé', '25% off'),
  seventy: o('seventy', '七折', 'qī zhé', '30% off'),
  half: o('half', '五折', 'wǔ zhé', 'half price'),
};

const CLOTHES_SIZE = {
  s: o('s', 'S号', 'S hào', 'S'),
  m: o('m', 'M号', 'M hào', 'M'),
  l: o('l', 'L号', 'L hào', 'L'),
  xl: o('xl', 'XL号', 'XL hào', 'XL'),
  xxl: o('xxl', 'XXL号', 'XXL hào', 'XXL'),
};

const COLOUR = {
  white: o('white', '白色', 'báisè', 'white'),
  black: o('black', '黑色', 'hēisè', 'black'),
  navy: o('navy', '深蓝色', 'shēnlánsè', 'navy blue'),
  light_blue: o('light_blue', '浅蓝色', 'qiǎnlánsè', 'light blue'),
  grey: o('grey', '灰色', 'huīsè', 'grey'),
  red: o('red', '红色', 'hóngsè', 'red'),
  pink: o('pink', '粉色', 'fěnsè', 'pink'),
  beige: o('beige', '米色', 'mǐsè', 'beige'),
};

const CLOTHES: ScenarioSpec = {
  id: 'sc-clothes',
  kind: 'scenario',
  title: 'Try on clothes',
  title_zh: '试衣服',
  level: 'elementary',
  topic: 'Clothes shopping',
  summary: 'One shops for clothes with an English card — size, colour, a bigger one, a gift — the other is the shop assistant with the stock, the discount and the rules.',
  role_names: { a: 'Customer', b: 'Shop assistant' },
  tutor_role: 'b',
  emoji: '👕',
  category: 'shopping',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('店员', 'diànyuán', 'Shop assistant') },
  setup: {
    a: w('你在一家服装店买衣服。', 'Nǐ zài yì jiā fúzhuāngdiàn mǎi yīfu.', 'You’re buying clothes in a clothes shop.'),
    b: w('你是服装店的店员。有什么号、什么颜色，打几折，都在你这儿。', 'Nǐ shì fúzhuāngdiàn de diànyuán. Yǒu shénme hào, shénme yánsè, dǎ jǐ zhé, dōu zài nǐ zhèr.', 'You work in the clothes shop. You know the sizes and colours in stock, and the discount.'),
  },
  phrases: {
    a: [
      w('能试试吗？', 'Néng shìshi ma?', 'Can I try it on?'),
      w('有大一点儿的吗？', 'Yǒu dà yìdiǎnr de ma?', 'Do you have a bigger one?'),
      w('试衣间在哪儿？', 'Shìyījiān zài nǎr?', 'Where’s the fitting room?'),
      w('有没有别的颜色？', 'Yǒu méiyǒu bié de yánsè?', 'Do you have other colours?'),
      w('这件有点儿紧。', 'Zhè jiàn yǒudiǎnr jǐn.', 'This one’s a bit tight.'),
      w('打完折多少钱？', 'Dǎ wán zhé duōshao qián?', 'How much is it after the discount?'),
      w('就要这件吧。', 'Jiù yào zhè jiàn ba.', 'I’ll take this one.'),
    ],
    b: [
      w('您穿多大号的？', 'Nín chuān duō dà hào de?', 'What size do you wear?'),
      w('试衣间在那边。', 'Shìyījiān zài nàbiān.', 'The fitting room is over there.'),
      w('这件有黑色和白色的。', 'Zhè jiàn yǒu hēisè hé báisè de.', 'This comes in black and white.'),
      w('不好意思，这个号卖完了。', 'Bù hǎoyìsi, zhège hào mài wán le.', 'Sorry, that size is sold out.'),
      w('今天全场九折。', 'Jīntiān quánchǎng jiǔ zhé.', 'Everything’s 10% off today.'),
      w('您穿着挺合适的。', 'Nín chuānzhe tǐng héshì de.', 'It fits you really well.'),
      w('打完折是一百五十块。', 'Dǎ wán zhé shì yìbǎi wǔshí kuài.', 'It’s ¥150 after the discount.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('买一件T恤', 'mǎi yí jiàn T xù', 'A T-shirt'),
      card: [
        l('👕', '买一件T恤，你穿L号。', 'Mǎi yí jiàn T xù, nǐ chuān L hào.', 'Buy a T-shirt. You wear size L.'),
        l('🎨', '你要深蓝色的。', 'Nǐ yào shēnlánsè de.', 'You want it in navy blue.'),
        l('💰', '问打几折，打完折多少钱。', 'Wèn dǎ jǐ zhé, dǎ wán zhé duōshao qián.', 'Ask what the discount is and the price after it.'),
      ],
      console: [
        l('👕', 'T恤 原价120元', 'T xù yuánjià yìbǎi èrshí yuán', 'T-shirt: full price ¥120'),
        l('🏷️', '今天全场八折', 'Jīntiān quánchǎng bā zhé', 'Today: 20% off everything'),
        w('颜色：白色、黑色、深蓝色、灰色', 'Yánsè: báisè, hēisè, shēnlánsè, huīsè', 'Colours: white, black, navy, grey'),
        w('S号到XL号，每个颜色都有', 'S hào dào XL hào, měi gè yánsè dōu yǒu', 'Every colour in sizes S to XL'),
      ],
      fields: [
        { id: 'size', by: 'b', label: w('顾客穿多大号？', 'Gùkè chuān duō dà hào?', 'What size does the customer wear?'), type: 'choice', options: [CLOTHES_SIZE.s, CLOTHES_SIZE.m, CLOTHES_SIZE.l, CLOTHES_SIZE.xl], answer: 'l' },
        { id: 'colour', by: 'b', label: w('要什么颜色？', 'Yào shénme yánsè?', 'Which colour?'), type: 'choice', options: [COLOUR.white, COLOUR.black, COLOUR.navy, COLOUR.grey, COLOUR.light_blue], answer: 'navy' },
        { id: 'discount', by: 'a', label: w('打几折？', 'Dǎ jǐ zhé?', 'What’s the discount?'), type: 'choice', options: [DISCOUNT.ninety, DISCOUNT.eighty, DISCOUNT.seventy, DISCOUNT.half], answer: 'eighty' },
        { id: 'price', by: 'a', label: w('打完折多少钱？', 'Dǎ wán zhé duōshao qián?', 'Price after the discount?'), type: 'number', unit: YUAN, answer: '96' },
      ],
    },
    {
      id: 'r2',
      title: w('有大一点儿的吗？', 'yǒu dà yìdiǎnr de ma', 'A size bigger?'),
      card: [
        l('👖', '试一条30码的黑色牛仔裤。', 'Shì yì tiáo sānshí mǎ de hēisè niúzǎikù.', 'Try on a pair of black jeans, size 30.'),
        l('😣', '太紧了，要大一号的。', 'Tài jǐn le, yào dà yí hào de.', 'They’re too tight: ask for one size up.'),
        l('🚪', '问试衣间在哪儿。', 'Wèn shìyījiān zài nǎr.', 'Ask where the fitting room is.'),
        l('💰', '问打完折多少钱。', 'Wèn dǎ wán zhé duōshao qián.', 'Ask the price after the discount.'),
      ],
      console: [
        l('👖', '牛仔裤 原价260元，今天七五折', 'Niúzǎikù yuánjià èrbǎi liùshí yuán, jīntiān qī wǔ zhé', 'Jeans: full price ¥260, 25% off today'),
        w('黑色有29、30、31码，蓝色都有', 'Hēisè yǒu èrshíjiǔ, sānshí, sānshíyī mǎ, lánsè dōu yǒu', 'Black in 29, 30 and 31; blue in every size'),
        l('🚪', '试衣间在楼梯旁边', 'Shìyījiān zài lóutī pángbiān', 'The fitting room is next to the stairs'),
      ],
      fields: [
        { id: 'size', by: 'b', label: w('顾客最后要几码的？', 'Gùkè zuìhòu yào jǐ mǎ de?', 'Which size does the customer end up wanting?'), type: 'number', unit: w('码', 'mǎ', 'waist size'), answer: '31' },
        { id: 'colour', by: 'b', label: w('要什么颜色？', 'Yào shénme yánsè?', 'Which colour?'), type: 'choice', options: [COLOUR.black, COLOUR.light_blue, COLOUR.navy, COLOUR.grey], answer: 'black' },
        {
          id: 'fitting_room', by: 'a', label: w('试衣间在哪儿？', 'Shìyījiān zài nǎr?', 'Where’s the fitting room?'), type: 'choice',
          options: [
            o('stairs', '楼梯旁边', 'lóutī pángbiān', 'next to the stairs'),
            o('till', '收银台旁边', 'shōuyíntái pángbiān', 'next to the till'),
            o('upstairs', '楼上', 'lóu shàng', 'upstairs'),
            o('back', '店的后面', 'diàn de hòumian', 'at the back of the shop'),
          ],
          answer: 'stairs',
        },
        { id: 'price', by: 'a', label: w('打完折多少钱？', 'Dǎ wán zhé duōshao qián?', 'Price after the discount?'), type: 'number', unit: YUAN, answer: '195' },
      ],
    },
    {
      id: 'r3',
      title: w('冬天的羽绒服', 'dōngtiān de yǔróngfú', 'A winter down coat'),
      card: [
        l('🧥', '买一件羽绒服，XL号，要灰色的。', 'Mǎi yí jiàn yǔróngfú, XL hào, yào huīsè de.', 'Buy a down coat, size XL, in grey.'),
        l('🔄', '你想要的颜色没有的话，就要黑色的。', 'Nǐ xiǎng yào de yánsè méiyǒu dehuà, jiù yào hēisè de.', 'If your colour isn’t available, take black.'),
        l('💰', '问打几折，打完折多少钱。', 'Wèn dǎ jǐ zhé, dǎ wán zhé duōshao qián.', 'Ask what the discount is and the price after it.'),
      ],
      console: [
        l('🧥', '羽绒服 原价580元', 'Yǔróngfú yuánjià wǔbǎi bāshí yuán', 'Down coat: full price ¥580'),
        l('🏷️', '今天八五折', 'Jīntiān bā wǔ zhé', 'Today: 15% off'),
        w('XL号：黑色和白色有货，灰色卖完了', 'XL hào: hēisè hé báisè yǒu huò, huīsè mài wán le', 'Size XL: black and white in stock, grey sold out'),
        w('L号：灰色、黑色、白色都有', 'L hào: huīsè, hēisè, báisè dōu yǒu', 'Size L: grey, black and white'),
      ],
      fields: [
        { id: 'size', by: 'b', label: w('顾客要多大号？', 'Gùkè yào duō dà hào?', 'What size does the customer want?'), type: 'choice', options: [CLOTHES_SIZE.m, CLOTHES_SIZE.l, CLOTHES_SIZE.xl, CLOTHES_SIZE.xxl], answer: 'xl' },
        { id: 'colour', by: 'b', label: w('最后买了什么颜色？', 'Zuìhòu mǎi le shénme yánsè?', 'Which colour did the customer buy in the end?'), type: 'choice', options: [COLOUR.grey, COLOUR.black, COLOUR.white, COLOUR.red], answer: 'black' },
        { id: 'discount', by: 'a', label: w('打几折？', 'Dǎ jǐ zhé?', 'What’s the discount?'), type: 'choice', options: [DISCOUNT.ninety, DISCOUNT.eightyfive, DISCOUNT.eighty, DISCOUNT.seventyfive], answer: 'eightyfive' },
        { id: 'price', by: 'a', label: w('打完折多少钱？', 'Dǎ wán zhé duōshao qián?', 'Price after the discount?'), type: 'number', unit: YUAN, answer: '493' },
      ],
    },
    {
      id: 'r4',
      title: w('给妹妹买礼物', 'gěi mèimei mǎi lǐwù', 'A present for your sister'),
      card: [
        l('🎁', '给妹妹买一件毛衣当礼物。她很瘦，穿S号。', 'Gěi mèimei mǎi yí jiàn máoyī dàng lǐwù. Tā hěn shòu, chuān S hào.', 'Buy a jumper as a present for your sister. She’s slim and wears size S.'),
        l('❤️', '她喜欢红色。', 'Tā xǐhuan hóngsè.', 'She likes red.'),
        l('🛍️', '要一个礼品袋。', 'Yào yí gè lǐpǐndài.', 'Ask for a gift bag.'),
        l('🔄', '问不合适的话能不能换，几天内可以换，多少钱。', 'Wèn bù héshì dehuà néng bu néng huàn, jǐ tiān nèi kěyǐ huàn, duōshao qián.', 'Ask whether she can exchange it if it doesn’t fit, within how many days, and the price.'),
      ],
      console: [
        l('🧶', '毛衣 268元，不打折', 'Máoyī èrbǎi liùshíbā yuán, bù dǎzhé', 'Jumper ¥268 — no discount'),
        w('颜色：红色、米色、粉色', 'Yánsè: hóngsè, mǐsè, fěnsè', 'Colours: red, beige, pink'),
        l('🔄', '不合适的话，七天内可以换，要带小票', 'Bù héshì dehuà, qī tiān nèi kěyǐ huàn, yào dài xiǎopiào', 'If it doesn’t fit, it can be exchanged within 7 days — bring the receipt'),
        w('礼品袋免费', 'Lǐpǐndài miǎnfèi', 'Gift bags are free'),
      ],
      fields: [
        { id: 'size', by: 'b', label: w('要多大号？', 'Yào duō dà hào?', 'What size?'), type: 'choice', options: [CLOTHES_SIZE.s, CLOTHES_SIZE.m, CLOTHES_SIZE.l, CLOTHES_SIZE.xl], answer: 's' },
        { id: 'colour', by: 'b', label: w('要什么颜色？', 'Yào shénme yánsè?', 'Which colour?'), type: 'choice', options: [COLOUR.red, COLOUR.beige, COLOUR.pink, COLOUR.white], answer: 'red' },
        {
          id: 'bag', by: 'b', label: w('要什么袋子？', 'Yào shénme dàizi?', 'Which bag?'), type: 'choice',
          options: [o('gift', '礼品袋', 'lǐpǐndài', 'a gift bag'), o('plain', '普通袋子', 'pǔtōng dàizi', 'an ordinary bag'), o('none', '不要袋子', 'bú yào dàizi', 'no bag')],
          answer: 'gift',
        },
        { id: 'days', by: 'a', label: w('几天内可以换？', 'Jǐ tiān nèi kěyǐ huàn?', 'Within how many days can it be exchanged?'), type: 'number', unit: DAYS, answer: '7' },
        { id: 'price', by: 'a', label: w('多少钱？', 'Duōshao qián?', 'How much is it?'), type: 'number', unit: YUAN, answer: '268' },
      ],
    },
    {
      id: 'r5',
      title: w('两件衬衫', 'liǎng jiàn chènshān', 'Two shirts for work'),
      card: [
        l('👔', '买两件上班穿的衬衫：一件白色，一件浅蓝色，都要M号。', 'Mǎi liǎng jiàn shàngbān chuān de chènshān: yí jiàn báisè, yí jiàn qiǎnlánsè, dōu yào M hào.', 'Buy two shirts for work: one white, one light blue, both size M.'),
        l('🔄', '要是哪个颜色没有M号，就换成灰色的。', 'Yàoshi nǎge yánsè méiyǒu M hào, jiù huàn chéng huīsè de.', 'If a colour has no M, take grey instead.'),
        l('💰', '问有什么优惠，一共多少钱。', 'Wèn yǒu shénme yōuhuì, yígòng duōshao qián.', 'Ask about any deal, and the total.'),
      ],
      console: [
        l('👔', '衬衫 150元一件', 'Chènshān yìbǎi wǔshí yuán yí jiàn', 'Shirts ¥150 each'),
        l('🏷️', '今天第二件半价', 'Jīntiān dì èr jiàn bànjià', 'Today: second item half price'),
        w('浅蓝色只剩L号和XL号了', 'Qiǎnlánsè zhǐ shèng L hào hé XL hào le', 'Light blue: only L and XL left'),
        w('白色、灰色、粉色S号到XL号都有', 'Báisè, huīsè, fěnsè S hào dào XL hào dōu yǒu', 'White, grey and pink: every size from S to XL'),
      ],
      fields: [
        { id: 'colours', by: 'b', label: w('顾客最后买了什么颜色？', 'Gùkè zuìhòu mǎi le shénme yánsè?', 'Which colours did the customer buy in the end?'), type: 'multi', options: [COLOUR.white, COLOUR.light_blue, COLOUR.grey, COLOUR.pink, COLOUR.black], answer: ['white', 'grey'] },
        { id: 'size', by: 'b', label: w('要多大号？', 'Yào duō dà hào?', 'What size?'), type: 'choice', options: [CLOTHES_SIZE.s, CLOTHES_SIZE.m, CLOTHES_SIZE.l, CLOTHES_SIZE.xl], answer: 'm' },
        {
          id: 'deal', by: 'a', label: w('今天有什么优惠？', 'Jīntiān yǒu shénme yōuhuì?', 'What’s today’s deal?'), type: 'choice',
          options: [
            o('second_half', '第二件半价', 'dì èr jiàn bànjià', 'second item half price'),
            o('eighty', '全场八折', 'quánchǎng bā zhé', '20% off everything'),
            o('buy2get1', '买二送一', 'mǎi èr sòng yī', 'buy two, get one free'),
            o('minus50', '满三百减五十', 'mǎn sānbǎi jiǎn wǔshí', '¥50 off when you spend ¥300'),
          ],
          answer: 'second_half',
        },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '225' },
      ],
    },
  ],
};

// ───────────────────────────── 📱 手机付款 Paying by phone ─────────────────────────────

const PAY_METHOD = [
  o('wechat', '微信', 'Wēixìn', 'WeChat'),
  o('alipay', '支付宝', 'Zhīfùbǎo', 'Alipay'),
  o('cash', '现金', 'xiànjīn', 'cash'),
  o('card', '银行卡', 'yínhángkǎ', 'bank card'),
];

const WHO_SCANS = [
  o('he_scans', '顾客扫店里的码', 'gùkè sǎo diàn lǐ de mǎ', 'the customer scans the shop’s code'),
  o('shop_scans', '店员扫顾客的付款码', 'diànyuán sǎo gùkè de fùkuǎnmǎ', 'the shop scans the customer’s payment code'),
  o('no_scan', '不用扫码', 'búyòng sǎo mǎ', 'no scanning'),
];

const MOBILE_PAY: ScenarioSpec = {
  id: 'sc-mobile-pay',
  kind: 'scenario',
  title: 'Pay by phone',
  title_zh: '手机付款',
  level: 'elementary',
  topic: 'Paying',
  summary: 'One pays with an English card — WeChat or Alipay, who scans whom, splitting it, a flat phone — the other is at the till with the amount and what they accept.',
  role_names: { a: 'Customer', b: 'Cashier' },
  tutor_role: 'b',
  emoji: '📱',
  category: 'shopping',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('收银员', 'shōuyínyuán', 'Cashier') },
  setup: {
    a: w('你要付钱了。你想怎么付，都在你的卡片上。', 'Nǐ yào fù qián le. Nǐ xiǎng zěnme fù, dōu zài nǐ de kǎpiàn shang.', 'Time to pay. How you want to pay is on your card.'),
    b: w('你在收银台。多少钱、能怎么付，都在你这儿。', 'Nǐ zài shōuyíntái. Duōshao qián, néng zěnme fù, dōu zài nǐ zhèr.', 'You’re at the till. You have the amount and the ways to pay.'),
  },
  phrases: {
    a: [
      w('可以用微信吗？我扫你吧。', 'Kěyǐ yòng Wēixìn ma? Wǒ sǎo nǐ ba.', 'Can I use WeChat? I’ll scan your code.'),
      w('能刷卡吗？', 'Néng shuākǎ ma?', 'Can I pay by card?'),
      w('我扫你还是你扫我？', 'Wǒ sǎo nǐ háishi nǐ sǎo wǒ?', 'Do I scan you or do you scan me?'),
      w('我们AA吧。', 'Wǒmen AA ba.', 'Let’s split it.'),
      w('付好了，你看一下。', 'Fù hǎo le, nǐ kàn yíxià.', 'Done — have a look.'),
      w('我手机没电了，能付现金吗？', 'Wǒ shǒujī méi diàn le, néng fù xiànjīn ma?', 'My phone’s dead — can I pay cash?'),
      w('我付错了，能退给我吗？', 'Wǒ fù cuò le, néng tuì gěi wǒ ma?', 'I paid the wrong amount — can you refund me?'),
    ],
    b: [
      w('微信还是支付宝？', 'Wēixìn háishi Zhīfùbǎo?', 'WeChat or Alipay?'),
      w('扫这个码就行。', 'Sǎo zhège mǎ jiù xíng.', 'Just scan this code.'),
      w('您打开付款码，我扫您。', 'Nín dǎkāi fùkuǎnmǎ, wǒ sǎo nín.', 'Open your payment code and I’ll scan it.'),
      w('不好意思，今天不能刷卡。', 'Bù hǎoyìsi, jīntiān bù néng shuākǎ.', 'Sorry, we can’t take cards today.'),
      w('收到了，谢谢。', 'Shōudào le, xièxie.', 'Got it, thanks.'),
      w('可以分开付。', 'Kěyǐ fēnkāi fù.', 'You can pay separately.'),
      w('找您二十块。', 'Zhǎo nín èrshí kuài.', 'Here’s ¥20 change.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('我扫你吧', 'wǒ sǎo nǐ ba', 'I’ll scan you'),
      card: [
        l('🥪', '你在便利店买了一个三明治和一杯咖啡。问一共多少钱。', 'Nǐ zài biànlìdiàn mǎi le yí gè sānmíngzhì hé yì bēi kāfēi. Wèn yígòng duōshao qián.', 'You’re buying a sandwich and a coffee at a convenience store. Ask how much it is.'),
        l('📱', '问能不能用微信，说你扫他们的码。', 'Wèn néng bu néng yòng Wēixìn, shuō nǐ sǎo tāmen de mǎ.', 'Ask if you can pay with WeChat, and say you’ll scan their code.'),
        l('🛍️', '要一个袋子。', 'Yào yí gè dàizi.', 'You need a bag.'),
        l('❓', '问码在哪儿。', 'Wèn mǎ zài nǎr.', 'Ask where the code is.'),
      ],
      console: [
        w('三明治 12元，咖啡 9元', 'Sānmíngzhì shí\'èr yuán, kāfēi jiǔ yuán', 'Sandwich ¥12, coffee ¥9'),
        w('袋子 2毛一个', 'Dàizi liǎng máo yí gè', 'Bags 20 fen each'),
        l('📱', '微信、支付宝都可以，码贴在柜台上', 'Wēixìn, Zhīfùbǎo dōu kěyǐ, mǎ tiē zài guìtái shang', 'WeChat or Alipay — the code is stuck on the counter'),
      ],
      fields: [
        { id: 'method', by: 'b', label: w('顾客用什么付？', 'Gùkè yòng shénme fù?', 'How does the customer pay?'), type: 'choice', options: PAY_METHOD, answer: 'wechat' },
        { id: 'who_scans', by: 'b', label: w('谁扫谁？', 'Shéi sǎo shéi?', 'Who scans whom?'), type: 'choice', options: WHO_SCANS, answer: 'he_scans' },
        {
          id: 'bag', by: 'b', label: w('要袋子吗？', 'Yào dàizi ma?', 'A bag?'), type: 'choice',
          options: [o('one', '要一个', 'yào yí gè', 'one bag'), o('two', '要两个', 'yào liǎng gè', 'two bags'), o('none', '不要', 'bú yào', 'no bag')],
          answer: 'one',
        },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '21.2' },
        {
          id: 'code_where', by: 'a', label: w('码在哪儿？', 'Mǎ zài nǎr?', 'Where’s the code?'), type: 'choice',
          options: [
            o('counter', '柜台上', 'guìtái shang', 'on the counter'),
            o('wall', '墙上', 'qiáng shang', 'on the wall'),
            o('screen', '收银机屏幕上', 'shōuyínjī píngmù shang', 'on the till screen'),
            o('phone', '店员的手机上', 'diànyuán de shǒujī shang', 'on the cashier’s phone'),
          ],
          answer: 'counter',
        },
      ],
    },
    {
      id: 'r2',
      title: w('不能刷卡', 'bù néng shuākǎ', 'No cards today'),
      card: [
        l('👟', '你买一双运动鞋，想刷银行卡。', 'Nǐ mǎi yì shuāng yùndòngxié, xiǎng shuā yínhángkǎ.', 'You’re buying a pair of trainers and want to pay by bank card.'),
        l('📱', '要是不能刷卡，就用支付宝：打开付款码让他们扫。', 'Yàoshi bù néng shuākǎ, jiù yòng Zhīfùbǎo: dǎkāi fùkuǎnmǎ ràng tāmen sǎo.', 'If cards don’t work, use Alipay: open your payment code for them to scan.'),
        l('🧾', '要一张小票。', 'Yào yì zhāng xiǎopiào.', 'Ask for a receipt.'),
        l('❓', '问多少钱，还有为什么不能刷卡。', 'Wèn duōshao qián, hái yǒu wèishénme bù néng shuākǎ.', 'Ask the price, and why you can’t pay by card.'),
      ],
      console: [
        l('👟', '运动鞋 359元', 'Yùndòngxié sānbǎi wǔshíjiǔ yuán', 'Trainers ¥359'),
        l('💳', '刷卡机坏了，今天不能刷卡', 'Shuākǎjī huài le, jīntiān bù néng shuākǎ', 'The card machine is broken — no cards today'),
        w('可以用微信、支付宝或者现金', 'Kěyǐ yòng Wēixìn, Zhīfùbǎo huòzhě xiànjīn', 'WeChat, Alipay or cash are fine'),
        w('你用扫码枪扫顾客的付款码', 'Nǐ yòng sǎomǎqiāng sǎo gùkè de fùkuǎnmǎ', 'You scan the customer’s payment code with the scanner'),
      ],
      fields: [
        { id: 'method', by: 'b', label: w('顾客最后用什么付？', 'Gùkè zuìhòu yòng shénme fù?', 'How does the customer pay in the end?'), type: 'choice', options: PAY_METHOD, answer: 'alipay' },
        { id: 'who_scans', by: 'b', label: w('谁扫谁？', 'Shéi sǎo shéi?', 'Who scans whom?'), type: 'choice', options: WHO_SCANS, answer: 'shop_scans' },
        {
          id: 'paper', by: 'b', label: w('顾客要什么？', 'Gùkè yào shénme?', 'What does the customer ask for?'), type: 'choice',
          options: [o('receipt', '小票', 'xiǎopiào', 'a receipt'), o('invoice', '发票', 'fāpiào', 'an official invoice'), o('nothing', '什么都不要', 'shénme dōu bú yào', 'nothing')],
          answer: 'receipt',
        },
        { id: 'price', by: 'a', label: w('运动鞋多少钱？', 'Yùndòngxié duōshao qián?', 'How much are the trainers?'), type: 'number', unit: YUAN, answer: '359' },
        {
          id: 'why', by: 'a', label: w('为什么不能刷卡？', 'Wèishénme bù néng shuākǎ?', 'Why can’t you pay by card?'), type: 'choice',
          options: [
            o('broken', '刷卡机坏了', 'shuākǎjī huài le', 'the card machine is broken'),
            o('foreign', '不收外国的卡', 'bù shōu wàiguó de kǎ', 'they don’t take foreign cards'),
            o('minimum', '买得太少', 'mǎi de tài shǎo', 'you haven’t spent enough'),
            o('network', '没有网', 'méiyǒu wǎng', 'the internet is down'),
          ],
          answer: 'broken',
        },
      ],
    },
    {
      id: 'r3',
      title: w('我们AA吧', 'wǒmen AA ba', 'Let’s split it'),
      card: [
        l('🍲', '你和两个朋友吃了火锅，一共三个人。你们要AA。', 'Nǐ hé liǎng gè péngyou chī le huǒguō, yígòng sān gè rén. Nǐmen yào AA.', 'You and two friends had hotpot — three of you. You’re splitting the bill.'),
        l('📱', '每个人都用微信，自己扫码付自己的。', 'Měi gè rén dōu yòng Wēixìn, zìjǐ sǎo mǎ fù zìjǐ de.', 'Each of you pays your own share by scanning with WeChat.'),
        l('💰', '问这桌一共多少钱，每个人付多少。', 'Wèn zhè zhuō yígòng duōshao qián, měi gè rén fù duōshao.', 'Ask the table’s total and how much each person pays.'),
      ],
      console: [
        l('🧾', '这桌一共345元', 'Zhè zhuō yígòng sānbǎi sìshíwǔ yuán', 'This table: ¥345 in total'),
        w('可以分开付，每个人扫一次码', 'Kěyǐ fēnkāi fù, měi gè rén sǎo yí cì mǎ', 'They can pay separately — each person scans once'),
        l('🎉', '今天用微信付，每次满100减10元', 'Jīntiān yòng Wēixìn fù, měi cì mǎn yìbǎi jiǎn shí yuán', 'Today, paying by WeChat: ¥10 off every payment of ¥100 or more'),
      ],
      fields: [
        { id: 'people', by: 'b', label: w('几个人分？', 'Jǐ gè rén fēn?', 'How many people are splitting it?'), type: 'number', unit: w('个人', 'gè rén', 'people'), answer: '3' },
        { id: 'method', by: 'b', label: w('用什么付？', 'Yòng shénme fù?', 'How are they paying?'), type: 'choice', options: PAY_METHOD, answer: 'wechat' },
        { id: 'table_total', by: 'a', label: w('这桌一共多少钱？', 'Zhè zhuō yígòng duōshao qián?', 'What’s the table’s total?'), type: 'number', unit: YUAN, answer: '345' },
        { id: 'each', by: 'a', label: w('每个人实际付多少？', 'Měi gè rén shíjì fù duōshao?', 'How much does each person actually pay?'), type: 'number', unit: YUAN, answer: '105' },
      ],
    },
    {
      id: 'r4',
      title: w('手机没电了', 'shǒujī méi diàn le', 'Your phone’s dead'),
      card: [
        l('🍜', '你刚吃完一碗牛肉面，加了一个鸡蛋。', 'Nǐ gāng chī wán yì wǎn niúròumiàn, jiā le yí gè jīdàn.', 'You’ve just had a bowl of beef noodles with an extra egg.'),
        l('🪫', '要付钱的时候，手机没电了。', 'Yào fù qián de shíhou, shǒujī méi diàn le.', 'Just as you go to pay, your phone dies.'),
        l('💵', '你身上只有一张一百块，付现金。', 'Nǐ shēnshang zhǐ yǒu yì zhāng yìbǎi kuài, fù xiànjīn.', 'All you have is one ¥100 note: pay cash.'),
        l('💰', '问一共多少钱，找你多少钱。', 'Wèn yígòng duōshao qián, zhǎo nǐ duōshao qián.', 'Ask the total and how much change you get.'),
      ],
      console: [
        w('牛肉面 28元', 'Niúròumiàn èrshíbā yuán', 'Beef noodles ¥28'),
        w('加鸡蛋 3元，加牛肉 10元', 'Jiā jīdàn sān yuán, jiā niúròu shí yuán', 'Extra egg ¥3, extra beef ¥10'),
        w('现金可以，能找零', 'Xiànjīn kěyǐ, néng zhǎolíng', 'Cash is fine — you can give change'),
        l('🔋', '店里可以借充电宝，一小时2元', 'Diàn lǐ kěyǐ jiè chōngdiànbǎo, yì xiǎoshí liǎng yuán', 'Power banks to borrow: ¥2 an hour'),
      ],
      fields: [
        { id: 'method', by: 'b', label: w('顾客用什么付？', 'Gùkè yòng shénme fù?', 'How does the customer pay?'), type: 'choice', options: PAY_METHOD, answer: 'cash' },
        { id: 'given', by: 'b', label: w('顾客给了多少钱？', 'Gùkè gěi le duōshao qián?', 'How much did the customer hand over?'), type: 'number', unit: YUAN, answer: '100' },
        { id: 'total', by: 'a', label: w('一共多少钱？', 'Yígòng duōshao qián?', 'How much altogether?'), type: 'number', unit: YUAN, answer: '31' },
        { id: 'change', by: 'a', label: w('找你多少钱？', 'Zhǎo nǐ duōshao qián?', 'How much change do you get?'), type: 'number', unit: YUAN, answer: '69' },
      ],
    },
    {
      id: 'r5',
      title: w('付错了', 'fù cuò le', 'Wrong amount'),
      card: [
        l('🎁', '你在礼品店买一个杯子和一个本子。问一共多少钱。', 'Nǐ zài lǐpǐndiàn mǎi yí gè bēizi hé yí gè běnzi. Wèn yígòng duōshao qián.', 'At a gift shop you’re buying a mug and a notebook. Ask how much it is.'),
        l('😱', '你扫了店里的码，可是不小心付了85块。告诉店员。', 'Nǐ sǎo le diàn lǐ de mǎ, kěshì bù xiǎoxīn fù le bāshíwǔ kuài. Gàosu diànyuán.', 'You scan their code but pay ¥85 by mistake. Tell the cashier.'),
        l('📱', '请他们用微信转账把多的钱退给你，不要现金。', 'Qǐng tāmen yòng Wēixìn zhuǎnzhàng bǎ duō de qián tuì gěi nǐ, bú yào xiànjīn.', 'Ask them to send the difference back by WeChat transfer, not cash.'),
        l('💰', '问应该退你多少钱。', 'Wèn yīnggāi tuì nǐ duōshao qián.', 'Check how much they should give back.'),
      ],
      console: [
        l('☕', '杯子 39元', 'Bēizi sānshíjiǔ yuán', 'Mug ¥39'),
        l('📓', '本子 19元', 'Běnzi shíjiǔ yuán', 'Notebook ¥19'),
        w('多付的钱可以用微信转账退，也可以退现金', 'Duō fù de qián kěyǐ yòng Wēixìn zhuǎnzhàng tuì, yě kěyǐ tuì xiànjīn', 'Overpayments can go back by WeChat transfer or in cash'),
      ],
      fields: [
        { id: 'paid', by: 'b', label: w('顾客付了多少钱？', 'Gùkè fù le duōshao qián?', 'How much did the customer pay?'), type: 'number', unit: YUAN, answer: '85' },
        {
          id: 'refund_how', by: 'b', label: w('怎么退钱给顾客？', 'Zěnme tuì qián gěi gùkè?', 'How should the money go back?'), type: 'choice',
          options: [o('transfer', '微信转账', 'Wēixìn zhuǎnzhàng', 'WeChat transfer'), o('cash', '退现金', 'tuì xiànjīn', 'cash'), o('alipay', '支付宝转账', 'Zhīfùbǎo zhuǎnzhàng', 'Alipay transfer'), o('voucher', '给一张代金券', 'gěi yì zhāng dàijīnquàn', 'a voucher')],
          answer: 'transfer',
        },
        { id: 'total', by: 'a', label: w('一共应该付多少钱？', 'Yígòng yīnggāi fù duōshao qián?', 'How much should it have been?'), type: 'number', unit: YUAN, answer: '58' },
        { id: 'refund', by: 'a', label: w('应该退你多少钱？', 'Yīnggāi tuì nǐ duōshao qián?', 'How much should you get back?'), type: 'number', unit: YUAN, answer: '27' },
      ],
    },
  ],
};

// ───────────────────────────── 📦 网购退换货 Online return / exchange ─────────────────────────────

const ORDER_NO = w('订单号是多少？', 'Dìngdān hào shì duōshao?', 'Order number?');

const REASON = {
  colour: o('colour', '颜色不对', 'yánsè bú duì', 'wrong colour'),
  size: o('size', '尺码不合适', 'chǐmǎ bù héshì', 'wrong size'),
  broken: o('broken', '收到就坏了', 'shōudào jiù huài le', 'arrived broken'),
  missing: o('missing', '少发了东西', 'shǎo fā le dōngxi', 'something missing'),
  late: o('late', '到得太晚', 'dào de tài wǎn', 'arrived too late'),
  changed_mind: o('changed_mind', '不想要了', 'bù xiǎng yào le', 'changed their mind'),
};

const RETURN: ScenarioSpec = {
  id: 'sc-online-return',
  kind: 'scenario',
  title: 'Return something bought online',
  title_zh: '网购退换货',
  level: 'intermediate',
  topic: 'Online shopping',
  summary: 'One calls customer service with an English card — the order number, what’s wrong, refund or exchange, when the courier can come — the other has the shop’s rules, the stock and the refund.',
  role_names: { a: 'Customer', b: 'Customer service' },
  tutor_role: 'b',
  emoji: '📦',
  category: 'shopping',
  roles: { a: w('顾客', 'gùkè', 'Customer'), b: w('客服', 'kèfú', 'Customer service') },
  setup: {
    a: w('你在网上买的东西有问题，你联系网店的客服。', 'Nǐ zài wǎngshang mǎi de dōngxi yǒu wèntí, nǐ liánxì wǎngdiàn de kèfú.', 'Something you bought online has a problem, so you contact the shop’s customer service.'),
    b: w('你是网店的客服。退换货的规定、库存和退款都在你这儿。', 'Nǐ shì wǎngdiàn de kèfú. Tuìhuànhuò de guīdìng, kùcún hé tuìkuǎn dōu zài nǐ zhèr.', 'You’re the online shop’s customer service. You have the return rules, the stock and the refunds.'),
  },
  phrases: {
    a: [
      w('颜色不对，我想退货。', 'Yánsè bú duì, wǒ xiǎng tuìhuò.', 'It’s the wrong colour — I’d like to return it.'),
      w('我的订单号是四二六一九零。', 'Wǒ de dìngdān hào shì sì èr liù yāo jiǔ líng.', 'My order number is 426190.'),
      w('尺码太小了，能换大一号的吗？', 'Chǐmǎ tài xiǎo le, néng huàn dà yí hào de ma?', 'It’s too small — can I swap it for one size up?'),
      w('收到的时候就坏了。', 'Shōudào de shíhou jiù huài le.', 'It was already broken when it arrived.'),
      w('什么时候能退款？', 'Shénme shíhou néng tuìkuǎn?', 'When will I get the refund?'),
      w('快递员几点来取？', 'Kuàidìyuán jǐ diǎn lái qǔ?', 'What time will the courier come to collect it?'),
      w('运费谁出？', 'Yùnfèi shéi chū?', 'Who pays the postage?'),
    ],
    b: [
      w('请问您的订单号是多少？', 'Qǐngwèn nín de dìngdān hào shì duōshao?', 'What’s your order number, please?'),
      w('请问是什么原因？', 'Qǐngwèn shì shénme yuányīn?', 'What’s the reason, please?'),
      w('您是要退货还是换货？', 'Nín shì yào tuìhuò háishi huànhuò?', 'Would you like a refund or an exchange?'),
      w('能拍张照片发给我们吗？', 'Néng pāi zhāng zhàopiàn fā gěi wǒmen ma?', 'Could you take a photo and send it to us?'),
      w('我们安排快递员上门取件。', 'Wǒmen ānpái kuàidìyuán shàngmén qǔjiàn.', 'We’ll send a courier to collect it.'),
      w('退款三天内到账。', 'Tuìkuǎn sān tiān nèi dào zhàng.', 'The refund will reach you within three days.'),
      w('运费我们来出。', 'Yùnfèi wǒmen lái chū.', 'We’ll pay the postage.'),
      w('给您添麻烦了，真不好意思。', 'Gěi nín tiān máfan le, zhēn bù hǎoyìsi.', 'Sorry for the trouble.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('颜色不对', 'yánsè bú duì', 'The wrong colour'),
      card: [
        l('🎒', '你在网上买了一个蓝色的背包，收到的是绿色的。', 'Nǐ zài wǎngshang mǎi le yí gè lánsè de bēibāo, shōudào de shì lǜsè de.', 'You ordered a blue backpack online and a green one came.'),
        l('🔢', '你的订单号是387205。', 'Nǐ de dìngdān hào shì sān bā qī èr líng wǔ.', 'Your order number is 387205.'),
        l('💸', '你要退款，不要换。', 'Nǐ yào tuìkuǎn, bú yào huàn.', 'You want a refund, not an exchange.'),
        l('🕖', '你晚上六点以后才在家，让快递员七点来取。', 'Nǐ wǎnshang liù diǎn yǐhòu cái zài jiā, ràng kuàidìyuán qī diǎn lái qǔ.', 'You’re only home after 6 pm: ask the courier to collect it at 7 pm.'),
        l('💰', '问能退多少钱。', 'Wèn néng tuì duōshao qián.', 'Ask how much you’ll get back.'),
      ],
      console: [
        l('🎒', '背包 159元，包邮', 'Bēibāo yìbǎi wǔshíjiǔ yuán, bāoyóu', 'Backpack ¥159, free delivery'),
        w('发错货的话，运费我们出，全额退款', 'Fā cuò huò dehuà, yùnfèi wǒmen chū, quán\'é tuìkuǎn', 'If we sent the wrong item, we pay the postage and refund in full'),
        l('🚚', '快递员每天上午九点到晚上八点可以上门', 'Kuàidìyuán měi tiān shàngwǔ jiǔ diǎn dào wǎnshang bā diǎn kěyǐ shàngmén', 'Couriers can collect any time from 9 am to 8 pm'),
        w('退款三天内到账', 'Tuìkuǎn sān tiān nèi dào zhàng', 'Refunds arrive within three days'),
      ],
      fields: [
        { id: 'order', by: 'b', label: ORDER_NO, type: 'number', digits: true, answer: '387205' },
        { id: 'reason', by: 'b', label: w('是什么问题？', 'Shì shénme wèntí?', 'What’s the problem?'), type: 'choice', options: [REASON.colour, REASON.size, REASON.broken, REASON.late, REASON.changed_mind], answer: 'colour' },
        {
          id: 'want', by: 'b', label: w('顾客要退货还是换货？', 'Gùkè yào tuìhuò háishi huànhuò?', 'Refund or exchange?'), type: 'choice',
          options: [o('refund', '退货退款', 'tuìhuò tuìkuǎn', 'a refund'), o('exchange', '换货', 'huànhuò', 'an exchange'), o('keep', '不退了，留着', 'bú tuì le, liúzhe', 'keep it after all')],
          answer: 'refund',
        },
        { id: 'pickup', by: 'b', label: w('快递员几点去取？', 'Kuàidìyuán jǐ diǎn qù qǔ?', 'What time should the courier collect it?'), type: 'time', answer: '19:00' },
        { id: 'refund', by: 'a', label: w('能退多少钱？', 'Néng tuì duōshao qián?', 'How much will you get back?'), type: 'number', unit: YUAN, answer: '159' },
      ],
    },
    {
      id: 'r2',
      title: w('换大一号', 'huàn dà yí hào', 'One size up'),
      card: [
        l('👟', '你在网上买的运动鞋太小了。你想把42码换成43码。', 'Nǐ zài wǎngshang mǎi de yùndòngxié tài xiǎo le. Nǐ xiǎng bǎ sìshí\'èr mǎ huàn chéng sìshísān mǎ.', 'The trainers you bought online are too small. You want to swap size 42 for 43.'),
        l('🔢', '订单号：5160948。', 'Dìngdān hào: wǔ yāo liù líng jiǔ sì bā.', 'Order number: 5160948.'),
        l('🕙', '你只有星期六上午在家，让快递员十点来取。', 'Nǐ zhǐ yǒu xīngqīliù shàngwǔ zài jiā, ràng kuàidìyuán shí diǎn lái qǔ.', 'You’re only home on Saturday morning: ask the courier to come at 10 am.'),
        l('❓', '问运费谁出，新鞋多久能到。', 'Wèn yùnfèi shéi chū, xīn xié duōjiǔ néng dào.', 'Ask who pays the postage and how long the new pair will take.'),
      ],
      console: [
        l('✅', '这双鞋41码到44码都有货', 'Zhè shuāng xié sìshíyī mǎ dào sìshísì mǎ dōu yǒu huò', 'These trainers are in stock in sizes 41 to 44'),
        l('📮', '换尺码的话，寄回来的运费顾客自己出，12元', 'Huàn chǐmǎ dehuà, jì huílai de yùnfèi gùkè zìjǐ chū, shí\'èr yuán', 'For a size swap, the customer pays the return postage: ¥12'),
        l('🚚', '新鞋寄出以后两天到', 'Xīn xié jì chū yǐhòu liǎng tiān dào', 'The new pair arrives two days after it’s sent'),
      ],
      fields: [
        { id: 'order', by: 'b', label: ORDER_NO, type: 'number', digits: true, answer: '5160948' },
        { id: 'new_size', by: 'b', label: w('要换成几码？', 'Yào huàn chéng jǐ mǎ?', 'Which size does the customer want instead?'), type: 'number', unit: w('码', 'mǎ', 'size'), answer: '43' },
        { id: 'pickup', by: 'b', label: w('快递员几点去取？', 'Kuàidìyuán jǐ diǎn qù qǔ?', 'What time should the courier collect it?'), type: 'time', answer: '10:00' },
        { id: 'postage', by: 'a', label: w('你要付多少运费？', 'Nǐ yào fù duōshao yùnfèi?', 'How much postage do you pay?'), type: 'number', unit: YUAN, answer: '12' },
        { id: 'days', by: 'a', label: w('新鞋寄出以后几天到？', 'Xīn xié jì chū yǐhòu jǐ tiān dào?', 'How many days after sending does the new pair arrive?'), type: 'number', unit: DAYS, answer: '2' },
      ],
    },
    {
      id: 'r3',
      title: w('收到就坏了', 'shōudào jiù huài le', 'Broken on arrival'),
      card: [
        l('🫖', '你买的电水壶收到的时候就裂了。', 'Nǐ mǎi de diànshuǐhú shōudào de shíhou jiù liè le.', 'The electric kettle you bought arrived cracked.'),
        l('🔢', '订单号：0284316。', 'Dìngdān hào: líng èr bā sì sān yāo liù.', 'Order number: 0284316.'),
        l('🔄', '你想换一个新的。要是没货了，就退款。', 'Nǐ xiǎng huàn yí gè xīn de. Yàoshi méi huò le, jiù tuìkuǎn.', 'You’d like a new one instead. If they’re out of stock, take a refund.'),
        l('❓', '问要不要把坏的寄回去，能退多少钱。', 'Wèn yào bu yào bǎ huài de jì huíqu, néng tuì duōshao qián.', 'Ask whether you need to send the broken one back, and how much you’d get back.'),
      ],
      console: [
        l('❌', '这款电水壶没货了，下个月才有', 'Zhè kuǎn diànshuǐhú méi huò le, xià gè yuè cái yǒu', 'This kettle is out of stock until next month'),
        l('🫖', '电水壶 129元，坏了的可以全额退款', 'Diànshuǐhú yìbǎi èrshíjiǔ yuán, huài le de kěyǐ quán\'é tuìkuǎn', 'Kettle ¥129 — a broken one gets a full refund'),
        l('📷', '不用寄回来，拍张照片发过来就行', 'Búyòng jì huílai, pāi zhāng zhàopiàn fā guòlai jiù xíng', 'No need to send it back — a photo is enough'),
      ],
      fields: [
        { id: 'order', by: 'b', label: ORDER_NO, type: 'number', digits: true, answer: '0284316' },
        { id: 'reason', by: 'b', label: w('是什么问题？', 'Shì shénme wèntí?', 'What’s the problem?'), type: 'choice', options: [REASON.colour, REASON.size, REASON.broken, REASON.missing, REASON.late], answer: 'broken' },
        {
          id: 'outcome', by: 'b', label: w('顾客最后要什么？', 'Gùkè zuìhòu yào shénme?', 'What does the customer settle on?'), type: 'choice',
          options: [o('refund', '退款', 'tuìkuǎn', 'a refund'), o('exchange', '换一个新的', 'huàn yí gè xīn de', 'a new one'), o('wait', '等下个月有货再换', 'děng xià gè yuè yǒu huò zài huàn', 'wait for new stock next month')],
          answer: 'refund',
        },
        {
          id: 'send_back', by: 'a', label: w('坏的水壶要寄回去吗？', 'Huài de shuǐhú yào jì huíqu ma?', 'Does the broken kettle need to go back?'), type: 'choice',
          options: [o('photo', '不用，拍照就行', 'búyòng, pāizhào jiù xíng', 'no — a photo is enough'), o('courier', '要，快递员上门取', 'yào, kuàidìyuán shàngmén qǔ', 'yes — a courier collects it'), o('post', '要，自己寄回去', 'yào, zìjǐ jì huíqu', 'yes — you post it back yourself')],
          answer: 'photo',
        },
        { id: 'refund', by: 'a', label: w('能退多少钱？', 'Néng tuì duōshao qián?', 'How much will you get back?'), type: 'number', unit: YUAN, answer: '129' },
      ],
    },
    {
      id: 'r4',
      title: w('少发了一件', 'shǎo fā le yí jiàn', 'One item missing'),
      card: [
        l('📦', '你买了三件T恤，只收到两件。', 'Nǐ mǎi le sān jiàn T xù, zhǐ shōudào liǎng jiàn.', 'You ordered 3 T-shirts but only 2 came.'),
        l('🔢', '订单号：7735102。', 'Dìngdān hào: qī qī sān wǔ yāo líng èr.', 'Order number: 7735102.'),
        l('👕', '少了白色L号的那件。', 'Shǎo le báisè L hào de nà jiàn.', 'The missing one is the white one in size L.'),
        l('🚚', '你不要退款，请他们把那件寄过来。', 'Nǐ bú yào tuìkuǎn, qǐng tāmen bǎ nà jiàn jì guòlai.', 'You don’t want a refund: ask them to send it.'),
        l('❓', '问什么时候能到，他们怎么补偿你。', 'Wèn shénme shíhou néng dào, tāmen zěnme bǔcháng nǐ.', 'Ask when it will arrive and what they’ll do to make up for it.'),
      ],
      console: [
        l('🔎', '仓库查到：有一件T恤漏发了', 'Cāngkù chá dào: yǒu yí jiàn T xù lòu fā le', 'The warehouse confirms: one T-shirt was left out'),
        l('🚚', '今天补发，明天下午到', 'Jīntiān bǔfā, míngtiān xiàwǔ dào', 'Sent today, arriving tomorrow afternoon'),
        l('🎁', '补偿：送一张10元的优惠券，下次买东西用', 'Bǔcháng: sòng yì zhāng shí yuán de yōuhuìquàn, xià cì mǎi dōngxi yòng', 'To make up for it: a ¥10 coupon for next time'),
      ],
      fields: [
        { id: 'order', by: 'b', label: ORDER_NO, type: 'number', digits: true, answer: '7735102' },
        {
          id: 'missing', by: 'b', label: w('少了哪件？', 'Shǎo le nǎ jiàn?', 'Which one is missing?'), type: 'choice',
          options: [o('white_l', '白色L号', 'báisè L hào', 'white, size L'), o('white_m', '白色M号', 'báisè M hào', 'white, size M'), o('black_l', '黑色L号', 'hēisè L hào', 'black, size L'), o('blue_l', '蓝色L号', 'lánsè L hào', 'blue, size L')],
          answer: 'white_l',
        },
        {
          id: 'want', by: 'b', label: w('顾客要什么？', 'Gùkè yào shénme?', 'What does the customer want?'), type: 'choice',
          options: [o('send', '把少的那件寄过来', 'bǎ shǎo de nà jiàn jì guòlai', 'send the missing one'), o('refund', '退那件的钱', 'tuì nà jiàn de qián', 'a refund for it'), o('cancel', '整个订单都退', 'zhěnggè dìngdān dōu tuì', 'return the whole order')],
          answer: 'send',
        },
        {
          id: 'arrive', by: 'a', label: w('什么时候能到？', 'Shénme shíhou néng dào?', 'When will it arrive?'), type: 'choice',
          options: [o('tmr_pm', '明天下午', 'míngtiān xiàwǔ', 'tomorrow afternoon'), o('tmr_am', '明天上午', 'míngtiān shàngwǔ', 'tomorrow morning'), o('day_after', '后天', 'hòutiān', 'the day after tomorrow'), o('next_week', '下个星期', 'xià gè xīngqī', 'next week')],
          answer: 'tmr_pm',
        },
        { id: 'coupon', by: 'a', label: w('优惠券多少钱？', 'Yōuhuìquàn duōshao qián?', 'How much is the coupon worth?'), type: 'number', unit: YUAN, answer: '10' },
      ],
    },
    {
      id: 'r5',
      title: w('过了七天', 'guò le qī tiān', 'Past the seven days'),
      card: [
        l('👗', '你在网上买了一条裙子，现在不喜欢了，想退。没什么问题，就是不想要了。', 'Nǐ zài wǎngshang mǎi le yì tiáo qúnzi, xiànzài bù xǐhuan le, xiǎng tuì. Méi shénme wèntí, jiù shì bù xiǎng yào le.', 'You bought a dress online and don’t like it any more. Nothing’s wrong with it — you’ve just changed your mind.'),
        l('🔢', '订单号：6091873。', 'Dìngdān hào: liù líng jiǔ yāo bā qī sān.', 'Order number: 6091873.'),
        l('📅', '你是九天以前收到的。', 'Nǐ shì jiǔ tiān yǐqián shōudào de.', 'It arrived 9 days ago.'),
        l('🔄', '要是不能退，就问能不能换成黑色的。', 'Yàoshi bù néng tuì, jiù wèn néng bu néng huàn chéng hēisè de.', 'If you can’t return it, ask to swap it for a black one.'),
        l('❓', '问不想要的东西几天内能退，快递员什么时候来。', 'Wèn bù xiǎng yào de dōngxi jǐ tiān nèi néng tuì, kuàidìyuán shénme shíhou lái.', 'Ask how many days you have to return something you don’t want, and when the courier will come.'),
      ],
      console: [
        l('📅', '七天无理由退货：收到七天以后就不能退了', 'Qī tiān wú lǐyóu tuìhuò: shōudào qī tiān yǐhòu jiù bù néng tuì le', 'Returns for any reason: within 7 days of delivery only'),
        w('十五天内可以换颜色或者尺码，运费我们出', 'Shíwǔ tiān nèi kěyǐ huàn yánsè huòzhě chǐmǎ, yùnfèi wǒmen chū', 'Swaps of colour or size within 15 days — we pay the postage'),
        w('这条裙子黑色、白色、红色都有货', 'Zhè tiáo qúnzi hēisè, báisè, hóngsè dōu yǒu huò', 'This dress is in stock in black, white and red'),
        l('🚚', '快递员明天下午三点上门取件', 'Kuàidìyuán míngtiān xiàwǔ sān diǎn shàngmén qǔjiàn', 'The courier can collect it tomorrow at 3 pm'),
      ],
      fields: [
        { id: 'order', by: 'b', label: ORDER_NO, type: 'number', digits: true, answer: '6091873' },
        { id: 'days', by: 'b', label: w('顾客收到几天了？', 'Gùkè shōudào jǐ tiān le?', 'How many days ago did it arrive?'), type: 'number', unit: DAYS, answer: '9' },
        { id: 'colour', by: 'b', label: w('换成什么颜色？', 'Huàn chéng shénme yánsè?', 'Which colour instead?'), type: 'choice', options: [COLOUR.black, COLOUR.white, COLOUR.red, COLOUR.navy], answer: 'black' },
        { id: 'return_days', by: 'a', label: w('不想要的东西几天内能退？', 'Bù xiǎng yào de dōngxi jǐ tiān nèi néng tuì?', 'Within how many days can you return something you don’t want?'), type: 'number', unit: DAYS, answer: '7' },
        { id: 'pickup', by: 'a', label: w('快递员几点来？', 'Kuàidìyuán jǐ diǎn lái?', 'What time is the courier coming?'), type: 'time', answer: '15:00' },
      ],
    },
  ],
};

export const FOOD_SHOPPING_SCENARIOS: ScenarioSpec[] = [
  RESTAURANT,
  MILK_TEA,
  DELIVERY,
  DINNER,
  MARKET,
  CLOTHES,
  MOBILE_PAY,
  RETURN,
];
