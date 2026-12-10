/**
 * 🎬 Scenario games — pack P1 `social_seasons` (DATA only; the engine deals and scores it).
 *
 * Social life (基本交际) and weather & festivals (天气和节日), from the tutor's list of everyday situations:
 * introductions, family & friends, making plans by phone, favours / apologies / saying no, birthdays & gifts,
 * weather & what to wear, the big festivals, weddings & red envelopes.
 *
 * The student (a) has a secret English task card and notes what the tutor tells him; the tutor (b) has a
 * secret Chinese console and notes what he tells her. Every field is answered ONLY from the other side's
 * lines. Places and people are fictional; pinyin follows the card standard (tone marks, words joined,
 * 一 / 不 tone changes written).
 */

import type { ActivityWord, ScenarioField, ScenarioLine, ScenarioOption, ScenarioSpec } from '../types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string): ScenarioOption => ({ id, hanzi, pinyin, english });
const l = (hanzi: string, pinyin: string, english: string, icon?: string): ScenarioLine =>
  icon ? { hanzi, pinyin, english, icon } : { hanzi, pinyin, english };
const choice = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string): ScenarioField => ({ id, by, label, type: 'choice', options, answer });
const multi = (id: string, by: 'a' | 'b', label: ActivityWord, options: ScenarioOption[], answer: string[]): ScenarioField => ({ id, by, label, type: 'multi', options, answer });
const num = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string, unit: ActivityWord): ScenarioField => ({ id, by, label, type: 'number', answer, unit });
const time = (id: string, by: 'a' | 'b', label: ActivityWord, answer: string): ScenarioField => ({ id, by, label, type: 'time', answer });

// Units
const SUI = w('岁', 'suì', 'years old');
const YUAN = w('元', 'yuán', 'yuan');
const DU = w('度', 'dù', '°C');
const HAO = w('号', 'hào', 'th (day of the month)');
const TIAN = w('天', 'tiān', 'days');
const NIAN = w('年', 'nián', 'years');
const FENZHONG = w('分钟', 'fēnzhōng', 'minutes');

// ------------------------------------------------------------------ 👋 自我介绍 Introductions

