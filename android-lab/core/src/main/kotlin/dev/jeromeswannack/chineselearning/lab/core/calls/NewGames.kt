package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/showme-packs.ts + twenty-packs.ts + shop-packs.ts + draw-packs.ts + meet-scenarios.ts — the
 * content of 👉 Show me (指一指), ❓ Twenty questions (猜猜我是谁), 🛒 Shopkeeper (卖东西), ✏️ Draw what I say (我说你画) and 📍 Let's meet (约个时间见面). Do not edit by hand: change the TypeScript and regenerate
 * (android-lab/parity/gen-new-games.ts; CallActivitiesParityTest checks this is exactly the TS data). Kept as the
 * JSON the TS writes, read once.
 */

object NewGames {
    /** `SHOWME_PACKS`, `TWENTY_PACKS`, `SHOP_PACKS`, `DRAW_PACKS`, `MEET_SPECS` (they join the catalogue in that order). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }

    private val JSON = """
[
 {
  "id": "showme-beginner",
  "kind": "showme",
  "title": "Show me: colours, body, where",
  "title_zh": "指一指",
  "level": "beginner",
  "topic": "Listening",
  "summary": "One reads things to find or do in Chinese; the other only listens — and does it, in the room or on camera.",
  "role_names": {
   "a": "Doer",
   "b": "Caller"
  },
  "tutor_role": "b",
  "category": "drills",
  "emoji": "👉",
  "seconds": 120,
  "levels": [
   {
    "title": {
     "hanzi": "颜色和形状",
     "pinyin": "yánsè hé xíngzhuàng",
     "english": "Colours & shapes"
    },
    "prompts": [
     {
      "hanzi": "找一个红色的东西。",
      "pinyin": "Zhǎo yí gè hóngsè de dōngxi.",
      "english": "Find something red."
     },
     {
      "hanzi": "给我看一个蓝色的东西。",
      "pinyin": "Gěi wǒ kàn yí gè lánsè de dōngxi.",
      "english": "Show me something blue."
     },
     {
      "hanzi": "拿一个圆的东西。",
      "pinyin": "Ná yí gè yuán de dōngxi.",
      "english": "Pick up something round."
     },
     {
      "hanzi": "指一指白色的东西。",
      "pinyin": "Zhǐ yi zhǐ báisè de dōngxi.",
      "english": "Point to something white."
     },
     {
      "hanzi": "找一个方的东西。",
      "pinyin": "Zhǎo yí gè fāng de dōngxi.",
      "english": "Find something square."
     },
     {
      "hanzi": "给我看一个黑色的东西。",
      "pinyin": "Gěi wǒ kàn yí gè hēisè de dōngxi.",
      "english": "Show me something black."
     },
     {
      "hanzi": "拿一个绿色的东西。",
      "pinyin": "Ná yí gè lǜsè de dōngxi.",
      "english": "Pick up something green."
     }
    ]
   },
   {
    "title": {
     "hanzi": "数字和身体",
     "pinyin": "shùzì hé shēntǐ",
     "english": "Numbers & your body"
    },
    "prompts": [
     {
      "hanzi": "举起两只手。",
      "pinyin": "Jǔqǐ liǎng zhī shǒu.",
      "english": "Raise both hands."
     },
     {
      "hanzi": "摸一下你的鼻子。",
      "pinyin": "Mō yíxià nǐ de bízi.",
      "english": "Touch your nose."
     },
     {
      "hanzi": "伸出三个手指。",
      "pinyin": "Shēnchū sān gè shǒuzhǐ.",
      "english": "Hold up three fingers."
     },
     {
      "hanzi": "拍四下手。",
      "pinyin": "Pāi sì xià shǒu.",
      "english": "Clap four times."
     },
     {
      "hanzi": "指一指你的眼睛。",
      "pinyin": "Zhǐ yi zhǐ nǐ de yǎnjing.",
      "english": "Point to your eyes."
     },
     {
      "hanzi": "站起来，再坐下。",
      "pinyin": "Zhàn qǐlai, zài zuòxia.",
      "english": "Stand up, then sit down again."
     },
     {
      "hanzi": "把右手放在头上。",
      "pinyin": "Bǎ yòushǒu fàng zài tóu shang.",
      "english": "Put your right hand on your head."
     }
    ]
   },
   {
    "title": {
     "hanzi": "放在哪儿",
     "pinyin": "fàng zài nǎr",
     "english": "Where it goes"
    },
    "prompts": [
     {
      "hanzi": "把手机放在杯子左边。",
      "pinyin": "Bǎ shǒujī fàng zài bēizi zuǒbian.",
      "english": "Put your phone to the left of the cup."
     },
     {
      "hanzi": "把笔放在书上面。",
      "pinyin": "Bǎ bǐ fàng zài shū shàngmiàn.",
      "english": "Put a pen on top of the book."
     },
     {
      "hanzi": "把杯子放在桌子中间。",
      "pinyin": "Bǎ bēizi fàng zài zhuōzi zhōngjiān.",
      "english": "Put the cup in the middle of the table."
     },
     {
      "hanzi": "指一指你右边的东西。",
      "pinyin": "Zhǐ yi zhǐ nǐ yòubian de dōngxi.",
      "english": "Point to something on your right."
     },
     {
      "hanzi": "把手机放在书下面。",
      "pinyin": "Bǎ shǒujī fàng zài shū xiàmiàn.",
      "english": "Put your phone under the book."
     },
     {
      "hanzi": "把两支笔放在一起。",
      "pinyin": "Bǎ liǎng zhī bǐ fàng zài yìqǐ.",
      "english": "Put two pens together."
     }
    ]
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "准备好了吗？",
    "pinyin": "Zhǔnbèi hǎo le ma?",
    "english": "Ready?"
   },
   {
    "hanzi": "对了！",
    "pinyin": "Duì le!",
    "english": "That’s right!"
   },
   {
    "hanzi": "不对，再试试。",
    "pinyin": "Bú duì, zài shìshi.",
    "english": "Not quite — try again."
   },
   {
    "hanzi": "我再说一遍。",
    "pinyin": "Wǒ zài shuō yí biàn.",
    "english": "I’ll say it again."
   },
   {
    "hanzi": "快一点儿！",
    "pinyin": "Kuài yìdiǎnr!",
    "english": "A bit faster!"
   },
   {
    "hanzi": "很好，下一个。",
    "pinyin": "Hěn hǎo, xià yí gè.",
    "english": "Very good — next one."
   }
  ]
 },
 {
  "id": "showme-intermediate",
  "kind": "showme",
  "title": "Show me: directions, steps, which one",
  "title_zh": "指一指：难一点儿",
  "level": "intermediate",
  "topic": "Listening",
  "summary": "Harder things to find or do — directions, two steps in a row, “the thing that …” — the doer only listens.",
  "role_names": {
   "a": "Doer",
   "b": "Caller"
  },
  "tutor_role": "b",
  "category": "drills",
  "emoji": "👉",
  "seconds": 150,
  "levels": [
   {
    "title": {
     "hanzi": "方向和位置",
     "pinyin": "fāngxiàng hé wèizhì",
     "english": "Directions & positions"
    },
    "prompts": [
     {
      "hanzi": "指一指离你最远的窗户。",
      "pinyin": "Zhǐ yi zhǐ lí nǐ zuì yuǎn de chuānghu.",
      "english": "Point to the window farthest from you."
     },
     {
      "hanzi": "指一指门在哪儿。",
      "pinyin": "Zhǐ yi zhǐ mén zài nǎr.",
      "english": "Point to where the door is."
     },
     {
      "hanzi": "往左转，再往右转。",
      "pinyin": "Wǎng zuǒ zhuǎn, zài wǎng yòu zhuǎn.",
      "english": "Turn left, then turn right."
     },
     {
      "hanzi": "把手机翻过来。",
      "pinyin": "Bǎ shǒujī fān guòlai.",
      "english": "Turn your phone over."
     },
     {
      "hanzi": "把杯子放在你和手机中间。",
      "pinyin": "Bǎ bēizi fàng zài nǐ hé shǒujī zhōngjiān.",
      "english": "Put the cup between you and your phone."
     },
     {
      "hanzi": "指一指你后面的东西。",
      "pinyin": "Zhǐ yi zhǐ nǐ hòumiàn de dōngxi.",
      "english": "Point to something behind you."
     },
     {
      "hanzi": "把书斜着放。",
      "pinyin": "Bǎ shū xiézhe fàng.",
      "english": "Put the book down at a slant."
     }
    ]
   },
   {
    "title": {
     "hanzi": "先做这个，再做那个",
     "pinyin": "xiān zuò zhège, zài zuò nàge",
     "english": "First this, then that"
    },
    "prompts": [
     {
      "hanzi": "先拿起笔，再把它放在书旁边。",
      "pinyin": "Xiān náqǐ bǐ, zài bǎ tā fàng zài shū pángbiān.",
      "english": "First pick up a pen, then put it next to the book."
     },
     {
      "hanzi": "打开一本书，翻到第十页。",
      "pinyin": "Dǎkāi yì běn shū, fān dào dì shí yè.",
      "english": "Open a book and turn to page ten."
     },
     {
      "hanzi": "把三样东西从大到小排好。",
      "pinyin": "Bǎ sān yàng dōngxi cóng dà dào xiǎo páihǎo.",
      "english": "Line up three things from biggest to smallest."
     },
     {
      "hanzi": "先摸一下桌子，再摸一下头。",
      "pinyin": "Xiān mō yíxià zhuōzi, zài mō yíxià tóu.",
      "english": "First touch the table, then touch your head."
     },
     {
      "hanzi": "把手机拿起来，看一下时间，再放下。",
      "pinyin": "Bǎ shǒujī ná qǐlai, kàn yíxià shíjiān, zài fàngxia.",
      "english": "Pick up your phone, check the time, then put it down."
     },
     {
      "hanzi": "闭上眼睛，数到五，再睁开。",
      "pinyin": "Bìshang yǎnjing, shǔ dào wǔ, zài zhēngkāi.",
      "english": "Close your eyes, count to five, then open them."
     }
    ]
   },
   {
    "title": {
     "hanzi": "什么样的东西",
     "pinyin": "shénmeyàng de dōngxi",
     "english": "Which thing?"
    },
    "prompts": [
     {
      "hanzi": "拿一个比手机大的东西。",
      "pinyin": "Ná yí gè bǐ shǒujī dà de dōngxi.",
      "english": "Pick up something bigger than your phone."
     },
     {
      "hanzi": "给我看一个可以写字的东西。",
      "pinyin": "Gěi wǒ kàn yí gè kěyǐ xiě zì de dōngxi.",
      "english": "Show me something you can write with."
     },
     {
      "hanzi": "指一指你今天用过的东西。",
      "pinyin": "Zhǐ yi zhǐ nǐ jīntiān yòngguo de dōngxi.",
      "english": "Point to something you’ve used today."
     },
     {
      "hanzi": "找一个不是方的东西。",
      "pinyin": "Zhǎo yí gè bú shì fāng de dōngxi.",
      "english": "Find something that isn’t square."
     },
     {
      "hanzi": "拿一个比你的手小的东西。",
      "pinyin": "Ná yí gè bǐ nǐ de shǒu xiǎo de dōngxi.",
      "english": "Pick up something smaller than your hand."
     },
     {
      "hanzi": "给我看一个你最喜欢的东西。",
      "pinyin": "Gěi wǒ kàn yí gè nǐ zuì xǐhuan de dōngxi.",
      "english": "Show me a thing you really like."
     },
     {
      "hanzi": "指一指离你最近的蓝色的东西。",
      "pinyin": "Zhǐ yi zhǐ lí nǐ zuì jìn de lánsè de dōngxi.",
      "english": "Point to the blue thing closest to you."
     }
    ]
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "准备好了吗？",
    "pinyin": "Zhǔnbèi hǎo le ma?",
    "english": "Ready?"
   },
   {
    "hanzi": "对了！",
    "pinyin": "Duì le!",
    "english": "That’s right!"
   },
   {
    "hanzi": "不对，再试试。",
    "pinyin": "Bú duì, zài shìshi.",
    "english": "Not quite — try again."
   },
   {
    "hanzi": "我再说一遍。",
    "pinyin": "Wǒ zài shuō yí biàn.",
    "english": "I’ll say it again."
   },
   {
    "hanzi": "快一点儿！",
    "pinyin": "Kuài yìdiǎnr!",
    "english": "A bit faster!"
   },
   {
    "hanzi": "很好，下一个。",
    "pinyin": "Hěn hǎo, xià yí gè.",
    "english": "Very good — next one."
   }
  ]
 },
 {
  "id": "twenty-animals-things",
  "kind": "twenty",
  "title": "Twenty questions: animals & things",
  "title_zh": "猜猜我是谁",
  "level": "beginner",
  "topic": "Asking questions",
  "summary": "One has a secret animal or thing; the other asks yes / no questions in Chinese — 是 / 不是 — and guesses it in 20.",
  "role_names": {
   "a": "Guesser",
   "b": "Answerer"
  },
  "tutor_role": "b",
  "category": "social",
  "emoji": "❓",
  "max_questions": 20,
  "secrets": [
   {
    "id": "panda",
    "emoji": "🐼",
    "hanzi": "熊猫",
    "pinyin": "xióngmāo",
    "english": "panda",
    "group": "animal",
    "facts": [
     {
      "hanzi": "它是黑白的。",
      "pinyin": "Tā shì hēibái de.",
      "english": "It’s black and white."
     },
     {
      "hanzi": "它住在中国。",
      "pinyin": "Tā zhù zài Zhōngguó.",
      "english": "It lives in China."
     },
     {
      "hanzi": "它喜欢吃竹子。",
      "pinyin": "Tā xǐhuan chī zhúzi.",
      "english": "It likes eating bamboo."
     }
    ]
   },
   {
    "id": "cat",
    "emoji": "🐱",
    "hanzi": "猫",
    "pinyin": "māo",
    "english": "cat",
    "group": "animal",
    "also": [
     "猫咪",
     "小猫"
    ],
    "facts": [
     {
      "hanzi": "很多人家里有它。",
      "pinyin": "Hěn duō rén jiā li yǒu tā.",
      "english": "Lots of people have one at home."
     },
     {
      "hanzi": "它会抓老鼠。",
      "pinyin": "Tā huì zhuā lǎoshǔ.",
      "english": "It can catch mice."
     },
     {
      "hanzi": "它比狗小。",
      "pinyin": "Tā bǐ gǒu xiǎo.",
      "english": "It’s smaller than a dog."
     }
    ]
   },
   {
    "id": "apple",
    "emoji": "🍎",
    "hanzi": "苹果",
    "pinyin": "píngguǒ",
    "english": "apple",
    "group": "thing",
    "facts": [
     {
      "hanzi": "它是水果。",
      "pinyin": "Tā shì shuǐguǒ.",
      "english": "It’s a fruit."
     },
     {
      "hanzi": "它是红色的，也有绿色的。",
      "pinyin": "Tā shì hóngsè de, yě yǒu lǜsè de.",
      "english": "It’s red — some are green."
     },
     {
      "hanzi": "它是圆的。",
      "pinyin": "Tā shì yuán de.",
      "english": "It’s round."
     }
    ]
   },
   {
    "id": "phone",
    "emoji": "📱",
    "hanzi": "手机",
    "pinyin": "shǒujī",
    "english": "mobile phone",
    "group": "thing",
    "facts": [
     {
      "hanzi": "每天都用它。",
      "pinyin": "Měitiān dōu yòng tā.",
      "english": "You use it every day."
     },
     {
      "hanzi": "它可以打电话。",
      "pinyin": "Tā kěyǐ dǎ diànhuà.",
      "english": "You can make calls with it."
     },
     {
      "hanzi": "它比书小。",
      "pinyin": "Tā bǐ shū xiǎo.",
      "english": "It’s smaller than a book."
     }
    ]
   },
   {
    "id": "teacher",
    "emoji": "🧑‍🏫",
    "hanzi": "老师",
    "pinyin": "lǎoshī",
    "english": "teacher",
    "group": "person",
    "facts": [
     {
      "hanzi": "他在学校工作。",
      "pinyin": "Tā zài xuéxiào gōngzuò.",
      "english": "Works at a school."
     },
     {
      "hanzi": "他教学生。",
      "pinyin": "Tā jiāo xuésheng.",
      "english": "Teaches students."
     },
     {
      "hanzi": "他每天说很多话。",
      "pinyin": "Tā měitiān shuō hěn duō huà.",
      "english": "Talks a lot every day."
     }
    ]
   },
   {
    "id": "bike",
    "emoji": "🚲",
    "hanzi": "自行车",
    "pinyin": "zìxíngchē",
    "english": "bicycle",
    "group": "thing",
    "also": [
     "单车"
    ],
    "facts": [
     {
      "hanzi": "它有两个轮子。",
      "pinyin": "Tā yǒu liǎng gè lúnzi.",
      "english": "It has two wheels."
     },
     {
      "hanzi": "你可以骑它。",
      "pinyin": "Nǐ kěyǐ qí tā.",
      "english": "You can ride it."
     },
     {
      "hanzi": "它不用油。",
      "pinyin": "Tā bú yòng yóu.",
      "english": "It doesn’t need petrol."
     }
    ]
   },
   {
    "id": "dog",
    "emoji": "🐶",
    "hanzi": "狗",
    "pinyin": "gǒu",
    "english": "dog",
    "group": "animal",
    "also": [
     "小狗"
    ],
    "facts": [
     {
      "hanzi": "它是人的好朋友。",
      "pinyin": "Tā shì rén de hǎo péngyou.",
      "english": "It’s a good friend to people."
     },
     {
      "hanzi": "它会叫。",
      "pinyin": "Tā huì jiào.",
      "english": "It barks."
     },
     {
      "hanzi": "它喜欢出去玩儿。",
      "pinyin": "Tā xǐhuan chūqu wánr.",
      "english": "It likes going out to play."
     }
    ]
   },
   {
    "id": "hospital",
    "emoji": "🏥",
    "hanzi": "医院",
    "pinyin": "yīyuàn",
    "english": "hospital",
    "group": "place",
    "facts": [
     {
      "hanzi": "病人去那儿。",
      "pinyin": "Bìngrén qù nàr.",
      "english": "Sick people go there."
     },
     {
      "hanzi": "那儿有很多医生。",
      "pinyin": "Nàr yǒu hěn duō yīshēng.",
      "english": "There are lots of doctors there."
     },
     {
      "hanzi": "它一直开门。",
      "pinyin": "Tā yìzhí kāimén.",
      "english": "It’s always open."
     }
    ]
   }
  ],
  "patterns": [
   {
    "hanzi": "它是动物吗？",
    "pinyin": "Tā shì dòngwù ma?",
    "english": "Is it an animal?"
   },
   {
    "hanzi": "它是红色的吗？",
    "pinyin": "Tā shì hóngsè de ma?",
    "english": "Is it red?"
   },
   {
    "hanzi": "它比手机大吗？",
    "pinyin": "Tā bǐ shǒujī dà ma?",
    "english": "Is it bigger than a phone?"
   },
   {
    "hanzi": "它能吃吗？",
    "pinyin": "Tā néng chī ma?",
    "english": "Can you eat it?"
   },
   {
    "hanzi": "它会飞吗？",
    "pinyin": "Tā huì fēi ma?",
    "english": "Can it fly?"
   },
   {
    "hanzi": "它有腿吗？",
    "pinyin": "Tā yǒu tuǐ ma?",
    "english": "Does it have legs?"
   },
   {
    "hanzi": "它在家里吗？",
    "pinyin": "Tā zài jiā li ma?",
    "english": "Is it at home?"
   },
   {
    "hanzi": "你每天用它吗？",
    "pinyin": "Nǐ měitiān yòng tā ma?",
    "english": "Do you use it every day?"
   },
   {
    "hanzi": "是熊猫吗？",
    "pinyin": "Shì xióngmāo ma?",
    "english": "Is it a panda? (a guess)"
   }
  ]
 },
 {
  "id": "twenty-people-places",
  "kind": "twenty",
  "title": "Twenty questions: people & places",
  "title_zh": "猜猜我是谁：人和地方",
  "level": "intermediate",
  "topic": "Asking questions",
  "summary": "Secret people, places and things with bigger words — ask yes / no questions in Chinese and narrow it down in 20.",
  "role_names": {
   "a": "Guesser",
   "b": "Answerer"
  },
  "tutor_role": "b",
  "category": "social",
  "emoji": "❓",
  "max_questions": 20,
  "secrets": [
   {
    "id": "great_wall",
    "emoji": "🏯",
    "hanzi": "长城",
    "pinyin": "Chángchéng",
    "english": "the Great Wall",
    "group": "place",
    "facts": [
     {
      "hanzi": "它很长很长。",
      "pinyin": "Tā hěn cháng hěn cháng.",
      "english": "It’s very, very long."
     },
     {
      "hanzi": "它在中国北方。",
      "pinyin": "Tā zài Zhōngguó běifāng.",
      "english": "It’s in the north of China."
     },
     {
      "hanzi": "它有两千多年的历史。",
      "pinyin": "Tā yǒu liǎngqiān duō nián de lìshǐ.",
      "english": "It’s more than two thousand years old."
     }
    ]
   },
   {
    "id": "doctor",
    "emoji": "🧑‍⚕️",
    "hanzi": "医生",
    "pinyin": "yīshēng",
    "english": "doctor",
    "group": "person",
    "also": [
     "大夫"
    ],
    "facts": [
     {
      "hanzi": "他在医院工作。",
      "pinyin": "Tā zài yīyuàn gōngzuò.",
      "english": "Works in a hospital."
     },
     {
      "hanzi": "他常常穿白色的衣服。",
      "pinyin": "Tā chángcháng chuān báisè de yīfu.",
      "english": "Often wears white."
     },
     {
      "hanzi": "他给病人看病。",
      "pinyin": "Tā gěi bìngrén kàn bìng.",
      "english": "Treats patients."
     }
    ]
   },
   {
    "id": "airport",
    "emoji": "🛫",
    "hanzi": "机场",
    "pinyin": "jīchǎng",
    "english": "airport",
    "group": "place",
    "also": [
     "飞机场"
    ],
    "facts": [
     {
      "hanzi": "坐飞机要去那儿。",
      "pinyin": "Zuò fēijī yào qù nàr.",
      "english": "You go there to fly."
     },
     {
      "hanzi": "那儿人很多。",
      "pinyin": "Nàr rén hěn duō.",
      "english": "It’s crowded."
     },
     {
      "hanzi": "它一般离市中心比较远。",
      "pinyin": "Tā yìbān lí shì zhōngxīn bǐjiào yuǎn.",
      "english": "It’s usually quite far from the centre."
     }
    ]
   },
   {
    "id": "giraffe",
    "emoji": "🦒",
    "hanzi": "长颈鹿",
    "pinyin": "chángjǐnglù",
    "english": "giraffe",
    "group": "animal",
    "facts": [
     {
      "hanzi": "它的脖子很长。",
      "pinyin": "Tā de bózi hěn cháng.",
      "english": "Its neck is very long."
     },
     {
      "hanzi": "它住在非洲。",
      "pinyin": "Tā zhù zài Fēizhōu.",
      "english": "It lives in Africa."
     },
     {
      "hanzi": "它比大象高。",
      "pinyin": "Tā bǐ dàxiàng gāo.",
      "english": "It’s taller than an elephant."
     }
    ]
   },
   {
    "id": "fridge",
    "emoji": "🧊",
    "hanzi": "冰箱",
    "pinyin": "bīngxiāng",
    "english": "fridge",
    "group": "thing",
    "also": [
     "电冰箱"
    ],
    "facts": [
     {
      "hanzi": "它在厨房里。",
      "pinyin": "Tā zài chúfáng li.",
      "english": "It’s in the kitchen."
     },
     {
      "hanzi": "它里面很冷。",
      "pinyin": "Tā lǐmiàn hěn lěng.",
      "english": "It’s cold inside."
     },
     {
      "hanzi": "你把吃的放在里面。",
      "pinyin": "Nǐ bǎ chī de fàng zài lǐmiàn.",
      "english": "You keep food in it."
     }
    ]
   },
   {
    "id": "library",
    "emoji": "📚",
    "hanzi": "图书馆",
    "pinyin": "túshūguǎn",
    "english": "library",
    "group": "place",
    "facts": [
     {
      "hanzi": "那儿有很多书。",
      "pinyin": "Nàr yǒu hěn duō shū.",
      "english": "There are lots of books there."
     },
     {
      "hanzi": "在那儿要安静。",
      "pinyin": "Zài nàr yào ānjìng.",
      "english": "You have to be quiet there."
     },
     {
      "hanzi": "你可以在那儿借书。",
      "pinyin": "Nǐ kěyǐ zài nàr jiè shū.",
      "english": "You can borrow books there."
     }
    ]
   },
   {
    "id": "police",
    "emoji": "👮",
    "hanzi": "警察",
    "pinyin": "jǐngchá",
    "english": "police officer",
    "group": "person",
    "facts": [
     {
      "hanzi": "他帮助别人。",
      "pinyin": "Tā bāngzhù biérén.",
      "english": "Helps people."
     },
     {
      "hanzi": "他抓坏人。",
      "pinyin": "Tā zhuā huàirén.",
      "english": "Catches bad guys."
     },
     {
      "hanzi": "他工作的时候穿制服。",
      "pinyin": "Tā gōngzuò de shíhou chuān zhìfú.",
      "english": "Wears a uniform at work."
     }
    ]
   },
   {
    "id": "chopsticks",
    "emoji": "🥢",
    "hanzi": "筷子",
    "pinyin": "kuàizi",
    "english": "chopsticks",
    "group": "thing",
    "facts": [
     {
      "hanzi": "一双是两根。",
      "pinyin": "Yì shuāng shì liǎng gēn.",
      "english": "A pair is two sticks."
     },
     {
      "hanzi": "中国人吃饭用它。",
      "pinyin": "Zhōngguórén chīfàn yòng tā.",
      "english": "Chinese people eat with them."
     },
     {
      "hanzi": "它一般是木头做的。",
      "pinyin": "Tā yìbān shì mùtou zuò de.",
      "english": "Usually made of wood."
     }
    ]
   }
  ],
  "patterns": [
   {
    "hanzi": "他在医院工作吗？",
    "pinyin": "Tā zài yīyuàn gōngzuò ma?",
    "english": "Does he work in a hospital?"
   },
   {
    "hanzi": "它在中国吗？",
    "pinyin": "Tā zài Zhōngguó ma?",
    "english": "Is it in China?"
   },
   {
    "hanzi": "它比汽车大吗？",
    "pinyin": "Tā bǐ qìchē dà ma?",
    "english": "Is it bigger than a car?"
   },
   {
    "hanzi": "它是用来吃饭的吗？",
    "pinyin": "Tā shì yònglái chīfàn de ma?",
    "english": "Is it for eating with?"
   },
   {
    "hanzi": "那儿人多吗？",
    "pinyin": "Nàr rén duō ma?",
    "english": "Are there lots of people there?"
   },
   {
    "hanzi": "你去过那儿吗？",
    "pinyin": "Nǐ qùguo nàr ma?",
    "english": "Have you been there?"
   },
   {
    "hanzi": "它是不是很有名？",
    "pinyin": "Tā shì bu shì hěn yǒumíng?",
    "english": "Is it famous?"
   },
   {
    "hanzi": "他工作的时候穿制服吗？",
    "pinyin": "Tā gōngzuò de shíhou chuān zhìfú ma?",
    "english": "Does he wear a uniform at work?"
   },
   {
    "hanzi": "是长城吗？",
    "pinyin": "Shì Chángchéng ma?",
    "english": "Is it the Great Wall? (a guess)"
   }
  ]
 },
 {
  "id": "shop-little-shop",
  "kind": "shop",
  "title": "Shopkeeper: a little shop",
  "title_zh": "卖东西",
  "level": "beginner",
  "topic": "Shopping",
  "summary": "One sells the real things on the table — names and prices typed in Chinese on a price board; the other buys from a shopping list, within a budget, and haggles.",
  "role_names": {
   "a": "Buyer",
   "b": "Seller"
  },
  "tutor_role": "b",
  "category": "shopping",
  "emoji": "🛒",
  "lists": [
   {
    "title": {
     "hanzi": "买点儿吃的喝的",
     "pinyin": "mǎi diǎnr chī de hē de",
     "english": "Something to eat and drink"
    },
    "wants": [
     {
      "emoji": "🥤",
      "hanzi": "喝的东西",
      "pinyin": "hē de dōngxi",
      "english": "something to drink"
     },
     {
      "emoji": "🍪",
      "hanzi": "吃的东西",
      "pinyin": "chī de dōngxi",
      "english": "something to eat"
     }
    ],
    "budget": 30,
    "aim_pct": 20,
    "tips": [
     {
      "hanzi": "一瓶水：两三块。",
      "pinyin": "Yì píng shuǐ: liǎng sān kuài.",
      "english": "A bottle of water: 2–3 yuan."
     },
     {
      "hanzi": "一个苹果：三四块。",
      "pinyin": "Yí gè píngguǒ: sān sì kuài.",
      "english": "An apple: 3–4 yuan."
     },
     {
      "hanzi": "一杯咖啡：二十块左右。",
      "pinyin": "Yì bēi kāfēi: èrshí kuài zuǒyòu.",
      "english": "A coffee: about 20 yuan."
     }
    ]
   },
   {
    "title": {
     "hanzi": "买文具",
     "pinyin": "mǎi wénjù",
     "english": "Stationery"
    },
    "wants": [
     {
      "emoji": "✏️",
      "hanzi": "写字的东西",
      "pinyin": "xiě zì de dōngxi",
      "english": "something to write with"
     },
     {
      "emoji": "📒",
      "hanzi": "可以写字的本子",
      "pinyin": "kěyǐ xiě zì de běnzi",
      "english": "something to write on"
     },
     {
      "emoji": "🟥",
      "hanzi": "红色的东西",
      "pinyin": "hóngsè de dōngxi",
      "english": "something red"
     }
    ],
    "budget": 40,
    "aim_pct": 20,
    "tips": [
     {
      "hanzi": "一支笔：五块左右。",
      "pinyin": "Yì zhī bǐ: wǔ kuài zuǒyòu.",
      "english": "A pen: about 5 yuan."
     },
     {
      "hanzi": "一个本子：十块左右。",
      "pinyin": "Yí gè běnzi: shí kuài zuǒyòu.",
      "english": "A notebook: about 10 yuan."
     },
     {
      "hanzi": "先说贵一点儿，他会讲价。",
      "pinyin": "Xiān shuō guì yìdiǎnr, tā huì jiǎngjià.",
      "english": "Start a bit high — he will haggle."
     }
    ]
   },
   {
    "title": {
     "hanzi": "买三样东西",
     "pinyin": "mǎi sān yàng dōngxi",
     "english": "Three things"
    },
    "wants": [
     {
      "emoji": "⚪",
      "hanzi": "圆的东西",
      "pinyin": "yuán de dōngxi",
      "english": "something round"
     },
     {
      "emoji": "🧸",
      "hanzi": "软的东西",
      "pinyin": "ruǎn de dōngxi",
      "english": "something soft"
     },
     {
      "emoji": "🔹",
      "hanzi": "比手机小的东西",
      "pinyin": "bǐ shǒujī xiǎo de dōngxi",
      "english": "something smaller than a phone"
     }
    ],
    "budget": 50,
    "aim_pct": 20,
    "tips": [
     {
      "hanzi": "小东西：五到十块。",
      "pinyin": "Xiǎo dōngxi: wǔ dào shí kuài.",
      "english": "Small things: 5–10 yuan."
     },
     {
      "hanzi": "他说太贵了，可以便宜一点儿。",
      "pinyin": "Tā shuō tài guì le, kěyǐ piányi yìdiǎnr.",
      "english": "If he says it’s too dear, you can drop a little."
     }
    ]
   },
   {
    "title": {
     "hanzi": "买礼物",
     "pinyin": "mǎi lǐwù",
     "english": "A present"
    },
    "wants": [
     {
      "emoji": "🎁",
      "hanzi": "送给朋友的礼物",
      "pinyin": "sòng gěi péngyou de lǐwù",
      "english": "a present for a friend"
     },
     {
      "emoji": "👜",
      "hanzi": "可以装东西的",
      "pinyin": "kěyǐ zhuāng dōngxi de",
      "english": "something to carry things in"
     }
    ],
    "budget": 100,
    "aim_pct": 25,
    "tips": [
     {
      "hanzi": "一个包：五十到八十块。",
      "pinyin": "Yí gè bāo: wǔshí dào bāshí kuài.",
      "english": "A bag: 50–80 yuan."
     },
     {
      "hanzi": "一个杯子：二三十块。",
      "pinyin": "Yí gè bēizi: èr sānshí kuài.",
      "english": "A cup: 20–30 yuan."
     },
     {
      "hanzi": "礼物可以说贵一点儿。",
      "pinyin": "Lǐwù kěyǐ shuō guì yìdiǎnr.",
      "english": "A present can be priced a bit higher."
     }
    ]
   }
  ],
  "buyer_phrases": [
   {
    "hanzi": "这个多少钱？",
    "pinyin": "Zhège duōshao qián?",
    "english": "How much is this?"
   },
   {
    "hanzi": "太贵了！",
    "pinyin": "Tài guì le!",
    "english": "Too expensive!"
   },
   {
    "hanzi": "便宜一点儿吧。",
    "pinyin": "Piányi yìdiǎnr ba.",
    "english": "Make it a bit cheaper."
   },
   {
    "hanzi": "十块行吗？",
    "pinyin": "Shí kuài xíng ma?",
    "english": "Would ten yuan be OK?"
   },
   {
    "hanzi": "我买两个，便宜点儿吧。",
    "pinyin": "Wǒ mǎi liǎng gè, piányi diǎnr ba.",
    "english": "I’ll buy two — give me a better price."
   },
   {
    "hanzi": "我只有二十块。",
    "pinyin": "Wǒ zhǐ yǒu èrshí kuài.",
    "english": "I’ve only got twenty yuan."
   },
   {
    "hanzi": "好，我要了。",
    "pinyin": "Hǎo, wǒ yào le.",
    "english": "OK, I’ll take it."
   }
  ],
  "vendor_phrases": [
   {
    "hanzi": "你要什么？",
    "pinyin": "Nǐ yào shénme?",
    "english": "What would you like?"
   },
   {
    "hanzi": "这个质量很好。",
    "pinyin": "Zhège zhìliàng hěn hǎo.",
    "english": "This is good quality."
   },
   {
    "hanzi": "不能再便宜了。",
    "pinyin": "Bù néng zài piányi le.",
    "english": "I can’t go any lower."
   },
   {
    "hanzi": "最低十五块。",
    "pinyin": "Zuì dī shíwǔ kuài.",
    "english": "Fifteen yuan at the lowest."
   },
   {
    "hanzi": "好吧，卖给你。",
    "pinyin": "Hǎo ba, mài gěi nǐ.",
    "english": "All right, it’s yours."
   },
   {
    "hanzi": "还要别的吗？",
    "pinyin": "Hái yào bié de ma?",
    "english": "Anything else?"
   }
  ]
 },
 {
  "id": "shop-bargain-hard",
  "kind": "shop",
  "title": "Shopkeeper: bigger buys",
  "title_zh": "卖东西：讲价",
  "level": "intermediate",
  "topic": "Shopping",
  "summary": "Bigger buys and a tighter budget: the seller prices what is around you in Chinese, the buyer has to get everything on the list and bargain hard.",
  "role_names": {
   "a": "Buyer",
   "b": "Seller"
  },
  "tutor_role": "b",
  "category": "shopping",
  "emoji": "🛒",
  "lists": [
   {
    "title": {
     "hanzi": "搬家",
     "pinyin": "bānjiā",
     "english": "Moving in"
    },
    "wants": [
     {
      "emoji": "🍳",
      "hanzi": "厨房用的东西",
      "pinyin": "chúfáng yòng de dōngxi",
      "english": "something for the kitchen"
     },
     {
      "emoji": "🪑",
      "hanzi": "可以坐的东西",
      "pinyin": "kěyǐ zuò de dōngxi",
      "english": "something to sit on"
     },
     {
      "emoji": "🔌",
      "hanzi": "用电的东西",
      "pinyin": "yòng diàn de dōngxi",
      "english": "something electric"
     }
    ],
    "budget": 300,
    "aim_pct": 30,
    "tips": [
     {
      "hanzi": "一把椅子：一百块左右。",
      "pinyin": "Yì bǎ yǐzi: yìbǎi kuài zuǒyòu.",
      "english": "A chair: about 100 yuan."
     },
     {
      "hanzi": "一个锅：八十块左右。",
      "pinyin": "Yí gè guō: bāshí kuài zuǒyòu.",
      "english": "A pan: about 80 yuan."
     },
     {
      "hanzi": "他要买好几样，可以打折。",
      "pinyin": "Tā yào mǎi hǎo jǐ yàng, kěyǐ dǎzhé.",
      "english": "He’s buying several things — you can give a discount."
     }
    ]
   },
   {
    "title": {
     "hanzi": "出去旅行",
     "pinyin": "chūqu lǚxíng",
     "english": "Off on a trip"
    },
    "wants": [
     {
      "emoji": "🧳",
      "hanzi": "旅行用的东西",
      "pinyin": "lǚxíng yòng de dōngxi",
      "english": "something for the trip"
     },
     {
      "emoji": "🥪",
      "hanzi": "路上吃的",
      "pinyin": "lùshang chī de",
      "english": "something to eat on the way"
     },
     {
      "emoji": "📷",
      "hanzi": "可以拍照的东西",
      "pinyin": "kěyǐ pāizhào de dōngxi",
      "english": "something to take photos with"
     }
    ],
    "budget": 500,
    "aim_pct": 30,
    "tips": [
     {
      "hanzi": "相机很贵，先说三百。",
      "pinyin": "Xiàngjī hěn guì, xiān shuō sānbǎi.",
      "english": "A camera is dear — start at 300."
     },
     {
      "hanzi": "吃的东西不能便宜太多。",
      "pinyin": "Chī de dōngxi bù néng piányi tài duō.",
      "english": "Don’t drop much on food."
     }
    ]
   },
   {
    "title": {
     "hanzi": "给家人买礼物",
     "pinyin": "gěi jiārén mǎi lǐwù",
     "english": "Presents for the family"
    },
    "wants": [
     {
      "emoji": "💐",
      "hanzi": "给妈妈的礼物",
      "pinyin": "gěi māma de lǐwù",
      "english": "a present for Mum"
     },
     {
      "emoji": "🧸",
      "hanzi": "给小孩儿的礼物",
      "pinyin": "gěi xiǎoháir de lǐwù",
      "english": "a present for a child"
     },
     {
      "emoji": "💎",
      "hanzi": "贵一点儿的东西",
      "pinyin": "guì yìdiǎnr de dōngxi",
      "english": "something a bit special"
     }
    ],
    "budget": 400,
    "aim_pct": 25,
    "tips": [
     {
      "hanzi": "好东西可以说质量好。",
      "pinyin": "Hǎo dōngxi kěyǐ shuō zhìliàng hǎo.",
      "english": "Say the good things are good quality."
     },
     {
      "hanzi": "他说别的店便宜，你就说我们的更好。",
      "pinyin": "Tā shuō bié de diàn piányi, nǐ jiù shuō wǒmen de gèng hǎo.",
      "english": "If he says another shop is cheaper, say yours is better."
     }
    ]
   }
  ],
  "buyer_phrases": [
   {
    "hanzi": "这个多少钱？",
    "pinyin": "Zhège duōshao qián?",
    "english": "How much is this?"
   },
   {
    "hanzi": "太贵了！",
    "pinyin": "Tài guì le!",
    "english": "Too expensive!"
   },
   {
    "hanzi": "便宜一点儿吧。",
    "pinyin": "Piányi yìdiǎnr ba.",
    "english": "Make it a bit cheaper."
   },
   {
    "hanzi": "十块行吗？",
    "pinyin": "Shí kuài xíng ma?",
    "english": "Would ten yuan be OK?"
   },
   {
    "hanzi": "我买两个，便宜点儿吧。",
    "pinyin": "Wǒ mǎi liǎng gè, piányi diǎnr ba.",
    "english": "I’ll buy two — give me a better price."
   },
   {
    "hanzi": "我只有二十块。",
    "pinyin": "Wǒ zhǐ yǒu èrshí kuài.",
    "english": "I’ve only got twenty yuan."
   },
   {
    "hanzi": "好，我要了。",
    "pinyin": "Hǎo, wǒ yào le.",
    "english": "OK, I’ll take it."
   }
  ],
  "vendor_phrases": [
   {
    "hanzi": "你要什么？",
    "pinyin": "Nǐ yào shénme?",
    "english": "What would you like?"
   },
   {
    "hanzi": "这个质量很好。",
    "pinyin": "Zhège zhìliàng hěn hǎo.",
    "english": "This is good quality."
   },
   {
    "hanzi": "不能再便宜了。",
    "pinyin": "Bù néng zài piányi le.",
    "english": "I can’t go any lower."
   },
   {
    "hanzi": "最低十五块。",
    "pinyin": "Zuì dī shíwǔ kuài.",
    "english": "Fifteen yuan at the lowest."
   },
   {
    "hanzi": "好吧，卖给你。",
    "pinyin": "Hǎo ba, mài gěi nǐ.",
    "english": "All right, it’s yours."
   },
   {
    "hanzi": "还要别的吗？",
    "pinyin": "Hái yào bié de ma?",
    "english": "Anything else?"
   }
  ]
 },
 {
  "id": "draw-things-places",
  "kind": "draw",
  "title": "Draw what I say: things & places",
  "title_zh": "我说你画",
  "level": "beginner",
  "topic": "Describing a picture",
  "summary": "One sees a picture and describes it in Chinese — what, how many, where, which colour; the other draws it on their phone. Then compare.",
  "role_names": {
   "a": "Describer",
   "b": "Drawer"
  },
  "tutor_role": "b",
  "category": "drills",
  "emoji": "✏️",
  "scenes": [
   {
    "title": {
     "hanzi": "太阳和花",
     "pinyin": "tàiyáng hé huā",
     "english": "Sun and flowers"
    },
    "ground": "grass",
    "things": [
     {
      "id": "sun",
      "emoji": "☀️",
      "word": {
       "hanzi": "太阳",
       "pinyin": "tàiyáng",
       "english": "sun"
      },
      "count": 1,
      "where": "top_right",
      "say": {
       "hanzi": "右上角有一个太阳。",
       "pinyin": "Yòushàngjiǎo yǒu yí gè tàiyáng.",
       "english": "There’s a sun in the top right corner."
      }
     },
     {
      "id": "flower",
      "emoji": "🌷",
      "word": {
       "hanzi": "花",
       "pinyin": "huā",
       "english": "flower"
      },
      "count": 3,
      "where": "bottom_left",
      "say": {
       "hanzi": "左下角有三朵花。",
       "pinyin": "Zuǒxiàjiǎo yǒu sān duǒ huā.",
       "english": "There are three flowers in the bottom left corner."
      }
     },
     {
      "id": "cat",
      "emoji": "🐱",
      "word": {
       "hanzi": "猫",
       "pinyin": "māo",
       "english": "cat"
      },
      "count": 1,
      "where": "middle",
      "say": {
       "hanzi": "中间有一只猫。",
       "pinyin": "Zhōngjiān yǒu yì zhī māo.",
       "english": "There’s a cat in the middle."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "红色的圆",
     "pinyin": "hóngsè de yuán",
     "english": "Red circles"
    },
    "ground": "none",
    "things": [
     {
      "id": "circle",
      "shape": "circle",
      "colour": "red",
      "word": {
       "hanzi": "圆",
       "pinyin": "yuán",
       "english": "circle"
      },
      "count": 2,
      "where": "left",
      "say": {
       "hanzi": "左边有两个红色的圆。",
       "pinyin": "Zuǒbian yǒu liǎng gè hóngsè de yuán.",
       "english": "On the left there are two red circles."
      }
     },
     {
      "id": "square",
      "shape": "square",
      "colour": "blue",
      "word": {
       "hanzi": "正方形",
       "pinyin": "zhèngfāngxíng",
       "english": "square"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "右边有一个蓝色的正方形。",
       "pinyin": "Yòubian yǒu yí gè lánsè de zhèngfāngxíng.",
       "english": "On the right there’s a blue square."
      }
     },
     {
      "id": "triangle",
      "shape": "triangle",
      "colour": "yellow",
      "word": {
       "hanzi": "三角形",
       "pinyin": "sānjiǎoxíng",
       "english": "triangle"
      },
      "count": 3,
      "where": "top",
      "say": {
       "hanzi": "上面有三个黄色的三角形。",
       "pinyin": "Shàngmiàn yǒu sān gè huángsè de sānjiǎoxíng.",
       "english": "At the top there are three yellow triangles."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "桌子上的水果",
     "pinyin": "zhuōzi shang de shuǐguǒ",
     "english": "Fruit on the table"
    },
    "ground": "table",
    "things": [
     {
      "id": "apple",
      "emoji": "🍎",
      "word": {
       "hanzi": "苹果",
       "pinyin": "píngguǒ",
       "english": "apple"
      },
      "count": 3,
      "where": "middle",
      "say": {
       "hanzi": "桌子中间有三个苹果。",
       "pinyin": "Zhuōzi zhōngjiān yǒu sān gè píngguǒ.",
       "english": "In the middle of the table there are three apples."
      }
     },
     {
      "id": "banana",
      "emoji": "🍌",
      "word": {
       "hanzi": "香蕉",
       "pinyin": "xiāngjiāo",
       "english": "banana"
      },
      "count": 2,
      "where": "left",
      "say": {
       "hanzi": "左边有两根香蕉。",
       "pinyin": "Zuǒbian yǒu liǎng gēn xiāngjiāo.",
       "english": "On the left there are two bananas."
      }
     },
     {
      "id": "coffee",
      "emoji": "☕",
      "word": {
       "hanzi": "咖啡",
       "pinyin": "kāfēi",
       "english": "coffee"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "右边有一杯咖啡。",
       "pinyin": "Yòubian yǒu yì bēi kāfēi.",
       "english": "On the right there’s a cup of coffee."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "天上和地上",
     "pinyin": "tiānshang hé dìshang",
     "english": "In the sky, on the ground"
    },
    "ground": "grass",
    "things": [
     {
      "id": "bird",
      "emoji": "🐦",
      "word": {
       "hanzi": "鸟",
       "pinyin": "niǎo",
       "english": "bird"
      },
      "count": 2,
      "where": "top_left",
      "say": {
       "hanzi": "左上角有两只鸟。",
       "pinyin": "Zuǒshàngjiǎo yǒu liǎng zhī niǎo.",
       "english": "There are two birds in the top left corner."
      }
     },
     {
      "id": "cloud",
      "emoji": "☁️",
      "word": {
       "hanzi": "云",
       "pinyin": "yún",
       "english": "cloud"
      },
      "count": 1,
      "where": "top_right",
      "say": {
       "hanzi": "右上角有一朵云。",
       "pinyin": "Yòushàngjiǎo yǒu yì duǒ yún.",
       "english": "There’s a cloud in the top right corner."
      }
     },
     {
      "id": "dog",
      "emoji": "🐶",
      "word": {
       "hanzi": "狗",
       "pinyin": "gǒu",
       "english": "dog"
      },
      "count": 1,
      "where": "bottom_right",
      "say": {
       "hanzi": "右下角有一只狗。",
       "pinyin": "Yòuxiàjiǎo yǒu yì zhī gǒu.",
       "english": "There’s a dog in the bottom right corner."
      }
     },
     {
      "id": "tree",
      "emoji": "🌳",
      "word": {
       "hanzi": "树",
       "pinyin": "shù",
       "english": "tree"
      },
      "count": 1,
      "where": "bottom_left",
      "say": {
       "hanzi": "左下角有一棵树。",
       "pinyin": "Zuǒxiàjiǎo yǒu yì kē shù.",
       "english": "There’s a tree in the bottom left corner."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "星星和心",
     "pinyin": "xīngxing hé xīn",
     "english": "Stars and a heart"
    },
    "ground": "none",
    "things": [
     {
      "id": "star",
      "shape": "star",
      "colour": "yellow",
      "word": {
       "hanzi": "星星",
       "pinyin": "xīngxing",
       "english": "star"
      },
      "count": 4,
      "where": "top",
      "say": {
       "hanzi": "上面有四颗黄色的星星。",
       "pinyin": "Shàngmiàn yǒu sì kē huángsè de xīngxing.",
       "english": "At the top there are four yellow stars."
      }
     },
     {
      "id": "heart",
      "shape": "heart",
      "colour": "red",
      "word": {
       "hanzi": "心",
       "pinyin": "xīn",
       "english": "heart"
      },
      "count": 1,
      "where": "middle",
      "say": {
       "hanzi": "中间有一个红色的心。",
       "pinyin": "Zhōngjiān yǒu yí gè hóngsè de xīn.",
       "english": "In the middle there’s a red heart."
      }
     },
     {
      "id": "circle",
      "shape": "circle",
      "colour": "green",
      "word": {
       "hanzi": "圆",
       "pinyin": "yuán",
       "english": "circle"
      },
      "count": 2,
      "where": "bottom",
      "say": {
       "hanzi": "下面有两个绿色的圆。",
       "pinyin": "Xiàmiàn yǒu liǎng gè lǜsè de yuán.",
       "english": "At the bottom there are two green circles."
      }
     }
    ]
   }
  ],
  "describer_phrases": [
   {
    "hanzi": "左边有一个苹果。",
    "pinyin": "Zuǒbian yǒu yí gè píngguǒ.",
    "english": "On the left there’s an apple."
   },
   {
    "hanzi": "上面有两只鸟。",
    "pinyin": "Shàngmiàn yǒu liǎng zhī niǎo.",
    "english": "At the top there are two birds."
   },
   {
    "hanzi": "右下角有一只狗。",
    "pinyin": "Yòuxiàjiǎo yǒu yì zhī gǒu.",
    "english": "In the bottom right corner there’s a dog."
   },
   {
    "hanzi": "它是红色的。",
    "pinyin": "Tā shì hóngsè de.",
    "english": "It’s red."
   },
   {
    "hanzi": "画得很好！",
    "pinyin": "Huà de hěn hǎo!",
    "english": "Nicely drawn!"
   },
   {
    "hanzi": "再大一点儿。",
    "pinyin": "Zài dà yìdiǎnr.",
    "english": "A bit bigger."
   },
   {
    "hanzi": "往左一点儿。",
    "pinyin": "Wǎng zuǒ yìdiǎnr.",
    "english": "A bit more to the left."
   }
  ]
 },
 {
  "id": "draw-rooms-streets",
  "kind": "draw",
  "title": "Draw what I say: a desk, a park, a wall",
  "title_zh": "我说你画：难一点儿",
  "level": "intermediate",
  "topic": "Describing a picture",
  "summary": "Busier pictures with 放着 · 挂着 · 停着 and more colours — describe every thing in Chinese and see how close the drawing comes.",
  "role_names": {
   "a": "Describer",
   "b": "Drawer"
  },
  "tutor_role": "b",
  "category": "drills",
  "emoji": "✏️",
  "scenes": [
   {
    "title": {
     "hanzi": "我的书桌",
     "pinyin": "wǒ de shūzhuō",
     "english": "My desk"
    },
    "ground": "table",
    "things": [
     {
      "id": "laptop",
      "emoji": "💻",
      "word": {
       "hanzi": "电脑",
       "pinyin": "diànnǎo",
       "english": "computer"
      },
      "count": 1,
      "where": "middle",
      "say": {
       "hanzi": "桌子中间放着一台电脑。",
       "pinyin": "Zhuōzi zhōngjiān fàngzhe yì tái diànnǎo.",
       "english": "A computer sits in the middle of the desk."
      }
     },
     {
      "id": "books",
      "emoji": "📚",
      "word": {
       "hanzi": "书",
       "pinyin": "shū",
       "english": "books"
      },
      "count": 1,
      "where": "left",
      "say": {
       "hanzi": "电脑左边有一摞书。",
       "pinyin": "Diànnǎo zuǒbian yǒu yí luò shū.",
       "english": "To the left of the computer there’s a pile of books."
      }
     },
     {
      "id": "coffee",
      "emoji": "☕",
      "word": {
       "hanzi": "咖啡",
       "pinyin": "kāfēi",
       "english": "coffee"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "电脑右边有一杯咖啡。",
       "pinyin": "Diànnǎo yòubian yǒu yì bēi kāfēi.",
       "english": "To the right of the computer there’s a cup of coffee."
      }
     },
     {
      "id": "pencil",
      "emoji": "✏️",
      "word": {
       "hanzi": "铅笔",
       "pinyin": "qiānbǐ",
       "english": "pencil"
      },
      "count": 2,
      "where": "bottom",
      "say": {
       "hanzi": "电脑前面有两支铅笔。",
       "pinyin": "Diànnǎo qiánmiàn yǒu liǎng zhī qiānbǐ.",
       "english": "In front of the computer there are two pencils."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "公园里",
     "pinyin": "gōngyuán li",
     "english": "In the park"
    },
    "ground": "grass",
    "things": [
     {
      "id": "tree",
      "emoji": "🌳",
      "word": {
       "hanzi": "树",
       "pinyin": "shù",
       "english": "tree"
      },
      "count": 2,
      "where": "left",
      "say": {
       "hanzi": "左边有两棵大树。",
       "pinyin": "Zuǒbian yǒu liǎng kē dà shù.",
       "english": "On the left there are two big trees."
      }
     },
     {
      "id": "bike",
      "emoji": "🚲",
      "word": {
       "hanzi": "自行车",
       "pinyin": "zìxíngchē",
       "english": "bicycle"
      },
      "count": 1,
      "where": "middle",
      "say": {
       "hanzi": "树的右边停着一辆自行车。",
       "pinyin": "Shù de yòubian tíngzhe yí liàng zìxíngchē.",
       "english": "To the right of the trees a bicycle is parked."
      }
     },
     {
      "id": "balloon",
      "emoji": "🎈",
      "word": {
       "hanzi": "气球",
       "pinyin": "qìqiú",
       "english": "balloon"
      },
      "count": 3,
      "where": "top_right",
      "say": {
       "hanzi": "右上角飞着三个气球。",
       "pinyin": "Yòushàngjiǎo fēizhe sān gè qìqiú.",
       "english": "Three balloons are flying in the top right corner."
      }
     },
     {
      "id": "duck",
      "emoji": "🦆",
      "word": {
       "hanzi": "鸭子",
       "pinyin": "yāzi",
       "english": "duck"
      },
      "count": 2,
      "where": "bottom_right",
      "say": {
       "hanzi": "右下角有两只鸭子在游泳。",
       "pinyin": "Yòuxiàjiǎo yǒu liǎng zhī yāzi zài yóuyǒng.",
       "english": "Two ducks are swimming in the bottom right corner."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "墙上",
     "pinyin": "qiáng shang",
     "english": "On the wall"
    },
    "ground": "wall",
    "things": [
     {
      "id": "clock",
      "emoji": "🕒",
      "word": {
       "hanzi": "钟",
       "pinyin": "zhōng",
       "english": "clock"
      },
      "count": 1,
      "where": "top",
      "say": {
       "hanzi": "墙的上面挂着一个钟。",
       "pinyin": "Qiáng de shàngmiàn guàzhe yí gè zhōng.",
       "english": "A clock hangs at the top of the wall."
      }
     },
     {
      "id": "picture",
      "emoji": "🖼️",
      "word": {
       "hanzi": "画",
       "pinyin": "huà",
       "english": "picture"
      },
      "count": 1,
      "where": "left",
      "say": {
       "hanzi": "左边挂着一幅画。",
       "pinyin": "Zuǒbian guàzhe yì fú huà.",
       "english": "A picture hangs on the left."
      }
     },
     {
      "id": "window",
      "emoji": "🪟",
      "word": {
       "hanzi": "窗户",
       "pinyin": "chuānghu",
       "english": "window"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "右边有一扇窗户。",
       "pinyin": "Yòubian yǒu yí shàn chuānghu.",
       "english": "On the right there’s a window."
      }
     },
     {
      "id": "plant",
      "emoji": "🪴",
      "word": {
       "hanzi": "植物",
       "pinyin": "zhíwù",
       "english": "plant"
      },
      "count": 1,
      "where": "bottom_right",
      "say": {
       "hanzi": "窗户下面放着一盆植物。",
       "pinyin": "Chuānghu xiàmiàn fàngzhe yì pén zhíwù.",
       "english": "A pot plant stands under the window."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "颜色和形状",
     "pinyin": "yánsè hé xíngzhuàng",
     "english": "Colours and shapes"
    },
    "ground": "none",
    "things": [
     {
      "id": "square",
      "shape": "square",
      "colour": "orange",
      "word": {
       "hanzi": "正方形",
       "pinyin": "zhèngfāngxíng",
       "english": "square"
      },
      "count": 1,
      "where": "top_left",
      "say": {
       "hanzi": "左上角有一个橙色的正方形。",
       "pinyin": "Zuǒshàngjiǎo yǒu yí gè chéngsè de zhèngfāngxíng.",
       "english": "In the top left corner there’s an orange square."
      }
     },
     {
      "id": "triangle",
      "shape": "triangle",
      "colour": "purple",
      "word": {
       "hanzi": "三角形",
       "pinyin": "sānjiǎoxíng",
       "english": "triangle"
      },
      "count": 2,
      "where": "middle",
      "say": {
       "hanzi": "中间有两个紫色的三角形。",
       "pinyin": "Zhōngjiān yǒu liǎng gè zǐsè de sānjiǎoxíng.",
       "english": "In the middle there are two purple triangles."
      }
     },
     {
      "id": "star",
      "shape": "star",
      "colour": "blue",
      "word": {
       "hanzi": "星星",
       "pinyin": "xīngxing",
       "english": "star"
      },
      "count": 3,
      "where": "bottom_right",
      "say": {
       "hanzi": "右下角有三颗蓝色的星星。",
       "pinyin": "Yòuxiàjiǎo yǒu sān kē lánsè de xīngxing.",
       "english": "In the bottom right corner there are three blue stars."
      }
     },
     {
      "id": "circle",
      "shape": "circle",
      "colour": "black",
      "word": {
       "hanzi": "圆",
       "pinyin": "yuán",
       "english": "circle"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "右边有一个黑色的圆。",
       "pinyin": "Yòubian yǒu yí gè hēisè de yuán.",
       "english": "On the right there’s a black circle."
      }
     }
    ]
   },
   {
    "title": {
     "hanzi": "厨房的桌子",
     "pinyin": "chúfáng de zhuōzi",
     "english": "The kitchen table"
    },
    "ground": "table",
    "things": [
     {
      "id": "noodles",
      "emoji": "🍜",
      "word": {
       "hanzi": "面",
       "pinyin": "miàn",
       "english": "noodles"
      },
      "count": 1,
      "where": "middle",
      "say": {
       "hanzi": "桌子中间有一碗面。",
       "pinyin": "Zhuōzi zhōngjiān yǒu yì wǎn miàn.",
       "english": "In the middle of the table there’s a bowl of noodles."
      }
     },
     {
      "id": "chopsticks",
      "emoji": "🥢",
      "word": {
       "hanzi": "筷子",
       "pinyin": "kuàizi",
       "english": "chopsticks"
      },
      "count": 1,
      "where": "right",
      "say": {
       "hanzi": "碗的右边放着一双筷子。",
       "pinyin": "Wǎn de yòubian fàngzhe yì shuāng kuàizi.",
       "english": "A pair of chopsticks lies to the right of the bowl."
      }
     },
     {
      "id": "egg",
      "emoji": "🥚",
      "word": {
       "hanzi": "鸡蛋",
       "pinyin": "jīdàn",
       "english": "egg"
      },
      "count": 2,
      "where": "left",
      "say": {
       "hanzi": "左边有两个鸡蛋。",
       "pinyin": "Zuǒbian yǒu liǎng gè jīdàn.",
       "english": "On the left there are two eggs."
      }
     },
     {
      "id": "fish",
      "emoji": "🐟",
      "word": {
       "hanzi": "鱼",
       "pinyin": "yú",
       "english": "fish"
      },
      "count": 1,
      "where": "top",
      "say": {
       "hanzi": "上面有一条鱼。",
       "pinyin": "Shàngmiàn yǒu yì tiáo yú.",
       "english": "At the top there’s a fish."
      }
     }
    ]
   }
  ],
  "describer_phrases": [
   {
    "hanzi": "左边有一个苹果。",
    "pinyin": "Zuǒbian yǒu yí gè píngguǒ.",
    "english": "On the left there’s an apple."
   },
   {
    "hanzi": "上面有两只鸟。",
    "pinyin": "Shàngmiàn yǒu liǎng zhī niǎo.",
    "english": "At the top there are two birds."
   },
   {
    "hanzi": "右下角有一只狗。",
    "pinyin": "Yòuxiàjiǎo yǒu yì zhī gǒu.",
    "english": "In the bottom right corner there’s a dog."
   },
   {
    "hanzi": "它是红色的。",
    "pinyin": "Tā shì hóngsè de.",
    "english": "It’s red."
   },
   {
    "hanzi": "画得很好！",
    "pinyin": "Huà de hěn hǎo!",
    "english": "Nicely drawn!"
   },
   {
    "hanzi": "再大一点儿。",
    "pinyin": "Zài dà yìdiǎnr.",
    "english": "A bit bigger."
   },
   {
    "hanzi": "往左一点儿。",
    "pinyin": "Wǎng zuǒ yìdiǎnr.",
    "english": "A bit more to the left."
   }
  ]
 },
 {
  "id": "meet-friend",
  "kind": "meet",
  "emoji": "📍",
  "title": "Let’s meet",
  "title_zh": "约个时间见面",
  "level": "elementary",
  "topic": "Making plans",
  "category": "social",
  "summary": "One invites a friend out with a plan card — what, which day, what time, where and exactly where to meet; the friend checks the diary, says when they’re busy, and writes the plan down. Then both check it.",
  "role_names": {
   "a": "Inviter",
   "b": "Friend"
  },
  "tutor_role": "b",
  "plans": [
   {
    "id": "film",
    "emoji": "🎬",
    "hanzi": "看电影",
    "pinyin": "kàn diànyǐng",
    "english": "see a film",
    "places": [
     "star-cinema",
     "east-cinema"
    ],
    "times": [
     "14:00",
     "15:30",
     "18:30",
     "19:00",
     "19:15",
     "19:30",
     "20:00",
     "21:00"
    ],
    "period": "evening"
   },
   {
    "id": "coffee",
    "emoji": "☕",
    "hanzi": "喝咖啡",
    "pinyin": "hē kāfēi",
    "english": "have a coffee",
    "places": [
     "corner-cafe",
     "deer-cafe"
    ],
    "times": [
     "10:00",
     "10:30",
     "11:30",
     "14:00",
     "14:30",
     "15:00",
     "15:15",
     "16:00"
    ],
    "period": "afternoon"
   },
   {
    "id": "hotpot",
    "emoji": "🍲",
    "hanzi": "吃火锅",
    "pinyin": "chī huǒguō",
    "english": "have hotpot",
    "places": [
     "wang-hotpot",
     "sichuan-hotpot"
    ],
    "times": [
     "11:00",
     "12:00",
     "17:30",
     "18:00",
     "18:30",
     "19:00",
     "19:15",
     "20:00"
    ],
    "period": "evening"
   },
   {
    "id": "park",
    "emoji": "🌳",
    "hanzi": "逛公园",
    "pinyin": "guàng gōngyuán",
    "english": "go for a walk in the park",
    "places": [
     "people-park",
     "lake-park"
    ],
    "times": [
     "09:00",
     "09:30",
     "10:00",
     "10:30",
     "11:00",
     "15:00",
     "16:00",
     "16:30"
    ],
    "period": "morning"
   },
   {
    "id": "museum",
    "emoji": "🏛",
    "hanzi": "去博物馆",
    "pinyin": "qù bówùguǎn",
    "english": "go to the museum",
    "places": [
     "city-museum",
     "science-museum"
    ],
    "times": [
     "09:30",
     "10:00",
     "10:30",
     "11:00",
     "14:00",
     "14:15",
     "15:00",
     "16:00"
    ],
    "period": "afternoon"
   },
   {
    "id": "shopping",
    "emoji": "🛍",
    "hanzi": "逛街",
    "pinyin": "guàngjiē",
    "english": "go shopping",
    "places": [
     "east-mall",
     "walk-street"
    ],
    "times": [
     "10:00",
     "10:30",
     "11:00",
     "11:30",
     "14:00",
     "14:30",
     "15:00",
     "16:00",
     "19:00"
    ],
    "period": "afternoon"
   }
  ],
  "places": [
   {
    "id": "star-cinema",
    "emoji": "🎬",
    "hanzi": "星光电影院",
    "pinyin": "Xīngguāng Diànyǐngyuàn",
    "english": "Starlight Cinema",
    "spots": [
     {
      "id": "star-door",
      "hanzi": "电影院门口",
      "pinyin": "diànyǐngyuàn ménkǒu",
      "english": "outside the cinema"
     },
     {
      "id": "star-tickets",
      "hanzi": "售票处",
      "pinyin": "shòupiàochù",
      "english": "at the ticket desk"
     },
     {
      "id": "star-metro",
      "hanzi": "地铁站A出口",
      "pinyin": "dìtiězhàn A chūkǒu",
      "english": "at Exit A of the metro station"
     }
    ]
   },
   {
    "id": "east-cinema",
    "emoji": "🎞",
    "hanzi": "东方影城",
    "pinyin": "Dōngfāng Yǐngchéng",
    "english": "Eastern Cineplex",
    "spots": [
     {
      "id": "east-cinema-door",
      "hanzi": "影城门口",
      "pinyin": "yǐngchéng ménkǒu",
      "english": "outside the cineplex"
     },
     {
      "id": "east-cinema-hall",
      "hanzi": "一楼大厅",
      "pinyin": "yī lóu dàtīng",
      "english": "in the hall on the ground floor"
     },
     {
      "id": "east-cinema-metro",
      "hanzi": "地铁站B出口",
      "pinyin": "dìtiězhàn B chūkǒu",
      "english": "at Exit B of the metro station"
     }
    ]
   },
   {
    "id": "corner-cafe",
    "emoji": "☕",
    "hanzi": "街角咖啡店",
    "pinyin": "Jiējiǎo Kāfēidiàn",
    "english": "Corner Café",
    "spots": [
     {
      "id": "corner-inside",
      "hanzi": "咖啡店里面",
      "pinyin": "kāfēidiàn lǐmiàn",
      "english": "inside the café"
     },
     {
      "id": "corner-door",
      "hanzi": "咖啡店门口",
      "pinyin": "kāfēidiàn ménkǒu",
      "english": "outside the café"
     },
     {
      "id": "corner-bus",
      "hanzi": "公交站",
      "pinyin": "gōngjiāozhàn",
      "english": "at the bus stop"
     }
    ]
   },
   {
    "id": "deer-cafe",
    "emoji": "🦌",
    "hanzi": "小鹿咖啡",
    "pinyin": "Xiǎolù Kāfēi",
    "english": "Little Deer Coffee",
    "spots": [
     {
      "id": "deer-inside",
      "hanzi": "店里面",
      "pinyin": "diàn lǐmiàn",
      "english": "inside"
     },
     {
      "id": "deer-window",
      "hanzi": "靠窗的位子",
      "pinyin": "kào chuāng de wèizi",
      "english": "at a table by the window"
     },
     {
      "id": "deer-door",
      "hanzi": "店门口",
      "pinyin": "diàn ménkǒu",
      "english": "outside the door"
     }
    ]
   },
   {
    "id": "wang-hotpot",
    "emoji": "🍲",
    "hanzi": "老王火锅",
    "pinyin": "Lǎo Wáng Huǒguō",
    "english": "Old Wang’s Hotpot",
    "spots": [
     {
      "id": "wang-door",
      "hanzi": "火锅店门口",
      "pinyin": "huǒguōdiàn ménkǒu",
      "english": "outside the hotpot place"
     },
     {
      "id": "wang-inside",
      "hanzi": "店里面",
      "pinyin": "diàn lǐmiàn",
      "english": "inside — whoever gets there first gets a table"
     },
     {
      "id": "wang-metro",
      "hanzi": "地铁站C出口",
      "pinyin": "dìtiězhàn C chūkǒu",
      "english": "at Exit C of the metro station"
     }
    ]
   },
   {
    "id": "sichuan-hotpot",
    "emoji": "🌶",
    "hanzi": "老四川火锅",
    "pinyin": "Lǎo Sìchuān Huǒguō",
    "english": "Old Sichuan Hotpot",
    "spots": [
     {
      "id": "sichuan-door",
      "hanzi": "店门口",
      "pinyin": "diàn ménkǒu",
      "english": "outside the door"
     },
     {
      "id": "sichuan-crossing",
      "hanzi": "路口",
      "pinyin": "lùkǒu",
      "english": "at the crossing"
     }
    ]
   },
   {
    "id": "people-park",
    "emoji": "🌳",
    "hanzi": "人民公园",
    "pinyin": "Rénmín Gōngyuán",
    "english": "People’s Park",
    "spots": [
     {
      "id": "people-south",
      "hanzi": "南门",
      "pinyin": "nánmén",
      "english": "at the south gate"
     },
     {
      "id": "people-north",
      "hanzi": "北门",
      "pinyin": "běimén",
      "english": "at the north gate"
     },
     {
      "id": "people-lake",
      "hanzi": "湖边",
      "pinyin": "húbiān",
      "english": "by the lake"
     }
    ]
   },
   {
    "id": "lake-park",
    "emoji": "🦆",
    "hanzi": "湖滨公园",
    "pinyin": "Húbīn Gōngyuán",
    "english": "Lakeside Park",
    "spots": [
     {
      "id": "lake-east",
      "hanzi": "东门",
      "pinyin": "dōngmén",
      "english": "at the east gate"
     },
     {
      "id": "lake-carpark",
      "hanzi": "停车场",
      "pinyin": "tíngchēchǎng",
      "english": "in the car park"
     },
     {
      "id": "lake-tree",
      "hanzi": "大树下面",
      "pinyin": "dà shù xiàmiàn",
      "english": "under the big tree"
     }
    ]
   },
   {
    "id": "city-museum",
    "emoji": "🏛",
    "hanzi": "市博物馆",
    "pinyin": "Shì Bówùguǎn",
    "english": "City Museum",
    "spots": [
     {
      "id": "museum-door",
      "hanzi": "博物馆门口",
      "pinyin": "bówùguǎn ménkǒu",
      "english": "outside the museum"
     },
     {
      "id": "museum-tickets",
      "hanzi": "售票处",
      "pinyin": "shòupiàochù",
      "english": "at the ticket desk"
     },
     {
      "id": "museum-metro",
      "hanzi": "地铁站D出口",
      "pinyin": "dìtiězhàn D chūkǒu",
      "english": "at Exit D of the metro station"
     }
    ]
   },
   {
    "id": "science-museum",
    "emoji": "🔭",
    "hanzi": "科技馆",
    "pinyin": "Kējìguǎn",
    "english": "Science Museum",
    "spots": [
     {
      "id": "science-door",
      "hanzi": "科技馆门口",
      "pinyin": "kējìguǎn ménkǒu",
      "english": "outside the science museum"
     },
     {
      "id": "science-hall",
      "hanzi": "一楼大厅",
      "pinyin": "yī lóu dàtīng",
      "english": "in the hall on the ground floor"
     }
    ]
   },
   {
    "id": "east-mall",
    "emoji": "🛍",
    "hanzi": "东方商场",
    "pinyin": "Dōngfāng Shāngchǎng",
    "english": "Eastern Mall",
    "spots": [
     {
      "id": "mall-door",
      "hanzi": "商场门口",
      "pinyin": "shāngchǎng ménkǒu",
      "english": "outside the mall"
     },
     {
      "id": "mall-cafe",
      "hanzi": "一楼咖啡店",
      "pinyin": "yī lóu kāfēidiàn",
      "english": "in the café on the ground floor"
     },
     {
      "id": "mall-metro",
      "hanzi": "地铁站A出口",
      "pinyin": "dìtiězhàn A chūkǒu",
      "english": "at Exit A of the metro station"
     }
    ]
   },
   {
    "id": "walk-street",
    "emoji": "🚶",
    "hanzi": "步行街",
    "pinyin": "Bùxíngjiē",
    "english": "the pedestrian street",
    "spots": [
     {
      "id": "street-crossing",
      "hanzi": "路口",
      "pinyin": "lùkǒu",
      "english": "at the crossing"
     },
     {
      "id": "street-clock",
      "hanzi": "大钟下面",
      "pinyin": "dà zhōng xiàmiàn",
      "english": "under the big clock"
     }
    ]
   }
  ],
  "things": [
   {
    "id": "umbrella",
    "emoji": "☂️",
    "hanzi": "伞",
    "pinyin": "sǎn",
    "english": "an umbrella",
    "why": {
     "hanzi": "天气预报说会下雨",
     "pinyin": "tiānqì yùbào shuō huì xià yǔ",
     "english": "the forecast says rain"
    }
   },
   {
    "id": "jacket",
    "emoji": "🧥",
    "hanzi": "外套",
    "pinyin": "wàitào",
    "english": "a jacket",
    "why": {
     "hanzi": "天气预报说会降温",
     "pinyin": "tiānqì yùbào shuō huì jiàngwēn",
     "english": "the forecast says it’ll get colder"
    }
   },
   {
    "id": "student-card",
    "emoji": "🎓",
    "hanzi": "学生证",
    "pinyin": "xuéshēngzhèng",
    "english": "their student card",
    "why": {
     "hanzi": "学生票便宜一半",
     "pinyin": "xuéshēng piào piányi yíbàn",
     "english": "student tickets are half price"
    },
    "plans": [
     "film",
     "museum"
    ]
   },
   {
    "id": "id-card",
    "emoji": "🪪",
    "hanzi": "身份证",
    "pinyin": "shēnfènzhèng",
    "english": "their ID card",
    "why": {
     "hanzi": "进门要看身份证",
     "pinyin": "jìn mén yào kàn shēnfènzhèng",
     "english": "they check ID at the door"
    },
    "plans": [
     "museum"
    ]
   },
   {
    "id": "water",
    "emoji": "💧",
    "hanzi": "水",
    "pinyin": "shuǐ",
    "english": "some water",
    "why": {
     "hanzi": "我们要走很多路",
     "pinyin": "wǒmen yào zǒu hěn duō lù",
     "english": "we’ll walk a lot"
    },
    "plans": [
     "park",
     "shopping",
     "museum"
    ]
   },
   {
    "id": "cash",
    "emoji": "🪙",
    "hanzi": "零钱",
    "pinyin": "língqián",
    "english": "some small change",
    "why": {
     "hanzi": "那儿只收现金",
     "pinyin": "nàr zhǐ shōu xiànjīn",
     "english": "they only take cash there"
    },
    "plans": [
     "hotpot",
     "park"
    ]
   },
   {
    "id": "power-bank",
    "emoji": "🔋",
    "hanzi": "充电宝",
    "pinyin": "chōngdiànbǎo",
    "english": "a power bank",
    "why": {
     "hanzi": "我们要玩一天",
     "pinyin": "wǒmen yào wán yì tiān",
     "english": "we’ll be out all day"
    },
    "plans": [
     "shopping",
     "park"
    ]
   }
  ],
  "busy": [
   {
    "hanzi": "上课",
    "pinyin": "shàngkè",
    "english": "class"
   },
   {
    "hanzi": "加班",
    "pinyin": "jiābān",
    "english": "working late"
   },
   {
    "hanzi": "开会",
    "pinyin": "kāihuì",
    "english": "a meeting"
   },
   {
    "hanzi": "看牙医",
    "pinyin": "kàn yáyī",
    "english": "the dentist"
   },
   {
    "hanzi": "健身",
    "pinyin": "jiànshēn",
    "english": "the gym"
   },
   {
    "hanzi": "陪妈妈",
    "pinyin": "péi māma",
    "english": "time with Mum"
   },
   {
    "hanzi": "上钢琴课",
    "pinyin": "shàng gāngqín kè",
    "english": "a piano lesson"
   },
   {
    "hanzi": "同事聚餐",
    "pinyin": "tóngshì jùcān",
    "english": "dinner with colleagues"
   },
   {
    "hanzi": "打篮球",
    "pinyin": "dǎ lánqiú",
    "english": "basketball"
   }
  ],
  "levels": [
   {
    "title": {
     "hanzi": "约朋友",
     "pinyin": "yuē péngyou",
     "english": "Make a plan"
    },
    "days": "week",
    "spot": false,
    "bring": "never",
    "clash": false,
    "patterns": [
     "plain",
     "plain",
     "two_times"
    ]
   },
   {
    "title": {
     "hanzi": "在哪儿见？",
     "pinyin": "Zài nǎr jiàn?",
     "english": "Where shall we meet?"
    },
    "days": "week",
    "spot": true,
    "bring": "never",
    "clash": true,
    "patterns": [
     "day_clash",
     "time_clash"
    ]
   },
   {
    "title": {
     "hanzi": "下个星期见",
     "pinyin": "xià gè xīngqī jiàn",
     "english": "See you next week"
    },
    "days": "relative",
    "spot": true,
    "bring": "always",
    "clash": true,
    "patterns": [
     "day_clash",
     "time_clash",
     "two_times",
     "range",
     "weekend"
    ]
   }
  ],
  "inviter_phrases": [
   {
    "hanzi": "你什么时候有空？",
    "pinyin": "Nǐ shénme shíhou yǒu kòng?",
    "english": "When are you free?"
   },
   {
    "hanzi": "我们一起去看电影吧！",
    "pinyin": "Wǒmen yìqǐ qù kàn diànyǐng ba!",
    "english": "Let’s go and see a film!"
   },
   {
    "hanzi": "星期六下午你有空吗？",
    "pinyin": "Xīngqīliù xiàwǔ nǐ yǒu kòng ma?",
    "english": "Are you free on Saturday afternoon?"
   },
   {
    "hanzi": "三点怎么样？",
    "pinyin": "Sān diǎn zěnmeyàng?",
    "english": "How about three o’clock?"
   },
   {
    "hanzi": "那天不行的话，星期天也可以。",
    "pinyin": "Nà tiān bù xíng de huà, xīngqītiān yě kěyǐ.",
    "english": "If that day doesn’t work, Sunday is fine too."
   },
   {
    "hanzi": "我们在哪儿见？",
    "pinyin": "Wǒmen zài nǎr jiàn?",
    "english": "Where shall we meet?"
   },
   {
    "hanzi": "我们在地铁站A出口见吧。",
    "pinyin": "Wǒmen zài dìtiězhàn A chūkǒu jiàn ba.",
    "english": "Let’s meet at Exit A of the metro station."
   },
   {
    "hanzi": "下午都可以。",
    "pinyin": "Xiàwǔ dōu kěyǐ.",
    "english": "Any time in the afternoon is fine."
   },
   {
    "hanzi": "记得带伞。",
    "pinyin": "Jìde dài sǎn.",
    "english": "Remember to bring an umbrella."
   },
   {
    "hanzi": "好，不见不散！",
    "pinyin": "Hǎo, bú jiàn bú sàn!",
    "english": "Great — see you there!"
   }
  ],
  "friend_phrases": [
   {
    "hanzi": "好啊！哪天？",
    "pinyin": "Hǎo a! Nǎ tiān?",
    "english": "Sure! Which day?"
   },
   {
    "hanzi": "几点？",
    "pinyin": "Jǐ diǎn?",
    "english": "What time?"
   },
   {
    "hanzi": "那天我有事。",
    "pinyin": "Nà tiān wǒ yǒu shì.",
    "english": "I’m busy that day."
   },
   {
    "hanzi": "那天我不行，星期天可以吗？",
    "pinyin": "Nà tiān wǒ bù xíng, xīngqītiān kěyǐ ma?",
    "english": "That day doesn’t work for me — is Sunday OK?"
   },
   {
    "hanzi": "三点我要上课，改到五点吧。",
    "pinyin": "Sān diǎn wǒ yào shàngkè, gǎi dào wǔ diǎn ba.",
    "english": "I have class at three — let’s make it five."
   },
   {
    "hanzi": "我们在哪儿见？",
    "pinyin": "Wǒmen zài nǎr jiàn?",
    "english": "Where shall we meet?"
   },
   {
    "hanzi": "在门口见还是在里面见？",
    "pinyin": "Zài ménkǒu jiàn háishi zài lǐmiàn jiàn?",
    "english": "Meet outside or inside?"
   },
   {
    "hanzi": "要带什么吗？",
    "pinyin": "Yào dài shénme ma?",
    "english": "Should I bring anything?"
   },
   {
    "hanzi": "你是说下个星期三吗？",
    "pinyin": "Nǐ shì shuō xià gè xīngqīsān ma?",
    "english": "You mean next Wednesday?"
   },
   {
    "hanzi": "我确认一下：星期六下午三点，电影院门口见。",
    "pinyin": "Wǒ quèrèn yíxià: xīngqīliù xiàwǔ sān diǎn, diànyǐngyuàn ménkǒu jiàn.",
    "english": "Let me check: Saturday at 3 pm, outside the cinema."
   },
   {
    "hanzi": "好的，不见不散！",
    "pinyin": "Hǎo de, bú jiàn bú sàn!",
    "english": "OK — see you there!"
   }
  ]
 }
]
"""
}
