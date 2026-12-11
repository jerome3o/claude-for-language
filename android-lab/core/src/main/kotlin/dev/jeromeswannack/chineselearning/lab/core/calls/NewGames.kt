package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/showme-packs.ts + twenty-packs.ts — the content of 👉 Show me (指一指) and
 * ❓ Twenty questions (猜猜我是谁). Do not edit by hand: change the TypeScript and regenerate
 * (android-lab/parity/gen-new-games.ts; CallActivitiesParityTest checks this is exactly the TS data). Kept as the
 * JSON the TS writes, read once.
 */

object NewGames {
    /** `SHOWME_PACKS` then `TWENTY_PACKS` (they join the catalogue in that order). */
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
 }
]
"""
}
