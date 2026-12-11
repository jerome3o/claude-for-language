/**
 * 🛒 Shopkeeper (卖东西) — the packs (DATA; the rules are ./shop.ts). A shopping list names KINDS of things ("something to
 * drink", "something round") so the seller can price whatever is really on the table or around them; the budget and the
 * haggle aim decide the stars. Beginner: a little shop (small prices); intermediate: bigger buys, harder bargaining.
 * The Lab app reads them from `NewGames.kt` (generated: android-lab/parity/gen-new-games.ts).
 */

import type { ActivityWord, ShopSpec, ShopWant } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const want = (emoji: string, hanzi: string, pinyin: string, english: string): ShopWant => ({ emoji, hanzi, pinyin, english });

const BUYER_PHRASES: ActivityWord[] = [
  w('这个多少钱？', 'Zhège duōshao qián?', 'How much is this?'),
  w('太贵了！', 'Tài guì le!', 'Too expensive!'),
  w('便宜一点儿吧。', 'Piányi yìdiǎnr ba.', 'Make it a bit cheaper.'),
  w('十块行吗？', 'Shí kuài xíng ma?', 'Would ten yuan be OK?'),
  w('我买两个，便宜点儿吧。', 'Wǒ mǎi liǎng gè, piányi diǎnr ba.', 'I’ll buy two — give me a better price.'),
  w('我只有二十块。', 'Wǒ zhǐ yǒu èrshí kuài.', 'I’ve only got twenty yuan.'),
  w('好，我要了。', 'Hǎo, wǒ yào le.', 'OK, I’ll take it.'),
];

const VENDOR_PHRASES: ActivityWord[] = [
  w('你要什么？', 'Nǐ yào shénme?', 'What would you like?'),
  w('这个质量很好。', 'Zhège zhìliàng hěn hǎo.', 'This is good quality.'),
  w('不能再便宜了。', 'Bù néng zài piányi le.', 'I can’t go any lower.'),
  w('最低十五块。', 'Zuì dī shíwǔ kuài.', 'Fifteen yuan at the lowest.'),
  w('好吧，卖给你。', 'Hǎo ba, mài gěi nǐ.', 'All right, it’s yours.'),
  w('还要别的吗？', 'Hái yào bié de ma?', 'Anything else?'),
];

export const SHOP_BEGINNER: ShopSpec = {
  id: 'shop-little-shop',
  kind: 'shop',
  title: 'Shopkeeper: a little shop',
  title_zh: '卖东西',
  level: 'beginner',
  topic: 'Shopping',
  summary: 'One sells the real things on the table — names and prices typed in Chinese on a price board; the other buys from a shopping list, within a budget, and haggles.',
  role_names: { a: 'Buyer', b: 'Seller' },
  tutor_role: 'b',
  category: 'shopping',
  emoji: '🛒',
  lists: [
    {
      title: w('买点儿吃的喝的', 'mǎi diǎnr chī de hē de', 'Something to eat and drink'),
      wants: [want('🥤', '喝的东西', 'hē de dōngxi', 'something to drink'), want('🍪', '吃的东西', 'chī de dōngxi', 'something to eat')],
      budget: 30,
      aim_pct: 20,
      tips: [
        w('一瓶水：两三块。', 'Yì píng shuǐ: liǎng sān kuài.', 'A bottle of water: 2–3 yuan.'),
        w('一个苹果：三四块。', 'Yí gè píngguǒ: sān sì kuài.', 'An apple: 3–4 yuan.'),
        w('一杯咖啡：二十块左右。', 'Yì bēi kāfēi: èrshí kuài zuǒyòu.', 'A coffee: about 20 yuan.'),
      ],
    },
    {
      title: w('买文具', 'mǎi wénjù', 'Stationery'),
      wants: [
        want('✏️', '写字的东西', 'xiě zì de dōngxi', 'something to write with'),
        want('📒', '可以写字的本子', 'kěyǐ xiě zì de běnzi', 'something to write on'),
        want('🟥', '红色的东西', 'hóngsè de dōngxi', 'something red'),
      ],
      budget: 40,
      aim_pct: 20,
      tips: [
        w('一支笔：五块左右。', 'Yì zhī bǐ: wǔ kuài zuǒyòu.', 'A pen: about 5 yuan.'),
        w('一个本子：十块左右。', 'Yí gè běnzi: shí kuài zuǒyòu.', 'A notebook: about 10 yuan.'),
        w('先说贵一点儿，他会讲价。', 'Xiān shuō guì yìdiǎnr, tā huì jiǎngjià.', 'Start a bit high — he will haggle.'),
      ],
    },
    {
      title: w('买三样东西', 'mǎi sān yàng dōngxi', 'Three things'),
      wants: [
        want('⚪', '圆的东西', 'yuán de dōngxi', 'something round'),
        want('🧸', '软的东西', 'ruǎn de dōngxi', 'something soft'),
        want('🔹', '比手机小的东西', 'bǐ shǒujī xiǎo de dōngxi', 'something smaller than a phone'),
      ],
      budget: 50,
      aim_pct: 20,
      tips: [
        w('小东西：五到十块。', 'Xiǎo dōngxi: wǔ dào shí kuài.', 'Small things: 5–10 yuan.'),
        w('他说太贵了，可以便宜一点儿。', 'Tā shuō tài guì le, kěyǐ piányi yìdiǎnr.', 'If he says it’s too dear, you can drop a little.'),
      ],
    },
    {
      title: w('买礼物', 'mǎi lǐwù', 'A present'),
      wants: [
        want('🎁', '送给朋友的礼物', 'sòng gěi péngyou de lǐwù', 'a present for a friend'),
        want('👜', '可以装东西的', 'kěyǐ zhuāng dōngxi de', 'something to carry things in'),
      ],
      budget: 100,
      aim_pct: 25,
      tips: [
        w('一个包：五十到八十块。', 'Yí gè bāo: wǔshí dào bāshí kuài.', 'A bag: 50–80 yuan.'),
        w('一个杯子：二三十块。', 'Yí gè bēizi: èr sānshí kuài.', 'A cup: 20–30 yuan.'),
        w('礼物可以说贵一点儿。', 'Lǐwù kěyǐ shuō guì yìdiǎnr.', 'A present can be priced a bit higher.'),
      ],
    },
  ],
  buyer_phrases: BUYER_PHRASES,
  vendor_phrases: VENDOR_PHRASES,
};

