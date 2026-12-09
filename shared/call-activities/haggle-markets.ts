/**
 * 💰 Haggling at a market (讨价还价) — the markets: DATA (rules in ./haggle.ts). A market is a spec: its goods
 * (one a round, easiest first), the tactics the buyer's cards ask for, and both sides' phrasebooks. Add one by
 * appending a spec to HAGGLE_MARKETS (the shared test checks it), then regenerate the Lab app's copy
 * (android-lab/parity/gen-market-games.ts).
 *
 * Prices are whole yuan: `list` (the vendor opens with it) > `limit` (the buyer never pays more) > `target`
 * (the buyer's aim) ≥ `floor` (the vendor's secret lowest).
 */

import type { HaggleSpec } from './types';

const W = (hanzi: string, pinyin: string, english: string) => ({ hanzi, pinyin, english });

/** 夜市 — a night market: T-shirt, lanterns, tea, a bag, a toy panda (elementary). */
const NIGHT_MARKET: HaggleSpec = {
  id: 'haggle-night-market',
  kind: 'haggle',
  title: 'Haggle at the night market',
  title_zh: '夜市讨价还价',
  level: 'elementary',
  topic: 'Shopping',
  summary: 'One buys with an English card (an aim, a walk-away price, a tactic), the other sells from a Chinese console with a secret lowest price — haggle on a live price board.',
  role_names: { a: 'Buyer', b: 'Vendor' },
  tutor_role: 'b',
  market: W('夜市', 'yèshì', 'the night market'),
  tactics: [
    {
      id: 'too_expensive',
      emoji: '😱',
      english: 'Act shocked at the price and ask for it cheaper',
      hint: 'React to the first price as if it were a joke — then ask for a better one.',
      say: [
        W('太贵了！', 'Tài guì le!', 'Too expensive!'),
        W('便宜点儿吧。', 'Piányi diǎnr ba.', 'Make it a bit cheaper.'),
        W('能不能便宜一点儿？', 'Néng bu néng piányi yìdiǎnr?', 'Can you make it a little cheaper?'),
      ],
    },
    {
      id: 'buy_two',
      emoji: '✌️',
      english: 'Buy two and ask for a discount',
      hint: 'Ask what two would cost, then ask for a better price for both.',
      say: [
        W('两个多少钱？', 'Liǎng ge duōshao qián?', 'How much for two?'),
        W('我买两个，便宜点儿吧。', 'Wǒ mǎi liǎng ge, piányi diǎnr ba.', 'I’m buying two — make it cheaper.'),
        W('两个五十，怎么样？', 'Liǎng ge wǔshí, zěnmeyàng?', 'Fifty for both, how about it?'),
      ],
    },
    {
      id: 'walk_away',
      emoji: '🚶',
      english: 'Pretend to walk away',
      hint: 'Say you’ll look around, turn away slowly — and wait to be called back.',
      say: [
        W('算了，我再看看。', 'Suàn le, wǒ zài kànkan.', 'Forget it, I’ll look around.'),
        W('那我去别家看看。', 'Nà wǒ qù bié jiā kànkan.', 'Then I’ll try another stall.'),
        W('太贵了，不要了。', 'Tài guì le, bú yào le.', 'Too expensive, I don’t want it.'),
      ],
    },
    {
      id: 'flaw',
      emoji: '🔍',
      english: 'Point out a flaw',
      hint: 'Find something wrong with it — a mark, a scratch, the colour, the quality.',
      say: [
        W('你看，这里有点儿脏。', 'Nǐ kàn, zhèlǐ yǒudiǎnr zāng.', 'Look, it’s a bit dirty here.'),
        W('这儿坏了一点儿。', 'Zhèr huàile yìdiǎnr.', 'It’s a little damaged here.'),
        W('颜色不太好看。', 'Yánsè bú tài hǎokàn.', 'The colour isn’t great.'),
      ],
    },
    {
      id: 'cash_only',
      emoji: '💵',
      english: 'Say you only have so much cash on you',
      hint: 'Show your wallet: that’s all you’ve got. (They might say you can scan to pay…)',
      say: [
        W('我身上只有五十块现金。', 'Wǒ shēnshang zhǐ yǒu wǔshí kuài xiànjīn.', 'I’ve only got fifty kuai in cash on me.'),
        W('我没带那么多钱。', 'Wǒ méi dài nàme duō qián.', 'I didn’t bring that much money.'),
        W('五十，行不行？', 'Wǔshí, xíng bu xíng?', 'Fifty — yes or no?'),
      ],
    },
  ],
  goods: [
    {
      emoji: '👕',
      item: W('一件T恤', 'yí jiàn T xù', 'a T-shirt'),
      want: W('我想买一件白色的T恤，大号的。', 'Wǒ xiǎng mǎi yí jiàn báisè de T xù, dà hào de.', 'A white T-shirt, size L.'),
      list: 120,
      floor: 50,
      target: 60,
      limit: 80,
      tactic: 'too_expensive',
      drops: [
        W('他说“太贵了” → 可以降到一百。', 'Tā shuō “tài guì le” → kěyǐ jiàng dào yìbǎi.', 'He says it’s too expensive → you can drop to 100.'),
        W('他出价很低 → 说“不可能”，再降一点儿。', 'Tā chū jià hěn dī → shuō “bù kěnéng”, zài jiàng yìdiǎnr.', 'He offers very low → say “impossible”, drop a little.'),
        W('他要走 → 最低五十，卖给他。', 'Tā yào zǒu → zuì dī wǔshí, mài gěi tā.', 'He starts to leave → fifty is your lowest: sell it.'),
      ],
      lines: [
        W('这是纯棉的，质量很好。', 'Zhè shì chún mián de, zhìliàng hěn hǎo.', 'It’s pure cotton, very good quality.'),
        W('一百，不能再少了。', 'Yìbǎi, bù néng zài shǎo le.', 'A hundred — I can’t go lower.'),
        W('你给多少？', 'Nǐ gěi duōshao?', 'What will you give me?'),
      ],
    },
    {
      emoji: '🏮',
      item: W('两个灯笼', 'liǎng ge dēnglong', 'two paper lanterns'),
      want: W('我要两个灯笼，一个送朋友。', 'Wǒ yào liǎng ge dēnglong, yí ge sòng péngyou.', 'Two red paper lanterns — one is a present for a friend.'),
      list: 70,
      floor: 40,
      target: 45,
      limit: 55,
      tactic: 'buy_two',
      drops: [
        W('他说买两个 → 两个六十。', 'Tā shuō mǎi liǎng ge → liǎng ge liùshí.', 'He says he’ll buy two → sixty for both.'),
        W('他还说贵 → 两个五十。', 'Tā hái shuō guì → liǎng ge wǔshí.', 'Still too expensive → fifty for both.'),
        W('他要走 → 最低四十。', 'Tā yào zǒu → zuì dī sìshí.', 'He starts to leave → forty at the lowest.'),
      ],
      lines: [
        W('一个三十五，两个七十。', 'Yí ge sānshíwǔ, liǎng ge qīshí.', 'Thirty-five each, seventy for two.'),
        W('手工做的，很漂亮！', 'Shǒugōng zuò de, hěn piàoliang!', 'Handmade — very pretty!'),
        W('好吧，两个给你六十。', 'Hǎo ba, liǎng ge gěi nǐ liùshí.', 'Fine — sixty for the two.'),
      ],
    },
    {
      emoji: '🍵',
      item: W('一斤茶叶', 'yì jīn cháyè', 'a jin (half a kilo) of tea'),
      want: W('我想买一斤绿茶。', 'Wǒ xiǎng mǎi yì jīn lǜchá.', 'Half a kilo (一斤) of green tea.'),
      list: 380,
      floor: 200,
      target: 240,
      limit: 300,
      tactic: 'walk_away',
      drops: [
        W('他说太贵 → 三百五。', 'Tā shuō tài guì → sānbǎi wǔ.', 'He says it’s too expensive → 350.'),
        W('他说“我再看看”，要走 → 马上叫他回来：两百八！', 'Tā shuō “wǒ zài kànkan”, yào zǒu → mǎshàng jiào tā huílai: liǎng bǎi bā!', 'He says he’ll look around and turns away → call him straight back: 280!'),
        W('他第二次要走 → 最低两百。', 'Tā dì èr cì yào zǒu → zuì dī liǎng bǎi.', 'He walks off a second time → 200 at the lowest.'),
      ],
      lines: [
        W('回来回来！好商量。', 'Huílai huílai! Hǎo shāngliang.', 'Come back, come back! We can work something out.'),
        W('这是今年的新茶。', 'Zhè shì jīnnián de xīn chá.', 'This is this year’s new tea.'),
        W('你说个价吧。', 'Nǐ shuō ge jià ba.', 'Name your price.'),
      ],
    },
    {
      emoji: '👜',
      item: W('一个包', 'yí ge bāo', 'a bag'),
      want: W('我想看看这个包。', 'Wǒ xiǎng kànkan zhège bāo.', 'The brown shoulder bag (it has a small scratch).'),
      list: 450,
      floor: 180,
      target: 220,
      limit: 300,
      tactic: 'flaw',
      drops: [
        W('他发现问题 → 承认，降到三百。', 'Tā fāxiàn wèntí → chéngrèn, jiàng dào sānbǎi.', 'He spots the flaw → admit it, drop to 300.'),
        W('他还说不好 → 两百五。', 'Tā hái shuō bù hǎo → liǎng bǎi wǔ.', 'He keeps finding fault → 250.'),
        W('他要走 → 最低一百八。', 'Tā yào zǒu → zuì dī yìbǎi bā.', 'He starts to leave → 180 at the lowest.'),
      ],
      lines: [
        W('这是真皮的。', 'Zhè shì zhēn pí de.', 'It’s real leather.'),
        W('有一点点问题，不影响用。', 'Yǒu yìdiǎndiǎn wèntí, bù yǐngxiǎng yòng.', 'A tiny flaw — it doesn’t affect anything.'),
        W('三百，最少了。', 'Sānbǎi, zuì shǎo le.', 'Three hundred, that’s the least.'),
      ],
    },
    {
      emoji: '🐼',
      item: W('一个熊猫玩偶', 'yí ge xióngmāo wán’ǒu', 'a toy panda'),
      want: W('我想买这个熊猫，送给我侄女。', 'Wǒ xiǎng mǎi zhège xióngmāo, sòng gěi wǒ zhínǚ.', 'The cuddly panda — a present for your niece.'),
      list: 98,
      floor: 45,
      target: 50,
      limit: 70,
      tactic: 'cash_only',
      drops: [
        W('他说只有五十块现金 → 说“可以扫码，微信也行”。', 'Tā shuō zhǐ yǒu wǔshí kuài xiànjīn → shuō “kěyǐ sǎo mǎ, Wēixìn yě xíng”.', 'He says he only has fifty in cash → say he can scan to pay, WeChat is fine.'),
        W('他坚持 → 六十。', 'Tā jiānchí → liùshí.', 'He insists → sixty.'),
        W('他要走 → 五十也行。', 'Tā yào zǒu → wǔshí yě xíng.', 'He starts to leave → fifty will do.'),
      ],
      lines: [
        W('没关系，可以扫码。', 'Méi guānxi, kěyǐ sǎo mǎ.', 'No problem, you can scan to pay.'),
        W('小孩儿都喜欢这个。', 'Xiǎoháir dōu xǐhuan zhège.', 'All the kids love this one.'),
        W('现金还是微信？', 'Xiànjīn háishi Wēixìn?', 'Cash or WeChat?'),
      ],
    },
  ],
  buyer_phrases: [
    W('老板，这个多少钱？', 'Lǎobǎn, zhège duōshao qián?', 'Boss, how much is this?'),
    W('太贵了！', 'Tài guì le!', 'Too expensive!'),
    W('便宜点儿吧。', 'Piányi diǎnr ba.', 'Make it a bit cheaper.'),
    W('六十块，行吗？', 'Liùshí kuài, xíng ma?', 'Sixty kuai, OK?'),
    W('最低多少钱？', 'Zuì dī duōshao qián?', 'What’s your lowest price?'),
    W('算了，我再看看。', 'Suàn le, wǒ zài kànkan.', 'Forget it, I’ll look around.'),
    W('好，成交！', 'Hǎo, chéngjiāo!', 'OK, deal!'),
    W('可以用微信吗？', 'Kěyǐ yòng Wēixìn ma?', 'Can I pay with WeChat?'),
    W('我付现金。', 'Wǒ fù xiànjīn.', 'I’ll pay cash.'),
  ],
  vendor_phrases: [
    W('随便看看，喜欢可以试试。', 'Suíbiàn kànkan, xǐhuan kěyǐ shìshi.', 'Have a look — try it on if you like it.'),
    W('这个质量很好。', 'Zhège zhìliàng hěn hǎo.', 'This is good quality.'),
    W('已经很便宜了！', 'Yǐjīng hěn piányi le!', 'That’s already cheap!'),
    W('你给多少？', 'Nǐ gěi duōshao?', 'What will you give me?'),
    W('不行不行，我要亏本了。', 'Bù xíng bù xíng, wǒ yào kuīběn le.', 'No, no — I’d be selling at a loss.'),
    W('最少八十块。', 'Zuì shǎo bāshí kuài.', 'Eighty kuai at least.'),
    W('好吧好吧，卖给你了。', 'Hǎo ba hǎo ba, mài gěi nǐ le.', 'Fine, fine — it’s yours.'),
    W('现金还是微信？', 'Xiànjīn háishi Wēixìn?', 'Cash or WeChat?'),
    W('扫这个码就行。', 'Sǎo zhège mǎ jiù xíng.', 'Just scan this code.'),
  ],
};

