package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/errand-scenarios.ts — the errands (🚕 打滴滴 · 🏨 酒店入住 / 退房):
 * the Didi and the hotel, their data and their tasks. Do not edit by hand: change the
 * TypeScript and regenerate (android-lab/parity/gen-errand-scenarios.ts; CallActivitiesParityTest checks
 * this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */

object ErrandScenarios {
    /** `ERRAND_SCENARIOS` (they join the catalogue). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }

    private val JSON = """
[
 {
  "id": "errand-didi",
  "kind": "errand",
  "title": "Call a Didi",
  "title_zh": "打滴滴",
  "level": "elementary",
  "topic": "Taking a ride-hailing car",
  "summary": "One waits for a Didi with a task card in English, the other is the driver with the order, the car and a map — where to meet, the last four digits, the plate and the colour.",
  "role_names": {
   "a": "Passenger",
   "b": "Driver"
  },
  "tutor_role": "b",
  "venue": "didi",
  "business": {
   "hanzi": "滴滴打车",
   "pinyin": "Dīdī dǎchē",
   "english": "Didi"
  },
  "card_title": {
   "hanzi": "你叫了一辆滴滴，司机打电话来了",
   "pinyin": "Nǐ jiào le yí liàng Dīdī, sījī dǎ diànhuà lái le",
   "english": "You booked a Didi — the driver is calling you"
  },
  "console_title": {
   "hanzi": "滴滴车主 · 接单中",
   "pinyin": "Dīdī chēzhǔ · jiēdān zhōng",
   "english": "Didi driver · on a job"
  },
  "badges": {
   "a": "You’re the passenger",
   "b": "You’re the driver"
  },
  "tasks": [
   {
    "title": "The driver is here",
    "title_zh": "司机到了",
    "mode": "arrived"
   },
   {
    "title": "The driver can’t find you",
    "title_zh": "找不到人",
    "mode": "wrong_pin"
   },
   {
    "title": "No stopping here",
    "title_zh": "这儿不能停车",
    "mode": "no_stop"
   }
  ],
  "staff_phrases": [
   {
    "hanzi": "喂，您好，我是滴滴司机。",
    "pinyin": "Wéi, nín hǎo, wǒ shì Dīdī sījī.",
    "english": "Hello, I’m your Didi driver."
   },
   {
    "hanzi": "您手机尾号是多少？",
    "pinyin": "Nín shǒujī wěihào shì duōshao?",
    "english": "What are the last four digits of your phone?"
   },
   {
    "hanzi": "您在哪个门？",
    "pinyin": "Nín zài nǎge mén?",
    "english": "Which gate are you at?"
   },
   {
    "hanzi": "我到了，在北门门口。",
    "pinyin": "Wǒ dào le, zài běi mén ménkǒu.",
    "english": "I’m here, outside the north gate."
   },
   {
    "hanzi": "我没看到您。",
    "pinyin": "Wǒ méi kàndào nín.",
    "english": "I can’t see you."
   },
   {
    "hanzi": "这儿不能停车，您能走到东门吗？",
    "pinyin": "Zhèr bù néng tíngchē, nín néng zǒu dào dōng mén ma?",
    "english": "I can’t stop here — can you walk to the east gate?"
   },
   {
    "hanzi": "我的车是白色的，车牌号是沪A·D7352。",
    "pinyin": "Wǒ de chē shì báisè de, chēpáihào shì Hù A D qī sān wǔ èr.",
    "english": "My car is white, the plate is 沪A·D7352."
   },
   {
    "hanzi": "我大概三分钟到。",
    "pinyin": "Wǒ dàgài sān fēnzhōng dào.",
    "english": "I’ll be there in about three minutes."
   },
   {
    "hanzi": "几个人？有行李吗？",
    "pinyin": "Jǐ gè rén? Yǒu xíngli ma?",
    "english": "How many of you? Any luggage?"
   },
   {
    "hanzi": "去哪儿？",
    "pinyin": "Qù nǎr?",
    "english": "Where to?"
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "喂，你好，我在人民公园北门。",
    "pinyin": "Wéi, nǐ hǎo, wǒ zài Rénmín Gōngyuán běi mén.",
    "english": "Hello, I’m at the north gate of People’s Park."
   },
   {
    "hanzi": "我手机尾号是二九四六。",
    "pinyin": "Wǒ shǒujī wěihào shì èr jiǔ sì liù.",
    "english": "The last four digits of my phone are 2946."
   },
   {
    "hanzi": "你在哪儿？我没看到你的车。",
    "pinyin": "Nǐ zài nǎr? Wǒ méi kàndào nǐ de chē.",
    "english": "Where are you? I can’t see your car."
   },
   {
    "hanzi": "你的车牌号是多少？",
    "pinyin": "Nǐ de chēpáihào shì duōshao?",
    "english": "What’s your number plate?"
   },
   {
    "hanzi": "什么颜色的车？",
    "pinyin": "Shénme yánsè de chē?",
    "english": "What colour is the car?"
   },
   {
    "hanzi": "你还有多久到？",
    "pinyin": "Nǐ hái yǒu duōjiǔ dào?",
    "english": "How long until you get here?"
   },
   {
    "hanzi": "好的，我马上过去。",
    "pinyin": "Hǎo de, wǒ mǎshàng guòqù.",
    "english": "OK, I’ll come right over."
   },
   {
    "hanzi": "能再说一遍吗？",
    "pinyin": "Néng zài shuō yí biàn ma?",
    "english": "Could you say that again?"
   }
  ],
  "pickups": [
   {
    "id": "park",
    "name": {
     "hanzi": "人民公园",
     "pinyin": "Rénmín Gōngyuán",
     "english": "People’s Park"
    },
    "spots": [
     {
      "id": "north",
      "name": {
       "hanzi": "北门",
       "pinyin": "běi mén",
       "english": "the north gate"
      },
      "near": {
       "hanzi": "地铁站A口旁边",
       "pinyin": "dìtiězhàn A kǒu pángbiān",
       "english": "next to subway exit A"
      },
      "x": 50,
      "y": 8,
      "stop": true
     },
     {
      "id": "east",
      "name": {
       "hanzi": "东门",
       "pinyin": "dōng mén",
       "english": "the east gate"
      },
      "near": {
       "hanzi": "便利店门口",
       "pinyin": "biànlìdiàn ménkǒu",
       "english": "outside the convenience store"
      },
      "x": 92,
      "y": 50,
      "stop": true
     },
     {
      "id": "south",
      "name": {
       "hanzi": "南门",
       "pinyin": "nán mén",
       "english": "the south gate"
      },
      "near": {
       "hanzi": "公交车站旁边",
       "pinyin": "gōngjiāochē zhàn pángbiān",
       "english": "next to the bus stop"
      },
      "x": 50,
      "y": 92,
      "stop": false,
      "why": {
       "hanzi": "那儿是公交车站",
       "pinyin": "nàr shì gōngjiāochē zhàn",
       "english": "it’s a bus stop"
      }
     },
     {
      "id": "west",
      "name": {
       "hanzi": "西门",
       "pinyin": "xī mén",
       "english": "the west gate"
      },
      "near": {
       "hanzi": "银行对面",
       "pinyin": "yínháng duìmiàn",
       "english": "opposite the bank"
      },
      "x": 8,
      "y": 50,
      "stop": true
     }
    ]
   },
   {
    "id": "museum",
    "name": {
     "hanzi": "科技馆",
     "pinyin": "Kējìguǎn",
     "english": "the Science Museum"
    },
    "spots": [
     {
      "id": "back",
      "name": {
       "hanzi": "后门",
       "pinyin": "hòu mén",
       "english": "the back entrance"
      },
      "near": {
       "hanzi": "停车场入口旁边",
       "pinyin": "tíngchēchǎng rùkǒu pángbiān",
       "english": "next to the car park entrance"
      },
      "x": 50,
      "y": 8,
      "stop": true
     },
     {
      "id": "side",
      "name": {
       "hanzi": "侧门",
       "pinyin": "cè mén",
       "english": "the side entrance"
      },
      "near": {
       "hanzi": "咖啡馆门口",
       "pinyin": "kāfēiguǎn ménkǒu",
       "english": "outside the café"
      },
      "x": 92,
      "y": 40,
      "stop": true
     },
     {
      "id": "front",
      "name": {
       "hanzi": "正门",
       "pinyin": "zhèng mén",
       "english": "the main entrance"
      },
      "near": {
       "hanzi": "广场前面",
       "pinyin": "guǎngchǎng qiánmiàn",
       "english": "in front of the square"
      },
      "x": 50,
      "y": 92,
      "stop": false,
      "why": {
       "hanzi": "门口是步行街",
       "pinyin": "ménkǒu shì bùxíngjiē",
       "english": "it’s a pedestrian street"
      }
     },
     {
      "id": "corner",
      "name": {
       "hanzi": "西南角",
       "pinyin": "xīnán jiǎo",
       "english": "the south-west corner"
      },
      "near": {
       "hanzi": "红绿灯旁边",
       "pinyin": "hónglǜdēng pángbiān",
       "english": "by the traffic lights"
      },
      "x": 8,
      "y": 86,
      "stop": true
     }
    ]
   },
   {
    "id": "plaza",
    "name": {
     "hanzi": "阳光广场",
     "pinyin": "Yángguāng Guǎngchǎng",
     "english": "Sunshine Plaza"
    },
    "spots": [
     {
      "id": "gate1",
      "name": {
       "hanzi": "一号门",
       "pinyin": "yī hào mén",
       "english": "Gate 1"
      },
      "near": {
       "hanzi": "电影院旁边",
       "pinyin": "diànyǐngyuàn pángbiān",
       "english": "next to the cinema"
      },
      "x": 20,
      "y": 8,
      "stop": true
     },
     {
      "id": "gate2",
      "name": {
       "hanzi": "二号门",
       "pinyin": "èr hào mén",
       "english": "Gate 2"
      },
      "near": {
       "hanzi": "地铁站出口旁边",
       "pinyin": "dìtiězhàn chūkǒu pángbiān",
       "english": "next to the subway exit"
      },
      "x": 80,
      "y": 8,
      "stop": false,
      "why": {
       "hanzi": "门口是公交车道",
       "pinyin": "ménkǒu shì gōngjiāo chēdào",
       "english": "there’s a bus lane outside"
      }
     },
     {
      "id": "gate3",
      "name": {
       "hanzi": "三号门",
       "pinyin": "sān hào mén",
       "english": "Gate 3"
      },
      "near": {
       "hanzi": "超市门口",
       "pinyin": "chāoshì ménkǒu",
       "english": "outside the supermarket"
      },
      "x": 92,
      "y": 70,
      "stop": true
     },
     {
      "id": "garage",
      "name": {
       "hanzi": "地下停车场出口",
       "pinyin": "dìxià tíngchēchǎng chūkǒu",
       "english": "the underground car park exit"
      },
      "near": {
       "hanzi": "洗车店旁边",
       "pinyin": "xǐchēdiàn pángbiān",
       "english": "next to the car wash"
      },
      "x": 30,
      "y": 92,
      "stop": true
     }
    ]
   },
   {
    "id": "library",
    "name": {
     "hanzi": "市图书馆",
     "pinyin": "Shì Túshūguǎn",
     "english": "the City Library"
    },
    "spots": [
     {
      "id": "north",
      "name": {
       "hanzi": "北门",
       "pinyin": "běi mén",
       "english": "the north gate"
      },
      "near": {
       "hanzi": "学校对面",
       "pinyin": "xuéxiào duìmiàn",
       "english": "opposite the school"
      },
      "x": 50,
      "y": 8,
      "stop": false,
      "why": {
       "hanzi": "对面是学校",
       "pinyin": "duìmiàn shì xuéxiào",
       "english": "there’s a school opposite"
      }
     },
     {
      "id": "east",
      "name": {
       "hanzi": "东边的路口",
       "pinyin": "dōngbian de lùkǒu",
       "english": "the crossroads on the east side"
      },
      "near": {
       "hanzi": "加油站旁边",
       "pinyin": "jiāyóuzhàn pángbiān",
       "english": "next to the petrol station"
      },
      "x": 92,
      "y": 50,
      "stop": true
     },
     {
      "id": "main",
      "name": {
       "hanzi": "正门",
       "pinyin": "zhèng mén",
       "english": "the main entrance"
      },
      "near": {
       "hanzi": "台阶下面",
       "pinyin": "táijiē xiàmiàn",
       "english": "at the bottom of the steps"
      },
      "x": 50,
      "y": 92,
      "stop": true
     },
     {
      "id": "west",
      "name": {
       "hanzi": "西门",
       "pinyin": "xī mén",
       "english": "the west gate"
      },
      "near": {
       "hanzi": "自行车停车点旁边",
       "pinyin": "zìxíngchē tíngchēdiǎn pángbiān",
       "english": "by the bike racks"
      },
      "x": 8,
      "y": 50,
      "stop": true
     }
    ]
   }
  ],
  "destinations": [
   {
    "id": "station",
    "hanzi": "火车站",
    "pinyin": "huǒchēzhàn",
    "english": "the railway station"
   },
   {
    "id": "airport",
    "hanzi": "机场二号航站楼",
    "pinyin": "jīchǎng èr hào hángzhànlóu",
    "english": "the airport, Terminal 2"
   },
   {
    "id": "hospital",
    "hanzi": "市中心医院",
    "pinyin": "shì zhōngxīn yīyuàn",
    "english": "the City Centre Hospital"
   },
   {
    "id": "hotel",
    "hanzi": "江边酒店",
    "pinyin": "Jiāngbiān Jiǔdiàn",
    "english": "the Riverside Hotel"
   },
   {
    "id": "university",
    "hanzi": "大学东门",
    "pinyin": "dàxué dōng mén",
    "english": "the university’s east gate"
   },
   {
    "id": "oldstreet",
    "hanzi": "老街",
    "pinyin": "lǎo jiē",
    "english": "the Old Street"
   }
  ],
  "colours": [
   {
    "id": "white",
    "hanzi": "白色",
    "pinyin": "báisè",
    "english": "white"
   },
   {
    "id": "black",
    "hanzi": "黑色",
    "pinyin": "hēisè",
    "english": "black"
   },
   {
    "id": "silver",
    "hanzi": "银色",
    "pinyin": "yínsè",
    "english": "silver"
   },
   {
    "id": "red",
    "hanzi": "红色",
    "pinyin": "hóngsè",
    "english": "red"
   },
   {
    "id": "blue",
    "hanzi": "蓝色",
    "pinyin": "lánsè",
    "english": "blue"
   },
   {
    "id": "grey",
    "hanzi": "灰色",
    "pinyin": "huīsè",
    "english": "grey"
   }
  ],
  "cars": [
   {
    "id": "saloon",
    "hanzi": "轿车",
    "pinyin": "jiàochē",
    "english": "saloon car"
   },
   {
    "id": "suv",
    "hanzi": "越野车",
    "pinyin": "yuèyěchē",
    "english": "SUV"
   },
   {
    "id": "van",
    "hanzi": "商务车",
    "pinyin": "shāngwùchē",
    "english": "people carrier"
   }
  ],
  "provinces": [
   {
    "id": "jing",
    "hanzi": "京",
    "pinyin": "Jīng",
    "english": "Beijing"
   },
   {
    "id": "hu",
    "hanzi": "沪",
    "pinyin": "Hù",
    "english": "Shanghai"
   },
   {
    "id": "yue",
    "hanzi": "粤",
    "pinyin": "Yuè",
    "english": "Guangdong"
   },
   {
    "id": "zhe",
    "hanzi": "浙",
    "pinyin": "Zhè",
    "english": "Zhejiang"
   },
   {
    "id": "su",
    "hanzi": "苏",
    "pinyin": "Sū",
    "english": "Jiangsu"
   },
   {
    "id": "chuan",
    "hanzi": "川",
    "pinyin": "Chuān",
    "english": "Sichuan"
   }
  ]
 },
 {
  "id": "errand-hotel",
  "kind": "errand",
  "title": "Check in & out of a hotel",
  "title_zh": "酒店入住 / 退房",
  "level": "intermediate",
  "topic": "At the hotel front desk",
  "summary": "One checks in (and out) with a task card in English, the other is the receptionist with the arrivals, the room, the deposit and the bill — then requests, a problem with the room and a wrong bill.",
  "role_names": {
   "a": "Guest",
   "b": "Reception"
  },
  "tutor_role": "b",
  "venue": "hotel",
  "business": {
   "hanzi": "江边酒店",
   "pinyin": "Jiāngbiān Jiǔdiàn",
   "english": "the Riverside Hotel"
  },
  "card_title": {
   "hanzi": "你在江边酒店的前台",
   "pinyin": "Nǐ zài Jiāngbiān Jiǔdiàn de qiántái",
   "english": "You’re at the front desk of the Riverside Hotel"
  },
  "console_title": {
   "hanzi": "江边酒店 · 前台",
   "pinyin": "Jiāngbiān Jiǔdiàn · qiántái",
   "english": "Riverside Hotel · front desk"
  },
  "badges": {
   "a": "You’re the guest",
   "b": "You’re at reception"
  },
  "tasks": [
   {
    "title": "Check in",
    "title_zh": "办理入住",
    "mode": "checkin"
   },
   {
    "title": "Check in with requests",
    "title_zh": "入住 · 提要求",
    "mode": "requests"
   },
   {
    "title": "Something’s wrong with the room",
    "title_zh": "房间有问题",
    "mode": "problem"
   },
   {
    "title": "Check out",
    "title_zh": "退房",
    "mode": "checkout"
   },
   {
    "title": "The bill is wrong",
    "title_zh": "账单不对",
    "mode": "bill"
   }
  ],
  "staff_phrases": [
   {
    "hanzi": "您好，欢迎光临。",
    "pinyin": "Nín hǎo, huānyíng guānglín.",
    "english": "Hello, welcome."
   },
   {
    "hanzi": "您有预订吗？",
    "pinyin": "Nín yǒu yùdìng ma?",
    "english": "Do you have a booking?"
   },
   {
    "hanzi": "您贵姓？是哪个字？",
    "pinyin": "Nín guìxìng? Shì nǎge zì?",
    "english": "Your surname? Which character?"
   },
   {
    "hanzi": "请出示一下您的护照。",
    "pinyin": "Qǐng chūshì yíxià nín de hùzhào.",
    "english": "May I see your passport, please?"
   },
   {
    "hanzi": "您住几晚？",
    "pinyin": "Nín zhù jǐ wǎn?",
    "english": "How many nights are you staying?"
   },
   {
    "hanzi": "押金五百块，退房的时候退给您。",
    "pinyin": "Yājīn wǔbǎi kuài, tuìfáng de shíhou tuì gěi nín.",
    "english": "The deposit is ¥500 — you get it back when you check out."
   },
   {
    "hanzi": "您的房间是一二零八，这是房卡。",
    "pinyin": "Nín de fángjiān shì yāo èr líng bā, zhè shì fángkǎ.",
    "english": "Your room is 1208 — here’s the key card."
   },
   {
    "hanzi": "早餐在二楼，早上七点到十点。",
    "pinyin": "Zǎocān zài èr lóu, zǎoshang qī diǎn dào shí diǎn.",
    "english": "Breakfast is on the 2nd floor, 7 to 10 am."
   },
   {
    "hanzi": "您用了迷你吧吗？",
    "pinyin": "Nín yòng le mínǐbā ma?",
    "english": "Did you have anything from the minibar?"
   },
   {
    "hanzi": "需要开发票吗？个人还是公司？",
    "pinyin": "Xūyào kāi fāpiào ma? Gèrén háishi gōngsī?",
    "english": "Do you need an invoice? Personal or for a company?"
   },
   {
    "hanzi": "不好意思，我马上给您改。",
    "pinyin": "Bù hǎoyìsi, wǒ mǎshàng gěi nín gǎi.",
    "english": "Sorry — I’ll correct it right away."
   },
   {
    "hanzi": "一共是……块。",
    "pinyin": "Yígòng shì …… kuài.",
    "english": "That’s ¥… in total."
   }
  ],
  "caller_phrases": [
   {
    "hanzi": "你好，我要办理入住。",
    "pinyin": "Nǐ hǎo, wǒ yào bànlǐ rùzhù.",
    "english": "Hello, I’d like to check in."
   },
   {
    "hanzi": "我在网上订了一间房。",
    "pinyin": "Wǒ zài wǎngshang dìng le yì jiān fáng.",
    "english": "I booked a room online."
   },
   {
    "hanzi": "这是我的护照。",
    "pinyin": "Zhè shì wǒ de hùzhào.",
    "english": "Here’s my passport."
   },
   {
    "hanzi": "早餐几点开始？",
    "pinyin": "Zǎocān jǐ diǎn kāishǐ?",
    "english": "What time does breakfast start?"
   },
   {
    "hanzi": "可以晚一点退房吗？",
    "pinyin": "Kěyǐ wǎn yìdiǎn tuìfáng ma?",
    "english": "Can I check out a bit later?"
   },
   {
    "hanzi": "我房间的空调坏了。",
    "pinyin": "Wǒ fángjiān de kōngtiáo huài le.",
    "english": "The air-con in my room is broken."
   },
   {
    "hanzi": "我要退房。",
    "pinyin": "Wǒ yào tuìfáng.",
    "english": "I’d like to check out."
   },
   {
    "hanzi": "这个不对，我没喝啤酒。",
    "pinyin": "Zhège bú duì, wǒ méi hē píjiǔ.",
    "english": "This isn’t right — I didn’t have a beer."
   },
   {
    "hanzi": "一共多少钱？",
    "pinyin": "Yígòng duōshao qián?",
    "english": "How much is it in total?"
   }
  ],
  "room_types": [
   {
    "id": "double",
    "hanzi": "大床房",
    "pinyin": "dàchuángfáng",
    "english": "a double room",
    "price": 420
   },
   {
    "id": "twin",
    "hanzi": "双床房",
    "pinyin": "shuāngchuángfáng",
    "english": "a twin room",
    "price": 460
   },
   {
    "id": "family",
    "hanzi": "家庭房",
    "pinyin": "jiātíngfáng",
    "english": "a family room",
    "price": 580
   },
   {
    "id": "suite",
    "hanzi": "套房",
    "pinyin": "tàofáng",
    "english": "a suite",
    "price": 880
   }
  ],
  "requests": [
   {
    "id": "nonsmoking",
    "hanzi": "无烟",
    "pinyin": "wúyān",
    "english": "non-smoking",
    "say": {
     "hanzi": "无烟房",
     "pinyin": "wúyānfáng",
     "english": "a non-smoking room"
    }
   },
   {
    "id": "high",
    "hanzi": "高楼层",
    "pinyin": "gāo lóucéng",
    "english": "high floor",
    "say": {
     "hanzi": "高一点的楼层",
     "pinyin": "gāo yìdiǎn de lóucéng",
     "english": "a higher floor"
    }
   },
   {
    "id": "quiet",
    "hanzi": "安静",
    "pinyin": "ānjìng",
    "english": "quiet",
    "say": {
     "hanzi": "安静一点的房间",
     "pinyin": "ānjìng yìdiǎn de fángjiān",
     "english": "a quieter room"
    }
   },
   {
    "id": "bed",
    "hanzi": "加床",
    "pinyin": "jiā chuáng",
    "english": "extra bed",
    "say": {
     "hanzi": "加一张床",
     "pinyin": "jiā yì zhāng chuáng",
     "english": "an extra bed"
    }
   },
   {
    "id": "late",
    "hanzi": "延迟退房",
    "pinyin": "yánchí tuìfáng",
    "english": "late check-out"
   }
  ],
  "minibar": [
   {
    "id": "water",
    "hanzi": "矿泉水",
    "pinyin": "kuàngquánshuǐ",
    "english": "water",
    "price": 5,
    "say": {
     "hanzi": "一瓶矿泉水",
     "pinyin": "yì píng kuàngquánshuǐ",
     "english": "a bottle of water"
    }
   },
   {
    "id": "cola",
    "hanzi": "可乐",
    "pinyin": "kělè",
    "english": "cola",
    "price": 8,
    "say": {
     "hanzi": "一罐可乐",
     "pinyin": "yí guàn kělè",
     "english": "a can of cola"
    }
   },
   {
    "id": "beer",
    "hanzi": "啤酒",
    "pinyin": "píjiǔ",
    "english": "beer",
    "price": 15,
    "say": {
     "hanzi": "一瓶啤酒",
     "pinyin": "yì píng píjiǔ",
     "english": "a beer"
    }
   },
   {
    "id": "crisps",
    "hanzi": "薯片",
    "pinyin": "shǔpiàn",
    "english": "crisps",
    "price": 12,
    "say": {
     "hanzi": "一包薯片",
     "pinyin": "yì bāo shǔpiàn",
     "english": "a bag of crisps"
    }
   },
   {
    "id": "chocolate",
    "hanzi": "巧克力",
    "pinyin": "qiǎokèlì",
    "english": "chocolate",
    "price": 18,
    "say": {
     "hanzi": "一块巧克力",
     "pinyin": "yí kuài qiǎokèlì",
     "english": "a bar of chocolate"
    }
   },
   {
    "id": "noodles",
    "hanzi": "方便面",
    "pinyin": "fāngbiànmiàn",
    "english": "instant noodles",
    "price": 10,
    "say": {
     "hanzi": "一桶方便面",
     "pinyin": "yì tǒng fāngbiànmiàn",
     "english": "a pot of instant noodles"
    }
   }
  ],
  "problems": [
   {
    "id": "aircon",
    "hanzi": "空调",
    "pinyin": "kōngtiáo",
    "english": "air-con",
    "say": {
     "hanzi": "房间的空调坏了",
     "pinyin": "fángjiān de kōngtiáo huài le",
     "english": "The air-con in the room is broken"
    }
   },
   {
    "id": "hotwater",
    "hanzi": "热水",
    "pinyin": "rèshuǐ",
    "english": "hot water",
    "say": {
     "hanzi": "洗澡没有热水",
     "pinyin": "xǐzǎo méiyǒu rèshuǐ",
     "english": "There’s no hot water in the shower"
    }
   },
   {
    "id": "wifi",
    "hanzi": "无线网",
    "pinyin": "wúxiànwǎng",
    "english": "Wi-Fi",
    "say": {
     "hanzi": "无线网连不上",
     "pinyin": "wúxiànwǎng lián bu shàng",
     "english": "The Wi-Fi won’t connect"
    }
   },
   {
    "id": "tv",
    "hanzi": "电视",
    "pinyin": "diànshì",
    "english": "TV",
    "say": {
     "hanzi": "电视打不开",
     "pinyin": "diànshì dǎ bu kāi",
     "english": "The TV won’t turn on"
    }
   },
   {
    "id": "toilet",
    "hanzi": "马桶",
    "pinyin": "mǎtǒng",
    "english": "toilet",
    "say": {
     "hanzi": "马桶堵了",
     "pinyin": "mǎtǒng dǔ le",
     "english": "The toilet is blocked"
    }
   }
  ]
 }
]
"""
}
