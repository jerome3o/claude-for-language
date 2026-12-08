package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/booking-scenarios.ts — the scenarios of 📞 Book by phone (打电话预订):
 * the restaurant and the hotel, their booking forms and their calls. Do not edit by hand: change the
 * TypeScript and regenerate (android-lab/parity/gen-booking-scenarios.ts; CallActivitiesParityTest checks
 * this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */

object BookingScenarios {
    /** `BOOKING_SCENARIOS` (they join the catalogue). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }

    private val JSON = """
[
 {
  "id": "booking-restaurant",
  "kind": "booking",
  "title": "Book a table by phone",
  "title_zh": "打电话订位",
  "level": "elementary",
  "topic": "Restaurant booking",
  "summary": "One calls a restaurant to book a table, the other takes the call with the booking screen: the day, the time, how many, the name — then a phone number, seats, allergies and dishes to order ahead.",
  "role_names": {
   "a": "Caller",
   "b": "Restaurant"
  },
  "tutor_role": "b",
  "venue": "restaurant",
  "business": {
   "hanzi": "竹园饭店",
   "pinyin": "Zhúyuán Fàndiàn",
   "english": "Bamboo Garden Restaurant"
  },
  "window": 7,
  "fields": [
   {
    "id": "day",
    "type": "day",
    "label": {
     "hanzi": "日期",
     "pinyin": "rìqī",
     "english": "Date"
    },
    "say": {
     "hanzi": "想订{x}的位子",
     "pinyin": "xiǎng dìng {x} de wèizi",
     "english": "a table for {x}"
    }
   },
   {
    "id": "time",
    "type": "time",
    "label": {
     "hanzi": "时间",
     "pinyin": "shíjiān",
     "english": "Time"
    },
    "say": {
     "hanzi": "{x}",
     "pinyin": "{x}",
     "english": "at {x}"
    },
    "flex_say": {
     "hanzi": "{x}也可以",
     "pinyin": "{x} yě kěyǐ",
     "english": "{x} is fine too"
    },
    "slots": [
     "11:30",
     "12:00",
     "12:30",
     "13:00",
     "17:30",
     "18:00",
     "18:30",
     "19:00",
     "19:30",
     "20:00",
     "20:30"
    ],
    "grid": true
   },
   {
    "id": "party",
    "type": "count",
    "label": {
     "hanzi": "人数",
     "pinyin": "rénshù",
     "english": "Party size"
    },
    "say": {
     "hanzi": "一共{x}个人",
     "pinyin": "yígòng {x} gè rén",
     "english": "{x} people"
    },
    "min": 1,
    "max": 12
   },
   {
    "id": "surname",
    "type": "surname",
    "label": {
     "hanzi": "姓",
     "pinyin": "xìng",
     "english": "Surname"
    },
    "say": {
     "hanzi": "我姓{x}。",
     "pinyin": "Wǒ xìng {x}.",
     "english": "Book it under the name {x}."
    }
   },
   {
    "id": "phone",
    "type": "phone",
    "label": {
     "hanzi": "电话",
     "pinyin": "diànhuà",
     "english": "Phone"
    },
    "say": {
     "hanzi": "我的电话是{x}。",
     "pinyin": "Wǒ de diànhuà shì {x}.",
     "english": "My number is {x}."
    }
   },
   {
    "id": "seating",
    "type": "choice",
    "label": {
     "hanzi": "座位",
     "pinyin": "zuòwèi",
     "english": "Seating"
    },
    "flex_say": {
     "hanzi": "没有的话，{x}也行",
     "pinyin": "méiyǒu de huà, {x} yě xíng",
     "english": "if not, {x} is fine too"
    },
    "stock": true,
    "options": [
     {
      "id": "hall",
      "hanzi": "大厅",
      "pinyin": "dàtīng",
      "english": "main hall",
      "say": {
       "hanzi": "坐大厅就行",
       "pinyin": "zuò dàtīng jiù xíng",
       "english": "the main hall is fine"
      }
     },
     {
      "id": "window",
      "hanzi": "靠窗",
      "pinyin": "kào chuāng",
      "english": "by the window",
      "say": {
       "hanzi": "想要靠窗的位子",
       "pinyin": "xiǎng yào kào chuāng de wèizi",
       "english": "a table by the window"
      }
     },
     {
      "id": "room",
      "hanzi": "包间",
      "pinyin": "bāojiān",
      "english": "private room",
      "say": {
       "hanzi": "想要一个包间",
       "pinyin": "xiǎng yào yí gè bāojiān",
       "english": "a private room"
      },
      "note": {
       "hanzi": "最低消费八百块",
       "pinyin": "zuìdī xiāofèi bābǎi kuài",
       "english": "minimum spend ¥800"
      }
     }
    ]
   },
   {
    "id": "diet",
    "type": "multi",
    "label": {
     "hanzi": "忌口",
     "pinyin": "jìkǒu",
     "english": "Dietary needs"
    },
    "options": [
     {
      "id": "veg",
      "hanzi": "吃素",
      "pinyin": "chīsù",
      "english": "vegetarian",
      "say": {
       "hanzi": "有一个人吃素",
       "pinyin": "yǒu yí gè rén chīsù",
       "english": "one of us is vegetarian"
      }
     },
     {
      "id": "peanut",
      "hanzi": "花生过敏",
      "pinyin": "huāshēng guòmǐn",
      "english": "peanut allergy",
      "say": {
       "hanzi": "有一个人对花生过敏",
       "pinyin": "yǒu yí gè rén duì huāshēng guòmǐn",
       "english": "one of us is allergic to peanuts"
      }
     },
     {
      "id": "spicy",
      "hanzi": "不吃辣",
      "pinyin": "bù chī là",
      "english": "no spicy food",
      "say": {
       "hanzi": "我们都不吃辣",
       "pinyin": "wǒmen dōu bù chī là",
       "english": "none of us eats spicy food"
      }
     },
     {
      "id": "seafood",
      "hanzi": "海鲜过敏",
      "pinyin": "hǎixiān guòmǐn",
      "english": "seafood allergy",
      "say": {
       "hanzi": "有一个人对海鲜过敏",
       "pinyin": "yǒu yí gè rén duì hǎixiān guòmǐn",
       "english": "one of us is allergic to seafood"
      }
     },
     {
      "id": "beef",
      "hanzi": "不吃牛肉",
      "pinyin": "bù chī niúròu",
      "english": "no beef",
      "say": {
       "hanzi": "有一个人不吃牛肉",
       "pinyin": "yǒu yí gè rén bù chī niúròu",
       "english": "one of us doesn’t eat beef"
      }
     }
    ]
   },
   {
    "id": "preorder",
    "type": "multi",
    "label": {
     "hanzi": "提前点菜",
     "pinyin": "tíqián diǎn cài",
     "english": "Dishes ordered ahead"
    },
    "options": [
     {
      "id": "duck",
      "hanzi": "北京烤鸭",
      "pinyin": "Běijīng kǎoyā",
      "english": "Peking duck",
      "say": {
       "hanzi": "提前订一只烤鸭",
       "pinyin": "tíqián dìng yì zhī kǎoyā",
       "english": "order a Peking duck ahead"
      },
      "note": {
       "hanzi": "要提前一天订",
       "pinyin": "yào tíqián yì tiān dìng",
       "english": "order a day ahead"
      }
     },
     {
      "id": "chicken",
      "hanzi": "叫花鸡",
      "pinyin": "jiàohuājī",
      "english": "beggar’s chicken",
      "say": {
       "hanzi": "提前订一只叫花鸡",
       "pinyin": "tíqián dìng yì zhī jiàohuājī",
       "english": "order a beggar’s chicken ahead"
      },
      "note": {
       "hanzi": "要提前一天订",
       "pinyin": "yào tíqián yì tiān dìng",
       "english": "order a day ahead"
      }
     },
     {
      "id": "soup",
      "hanzi": "佛跳墙",
      "pinyin": "fótiàoqiáng",
      "english": "Buddha-jumps-over-the-wall soup",
      "say": {
       "hanzi": "提前订一份佛跳墙",
       "pinyin": "tíqián dìng yí fèn fótiàoqiáng",
       "english": "order the Buddha-jumps-over-the-wall soup ahead"
      },
      "note": {
       "hanzi": "要提前一天订",
       "pinyin": "yào tíqián yì tiān dìng",
       "english": "order a day ahead"
      }
     }
    ]
   },
   {
    "id": "extras",
    "type": "multi",
    "label": {
     "hanzi": "特别要求",
     "pinyin": "tèbié yāoqiú",
     "english": "Special requests"
    },
    "options": [
     {
      "id": "cake",
      "hanzi": "生日蛋糕",
      "pinyin": "shēngrì dàngāo",
      "english": "birthday cake",
      "say": {
       "hanzi": "帮我们准备一个生日蛋糕",
       "pinyin": "bāng wǒmen zhǔnbèi yí gè shēngrì dàngāo",
       "english": "have a birthday cake ready for us"
      }
     },
     {
      "id": "highchair",
      "hanzi": "儿童椅",
      "pinyin": "értóngyǐ",
      "english": "high chair",
      "say": {
       "hanzi": "要一把儿童椅，我们带宝宝来",
       "pinyin": "yào yì bǎ értóngyǐ, wǒmen dài bǎobao lái",
       "english": "a high chair — we’re bringing a baby"
      }
     },
     {
      "id": "parking",
      "hanzi": "停车位",
      "pinyin": "tíngchēwèi",
      "english": "parking space",
      "say": {
       "hanzi": "留一个停车位",
       "pinyin": "liú yí gè tíngchēwèi",
       "english": "keep a parking space for us"
      }
     }
    ]
   }
  ],
  "calls": [
   {
    "title": "A simple booking",
    "title_zh": "简单订位",
    "ask": [
     "day",
     "time",
     "party",
     "surname"
    ],
    "days": [
     2,
     6
    ],
    "count": [
     2,
     4
    ],
    "times": [
     "18:00",
     "18:30",
     "19:00",
     "19:30"
    ]
   },
   {
    "title": "Dinner with friends",
    "title_zh": "和朋友聚餐",
    "ask": [
     "day",
     "time",
     "party",
     "surname",
     "phone",
     "seating",
     "diet"
    ],
    "days": [
     1,
     6
    ],
    "count": [
     4,
     6
    ],
    "times": [
     "18:00",
     "18:30",
     "19:00",
     "19:30"
    ],
    "pick": {
     "seating": [
      "window",
      "hall"
     ],
     "diet": [
      "veg",
      "peanut",
      "spicy",
      "beef"
     ]
    },
    "multi": {
     "diet": [
      1,
      2
     ]
    },
    "flex": [
     "time",
     "seating"
    ],
    "full": [
     "time"
    ],
    "spell": true
   },
   {
    "title": "A birthday meal",
    "title_zh": "生日聚餐",
    "ask": [
     "day",
     "time",
     "party",
     "surname",
     "phone",
     "seating",
     "diet",
     "preorder",
     "extras"
    ],
    "days": [
     2,
     6
    ],
    "count": [
     6,
     10
    ],
    "times": [
     "12:00",
     "12:30",
     "18:00",
     "18:30",
     "19:00"
    ],
    "pick": {
     "seating": [
      "room",
      "window"
     ]
    },
    "multi": {
     "diet": [
      1,
      2
     ],
     "preorder": [
      1,
      2
     ],
     "extras": [
      1,
      2
     ]
    },
    "flex": [
     "time",
     "seating"
    ],
    "full": [
     "time",
     "seating"
    ],
    "spell": true
   }
  ],
  "staff_phrases": [
   {
    "hanzi": "您好，竹园饭店。",
    "pinyin": "Nín hǎo, Zhúyuán Fàndiàn.",
    "english": "Hello, Bamboo Garden Restaurant."
   },
   {
    "hanzi": "请问您要订哪天？",
    "pinyin": "Qǐngwèn nín yào dìng nǎ tiān?",
    "english": "Which day would you like to book?"
   },
   {
    "hanzi": "请问几位？",
    "pinyin": "Qǐngwèn jǐ wèi?",
    "english": "How many people?"
   },
   {
    "hanzi": "您想几点来？",
    "pinyin": "Nín xiǎng jǐ diǎn lái?",
    "english": "What time would you like to come?"
   },
   {
    "hanzi": "七点没有位子了，七点半可以吗？",
    "pinyin": "Qī diǎn méiyǒu wèizi le, qī diǎn bàn kěyǐ ma?",
    "english": "There are no tables at seven — is half past seven OK?"
   },
   {
    "hanzi": "您贵姓？",
    "pinyin": "Nín guìxìng?",
    "english": "May I have your surname?"
   },
   {
    "hanzi": "是哪个字？",
    "pinyin": "Shì nǎge zì?",
    "english": "Which character is it?"
   },
   {
    "hanzi": "请留一个电话号码。",
    "pinyin": "Qǐng liú yí gè diànhuà hàomǎ.",
    "english": "Please leave a phone number."
   },
   {
    "hanzi": "您想坐大厅还是包间？",
    "pinyin": "Nín xiǎng zuò dàtīng háishi bāojiān?",
    "english": "The main hall or a private room?"
   },
   {
    "hanzi": "包间最低消费八百块。",
    "pinyin": "Bāojiān zuìdī xiāofèi bābǎi kuài.",
    "english": "The private room has a minimum spend of ¥800."
   },
   {
    "hanzi": "有没有什么忌口？",
    "pinyin": "Yǒu méiyǒu shénme jìkǒu?",
    "english": "Anything you don’t eat?"
   },
   {
    "hanzi": "有人过敏吗？",
    "pinyin": "Yǒu rén guòmǐn ma?",
    "english": "Is anyone allergic to anything?"
   },
   {
    "hanzi": "烤鸭要提前一天订。",
    "pinyin": "Kǎoyā yào tíqián yì tiān dìng.",
    "english": "Peking duck has to be ordered a day ahead."
   },
   {
    "hanzi": "还有别的要求吗？",
    "pinyin": "Hái yǒu bié de yāoqiú ma?",
    "english": "Anything else?"
   },
   {
    "hanzi": "我跟您确认一下。",
    "pinyin": "Wǒ gēn nín quèrèn yíxià.",
    "english": "Let me read that back to you."
   },
   {
    "hanzi": "好的，给您订好了。",
    "pinyin": "Hǎo de, gěi nín dìng hǎo le.",
    "english": "Done — you’re booked."
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "喂，你好，我想订一个位子。",
    "pinyin": "Wéi, nǐ hǎo, wǒ xiǎng dìng yí gè wèizi.",
    "english": "Hello, I’d like to book a table."
   },
   {
    "hanzi": "有靠窗的位子吗？",
    "pinyin": "Yǒu kào chuāng de wèizi ma?",
    "english": "Is there a table by the window?"
   },
   {
    "hanzi": "七点半也可以。",
    "pinyin": "Qī diǎn bàn yě kěyǐ.",
    "english": "Half past seven is fine too."
   },
   {
    "hanzi": "我姓张，弓长张。",
    "pinyin": "Wǒ xìng Zhāng, gōng cháng Zhāng.",
    "english": "My surname is Zhang — 弓 + 长."
   },
   {
    "hanzi": "可以提前订一只烤鸭吗？",
    "pinyin": "Kěyǐ tíqián dìng yì zhī kǎoyā ma?",
    "english": "Can I order a Peking duck ahead?"
   },
   {
    "hanzi": "麻烦你再说一遍。",
    "pinyin": "Máfan nǐ zài shuō yí biàn.",
    "english": "Could you say that again, please?"
   },
   {
    "hanzi": "好的，谢谢，再见！",
    "pinyin": "Hǎo de, xièxie, zàijiàn!",
    "english": "Great, thanks, bye!"
   }
  ]
 },
 {
  "id": "booking-hotel",
  "kind": "booking",
  "title": "Book a hotel room by phone",
  "title_zh": "打电话订房",
  "level": "intermediate",
  "topic": "Hotel booking",
  "summary": "One calls a hotel to book a room, the other is the front desk with the room calendar: check-in, check-out, which room, how many, breakfast, when you arrive, the name and number.",
  "role_names": {
   "a": "Guest",
   "b": "Front desk"
  },
  "tutor_role": "b",
  "venue": "hotel",
  "business": {
   "hanzi": "江边酒店",
   "pinyin": "Jiāngbiān Jiǔdiàn",
   "english": "Riverside Hotel"
  },
  "window": 14,
  "fields": [
   {
    "id": "checkin",
    "type": "day",
    "label": {
     "hanzi": "入住",
     "pinyin": "rùzhù",
     "english": "Check-in"
    },
    "say": {
     "hanzi": "{x}入住",
     "pinyin": "{x} rùzhù",
     "english": "checking in {x}"
    }
   },
   {
    "id": "checkout",
    "type": "checkout",
    "label": {
     "hanzi": "退房",
     "pinyin": "tuìfáng",
     "english": "Check-out"
    },
    "say": {
     "hanzi": "{x}退房",
     "pinyin": "{x} tuìfáng",
     "english": "checking out {x}"
    },
    "alt_say": {
     "hanzi": "住{x}",
     "pinyin": "zhù {x}",
     "english": "staying {x}"
    }
   },
   {
    "id": "room",
    "type": "choice",
    "label": {
     "hanzi": "房型",
     "pinyin": "fángxíng",
     "english": "Room type"
    },
    "flex_say": {
     "hanzi": "没有的话，{x}也行",
     "pinyin": "méiyǒu de huà, {x} yě xíng",
     "english": "if not, {x} is fine too"
    },
    "stock": true,
    "options": [
     {
      "id": "king",
      "hanzi": "大床房",
      "pinyin": "dàchuángfáng",
      "english": "double room",
      "say": {
       "hanzi": "要一间大床房",
       "pinyin": "yào yì jiān dàchuángfáng",
       "english": "a double room (one big bed)"
      },
      "note": {
       "hanzi": "一晚四百二",
       "pinyin": "yì wǎn sìbǎi'èr",
       "english": "¥420 a night"
      }
     },
     {
      "id": "twin",
      "hanzi": "双床房",
      "pinyin": "shuāngchuángfáng",
      "english": "twin room",
      "say": {
       "hanzi": "要一间双床房",
       "pinyin": "yào yì jiān shuāngchuángfáng",
       "english": "a twin room (two beds)"
      },
      "note": {
       "hanzi": "一晚三百八",
       "pinyin": "yì wǎn sānbǎi bā",
       "english": "¥380 a night"
      }
     },
     {
      "id": "family",
      "hanzi": "家庭房",
      "pinyin": "jiātíngfáng",
      "english": "family room",
      "say": {
       "hanzi": "要一间家庭房",
       "pinyin": "yào yì jiān jiātíngfáng",
       "english": "a family room"
      },
      "note": {
       "hanzi": "一晚六百八",
       "pinyin": "yì wǎn liùbǎi bā",
       "english": "¥680 a night"
      }
     }
    ]
   },
   {
    "id": "guests",
    "type": "count",
    "label": {
     "hanzi": "人数",
     "pinyin": "rénshù",
     "english": "Guests"
    },
    "say": {
     "hanzi": "{x}个人住",
     "pinyin": "{x} gè rén zhù",
     "english": "{x} people staying"
    },
    "min": 1,
    "max": 6
   },
   {
    "id": "breakfast",
    "type": "choice",
    "label": {
     "hanzi": "早餐",
     "pinyin": "zǎocān",
     "english": "Breakfast"
    },
    "options": [
     {
      "id": "yes",
      "hanzi": "含早餐",
      "pinyin": "hán zǎocān",
      "english": "with breakfast",
      "say": {
       "hanzi": "要含早餐的",
       "pinyin": "yào hán zǎocān de",
       "english": "with breakfast"
      },
      "note": {
       "hanzi": "每位五十八块",
       "pinyin": "měi wèi wǔshíbā kuài",
       "english": "¥58 per person"
      }
     },
     {
      "id": "no",
      "hanzi": "不含早餐",
      "pinyin": "bù hán zǎocān",
      "english": "no breakfast",
      "say": {
       "hanzi": "不要早餐",
       "pinyin": "bú yào zǎocān",
       "english": "no breakfast"
      }
     }
    ]
   },
   {
    "id": "arrival",
    "type": "time",
    "label": {
     "hanzi": "到达时间",
     "pinyin": "dàodá shíjiān",
     "english": "Arrival time"
    },
    "say": {
     "hanzi": "大概{x}到",
     "pinyin": "dàgài {x} dào",
     "english": "arriving around {x}"
    },
    "slots": [
     "14:00",
     "15:00",
     "16:00",
     "17:00",
     "18:00",
     "19:00",
     "20:00",
     "21:00",
     "22:00",
     "23:00"
    ]
   },
   {
    "id": "surname",
    "type": "surname",
    "label": {
     "hanzi": "姓",
     "pinyin": "xìng",
     "english": "Surname"
    },
    "say": {
     "hanzi": "我姓{x}。",
     "pinyin": "Wǒ xìng {x}.",
     "english": "Book it under the name {x}."
    }
   },
   {
    "id": "phone",
    "type": "phone",
    "label": {
     "hanzi": "电话",
     "pinyin": "diànhuà",
     "english": "Phone"
    },
    "say": {
     "hanzi": "我的电话是{x}。",
     "pinyin": "Wǒ de diànhuà shì {x}.",
     "english": "My number is {x}."
    }
   },
   {
    "id": "extras",
    "type": "multi",
    "label": {
     "hanzi": "特别要求",
     "pinyin": "tèbié yāoqiú",
     "english": "Special requests"
    },
    "options": [
     {
      "id": "nosmoke",
      "hanzi": "无烟房",
      "pinyin": "wúyānfáng",
      "english": "non-smoking room",
      "say": {
       "hanzi": "要无烟房",
       "pinyin": "yào wúyānfáng",
       "english": "a non-smoking room"
      }
     },
     {
      "id": "high",
      "hanzi": "高楼层",
      "pinyin": "gāo lóucéng",
      "english": "high floor",
      "say": {
       "hanzi": "想住高一点的楼层",
       "pinyin": "xiǎng zhù gāo yìdiǎn de lóucéng",
       "english": "a room on a higher floor"
      }
     },
     {
      "id": "bed",
      "hanzi": "加床",
      "pinyin": "jiā chuáng",
      "english": "extra bed",
      "say": {
       "hanzi": "要加一张床",
       "pinyin": "yào jiā yì zhāng chuáng",
       "english": "an extra bed"
      },
      "note": {
       "hanzi": "加床一百块",
       "pinyin": "jiā chuáng yìbǎi kuài",
       "english": "extra bed ¥100"
      }
     },
     {
      "id": "pickup",
      "hanzi": "接机",
      "pinyin": "jiējī",
      "english": "airport pick-up",
      "say": {
       "hanzi": "需要接机",
       "pinyin": "xūyào jiējī",
       "english": "an airport pick-up"
      },
      "note": {
       "hanzi": "接机两百块",
       "pinyin": "jiējī liǎngbǎi kuài",
       "english": "airport pick-up ¥200"
      }
     }
    ]
   }
  ],
  "calls": [
   {
    "title": "A night or two",
    "title_zh": "订一间房",
    "ask": [
     "checkin",
     "checkout",
     "room",
     "surname"
    ],
    "days": [
     1,
     7
    ],
    "nights": [
     1,
     2
    ]
   },
   {
    "title": "A weekend away",
    "title_zh": "周末出游",
    "ask": [
     "checkin",
     "checkout",
     "room",
     "guests",
     "breakfast",
     "surname",
     "phone"
    ],
    "days": [
     1,
     8
    ],
    "nights": [
     2,
     3
    ],
    "count": [
     2,
     2
    ],
    "pick": {
     "room": [
      "king",
      "twin"
     ]
    },
    "flex": [
     "room"
    ],
    "full": [
     "room"
    ],
    "spell": true
   },
   {
    "title": "A family holiday",
    "title_zh": "全家旅行",
    "ask": [
     "checkin",
     "checkout",
     "room",
     "guests",
     "breakfast",
     "arrival",
     "surname",
     "phone",
     "extras"
    ],
    "days": [
     1,
     8
    ],
    "nights": [
     3,
     5
    ],
    "count": [
     3,
     4
    ],
    "times": [
     "19:00",
     "20:00",
     "21:00",
     "22:00",
     "23:00"
    ],
    "pick": {
     "room": [
      "family",
      "king"
     ]
    },
    "multi": {
     "extras": [
      1,
      2
     ]
    },
    "flex": [
     "room"
    ],
    "full": [
     "room"
    ],
    "spell": true,
    "checkout_date": true
   }
  ],
  "staff_phrases": [
   {
    "hanzi": "您好，江边酒店。",
    "pinyin": "Nín hǎo, Jiāngbiān Jiǔdiàn.",
    "english": "Hello, Riverside Hotel."
   },
   {
    "hanzi": "请问您哪天入住？",
    "pinyin": "Qǐngwèn nín nǎ tiān rùzhù?",
    "english": "Which day are you checking in?"
   },
   {
    "hanzi": "住几晚？",
    "pinyin": "Zhù jǐ wǎn?",
    "english": "How many nights?"
   },
   {
    "hanzi": "您要大床房还是双床房？",
    "pinyin": "Nín yào dàchuángfáng háishi shuāngchuángfáng?",
    "english": "A double room or a twin room?"
   },
   {
    "hanzi": "那天大床房已经订满了。",
    "pinyin": "Nà tiān dàchuángfáng yǐjīng dìng mǎn le.",
    "english": "The double rooms are fully booked that day."
   },
   {
    "hanzi": "几位入住？",
    "pinyin": "Jǐ wèi rùzhù?",
    "english": "How many guests?"
   },
   {
    "hanzi": "要含早餐吗？早餐每位五十八块。",
    "pinyin": "Yào hán zǎocān ma? Zǎocān měi wèi wǔshíbā kuài.",
    "english": "With breakfast? It’s ¥58 per person."
   },
   {
    "hanzi": "您大概几点到？",
    "pinyin": "Nín dàgài jǐ diǎn dào?",
    "english": "Roughly what time will you arrive?"
   },
   {
    "hanzi": "入住时间是下午两点以后。",
    "pinyin": "Rùzhù shíjiān shì xiàwǔ liǎng diǎn yǐhòu.",
    "english": "Check-in is from 2 pm."
   },
   {
    "hanzi": "退房时间是中午十二点。",
    "pinyin": "Tuìfáng shíjiān shì zhōngwǔ shí'èr diǎn.",
    "english": "Check-out is at noon."
   },
   {
    "hanzi": "您贵姓？是哪个字？",
    "pinyin": "Nín guìxìng? Shì nǎge zì?",
    "english": "Your surname? Which character?"
   },
   {
    "hanzi": "请留一个电话号码。",
    "pinyin": "Qǐng liú yí gè diànhuà hàomǎ.",
    "english": "Please leave a phone number."
   },
   {
    "hanzi": "还有别的要求吗？",
    "pinyin": "Hái yǒu bié de yāoqiú ma?",
    "english": "Anything else?"
   },
   {
    "hanzi": "我跟您确认一下。",
    "pinyin": "Wǒ gēn nín quèrèn yíxià.",
    "english": "Let me read that back to you."
   },
   {
    "hanzi": "好的，给您订好了。",
    "pinyin": "Hǎo de, gěi nín dìng hǎo le.",
    "english": "Done — you’re booked."
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "喂，你好，我想订一间房。",
    "pinyin": "Wéi, nǐ hǎo, wǒ xiǎng dìng yì jiān fáng.",
    "english": "Hello, I’d like to book a room."
   },
   {
    "hanzi": "我想住三个晚上。",
    "pinyin": "Wǒ xiǎng zhù sān gè wǎnshang.",
    "english": "I’d like to stay three nights."
   },
   {
    "hanzi": "有没有大床房？",
    "pinyin": "Yǒu méiyǒu dàchuángfáng?",
    "english": "Do you have a double room?"
   },
   {
    "hanzi": "含早餐吗？",
    "pinyin": "Hán zǎocān ma?",
    "english": "Is breakfast included?"
   },
   {
    "hanzi": "我大概晚上十点到。",
    "pinyin": "Wǒ dàgài wǎnshang shí diǎn dào.",
    "english": "I’ll arrive around 10 pm."
   },
   {
    "hanzi": "麻烦你再说一遍。",
    "pinyin": "Máfan nǐ zài shuō yí biàn.",
    "english": "Could you say that again, please?"
   },
   {
    "hanzi": "好的，谢谢，再见！",
    "pinyin": "Hǎo de, xièxie, zàijiàn!",
    "english": "Great, thanks, bye!"
   }
  ]
 }
]
"""
}