/** 古玩市场 — an antiques market: a bracelet, a vase, a calligraphy scroll, a tea set (intermediate, bigger numbers). */
const ANTIQUES_MARKET: HaggleSpec = {
  id: 'haggle-antiques',
  kind: 'haggle',
  title: 'Haggle at the antiques market',
  title_zh: '古玩市场讲价',
  level: 'intermediate',
  topic: 'Shopping',
  summary: 'Bigger prices, tougher vendors: ask for the lowest price, compare stalls, play the poor student, promise to come back.',
  role_names: { a: 'Buyer', b: 'Vendor' },
  tutor_role: 'b',
  market: W('古玩市场', 'gǔwán shìchǎng', 'the antiques market'),
  tactics: [
    {
      id: 'lowest',
      emoji: '🎯',
      english: 'Ask for their lowest price straight out',
      hint: 'Skip the dance: ask for the real lowest price — then still push a little.',
      say: [
        W('你说个最低价吧。', 'Nǐ shuō ge zuì dī jià ba.', 'Just tell me your lowest price.'),
        W('最低多少？', 'Zuì dī duōshao?', 'What’s the lowest?'),
        W('再便宜一点儿，我就买。', 'Zài piányi yìdiǎnr, wǒ jiù mǎi.', 'A little cheaper and I’ll buy it.'),
      ],
    },
    {
      id: 'compare',
      emoji: '👀',
      english: 'Say the stall down the street is cheaper',
      hint: 'Point down the street: you saw exactly the same thing for less.',
      say: [
        W('那边那家才卖五百。', 'Nàbiān nà jiā cái mài wǔbǎi.', 'The stall over there only wants five hundred.'),
        W('别家比你便宜多了。', 'Bié jiā bǐ nǐ piányi duō le.', 'Other stalls are much cheaper than you.'),
        W('一模一样的。', 'Yìmúyíyàng de.', 'Exactly the same one.'),
      ],
    },
    {
      id: 'student',
      emoji: '🎒',
      english: 'Play the poor student',
      hint: 'You’d love it, but you’re a student on a budget — ask for a student price.',
      say: [
        W('我是学生，没那么多钱。', 'Wǒ shì xuésheng, méi nàme duō qián.', 'I’m a student, I don’t have that much money.'),
        W('给个学生价吧！', 'Gěi ge xuésheng jià ba!', 'Give me a student price!'),
        W('帮帮忙吧。', 'Bāngbang máng ba.', 'Help me out.'),
      ],
    },
    {
      id: 'regular',
      emoji: '🤝',
      english: 'Promise to come back and bring friends',
      hint: 'Be their new best customer: you’ll be back — with friends who buy.',
      say: [
        W('我下次还来。', 'Wǒ xià cì hái lái.', 'I’ll come again next time.'),
        W('我带朋友来买。', 'Wǒ dài péngyou lái mǎi.', 'I’ll bring friends to buy here.'),
        W('交个朋友吧！', 'Jiāo ge péngyou ba!', 'Let’s be friends!'),
      ],
    },
  ],
  goods: [
    {
      emoji: '📿',
      item: W('一串手串', 'yí chuàn shǒuchuàn', 'a bead bracelet'),
      want: W('我想买这串手串。', 'Wǒ xiǎng mǎi zhè chuàn shǒuchuàn.', 'The wooden bead bracelet.'),
      list: 260,
      floor: 100,
      target: 120,
      limit: 160,
      tactic: 'lowest',
      drops: [
        W('他问最低价 → 说一百八，“最低了”。', 'Tā wèn zuì dī jià → shuō yìbǎi bā, “zuì dī le”.', 'He asks for the lowest → say 180, “that’s the lowest”.'),
        W('他还要便宜 → 一百五。', 'Tā hái yào piányi → yìbǎi wǔ.', 'He still wants it cheaper → 150.'),
        W('他要走 → 一百。', 'Tā yào zǒu → yìbǎi.', 'He starts to leave → 100.'),
      ],
      lines: [
        W('这是老木头的。', 'Zhè shì lǎo mùtou de.', 'It’s made of old wood.'),
        W('最低一百八，真的不能少了。', 'Zuì dī yìbǎi bā, zhēn de bù néng shǎo le.', '180 is the lowest, really.'),
        W('好吧，看你是真心要。', 'Hǎo ba, kàn nǐ shì zhēnxīn yào.', 'Fine — I can see you really want it.'),
      ],
    },
    {
      emoji: '🏺',
      item: W('一个花瓶', 'yí ge huāpíng', 'a vase'),
      want: W('我想看看那个蓝白色的花瓶。', 'Wǒ xiǎng kànkan nàge lán báisè de huāpíng.', 'The blue-and-white vase.'),
      list: 1200,
      floor: 450,
      target: 550,
      limit: 800,
      tactic: 'compare',
      drops: [
        W('他说别家便宜 → “不一样，我的是老的”，降到九百。', 'Tā shuō bié jiā piányi → “bù yíyàng, wǒ de shì lǎo de”, jiàng dào jiǔbǎi.', 'He says other stalls are cheaper → “not the same, mine is old”, drop to 900.'),
        W('他坚持 → 七百。', 'Tā jiānchí → qībǎi.', 'He insists → 700.'),
        W('他要走 → 最低四百五。', 'Tā yào zǒu → zuì dī sìbǎi wǔ.', 'He starts to leave → 450 at the lowest.'),
      ],
      lines: [
        W('这是清朝的！', 'Zhè shì Qīngcháo de!', 'It’s from the Qing dynasty!'),
        W('别家的是假的。', 'Bié jiā de shì jiǎ de.', 'Theirs are fakes.'),
        W('你出个价吧。', 'Nǐ chū ge jià ba.', 'Make me an offer.'),
      ],
    },
    {
      emoji: '🖼️',
      item: W('一幅字', 'yì fú zì', 'a calligraphy scroll'),
      want: W('我想买这幅“福”字。', 'Wǒ xiǎng mǎi zhè fú “fú” zì.', 'The scroll with 福 (good fortune) on it.'),
      list: 800,
      floor: 300,
      target: 380,
      limit: 500,
      tactic: 'student',
      drops: [
        W('他说是学生 → 六百。', 'Tā shuō shì xuésheng → liùbǎi.', 'He says he’s a student → 600.'),
        W('他再求你 → 四百五。', 'Tā zài qiú nǐ → sìbǎi wǔ.', 'He begs again → 450.'),
        W('他要走 → 最低三百。', 'Tā yào zǒu → zuì dī sānbǎi.', 'He starts to leave → 300 at the lowest.'),
      ],
      lines: [
        W('这是名家写的。', 'Zhè shì míngjiā xiě de.', 'A famous calligrapher wrote this.'),
        W('学生啊？那给你便宜一点儿。', 'Xuésheng a? Nà gěi nǐ piányi yìdiǎnr.', 'A student? Then a bit cheaper for you.'),
        W('一分钱一分货。', 'Yì fēn qián yì fēn huò.', 'You get what you pay for.'),
      ],
    },
    {
      emoji: '🍵',
      item: W('一套茶具', 'yí tào chájù', 'a tea set'),
      want: W('我想买这套茶具。', 'Wǒ xiǎng mǎi zhè tào chájù.', 'The clay teapot with four cups.'),
      list: 680,
      floor: 280,
      target: 330,
      limit: 450,
      tactic: 'regular',
      drops: [
        W('他说下次还来 → 五百。', 'Tā shuō xià cì hái lái → wǔbǎi.', 'He says he’ll come again → 500.'),
        W('他说带朋友来 → 四百。', 'Tā shuō dài péngyou lái → sìbǎi.', 'He says he’ll bring friends → 400.'),
        W('他要走 → 最低两百八。', 'Tā yào zǒu → zuì dī liǎng bǎi bā.', 'He starts to leave → 280 at the lowest.'),
      ],
      lines: [
        W('这是手工做的。', 'Zhè shì shǒugōng zuò de.', 'It’s handmade.'),
        W('好，交个朋友，四百拿走。', 'Hǎo, jiāo ge péngyou, sìbǎi ná zǒu.', 'OK, as friends — four hundred and it’s yours.'),
        W('要不要包起来？', 'Yào bu yào bāo qǐlai?', 'Shall I wrap it up?'),
      ],
    },
  ],
  buyer_phrases: [
    W('这个是真的吗？', 'Zhège shì zhēn de ma?', 'Is this genuine?'),
    W('这个怎么卖？', 'Zhège zěnme mài?', 'How much are you selling this for?'),
    W('太贵了，便宜点儿吧。', 'Tài guì le, piányi diǎnr ba.', 'Too expensive — a bit cheaper?'),
    W('你说个最低价吧。', 'Nǐ shuō ge zuì dī jià ba.', 'Just tell me your lowest price.'),
    W('我再考虑考虑。', 'Wǒ zài kǎolǜ kǎolǜ.', 'I’ll think about it.'),
    W('好，就这个价。', 'Hǎo, jiù zhège jià.', 'OK, at that price.'),
    W('可以扫码吗？', 'Kěyǐ sǎo mǎ ma?', 'Can I scan to pay?'),
  ],
  vendor_phrases: [
    W('随便看看，喜欢就拿起来看。', 'Suíbiàn kànkan, xǐhuan jiù ná qǐlai kàn.', 'Have a look — pick it up if you like it.'),
    W('这可是老东西。', 'Zhè kě shì lǎo dōngxi.', 'This really is an old piece.'),
    W('一分钱一分货。', 'Yì fēn qián yì fēn huò.', 'You get what you pay for.'),
    W('你诚心要吗？', 'Nǐ chéngxīn yào ma?', 'Do you really want it?'),
    W('最少五百。', 'Zuì shǎo wǔbǎi.', 'Five hundred at least.'),
    W('成交！', 'Chéngjiāo!', 'Deal!'),
    W('要不要包起来？', 'Yào bu yào bāo qǐlai?', 'Shall I wrap it up?'),
  ],
};

export const HAGGLE_MARKETS: HaggleSpec[] = [NIGHT_MARKET, ANTIQUES_MARKET];
