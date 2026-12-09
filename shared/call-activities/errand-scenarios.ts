/**
 * 🚕 打滴滴 · 🏨 酒店入住 / 退房 — the errands (DATA; the rules and the deal are in ./errand.ts).
 *
 * Ideas from a lesson (Dec 2026): calling a Didi — giving the pick-up point, the last four digits of the
 * phone, the car's colour and plate, "我在…门口", the driver calling because they can't find you — and
 * checking into / out of a hotel — the booking name, a passport, the deposit 押金, the room type, breakfast,
 * late check-out, the minibar, an invoice 发票, a problem with the room, a wrong bill.
 *
 * The student's card is ENGLISH (he makes the Chinese himself; 💡 peeks); the tutor's console is Chinese.
 * Places are fictional and plain (a park, a library, a plaza) — no brands. Pinyin follows the card
 * standard (tone marks, words joined, 一 / 不 tone changes written).
 */

import type { ActivityWord, ErrandOption, ErrandSpec } from './types';

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const o = (id: string, hanzi: string, pinyin: string, english: string, extra: Partial<ErrandOption> = {}): ErrandOption => ({ id, hanzi, pinyin, english, ...extra });

/** 🚕 打滴滴 — the driver calls the passenger. */
const DIDI: ErrandSpec = {
  id: 'errand-didi',
  kind: 'errand',
  title: 'Call a Didi',
  title_zh: '打滴滴',
  level: 'elementary',
  topic: 'Taking a ride-hailing car',
  summary: 'One waits for a Didi with a task card in English, the other is the driver with the order, the car and a map — where to meet, the last four digits, the plate and the colour.',
  role_names: { a: 'Passenger', b: 'Driver' },
  tutor_role: 'b',
  venue: 'didi',
  business: w('滴滴打车', 'Dīdī dǎchē', 'Didi'),
  card_title: w('你叫了一辆滴滴，司机打电话来了', 'Nǐ jiào le yí liàng Dīdī, sījī dǎ diànhuà lái le', 'You booked a Didi — the driver is calling you'),
  console_title: w('滴滴车主 · 接单中', 'Dīdī chēzhǔ · jiēdān zhōng', 'Didi driver · on a job'),
  badges: { a: 'You’re the passenger', b: 'You’re the driver' },
  tasks: [
    { title: 'The driver is here', title_zh: '司机到了', mode: 'arrived' },
    { title: 'The driver can’t find you', title_zh: '找不到人', mode: 'wrong_pin' },
    { title: 'No stopping here', title_zh: '这儿不能停车', mode: 'no_stop' },
  ],
  staff_phrases: [
    w('喂，您好，我是滴滴司机。', 'Wéi, nín hǎo, wǒ shì Dīdī sījī.', 'Hello, I’m your Didi driver.'),
    w('您手机尾号是多少？', 'Nín shǒujī wěihào shì duōshao?', 'What are the last four digits of your phone?'),
    w('您在哪个门？', 'Nín zài nǎge mén?', 'Which gate are you at?'),
    w('我到了，在北门门口。', 'Wǒ dào le, zài běi mén ménkǒu.', 'I’m here, outside the north gate.'),
    w('我没看到您。', 'Wǒ méi kàndào nín.', 'I can’t see you.'),
    w('这儿不能停车，您能走到东门吗？', 'Zhèr bù néng tíngchē, nín néng zǒu dào dōng mén ma?', 'I can’t stop here — can you walk to the east gate?'),
    w('我的车是白色的，车牌号是沪A·D7352。', 'Wǒ de chē shì báisè de, chēpáihào shì Hù A D qī sān wǔ èr.', 'My car is white, the plate is 沪A·D7352.'),
    w('我大概三分钟到。', 'Wǒ dàgài sān fēnzhōng dào.', 'I’ll be there in about three minutes.'),
    w('几个人？有行李吗？', 'Jǐ gè rén? Yǒu xíngli ma?', 'How many of you? Any luggage?'),
    w('去哪儿？', 'Qù nǎr?', 'Where to?'),
  ],
  caller_phrases: [
    w('喂，你好，我在人民公园北门。', 'Wéi, nǐ hǎo, wǒ zài Rénmín Gōngyuán běi mén.', 'Hello, I’m at the north gate of People’s Park.'),
    w('我手机尾号是二九四六。', 'Wǒ shǒujī wěihào shì èr jiǔ sì liù.', 'The last four digits of my phone are 2946.'),
    w('你在哪儿？我没看到你的车。', 'Nǐ zài nǎr? Wǒ méi kàndào nǐ de chē.', 'Where are you? I can’t see your car.'),
    w('你的车牌号是多少？', 'Nǐ de chēpáihào shì duōshao?', 'What’s your number plate?'),
    w('什么颜色的车？', 'Shénme yánsè de chē?', 'What colour is the car?'),
    w('你还有多久到？', 'Nǐ hái yǒu duōjiǔ dào?', 'How long until you get here?'),
    w('好的，我马上过去。', 'Hǎo de, wǒ mǎshàng guòqù.', 'OK, I’ll come right over.'),
    w('能再说一遍吗？', 'Néng zài shuō yí biàn ma?', 'Could you say that again?'),
  ],
  pickups: [
    {
      id: 'park',
      name: w('人民公园', 'Rénmín Gōngyuán', 'People’s Park'),
      spots: [
        { id: 'north', name: w('北门', 'běi mén', 'the north gate'), near: w('地铁站A口旁边', 'dìtiězhàn A kǒu pángbiān', 'next to subway exit A'), x: 50, y: 8, stop: true },
        { id: 'east', name: w('东门', 'dōng mén', 'the east gate'), near: w('便利店门口', 'biànlìdiàn ménkǒu', 'outside the convenience store'), x: 92, y: 50, stop: true },
        { id: 'south', name: w('南门', 'nán mén', 'the south gate'), near: w('公交车站旁边', 'gōngjiāochē zhàn pángbiān', 'next to the bus stop'), x: 50, y: 92, stop: false, why: w('那儿是公交车站', 'nàr shì gōngjiāochē zhàn', 'it’s a bus stop') },
        { id: 'west', name: w('西门', 'xī mén', 'the west gate'), near: w('银行对面', 'yínháng duìmiàn', 'opposite the bank'), x: 8, y: 50, stop: true },
      ],
    },
    {
      id: 'museum',
      name: w('科技馆', 'Kējìguǎn', 'the Science Museum'),
      spots: [
        { id: 'back', name: w('后门', 'hòu mén', 'the back entrance'), near: w('停车场入口旁边', 'tíngchēchǎng rùkǒu pángbiān', 'next to the car park entrance'), x: 50, y: 8, stop: true },
        { id: 'side', name: w('侧门', 'cè mén', 'the side entrance'), near: w('咖啡馆门口', 'kāfēiguǎn ménkǒu', 'outside the café'), x: 92, y: 40, stop: true },
        { id: 'front', name: w('正门', 'zhèng mén', 'the main entrance'), near: w('广场前面', 'guǎngchǎng qiánmiàn', 'in front of the square'), x: 50, y: 92, stop: false, why: w('门口是步行街', 'ménkǒu shì bùxíngjiē', 'it’s a pedestrian street') },
        { id: 'corner', name: w('西南角', 'xīnán jiǎo', 'the south-west corner'), near: w('红绿灯旁边', 'hónglǜdēng pángbiān', 'by the traffic lights'), x: 8, y: 86, stop: true },
      ],
    },
    {
      id: 'plaza',
      name: w('阳光广场', 'Yángguāng Guǎngchǎng', 'Sunshine Plaza'),
      spots: [
        { id: 'gate1', name: w('一号门', 'yī hào mén', 'Gate 1'), near: w('电影院旁边', 'diànyǐngyuàn pángbiān', 'next to the cinema'), x: 20, y: 8, stop: true },
        { id: 'gate2', name: w('二号门', 'èr hào mén', 'Gate 2'), near: w('地铁站出口旁边', 'dìtiězhàn chūkǒu pángbiān', 'next to the subway exit'), x: 80, y: 8, stop: false, why: w('门口是公交车道', 'ménkǒu shì gōngjiāo chēdào', 'there’s a bus lane outside') },
        { id: 'gate3', name: w('三号门', 'sān hào mén', 'Gate 3'), near: w('超市门口', 'chāoshì ménkǒu', 'outside the supermarket'), x: 92, y: 70, stop: true },
        { id: 'garage', name: w('地下停车场出口', 'dìxià tíngchēchǎng chūkǒu', 'the underground car park exit'), near: w('洗车店旁边', 'xǐchēdiàn pángbiān', 'next to the car wash'), x: 30, y: 92, stop: true },
      ],
    },
    {
      id: 'library',
      name: w('市图书馆', 'Shì Túshūguǎn', 'the City Library'),
      spots: [
        { id: 'north', name: w('北门', 'běi mén', 'the north gate'), near: w('学校对面', 'xuéxiào duìmiàn', 'opposite the school'), x: 50, y: 8, stop: false, why: w('对面是学校', 'duìmiàn shì xuéxiào', 'there’s a school opposite') },
        { id: 'east', name: w('东边的路口', 'dōngbian de lùkǒu', 'the crossroads on the east side'), near: w('加油站旁边', 'jiāyóuzhàn pángbiān', 'next to the petrol station'), x: 92, y: 50, stop: true },
        { id: 'main', name: w('正门', 'zhèng mén', 'the main entrance'), near: w('台阶下面', 'táijiē xiàmiàn', 'at the bottom of the steps'), x: 50, y: 92, stop: true },
        { id: 'west', name: w('西门', 'xī mén', 'the west gate'), near: w('自行车停车点旁边', 'zìxíngchē tíngchēdiǎn pángbiān', 'by the bike racks'), x: 8, y: 50, stop: true },
      ],
    },
  ],
  destinations: [
    o('station', '火车站', 'huǒchēzhàn', 'the railway station'),
    o('airport', '机场二号航站楼', 'jīchǎng èr hào hángzhànlóu', 'the airport, Terminal 2'),
    o('hospital', '市中心医院', 'shì zhōngxīn yīyuàn', 'the City Centre Hospital'),
    o('hotel', '江边酒店', 'Jiāngbiān Jiǔdiàn', 'the Riverside Hotel'),
    o('university', '大学东门', 'dàxué dōng mén', 'the university’s east gate'),
    o('oldstreet', '老街', 'lǎo jiē', 'the Old Street'),
  ],
  colours: [
    o('white', '白色', 'báisè', 'white'),
    o('black', '黑色', 'hēisè', 'black'),
    o('silver', '银色', 'yínsè', 'silver'),
    o('red', '红色', 'hóngsè', 'red'),
    o('blue', '蓝色', 'lánsè', 'blue'),
    o('grey', '灰色', 'huīsè', 'grey'),
  ],
  cars: [
    o('saloon', '轿车', 'jiàochē', 'saloon car'),
    o('suv', '越野车', 'yuèyěchē', 'SUV'),
    o('van', '商务车', 'shāngwùchē', 'people carrier'),
  ],
  provinces: [
    o('jing', '京', 'Jīng', 'Beijing'),
    o('hu', '沪', 'Hù', 'Shanghai'),
    o('yue', '粤', 'Yuè', 'Guangdong'),
    o('zhe', '浙', 'Zhè', 'Zhejiang'),
    o('su', '苏', 'Sū', 'Jiangsu'),
    o('chuan', '川', 'Chuān', 'Sichuan'),
  ],
};

