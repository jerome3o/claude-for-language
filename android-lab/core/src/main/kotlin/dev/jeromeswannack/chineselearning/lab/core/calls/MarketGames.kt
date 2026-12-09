package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/haggle-markets.ts + bill-situations.ts — the content of 💰 Haggling at a
 * market (讨价还价) and 🧾 Fighting to pay the bill (抢着买单). Do not edit by hand: change the TypeScript and
 * regenerate (android-lab/parity/gen-market-games.ts; CallActivitiesParityTest checks this is exactly the TS
 * data). Kept as the JSON the TS writes, read once.
 */

object MarketGames {
    /** `HAGGLE_MARKETS` then `BILL_SPEC` (they join the catalogue in that order). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }

    private val JSON = """
[
 {
  "id": "haggle-night-market",
  "kind": "haggle",
  "title": "Haggle at the night market",
  "title_zh": "夜市讨价还价",
  "level": "elementary",
  "topic": "Shopping",
  "summary": "One buys with an English card (an aim, a walk-away price, a tactic), the other sells from a Chinese console with a secret lowest price — haggle on a live price board.",
  "role_names": {
   "a": "Buyer",
   "b": "Vendor"
  },
  "tutor_role": "b",
  "market": {
   "hanzi": "夜市",
   "pinyin": "yèshì",
   "english": "the night market"
  },
  "tactics": [
   {
    "id": "too_expensive",
    "emoji": "😱",
    "english": "Act shocked at the price and ask for it cheaper",
    "hint": "React to the first price as if it were a joke — then ask for a better one.",
    "say": [
     {
      "hanzi": "太贵了！",
      "pinyin": "Tài guì le!",
      "english": "Too expensive!"
     },
     {
      "hanzi": "便宜点儿吧。",
      "pinyin": "Piányi diǎnr ba.",
      "english": "Make it a bit cheaper."
     },
     {
      "hanzi": "能不能便宜一点儿？",
      "pinyin": "Néng bu néng piányi yìdiǎnr?",
      "english": "Can you make it a little cheaper?"
     }
    ]
   },
   {
    "id": "buy_two",
    "emoji": "✌️",
    "english": "Buy two and ask for a discount",
    "hint": "Ask what two would cost, then ask for a better price for both.",
    "say": [
     {
      "hanzi": "两个多少钱？",
      "pinyin": "Liǎng ge duōshao qián?",
      "english": "How much for two?"
     },
     {
      "hanzi": "我买两个，便宜点儿吧。",
      "pinyin": "Wǒ mǎi liǎng ge, piányi diǎnr ba.",
      "english": "I’m buying two — make it cheaper."
     },
     {
      "hanzi": "两个五十，怎么样？",
      "pinyin": "Liǎng ge wǔshí, zěnmeyàng?",
      "english": "Fifty for both, how about it?"
     }
    ]
   },
   {
    "id": "walk_away",
    "emoji": "🚶",
    "english": "Pretend to walk away",
    "hint": "Say you’ll look around, turn away slowly — and wait to be called back.",
    "say": [
     {
      "hanzi": "算了，我再看看。",
      "pinyin": "Suàn le, wǒ zài kànkan.",
      "english": "Forget it, I’ll look around."
     },
     {
      "hanzi": "那我去别家看看。",
      "pinyin": "Nà wǒ qù bié jiā kànkan.",
      "english": "Then I’ll try another stall."
     },
     {
      "hanzi": "太贵了，不要了。",
      "pinyin": "Tài guì le, bú yào le.",
      "english": "Too expensive, I don’t want it."
     }
    ]
   },
   {
    "id": "flaw",
    "emoji": "🔍",
    "english": "Point out a flaw",
    "hint": "Find something wrong with it — a mark, a scratch, the colour, the quality.",
    "say": [
     {
      "hanzi": "你看，这里有点儿脏。",
      "pinyin": "Nǐ kàn, zhèlǐ yǒudiǎnr zāng.",
      "english": "Look, it’s a bit dirty here."
     },
     {
      "hanzi": "这儿坏了一点儿。",
      "pinyin": "Zhèr huàile yìdiǎnr.",
      "english": "It’s a little damaged here."
     },
     {
      "hanzi": "颜色不太好看。",
      "pinyin": "Yánsè bú tài hǎokàn.",
      "english": "The colour isn’t great."
     }
    ]
   },
   {
    "id": "cash_only",
    "emoji": "💵",
    "english": "Say you only have so much cash on you",
    "hint": "Show your wallet: that’s all you’ve got. (They might say you can scan to pay…)",
    "say": [
     {
      "hanzi": "我身上只有五十块现金。",
      "pinyin": "Wǒ shēnshang zhǐ yǒu wǔshí kuài xiànjīn.",
      "english": "I’ve only got fifty kuai in cash on me."
     },
     {
      "hanzi": "我没带那么多钱。",
      "pinyin": "Wǒ méi dài nàme duō qián.",
      "english": "I didn’t bring that much money."
     },
     {
      "hanzi": "五十，行不行？",
      "pinyin": "Wǔshí, xíng bu xíng?",
      "english": "Fifty — yes or no?"
     }
    ]
   }
  ],
  "goods": [
   {
    "emoji": "👕",
    "item": {
     "hanzi": "一件T恤",
     "pinyin": "yí jiàn T xù",
     "english": "a T-shirt"
    },
    "want": {
     "hanzi": "我想买一件白色的T恤，大号的。",
     "pinyin": "Wǒ xiǎng mǎi yí jiàn báisè de T xù, dà hào de.",
     "english": "A white T-shirt, size L."
    },
    "list": 120,
    "floor": 50,
    "target": 60,
    "limit": 80,
    "tactic": "too_expensive",
    "drops": [
     {
      "hanzi": "他说“太贵了” → 可以降到一百。",
      "pinyin": "Tā shuō “tài guì le” → kěyǐ jiàng dào yìbǎi.",
      "english": "He says it’s too expensive → you can drop to 100."
     },
     {
      "hanzi": "他出价很低 → 说“不可能”，再降一点儿。",
      "pinyin": "Tā chū jià hěn dī → shuō “bù kěnéng”, zài jiàng yìdiǎnr.",
      "english": "He offers very low → say “impossible”, drop a little."
     },
     {
      "hanzi": "他要走 → 最低五十，卖给他。",
      "pinyin": "Tā yào zǒu → zuì dī wǔshí, mài gěi tā.",
      "english": "He starts to leave → fifty is your lowest: sell it."
     }
    ],
    "lines": [
     {
      "hanzi": "这是纯棉的，质量很好。",
      "pinyin": "Zhè shì chún mián de, zhìliàng hěn hǎo.",
      "english": "It’s pure cotton, very good quality."
     },
     {
      "hanzi": "一百，不能再少了。",
      "pinyin": "Yìbǎi, bù néng zài shǎo le.",
      "english": "A hundred — I can’t go lower."
     },
     {
      "hanzi": "你给多少？",
      "pinyin": "Nǐ gěi duōshao?",
      "english": "What will you give me?"
     }
    ]
   },
   {
    "emoji": "🏮",
    "item": {
     "hanzi": "两个灯笼",
     "pinyin": "liǎng ge dēnglong",
     "english": "two paper lanterns"
    },
    "want": {
     "hanzi": "我要两个灯笼，一个送朋友。",
     "pinyin": "Wǒ yào liǎng ge dēnglong, yí ge sòng péngyou.",
     "english": "Two red paper lanterns — one is a present for a friend."
    },
    "list": 70,
    "floor": 40,
    "target": 45,
    "limit": 55,
    "tactic": "buy_two",
    "drops": [
     {
      "hanzi": "他说买两个 → 两个六十。",
      "pinyin": "Tā shuō mǎi liǎng ge → liǎng ge liùshí.",
      "english": "He says he’ll buy two → sixty for both."
     },
     {
      "hanzi": "他还说贵 → 两个五十。",
      "pinyin": "Tā hái shuō guì → liǎng ge wǔshí.",
      "english": "Still too expensive → fifty for both."
     },
     {
      "hanzi": "他要走 → 最低四十。",
      "pinyin": "Tā yào zǒu → zuì dī sìshí.",
      "english": "He starts to leave → forty at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "一个三十五，两个七十。",
      "pinyin": "Yí ge sānshíwǔ, liǎng ge qīshí.",
      "english": "Thirty-five each, seventy for two."
     },
     {
      "hanzi": "手工做的，很漂亮！",
      "pinyin": "Shǒugōng zuò de, hěn piàoliang!",
      "english": "Handmade — very pretty!"
     },
     {
      "hanzi": "好吧，两个给你六十。",
      "pinyin": "Hǎo ba, liǎng ge gěi nǐ liùshí.",
      "english": "Fine — sixty for the two."
     }
    ]
   },
   {
    "emoji": "🍵",
    "item": {
     "hanzi": "一斤茶叶",
     "pinyin": "yì jīn cháyè",
     "english": "a jin (half a kilo) of tea"
    },
    "want": {
     "hanzi": "我想买一斤绿茶。",
     "pinyin": "Wǒ xiǎng mǎi yì jīn lǜchá.",
     "english": "Half a kilo (一斤) of green tea."
    },
    "list": 380,
    "floor": 200,
    "target": 240,
    "limit": 300,
    "tactic": "walk_away",
    "drops": [
     {
      "hanzi": "他说太贵 → 三百五。",
      "pinyin": "Tā shuō tài guì → sānbǎi wǔ.",
      "english": "He says it’s too expensive → 350."
     },
     {
      "hanzi": "他说“我再看看”，要走 → 马上叫他回来：两百八！",
      "pinyin": "Tā shuō “wǒ zài kànkan”, yào zǒu → mǎshàng jiào tā huílai: liǎng bǎi bā!",
      "english": "He says he’ll look around and turns away → call him straight back: 280!"
     },
     {
      "hanzi": "他第二次要走 → 最低两百。",
      "pinyin": "Tā dì èr cì yào zǒu → zuì dī liǎng bǎi.",
      "english": "He walks off a second time → 200 at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "回来回来！好商量。",
      "pinyin": "Huílai huílai! Hǎo shāngliang.",
      "english": "Come back, come back! We can work something out."
     },
     {
      "hanzi": "这是今年的新茶。",
      "pinyin": "Zhè shì jīnnián de xīn chá.",
      "english": "This is this year’s new tea."
     },
     {
      "hanzi": "你说个价吧。",
      "pinyin": "Nǐ shuō ge jià ba.",
      "english": "Name your price."
     }
    ]
   },
   {
    "emoji": "👜",
    "item": {
     "hanzi": "一个包",
     "pinyin": "yí ge bāo",
     "english": "a bag"
    },
    "want": {
     "hanzi": "我想看看这个包。",
     "pinyin": "Wǒ xiǎng kànkan zhège bāo.",
     "english": "The brown shoulder bag (it has a small scratch)."
    },
    "list": 450,
    "floor": 180,
    "target": 220,
    "limit": 300,
    "tactic": "flaw",
    "drops": [
     {
      "hanzi": "他发现问题 → 承认，降到三百。",
      "pinyin": "Tā fāxiàn wèntí → chéngrèn, jiàng dào sānbǎi.",
      "english": "He spots the flaw → admit it, drop to 300."
     },
     {
      "hanzi": "他还说不好 → 两百五。",
      "pinyin": "Tā hái shuō bù hǎo → liǎng bǎi wǔ.",
      "english": "He keeps finding fault → 250."
     },
     {
      "hanzi": "他要走 → 最低一百八。",
      "pinyin": "Tā yào zǒu → zuì dī yìbǎi bā.",
      "english": "He starts to leave → 180 at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "这是真皮的。",
      "pinyin": "Zhè shì zhēn pí de.",
      "english": "It’s real leather."
     },
     {
      "hanzi": "有一点点问题，不影响用。",
      "pinyin": "Yǒu yìdiǎndiǎn wèntí, bù yǐngxiǎng yòng.",
      "english": "A tiny flaw — it doesn’t affect anything."
     },
     {
      "hanzi": "三百，最少了。",
      "pinyin": "Sānbǎi, zuì shǎo le.",
      "english": "Three hundred, that’s the least."
     }
    ]
   },
   {
    "emoji": "🐼",
    "item": {
     "hanzi": "一个熊猫玩偶",
     "pinyin": "yí ge xióngmāo wán’ǒu",
     "english": "a toy panda"
    },
    "want": {
     "hanzi": "我想买这个熊猫，送给我侄女。",
     "pinyin": "Wǒ xiǎng mǎi zhège xióngmāo, sòng gěi wǒ zhínǚ.",
     "english": "The cuddly panda — a present for your niece."
    },
    "list": 98,
    "floor": 45,
    "target": 50,
    "limit": 70,
    "tactic": "cash_only",
    "drops": [
     {
      "hanzi": "他说只有五十块现金 → 说“可以扫码，微信也行”。",
      "pinyin": "Tā shuō zhǐ yǒu wǔshí kuài xiànjīn → shuō “kěyǐ sǎo mǎ, Wēixìn yě xíng”.",
      "english": "He says he only has fifty in cash → say he can scan to pay, WeChat is fine."
     },
     {
      "hanzi": "他坚持 → 六十。",
      "pinyin": "Tā jiānchí → liùshí.",
      "english": "He insists → sixty."
     },
     {
      "hanzi": "他要走 → 五十也行。",
      "pinyin": "Tā yào zǒu → wǔshí yě xíng.",
      "english": "He starts to leave → fifty will do."
     }
    ],
    "lines": [
     {
      "hanzi": "没关系，可以扫码。",
      "pinyin": "Méi guānxi, kěyǐ sǎo mǎ.",
      "english": "No problem, you can scan to pay."
     },
     {
      "hanzi": "小孩儿都喜欢这个。",
      "pinyin": "Xiǎoháir dōu xǐhuan zhège.",
      "english": "All the kids love this one."
     },
     {
      "hanzi": "现金还是微信？",
      "pinyin": "Xiànjīn háishi Wēixìn?",
      "english": "Cash or WeChat?"
     }
    ]
   }
  ],
  "buyer_phrases": [
   {
    "hanzi": "老板，这个多少钱？",
    "pinyin": "Lǎobǎn, zhège duōshao qián?",
    "english": "Boss, how much is this?"
   },
   {
    "hanzi": "太贵了！",
    "pinyin": "Tài guì le!",
    "english": "Too expensive!"
   },
   {
    "hanzi": "便宜点儿吧。",
    "pinyin": "Piányi diǎnr ba.",
    "english": "Make it a bit cheaper."
   },
   {
    "hanzi": "六十块，行吗？",
    "pinyin": "Liùshí kuài, xíng ma?",
    "english": "Sixty kuai, OK?"
   },
   {
    "hanzi": "最低多少钱？",
    "pinyin": "Zuì dī duōshao qián?",
    "english": "What’s your lowest price?"
   },
   {
    "hanzi": "算了，我再看看。",
    "pinyin": "Suàn le, wǒ zài kànkan.",
    "english": "Forget it, I’ll look around."
   },
   {
    "hanzi": "好，成交！",
    "pinyin": "Hǎo, chéngjiāo!",
    "english": "OK, deal!"
   },
   {
    "hanzi": "可以用微信吗？",
    "pinyin": "Kěyǐ yòng Wēixìn ma?",
    "english": "Can I pay with WeChat?"
   },
   {
    "hanzi": "我付现金。",
    "pinyin": "Wǒ fù xiànjīn.",
    "english": "I’ll pay cash."
   }
  ],
  "vendor_phrases": [
   {
    "hanzi": "随便看看，喜欢可以试试。",
    "pinyin": "Suíbiàn kànkan, xǐhuan kěyǐ shìshi.",
    "english": "Have a look — try it on if you like it."
   },
   {
    "hanzi": "这个质量很好。",
    "pinyin": "Zhège zhìliàng hěn hǎo.",
    "english": "This is good quality."
   },
   {
    "hanzi": "已经很便宜了！",
    "pinyin": "Yǐjīng hěn piányi le!",
    "english": "That’s already cheap!"
   },
   {
    "hanzi": "你给多少？",
    "pinyin": "Nǐ gěi duōshao?",
    "english": "What will you give me?"
   },
   {
    "hanzi": "不行不行，我要亏本了。",
    "pinyin": "Bù xíng bù xíng, wǒ yào kuīběn le.",
    "english": "No, no — I’d be selling at a loss."
   },
   {
    "hanzi": "最少八十块。",
    "pinyin": "Zuì shǎo bāshí kuài.",
    "english": "Eighty kuai at least."
   },
   {
    "hanzi": "好吧好吧，卖给你了。",
    "pinyin": "Hǎo ba hǎo ba, mài gěi nǐ le.",
    "english": "Fine, fine — it’s yours."
   },
   {
    "hanzi": "现金还是微信？",
    "pinyin": "Xiànjīn háishi Wēixìn?",
    "english": "Cash or WeChat?"
   },
   {
    "hanzi": "扫这个码就行。",
    "pinyin": "Sǎo zhège mǎ jiù xíng.",
    "english": "Just scan this code."
   }
  ]
 },
 {
  "id": "haggle-antiques",
  "kind": "haggle",
  "title": "Haggle at the antiques market",
  "title_zh": "古玩市场讲价",
  "level": "intermediate",
  "topic": "Shopping",
  "summary": "Bigger prices, tougher vendors: ask for the lowest price, compare stalls, play the poor student, promise to come back.",
  "role_names": {
   "a": "Buyer",
   "b": "Vendor"
  },
  "tutor_role": "b",
  "market": {
   "hanzi": "古玩市场",
   "pinyin": "gǔwán shìchǎng",
   "english": "the antiques market"
  },
  "tactics": [
   {
    "id": "lowest",
    "emoji": "🎯",
    "english": "Ask for their lowest price straight out",
    "hint": "Skip the dance: ask for the real lowest price — then still push a little.",
    "say": [
     {
      "hanzi": "你说个最低价吧。",
      "pinyin": "Nǐ shuō ge zuì dī jià ba.",
      "english": "Just tell me your lowest price."
     },
     {
      "hanzi": "最低多少？",
      "pinyin": "Zuì dī duōshao?",
      "english": "What’s the lowest?"
     },
     {
      "hanzi": "再便宜一点儿，我就买。",
      "pinyin": "Zài piányi yìdiǎnr, wǒ jiù mǎi.",
      "english": "A little cheaper and I’ll buy it."
     }
    ]
   },
   {
    "id": "compare",
    "emoji": "👀",
    "english": "Say the stall down the street is cheaper",
    "hint": "Point down the street: you saw exactly the same thing for less.",
    "say": [
     {
      "hanzi": "那边那家才卖五百。",
      "pinyin": "Nàbiān nà jiā cái mài wǔbǎi.",
      "english": "The stall over there only wants five hundred."
     },
     {
      "hanzi": "别家比你便宜多了。",
      "pinyin": "Bié jiā bǐ nǐ piányi duō le.",
      "english": "Other stalls are much cheaper than you."
     },
     {
      "hanzi": "一模一样的。",
      "pinyin": "Yìmúyíyàng de.",
      "english": "Exactly the same one."
     }
    ]
   },
   {
    "id": "student",
    "emoji": "🎒",
    "english": "Play the poor student",
    "hint": "You’d love it, but you’re a student on a budget — ask for a student price.",
    "say": [
     {
      "hanzi": "我是学生，没那么多钱。",
      "pinyin": "Wǒ shì xuésheng, méi nàme duō qián.",
      "english": "I’m a student, I don’t have that much money."
     },
     {
      "hanzi": "给个学生价吧！",
      "pinyin": "Gěi ge xuésheng jià ba!",
      "english": "Give me a student price!"
     },
     {
      "hanzi": "帮帮忙吧。",
      "pinyin": "Bāngbang máng ba.",
      "english": "Help me out."
     }
    ]
   },
   {
    "id": "regular",
    "emoji": "🤝",
    "english": "Promise to come back and bring friends",
    "hint": "Be their new best customer: you’ll be back — with friends who buy.",
    "say": [
     {
      "hanzi": "我下次还来。",
      "pinyin": "Wǒ xià cì hái lái.",
      "english": "I’ll come again next time."
     },
     {
      "hanzi": "我带朋友来买。",
      "pinyin": "Wǒ dài péngyou lái mǎi.",
      "english": "I’ll bring friends to buy here."
     },
     {
      "hanzi": "交个朋友吧！",
      "pinyin": "Jiāo ge péngyou ba!",
      "english": "Let’s be friends!"
     }
    ]
   }
  ],
  "goods": [
   {
    "emoji": "📿",
    "item": {
     "hanzi": "一串手串",
     "pinyin": "yí chuàn shǒuchuàn",
     "english": "a bead bracelet"
    },
    "want": {
     "hanzi": "我想买这串手串。",
     "pinyin": "Wǒ xiǎng mǎi zhè chuàn shǒuchuàn.",
     "english": "The wooden bead bracelet."
    },
    "list": 260,
    "floor": 100,
    "target": 120,
    "limit": 160,
    "tactic": "lowest",
    "drops": [
     {
      "hanzi": "他问最低价 → 说一百八，“最低了”。",
      "pinyin": "Tā wèn zuì dī jià → shuō yìbǎi bā, “zuì dī le”.",
      "english": "He asks for the lowest → say 180, “that’s the lowest”."
     },
     {
      "hanzi": "他还要便宜 → 一百五。",
      "pinyin": "Tā hái yào piányi → yìbǎi wǔ.",
      "english": "He still wants it cheaper → 150."
     },
     {
      "hanzi": "他要走 → 一百。",
      "pinyin": "Tā yào zǒu → yìbǎi.",
      "english": "He starts to leave → 100."
     }
    ],
    "lines": [
     {
      "hanzi": "这是老木头的。",
      "pinyin": "Zhè shì lǎo mùtou de.",
      "english": "It’s made of old wood."
     },
     {
      "hanzi": "最低一百八，真的不能少了。",
      "pinyin": "Zuì dī yìbǎi bā, zhēn de bù néng shǎo le.",
      "english": "180 is the lowest, really."
     },
     {
      "hanzi": "好吧，看你是真心要。",
      "pinyin": "Hǎo ba, kàn nǐ shì zhēnxīn yào.",
      "english": "Fine — I can see you really want it."
     }
    ]
   },
   {
    "emoji": "🏺",
    "item": {
     "hanzi": "一个花瓶",
     "pinyin": "yí ge huāpíng",
     "english": "a vase"
    },
    "want": {
     "hanzi": "我想看看那个蓝白色的花瓶。",
     "pinyin": "Wǒ xiǎng kànkan nàge lán báisè de huāpíng.",
     "english": "The blue-and-white vase."
    },
    "list": 1200,
    "floor": 450,
    "target": 550,
    "limit": 800,
    "tactic": "compare",
    "drops": [
     {
      "hanzi": "他说别家便宜 → “不一样，我的是老的”，降到九百。",
      "pinyin": "Tā shuō bié jiā piányi → “bù yíyàng, wǒ de shì lǎo de”, jiàng dào jiǔbǎi.",
      "english": "He says other stalls are cheaper → “not the same, mine is old”, drop to 900."
     },
     {
      "hanzi": "他坚持 → 七百。",
      "pinyin": "Tā jiānchí → qībǎi.",
      "english": "He insists → 700."
     },
     {
      "hanzi": "他要走 → 最低四百五。",
      "pinyin": "Tā yào zǒu → zuì dī sìbǎi wǔ.",
      "english": "He starts to leave → 450 at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "这是清朝的！",
      "pinyin": "Zhè shì Qīngcháo de!",
      "english": "It’s from the Qing dynasty!"
     },
     {
      "hanzi": "别家的是假的。",
      "pinyin": "Bié jiā de shì jiǎ de.",
      "english": "Theirs are fakes."
     },
     {
      "hanzi": "你出个价吧。",
      "pinyin": "Nǐ chū ge jià ba.",
      "english": "Make me an offer."
     }
    ]
   },
   {
    "emoji": "🖼️",
    "item": {
     "hanzi": "一幅字",
     "pinyin": "yì fú zì",
     "english": "a calligraphy scroll"
    },
    "want": {
     "hanzi": "我想买这幅“福”字。",
     "pinyin": "Wǒ xiǎng mǎi zhè fú “fú” zì.",
     "english": "The scroll with 福 (good fortune) on it."
    },
    "list": 800,
    "floor": 300,
    "target": 380,
    "limit": 500,
    "tactic": "student",
    "drops": [
     {
      "hanzi": "他说是学生 → 六百。",
      "pinyin": "Tā shuō shì xuésheng → liùbǎi.",
      "english": "He says he’s a student → 600."
     },
     {
      "hanzi": "他再求你 → 四百五。",
      "pinyin": "Tā zài qiú nǐ → sìbǎi wǔ.",
      "english": "He begs again → 450."
     },
     {
      "hanzi": "他要走 → 最低三百。",
      "pinyin": "Tā yào zǒu → zuì dī sānbǎi.",
      "english": "He starts to leave → 300 at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "这是名家写的。",
      "pinyin": "Zhè shì míngjiā xiě de.",
      "english": "A famous calligrapher wrote this."
     },
     {
      "hanzi": "学生啊？那给你便宜一点儿。",
      "pinyin": "Xuésheng a? Nà gěi nǐ piányi yìdiǎnr.",
      "english": "A student? Then a bit cheaper for you."
     },
     {
      "hanzi": "一分钱一分货。",
      "pinyin": "Yì fēn qián yì fēn huò.",
      "english": "You get what you pay for."
     }
    ]
   },
   {
    "emoji": "🍵",
    "item": {
     "hanzi": "一套茶具",
     "pinyin": "yí tào chájù",
     "english": "a tea set"
    },
    "want": {
     "hanzi": "我想买这套茶具。",
     "pinyin": "Wǒ xiǎng mǎi zhè tào chájù.",
     "english": "The clay teapot with four cups."
    },
    "list": 680,
    "floor": 280,
    "target": 330,
    "limit": 450,
    "tactic": "regular",
    "drops": [
     {
      "hanzi": "他说下次还来 → 五百。",
      "pinyin": "Tā shuō xià cì hái lái → wǔbǎi.",
      "english": "He says he’ll come again → 500."
     },
     {
      "hanzi": "他说带朋友来 → 四百。",
      "pinyin": "Tā shuō dài péngyou lái → sìbǎi.",
      "english": "He says he’ll bring friends → 400."
     },
     {
      "hanzi": "他要走 → 最低两百八。",
      "pinyin": "Tā yào zǒu → zuì dī liǎng bǎi bā.",
      "english": "He starts to leave → 280 at the lowest."
     }
    ],
    "lines": [
     {
      "hanzi": "这是手工做的。",
      "pinyin": "Zhè shì shǒugōng zuò de.",
      "english": "It’s handmade."
     },
     {
      "hanzi": "好，交个朋友，四百拿走。",
      "pinyin": "Hǎo, jiāo ge péngyou, sìbǎi ná zǒu.",
      "english": "OK, as friends — four hundred and it’s yours."
     },
     {
      "hanzi": "要不要包起来？",
      "pinyin": "Yào bu yào bāo qǐlai?",
      "english": "Shall I wrap it up?"
     }
    ]
   }
  ],
  "buyer_phrases": [
   {
    "hanzi": "这个是真的吗？",
    "pinyin": "Zhège shì zhēn de ma?",
    "english": "Is this genuine?"
   },
   {
    "hanzi": "这个怎么卖？",
    "pinyin": "Zhège zěnme mài?",
    "english": "How much are you selling this for?"
   },
   {
    "hanzi": "太贵了，便宜点儿吧。",
    "pinyin": "Tài guì le, piányi diǎnr ba.",
    "english": "Too expensive — a bit cheaper?"
   },
   {
    "hanzi": "你说个最低价吧。",
    "pinyin": "Nǐ shuō ge zuì dī jià ba.",
    "english": "Just tell me your lowest price."
   },
   {
    "hanzi": "我再考虑考虑。",
    "pinyin": "Wǒ zài kǎolǜ kǎolǜ.",
    "english": "I’ll think about it."
   },
   {
    "hanzi": "好，就这个价。",
    "pinyin": "Hǎo, jiù zhège jià.",
    "english": "OK, at that price."
   },
   {
    "hanzi": "可以扫码吗？",
    "pinyin": "Kěyǐ sǎo mǎ ma?",
    "english": "Can I scan to pay?"
   }
  ],
  "vendor_phrases": [
   {
    "hanzi": "随便看看，喜欢就拿起来看。",
    "pinyin": "Suíbiàn kànkan, xǐhuan jiù ná qǐlai kàn.",
    "english": "Have a look — pick it up if you like it."
   },
   {
    "hanzi": "这可是老东西。",
    "pinyin": "Zhè kě shì lǎo dōngxi.",
    "english": "This really is an old piece."
   },
   {
    "hanzi": "一分钱一分货。",
    "pinyin": "Yì fēn qián yì fēn huò.",
    "english": "You get what you pay for."
   },
   {
    "hanzi": "你诚心要吗？",
    "pinyin": "Nǐ chéngxīn yào ma?",
    "english": "Do you really want it?"
   },
   {
    "hanzi": "最少五百。",
    "pinyin": "Zuì shǎo wǔbǎi.",
    "english": "Five hundred at least."
   },
   {
    "hanzi": "成交！",
    "pinyin": "Chéngjiāo!",
    "english": "Deal!"
   },
   {
    "hanzi": "要不要包起来？",
    "pinyin": "Yào bu yào bāo qǐlai?",
    "english": "Shall I wrap it up?"
   }
  ]
 },
 {
  "id": "bill-dinner",
  "kind": "bill",
  "title": "Fight to pay the bill",
  "title_zh": "抢着买单",
  "level": "elementary",
  "topic": "Eating out",
  "summary": "The polite battle over the bill: one has 3–4 strategies and gestures in English (peek at the Chinese), the other plays the friend with a stance and ticks what was pulled off in Chinese.",
  "role_names": {
   "a": "Guest",
   "b": "Friend"
  },
  "tutor_role": "b",
  "strategies": [
   {
    "id": "insist",
    "emoji": "🙋",
    "english": "Insist firmly that it’s your treat",
    "gesture": "Wave their hand away from the bill",
    "say": [
     {
      "hanzi": "这次我请！",
      "pinyin": "Zhè cì wǒ qǐng!",
      "english": "This time it’s on me!"
     },
     {
      "hanzi": "我来我来！",
      "pinyin": "Wǒ lái wǒ lái!",
      "english": "I’ve got it, I’ve got it!"
     },
     {
      "hanzi": "你别跟我抢！",
      "pinyin": "Nǐ bié gēn wǒ qiǎng!",
      "english": "Don’t fight me for it!"
     }
    ]
   },
   {
    "id": "turn",
    "emoji": "🔄",
    "english": "Say they paid last time, so it’s your turn",
    "gesture": "",
    "say": [
     {
      "hanzi": "上次是你请的，这次该我了。",
      "pinyin": "Shàng cì shì nǐ qǐng de, zhè cì gāi wǒ le.",
      "english": "You paid last time — this time it’s my turn."
     },
     {
      "hanzi": "你已经请过我了。",
      "pinyin": "Nǐ yǐjīng qǐngguo wǒ le.",
      "english": "You’ve already treated me before."
     }
    ]
   },
   {
    "id": "sneak",
    "emoji": "🏃",
    "english": "Sneak off and pay at the counter before the bill comes",
    "gesture": "Say you’re going to the bathroom, then slip off to the till",
    "say": [
     {
      "hanzi": "我去一下洗手间。",
      "pinyin": "Wǒ qù yíxià xǐshǒujiān.",
      "english": "I’m just popping to the bathroom."
     },
     {
      "hanzi": "服务员，买单！",
      "pinyin": "Fúwùyuán, mǎidān!",
      "english": "Waiter, the bill please!"
     },
     {
      "hanzi": "我已经买好单了。",
      "pinyin": "Wǒ yǐjīng mǎihǎo dān le.",
      "english": "I’ve already paid."
     }
    ]
   },
   {
    "id": "grab",
    "emoji": "✋",
    "english": "Grab the bill before they can",
    "gesture": "Reach across the table and snatch it",
    "say": [
     {
      "hanzi": "给我给我！",
      "pinyin": "Gěi wǒ gěi wǒ!",
      "english": "Give it here, give it here!"
     },
     {
      "hanzi": "账单给我吧。",
      "pinyin": "Zhàngdān gěi wǒ ba.",
      "english": "Give me the bill."
     },
     {
      "hanzi": "你放下，我来。",
      "pinyin": "Nǐ fàngxia, wǒ lái.",
      "english": "Put it down — I’ve got it."
     }
    ]
   },
   {
    "id": "scan",
    "emoji": "📱",
    "english": "Scan the QR code to pay first",
    "gesture": "Whip out your phone and scan the code on the table",
    "say": [
     {
      "hanzi": "我扫过了！",
      "pinyin": "Wǒ sǎoguo le!",
      "english": "I’ve already scanned it!"
     },
     {
      "hanzi": "我已经付了，别抢了。",
      "pinyin": "Wǒ yǐjīng fù le, bié qiǎng le.",
      "english": "I’ve paid already — stop fighting."
     }
    ]
   },
   {
    "id": "aa",
    "emoji": "➗",
    "english": "Suggest splitting it — “AA”",
    "gesture": "",
    "say": [
     {
      "hanzi": "我们AA吧。",
      "pinyin": "Wǒmen AA ba.",
      "english": "Let’s split it."
     },
     {
      "hanzi": "一人一半吧。",
      "pinyin": "Yì rén yí bàn ba.",
      "english": "Half each."
     },
     {
      "hanzi": "这样大家都不用客气。",
      "pinyin": "Zhèyàng dàjiā dōu bú yòng kèqi.",
      "english": "That way nobody has to be polite."
     }
    ]
   },
   {
    "id": "thanks",
    "emoji": "🙏",
    "english": "Say it’s to thank them for their help",
    "gesture": "",
    "say": [
     {
      "hanzi": "你帮了我那么多忙，这顿我请。",
      "pinyin": "Nǐ bāngle wǒ nàme duō máng, zhè dùn wǒ qǐng.",
      "english": "You’ve helped me so much — this meal’s on me."
     },
     {
      "hanzi": "就当是谢谢你。",
      "pinyin": "Jiù dàng shì xièxie nǐ.",
      "english": "Think of it as a thank-you."
     }
    ]
   },
   {
    "id": "guest",
    "emoji": "🏠",
    "english": "Say they’re the guest, so you’ll pay",
    "gesture": "",
    "say": [
     {
      "hanzi": "你是客人，怎么能让你付钱呢？",
      "pinyin": "Nǐ shì kèrén, zěnme néng ràng nǐ fù qián ne?",
      "english": "You’re the guest — how could I let you pay?"
     },
     {
      "hanzi": "来我们这儿，当然我请。",
      "pinyin": "Lái wǒmen zhèr, dāngrán wǒ qǐng.",
      "english": "You came to us — of course it’s on me."
     }
    ]
   },
   {
    "id": "accept",
    "emoji": "🙇",
    "english": "Accept graciously and promise to pay next time",
    "gesture": "Put your hands together and nod",
    "say": [
     {
      "hanzi": "那就不好意思了，谢谢！",
      "pinyin": "Nà jiù bù hǎoyìsi le, xièxie!",
      "english": "That’s very kind of you — thank you!"
     },
     {
      "hanzi": "下次一定我请。",
      "pinyin": "Xià cì yídìng wǒ qǐng.",
      "english": "Next time it’s definitely on me."
     },
     {
      "hanzi": "让您破费了。",
      "pinyin": "Ràng nín pòfèi le.",
      "english": "You shouldn’t have spent so much on me."
     }
    ]
   }
  ],
  "situations": [
   {
    "emoji": "🍜",
    "title": {
     "hanzi": "和同事吃饭",
     "pinyin": "hé tóngshì chī fàn",
     "english": "Dinner with a colleague"
    },
    "scene": {
     "hanzi": "同事小李这个星期帮了你很多忙。你们一起吃晚饭，账单三百六十八块。",
     "pinyin": "Tóngshì Xiǎo Lǐ zhège xīngqī bāngle nǐ hěn duō máng. Nǐmen yìqǐ chī wǎnfàn, zhàngdān sānbǎi liùshíbā kuài.",
     "english": "Your colleague Xiao Li helped you a lot this week. You’re having dinner together — the bill is ¥368."
    },
    "goal": "a",
    "goal_say": {
     "hanzi": "这顿你一定要请。",
     "pinyin": "Zhè dùn nǐ yídìng yào qǐng.",
     "english": "Make sure YOU pay — it’s your thank-you."
    },
    "strategies": [
     "thanks",
     "insist",
     "grab",
     "sneak"
    ],
    "stance": {
     "hanzi": "你是小李。你也想请他，因为他是新来的。他抢了两三次以后，你才让他付。",
     "pinyin": "Nǐ shì Xiǎo Lǐ. Nǐ yě xiǎng qǐng tā, yīnwèi tā shì xīn lái de. Tā qiǎngle liǎng sān cì yǐhòu, nǐ cái ràng tā fù.",
     "english": "You’re Xiao Li. You want to pay too — he’s new here. Give in only after he has tried two or three times."
    },
    "lines": [
     {
      "hanzi": "不行不行，今天我请！",
      "pinyin": "Bù xíng bù xíng, jīntiān wǒ qǐng!",
      "english": "No, no — today it’s on me!"
     },
     {
      "hanzi": "你刚来，怎么能让你请呢？",
      "pinyin": "Nǐ gāng lái, zěnme néng ràng nǐ qǐng ne?",
      "english": "You’ve only just joined — how could I let you pay?"
     },
     {
      "hanzi": "你太客气了！",
      "pinyin": "Nǐ tài kèqi le!",
      "english": "You’re too kind!"
     },
     {
      "hanzi": "好吧好吧，那下次我请你。",
      "pinyin": "Hǎo ba hǎo ba, nà xià cì wǒ qǐng nǐ.",
      "english": "Fine, fine — next time it’s on me then."
     }
    ],
    "amount": 368
   },
   {
    "emoji": "👵",
    "title": {
     "hanzi": "和朋友的爸妈吃饭",
     "pinyin": "hé péngyou de bàmā chī fàn",
     "english": "Dinner with a friend’s parents"
    },
    "scene": {
     "hanzi": "你第一次见朋友的爸爸妈妈，他们请你吃饭。账单五百二十块。",
     "pinyin": "Nǐ dì yī cì jiàn péngyou de bàba māma, tāmen qǐng nǐ chī fàn. Zhàngdān wǔbǎi èrshí kuài.",
     "english": "You’re meeting your friend’s parents for the first time, and they’ve taken you out to dinner. The bill is ¥520."
    },
    "goal": "b",
    "goal_say": {
     "hanzi": "先抢一下，最后客气地接受，说下次你请。",
     "pinyin": "Xiān qiǎng yíxià, zuìhòu kèqi de jiēshòu, shuō xià cì nǐ qǐng.",
     "english": "Try to pay (it’s polite!) — but in the end accept graciously and promise to treat them next time."
    },
    "strategies": [
     "insist",
     "scan",
     "sneak",
     "accept"
    ],
    "stance": {
     "hanzi": "你是朋友的妈妈。你是长辈，一定是你付钱。他怎么抢你都不让。他说“下次我请”，你就说“好好好”。",
     "pinyin": "Nǐ shì péngyou de māma. Nǐ shì zhǎngbèi, yídìng shì nǐ fù qián. Tā zěnme qiǎng nǐ dōu bú ràng. Tā shuō “xià cì wǒ qǐng”, nǐ jiù shuō “hǎo hǎo hǎo”.",
     "english": "You’re the friend’s mum. You’re the elder, so of course you pay — don’t let him, however hard he tries. When he promises to treat you next time, say 好好好."
    },
    "lines": [
     {
      "hanzi": "你是客人，哪能让你付钱？",
      "pinyin": "Nǐ shì kèrén, nǎ néng ràng nǐ fù qián?",
      "english": "You’re our guest — how could we let you pay?"
     },
     {
      "hanzi": "阿姨请你，别客气。",
      "pinyin": "Āyí qǐng nǐ, bié kèqi.",
      "english": "Auntie’s treat — don’t stand on ceremony."
     },
     {
      "hanzi": "你来北京，我们当然要请你。",
      "pinyin": "Nǐ lái Běijīng, wǒmen dāngrán yào qǐng nǐ.",
      "english": "You’ve come to Beijing — of course we’re treating you."
     },
     {
      "hanzi": "好好好，下次你请。",
      "pinyin": "Hǎo hǎo hǎo, xià cì nǐ qǐng.",
      "english": "Yes, yes — next time it’s on you."
     }
    ],
    "amount": 520
   },
   {
    "emoji": "💕",
    "title": {
     "hanzi": "第一次约会",
     "pinyin": "dì yī cì yuēhuì",
     "english": "A first date"
    },
    "scene": {
     "hanzi": "第一次约会，你们一起吃火锅。账单两百九十块。",
     "pinyin": "Dì yī cì yuēhuì, nǐmen yìqǐ chī huǒguō. Zhàngdān liǎng bǎi jiǔshí kuài.",
     "english": "A first date at a hotpot restaurant. The bill is ¥290."
    },
    "goal": "a",
    "goal_say": {
     "hanzi": "这次你想请。",
     "pinyin": "Zhè cì nǐ xiǎng qǐng.",
     "english": "You’d like to pay this time."
    },
    "strategies": [
     "insist",
     "scan",
     "grab",
     "aa"
    ],
    "stance": {
     "hanzi": "你想AA，因为是第一次约会。他坚持两次以后，你说“那下次我请”，让他付。",
     "pinyin": "Nǐ xiǎng AA, yīnwèi shì dì yī cì yuēhuì. Tā jiānchí liǎng cì yǐhòu, nǐ shuō “nà xià cì wǒ qǐng”, ràng tā fù.",
     "english": "You’d rather split it — it’s a first date. If he insists twice, say 那下次我请 and let him pay."
    },
    "lines": [
     {
      "hanzi": "我们AA吧。",
      "pinyin": "Wǒmen AA ba.",
      "english": "Let’s split it."
     },
     {
      "hanzi": "不用不用，我自己付。",
      "pinyin": "Bú yòng bú yòng, wǒ zìjǐ fù.",
      "english": "No need, I’ll pay my share."
     },
     {
      "hanzi": "你怎么已经付了？",
      "pinyin": "Nǐ zěnme yǐjīng fù le?",
      "english": "How have you already paid?"
     },
     {
      "hanzi": "那好吧，下次我请你。",
      "pinyin": "Nà hǎo ba, xià cì wǒ qǐng nǐ.",
      "english": "All right then — next time it’s on me."
     }
    ],
    "amount": 290
   },
   {
    "emoji": "🎓",
    "title": {
     "hanzi": "和老同学吃饭",
     "pinyin": "hé lǎo tóngxué chī fàn",
     "english": "Dinner with an old classmate"
    },
    "scene": {
     "hanzi": "你和大学老同学吃饭。上次是他请的。账单四百四十块。",
     "pinyin": "Nǐ hé dàxué lǎo tóngxué chī fàn. Shàng cì shì tā qǐng de. Zhàngdān sìbǎi sìshí kuài.",
     "english": "Dinner with an old university classmate. Last time, they paid. The bill is ¥440."
    },
    "goal": "a",
    "goal_say": {
     "hanzi": "这次该你请了。",
     "pinyin": "Zhè cì gāi nǐ qǐng le.",
     "english": "It’s your turn — make sure you pay."
    },
    "strategies": [
     "turn",
     "insist",
     "scan",
     "sneak"
    ],
    "stance": {
     "hanzi": "你是他的老同学。你刚升职，想请客。他说“上次你请的”，你就再抢一次，然后让他付。",
     "pinyin": "Nǐ shì tā de lǎo tóngxué. Nǐ gāng shēngzhí, xiǎng qǐngkè. Tā shuō “shàng cì nǐ qǐng de”, nǐ jiù zài qiǎng yí cì, ránhòu ràng tā fù.",
     "english": "You’re the old classmate. You’ve just been promoted and want to pay. When he says you paid last time, fight once more — then let him."
    },
    "lines": [
     {
      "hanzi": "我刚升职，今天我请！",
      "pinyin": "Wǒ gāng shēngzhí, jīntiān wǒ qǐng!",
      "english": "I’ve just been promoted — today’s on me!"
     },
     {
      "hanzi": "跟我客气什么！",
      "pinyin": "Gēn wǒ kèqi shénme!",
      "english": "Why so polite with me!"
     },
     {
      "hanzi": "好吧，听你的。",
      "pinyin": "Hǎo ba, tīng nǐ de.",
      "english": "OK, have it your way."
     }
    ],
    "amount": 440
   },
   {
    "emoji": "💼",
    "title": {
     "hanzi": "请客户吃饭",
     "pinyin": "qǐng kèhù chī fàn",
     "english": "Hosting a client"
    },
    "scene": {
     "hanzi": "一位客户从上海来，你请他吃饭。账单八百八十八块。",
     "pinyin": "Yí wèi kèhù cóng Shànghǎi lái, nǐ qǐng tā chī fàn. Zhàngdān bābǎi bāshíbā kuài.",
     "english": "A client has come from Shanghai and you’re hosting dinner. The bill is ¥888."
    },
    "goal": "a",
    "goal_say": {
     "hanzi": "你是主人，一定要你付。",
     "pinyin": "Nǐ shì zhǔrén, yídìng yào nǐ fù.",
     "english": "You’re the host — you must pay."
    },
    "strategies": [
     "guest",
     "sneak",
     "grab",
     "insist"
    ],
    "stance": {
     "hanzi": "你是客户。你很客气，也想付钱：“这怎么好意思？”他说“你是客人”，你就让他付。",
     "pinyin": "Nǐ shì kèhù. Nǐ hěn kèqi, yě xiǎng fù qián: “Zhè zěnme hǎoyìsi?” Tā shuō “nǐ shì kèrén”, nǐ jiù ràng tā fù.",
     "english": "You’re the client. Being polite, you offer to pay: 这怎么好意思? When he says you’re the guest, let him pay."
    },
    "lines": [
     {
      "hanzi": "这怎么好意思？",
      "pinyin": "Zhè zěnme hǎoyìsi?",
      "english": "I couldn’t possibly!"
     },
     {
      "hanzi": "我来吧，你们太客气了。",
      "pinyin": "Wǒ lái ba, nǐmen tài kèqi le.",
      "english": "Let me — you’re all too kind."
     },
     {
      "hanzi": "那就谢谢了，下次到上海我请你。",
      "pinyin": "Nà jiù xièxie le, xià cì dào Shànghǎi wǒ qǐng nǐ.",
      "english": "Thank you, then — next time in Shanghai, it’s on me."
     }
    ],
    "amount": 888
   },
   {
    "emoji": "🍢",
    "title": {
     "hanzi": "和室友吃烧烤",
     "pinyin": "hé shìyǒu chī shāokǎo",
     "english": "Barbecue skewers with your flatmate"
    },
    "scene": {
     "hanzi": "你和室友吃烧烤。他最近没什么钱，但是他想请你。账单一百六十块。",
     "pinyin": "Nǐ hé shìyǒu chī shāokǎo. Tā zuìjìn méi shénme qián, dànshì tā xiǎng qǐng nǐ. Zhàngdān yìbǎi liùshí kuài.",
     "english": "Barbecue skewers with your flatmate. They’re short of money lately but want to treat you. The bill is ¥160."
    },
    "goal": "aa",
    "goal_say": {
     "hanzi": "别让他一个人付，你们AA。",
     "pinyin": "Bié ràng tā yí ge rén fù, nǐmen AA.",
     "english": "Don’t let them pay it all — split it (AA)."
    },
    "strategies": [
     "aa",
     "insist",
     "grab"
    ],
    "stance": {
     "hanzi": "你是他的室友。你想请他，因为他上个月帮你搬家了。他说AA，你说两次“不用”，然后同意。",
     "pinyin": "Nǐ shì tā de shìyǒu. Nǐ xiǎng qǐng tā, yīnwèi tā shàng ge yuè bāng nǐ bānjiā le. Tā shuō AA, nǐ shuō liǎng cì “bú yòng”, ránhòu tóngyì.",
     "english": "You’re the flatmate. You want to treat him — he helped you move last month. When he suggests AA, say 不用 twice, then agree."
    },
    "lines": [
     {
      "hanzi": "今天我请，别跟我抢！",
      "pinyin": "Jīntiān wǒ qǐng, bié gēn wǒ qiǎng!",
      "english": "Today’s on me — don’t fight me for it!"
     },
     {
      "hanzi": "不用AA，这点儿钱算什么。",
      "pinyin": "Bú yòng AA, zhè diǎnr qián suàn shénme.",
      "english": "No need to split — it’s nothing."
     },
     {
      "hanzi": "好吧，那就AA。",
      "pinyin": "Hǎo ba, nà jiù AA.",
      "english": "OK then, we’ll split it."
     }
    ],
    "amount": 160
   }
  ],
  "guest_phrases": [
   {
    "hanzi": "我来买单。",
    "pinyin": "Wǒ lái mǎidān.",
    "english": "I’ll get the bill."
   },
   {
    "hanzi": "这次我请。",
    "pinyin": "Zhè cì wǒ qǐng.",
    "english": "This time it’s on me."
   },
   {
    "hanzi": "服务员，买单！",
    "pinyin": "Fúwùyuán, mǎidān!",
    "english": "Waiter, the bill please!"
   },
   {
    "hanzi": "不用不用。",
    "pinyin": "Bú yòng bú yòng.",
    "english": "No need, no need."
   },
   {
    "hanzi": "别客气。",
    "pinyin": "Bié kèqi.",
    "english": "Don’t be so polite."
   },
   {
    "hanzi": "那下次我请。",
    "pinyin": "Nà xià cì wǒ qǐng.",
    "english": "Then next time it’s on me."
   },
   {
    "hanzi": "太不好意思了。",
    "pinyin": "Tài bù hǎoyìsi le.",
    "english": "That’s too kind — I feel bad."
   },
   {
    "hanzi": "谢谢你的招待。",
    "pinyin": "Xièxie nǐ de zhāodài.",
    "english": "Thank you for having me."
   }
  ],
  "host_phrases": [
   {
    "hanzi": "今天我请！",
    "pinyin": "Jīntiān wǒ qǐng!",
    "english": "Today it’s on me!"
   },
   {
    "hanzi": "你别跟我抢。",
    "pinyin": "Nǐ bié gēn wǒ qiǎng.",
    "english": "Don’t fight me for it."
   },
   {
    "hanzi": "你是客人。",
    "pinyin": "Nǐ shì kèrén.",
    "english": "You’re the guest."
   },
   {
    "hanzi": "跟我客气什么！",
    "pinyin": "Gēn wǒ kèqi shénme!",
    "english": "Why so polite with me!"
   },
   {
    "hanzi": "我已经付过了。",
    "pinyin": "Wǒ yǐjīng fùguo le.",
    "english": "I’ve already paid."
   },
   {
    "hanzi": "下次你请吧。",
    "pinyin": "Xià cì nǐ qǐng ba.",
    "english": "You can pay next time."
   },
   {
    "hanzi": "好吧好吧，听你的。",
    "pinyin": "Hǎo ba hǎo ba, tīng nǐ de.",
    "english": "Fine, fine — have it your way."
   },
   {
    "hanzi": "我们AA吧。",
    "pinyin": "Wǒmen AA ba.",
    "english": "Let’s split it."
   }
  ]
 }
]
"""
}