export const SHOP_INTERMEDIATE: ShopSpec = {
  id: 'shop-bargain-hard',
  kind: 'shop',
  title: 'Shopkeeper: bigger buys',
  title_zh: '卖东西：讲价',
  level: 'intermediate',
  topic: 'Shopping',
  summary: 'Bigger buys and a tighter budget: the seller prices what is around you in Chinese, the buyer has to get everything on the list and bargain hard.',
  role_names: { a: 'Buyer', b: 'Seller' },
  tutor_role: 'b',
  category: 'shopping',
  emoji: '🛒',
  lists: [
    {
      title: w('搬家', 'bānjiā', 'Moving in'),
      wants: [
        want('🍳', '厨房用的东西', 'chúfáng yòng de dōngxi', 'something for the kitchen'),
        want('🪑', '可以坐的东西', 'kěyǐ zuò de dōngxi', 'something to sit on'),
        want('🔌', '用电的东西', 'yòng diàn de dōngxi', 'something electric'),
      ],
      budget: 300,
      aim_pct: 30,
      tips: [
        w('一把椅子：一百块左右。', 'Yì bǎ yǐzi: yìbǎi kuài zuǒyòu.', 'A chair: about 100 yuan.'),
        w('一个锅：八十块左右。', 'Yí gè guō: bāshí kuài zuǒyòu.', 'A pan: about 80 yuan.'),
        w('他要买好几样，可以打折。', 'Tā yào mǎi hǎo jǐ yàng, kěyǐ dǎzhé.', 'He’s buying several things — you can give a discount.'),
      ],
    },
    {
      title: w('出去旅行', 'chūqu lǚxíng', 'Off on a trip'),
      wants: [
        want('🧳', '旅行用的东西', 'lǚxíng yòng de dōngxi', 'something for the trip'),
        want('🥪', '路上吃的', 'lùshang chī de', 'something to eat on the way'),
        want('📷', '可以拍照的东西', 'kěyǐ pāizhào de dōngxi', 'something to take photos with'),
      ],
      budget: 500,
      aim_pct: 30,
      tips: [
        w('相机很贵，先说三百。', 'Xiàngjī hěn guì, xiān shuō sānbǎi.', 'A camera is dear — start at 300.'),
        w('吃的东西不能便宜太多。', 'Chī de dōngxi bù néng piányi tài duō.', 'Don’t drop much on food.'),
      ],
    },
    {
      title: w('给家人买礼物', 'gěi jiārén mǎi lǐwù', 'Presents for the family'),
      wants: [
        want('💐', '给妈妈的礼物', 'gěi māma de lǐwù', 'a present for Mum'),
        want('🧸', '给小孩儿的礼物', 'gěi xiǎoháir de lǐwù', 'a present for a child'),
        want('💎', '贵一点儿的东西', 'guì yìdiǎnr de dōngxi', 'something a bit special'),
      ],
      budget: 400,
      aim_pct: 25,
      tips: [
        w('好东西可以说质量好。', 'Hǎo dōngxi kěyǐ shuō zhìliàng hǎo.', 'Say the good things are good quality.'),
        w('他说别的店便宜，你就说我们的更好。', 'Tā shuō bié de diàn piányi, nǐ jiù shuō wǒmen de gèng hǎo.', 'If he says another shop is cheaper, say yours is better.'),
      ],
    },
  ],
  buyer_phrases: BUYER_PHRASES,
  vendor_phrases: VENDOR_PHRASES,
};

/** Easiest first (they join the catalogue in this order). */
export const SHOP_PACKS: ShopSpec[] = [SHOP_BEGINNER, SHOP_INTERMEDIATE];