/** 🏨 酒店入住 / 退房 — at the front desk of the Riverside Hotel (the one he books by phone). */
const HOTEL: ErrandSpec = {
  id: 'errand-hotel',
  kind: 'errand',
  title: 'Check in & out of a hotel',
  title_zh: '酒店入住 / 退房',
  level: 'intermediate',
  topic: 'At the hotel front desk',
  summary: 'One checks in (and out) with a task card in English, the other is the receptionist with the arrivals, the room, the deposit and the bill — then requests, a problem with the room and a wrong bill.',
  role_names: { a: 'Guest', b: 'Reception' },
  tutor_role: 'b',
  venue: 'hotel',
  business: w('江边酒店', 'Jiāngbiān Jiǔdiàn', 'the Riverside Hotel'),
  card_title: w('你在江边酒店的前台', 'Nǐ zài Jiāngbiān Jiǔdiàn de qiántái', 'You’re at the front desk of the Riverside Hotel'),
  console_title: w('江边酒店 · 前台', 'Jiāngbiān Jiǔdiàn · qiántái', 'Riverside Hotel · front desk'),
  badges: { a: 'You’re the guest', b: 'You’re at reception' },
  tasks: [
    { title: 'Check in', title_zh: '办理入住', mode: 'checkin' },
    { title: 'Check in with requests', title_zh: '入住 · 提要求', mode: 'requests' },
    { title: 'Something’s wrong with the room', title_zh: '房间有问题', mode: 'problem' },
    { title: 'Check out', title_zh: '退房', mode: 'checkout' },
    { title: 'The bill is wrong', title_zh: '账单不对', mode: 'bill' },
  ],
  staff_phrases: [
    w('您好，欢迎光临。', 'Nín hǎo, huānyíng guānglín.', 'Hello, welcome.'),
    w('您有预订吗？', 'Nín yǒu yùdìng ma?', 'Do you have a booking?'),
    w('您贵姓？是哪个字？', 'Nín guìxìng? Shì nǎge zì?', 'Your surname? Which character?'),
    w('请出示一下您的护照。', 'Qǐng chūshì yíxià nín de hùzhào.', 'May I see your passport, please?'),
    w('您住几晚？', 'Nín zhù jǐ wǎn?', 'How many nights are you staying?'),
    w('押金五百块，退房的时候退给您。', 'Yājīn wǔbǎi kuài, tuìfáng de shíhou tuì gěi nín.', 'The deposit is ¥500 — you get it back when you check out.'),
    w('您的房间是一二零八，这是房卡。', 'Nín de fángjiān shì yāo èr líng bā, zhè shì fángkǎ.', 'Your room is 1208 — here’s the key card.'),
    w('早餐在二楼，早上七点到十点。', 'Zǎocān zài èr lóu, zǎoshang qī diǎn dào shí diǎn.', 'Breakfast is on the 2nd floor, 7 to 10 am.'),
    w('您用了迷你吧吗？', 'Nín yòng le mínǐbā ma?', 'Did you have anything from the minibar?'),
    w('需要开发票吗？个人还是公司？', 'Xūyào kāi fāpiào ma? Gèrén háishi gōngsī?', 'Do you need an invoice? Personal or for a company?'),
    w('不好意思，我马上给您改。', 'Bù hǎoyìsi, wǒ mǎshàng gěi nín gǎi.', 'Sorry — I’ll correct it right away.'),
    w('一共是……块。', 'Yígòng shì …… kuài.', 'That’s ¥… in total.'),
  ],
  caller_phrases: [
    w('你好，我要办理入住。', 'Nǐ hǎo, wǒ yào bànlǐ rùzhù.', 'Hello, I’d like to check in.'),
    w('我在网上订了一间房。', 'Wǒ zài wǎngshang dìng le yì jiān fáng.', 'I booked a room online.'),
    w('这是我的护照。', 'Zhè shì wǒ de hùzhào.', 'Here’s my passport.'),
    w('早餐几点开始？', 'Zǎocān jǐ diǎn kāishǐ?', 'What time does breakfast start?'),
    w('可以晚一点退房吗？', 'Kěyǐ wǎn yìdiǎn tuìfáng ma?', 'Can I check out a bit later?'),
    w('我房间的空调坏了。', 'Wǒ fángjiān de kōngtiáo huài le.', 'The air-con in my room is broken.'),
    w('我要退房。', 'Wǒ yào tuìfáng.', 'I’d like to check out.'),
    w('这个不对，我没喝啤酒。', 'Zhège bú duì, wǒ méi hē píjiǔ.', 'This isn’t right — I didn’t have a beer.'),
    w('一共多少钱？', 'Yígòng duōshao qián?', 'How much is it in total?'),
  ],
  room_types: [
    o('double', '大床房', 'dàchuángfáng', 'a double room', { price: 420 }),
    o('twin', '双床房', 'shuāngchuángfáng', 'a twin room', { price: 460 }),
    o('family', '家庭房', 'jiātíngfáng', 'a family room', { price: 580 }),
    o('suite', '套房', 'tàofáng', 'a suite', { price: 880 }),
  ],
  requests: [
    o('nonsmoking', '无烟', 'wúyān', 'non-smoking', { say: w('无烟房', 'wúyānfáng', 'a non-smoking room') }),
    o('high', '高楼层', 'gāo lóucéng', 'high floor', { say: w('高一点的楼层', 'gāo yìdiǎn de lóucéng', 'a higher floor') }),
    o('quiet', '安静', 'ānjìng', 'quiet', { say: w('安静一点的房间', 'ānjìng yìdiǎn de fángjiān', 'a quieter room') }),
    o('bed', '加床', 'jiā chuáng', 'extra bed', { say: w('加一张床', 'jiā yì zhāng chuáng', 'an extra bed') }),
    o('late', '延迟退房', 'yánchí tuìfáng', 'late check-out'),
  ],
  minibar: [
    o('water', '矿泉水', 'kuàngquánshuǐ', 'water', { price: 5, say: w('一瓶矿泉水', 'yì píng kuàngquánshuǐ', 'a bottle of water') }),
    o('cola', '可乐', 'kělè', 'cola', { price: 8, say: w('一罐可乐', 'yí guàn kělè', 'a can of cola') }),
    o('beer', '啤酒', 'píjiǔ', 'beer', { price: 15, say: w('一瓶啤酒', 'yì píng píjiǔ', 'a beer') }),
    o('crisps', '薯片', 'shǔpiàn', 'crisps', { price: 12, say: w('一包薯片', 'yì bāo shǔpiàn', 'a bag of crisps') }),
    o('chocolate', '巧克力', 'qiǎokèlì', 'chocolate', { price: 18, say: w('一块巧克力', 'yí kuài qiǎokèlì', 'a bar of chocolate') }),
    o('noodles', '方便面', 'fāngbiànmiàn', 'instant noodles', { price: 10, say: w('一桶方便面', 'yì tǒng fāngbiànmiàn', 'a pot of instant noodles') }),
  ],
  problems: [
    o('aircon', '空调', 'kōngtiáo', 'air-con', { say: w('房间的空调坏了', 'fángjiān de kōngtiáo huài le', 'The air-con in the room is broken') }),
    o('hotwater', '热水', 'rèshuǐ', 'hot water', { say: w('洗澡没有热水', 'xǐzǎo méiyǒu rèshuǐ', 'There’s no hot water in the shower') }),
    o('wifi', '无线网', 'wúxiànwǎng', 'Wi-Fi', { say: w('无线网连不上', 'wúxiànwǎng lián bu shàng', 'The Wi-Fi won’t connect') }),
    o('tv', '电视', 'diànshì', 'TV', { say: w('电视打不开', 'diànshì dǎ bu kāi', 'The TV won’t turn on') }),
    o('toilet', '马桶', 'mǎtǒng', 'toilet', { say: w('马桶堵了', 'mǎtǒng dǔ le', 'The toilet is blocked') }),
  ],
};

/** The errands, in the picker's order (they join the catalogue). */
export const ERRAND_SCENARIOS: ErrandSpec[] = [DIDI, HOTEL];