const INTRODUCTIONS: ScenarioSpec = {
  id: 'sc-introductions',
  kind: 'scenario',
  title: 'Introduce yourself',
  title_zh: '自我介绍',
  level: 'beginner',
  topic: 'Meeting people',
  summary: 'Two people meet for the first time and swap names, countries, jobs and home towns — each notes what the other says.',
  role_names: { a: 'Newcomer', b: 'Chinese friend' },
  tutor_role: 'b',
  emoji: '👋',
  category: 'social',
  roles: { a: w('新朋友', 'xīn péngyou', 'Newcomer'), b: w('中国朋友', 'Zhōngguó péngyou', 'Chinese friend') },
  setup: {
    a: w('你认识了一个新朋友。介绍你自己，再问问她。', 'Nǐ rènshi le yí gè xīn péngyou. Jièshào nǐ zìjǐ, zài wènwen tā.', 'You’ve just met someone. Introduce yourself, then find out about her.'),
    b: w('你认识了一个外国朋友。听他介绍自己，记下来；再介绍你自己。', 'Nǐ rènshi le yí gè wàiguó péngyou. Tīng tā jièshào zìjǐ, jì xiàlái; zài jièshào nǐ zìjǐ.', 'You’ve just met someone from abroad. Note what he says about himself, then introduce yourself.'),
  },
  phrases: {
    a: [
      w('你好，我叫保罗，我是爱尔兰人。', 'Nǐ hǎo, wǒ jiào Bǎoluó, wǒ shì Ài’ěrlánrén.', 'Hi, I’m Paul. I’m Irish.'),
      w('我是会计，在一家外贸公司工作。', 'Wǒ shì kuàijì, zài yì jiā wàimào gōngsī gōngzuò.', 'I’m an accountant at a trading company.'),
      w('我住在广州。', 'Wǒ zhù zài Guǎngzhōu.', 'I live in Guangzhou.'),
      w('你叫什么名字？', 'Nǐ jiào shénme míngzi?', 'What’s your name?'),
      w('你是哪里人？', 'Nǐ shì nǎlǐ rén?', 'Where are you from?'),
      w('你做什么工作？', 'Nǐ zuò shénme gōngzuò?', 'What do you do?'),
      w('你的名字怎么写？', 'Nǐ de míngzi zěnme xiě?', 'How do you write your name?'),
      w('认识你很高兴！', 'Rènshi nǐ hěn gāoxìng!', 'Nice to meet you!'),
    ],
    b: [
      w('你好！你叫什么名字？', 'Nǐ hǎo! Nǐ jiào shénme míngzi?', 'Hi! What’s your name?'),
      w('你是哪国人？', 'Nǐ shì nǎ guó rén?', 'Which country are you from?'),
      w('我姓周，叫周婷。', 'Wǒ xìng Zhōu, jiào Zhōu Tíng.', 'My surname is Zhou — I’m Zhou Ting.'),
      w('我是成都人。', 'Wǒ shì Chéngdū rén.', 'I’m from Chengdu.'),
      w('你来中国多久了？', 'Nǐ lái Zhōngguó duōjiǔ le?', 'How long have you been in China?'),
      w('你的中文说得很好！', 'Nǐ de Zhōngwén shuō de hěn hǎo!', 'Your Chinese is very good!'),
      w('我也很高兴认识你。', 'Wǒ yě hěn gāoxìng rènshi nǐ.', 'Nice to meet you too.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('在朋友的聚会上', 'zài péngyou de jùhuì shang', 'At a friend’s party'),
      card: [
        l('你叫马克。', 'Nǐ jiào Mǎkè.', 'Your Chinese name is Mǎkè (Mark). Tell her.', '🙋'),
        l('你是英国人。', 'Nǐ shì Yīngguórén.', 'Say you’re British.'),
        l('你是工程师，在一家汽车公司工作。', 'Nǐ shì gōngchéngshī, zài yì jiā qìchē gōngsī gōngzuò.', 'Say you’re an engineer at a car company.'),
        l('你住在上海。', 'Nǐ zhù zài Shànghǎi.', 'Say you live in Shanghai.'),
        l('问她叫什么名字、做什么工作。', 'Wèn tā jiào shénme míngzi, zuò shénme gōngzuò.', 'Find out her name and her job.', '❓'),
      ],
      console: [
        l('我叫李静。', 'Wǒ jiào Lǐ Jìng.', 'I’m Lǐ Jìng.', '🙋‍♀️'),
        l('我是中学英语老师。', 'Wǒ shì zhōngxué Yīngyǔ lǎoshī.', 'I teach English at a secondary school.'),
        l('我是成都人，来这儿工作三年了。', 'Wǒ shì Chéngdū rén, lái zhèr gōngzuò sān nián le.', 'I’m from Chengdu; I came here to work three years ago.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Which country is he from?'), [
          o('uk', '英国', 'Yīngguó', 'Britain'),
          o('us', '美国', 'Měiguó', 'the USA'),
          o('au', '澳大利亚', 'Àodàlìyà', 'Australia'),
          o('ca', '加拿大', 'Jiānádà', 'Canada'),
        ], 'uk'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does he do?'), [
          o('engineer', '工程师', 'gōngchéngshī', 'engineer'),
          o('designer', '设计师', 'shèjìshī', 'designer'),
          o('doctor', '医生', 'yīshēng', 'doctor'),
          o('teacher', '老师', 'lǎoshī', 'teacher'),
        ], 'engineer'),
        choice('city', 'b', w('他住在哪儿？', 'Tā zhù zài nǎr?', 'Where does he live?'), [
          o('shanghai', '上海', 'Shànghǎi', 'Shanghai'),
          o('beijing', '北京', 'Běijīng', 'Beijing'),
          o('shenzhen', '深圳', 'Shēnzhèn', 'Shenzhen'),
          o('hangzhou', '杭州', 'Hángzhōu', 'Hangzhou'),
        ], 'shanghai'),
        choice('name', 'a', w('她叫什么名字？', 'Tā jiào shénme míngzi?', 'What’s her name?'), [
          o('lijing', '李静', 'Lǐ Jìng', 'Lǐ Jìng'),
          o('linjing', '林静', 'Lín Jìng', 'Lín Jìng'),
          o('liping', '李平', 'Lǐ Píng', 'Lǐ Píng'),
          o('lijin', '李金', 'Lǐ Jīn', 'Lǐ Jīn'),
        ], 'lijing'),
        choice('her_job', 'a', w('她做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does she do?'), [
          o('english', '英语老师', 'Yīngyǔ lǎoshī', 'English teacher'),
          o('maths', '数学老师', 'shùxué lǎoshī', 'maths teacher'),
          o('nurse', '护士', 'hùshi', 'nurse'),
          o('accountant', '会计', 'kuàijì', 'accountant'),
        ], 'english'),
      ],
    },
    {
      id: 'r2',
      title: w('第一天上班', 'dì yī tiān shàngbān', 'First day at work'),
      card: [
        l('你叫大卫，是澳大利亚人。', 'Nǐ jiào Dàwèi, shì Àodàlìyàrén.', 'You’re Dàwèi (David), from Australia. Introduce yourself to your new colleague.', '🙋'),
        l('你是设计师。', 'Nǐ shì shèjìshī.', 'Say you’re a designer.'),
        l('你来中国三年了。', 'Nǐ lái Zhōngguó sān nián le.', 'Say you’ve been in China for three years.'),
        l('问她在哪个部门工作、是哪里人。', 'Wèn tā zài nǎge bùmén gōngzuò, shì nǎlǐ rén.', 'Find out which department she works in and where she’s from.', '❓'),
      ],
      console: [
        l('我叫王芳。', 'Wǒ jiào Wáng Fāng.', 'I’m Wáng Fāng.', '🙋‍♀️'),
        l('我在人事部工作。', 'Wǒ zài rénshìbù gōngzuò.', 'I work in HR.'),
        l('我是北京人，大学在南京读的。', 'Wǒ shì Běijīng rén, dàxué zài Nánjīng dú de.', 'I’m from Beijing; I went to university in Nanjing.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Which country is he from?'), [
          o('australia', '澳大利亚', 'Àodàlìyà', 'Australia'),
          o('austria', '奥地利', 'Àodìlì', 'Austria'),
          o('nz', '新西兰', 'Xīnxīlán', 'New Zealand'),
          o('ireland', '爱尔兰', 'Ài’ěrlán', 'Ireland'),
        ], 'australia'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does he do?'), [
          o('designer', '设计师', 'shèjìshī', 'designer'),
          o('engineer', '工程师', 'gōngchéngshī', 'engineer'),
          o('lawyer', '律师', 'lǜshī', 'lawyer'),
          o('photographer', '摄影师', 'shèyǐngshī', 'photographer'),
        ], 'designer'),
        num('years', 'b', w('他来中国几年了？', 'Tā lái Zhōngguó jǐ nián le?', 'How many years has he been in China?'), '3', NIAN),
        choice('dept', 'a', w('她在哪个部门？', 'Tā zài nǎge bùmén?', 'Which department is she in?'), [
          o('hr', '人事部', 'rénshìbù', 'HR'),
          o('finance', '财务部', 'cáiwùbù', 'Finance'),
          o('marketing', '市场部', 'shìchǎngbù', 'Marketing'),
          o('it', '技术部', 'jìshùbù', 'IT'),
        ], 'hr'),
        choice('hometown', 'a', w('她是哪里人？', 'Tā shì nǎlǐ rén?', 'Where is she from?'), [
          o('beijing', '北京', 'Běijīng', 'Beijing'),
          o('nanjing', '南京', 'Nánjīng', 'Nanjing'),
          o('tianjin', '天津', 'Tiānjīn', 'Tianjin'),
          o('xian', '西安', 'Xī’ān', 'Xi’an'),
        ], 'beijing'),
      ],
    },
    {
      id: 'r3',
      title: w('语言交换', 'yǔyán jiāohuàn', 'Language exchange'),
      card: [
        l('你叫汤姆，是美国人。', 'Nǐ jiào Tāngmǔ, shì Měiguórén.', 'You’re Tāngmǔ (Tom), American. You’ve met a language-exchange partner.', '🙋'),
        l('你是留学生，在大学学中文。', 'Nǐ shì liúxuéshēng, zài dàxué xué Zhōngwén.', 'Say you’re an international student studying Chinese at university.'),
        l('你住在苏州。', 'Nǐ zhù zài Sūzhōu.', 'Say you live in Suzhou.'),
        l('问她叫什么名字、做什么工作。', 'Wèn tā jiào shénme míngzi, zuò shénme gōngzuò.', 'Find out her name and her job.', '❓'),
      ],
      console: [
        l('我叫张敏。', 'Wǒ jiào Zhāng Mǐn.', 'I’m Zhāng Mǐn.', '🙋‍♀️'),
        l('我是牙医，在一家口腔医院工作。', 'Wǒ shì yáyī, zài yì jiā kǒuqiāng yīyuàn gōngzuò.', 'I’m a dentist at a dental hospital.'),
        l('我想练习英语口语。', 'Wǒ xiǎng liànxí Yīngyǔ kǒuyǔ.', 'I want to practise speaking English.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Which country is he from?'), [
          o('us', '美国', 'Měiguó', 'the USA'),
          o('uk', '英国', 'Yīngguó', 'Britain'),
          o('nz', '新西兰', 'Xīnxīlán', 'New Zealand'),
          o('ireland', '爱尔兰', 'Ài’ěrlán', 'Ireland'),
        ], 'us'),
        choice('job', 'b', w('他做什么？', 'Tā zuò shénme?', 'What does he do?'), [
          o('student', '留学生', 'liúxuéshēng', 'international student'),
          o('teacher', '英语老师', 'Yīngyǔ lǎoshī', 'English teacher'),
          o('journalist', '记者', 'jìzhě', 'journalist'),
          o('engineer', '工程师', 'gōngchéngshī', 'engineer'),
        ], 'student'),
        choice('city', 'b', w('他住在哪儿？', 'Tā zhù zài nǎr?', 'Where does he live?'), [
          o('suzhou', '苏州', 'Sūzhōu', 'Suzhou'),
          o('guangzhou', '广州', 'Guǎngzhōu', 'Guangzhou'),
          o('hangzhou', '杭州', 'Hángzhōu', 'Hangzhou'),
          o('fuzhou', '福州', 'Fúzhōu', 'Fuzhou'),
        ], 'suzhou'),
        choice('name', 'a', w('她叫什么名字？', 'Tā jiào shénme míngzi?', 'What’s her name?'), [
          o('zhangmin', '张敏', 'Zhāng Mǐn', 'Zhāng Mǐn'),
          o('zhangming', '张明', 'Zhāng Míng', 'Zhāng Míng'),
          o('zhaomin', '赵敏', 'Zhào Mǐn', 'Zhào Mǐn'),
          o('zhangmei', '张美', 'Zhāng Měi', 'Zhāng Měi'),
        ], 'zhangmin'),
        choice('her_job', 'a', w('她做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does she do?'), [
          o('dentist', '牙医', 'yáyī', 'dentist'),
          o('doctor', '医生', 'yīshēng', 'doctor'),
          o('nurse', '护士', 'hùshi', 'nurse'),
          o('pharmacist', '药剂师', 'yàojìshī', 'pharmacist'),
        ], 'dentist'),
      ],
    },
    {
      id: 'r4',
      title: w('在飞机上', 'zài fēijī shang', 'On the plane'),
      card: [
        l('你叫本，是加拿大人。', 'Nǐ jiào Běn, shì Jiānádàrén.', 'You’re Běn (Ben), Canadian. Chat with the passenger next to you.', '🙋'),
        l('你是厨师。', 'Nǐ shì chúshī.', 'Say you’re a chef.'),
        l('你去西安出差，待十天。', 'Nǐ qù Xī’ān chūchāi, dāi shí tiān.', 'Say you’re going to Xi’an on business for ten days.'),
        l('问她是哪里人、做什么工作。', 'Wèn tā shì nǎlǐ rén, zuò shénme gōngzuò.', 'Find out where she’s from and what she does.', '❓'),
      ],
      console: [
        l('我叫刘洋。', 'Wǒ jiào Liú Yáng.', 'I’m Liú Yáng.', '🙋‍♀️'),
        l('我是厦门人，现在在西安工作。', 'Wǒ shì Xiàmén rén, xiànzài zài Xī’ān gōngzuò.', 'I’m from Xiamen; I work in Xi’an now.'),
        l('我是导游，带外国游客看兵马俑。', 'Wǒ shì dǎoyóu, dài wàiguó yóukè kàn bīngmǎyǒng.', 'I’m a tour guide — I take foreign tourists to see the Terracotta Warriors.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Which country is he from?'), [
          o('canada', '加拿大', 'Jiānádà', 'Canada'),
          o('us', '美国', 'Měiguó', 'the USA'),
          o('australia', '澳大利亚', 'Àodàlìyà', 'Australia'),
          o('uk', '英国', 'Yīngguó', 'Britain'),
        ], 'canada'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does he do?'), [
          o('chef', '厨师', 'chúshī', 'chef'),
          o('driver', '司机', 'sījī', 'driver'),
          o('lawyer', '律师', 'lǜshī', 'lawyer'),
          o('doctor', '医生', 'yīshēng', 'doctor'),
        ], 'chef'),
        num('days', 'b', w('他在西安待几天？', 'Tā zài Xī’ān dāi jǐ tiān?', 'How many days is he staying in Xi’an?'), '10', TIAN),
        choice('hometown', 'a', w('她是哪里人？', 'Tā shì nǎlǐ rén?', 'Where is she from?'), [
          o('xiamen', '厦门', 'Xiàmén', 'Xiamen'),
          o('xian', '西安', 'Xī’ān', 'Xi’an'),
          o('xining', '西宁', 'Xīníng', 'Xining'),
          o('harbin', '哈尔滨', 'Hā’ěrbīn', 'Harbin'),
        ], 'xiamen'),
        choice('her_job', 'a', w('她做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does she do?'), [
          o('guide', '导游', 'dǎoyóu', 'tour guide'),
          o('history', '历史老师', 'lìshǐ lǎoshī', 'history teacher'),
          o('attendant', '空姐', 'kōngjiě', 'flight attendant'),
          o('journalist', '记者', 'jìzhě', 'journalist'),
        ], 'guide'),
      ],
    },
    {
      id: 'r5',
      title: w('新邻居', 'xīn línjū', 'The new neighbour'),
      card: [
        l('你叫杰克，是德国人。', 'Nǐ jiào Jiékè, shì Déguórén.', 'You’re Jiékè (Jack), German. Say hello to your new neighbour in the lift.', '🙋'),
        l('你是记者。', 'Nǐ shì jìzhě.', 'Say you’re a journalist.'),
        l('你住在八楼。', 'Nǐ zhù zài bā lóu.', 'Say you live on the 8th floor.'),
        l('问她住几楼、在哪儿工作。', 'Wèn tā zhù jǐ lóu, zài nǎr gōngzuò.', 'Find out which floor she lives on and where she works.', '❓'),
      ],
      console: [
        l('我叫陈丽。', 'Wǒ jiào Chén Lì.', 'I’m Chén Lì.', '🙋‍♀️'),
        l('我住在十二楼。', 'Wǒ zhù zài shí’èr lóu.', 'I live on the 12th floor.'),
        l('我在银行工作，就在小区对面。', 'Wǒ zài yínháng gōngzuò, jiù zài xiǎoqū duìmiàn.', 'I work at the bank right across from the estate.'),
      ],
      fields: [
        choice('country', 'b', w('他是哪国人？', 'Tā shì nǎ guó rén?', 'Which country is he from?'), [
          o('germany', '德国', 'Déguó', 'Germany'),
          o('france', '法国', 'Fǎguó', 'France'),
          o('netherlands', '荷兰', 'Hélán', 'the Netherlands'),
          o('russia', '俄罗斯', 'Éluósī', 'Russia'),
        ], 'germany'),
        choice('job', 'b', w('他做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does he do?'), [
          o('journalist', '记者', 'jìzhě', 'journalist'),
          o('accountant', '会计', 'kuàijì', 'accountant'),
          o('student', '学生', 'xuésheng', 'student'),
          o('chef', '厨师', 'chúshī', 'chef'),
        ], 'journalist'),
        num('his_floor', 'b', w('他住几楼？', 'Tā zhù jǐ lóu?', 'Which floor does he live on?'), '8', w('楼', 'lóu', 'floor')),
        num('her_floor', 'a', w('她住几楼？', 'Tā zhù jǐ lóu?', 'Which floor does she live on?'), '12', w('楼', 'lóu', 'floor')),
        choice('workplace', 'a', w('她在哪儿工作？', 'Tā zài nǎr gōngzuò?', 'Where does she work?'), [
          o('bank', '银行', 'yínháng', 'at a bank'),
          o('hospital', '医院', 'yīyuàn', 'at a hospital'),
          o('school', '学校', 'xuéxiào', 'at a school'),
          o('supermarket', '超市', 'chāoshì', 'at a supermarket'),
        ], 'bank'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 👪 家人和朋友 Family & friends

const FAMILY: ScenarioSpec = {
  id: 'sc-family',
  kind: 'scenario',
  title: 'Family photos',
  title_zh: '介绍家人和朋友',
  level: 'beginner',
  topic: 'Family and friends',
  summary: 'Swap photos of family and friends: say who each person is, how old they are and what they do — the other notes it down.',
  role_names: { a: 'You', b: 'Friend' },
  tutor_role: 'b',
  emoji: '👪',
  category: 'social',
  roles: { a: w('你', 'nǐ', 'You'), b: w('朋友', 'péngyou', 'Friend') },
  setup: {
    a: w('你们在看手机里的照片。介绍你的家人和朋友，再问问她的。', 'Nǐmen zài kàn shǒujī lǐ de zhàopiàn. Jièshào nǐ de jiārén hé péngyou, zài wènwen tā de.', 'You’re showing each other photos on your phones. Describe the people in yours, then ask about hers.'),
    b: w('你们在看手机里的照片。听他介绍照片里的人，记下来；再介绍你的照片。', 'Nǐmen zài kàn shǒujī lǐ de zhàopiàn. Tīng tā jièshào zhàopiàn lǐ de rén, jì xiàlái; zài jièshào nǐ de zhàopiàn.', 'You’re showing each other photos. Note who is in his and what they do, then describe yours.'),
  },
  phrases: {
    a: [
      w('这是我姐姐，她在医院工作。', 'Zhè shì wǒ jiějie, tā zài yīyuàn gōngzuò.', 'This is my older sister — she works at a hospital.'),
      w('她今年二十八岁。', 'Tā jīnnián èrshíbā suì.', 'She’s 28 this year.'),
      w('左边这个人是我妈妈。', 'Zuǒbian zhège rén shì wǒ māma.', 'The person on the left is my mum.'),
      w('我们是在健身房认识的。', 'Wǒmen shì zài jiànshēnfáng rènshi de.', 'We met at the gym.'),
      w('这是谁？', 'Zhè shì shéi?', 'Who’s this?'),
      w('她多大了？', 'Tā duō dà le?', 'How old is she?'),
      w('她做什么工作？', 'Tā zuò shénme gōngzuò?', 'What does she do?'),
      w('你有兄弟姐妹吗？', 'Nǐ yǒu xiōngdì jiěmèi ma?', 'Do you have any brothers or sisters?'),
    ],
    b: [
      w('照片里的这个人是谁？', 'Zhàopiàn lǐ de zhège rén shì shéi?', 'Who’s this in the photo?'),
      w('他今年多大？', 'Tā jīnnián duō dà?', 'How old is he?'),
      w('这是我表姐，她是护士。', 'Zhè shì wǒ biǎojiě, tā shì hùshi.', 'This is my cousin — she’s a nurse.'),
      w('我爷爷身体很好。', 'Wǒ yéye shēntǐ hěn hǎo.', 'My grandad is in good health.'),
      w('你们长得真像！', 'Nǐmen zhǎng de zhēn xiàng!', 'You look so alike!'),
      w('你家有几口人？', 'Nǐ jiā yǒu jǐ kǒu rén?', 'How many people are in your family?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('全家福', 'quánjiāfú', 'The family photo'),
      card: [
        l('照片左边的男人是你哥哥。', 'Zhàopiàn zuǒbian de nánrén shì nǐ gēge.', 'The man on the left of your photo is your older brother. Tell her.', '📷'),
        l('他三十二岁，在银行工作。', 'Tā sānshí’èr suì, zài yínháng gōngzuò.', 'He’s 32 and works at a bank.'),
        l('问她照片里的人是谁、多大。', 'Wèn tā zhàopiàn lǐ de rén shì shéi, duō dà.', 'Ask who is in her photo and how old she is.', '❓'),
      ],
      console: [
        l('这是我妹妹。', 'Zhè shì wǒ mèimei.', 'This is my younger sister.', '📷'),
        l('她二十四岁，在读研究生，学法律。', 'Tā èrshísì suì, zài dú yánjiūshēng, xué fǎlǜ.', 'She’s 24 and doing a master’s in law.'),
      ],
      fields: [
        choice('who', 'b', w('左边的人是他的谁？', 'Zuǒbian de rén shì tā de shéi?', 'Who is the man on the left?'), [
          o('older_brother', '哥哥', 'gēge', 'older brother'),
          o('younger_brother', '弟弟', 'dìdi', 'younger brother'),
          o('dad', '爸爸', 'bàba', 'dad'),
          o('uncle', '叔叔', 'shūshu', 'uncle'),
        ], 'older_brother'),
        num('age', 'b', w('他多大？', 'Tā duō dà?', 'How old is he?'), '32', SUI),
        choice('work', 'b', w('他在哪儿工作？', 'Tā zài nǎr gōngzuò?', 'Where does he work?'), [
          o('bank', '银行', 'yínháng', 'at a bank'),
          o('hospital', '医院', 'yīyuàn', 'at a hospital'),
          o('school', '学校', 'xuéxiào', 'at a school'),
          o('restaurant', '饭店', 'fàndiàn', 'at a restaurant'),
        ], 'bank'),
        choice('her_who', 'a', w('她照片里的人是谁？', 'Tā zhàopiàn lǐ de rén shì shéi?', 'Who is in her photo?'), [
          o('younger_sister', '妹妹', 'mèimei', 'her younger sister'),
          o('older_sister', '姐姐', 'jiějie', 'her older sister'),
          o('cousin', '表妹', 'biǎomèi', 'her cousin'),
          o('daughter', '女儿', 'nǚ’ér', 'her daughter'),
        ], 'younger_sister'),
        num('her_age', 'a', w('她多大？', 'Tā duō dà?', 'How old is she?'), '24', SUI),
      ],
    },
    {
      id: 'r2',
      title: w('爸爸妈妈和爷爷奶奶', 'bàba māma hé yéye nǎinai', 'Parents and grandparents'),
      card: [
        l('这是你爸爸，六十一岁，已经退休了，喜欢钓鱼。', 'Zhè shì nǐ bàba, liùshíyī suì, yǐjīng tuìxiū le, xǐhuan diàoyú.', 'Show a photo of your dad: he’s 61, retired, and loves fishing.', '📷'),
        l('你妈妈是医生。', 'Nǐ māma shì yīshēng.', 'Say your mum is a doctor.'),
        l('问她照片里的爷爷多大、每天早上做什么。', 'Wèn tā zhàopiàn lǐ de yéye duō dà, měitiān zǎoshang zuò shénme.', 'Ask how old her grandad is and what he does every morning.', '❓'),
      ],
      console: [
        l('这是我爷爷和奶奶。', 'Zhè shì wǒ yéye hé nǎinai.', 'These are my grandparents.', '📷'),
        l('爷爷八十五岁了，身体很好。', 'Yéye bāshíwǔ suì le, shēntǐ hěn hǎo.', 'Grandad is 85 and in great health.'),
        l('他每天早上在公园打太极拳。', 'Tā měitiān zǎoshang zài gōngyuán dǎ tàijíquán.', 'Every morning he does tai chi in the park.'),
        l('奶奶喜欢晚上跳广场舞。', 'Nǎinai xǐhuan wǎnshang tiào guǎngchǎngwǔ.', 'Grandma loves square dancing in the evenings.'),
      ],
      fields: [
        num('dad_age', 'b', w('他爸爸多大？', 'Tā bàba duō dà?', 'How old is his dad?'), '61', SUI),
        choice('dad_now', 'b', w('他爸爸现在做什么？', 'Tā bàba xiànzài zuò shénme?', 'What does his dad do now?'), [
          o('retired', '退休了', 'tuìxiū le', 'he’s retired'),
          o('teacher', '当老师', 'dāng lǎoshī', 'he’s a teacher'),
          o('taxi', '开出租车', 'kāi chūzūchē', 'he drives a taxi'),
          o('factory', '在工厂工作', 'zài gōngchǎng gōngzuò', 'he works in a factory'),
        ], 'retired'),
        choice('mum_job', 'b', w('他妈妈做什么工作？', 'Tā māma zuò shénme gōngzuò?', 'What does his mum do?'), [
          o('doctor', '医生', 'yīshēng', 'doctor'),
          o('nurse', '护士', 'hùshi', 'nurse'),
          o('teacher', '老师', 'lǎoshī', 'teacher'),
          o('accountant', '会计', 'kuàijì', 'accountant'),
        ], 'doctor'),
        num('grandad_age', 'a', w('她爷爷多大？', 'Tā yéye duō dà?', 'How old is her grandad?'), '85', SUI),
        choice('morning', 'a', w('她爷爷每天早上做什么？', 'Tā yéye měitiān zǎoshang zuò shénme?', 'What does her grandad do every morning?'), [
          o('taichi', '打太极拳', 'dǎ tàijíquán', 'tai chi'),
          o('dance', '跳广场舞', 'tiào guǎngchǎngwǔ', 'square dancing'),
          o('run', '跑步', 'pǎobù', 'goes running'),
          o('chess', '下棋', 'xiàqí', 'plays chess'),
        ], 'taichi'),
      ],
    },
    {
      id: 'r3',
      title: w('我最好的朋友', 'wǒ zuì hǎo de péngyou', 'My best friend'),
      card: [
        l('这是你最好的朋友汤姆，二十九岁，是摄影师。', 'Zhè shì nǐ zuì hǎo de péngyou Tāngmǔ, èrshíjiǔ suì, shì shèyǐngshī.', 'Show a photo of your best friend Tom: he’s 29 and a photographer.', '📷'),
        l('你们是大学同学，认识十年了。', 'Nǐmen shì dàxué tóngxué, rènshi shí nián le.', 'Say you met at university and have known each other for ten years.'),
        l('问她的好朋友做什么工作、有没有孩子。', 'Wèn tā de hǎo péngyou zuò shénme gōngzuò, yǒu méiyǒu háizi.', 'Ask what her best friend does and whether she has children.', '❓'),
      ],
      console: [
        l('这是我的好朋友小雨，我们是高中同学。', 'Zhè shì wǒ de hǎo péngyou Xiǎoyǔ, wǒmen shì gāozhōng tóngxué.', 'This is my good friend Xiaoyu — we were at secondary school together.', '📷'),
        l('她现在在上海当律师。', 'Tā xiànzài zài Shànghǎi dāng lǜshī.', 'She’s a lawyer in Shanghai now.'),
        l('她有一个儿子，今年三岁。', 'Tā yǒu yí gè érzi, jīnnián sān suì.', 'She has a son who’s three.'),
      ],
      fields: [
        choice('friend_job', 'b', w('他的朋友做什么工作？', 'Tā de péngyou zuò shénme gōngzuò?', 'What does his friend do?'), [
          o('photographer', '摄影师', 'shèyǐngshī', 'photographer'),
          o('designer', '设计师', 'shèjìshī', 'designer'),
          o('chef', '厨师', 'chúshī', 'chef'),
          o('lawyer', '律师', 'lǜshī', 'lawyer'),
        ], 'photographer'),
        choice('met', 'b', w('他们在哪儿认识的？', 'Tāmen zài nǎr rènshi de?', 'Where did they meet?'), [
          o('university', '大学', 'dàxué', 'at university'),
          o('work', '公司', 'gōngsī', 'at work'),
          o('gym', '健身房', 'jiànshēnfáng', 'at the gym'),
          o('online', '网上', 'wǎngshang', 'online'),
        ], 'university'),
        num('years', 'b', w('他们认识几年了？', 'Tāmen rènshi jǐ nián le?', 'How many years have they known each other?'), '10', NIAN),
        choice('her_friend_job', 'a', w('她的朋友做什么工作？', 'Tā de péngyou zuò shénme gōngzuò?', 'What does her friend do?'), [
          o('lawyer', '律师', 'lǜshī', 'lawyer'),
          o('teacher', '老师', 'lǎoshī', 'teacher'),
          o('accountant', '会计', 'kuàijì', 'accountant'),
          o('doctor', '医生', 'yīshēng', 'doctor'),
        ], 'lawyer'),
        num('son_age', 'a', w('她朋友的儿子多大？', 'Tā péngyou de érzi duō dà?', 'How old is her friend’s son?'), '3', SUI),
      ],
    },
    {
      id: 'r4',
      title: w('兄弟姐妹', 'xiōngdì jiěmèi', 'Brothers and sisters'),
      card: [
        l('你有两个姐姐和一个弟弟。', 'Nǐ yǒu liǎng gè jiějie hé yí gè dìdi.', 'Say you have two older sisters and one younger brother.', '📷'),
        l('你是老三。', 'Nǐ shì lǎo sān.', 'Say you’re the third child.'),
        l('你弟弟还在上高中。', 'Nǐ dìdi hái zài shàng gāozhōng.', 'Say your younger brother is still at secondary school.'),
        l('问她有几个兄弟姐妹，照片里的男人是谁、做什么工作。', 'Wèn tā yǒu jǐ gè xiōngdì jiěmèi, zhàopiàn lǐ de nánrén shì shéi, zuò shénme gōngzuò.', 'Ask how many brothers and sisters she has, and who the man in her photo is and what he does.', '❓'),
      ],
      console: [
        l('我是独生女，没有兄弟姐妹。', 'Wǒ shì dúshēngnǚ, méiyǒu xiōngdì jiěmèi.', 'I’m an only child — no brothers or sisters.', '📷'),
        l('照片里是我表哥，他像我亲哥哥一样。', 'Zhàopiàn lǐ shì wǒ biǎogē, tā xiàng wǒ qīn gēge yíyàng.', 'In the photo is my cousin — he’s like a real big brother to me.'),
        l('他是警察。', 'Tā shì jǐngchá.', 'He’s a police officer.'),
      ],
      fields: [
        num('siblings', 'b', w('他有几个兄弟姐妹？', 'Tā yǒu jǐ gè xiōngdì jiěmèi?', 'How many brothers and sisters does he have?'), '3', w('个', 'gè', 'siblings')),
        choice('rank', 'b', w('他是老几？', 'Tā shì lǎo jǐ?', 'Which child is he?'), [
          o('first', '老大', 'lǎo dà', 'the eldest'),
          o('second', '老二', 'lǎo èr', 'the second'),
          o('third', '老三', 'lǎo sān', 'the third'),
          o('youngest', '最小的', 'zuì xiǎo de', 'the youngest'),
        ], 'third'),
        choice('brother', 'b', w('他弟弟现在做什么？', 'Tā dìdi xiànzài zuò shénme?', 'What is his younger brother doing now?'), [
          o('high_school', '上高中', 'shàng gāozhōng', 'at secondary school'),
          o('university', '上大学', 'shàng dàxué', 'at university'),
          o('working', '工作了', 'gōngzuò le', 'working'),
          o('primary', '上小学', 'shàng xiǎoxué', 'at primary school'),
        ], 'high_school'),
        num('her_siblings', 'a', w('她有几个兄弟姐妹？', 'Tā yǒu jǐ gè xiōngdì jiěmèi?', 'How many brothers and sisters does she have?'), '0', w('个', 'gè', 'siblings')),
        choice('cousin_job', 'a', w('照片里的男人做什么工作？', 'Zhàopiàn lǐ de nánrén zuò shénme gōngzuò?', 'What does the man in her photo do?'), [
          o('police', '警察', 'jǐngchá', 'police officer'),
          o('firefighter', '消防员', 'xiāofángyuán', 'firefighter'),
          o('guard', '保安', 'bǎo’ān', 'security guard'),
          o('lawyer', '律师', 'lǜshī', 'lawyer'),
        ], 'police'),
      ],
    },
    {
      id: 'r5',
      title: w('我的小家', 'wǒ de xiǎo jiā', 'My own family'),
      card: [
        l('这是你太太，她是青岛人，是小学老师。', 'Zhè shì nǐ tàitai, tā shì Qīngdǎo rén, shì xiǎoxué lǎoshī.', 'Show a photo of your wife: she’s from Qingdao and teaches at a primary school.', '📷'),
        l('这是你女儿，她六岁。', 'Zhè shì nǐ nǚ’ér, tā liù suì.', 'Say this is your daughter — she’s six.'),
        l('问她老公做什么工作、儿子多大。', 'Wèn tā lǎogōng zuò shénme gōngzuò, érzi duō dà.', 'Ask what her husband does and how old her son is.', '❓'),
      ],
      console: [
        l('这是我老公，他是厨师。', 'Zhè shì wǒ lǎogōng, tā shì chúshī.', 'This is my husband — he’s a chef.', '📷'),
        l('他在一家面馆工作。', 'Tā zài yì jiā miànguǎn gōngzuò.', 'He works in a noodle restaurant.'),
        l('我们的儿子今年十岁，上四年级。', 'Wǒmen de érzi jīnnián shí suì, shàng sì niánjí.', 'Our son is ten and in Year 4.'),
      ],
      fields: [
        choice('hometown', 'b', w('他太太是哪里人？', 'Tā tàitai shì nǎlǐ rén?', 'Where is his wife from?'), [
          o('qingdao', '青岛', 'Qīngdǎo', 'Qingdao'),
          o('chongqing', '重庆', 'Chóngqìng', 'Chongqing'),
          o('chengdu', '成都', 'Chéngdū', 'Chengdu'),
          o('qinghai', '青海', 'Qīnghǎi', 'Qinghai'),
        ], 'qingdao'),
        choice('wife_job', 'b', w('他太太做什么工作？', 'Tā tàitai zuò shénme gōngzuò?', 'What does his wife do?'), [
          o('primary', '小学老师', 'xiǎoxué lǎoshī', 'primary school teacher'),
          o('secondary', '中学老师', 'zhōngxué lǎoshī', 'secondary school teacher'),
          o('nurse', '护士', 'hùshi', 'nurse'),
          o('doctor', '医生', 'yīshēng', 'doctor'),
        ], 'primary'),
        num('daughter', 'b', w('他女儿多大？', 'Tā nǚ’ér duō dà?', 'How old is his daughter?'), '6', SUI),
        choice('husband_job', 'a', w('她老公做什么工作？', 'Tā lǎogōng zuò shénme gōngzuò?', 'What does her husband do?'), [
          o('chef', '厨师', 'chúshī', 'chef'),
          o('driver', '司机', 'sījī', 'driver'),
          o('waiter', '服务员', 'fúwùyuán', 'waiter'),
          o('boss', '老板', 'lǎobǎn', 'business owner'),
        ], 'chef'),
        num('son', 'a', w('她儿子多大？', 'Tā érzi duō dà?', 'How old is her son?'), '10', SUI),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 📞 打电话约朋友 Making plans by phone

const MAKING_PLANS: ScenarioSpec = {
  id: 'sc-making-plans',
  kind: 'scenario',
  title: 'Make plans by phone',
  title_zh: '打电话约朋友',
  level: 'elementary',
  topic: 'Making plans',
  summary: 'Ring a friend to fix a plan — what, when, where and who else is coming — and finish with 不见不散!',
  role_names: { a: 'Caller', b: 'Friend' },
  tutor_role: 'b',
  emoji: '📞',
  category: 'social',
  roles: { a: w('打电话的人', 'dǎ diànhuà de rén', 'Caller'), b: w('朋友', 'péngyou', 'Friend') },
  setup: {
    a: w('你给朋友打电话，约她出来玩。说好做什么、什么时候、在哪儿见。', 'Nǐ gěi péngyou dǎ diànhuà, yuē tā chūlái wán. Shuōhǎo zuò shénme, shénme shíhou, zài nǎr jiàn.', 'Ring your friend and make a plan: what you’ll do, when, and where to meet.'),
    b: w('朋友给你打电话约你。看看你的安排，记下他说的计划。', 'Péngyou gěi nǐ dǎ diànhuà yuē nǐ. Kànkan nǐ de ānpái, jìxià tā shuō de jìhuà.', 'A friend is ringing to make plans. Check your diary and note what he suggests.'),
  },
  phrases: {
    a: [
      w('喂，你这个周末有空吗？', 'Wéi, nǐ zhège zhōumò yǒu kòng ma?', 'Hi — are you free this weekend?'),
      w('我们一起去看电影吧！', 'Wǒmen yìqǐ qù kàn diànyǐng ba!', 'Let’s go and see a film!'),
      w('我们在哪儿见？', 'Wǒmen zài nǎr jiàn?', 'Where shall we meet?'),
      w('几点见比较好？', 'Jǐ diǎn jiàn bǐjiào hǎo?', 'What time works best?'),
      w('还有谁去？', 'Hái yǒu shéi qù?', 'Who else is coming?'),
      w('那就这么定了。', 'Nà jiù zhème dìng le.', 'Then it’s settled.'),
      w('不见不散！', 'Bú jiàn bú sàn!', 'See you there — I’ll wait for you!'),
    ],
    b: [
      w('上午我要上课，下午有空。', 'Shàngwǔ wǒ yào shàngkè, xiàwǔ yǒu kòng.', 'I’ve got a class in the morning, but I’m free in the afternoon.'),
      w('好啊，我也想去。', 'Hǎo a, wǒ yě xiǎng qù.', 'Great, I’d love to.'),
      w('那天不行，改天吧。', 'Nà tiān bùxíng, gǎitiān ba.', 'That day’s no good — another day?'),
      w('我们三点在门口见吧。', 'Wǒmen sān diǎn zài ménkǒu jiàn ba.', 'Let’s meet at the entrance at 3.'),
      w('我可以带我男朋友一起去吗？', 'Wǒ kěyǐ dài wǒ nánpéngyou yìqǐ qù ma?', 'Can I bring my boyfriend?'),
      w('好的，不见不散！', 'Hǎo de, bú jiàn bú sàn!', 'OK, see you there!'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('周末看电影', 'zhōumò kàn diànyǐng', 'A film at the weekend'),
      card: [
        l('约她周六去看一部喜剧片。', 'Yuē tā zhōuliù qù kàn yí bù xǐjùpiàn.', 'Invite her to see a comedy on Saturday.', '🎬'),
        l('在阳光广场的电影院门口见。', 'Zài Yángguāng Guǎngchǎng de diànyǐngyuàn ménkǒu jiàn.', 'Suggest meeting outside the cinema at Sunshine Plaza.', '📍'),
        l('问她几点见、还带谁来。', 'Wèn tā jǐ diǎn jiàn, hái dài shéi lái.', 'Find out what time suits her and who she’s bringing.', '❓'),
        l('最后说：不见不散！', 'Zuìhòu shuō: Bú jiàn bú sàn!', 'Finish by promising to be there, come what may.'),
      ],
      console: [
        l('周六上午要上课，下午有空。', 'Zhōuliù shàngwǔ yào shàngkè, xiàwǔ yǒu kòng.', 'Saturday: class in the morning, free in the afternoon.', '📅'),
        l('想看下午四点半那场。', 'Xiǎng kàn xiàwǔ sì diǎn bàn nà chǎng.', 'You want the 4:30 pm showing.'),
        l('建议四点一刻见面。', 'Jiànyì sì diǎn yí kè jiànmiàn.', 'Suggest meeting at quarter past four.', '⏰'),
        l('你想带室友一起去。', 'Nǐ xiǎng dài shìyǒu yìqǐ qù.', 'You’d like to bring your flatmate.'),
      ],
      fields: [
        choice('film', 'b', w('看什么电影？', 'Kàn shénme diànyǐng?', 'What kind of film?'), [
          o('comedy', '喜剧片', 'xǐjùpiàn', 'a comedy'),
          o('action', '动作片', 'dòngzuòpiàn', 'an action film'),
          o('romance', '爱情片', 'àiqíngpiàn', 'a romance'),
          o('horror', '恐怖片', 'kǒngbùpiàn', 'a horror film'),
        ], 'comedy'),
        choice('place', 'b', w('在哪儿见？', 'Zài nǎr jiàn?', 'Where are you meeting?'), [
          o('cinema', '阳光广场电影院门口', 'Yángguāng Guǎngchǎng diànyǐngyuàn ménkǒu', 'outside the Sunshine Plaza cinema'),
          o('park', '人民公园门口', 'Rénmín Gōngyuán ménkǒu', 'outside People’s Park'),
          o('subway', '地铁站出口', 'dìtiězhàn chūkǒu', 'at the subway exit'),
          o('cafe', '广场的咖啡馆', 'guǎngchǎng de kāfēiguǎn', 'at the café in the plaza'),
        ], 'cinema'),
        time('time', 'a', w('几点见？', 'Jǐ diǎn jiàn?', 'What time are you meeting?'), '16:15'),
        choice('bring', 'a', w('她带谁来？', 'Tā dài shéi lái?', 'Who is she bringing?'), [
          o('flatmate', '室友', 'shìyǒu', 'her flatmate'),
          o('boyfriend', '男朋友', 'nánpéngyou', 'her boyfriend'),
          o('colleague', '同事', 'tóngshì', 'a colleague'),
          o('sister', '妹妹', 'mèimei', 'her younger sister'),
        ], 'flatmate'),
      ],
    },
    {
      id: 'r2',
      title: w('吃火锅', 'chī huǒguō', 'Hotpot night'),
      card: [
        l('约她周五晚上一起吃火锅。', 'Yuē tā zhōuwǔ wǎnshang yìqǐ chī huǒguō.', 'Invite her for hotpot on Friday evening.', '🍲'),
        l('在地铁站B口见。', 'Zài dìtiězhàn B kǒu jiàn.', 'Suggest meeting at Exit B of the subway station.', '📍'),
        l('如果她周五不行，问她哪天可以、几点。', 'Rúguǒ tā zhōuwǔ bùxíng, wèn tā nǎ tiān kěyǐ, jǐ diǎn.', 'If Friday doesn’t work, find out which day and what time does.', '❓'),
        l('问还有谁来。', 'Wèn hái yǒu shéi lái.', 'Ask who else is coming.'),
      ],
      console: [
        l('周五晚上要加班。', 'Zhōuwǔ wǎnshang yào jiābān.', 'Friday evening: you’re working late.', '📅'),
        l('周六晚上有空，六点半以后。', 'Zhōuliù wǎnshang yǒu kòng, liù diǎn bàn yǐhòu.', 'Saturday evening is free, from 6:30.'),
        l('建议六点半见。', 'Jiànyì liù diǎn bàn jiàn.', 'Suggest meeting at 6:30.', '⏰'),
        l('同事小王和他女朋友也想一起来。', 'Tóngshì Xiǎo Wáng hé tā nǚpéngyou yě xiǎng yìqǐ lái.', 'Your colleague Xiao Wang and his girlfriend want to come too.'),
      ],
      fields: [
        choice('food', 'b', w('吃什么？', 'Chī shénme?', 'What are you eating?'), [
          o('hotpot', '火锅', 'huǒguō', 'hotpot'),
          o('duck', '烤鸭', 'kǎoyā', 'roast duck'),
          o('bbq', '烧烤', 'shāokǎo', 'barbecue'),
          o('dumplings', '饺子', 'jiǎozi', 'dumplings'),
        ], 'hotpot'),
        choice('place', 'b', w('在哪儿见？', 'Zài nǎr jiàn?', 'Where are you meeting?'), [
          o('exit_a', '地铁站A口', 'dìtiězhàn A kǒu', 'subway Exit A'),
          o('exit_b', '地铁站B口', 'dìtiězhàn B kǒu', 'subway Exit B'),
          o('exit_c', '地铁站C口', 'dìtiězhàn C kǒu', 'subway Exit C'),
          o('exit_d', '地铁站D口', 'dìtiězhàn D kǒu', 'subway Exit D'),
        ], 'exit_b'),
        choice('day', 'a', w('改到哪天？', 'Gǎi dào nǎ tiān?', 'Which day instead?'), [
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('sat', '周六', 'zhōuliù', 'Saturday'),
          o('sun', '周日', 'zhōurì', 'Sunday'),
          o('next_fri', '下周五', 'xià zhōuwǔ', 'next Friday'),
        ], 'sat'),
        time('time', 'a', w('几点见？', 'Jǐ diǎn jiàn?', 'What time are you meeting?'), '18:30'),
        multi('who', 'a', w('还有谁来？', 'Hái yǒu shéi lái?', 'Who else is coming?'), [
          o('xiaowang', '同事小王', 'tóngshì Xiǎo Wáng', 'her colleague Xiao Wang'),
          o('gf', '小王的女朋友', 'Xiǎo Wáng de nǚpéngyou', 'Xiao Wang’s girlfriend'),
          o('flatmate', '她的室友', 'tā de shìyǒu', 'her flatmate'),
          o('brother', '她弟弟', 'tā dìdi', 'her younger brother'),
        ], ['xiaowang', 'gf']),
      ],
    },
    {
      id: 'r3',
      title: w('周日爬山', 'zhōurì pá shān', 'A Sunday hike'),
      card: [
        l('约她周日去爬山。', 'Yuē tā zhōurì qù pá shān.', 'Invite her hiking on Sunday.', '⛰️'),
        l('早上七点半在人民公园北门见。', 'Zǎoshang qī diǎn bàn zài Rénmín Gōngyuán běi mén jiàn.', 'Suggest meeting at 7:30 am at the north gate of People’s Park.', '📍'),
        l('你会带两个同事。', 'Nǐ huì dài liǎng gè tóngshì.', 'Say you’re bringing two colleagues.'),
        l('问她怎么过去、要带什么。', 'Wèn tā zěnme guòqù, yào dài shénme.', 'Ask how she’s getting there and what she’s bringing.', '❓'),
      ],
      console: [
        l('周日有空，可以去。', 'Zhōurì yǒu kòng, kěyǐ qù.', 'You’re free on Sunday.', '📅'),
        l('你开车过去，可以顺便带人。', 'Nǐ kāichē guòqù, kěyǐ shùnbiàn dài rén.', 'You’ll drive and can give someone a lift.', '🚗'),
        l('你想带你的狗一起去。', 'Nǐ xiǎng dài nǐ de gǒu yìqǐ qù.', 'You want to bring your dog.', '🐕'),
      ],
      fields: [
        time('time', 'b', w('几点见？', 'Jǐ diǎn jiàn?', 'What time are you meeting?'), '07:30'),
        choice('gate', 'b', w('在公园哪个门？', 'Zài gōngyuán nǎge mén?', 'Which gate of the park?'), [
          o('north', '北门', 'běi mén', 'the north gate'),
          o('south', '南门', 'nán mén', 'the south gate'),
          o('east', '东门', 'dōng mén', 'the east gate'),
          o('west', '西门', 'xī mén', 'the west gate'),
        ], 'north'),
        choice('his_people', 'b', w('他带谁来？', 'Tā dài shéi lái?', 'Who is he bringing?'), [
          o('two_colleagues', '两个同事', 'liǎng gè tóngshì', 'two colleagues'),
          o('one_colleague', '一个同事', 'yí gè tóngshì', 'one colleague'),
          o('girlfriend', '他女朋友', 'tā nǚpéngyou', 'his girlfriend'),
          o('nobody', '一个人来', 'yí gè rén lái', 'nobody — he’s coming alone'),
        ], 'two_colleagues'),
        choice('transport', 'a', w('她怎么过去？', 'Tā zěnme guòqù?', 'How is she getting there?'), [
          o('drive', '开车', 'kāichē', 'driving'),
          o('subway', '坐地铁', 'zuò dìtiě', 'by subway'),
          o('bike', '骑自行车', 'qí zìxíngchē', 'by bike'),
          o('taxi', '打车', 'dǎchē', 'by taxi'),
        ], 'drive'),
        choice('her_bring', 'a', w('她带什么？', 'Tā dài shénme?', 'What is she bringing?'), [
          o('dog', '她的狗', 'tā de gǒu', 'her dog'),
          o('picnic', '野餐', 'yěcān', 'a picnic'),
          o('kid', '她的孩子', 'tā de háizi', 'her child'),
          o('camera', '相机', 'xiàngjī', 'a camera'),
        ], 'dog'),
      ],
    },
    {
      id: 'r4',
      title: w('打羽毛球', 'dǎ yǔmáoqiú', 'Badminton'),
      card: [
        l('约她周三晚上打羽毛球。', 'Yuē tā zhōusān wǎnshang dǎ yǔmáoqiú.', 'Invite her to play badminton on Wednesday evening.', '🏸'),
        l('你想七点开始。', 'Nǐ xiǎng qī diǎn kāishǐ.', 'Suggest starting at 7.'),
        l('问她场地订好了吗、几点、多少钱。', 'Wèn tā chǎngdì dìnghǎo le ma, jǐ diǎn, duōshao qián.', 'She’s booking the court — ask what time she managed to get and how much it is each.', '❓'),
      ],
      console: [
        l('你在体育中心订场地。', 'Nǐ zài tǐyù zhōngxīn dìng chǎngdì.', 'You book courts at the sports centre.', '📅'),
        l('那天晚上七点的场地都订满了。', 'Nà tiān wǎnshang qī diǎn de chǎngdì dōu dìngmǎn le.', 'That evening, every 7 o’clock court is taken.'),
        l('只有八点半的。', 'Zhǐ yǒu bā diǎn bàn de.', 'There’s only 8:30 left.', '⏰'),
        l('场地费一人二十五块。', 'Chǎngdì fèi yì rén èrshíwǔ kuài.', 'The court costs ¥25 each.', '💴'),
      ],
      fields: [
        choice('sport', 'b', w('打什么球？', 'Dǎ shénme qiú?', 'Which sport?'), [
          o('badminton', '羽毛球', 'yǔmáoqiú', 'badminton'),
          o('tennis', '网球', 'wǎngqiú', 'tennis'),
          o('pingpong', '乒乓球', 'pīngpāngqiú', 'table tennis'),
          o('basketball', '篮球', 'lánqiú', 'basketball'),
        ], 'badminton'),
        choice('day', 'b', w('哪天？', 'Nǎ tiān?', 'Which day?'), [
          o('tue', '周二', 'zhōu’èr', 'Tuesday'),
          o('wed', '周三', 'zhōusān', 'Wednesday'),
          o('thu', '周四', 'zhōusì', 'Thursday'),
          o('sat', '周六', 'zhōuliù', 'Saturday'),
        ], 'wed'),
        time('time', 'a', w('最后几点开始？', 'Zuìhòu jǐ diǎn kāishǐ?', 'What time do you start in the end?'), '20:30'),
        num('fee', 'a', w('场地费一人多少钱？', 'Chǎngdì fèi yì rén duōshao qián?', 'How much is the court per person?'), '25', YUAN),
      ],
    },
    {
      id: 'r5',
      title: w('她约你', 'tā yuē nǐ', 'She invites you'),
      card: [
        l('朋友打电话约你。你周六要上班，周日有空。', 'Péngyou dǎ diànhuà yuē nǐ. Nǐ zhōuliù yào shàngbān, zhōurì yǒu kòng.', 'Your friend is ringing to invite you. You work on Saturday but you’re free on Sunday.', '📅'),
        l('你下午两点以后有空，建议两点半。', 'Nǐ xiàwǔ liǎng diǎn yǐhòu yǒu kòng, jiànyì liǎng diǎn bàn.', 'You’re free after 2 pm — suggest 2:30.', '⏰'),
        l('问做什么、在哪儿见、要不要买票。', 'Wèn zuò shénme, zài nǎr jiàn, yào bu yào mǎi piào.', 'Ask what you’re doing, where to meet and whether you need to buy tickets.', '❓'),
      ],
      console: [
        l('你想约他去看画展。', 'Nǐ xiǎng yuē tā qù kàn huàzhǎn.', 'You want to take him to an art exhibition.', '🖼️'),
        l('在市美术馆，周六周日都行。', 'Zài shì měishùguǎn, zhōuliù zhōurì dōu xíng.', 'It’s at the City Art Gallery — Saturday or Sunday are both fine.'),
        l('在美术馆门口见。', 'Zài měishùguǎn ménkǒu jiàn.', 'Meet at the gallery entrance.', '📍'),
        l('门票你已经买好了。', 'Ménpiào nǐ yǐjīng mǎihǎo le.', 'You’ve already bought the tickets.', '🎫'),
      ],
      fields: [
        choice('day', 'b', w('他哪天有空？', 'Tā nǎ tiān yǒu kòng?', 'Which day is he free?'), [
          o('sat', '周六', 'zhōuliù', 'Saturday'),
          o('sun', '周日', 'zhōurì', 'Sunday'),
          o('both', '周六周日都行', 'zhōuliù zhōurì dōu xíng', 'both days'),
        ], 'sun'),
        time('time', 'b', w('几点见？', 'Jǐ diǎn jiàn?', 'What time are you meeting?'), '14:30'),
        choice('what', 'a', w('去做什么？', 'Qù zuò shénme?', 'What are you doing?'), [
          o('art', '看画展', 'kàn huàzhǎn', 'an art exhibition'),
          o('film', '看电影', 'kàn diànyǐng', 'a film'),
          o('concert', '听音乐会', 'tīng yīnyuèhuì', 'a concert'),
          o('shopping', '逛街', 'guàngjiē', 'shopping'),
        ], 'art'),
        choice('where', 'a', w('在哪儿见？', 'Zài nǎr jiàn?', 'Where are you meeting?'), [
          o('gallery', '美术馆门口', 'měishùguǎn ménkǒu', 'the gallery entrance'),
          o('museum', '博物馆门口', 'bówùguǎn ménkǒu', 'the museum entrance'),
          o('library', '图书馆门口', 'túshūguǎn ménkǒu', 'the library entrance'),
          o('subway', '地铁站', 'dìtiězhàn', 'the subway station'),
        ], 'gallery'),
        choice('tickets', 'a', w('票怎么办？', 'Piào zěnme bàn?', 'What about tickets?'), [
          o('bought', '她已经买好了', 'tā yǐjīng mǎihǎo le', 'she’s already bought them'),
          o('buy_own', '自己买', 'zìjǐ mǎi', 'buy your own'),
          o('free', '免费的', 'miǎnfèi de', 'it’s free'),
          o('door', '到门口再买', 'dào ménkǒu zài mǎi', 'buy them at the door'),
        ], 'bought'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🙏 帮忙、道歉、拒绝 Favours, apologies, saying no

const FAVOURS: ScenarioSpec = {
  id: 'sc-favours',
  kind: 'scenario',
  title: 'Favours, sorry and no',
  title_zh: '帮忙、道歉和拒绝',
  level: 'elementary',
  topic: 'Asking a favour, apologising and saying no',
  summary: 'Ask a favour, say sorry or turn someone down politely — and find out what the other person can and can’t do.',
  role_names: { a: 'You', b: 'Friend' },
  tutor_role: 'b',
  emoji: '🙏',
  category: 'social',
  roles: { a: w('你', 'nǐ', 'You'), b: w('朋友', 'péngyou', 'Friend') },
  setup: {
    a: w('你要请朋友帮忙、道歉，或者客气地拒绝她。', 'Nǐ yào qǐng péngyou bāngmáng, dàoqiàn, huòzhě kèqi de jùjué tā.', 'You need to ask a favour, apologise, or politely say no.'),
    b: w('你是他的朋友。按你的情况回答，记下他说的话。', 'Nǐ shì tā de péngyou. Àn nǐ de qíngkuàng huídá, jìxià tā shuō de huà.', 'You’re his friend. Answer from your situation and note what he tells you.'),
  },
  phrases: {
    a: [
      w('不好意思，能帮我一个忙吗？', 'Bù hǎoyìsi, néng bāng wǒ yí gè máng ma?', 'Sorry to bother you — could you do me a favour?'),
      w('你周六上午有时间吗？', 'Nǐ zhōuliù shàngwǔ yǒu shíjiān ma?', 'Do you have time on Saturday morning?'),
      w('太麻烦你了，谢谢！', 'Tài máfan nǐ le, xièxie!', 'Sorry for the trouble — thank you!'),
      w('对不起，我来晚了。', 'Duìbuqǐ, wǒ lái wǎn le.', 'Sorry I’m late.'),
      w('真不好意思，那天我有事。', 'Zhēn bù hǎoyìsi, nà tiān wǒ yǒu shì.', 'I’m really sorry, I’ve got something on that day.'),
      w('下次吧，下周二我可以帮你。', 'Xià cì ba, xià zhōu’èr wǒ kěyǐ bāng nǐ.', 'Maybe next time — I can help you next Tuesday.'),
      w('我请你吃饭吧。', 'Wǒ qǐng nǐ chīfàn ba.', 'Let me treat you to a meal.'),
    ],
    b: [
      w('没问题，什么事？', 'Méi wèntí, shénme shì?', 'Sure — what is it?'),
      w('没关系，别放在心上。', 'Méi guānxi, bié fàng zài xīn shang.', 'That’s fine, don’t worry about it.'),
      w('上午不行，我要上班。', 'Shàngwǔ bùxíng, wǒ yào shàngbān.', 'Not in the morning — I’m working.'),
      w('晚上七点以后可以。', 'Wǎnshang qī diǎn yǐhòu kěyǐ.', 'After 7 in the evening is fine.'),
      w('你别客气。', 'Nǐ bié kèqi.', 'Don’t mention it.'),
      w('真的不行吗？', 'Zhēn de bùxíng ma?', 'Really can’t you?'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('帮忙搬家', 'bāngmáng bānjiā', 'Help me move'),
      card: [
        l('请朋友周六帮你搬家。', 'Qǐng péngyou zhōuliù bāng nǐ bānjiā.', 'Ask your friend to help you move flat on Saturday.', '📦'),
        l('你搬到阳光小区。', 'Nǐ bān dào Yángguāng Xiǎoqū.', 'Say you’re moving to Sunshine Estate.', '🏠'),
        l('说你请她吃午饭。', 'Shuō nǐ qǐng tā chī wǔfàn.', 'Say you’ll treat her to lunch to say thanks.', '🍜'),
        l('问她什么时候能来。', 'Wèn tā shénme shíhou néng lái.', 'Find out when she can come.', '❓'),
      ],
      console: [
        l('周六上午不行，要带妈妈去医院看病。', 'Zhōuliù shàngwǔ bùxíng, yào dài māma qù yīyuàn kànbìng.', 'Saturday morning is no good — you’re taking your mum to the doctor’s.', '🏥'),
        l('下午两点以后可以。', 'Xiàwǔ liǎng diǎn yǐhòu kěyǐ.', 'You’re free after 2 pm.', '⏰'),
        l('周日你要去外地。', 'Zhōurì nǐ yào qù wàidì.', 'On Sunday you’re out of town.'),
      ],
      fields: [
        choice('favour', 'b', w('他要你帮什么忙？', 'Tā yào nǐ bāng shénme máng?', 'What favour does he need?'), [
          o('move', '搬家', 'bānjiā', 'moving flat'),
          o('computer', '修电脑', 'xiū diànnǎo', 'fixing his computer'),
          o('cat', '照顾猫', 'zhàogù māo', 'looking after his cat'),
          o('airport', '去机场接人', 'qù jīchǎng jiē rén', 'an airport pick-up'),
        ], 'move'),
        choice('where', 'b', w('他搬到哪儿？', 'Tā bān dào nǎr?', 'Where is he moving to?'), [
          o('sunshine', '阳光小区', 'Yángguāng Xiǎoqū', 'Sunshine Estate'),
          o('riverside', '江边花园', 'Jiāngbiān Huāyuán', 'Riverside Gardens'),
          o('renmin', '人民新村', 'Rénmín Xīncūn', 'People’s Village'),
          o('xuefu', '学府小区', 'Xuéfǔ Xiǎoqū', 'College Estate'),
        ], 'sunshine'),
        choice('thanks', 'b', w('他怎么谢你？', 'Tā zěnme xiè nǐ?', 'How will he thank you?'), [
          o('lunch', '请吃午饭', 'qǐng chī wǔfàn', 'lunch on him'),
          o('dinner', '请吃晚饭', 'qǐng chī wǎnfàn', 'dinner on him'),
          o('coffee', '请喝咖啡', 'qǐng hē kāfēi', 'coffee on him'),
          o('gift', '送礼物', 'sòng lǐwù', 'a present'),
        ], 'lunch'),
        choice('why_not', 'a', w('她为什么上午不行？', 'Tā wèishénme shàngwǔ bùxíng?', 'Why can’t she come in the morning?'), [
          o('hospital', '要带妈妈去医院', 'yào dài māma qù yīyuàn', 'she’s taking her mum to the doctor’s'),
          o('work', '要上班', 'yào shàngbān', 'she’s working'),
          o('class', '要上课', 'yào shàngkè', 'she has a class'),
          o('away', '要去外地', 'yào qù wàidì', 'she’s out of town'),
        ], 'hospital'),
        time('from', 'a', w('她几点以后能来？', 'Tā jǐ diǎn yǐhòu néng lái?', 'From what time can she come?'), '14:00'),
      ],
    },
    {
      id: 'r2',
      title: w('帮忙喂猫', 'bāngmáng wèi māo', 'Feed my cat'),
      card: [
        l('你十二号去旅行，十六号回来。', 'Nǐ shí’èr hào qù lǚxíng, shíliù hào huílái.', 'You’re going away on the 12th and coming back on the 16th.', '✈️'),
        l('请邻居每天帮你喂一次猫。', 'Qǐng línjū měitiān bāng nǐ wèi yí cì māo.', 'Ask your neighbour to feed your cat once a day.', '🐈'),
        l('钥匙放在保安那儿。', 'Yàoshi fàng zài bǎo’ān nàr.', 'Say the key is with the security guard.', '🔑'),
        l('问她哪天不方便、那天谁来。', 'Wèn tā nǎ tiān bù fāngbiàn, nà tiān shéi lái.', 'Find out if there’s a day she can’t do, and who will come instead.', '❓'),
      ],
      console: [
        l('你可以帮忙。', 'Nǐ kěyǐ bāngmáng.', 'You’re happy to help.'),
        l('十五号你要出差，那天不行。', 'Shíwǔ hào nǐ yào chūchāi, nà tiān bùxíng.', 'You’re away on business on the 15th, so not that day.', '📅'),
        l('那天让你儿子去喂。', 'Nà tiān ràng nǐ érzi qù wèi.', 'Your son can feed the cat that day.', '👦'),
      ],
      fields: [
        num('leave', 'b', w('他几号走？', 'Tā jǐ hào zǒu?', 'Which day does he leave?'), '12', HAO),
        num('back', 'b', w('他几号回来？', 'Tā jǐ hào huílái?', 'Which day is he back?'), '16', HAO),
        choice('key', 'b', w('钥匙在哪儿？', 'Yàoshi zài nǎr?', 'Where is the key?'), [
          o('guard', '保安那儿', 'bǎo’ān nàr', 'with the security guard'),
          o('mat', '门口的垫子下面', 'ménkǒu de diànzi xiàmiàn', 'under the doormat'),
          o('office', '物业办公室', 'wùyè bàngōngshì', 'at the management office'),
          o('neighbour', '对门邻居家', 'duìmén línjū jiā', 'with the neighbour opposite'),
        ], 'guard'),
        num('busy_day', 'a', w('她几号不能来？', 'Tā jǐ hào bù néng lái?', 'Which day can’t she come?'), '15', HAO),
        choice('instead', 'a', w('那天谁来喂猫？', 'Nà tiān shéi lái wèi māo?', 'Who feeds the cat that day?'), [
          o('son', '她儿子', 'tā érzi', 'her son'),
          o('husband', '她老公', 'tā lǎogōng', 'her husband'),
          o('mum', '她妈妈', 'tā māma', 'her mum'),
          o('guard', '保安', 'bǎo’ān', 'the security guard'),
        ], 'son'),
      ],
    },
    {
      id: 'r3',
      title: w('道歉：我要迟到了', 'dàoqiàn: wǒ yào chídào le', 'Sorry, I’ll be late'),
      card: [
        l('你约了朋友七点吃饭，但是你会晚二十分钟。', 'Nǐ yuē le péngyou qī diǎn chīfàn, dànshì nǐ huì wǎn èrshí fēnzhōng.', 'You’re meeting a friend for dinner at 7, but you’ll be 20 minutes late. Ring and apologise.', '⏰'),
        l('原因：地铁坏了。', 'Yuányīn: dìtiě huài le.', 'Explain the subway has broken down.', '🚇'),
        l('说今天你请客。', 'Shuō jīntiān nǐ qǐngkè.', 'Say dinner’s on you tonight.', '💴'),
        l('问她坐在哪儿。', 'Wèn tā zuò zài nǎr.', 'Find out where she’s sitting.', '❓'),
      ],
      console: [
        l('没关系，你先点菜。', 'Méi guānxi, nǐ xiān diǎn cài.', 'No problem — you’ll order first.'),
        l('你们在二楼，靠窗的十二号桌。', 'Nǐmen zài èr lóu, kào chuāng de shí’èr hào zhuō.', 'You’re on the 2nd floor, table 12 by the window.', '🪑'),
      ],
      fields: [
        num('late', 'b', w('他会晚多久？', 'Tā huì wǎn duōjiǔ?', 'How late will he be?'), '20', FENZHONG),
        choice('reason', 'b', w('为什么迟到？', 'Wèishénme chídào?', 'Why is he late?'), [
          o('subway', '地铁坏了', 'dìtiě huài le', 'the subway broke down'),
          o('traffic', '堵车', 'dǔchē', 'traffic jam'),
          o('overtime', '加班', 'jiābān', 'working late'),
          o('overslept', '睡过头了', 'shuì guò tóu le', 'he overslept'),
        ], 'subway'),
        choice('sorry', 'b', w('他怎么补偿？', 'Tā zěnme bǔcháng?', 'How does he make up for it?'), [
          o('treat', '今天他请客', 'jīntiān tā qǐngkè', 'dinner’s on him'),
          o('drinks', '他请喝饮料', 'tā qǐng hē yǐnliào', 'drinks on him'),
          o('coffee', '明天请喝咖啡', 'míngtiān qǐng hē kāfēi', 'coffee on him tomorrow'),
          o('gift', '送一个小礼物', 'sòng yí gè xiǎo lǐwù', 'a little present'),
        ], 'treat'),
        choice('floor', 'a', w('她在几楼？', 'Tā zài jǐ lóu?', 'Which floor is she on?'), [
          o('f1', '一楼', 'yī lóu', 'ground floor'),
          o('f2', '二楼', 'èr lóu', '2nd floor'),
          o('f3', '三楼', 'sān lóu', '3rd floor'),
        ], 'f2'),
        num('table', 'a', w('几号桌？', 'Jǐ hào zhuō?', 'Which table number?'), '12', w('号桌', 'hào zhuō', 'table')),
      ],
    },
    {
      id: 'r4',
      title: w('客气地拒绝', 'kèqi de jùjué', 'Saying no politely'),
      card: [
        l('同事要请你帮忙。问清楚是什么事、有多少、什么时候要。', 'Tóngshì yào qǐng nǐ bāngmáng. Wèn qīngchu shì shénme shì, yǒu duōshao, shénme shíhou yào.', 'A colleague is going to ask you a favour. Find out what it is, how much work it is and when it’s due.', '👂'),
        l('你不能帮：每个星期四晚上你要上中文课。', 'Nǐ bù néng bāng: měi gè xīngqīsì wǎnshang nǐ yào shàng Zhōngwén kè.', 'You can’t: you have a Chinese class every Thursday evening. Say sorry and explain.', '🙅'),
        l('说下周一你可以帮她。', 'Shuō xià zhōuyī nǐ kěyǐ bāng tā.', 'Offer to help next Monday instead.'),
      ],
      console: [
        l('你想请他周四晚上帮你翻译一份英文合同。', 'Nǐ xiǎng qǐng tā zhōusì wǎnshang bāng nǐ fānyì yí fèn Yīngwén hétong.', 'You want him to translate an English contract for you on Thursday evening.', '📄'),
        l('一共十页。', 'Yígòng shí yè.', 'It’s ten pages.'),
        l('很急，周五就要交。', 'Hěn jí, zhōuwǔ jiù yào jiāo.', 'It’s urgent — it’s due on Friday.', '⏰'),
      ],
      fields: [
        choice('favour', 'a', w('她要你帮什么忙？', 'Tā yào nǐ bāng shénme máng?', 'What favour does she want?'), [
          o('translate', '翻译合同', 'fānyì hétong', 'translate a contract'),
          o('email', '写英文邮件', 'xiě Yīngwén yóujiàn', 'write an English email'),
          o('cv', '改简历', 'gǎi jiǎnlì', 'edit her CV'),
          o('cover', '帮她上课', 'bāng tā shàngkè', 'cover her class'),
        ], 'translate'),
        num('pages', 'a', w('一共几页？', 'Yígòng jǐ yè?', 'How many pages?'), '10', w('页', 'yè', 'pages')),
        choice('deadline', 'a', w('什么时候要交？', 'Shénme shíhou yào jiāo?', 'When is it due?'), [
          o('thu', '周四', 'zhōusì', 'Thursday'),
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('mon', '下周一', 'xià zhōuyī', 'next Monday'),
        ], 'fri'),
        choice('reason', 'b', w('他为什么不能帮？', 'Tā wèishénme bù néng bāng?', 'Why can’t he help?'), [
          o('class', '要上中文课', 'yào shàng Zhōngwén kè', 'he has a Chinese class'),
          o('overtime', '要加班', 'yào jiābān', 'he’s working late'),
          o('gym', '要去健身', 'yào qù jiànshēn', 'he’s going to the gym'),
          o('date', '有约会', 'yǒu yuēhuì', 'he has a date'),
        ], 'class'),
        choice('offer', 'b', w('他说哪天可以帮？', 'Tā shuō nǎ tiān kěyǐ bāng?', 'When does he offer to help?'), [
          o('mon', '下周一', 'xià zhōuyī', 'next Monday'),
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('weekend', '这个周末', 'zhège zhōumò', 'this weekend'),
          o('never', '以后都不行', 'yǐhòu dōu bùxíng', 'never'),
        ], 'mon'),
      ],
    },
    {
      id: 'r5',
      title: w('借的东西坏了', 'jiè de dōngxi huài le', 'I broke what I borrowed'),
      card: [
        l('上周你借了朋友的自行车，车灯被你弄坏了。', 'Shàng zhōu nǐ jiè le péngyou de zìxíngchē, chēdēng bèi nǐ nònghuài le.', 'Last week you borrowed your friend’s bike and broke the light. Ring and apologise.', '🚲'),
        l('说你会修好再还给她。', 'Shuō nǐ huì xiūhǎo zài huán gěi tā.', 'Say you’ll get it fixed before you give it back.', '🔧'),
        l('问她哪天、几点方便。', 'Wèn tā nǎ tiān, jǐ diǎn fāngbiàn.', 'Find out which day and what time suit her.', '❓'),
      ],
      console: [
        l('没事，本来就有点儿旧了。', 'Méi shì, běnlái jiù yǒudiǎnr jiù le.', 'Never mind, it was getting old anyway.'),
        l('周三你不在家。', 'Zhōusān nǐ bú zài jiā.', 'You’re not home on Wednesday.', '📅'),
        l('周四晚上八点以后送过来吧。', 'Zhōusì wǎnshang bā diǎn yǐhòu sòng guòlái ba.', 'Bring it round on Thursday after 8 pm.', '⏰'),
      ],
      fields: [
        choice('item', 'b', w('他借了什么？', 'Tā jiè le shénme?', 'What did he borrow?'), [
          o('bike', '自行车', 'zìxíngchē', 'a bike'),
          o('ebike', '电动车', 'diàndòngchē', 'an e-bike'),
          o('camera', '相机', 'xiàngjī', 'a camera'),
          o('umbrella', '雨伞', 'yǔsǎn', 'an umbrella'),
        ], 'bike'),
        choice('broken', 'b', w('什么坏了？', 'Shénme huài le?', 'What broke?'), [
          o('light', '车灯', 'chēdēng', 'the light'),
          o('bell', '车铃', 'chēlíng', 'the bell'),
          o('brake', '刹车', 'shāchē', 'the brakes'),
          o('lock', '车锁', 'chēsuǒ', 'the lock'),
        ], 'light'),
        choice('fix', 'b', w('他打算怎么办？', 'Tā dǎsuàn zěnme bàn?', 'What will he do about it?'), [
          o('repair', '修好再还', 'xiūhǎo zài huán', 'fix it, then return it'),
          o('new', '买一个新的', 'mǎi yí gè xīn de', 'buy a new one'),
          o('money', '给她钱', 'gěi tā qián', 'pay her'),
          o('as_is', '直接还', 'zhíjiē huán', 'return it as it is'),
        ], 'repair'),
        choice('day', 'a', w('哪天还？', 'Nǎ tiān huán?', 'Which day should he bring it back?'), [
          o('wed', '周三', 'zhōusān', 'Wednesday'),
          o('thu', '周四', 'zhōusì', 'Thursday'),
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
        ], 'thu'),
        time('time', 'a', w('几点以后？', 'Jǐ diǎn yǐhòu?', 'After what time?'), '20:00'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🎂 生日和礼物 Birthdays & gifts

const BIRTHDAY: ScenarioSpec = {
  id: 'sc-birthday',
  kind: 'scenario',
  title: 'Birthdays and gifts',
  title_zh: '过生日和送礼物',
  level: 'elementary',
  topic: 'Birthdays and gifts',
  summary: 'Birthday invitations, presents and wishes: the date, the time, the place, the gift — and which presents not to give.',
  role_names: { a: 'You', b: 'Friend' },
  tutor_role: 'b',
  emoji: '🎂',
  category: 'social',
  roles: { a: w('你', 'nǐ', 'You'), b: w('朋友', 'péngyou', 'Friend') },
  setup: {
    a: w('有人过生日。问清楚时间地点，说说你的礼物和安排。', 'Yǒu rén guò shēngrì. Wèn qīngchu shíjiān dìdiǎn, shuōshuo nǐ de lǐwù hé ānpái.', 'Someone has a birthday. Find out when and where, and tell her about your gift and plans.'),
    b: w('说到过生日。告诉他时间地点，记下他的礼物和安排。', 'Shuō dào guò shēngrì. Gàosu tā shíjiān dìdiǎn, jìxià tā de lǐwù hé ānpái.', 'It’s about a birthday. Tell him when and where, and note his gift and plans.'),
  },
  phrases: {
    a: [
      w('祝你生日快乐！', 'Zhù nǐ shēngrì kuàilè!', 'Happy birthday!'),
      w('一点儿小礼物，希望你喜欢。', 'Yìdiǎnr xiǎo lǐwù, xīwàng nǐ xǐhuan.', 'Just a little something — I hope you like it.'),
      w('你的生日是几月几号？', 'Nǐ de shēngrì shì jǐ yuè jǐ hào?', 'When’s your birthday?'),
      w('生日会几点开始？', 'Shēngrì huì jǐ diǎn kāishǐ?', 'What time does the party start?'),
      w('我可能晚一点儿到。', 'Wǒ kěnéng wǎn yìdiǎnr dào.', 'I might be a bit late.'),
      w('送什么好呢？', 'Sòng shénme hǎo ne?', 'What would make a good present?'),
      w('你今年多大了？', 'Nǐ jīnnián duō dà le?', 'How old are you this year?'),
    ],
    b: [
      w('下周六是我的生日，来我家吃饭吧！', 'Xià zhōuliù shì wǒ de shēngrì, lái wǒ jiā chīfàn ba!', 'It’s my birthday next Saturday — come over for dinner!'),
      w('你太客气了！', 'Nǐ tài kèqi le!', 'You shouldn’t have!'),
      w('人来就好，不用带礼物。', 'Rén lái jiù hǎo, búyòng dài lǐwù.', 'Just come — no need for a present.'),
      w('别送梨，分梨听起来像分离。', 'Bié sòng lí, fēn lí tīng qǐlái xiàng fēnlí.', 'Don’t give pears — sharing a pear sounds like “parting”.'),
      w('过生日要吃长寿面。', 'Guò shēngrì yào chī chángshòumiàn.', 'On your birthday you eat long-life noodles.'),
      w('谢谢，我很喜欢！', 'Xièxie, wǒ hěn xǐhuan!', 'Thank you, I love it!'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('生日派对', 'shēngrì pàiduì', 'The birthday party'),
      card: [
        l('朋友请你去她的生日派对。问日期、时间、地址。', 'Péngyou qǐng nǐ qù tā de shēngrì pàiduì. Wèn rìqī, shíjiān, dìzhǐ.', 'Your friend is inviting you to her birthday party. Find out the date, time and address.', '🎉'),
        l('说你会带一个蛋糕和一束花。', 'Shuō nǐ huì dài yí gè dàngāo hé yí shù huā.', 'Say you’ll bring a cake and some flowers.', '🎁'),
        l('你要上班，七点半才能到。', 'Nǐ yào shàngbān, qī diǎn bàn cái néng dào.', 'You’re working, so you can’t get there until 7:30.', '⏰'),
      ],
      console: [
        l('你的生日是三月十八号，星期六。', 'Nǐ de shēngrì shì sānyuè shíbā hào, xīngqīliù.', 'Your birthday is Saturday 18 March.', '📅'),
        l('派对晚上七点开始，在你家。', 'Pàiduì wǎnshang qī diǎn kāishǐ, zài nǐ jiā.', 'The party starts at 7 pm at your place.', '⏰'),
        l('你家在阳光小区五号楼。', 'Nǐ jiā zài Yángguāng Xiǎoqū wǔ hào lóu.', 'You live in Building 5, Sunshine Estate.', '🏠'),
      ],
      fields: [
        choice('date', 'a', w('她的生日是哪天？', 'Tā de shēngrì shì nǎ tiān?', 'When is her birthday?'), [
          o('m3d18', '三月十八号', 'sānyuè shíbā hào', '18 March'),
          o('m3d8', '三月八号', 'sānyuè bā hào', '8 March'),
          o('m4d18', '四月十八号', 'sìyuè shíbā hào', '18 April'),
          o('m10d18', '十月十八号', 'shíyuè shíbā hào', '18 October'),
        ], 'm3d18'),
        time('start', 'a', w('派对几点开始？', 'Pàiduì jǐ diǎn kāishǐ?', 'What time does the party start?'), '19:00'),
        num('building', 'a', w('她家在几号楼？', 'Tā jiā zài jǐ hào lóu?', 'Which building does she live in?'), '5', w('号楼', 'hào lóu', 'building')),
        multi('gifts', 'b', w('他带什么？', 'Tā dài shénme?', 'What is he bringing?'), [
          o('cake', '蛋糕', 'dàngāo', 'a cake'),
          o('flowers', '花', 'huā', 'flowers'),
          o('wine', '红酒', 'hóngjiǔ', 'wine'),
          o('chocolate', '巧克力', 'qiǎokèlì', 'chocolates'),
        ], ['cake', 'flowers']),
        time('arrive', 'b', w('他几点到？', 'Tā jǐ diǎn dào?', 'What time will he arrive?'), '19:30'),
      ],
    },
    {
      id: 'r2',
      title: w('送围巾', 'sòng wéijīn', 'Giving a scarf'),
      card: [
        l('今天是朋友的生日。祝她生日快乐，送她礼物：一条红色的围巾。', 'Jīntiān shì péngyou de shēngrì. Zhù tā shēngrì kuàilè, sòng tā lǐwù: yì tiáo hóngsè de wéijīn.', 'It’s your friend’s birthday. Wish her happy birthday and give her your present: a red scarf.', '🧣'),
        l('说如果不喜欢颜色，可以去换。', 'Shuō rúguǒ bù xǐhuan yánsè, kěyǐ qù huàn.', 'Say she can exchange it if she doesn’t like the colour.'),
        l('问她今年多大、今天晚上怎么过。', 'Wèn tā jīnnián duō dà, jīntiān wǎnshang zěnme guò.', 'Ask how old she is and how she’s celebrating tonight.', '❓'),
      ],
      console: [
        l('你太客气了，谢谢！', 'Nǐ tài kèqi le, xièxie!', 'You shouldn’t have — thank you!'),
        l('你今年三十岁。', 'Nǐ jīnnián sānshí suì.', 'You’re 30 this year.', '🎂'),
        l('今天晚上和家人去吃烤鸭。', 'Jīntiān wǎnshang hé jiārén qù chī kǎoyā.', 'Tonight you’re having roast duck with your family.', '🦆'),
        l('周末再跟朋友去唱歌。', 'Zhōumò zài gēn péngyou qù chàng gē.', 'At the weekend you’re going to karaoke with friends.'),
      ],
      fields: [
        choice('gift', 'b', w('他送什么？', 'Tā sòng shénme?', 'What is his present?'), [
          o('scarf', '围巾', 'wéijīn', 'a scarf'),
          o('hat', '帽子', 'màozi', 'a hat'),
          o('gloves', '手套', 'shǒutào', 'gloves'),
          o('wallet', '钱包', 'qiánbāo', 'a wallet'),
        ], 'scarf'),
        choice('colour', 'b', w('什么颜色？', 'Shénme yánsè?', 'What colour?'), [
          o('red', '红色', 'hóngsè', 'red'),
          o('white', '白色', 'báisè', 'white'),
          o('grey', '灰色', 'huīsè', 'grey'),
          o('blue', '蓝色', 'lánsè', 'blue'),
        ], 'red'),
        num('age', 'a', w('她今年多大？', 'Tā jīnnián duō dà?', 'How old is she this year?'), '30', SUI),
        choice('tonight', 'a', w('她今天晚上做什么？', 'Tā jīntiān wǎnshang zuò shénme?', 'What is she doing tonight?'), [
          o('duck', '和家人吃烤鸭', 'hé jiārén chī kǎoyā', 'roast duck with her family'),
          o('karaoke', '和朋友唱歌', 'hé péngyou chàng gē', 'karaoke with friends'),
          o('noodles', '在家吃面条', 'zài jiā chī miàntiáo', 'noodles at home'),
          o('film', '去看电影', 'qù kàn diànyǐng', 'a film'),
        ], 'duck'),
      ],
    },
    {
      id: 'r3',
      title: w('奶奶八十大寿', 'nǎinai bāshí dàshòu', 'Grandma’s 80th'),
      card: [
        l('朋友的奶奶要过八十大寿，请你去。问哪天、几点。', 'Péngyou de nǎinai yào guò bāshí dàshòu, qǐng nǐ qù. Wèn nǎ tiān, jǐ diǎn.', 'Your friend’s grandma is turning 80 and you’re invited. Find out which day and what time.', '👵'),
        l('你和女朋友一起去。', 'Nǐ hé nǚpéngyou yìqǐ qù.', 'Say you’ll come with your girlfriend.'),
        l('你想送一个漂亮的钟。告诉她，问送什么好。', 'Nǐ xiǎng sòng yí gè piàoliang de zhōng. Gàosu tā, wèn sòng shénme hǎo.', 'You were planning to give a nice clock. Tell her, and ask what would make a good present.', '🎁'),
      ],
      console: [
        l('奶奶的寿宴在下周日中午十二点。', 'Nǎinai de shòuyàn zài xià zhōurì zhōngwǔ shí’èr diǎn.', 'Grandma’s birthday banquet is next Sunday at 12 noon.', '📅'),
        l('在江边酒店三楼。', 'Zài Jiāngbiān Jiǔdiàn sān lóu.', 'It’s on the 3rd floor of the Riverside Hotel.'),
        l('送礼的忌讳：钟、伞、鞋都不能送。', 'Sònglǐ de jìhuì: zhōng, sǎn, xié dōu bù néng sòng.', 'Gift taboos: never give a clock, an umbrella or shoes.', '⚠️'),
        l('送茶叶吧，奶奶喜欢喝茶。', 'Sòng cháyè ba, nǎinai xǐhuan hē chá.', 'Suggest tea leaves — Grandma loves tea.', '🍵'),
      ],
      fields: [
        choice('day', 'a', w('哪天？', 'Nǎ tiān?', 'Which day?'), [
          o('this_sat', '这周六', 'zhè zhōuliù', 'this Saturday'),
          o('this_sun', '这周日', 'zhè zhōurì', 'this Sunday'),
          o('next_sat', '下周六', 'xià zhōuliù', 'next Saturday'),
          o('next_sun', '下周日', 'xià zhōurì', 'next Sunday'),
        ], 'next_sun'),
        time('time', 'a', w('几点？', 'Jǐ diǎn?', 'What time?'), '12:00'),
        choice('good_gift', 'a', w('她说送什么好？', 'Tā shuō sòng shénme hǎo?', 'What does she say to give?'), [
          o('tea', '茶叶', 'cháyè', 'tea leaves'),
          o('clock', '钟', 'zhōng', 'a clock'),
          o('umbrella', '伞', 'sǎn', 'an umbrella'),
          o('shoes', '鞋', 'xié', 'shoes'),
        ], 'tea'),
        choice('his_gift', 'b', w('他本来想送什么？', 'Tā běnlái xiǎng sòng shénme?', 'What was he planning to give?'), [
          o('clock', '钟', 'zhōng', 'a clock'),
          o('umbrella', '伞', 'sǎn', 'an umbrella'),
          o('shoes', '鞋', 'xié', 'shoes'),
          o('fruit', '水果', 'shuǐguǒ', 'fruit'),
        ], 'clock'),
        choice('with', 'b', w('他和谁一起来？', 'Tā hé shéi yìqǐ lái?', 'Who is he coming with?'), [
          o('girlfriend', '女朋友', 'nǚpéngyou', 'his girlfriend'),
          o('colleague', '同事', 'tóngshì', 'a colleague'),
          o('mum', '妈妈', 'māma', 'his mum'),
          o('alone', '一个人', 'yí gè rén', 'alone'),
        ], 'girlfriend'),
      ],
    },
    {
      id: 'r4',
      title: w('生日惊喜', 'shēngrì jīngxǐ', 'A surprise party'),
      card: [
        l('你在给朋友小林办一个生日惊喜派对：二十二号星期五晚上八点，在你家。', 'Nǐ zài gěi péngyou Xiǎo Lín bàn yí gè shēngrì jīngxǐ pàiduì: èrshí’èr hào xīngqīwǔ wǎnshang bā diǎn, zài nǐ jiā.', 'You’re organising a surprise party for your friend Xiao Lin: Friday the 22nd, 8 pm, at your place. Tell her.', '🎉'),
        l('每个人出五十块，一起买礼物。', 'Měi gè rén chū wǔshí kuài, yìqǐ mǎi lǐwù.', 'Everyone chips in ¥50 for a joint present.', '💴'),
        l('请她订蛋糕。问她订什么蛋糕、几点能到。', 'Qǐng tā dìng dàngāo. Wèn tā dìng shénme dàngāo, jǐ diǎn néng dào.', 'Ask her to order the cake. Find out what kind and what time she’ll get there.', '❓'),
      ],
      console: [
        l('好啊，你来订蛋糕。', 'Hǎo a, nǐ lái dìng dàngāo.', 'Sure — you’ll order the cake.', '🎂'),
        l('小林最喜欢巧克力的。', 'Xiǎo Lín zuì xǐhuan qiǎokèlì de.', 'Xiao Lin loves chocolate cake.'),
        l('那天你七点半下班，大概八点二十到。', 'Nà tiān nǐ qī diǎn bàn xiàbān, dàgài bā diǎn èrshí dào.', 'You finish work at 7:30 that day, so you’ll get there about 8:20.', '⏰'),
      ],
      fields: [
        num('date', 'b', w('几号？', 'Jǐ hào?', 'Which date?'), '22', HAO),
        choice('where', 'b', w('在哪儿？', 'Zài nǎr?', 'Where?'), [
          o('his', '他家', 'tā jiā', 'his place'),
          o('lin', '小林家', 'Xiǎo Lín jiā', 'Xiao Lin’s place'),
          o('restaurant', '饭店', 'fàndiàn', 'a restaurant'),
          o('bar', '酒吧', 'jiǔbā', 'a bar'),
        ], 'his'),
        num('each', 'b', w('每人出多少钱？', 'Měi rén chū duōshao qián?', 'How much does each person chip in?'), '50', YUAN),
        choice('cake', 'a', w('订什么蛋糕？', 'Dìng shénme dàngāo?', 'What kind of cake?'), [
          o('chocolate', '巧克力的', 'qiǎokèlì de', 'chocolate'),
          o('fruit', '水果的', 'shuǐguǒ de', 'fruit'),
          o('matcha', '抹茶的', 'mǒchá de', 'matcha'),
          o('cheese', '芝士的', 'zhīshì de', 'cheesecake'),
        ], 'chocolate'),
        time('arrive', 'a', w('她几点到？', 'Tā jǐ diǎn dào?', 'What time will she get there?'), '20:20'),
      ],
    },
    {
      id: 'r5',
      title: w('你过生日', 'nǐ guò shēngrì', 'It’s your birthday'),
      card: [
        l('今天是你的生日，你三十五岁了。朋友打电话来。', 'Jīntiān shì nǐ de shēngrì, nǐ sānshíwǔ suì le. Péngyou dǎ diànhuà lái.', 'It’s your 35th birthday and your friend rings. Tell her how old you are.', '🎂'),
        l('你和同事晚上六点半去吃川菜，请她一起来。', 'Nǐ hé tóngshì wǎnshang liù diǎn bàn qù chī Chuāncài, qǐng tā yìqǐ lái.', 'You’re having Sichuan food with colleagues at 6:30 this evening — invite her.', '🌶️'),
        l('问她能不能来。', 'Wèn tā néng bu néng lái.', 'Find out whether she can come.', '❓'),
      ],
      console: [
        l('祝他生日快乐！', 'Zhù tā shēngrì kuàilè!', 'Wish him happy birthday!', '🎉'),
        l('今天晚上你要加班，去不了。', 'Jīntiān wǎnshang nǐ yào jiābān, qù bu liǎo.', 'You’re working late tonight, so you can’t come.'),
        l('你给他买了一本中文小说，明天中午送过去。', 'Nǐ gěi tā mǎi le yì běn Zhōngwén xiǎoshuō, míngtiān zhōngwǔ sòng guòqù.', 'You’ve bought him a Chinese novel and will drop it round tomorrow lunchtime.', '📖'),
      ],
      fields: [
        num('age', 'b', w('他今年多大？', 'Tā jīnnián duō dà?', 'How old is he?'), '35', SUI),
        time('dinner', 'b', w('几点吃饭？', 'Jǐ diǎn chīfàn?', 'What time is dinner?'), '18:30'),
        choice('food', 'b', w('吃什么菜？', 'Chī shénme cài?', 'What kind of food?'), [
          o('sichuan', '川菜', 'Chuāncài', 'Sichuan'),
          o('hunan', '湘菜', 'Xiāngcài', 'Hunan'),
          o('cantonese', '粤菜', 'Yuècài', 'Cantonese'),
          o('dongbei', '东北菜', 'Dōngběicài', 'north-eastern'),
        ], 'sichuan'),
        choice('present', 'a', w('她送什么？', 'Tā sòng shénme?', 'What is her present?'), [
          o('novel', '中文小说', 'Zhōngwén xiǎoshuō', 'a Chinese novel'),
          o('dictionary', '词典', 'cídiǎn', 'a dictionary'),
          o('cup', '茶杯', 'chábēi', 'a teacup'),
          o('scarf', '围巾', 'wéijīn', 'a scarf'),
        ], 'novel'),
        choice('why', 'a', w('她为什么不能来？', 'Tā wèishénme bù néng lái?', 'Why can’t she come?'), [
          o('overtime', '要加班', 'yào jiābān', 'she’s working late'),
          o('ill', '生病了', 'shēngbìng le', 'she’s ill'),
          o('trip', '要出差', 'yào chūchāi', 'she’s away on business'),
          o('kids', '要接孩子', 'yào jiē háizi', 'she’s picking up her child'),
        ], 'overtime'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🌦️ 天气和穿衣 Weather & what to wear

const WEATHER: ScenarioSpec = {
  id: 'sc-weather',
  kind: 'scenario',
  title: 'Weather and what to wear',
  title_zh: '天气和穿衣',
  level: 'elementary',
  topic: 'Weather and clothes',
  summary: 'Say where you’re going and when; she reads the forecast and tells you what to wear and bring.',
  role_names: { a: 'Traveller', b: 'Friend with the forecast' },
  tutor_role: 'b',
  emoji: '🌦️',
  category: 'seasons',
  roles: { a: w('出门的人', 'chūmén de rén', 'Traveller'), b: w('看天气预报的朋友', 'kàn tiānqì yùbào de péngyou', 'Friend with the forecast') },
  setup: {
    a: w('你要出门。告诉朋友你去哪儿、什么时候去，问天气和穿什么。', 'Nǐ yào chūmén. Gàosu péngyou nǐ qù nǎr, shénme shíhou qù, wèn tiānqì hé chuān shénme.', 'You’re heading out. Tell your friend where and when, and ask about the weather and what to wear.'),
    b: w('你手机上有天气预报。听他去哪儿，告诉他天气，建议他穿什么、带什么。', 'Nǐ shǒujī shang yǒu tiānqì yùbào. Tīng tā qù nǎr, gàosu tā tiānqì, jiànyì tā chuān shénme, dài shénme.', 'You have the forecast on your phone. Find out where he’s going, then tell him the weather and what to wear and bring.'),
  },
  phrases: {
    a: [
      w('明天天气怎么样？', 'Míngtiān tiānqì zěnmeyàng?', 'What’s the weather like tomorrow?'),
      w('会下雨吗？', 'Huì xià yǔ ma?', 'Will it rain?'),
      w('最高气温多少度？', 'Zuì gāo qìwēn duōshao dù?', 'What’s the top temperature?'),
      w('我要穿什么？', 'Wǒ yào chuān shénme?', 'What should I wear?'),
      w('我下周去海边。', 'Wǒ xià zhōu qù hǎibiān.', 'I’m going to the beach next week.'),
      w('要带墨镜吗？', 'Yào dài mòjìng ma?', 'Do I need sunglasses?'),
    ],
    b: [
      w('明天要下雨，别忘了带伞。', 'Míngtiān yào xià yǔ, bié wàng le dài sǎn.', 'It’s going to rain tomorrow — don’t forget your umbrella.'),
      w('白天二十六度，晚上比较冷。', 'Báitiān èrshíliù dù, wǎnshang bǐjiào lěng.', '26 degrees in the day, but cooler at night.'),
      w('零下十五度，冷死了！', 'Língxià shíwǔ dù, lěng sǐ le!', 'Minus fifteen — it’s freezing!'),
      w('下午有大风。', 'Xiàwǔ yǒu dà fēng.', 'It’ll be very windy this afternoon.'),
      w('早晚温差大，多穿点儿。', 'Zǎowǎn wēnchā dà, duō chuān diǎnr.', 'Mornings and evenings are much colder — wear an extra layer.'),
      w('太阳很大，要涂防晒霜。', 'Tàiyáng hěn dà, yào tú fángshàishuāng.', 'The sun’s strong — put on sun cream.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('周末爬山', 'zhōumò pá shān', 'A weekend hike'),
      card: [
        l('你周日要去爬山。', 'Nǐ zhōurì yào qù pá shān.', 'You’re going hiking on Sunday. Tell her.', '⛰️'),
        l('问那天天气怎么样、最高几度。', 'Wèn nà tiān tiānqì zěnmeyàng, zuì gāo jǐ dù.', 'Ask what the weather will be like that day and how warm it will get.', '❓'),
        l('问要带什么。', 'Wèn yào dài shénme.', 'Ask what you should take.'),
      ],
      console: [
        l('周六：晴，最高二十八度。带帽子和防晒霜。', 'Zhōuliù: qíng, zuì gāo èrshíbā dù. Dài màozi hé fángshàishuāng.', 'Saturday: sunny, up to 28°C. Take a hat and sun cream.', '☀️'),
        l('周日：上午阴，下午雷阵雨，最高二十二度。', 'Zhōurì: shàngwǔ yīn, xiàwǔ léizhènyǔ, zuì gāo èrshí’èr dù.', 'Sunday: cloudy in the morning, thunderstorms in the afternoon, up to 22°C.', '⛈️'),
        l('周日山上风大，带伞和外套。', 'Zhōurì shān shang fēng dà, dài sǎn hé wàitào.', 'Sunday: windy up the mountain — take an umbrella and a jacket.'),
      ],
      fields: [
        choice('activity', 'b', w('他要去做什么？', 'Tā yào qù zuò shénme?', 'What is he going to do?'), [
          o('hike', '爬山', 'pá shān', 'hiking'),
          o('beach', '去海边', 'qù hǎibiān', 'the beach'),
          o('picnic', '野餐', 'yěcān', 'a picnic'),
          o('shopping', '逛街', 'guàngjiē', 'shopping'),
        ], 'hike'),
        choice('day', 'b', w('哪天去？', 'Nǎ tiān qù?', 'Which day?'), [
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('sat', '周六', 'zhōuliù', 'Saturday'),
          o('sun', '周日', 'zhōurì', 'Sunday'),
        ], 'sun'),
        choice('afternoon', 'a', w('那天下午天气怎么样？', 'Nà tiān xiàwǔ tiānqì zěnmeyàng?', 'What’s the weather that afternoon?'), [
          o('storm', '雷阵雨', 'léizhènyǔ', 'thunderstorms'),
          o('sunny', '晴天', 'qíngtiān', 'sunny'),
          o('cloudy', '阴天', 'yīntiān', 'cloudy'),
          o('snow', '下雪', 'xià xuě', 'snow'),
        ], 'storm'),
        num('high', 'a', w('最高几度？', 'Zuì gāo jǐ dù?', 'What’s the top temperature?'), '22', DU),
        multi('bring', 'a', w('要带什么？', 'Yào dài shénme?', 'What should he take?'), [
          o('umbrella', '伞', 'sǎn', 'an umbrella'),
          o('jacket', '外套', 'wàitào', 'a jacket'),
          o('hat', '帽子', 'màozi', 'a hat'),
          o('suncream', '防晒霜', 'fángshàishuāng', 'sun cream'),
          o('swimsuit', '泳衣', 'yǒngyī', 'swimming things'),
        ], ['umbrella', 'jacket']),
      ],
    },
    {
      id: 'r2',
      title: w('去北方出差', 'qù běifāng chūchāi', 'A business trip up north'),
      card: [
        l('下周一你去哈尔滨出差，待三天。', 'Xià zhōuyī nǐ qù Hā’ěrbīn chūchāi, dāi sān tiān.', 'Next Monday you’re going to Harbin on business for three days. Tell her.', '✈️'),
        l('问那儿天气怎么样、晚上多冷。', 'Wèn nàr tiānqì zěnmeyàng, wǎnshang duō lěng.', 'Ask what the weather is like there and how cold it gets at night.', '❓'),
        l('问要穿什么。', 'Wèn yào chuān shénme.', 'Ask what to wear.'),
      ],
      console: [
        l('哈尔滨：下雪，白天零下十五度，晚上零下二十五度。穿羽绒服，戴帽子和手套。', 'Hā’ěrbīn: xià xuě, báitiān língxià shíwǔ dù, wǎnshang língxià èrshíwǔ dù. Chuān yǔróngfú, dài màozi hé shǒutào.', 'Harbin: snow, −15°C by day, −25°C at night. Wear a down coat, a hat and gloves.', '❄️'),
        l('昆明：晴，白天二十度，晚上八度。带一件外套。', 'Kūnmíng: qíng, báitiān èrshí dù, wǎnshang bā dù. Dài yí jiàn wàitào.', 'Kunming: sunny, 20°C by day, 8°C at night. Take a jacket.', '☀️'),
        l('广州：小雨，十八到二十四度。带伞。', 'Guǎngzhōu: xiǎo yǔ, shíbā dào èrshísì dù. Dài sǎn.', 'Guangzhou: light rain, 18–24°C. Take an umbrella.', '🌧️'),
      ],
      fields: [
        choice('city', 'b', w('他去哪儿？', 'Tā qù nǎr?', 'Where is he going?'), [
          o('harbin', '哈尔滨', 'Hā’ěrbīn', 'Harbin'),
          o('kunming', '昆明', 'Kūnmíng', 'Kunming'),
          o('guangzhou', '广州', 'Guǎngzhōu', 'Guangzhou'),
        ], 'harbin'),
        num('days', 'b', w('他去几天？', 'Tā qù jǐ tiān?', 'How many days?'), '3', TIAN),
        choice('weather', 'a', w('那儿天气怎么样？', 'Nàr tiānqì zěnmeyàng?', 'What’s the weather there?'), [
          o('snow', '下雪', 'xià xuě', 'snow'),
          o('sunny', '晴天', 'qíngtiān', 'sunny'),
          o('rain', '小雨', 'xiǎo yǔ', 'light rain'),
          o('wind', '刮大风', 'guā dà fēng', 'strong wind'),
        ], 'snow'),
        num('night', 'a', w('晚上几度？', 'Wǎnshang jǐ dù?', 'Night-time temperature (use − for below zero)?'), '-25', DU),
        multi('wear', 'a', w('要穿戴什么？', 'Yào chuāndài shénme?', 'What should he wear?'), [
          o('down', '羽绒服', 'yǔróngfú', 'a down coat'),
          o('hat', '帽子', 'màozi', 'a hat'),
          o('gloves', '手套', 'shǒutào', 'gloves'),
          o('jacket', '薄外套', 'báo wàitào', 'a light jacket'),
          o('umbrella', '伞', 'sǎn', 'an umbrella'),
        ], ['down', 'hat', 'gloves']),
      ],
    },
    {
      id: 'r3',
      title: w('海边度假遇到台风', 'hǎibiān dùjià yùdào táifēng', 'A beach holiday and a typhoon'),
      card: [
        l('你周四飞三亚度假，住五个晚上。', 'Nǐ zhōusì fēi Sānyà dùjià, zhù wǔ gè wǎnshang.', 'You’re flying to Sanya on Thursday for a holiday, staying five nights. Tell her.', '🏖️'),
        l('你想去潜水。', 'Nǐ xiǎng qù qiánshuǐ.', 'Say you want to go diving.', '🤿'),
        l('问出发那天天气怎么样。', 'Wèn chūfā nà tiān tiānqì zěnmeyàng.', 'Ask what the weather will be like on the day you fly.', '❓'),
      ],
      console: [
        l('三亚这周的天气预报：', 'Sānyà zhè zhōu de tiānqì yùbào:', 'Sanya this week:', '📱'),
        l('周三：晴，三十二度。', 'Zhōusān: qíng, sānshí’èr dù.', 'Wednesday: sunny, 32°C.', '☀️'),
        l('周四到周五：台风，大雨，航班可能取消。', 'Zhōusì dào zhōuwǔ: táifēng, dà yǔ, hángbān kěnéng qǔxiāo.', 'Thursday to Friday: typhoon, heavy rain, flights may be cancelled.', '🌀'),
        l('周六以后：晴，三十度。建议改到周六去。', 'Zhōuliù yǐhòu: qíng, sānshí dù. Jiànyì gǎi dào zhōuliù qù.', 'From Saturday: sunny, 30°C. Suggest going on Saturday instead.'),
        l('太阳很大，一定要带防晒霜。', 'Tàiyáng hěn dà, yídìng yào dài fángshàishuāng.', 'The sun is strong — sun cream is a must.', '🧴'),
      ],
      fields: [
        choice('day', 'b', w('他哪天出发？', 'Tā nǎ tiān chūfā?', 'Which day does he set off?'), [
          o('wed', '周三', 'zhōusān', 'Wednesday'),
          o('thu', '周四', 'zhōusì', 'Thursday'),
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('sat', '周六', 'zhōuliù', 'Saturday'),
        ], 'thu'),
        num('nights', 'b', w('住几个晚上？', 'Zhù jǐ gè wǎnshang?', 'How many nights?'), '5', w('晚', 'wǎn', 'nights')),
        choice('activity', 'b', w('他想做什么？', 'Tā xiǎng zuò shénme?', 'What does he want to do?'), [
          o('diving', '潜水', 'qiánshuǐ', 'diving'),
          o('surfing', '冲浪', 'chōnglàng', 'surfing'),
          o('hiking', '爬山', 'pá shān', 'hiking'),
          o('shopping', '购物', 'gòuwù', 'shopping'),
        ], 'diving'),
        choice('weather', 'a', w('出发那天天气怎么样？', 'Chūfā nà tiān tiānqì zěnmeyàng?', 'What’s the weather on the day he flies?'), [
          o('typhoon', '台风', 'táifēng', 'a typhoon'),
          o('sunny', '晴天', 'qíngtiān', 'sunny'),
          o('fog', '大雾', 'dà wù', 'thick fog'),
          o('snow', '下雪', 'xià xuě', 'snow'),
        ], 'typhoon'),
        choice('new_day', 'a', w('她建议改到哪天？', 'Tā jiànyì gǎi dào nǎ tiān?', 'Which day does she suggest instead?'), [
          o('wed', '周三', 'zhōusān', 'Wednesday'),
          o('fri', '周五', 'zhōuwǔ', 'Friday'),
          o('sat', '周六', 'zhōuliù', 'Saturday'),
          o('sun', '周日', 'zhōurì', 'Sunday'),
        ], 'sat'),
      ],
    },
    {
      id: 'r4',
      title: w('北京的春天', 'Běijīng de chūntiān', 'Spring in Beijing'),
      card: [
        l('下周你爸爸妈妈来北京玩，待五天。', 'Xià zhōu nǐ bàba māma lái Běijīng wán, dāi wǔ tiān.', 'Your parents are visiting Beijing next week for five days. Tell her.', '👫'),
        l('现在是四月。问北京晚上多冷、有没有什么特别的天气。', 'Xiànzài shì sìyuè. Wèn Běijīng wǎnshang duō lěng, yǒu méiyǒu shénme tèbié de tiānqì.', 'It’s April. Ask how cold Beijing gets at night and whether there’s any unusual weather.', '❓'),
        l('问他们要带什么。', 'Wèn tāmen yào dài shénme.', 'Ask what they should pack.'),
      ],
      console: [
        l('北京四月早晚温差大。', 'Běijīng sìyuè zǎowǎn wēnchā dà.', 'In April, Beijing is much colder in the mornings and evenings.', '🌡️'),
        l('白天二十度，晚上只有八度。', 'Báitiān èrshí dù, wǎnshang zhǐ yǒu bā dù.', '20°C by day, only 8°C at night.'),
        l('下周三可能有沙尘暴，要戴口罩。', 'Xià zhōusān kěnéng yǒu shāchénbào, yào dài kǒuzhào.', 'There may be a sandstorm next Wednesday — wear a mask.', '😷'),
        l('穿薄毛衣，再带一件外套就行。', 'Chuān báo máoyī, zài dài yí jiàn wàitào jiù xíng.', 'A thin jumper plus a jacket will do.'),
      ],
      fields: [
        choice('who', 'b', w('谁来北京？', 'Shéi lái Běijīng?', 'Who is coming to Beijing?'), [
          o('parents', '他爸爸妈妈', 'tā bàba māma', 'his parents'),
          o('friend', '他的朋友', 'tā de péngyou', 'a friend of his'),
          o('colleagues', '他的同事', 'tā de tóngshì', 'his colleagues'),
          o('girlfriend', '他女朋友', 'tā nǚpéngyou', 'his girlfriend'),
        ], 'parents'),
        num('days', 'b', w('他们待几天？', 'Tāmen dāi jǐ tiān?', 'How many days are they staying?'), '5', TIAN),
        num('night', 'a', w('晚上几度？', 'Wǎnshang jǐ dù?', 'Night-time temperature?'), '8', DU),
        choice('special', 'a', w('可能有什么天气？', 'Kěnéng yǒu shénme tiānqì?', 'What unusual weather might there be?'), [
          o('sandstorm', '沙尘暴', 'shāchénbào', 'a sandstorm'),
          o('typhoon', '台风', 'táifēng', 'a typhoon'),
          o('snow', '大雪', 'dà xuě', 'heavy snow'),
          o('storm', '雷阵雨', 'léizhènyǔ', 'thunderstorms'),
        ], 'sandstorm'),
        multi('pack', 'a', w('要带什么？', 'Yào dài shénme?', 'What should they pack?'), [
          o('mask', '口罩', 'kǒuzhào', 'masks'),
          o('jumper', '薄毛衣', 'báo máoyī', 'thin jumpers'),
          o('jacket', '外套', 'wàitào', 'jackets'),
          o('down', '羽绒服', 'yǔróngfú', 'down coats'),
          o('shorts', '短裤', 'duǎnkù', 'shorts'),
        ], ['mask', 'jumper', 'jacket']),
      ],
    },
    {
      id: 'r5',
      title: w('今天下午的大雨', 'jīntiān xiàwǔ de dà yǔ', 'This afternoon’s downpour'),
      card: [
        l('你今天下午三点想去江边骑自行车。', 'Nǐ jīntiān xiàwǔ sān diǎn xiǎng qù jiāngbiān qí zìxíngchē.', 'You want to go cycling by the river at 3 pm today. Tell her.', '🚲'),
        l('问下午天气怎么样、什么时候停。', 'Wèn xiàwǔ tiānqì zěnmeyàng, shénme shíhou tíng.', 'Ask what the weather will be like this afternoon and when it will clear up.', '❓'),
        l('问她有什么建议。', 'Wèn tā yǒu shénme jiànyì.', 'Ask what she’d suggest.'),
      ],
      console: [
        l('今天下午两点开始下大雨。', 'Jīntiān xiàwǔ liǎng diǎn kāishǐ xià dà yǔ.', 'Heavy rain from 2 pm today.', '🌧️'),
        l('一直下到晚上八点。', 'Yìzhí xià dào wǎnshang bā diǎn.', 'It goes on until 8 pm.'),
        l('又闷又湿，路很滑。', 'Yòu mēn yòu shī, lù hěn huá.', 'Muggy and humid, and the roads are slippery.'),
        l('建议他今天别出去了，改天再去。', 'Jiànyì tā jīntiān bié chūqù le, gǎitiān zài qù.', 'Suggest he stays in today and goes another day.'),
      ],
      fields: [
        choice('activity', 'b', w('他想做什么？', 'Tā xiǎng zuò shénme?', 'What does he want to do?'), [
          o('cycle', '骑自行车', 'qí zìxíngchē', 'cycling'),
          o('run', '跑步', 'pǎobù', 'running'),
          o('picnic', '野餐', 'yěcān', 'a picnic'),
          o('fishing', '钓鱼', 'diàoyú', 'fishing'),
        ], 'cycle'),
        time('when', 'b', w('他几点去？', 'Tā jǐ diǎn qù?', 'What time is he going?'), '15:00'),
        choice('weather', 'a', w('下午天气怎么样？', 'Xiàwǔ tiānqì zěnmeyàng?', 'What’s the weather this afternoon?'), [
          o('heavy', '大雨', 'dà yǔ', 'heavy rain'),
          o('light', '小雨', 'xiǎo yǔ', 'light rain'),
          o('sunny', '晴天', 'qíngtiān', 'sunny'),
          o('wind', '大风', 'dà fēng', 'strong wind'),
        ], 'heavy'),
        time('until', 'a', w('雨下到几点？', 'Yǔ xià dào jǐ diǎn?', 'When does the rain stop?'), '20:00'),
        choice('advice', 'a', w('她建议什么？', 'Tā jiànyì shénme?', 'What does she suggest?'), [
          o('another_day', '改天再去', 'gǎitiān zài qù', 'go another day'),
          o('raincoat', '穿雨衣去', 'chuān yǔyī qù', 'go in a raincoat'),
          o('evening', '晚上八点以后去', 'wǎnshang bā diǎn yǐhòu qù', 'go after 8 pm'),
          o('gym', '去健身房', 'qù jiànshēnfáng', 'go to the gym'),
        ], 'another_day'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 🏮 传统节日 Festivals

const FESTIVALS: ScenarioSpec = {
  id: 'sc-festivals',
  kind: 'scenario',
  title: 'Chinese festivals',
  title_zh: '春节、中秋和端午',
  level: 'intermediate',
  topic: 'Festivals',
  summary: 'Spring Festival, the Lantern Festival, Mid-Autumn and Dragon Boat: dates, food, greetings and what people do — plus your own plans.',
  role_names: { a: 'You', b: 'Chinese friend' },
  tutor_role: 'b',
  emoji: '🏮',
  category: 'seasons',
  roles: { a: w('你', 'nǐ', 'You'), b: w('中国朋友', 'Zhōngguó péngyou', 'Chinese friend') },
  setup: {
    a: w('节日快到了。问朋友这个节日的日子、吃的和习俗，也说说你的安排。', 'Jiérì kuài dào le. Wèn péngyou zhège jiérì de rìzi, chī de hé xísú, yě shuōshuo nǐ de ānpái.', 'A festival is coming up. Ask your friend about the date, the food and the customs, and tell her your plans.'),
    b: w('节日快到了。给他讲讲这个节日，也记下他的安排。', 'Jiérì kuài dào le. Gěi tā jiǎngjiang zhège jiérì, yě jìxià tā de ānpái.', 'A festival is coming up. Tell him about it and note his plans.'),
  },
  phrases: {
    a: [
      w('新年快乐，恭喜发财！', 'Xīnnián kuàilè, gōngxǐ fācái!', 'Happy New Year — wishing you wealth and luck!'),
      w('中秋节是哪天？', 'Zhōngqiū Jié shì nǎ tiān?', 'When is the Mid-Autumn Festival?'),
      w('过节的时候你们吃什么？', 'Guòjié de shíhou nǐmen chī shénme?', 'What do you eat at the festival?'),
      w('你们一般做什么？', 'Nǐmen yìbān zuò shénme?', 'What do you usually do?'),
      w('我给你们带了一点儿茶叶。', 'Wǒ gěi nǐmen dài le yìdiǎnr cháyè.', 'I’ve brought you some tea.'),
      w('红包给多少合适？', 'Hóngbāo gěi duōshao héshì?', 'How much should I put in a red envelope?'),
      w('祝你中秋快乐！', 'Zhù nǐ Zhōngqiū kuàilè!', 'Happy Mid-Autumn Festival!'),
    ],
    b: [
      w('春节来我家吃饭吧！', 'Chūnjié lái wǒ jiā chīfàn ba!', 'Come to mine for Spring Festival!'),
      w('春节是农历正月初一。', 'Chūnjié shì nónglì zhēngyuè chūyī.', 'Spring Festival is the 1st day of the 1st lunar month.'),
      w('我们一起守岁，十二点放烟花。', 'Wǒmen yìqǐ shǒusuì, shí’èr diǎn fàng yānhuā.', 'We stay up to see the new year in and set off fireworks at midnight.'),
      w('端午节吃粽子，看赛龙舟。', 'Duānwǔ Jié chī zòngzi, kàn sài lóngzhōu.', 'At Dragon Boat we eat zongzi and watch the boat races.'),
      w('人来就好，别带东西了。', 'Rén lái jiù hǎo, bié dài dōngxi le.', 'Just come — don’t bring anything.'),
      w('红包里要放新钱。', 'Hóngbāo lǐ yào fàng xīn qián.', 'Put crisp new notes in a red envelope.'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('春节吃年夜饭', 'Chūnjié chī niányèfàn', 'Spring Festival dinner'),
      card: [
        l('朋友请你春节去她家吃饭。问哪天晚上、几点、吃完饭做什么。', 'Péngyou qǐng nǐ Chūnjié qù tā jiā chīfàn. Wèn nǎ tiān wǎnshang, jǐ diǎn, chīwán fàn zuò shénme.', 'Your friend invites you to her family’s Spring Festival dinner. Find out which evening, what time, and what you’ll do after dinner.', '🧧'),
        l('说你会带一箱水果和一瓶白酒。', 'Shuō nǐ huì dài yì xiāng shuǐguǒ hé yì píng báijiǔ.', 'Say you’ll bring a box of fruit and a bottle of baijiu.', '🎁'),
        l('你想给她六岁的侄女一个两百块的红包，问她行不行。', 'Nǐ xiǎng gěi tā liù suì de zhínǚ yí gè liǎngbǎi kuài de hóngbāo, wèn tā xíng bu xíng.', 'You’d like to give her six-year-old niece a red envelope with ¥200 — ask if that’s right.'),
        l('见面时说：新年快乐，恭喜发财！', 'Jiànmiàn shí shuō: Xīnnián kuàilè, gōngxǐ fācái!', 'When you arrive, wish the family a happy new year and good fortune.'),
      ],
      console: [
        l('除夕晚上来你家吃年夜饭。', 'Chúxī wǎnshang lái nǐ jiā chī niányèfàn.', 'Invite him for the New Year’s Eve dinner at your home.', '🏮'),
        l('六点开始。', 'Liù diǎn kāishǐ.', 'It starts at 6.', '⏰'),
        l('吃完饭一起包饺子、看春晚。', 'Chīwán fàn yìqǐ bāo jiǎozi, kàn Chūnwǎn.', 'After dinner: make dumplings together and watch the Spring Festival Gala.', '🥟'),
        l('给小孩儿的红包一百就够了，太多了不好。', 'Gěi xiǎoháir de hóngbāo yìbǎi jiù gòu le, tài duō le bù hǎo.', 'For a child, ¥100 in the red envelope is plenty — too much is awkward.', '🧧'),
      ],
      fields: [
        multi('gifts', 'b', w('他带什么？', 'Tā dài shénme?', 'What is he bringing?'), [
          o('fruit', '水果', 'shuǐguǒ', 'fruit'),
          o('baijiu', '白酒', 'báijiǔ', 'baijiu'),
          o('flowers', '鲜花', 'xiānhuā', 'flowers'),
          o('cake', '蛋糕', 'dàngāo', 'a cake'),
          o('tea', '茶叶', 'cháyè', 'tea'),
        ], ['fruit', 'baijiu']),
        choice('evening', 'a', w('哪天晚上？', 'Nǎ tiān wǎnshang?', 'Which evening?'), [
          o('eve', '除夕', 'chúxī', 'New Year’s Eve'),
          o('day1', '初一', 'chūyī', 'New Year’s Day'),
          o('day2', '初二', 'chū’èr', 'the 2nd day'),
          o('lantern', '元宵节', 'Yuánxiāo Jié', 'the Lantern Festival'),
        ], 'eve'),
        time('start', 'a', w('几点开始？', 'Jǐ diǎn kāishǐ?', 'What time does it start?'), '18:00'),
        multi('after', 'a', w('吃完饭做什么？', 'Chīwán fàn zuò shénme?', 'What do you do after dinner?'), [
          o('dumplings', '包饺子', 'bāo jiǎozi', 'make dumplings'),
          o('gala', '看春晚', 'kàn Chūnwǎn', 'watch the Gala'),
          o('mahjong', '打麻将', 'dǎ májiàng', 'play mahjong'),
          o('kites', '放风筝', 'fàng fēngzheng', 'fly kites'),
        ], ['dumplings', 'gala']),
        num('red_envelope', 'a', w('红包包多少？', 'Hóngbāo bāo duōshao?', 'How much should go in the red envelope?'), '100', YUAN),
      ],
    },
    {
      id: 'r2',
      title: w('中秋节', 'Zhōngqiū Jié', 'Mid-Autumn Festival'),
      card: [
        l('问同事中秋节是哪天、放几天假、晚上做什么。', 'Wèn tóngshì Zhōngqiū Jié shì nǎ tiān, fàng jǐ tiān jià, wǎnshang zuò shénme.', 'Ask your colleague when Mid-Autumn is, how many days off you get, and what people do that evening.', '🥮'),
        l('告诉她你给办公室买了八个月饼，是莲蓉的。', 'Gàosu tā nǐ gěi bàngōngshì mǎi le bā gè yuèbing, shì liánróng de.', 'Tell her you’ve bought eight mooncakes for the office — lotus seed paste.', '🎁'),
        l('最后说：祝你中秋快乐！', 'Zuìhòu shuō: Zhù nǐ Zhōngqiū kuàilè!', 'Finish by wishing her a happy Mid-Autumn.'),
      ],
      console: [
        l('中秋节是农历八月十五。', 'Zhōngqiū Jié shì nónglì bāyuè shíwǔ.', 'Mid-Autumn is the 15th day of the 8th lunar month.', '🌕'),
        l('今年放三天假。', 'Jīnnián fàng sān tiān jià.', 'This year there are three days off.', '📅'),
        l('晚上一家人一起吃月饼、赏月。', 'Wǎnshang yì jiā rén yìqǐ chī yuèbing, shǎng yuè.', 'In the evening, families eat mooncakes and admire the moon together.'),
        l('公司也给每人发一盒月饼。', 'Gōngsī yě gěi měi rén fā yì hé yuèbing.', 'The company gives everyone a box of mooncakes too.'),
      ],
      fields: [
        choice('date', 'a', w('中秋节是哪天？', 'Zhōngqiū Jié shì nǎ tiān?', 'When is Mid-Autumn?'), [
          o('m8d15', '农历八月十五', 'nónglì bāyuè shíwǔ', '15th of the 8th lunar month'),
          o('m5d5', '农历五月初五', 'nónglì wǔyuè chūwǔ', '5th of the 5th lunar month'),
          o('m1d15', '农历正月十五', 'nónglì zhēngyuè shíwǔ', '15th of the 1st lunar month'),
          o('m7d7', '农历七月初七', 'nónglì qīyuè chūqī', '7th of the 7th lunar month'),
        ], 'm8d15'),
        num('days_off', 'a', w('放几天假？', 'Fàng jǐ tiān jià?', 'How many days off?'), '3', TIAN),
        choice('evening', 'a', w('晚上做什么？', 'Wǎnshang zuò shénme?', 'What do people do that evening?'), [
          o('moon', '赏月', 'shǎng yuè', 'admire the moon'),
          o('boats', '看龙舟', 'kàn lóngzhōu', 'watch dragon boats'),
          o('fireworks', '放烟花', 'fàng yānhuā', 'set off fireworks'),
          o('riddles', '猜灯谜', 'cāi dēngmí', 'guess lantern riddles'),
        ], 'moon'),
        num('mooncakes', 'b', w('他买了几个月饼？', 'Tā mǎi le jǐ gè yuèbing?', 'How many mooncakes did he buy?'), '8', w('个', 'gè', 'mooncakes')),
        choice('filling', 'b', w('什么馅儿的？', 'Shénme xiànr de?', 'What filling?'), [
          o('lotus', '莲蓉', 'liánróng', 'lotus seed paste'),
          o('bean', '豆沙', 'dòushā', 'red bean paste'),
          o('nuts', '五仁', 'wǔrén', 'five nuts'),
          o('yolk', '蛋黄', 'dànhuáng', 'salted egg yolk'),
        ], 'lotus'),
      ],
    },
    {
      id: 'r3',
      title: w('端午节看龙舟', 'Duānwǔ Jié kàn lóngzhōu', 'Dragon Boat races'),
      card: [
        l('你想看端午节的龙舟比赛。问哪天、几点、在哪儿。', 'Nǐ xiǎng kàn Duānwǔ Jié de lóngzhōu bǐsài. Wèn nǎ tiān, jǐ diǎn, zài nǎr.', 'You want to watch the Dragon Boat races. Find out which day, what time and where.', '🐉'),
        l('说你会带两个朋友一起去。', 'Shuō nǐ huì dài liǎng gè péngyou yìqǐ qù.', 'Say you’re bringing two friends.'),
        l('你从来没吃过粽子。问她家吃什么粽子。', 'Nǐ cónglái méi chīguo zòngzi. Wèn tā jiā chī shénme zòngzi.', 'You’ve never had zongzi — ask what kind her family makes.', '❓'),
      ],
      console: [
        l('端午节是农历五月初五。', 'Duānwǔ Jié shì nónglì wǔyuè chūwǔ.', 'Dragon Boat Festival is the 5th day of the 5th lunar month.', '📅'),
        l('龙舟比赛上午九点开始，在江边，人民大桥下面。', 'Lóngzhōu bǐsài shàngwǔ jiǔ diǎn kāishǐ, zài jiāngbiān, Rénmín Dàqiáo xiàmiàn.', 'The races start at 9 am by the river, under People’s Bridge.', '🚣'),
        l('人很多，早点儿去。', 'Rén hěn duō, zǎo diǎnr qù.', 'It gets very crowded — go early.'),
        l('你妈妈包的是咸的肉粽。', 'Nǐ māma bāo de shì xián de ròuzòng.', 'Your mum makes savoury pork zongzi.', '🥢'),
      ],
      fields: [
        choice('date', 'a', w('端午节是哪天？', 'Duānwǔ Jié shì nǎ tiān?', 'When is the Dragon Boat Festival?'), [
          o('m5d5', '农历五月初五', 'nónglì wǔyuè chūwǔ', '5th of the 5th lunar month'),
          o('m8d15', '农历八月十五', 'nónglì bāyuè shíwǔ', '15th of the 8th lunar month'),
          o('m9d9', '农历九月初九', 'nónglì jiǔyuè chūjiǔ', '9th of the 9th lunar month'),
          o('m1d1', '农历正月初一', 'nónglì zhēngyuè chūyī', '1st of the 1st lunar month'),
        ], 'm5d5'),
        time('start', 'a', w('比赛几点开始？', 'Bǐsài jǐ diǎn kāishǐ?', 'What time do the races start?'), '09:00'),
        choice('where', 'a', w('在哪儿看？', 'Zài nǎr kàn?', 'Where do you watch?'), [
          o('bridge', '江边，大桥下面', 'jiāngbiān, dàqiáo xiàmiàn', 'by the river, under the bridge'),
          o('park', '人民公园的湖边', 'Rénmín Gōngyuán de húbiān', 'by the lake in People’s Park'),
          o('stadium', '体育馆', 'tǐyùguǎn', 'at the stadium'),
          o('beach', '海边', 'hǎibiān', 'at the seaside'),
        ], 'bridge'),
        choice('zongzi', 'a', w('她家吃什么粽子？', 'Tā jiā chī shénme zòngzi?', 'What zongzi does her family eat?'), [
          o('pork', '咸的肉粽', 'xián de ròuzòng', 'savoury pork'),
          o('bean', '甜的豆沙粽', 'tián de dòushāzòng', 'sweet red bean'),
          o('date', '红枣粽', 'hóngzǎozòng', 'red date'),
          o('plain', '白粽子', 'bái zòngzi', 'plain'),
        ], 'pork'),
        num('friends', 'b', w('他带几个朋友？', 'Tā dài jǐ gè péngyou?', 'How many friends is he bringing?'), '2', w('个', 'gè', 'friends')),
      ],
    },
    {
      id: 'r4',
      title: w('元宵节看灯会', 'Yuánxiāo Jié kàn dēnghuì', 'Lantern Festival'),
      card: [
        l('问朋友元宵节是哪天、吃什么。', 'Wèn péngyou Yuánxiāo Jié shì nǎ tiān, chī shénme.', 'Ask your friend when the Lantern Festival is and what people eat.', '🏮'),
        l('问灯会在哪儿、几点结束、还能做什么。', 'Wèn dēnghuì zài nǎr, jǐ diǎn jiéshù, hái néng zuò shénme.', 'Ask where the lantern show is, when it ends and what else you can do there.', '❓'),
        l('说你晚上七点以后才有空。', 'Shuō nǐ wǎnshang qī diǎn yǐhòu cái yǒu kòng.', 'Say you’re only free after 7 pm.', '⏰'),
      ],
      console: [
        l('元宵节是农历正月十五，春节后的第十五天。', 'Yuánxiāo Jié shì nónglì zhēngyuè shíwǔ, Chūnjié hòu de dì shíwǔ tiān.', 'The Lantern Festival is the 15th of the 1st lunar month — the 15th day of the new year.', '📅'),
        l('这天吃汤圆。', 'Zhè tiān chī tāngyuán.', 'People eat tangyuan (sweet rice balls).', '🍡'),
        l('人民公园有灯会，晚上六点到十点。', 'Rénmín Gōngyuán yǒu dēnghuì, wǎnshang liù diǎn dào shí diǎn.', 'There’s a lantern show in People’s Park, 6 to 10 pm.'),
        l('还可以猜灯谜。', 'Hái kěyǐ cāi dēngmí.', 'You can also guess the lantern riddles.'),
      ],
      fields: [
        choice('date', 'a', w('元宵节是哪天？', 'Yuánxiāo Jié shì nǎ tiān?', 'When is the Lantern Festival?'), [
          o('m1d15', '农历正月十五', 'nónglì zhēngyuè shíwǔ', '15th of the 1st lunar month'),
          o('m1d1', '农历正月初一', 'nónglì zhēngyuè chūyī', '1st of the 1st lunar month'),
          o('m8d15', '农历八月十五', 'nónglì bāyuè shíwǔ', '15th of the 8th lunar month'),
          o('m5d5', '农历五月初五', 'nónglì wǔyuè chūwǔ', '5th of the 5th lunar month'),
        ], 'm1d15'),
        choice('food', 'a', w('吃什么？', 'Chī shénme?', 'What do people eat?'), [
          o('tangyuan', '汤圆', 'tāngyuán', 'tangyuan'),
          o('jiaozi', '饺子', 'jiǎozi', 'dumplings'),
          o('mooncake', '月饼', 'yuèbing', 'mooncakes'),
          o('zongzi', '粽子', 'zòngzi', 'zongzi'),
        ], 'tangyuan'),
        time('ends', 'a', w('灯会几点结束？', 'Dēnghuì jǐ diǎn jiéshù?', 'What time does the lantern show end?'), '22:00'),
        choice('also', 'a', w('还可以做什么？', 'Hái kěyǐ zuò shénme?', 'What else can you do there?'), [
          o('riddles', '猜灯谜', 'cāi dēngmí', 'guess lantern riddles'),
          o('boats', '赛龙舟', 'sài lóngzhōu', 'race dragon boats'),
          o('firecrackers', '放鞭炮', 'fàng biānpào', 'let off firecrackers'),
          o('moon', '赏月', 'shǎng yuè', 'admire the moon'),
        ], 'riddles'),
        time('free', 'b', w('他几点以后有空？', 'Tā jǐ diǎn yǐhòu yǒu kòng?', 'From what time is he free?'), '19:00'),
      ],
    },
    {
      id: 'r5',
      title: w('春节回老家', 'Chūnjié huí lǎojiā', 'Going home for Spring Festival'),
      card: [
        l('同事春节要回老家。问她回哪儿、哪天走、哪天回来。', 'Tóngshì Chūnjié yào huí lǎojiā. Wèn tā huí nǎr, nǎ tiān zǒu, nǎ tiān huílái.', 'Your colleague is going home for Spring Festival. Find out where, which day she leaves and when she’s back.', '🚄'),
        l('你留在这儿过年，初二去逛庙会。', 'Nǐ liú zài zhèr guònián, chū’èr qù guàng miàohuì.', 'Say you’re staying here for the holiday and going to the temple fair on the 2nd day.', '🏮'),
      ],
      console: [
        l('你坐高铁回西安老家。', 'Nǐ zuò gāotiě huí Xī’ān lǎojiā.', 'You’re taking the high-speed train home to Xi’an.', '🚄'),
        l('腊月二十八走。', 'Làyuè èrshíbā zǒu.', 'You leave on the 28th of the 12th lunar month.', '📅'),
        l('正月初六回来上班。', 'Zhēngyuè chūliù huílái shàngbān.', 'You’re back at work on the 6th of the new year.'),
        l('车票抢了三天才抢到。', 'Chēpiào qiǎng le sān tiān cái qiǎngdào.', 'It took three days of trying to get a ticket.'),
      ],
      fields: [
        choice('hometown', 'a', w('她回哪儿？', 'Tā huí nǎr?', 'Where is she going?'), [
          o('xian', '西安', 'Xī’ān', 'Xi’an'),
          o('xining', '西宁', 'Xīníng', 'Xining'),
          o('xiamen', '厦门', 'Xiàmén', 'Xiamen'),
          o('yanan', '延安', 'Yán’ān', 'Yan’an'),
        ], 'xian'),
        num('leave', 'a', w('腊月几号走？', 'Làyuè jǐ hào zǒu?', 'Which day of the 12th lunar month does she leave?'), '28', HAO),
        choice('back', 'a', w('哪天回来上班？', 'Nǎ tiān huílái shàngbān?', 'When is she back at work?'), [
          o('d5', '初五', 'chūwǔ', 'the 5th'),
          o('d6', '初六', 'chūliù', 'the 6th'),
          o('d7', '初七', 'chūqī', 'the 7th'),
          o('d15', '十五', 'shíwǔ', 'the 15th'),
        ], 'd6'),
        choice('plan', 'b', w('他春节做什么？', 'Tā Chūnjié zuò shénme?', 'What is he doing over Spring Festival?'), [
          o('fair', '逛庙会', 'guàng miàohuì', 'going to a temple fair'),
          o('home', '回国', 'huí guó', 'going back to his country'),
          o('hainan', '去海南玩', 'qù Hǎinán wán', 'a trip to Hainan'),
          o('sleep', '在家睡觉', 'zài jiā shuìjiào', 'sleeping at home'),
        ], 'fair'),
        choice('which_day', 'b', w('他哪天去？', 'Tā nǎ tiān qù?', 'Which day is he going?'), [
          o('eve', '除夕', 'chúxī', 'New Year’s Eve'),
          o('d1', '初一', 'chūyī', 'the 1st'),
          o('d2', '初二', 'chū’èr', 'the 2nd'),
          o('d3', '初三', 'chūsān', 'the 3rd'),
        ], 'd2'),
      ],
    },
  ],
};

// ------------------------------------------------------------------ 💒 婚礼和红包 Weddings & red envelopes

const WEDDING: ScenarioSpec = {
  id: 'sc-wedding',
  kind: 'scenario',
  title: 'Weddings and red envelopes',
  title_zh: '参加婚礼',
  level: 'intermediate',
  topic: 'Weddings',
  summary: 'A Chinese wedding: the date and venue, how much to put in the red envelope, what to wear, where to sit — and the right blessing.',
  role_names: { a: 'Guest', b: 'Friend' },
  tutor_role: 'b',
  emoji: '💒',
  category: 'seasons',
  roles: { a: w('客人', 'kèrén', 'Guest'), b: w('朋友', 'péngyou', 'Friend') },
  setup: {
    a: w('你要去参加中国婚礼。问清楚时间、地点和规矩，也说说你的情况。', 'Nǐ yào qù cānjiā Zhōngguó hūnlǐ. Wèn qīngchu shíjiān, dìdiǎn hé guīju, yě shuōshuo nǐ de qíngkuàng.', 'You’re going to a Chinese wedding. Find out the when, where and etiquette, and tell her your plans.'),
    b: w('说到婚礼。告诉他时间地点和规矩，记下他说的。', 'Shuō dào hūnlǐ. Gàosu tā shíjiān dìdiǎn hé guīju, jìxià tā shuō de.', 'It’s about a wedding. Tell him the when, where and etiquette, and note what he says.'),
  },
  phrases: {
    a: [
      w('恭喜恭喜！祝你们白头偕老！', 'Gōngxǐ gōngxǐ! Zhù nǐmen báitóu xiélǎo!', 'Congratulations! May you grow old together!'),
      w('祝你们百年好合！', 'Zhù nǐmen bǎinián hǎohé!', 'Wishing you a hundred years of harmony!'),
      w('婚礼在哪儿办？', 'Hūnlǐ zài nǎr bàn?', 'Where is the wedding?'),
      w('红包包多少合适？', 'Hóngbāo bāo duōshao héshì?', 'How much should I put in the red envelope?'),
      w('我可以穿白色的西装吗？', 'Wǒ kěyǐ chuān báisè de xīzhuāng ma?', 'Can I wear a white suit?'),
      w('我坐几号桌？', 'Wǒ zuò jǐ hào zhuō?', 'Which table am I on?'),
      w('真不好意思，那天我去不了。', 'Zhēn bù hǎoyìsi, nà tiān wǒ qù bu liǎo.', 'I’m so sorry, I can’t make it that day.'),
    ],
    b: [
      w('我下个月结婚，你一定要来！', 'Wǒ xià gè yuè jiéhūn, nǐ yídìng yào lái!', 'I’m getting married next month — you must come!'),
      w('红包一般是双数，比如六百、一千。', 'Hóngbāo yìbān shì shuāngshù, bǐrú liùbǎi, yìqiān.', 'Red envelopes are usually even amounts, like 600 or 1,000.'),
      w('带四的数字不吉利。', 'Dài sì de shùzì bù jílì.', 'Numbers with a 4 are unlucky.'),
      w('请在这儿签到。', 'Qǐng zài zhèr qiāndào.', 'Please sign in here.'),
      w('新郎新娘一会儿来敬酒。', 'Xīnláng xīnniáng yíhuìr lái jìngjiǔ.', 'The bride and groom will come round to toast soon.'),
      w('谢谢你的祝福！', 'Xièxie nǐ de zhùfú!', 'Thank you for your good wishes!'),
    ],
  },
  rounds: [
    {
      id: 'r1',
      title: w('收到请帖', 'shōudào qǐngtiě', 'The invitation'),
      card: [
        l('朋友要结婚了！问她哪天、几点、在哪儿。', 'Péngyou yào jiéhūn le! Wèn tā nǎ tiān, jǐ diǎn, zài nǎr.', 'Your friend is getting married! Find out the date, the time and the venue.', '💌'),
        l('说你和女朋友一起去。', 'Shuō nǐ hé nǚpéngyou yìqǐ qù.', 'Say you’ll come with your girlfriend.'),
        l('祝福她：白头偕老。', 'Zhùfú tā: báitóu xiélǎo.', 'Congratulate her and wish them a lifetime together, growing old side by side.', '💕'),
      ],
      console: [
        l('你下个月十八号结婚。', 'Nǐ xià gè yuè shíbā hào jiéhūn.', 'You’re getting married on the 18th of next month.', '📅'),
        l('婚礼中午十一点五十八分开始，图个吉利。', 'Hūnlǐ zhōngwǔ shíyī diǎn wǔshíbā fēn kāishǐ, tú gè jílì.', 'The ceremony starts at 11:58 — a lucky time.', '⏰'),
        l('在江边酒店二楼宴会厅。', 'Zài Jiāngbiān Jiǔdiàn èr lóu yànhuìtīng.', 'In the banqueting hall on the 2nd floor of the Riverside Hotel.', '🏨'),
      ],
      fields: [
        num('date', 'a', w('几号结婚？', 'Jǐ hào jiéhūn?', 'Which date is the wedding?'), '18', HAO),
        time('start', 'a', w('几点开始？', 'Jǐ diǎn kāishǐ?', 'What time does it start?'), '11:58'),
        choice('venue', 'a', w('在哪儿？', 'Zài nǎr?', 'Where is it?'), [
          o('riverside', '江边酒店', 'Jiāngbiān Jiǔdiàn', 'the Riverside Hotel'),
          o('sunshine', '阳光酒店', 'Yángguāng Jiǔdiàn', 'the Sunshine Hotel'),
          o('garden', '花园饭店', 'Huāyuán Fàndiàn', 'the Garden Restaurant'),
          o('lakeside', '湖边酒店', 'Húbiān Jiǔdiàn', 'the Lakeside Hotel'),
        ], 'riverside'),
        choice('with', 'b', w('他和谁一起来？', 'Tā hé shéi yìqǐ lái?', 'Who is he coming with?'), [
          o('girlfriend', '女朋友', 'nǚpéngyou', 'his girlfriend'),
          o('alone', '一个人', 'yí gè rén', 'alone'),
          o('colleague', '同事', 'tóngshì', 'a colleague'),
          o('parents', '爸爸妈妈', 'bàba māma', 'his parents'),
        ], 'girlfriend'),
        choice('blessing', 'b', w('他说了什么祝福？', 'Tā shuō le shénme zhùfú?', 'Which blessing did he give?'), [
          o('old', '白头偕老', 'báitóu xiélǎo', 'grow old together'),
          o('harmony', '百年好合', 'bǎinián hǎohé', 'a hundred years of harmony'),
          o('baby', '早生贵子', 'zǎo shēng guìzǐ', 'have a baby soon'),
          o('one_heart', '永结同心', 'yǒng jié tóngxīn', 'be of one heart forever'),
        ], 'old'),
      ],
    },
    {
      id: 'r2',
      title: w('红包包多少', 'hóngbāo bāo duōshao', 'How much to give'),
      card: [
        l('你要去同事的婚礼。你打算包四百块。', 'Nǐ yào qù tóngshì de hūnlǐ. Nǐ dǎsuàn bāo sìbǎi kuài.', 'You’re going to a colleague’s wedding and plan to give ¥400. Tell your Chinese friend.', '🧧'),
        l('问她这个数行不行、给多少合适。', 'Wèn tā zhège shù xíng bu xíng, gěi duōshao héshì.', 'Ask if that amount is OK and how much is right.', '❓'),
        l('问红包在哪儿给。', 'Wèn hóngbāo zài nǎr gěi.', 'Ask where you hand the envelope over.'),
      ],
      console: [
        l('带四的数字不好，四听起来像死。', 'Dài sì de shùzì bù hǎo, sì tīng qǐlái xiàng sǐ.', 'Amounts with a 4 are bad luck — “four” sounds like “death”.', '⚠️'),
        l('邻居、普通朋友：六百。', 'Línjū, pǔtōng péngyou: liùbǎi.', 'A neighbour or a casual friend: ¥600.'),
        l('同事：八百。', 'Tóngshì: bābǎi.', 'A colleague: ¥800.'),
        l('好朋友、亲戚：一千以上。', 'Hǎo péngyou, qīnqi: yìqiān yǐshàng.', 'A close friend or a relative: ¥1,000 or more.'),
        l('到了在签到处给，红包上写上名字。', 'Dào le zài qiāndàochù gěi, hóngbāo shang xiěshang míngzi.', 'Hand it over at the sign-in desk when you arrive, with your name on the envelope.', '✍️'),
      ],
      fields: [
        choice('whose', 'b', w('谁的婚礼？', 'Shéi de hūnlǐ?', 'Whose wedding is it?'), [
          o('colleague', '同事', 'tóngshì', 'a colleague’s'),
          o('classmate', '大学同学', 'dàxué tóngxué', 'a university friend’s'),
          o('neighbour', '邻居', 'línjū', 'a neighbour’s'),
          o('cousin', '表哥', 'biǎogē', 'his cousin’s'),
        ], 'colleague'),
        num('planned', 'b', w('他本来想包多少？', 'Tā běnlái xiǎng bāo duōshao?', 'How much was he planning to give?'), '400', YUAN),
        num('advice', 'a', w('她建议包多少？', 'Tā jiànyì bāo duōshao?', 'How much does she suggest?'), '800', YUAN),
        choice('why', 'a', w('为什么他那个数不好？', 'Wèishénme tā nàge shù bù hǎo?', 'Why is his amount a bad idea?'), [
          o('death', '四听起来像死', 'sì tīng qǐlái xiàng sǐ', '4 sounds like “death”'),
          o('little', '太少了', 'tài shǎo le', 'it’s too little'),
          o('much', '太多了', 'tài duō le', 'it’s too much'),
          o('odd', '单数不好', 'dānshù bù hǎo', 'odd numbers are bad'),
        ], 'death'),
        choice('where', 'a', w('红包在哪儿给？', 'Hóngbāo zài nǎr gěi?', 'Where do you hand it over?'), [
          o('desk', '签到处', 'qiāndàochù', 'at the sign-in desk'),
          o('toast', '敬酒的时候', 'jìngjiǔ de shíhou', 'during the toasts'),
          o('after', '婚礼结束以后', 'hūnlǐ jiéshù yǐhòu', 'after the wedding'),
          o('post', '寄给他们', 'jì gěi tāmen', 'post it to them'),
        ], 'desk'),
      ],
    },
    {
      id: 'r3',
      title: w('穿什么去', 'chuān shénme qù', 'What to wear'),
      card: [
        l('你老板周六结婚，请了你。你和太太、儿子三个人去。', 'Nǐ lǎobǎn zhōuliù jiéhūn, qǐng le nǐ. Nǐ hé tàitai, érzi sān gè rén qù.', 'Your boss is getting married on Saturday and you’re invited. You’re going with your wife and son — three of you.', '💒'),
        l('你想穿一身白色的西装，问朋友行不行、穿什么颜色好。', 'Nǐ xiǎng chuān yì shēn báisè de xīzhuāng, wèn péngyou xíng bu xíng, chuān shénme yánsè hǎo.', 'You were going to wear an all-white suit. Ask your friend if that’s OK and what colour is best.', '👔'),
        l('问除了红包，还要不要送礼物。', 'Wèn chúle hóngbāo, hái yào bu yào sòng lǐwù.', 'Ask whether you need a present as well as a red envelope.', '❓'),
      ],
      console: [
        l('穿衣的规矩：别穿一身白，让人想到葬礼。', 'Chuān yī de guīju: bié chuān yì shēn bái, ràng rén xiǎngdào zànglǐ.', 'Dress code: don’t wear all white — it makes people think of funerals.', '⚠️'),
        l('也别穿大红色，那是新娘的颜色。', 'Yě bié chuān dà hóngsè, nà shì xīnniáng de yánsè.', 'And not bright red either — that’s the bride’s colour.'),
        l('深蓝色或者灰色的西装最合适。', 'Shēn lánsè huòzhě huīsè de xīzhuāng zuì héshì.', 'A navy or grey suit is best.', '👔'),
        l('不用送礼物，给红包就行。', 'Búyòng sòng lǐwù, gěi hóngbāo jiù xíng.', 'No present needed — the red envelope is enough.', '🧧'),
      ],
      fields: [
        choice('whose', 'b', w('谁结婚？', 'Shéi jiéhūn?', 'Who is getting married?'), [
          o('boss', '他的老板', 'tā de lǎobǎn', 'his boss'),
          o('colleague', '他的同事', 'tā de tóngshì', 'a colleague'),
          o('classmate', '他的大学同学', 'tā de dàxué tóngxué', 'a university friend'),
          o('neighbour', '他的邻居', 'tā de línjū', 'his neighbour'),
        ], 'boss'),
        num('people', 'b', w('他们几个人去？', 'Tāmen jǐ gè rén qù?', 'How many of them are going?'), '3', w('个人', 'gè rén', 'people')),
        multi('colours', 'a', w('穿什么颜色好？', 'Chuān shénme yánsè hǎo?', 'Which colours are best?'), [
          o('navy', '深蓝色', 'shēn lánsè', 'navy'),
          o('grey', '灰色', 'huīsè', 'grey'),
          o('white', '白色', 'báisè', 'white'),
          o('red', '大红色', 'dà hóngsè', 'bright red'),
          o('green', '绿色', 'lǜsè', 'green'),
        ], ['navy', 'grey']),
        choice('why_white', 'a', w('为什么不能穿一身白？', 'Wèishénme bù néng chuān yì shēn bái?', 'Why not all white?'), [
          o('funeral', '让人想到葬礼', 'ràng rén xiǎngdào zànglǐ', 'it suggests a funeral'),
          o('bride', '新娘穿白色', 'xīnniáng chuān báisè', 'the bride wears white'),
          o('formal', '太正式了', 'tài zhèngshì le', 'it’s too formal'),
          o('dirty', '容易脏', 'róngyì zāng', 'it gets dirty easily'),
        ], 'funeral'),
        choice('present', 'a', w('要送礼物吗？', 'Yào sòng lǐwù ma?', 'Is a present needed?'), [
          o('no', '不用，给红包就行', 'búyòng, gěi hóngbāo jiù xíng', 'no — the red envelope is enough'),
          o('yes', '要送礼物', 'yào sòng lǐwù', 'yes, a present'),
          o('both', '礼物和红包都要', 'lǐwù hé hóngbāo dōu yào', 'both a present and an envelope'),
          o('flowers', '送花就行', 'sòng huā jiù xíng', 'flowers are enough'),
        ], 'no'),
      ],
    },
    {
      id: 'r4',
      title: w('婚宴签到', 'hūnyàn qiāndào', 'Signing in at the banquet'),
      card: [
        l('你到了婚宴。在签到处给红包：八百八十八块。', 'Nǐ dào le hūnyàn. Zài qiāndàochù gěi hóngbāo: bābǎi bāshíbā kuài.', 'You’ve arrived at the wedding banquet. Hand over your red envelope at the sign-in desk — it has ¥888 in it. Tell her the amount for the gift book.', '🧧'),
        l('说你是新郎的大学同学。', 'Shuō nǐ shì xīnláng de dàxué tóngxué.', 'Say you were at university with the groom.'),
        l('问你坐哪儿、新郎新娘什么时候来敬酒。', 'Wèn nǐ zuò nǎr, xīnláng xīnniáng shénme shíhou lái jìngjiǔ.', 'Ask where you’re sitting and when the couple will come round to toast.', '❓'),
      ],
      console: [
        l('你在签到处帮忙，要登记礼金。', 'Nǐ zài qiāndàochù bāngmáng, yào dēngjì lǐjīn.', 'You’re helping at the sign-in desk and record each gift.', '📒'),
        l('新郎的同学坐七号桌，在左边，靠近舞台。', 'Xīnláng de tóngxué zuò qī hào zhuō, zài zuǒbian, kàojìn wǔtái.', 'The groom’s classmates are at table 7, on the left near the stage.', '🪑'),
        l('新郎的同事坐九号桌，在右边，靠近门。', 'Xīnláng de tóngshì zuò jiǔ hào zhuō, zài yòubian, kàojìn mén.', 'The groom’s colleagues are at table 9, on the right near the door.'),
        l('新人大概一点钟来敬酒。', 'Xīnrén dàgài yī diǎn zhōng lái jìngjiǔ.', 'The couple will come round to toast at about 1 o’clock.', '🥂'),
      ],
      fields: [
        choice('relation', 'b', w('他和新郎是什么关系？', 'Tā hé xīnláng shì shénme guānxi?', 'How does he know the groom?'), [
          o('classmate', '大学同学', 'dàxué tóngxué', 'university friend'),
          o('colleague', '同事', 'tóngshì', 'colleague'),
          o('neighbour', '邻居', 'línjū', 'neighbour'),
          o('cousin', '表弟', 'biǎodì', 'cousin'),
        ], 'classmate'),
        num('amount', 'b', w('礼金多少？', 'Lǐjīn duōshao?', 'How much is the gift?'), '888', YUAN),
        num('table', 'a', w('他坐几号桌？', 'Tā zuò jǐ hào zhuō?', 'Which table is he on?'), '7', w('号桌', 'hào zhuō', 'table')),
        choice('side', 'a', w('桌子在哪边？', 'Zhuōzi zài nǎ biān?', 'Where is the table?'), [
          o('left_stage', '左边，靠近舞台', 'zuǒbian, kàojìn wǔtái', 'on the left, near the stage'),
          o('right_stage', '右边，靠近舞台', 'yòubian, kàojìn wǔtái', 'on the right, near the stage'),
          o('left_door', '左边，靠近门', 'zuǒbian, kàojìn mén', 'on the left, near the door'),
          o('right_door', '右边，靠近门', 'yòubian, kàojìn mén', 'on the right, near the door'),
        ], 'left_stage'),
        time('toast', 'a', w('新人几点来敬酒？', 'Xīnrén jǐ diǎn lái jìngjiǔ?', 'What time will the couple come to toast?'), '13:00'),
      ],
    },
    {
      id: 'r5',
      title: w('去不了婚礼', 'qù bu liǎo hūnlǐ', 'Can’t make the wedding'),
      card: [
        l('朋友五月二号结婚，可是那天你要回国参加你姐姐的婚礼，去不了。跟她道歉。', 'Péngyou wǔyuè èr hào jiéhūn, kěshì nà tiān nǐ yào huí guó cānjiā nǐ jiějie de hūnlǐ, qù bu liǎo. Gēn tā dàoqiàn.', 'Your friend is getting married on 2 May, but you’re flying home for your sister’s wedding that weekend, so you can’t go. Apologise.', '😔'),
        l('说你在微信上发了一个六百六十六块的红包。', 'Shuō nǐ zài Wēixìn shang fā le yí gè liùbǎi liùshíliù kuài de hóngbāo.', 'Say you’ve sent her a ¥666 red envelope on WeChat.', '🧧'),
        l('祝福他们：百年好合。', 'Zhùfú tāmen: bǎinián hǎohé.', 'Wish them “a hundred years of harmony”.', '💕'),
        l('问他们以后有什么计划。', 'Wèn tāmen yǐhòu yǒu shénme jìhuà.', 'Ask about their plans after the wedding.', '❓'),
      ],
      console: [
        l('没关系！婚礼的视频以后发给他。', 'Méi guānxi! Hūnlǐ de shìpín yǐhòu fā gěi tā.', 'No problem — you’ll send him the wedding video.'),
        l('你们十月去英国度蜜月。', 'Nǐmen shíyuè qù Yīngguó dù mìyuè.', 'You’re going to the UK for your honeymoon in October.', '✈️'),
        l('到时候可以见面！', 'Dào shíhou kěyǐ jiànmiàn!', 'You can meet up then!'),
      ],
      fields: [
        choice('why', 'b', w('他为什么来不了？', 'Tā wèishénme lái bu liǎo?', 'Why can’t he come?'), [
          o('sister', '要参加姐姐的婚礼', 'yào cānjiā jiějie de hūnlǐ', 'he’s going to his sister’s wedding'),
          o('work', '要加班', 'yào jiābān', 'he’s working'),
          o('ill', '生病了', 'shēngbìng le', 'he’s ill'),
          o('exam', '要考试', 'yào kǎoshì', 'he has an exam'),
        ], 'sister'),
        num('amount', 'b', w('他发了多少钱的红包？', 'Tā fā le duōshao qián de hóngbāo?', 'How much was his red envelope?'), '666', YUAN),
        choice('blessing', 'b', w('他说了什么祝福？', 'Tā shuō le shénme zhùfú?', 'Which blessing did he give?'), [
          o('harmony', '百年好合', 'bǎinián hǎohé', 'a hundred years of harmony'),
          o('old', '白头偕老', 'báitóu xiélǎo', 'grow old together'),
          o('baby', '早生贵子', 'zǎo shēng guìzǐ', 'have a baby soon'),
          o('one_heart', '永结同心', 'yǒng jié tóngxīn', 'be of one heart forever'),
        ], 'harmony'),
        choice('when', 'a', w('他们什么时候去英国？', 'Tāmen shénme shíhou qù Yīngguó?', 'When are they going to the UK?'), [
          o('oct', '十月', 'shíyuè', 'in October'),
          o('may', '五月', 'wǔyuè', 'in May'),
          o('nov', '十一月', 'shíyīyuè', 'in November'),
          o('spring', '明年春天', 'míngnián chūntiān', 'next spring'),
        ], 'oct'),
        choice('purpose', 'a', w('去英国做什么？', 'Qù Yīngguó zuò shénme?', 'Why are they going to the UK?'), [
          o('honeymoon', '度蜜月', 'dù mìyuè', 'honeymoon'),
          o('business', '出差', 'chūchāi', 'business'),
          o('study', '留学', 'liúxué', 'study'),
          o('friends', '看朋友', 'kàn péngyou', 'visiting friends'),
        ], 'honeymoon'),
      ],
    },
  ],
};

export const SOCIAL_SEASONS_SCENARIOS: ScenarioSpec[] = [
  INTRODUCTIONS,
  FAMILY,
  MAKING_PLANS,
  FAVOURS,
  BIRTHDAY,
  WEATHER,
  FESTIVALS,
  WEDDING,
];
