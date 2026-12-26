/**
 * 🗺️ China map — the facts on a CITY's place card (docs/GEOGRAPHY.md "City facts"): the 15 major cities that aren't a
 * municipality, the 30 second-tier cities and the 7 other capitals (the four municipalities use their Round 3 facts,
 * facts-source.ts). The same rules as there: conservative, only well-established facts, one short Chinese sentence each
 * with its English, neutral on politics; the pinyin is written by `npm run build:china-facts` (a 4th element = pinyin
 * by hand, where the automatic line cuts a name wrongly).
 *
 * `checked` = the Chinese Wikipedia articles each city's facts were checked against (Dec 2026); a fact whose claim
 * wasn't there was dropped or reworded to what the article says. Not used by the apps.
 */
import type { FactSource } from './facts-source';

export interface CityFactSource {
  checked: string[];
  facts: FactSource[];
}

export const CITY_FACT_SOURCES: Record<string, CityFactSource> = {
  // ---------------------------------------------------------------- major cities (一线 + 新一线)
  'guangdong.guangzhou': {
    checked: ['广州市', '广州话', '中国进出口商品交易会', '一口通商', '广州塔'],
    facts: [
      ['capital', '广州是广东的省会。', 'Guangzhou is the capital of Guangdong.'],
      ['culture', '广州又叫羊城。', 'Guangzhou is also called the City of Goats (羊城).'],
      ['geography', '珠江从广州市中心流过。', 'The Pearl River flows through the centre of Guangzhou.'],
      ['language', '广州话是粤语的标准音。', "Guangzhou's dialect is the standard form of Cantonese."],
      ['food', '广州人爱喝早茶，吃点心。', 'People in Guangzhou love morning tea with dim sum.'],
      ['economy', '广交会每年在广州举办两次。', 'The Canton Fair is held in Guangzhou twice a year.'],
      ['history', '清朝时，广州曾经是唯一对西方开放的港口。', 'In the Qing dynasty Guangzhou was for a time the only port open to Western trade.'],
      ['culture', '广州塔高六百米。', 'The Canton Tower is 600 metres tall.'],
    ],
  },
  'guangdong.shenzhen': {
    checked: ['深圳市', '深圳经济特区', '深圳河', '平安金融中心'],
    facts: [
      ['economy', '深圳一九八零年成为经济特区。', 'Shenzhen became a special economic zone in 1980.'],
      ['economy', '华为、腾讯和比亚迪的总部都在深圳。', 'Huawei, Tencent and BYD all have their headquarters in Shenzhen.'],
      ['geography', '深圳和香港隔着一条深圳河。', 'Only the Shenzhen River lies between Shenzhen and Hong Kong.'],
      ['people', '深圳是一座移民城市，很多人来自外地。', 'Shenzhen is a city of migrants: many people come from other places.'],
      ['history', '一九七九年，宝安县改成了深圳市。', "In 1979 Bao'an County became the city of Shenzhen."],
      ['economy', '做无人机的大疆也在深圳。', 'The drone maker DJI is in Shenzhen too.'],
      ['culture', '平安金融中心高五百九十九米。', 'The Ping An Finance Centre is 599 metres tall.'],
    ],
  },
  'sichuan.chengdu': {
    checked: ['成都市', '成都大熊猫繁育研究基地', '蜀汉', '杜甫草堂', '交子'],
    facts: [
      ['capital', '成都是四川的省会。', 'Chengdu is the capital of Sichuan.'],
      ['culture', '成都有大熊猫繁育研究基地。', 'Chengdu has the Research Base of Giant Panda Breeding.'],
      ['food', '成都是联合国教科文组织的美食之都。', 'Chengdu is a UNESCO City of Gastronomy.'],
      ['culture', '成都人喜欢在茶馆喝茶、聊天。', 'People in Chengdu like to drink tea and chat in teahouses.'],
      ['history', '三国时期，成都是蜀汉的都城。', 'In the Three Kingdoms period Chengdu was the capital of Shu Han.'],
      ['history', '世界上最早的纸币交子出现在成都。', "The world's earliest paper money, the jiaozi, appeared in Chengdu."],
      ['culture', '诗人杜甫在成都住过几年。', 'The poet Du Fu lived in Chengdu for some years.'],
    ],
  },
  'zhejiang.hangzhou': {
    checked: ['杭州市', '西湖', '阿里巴巴集团', '龙井茶', '京杭大运河', '2022年亚洲运动会'],
    facts: [
      ['capital', '杭州是浙江的省会。', 'Hangzhou is the capital of Zhejiang.'],
      ['geography', '西湖在杭州，是世界文化遗产。', 'West Lake, a World Heritage site, is in Hangzhou.'],
      ['economy', '阿里巴巴的总部在杭州。', 'Alibaba has its headquarters in Hangzhou.'],
      ['food', '龙井茶产自杭州的西湖附近。', 'Longjing (Dragon Well) tea comes from near West Lake in Hangzhou.'],
      ['history', '南宋的都城在杭州，那时候叫临安。', "The Southern Song capital was Hangzhou, then called Lin'an."],
      ['geography', '京杭大运河从北京一直到杭州。', 'The Grand Canal runs all the way from Beijing to Hangzhou.'],
      ['history', '二零二三年，杭州举办了亚运会。', 'Hangzhou hosted the Asian Games in 2023.'],
    ],
  },
  'hubei.wuhan': {
    checked: ['武汉市', '黄鹤楼', '武昌起义', '热干面', '武汉长江大桥', '武汉大学'],
    facts: [
      ['capital', '武汉是湖北的省会。', 'Wuhan is the capital of Hubei.'],
      ['geography', '长江和汉江在武汉汇合。', 'The Yangtze and the Han River meet in Wuhan.'],
      ['geography', '武汉由武昌、汉口和汉阳三镇组成。', 'Wuhan is made up of three towns: Wuchang, Hankou and Hanyang.'],
      ['food', '热干面是武汉有名的早餐。', "Hot dry noodles are Wuhan's famous breakfast."],
      ['culture', '黄鹤楼在武昌的蛇山上。', 'The Yellow Crane Tower stands on Snake Hill in Wuchang.'],
      ['history', '一九一一年，辛亥革命从武昌开始。', 'The Revolution of 1911 began in Wuchang.'],
      ['geography', '武汉长江大桥是长江上第一座大桥。', 'The Wuhan Yangtze River Bridge was the first bridge over the Yangtze.'],
      ['culture', '春天，很多人去武汉大学看樱花。', 'In spring many people go to Wuhan University to see the cherry blossoms.'],
    ],
  },
  'jiangsu.suzhou': {
    checked: ['苏州市', '苏州古典园林', '拙政园', '昆曲', '苏州工业园区', '苏绣'],
    facts: [
      ['culture', '苏州的古典园林是世界文化遗产。', "Suzhou's classical gardens are a World Heritage site."],
      ['culture', '拙政园是苏州最有名的园林之一。', "The Humble Administrator's Garden is one of Suzhou's most famous gardens."],
      ['geography', '太湖在苏州的西边。', 'Lake Tai is to the west of Suzhou.'],
      ['economy', '苏州是江苏的经济中心。', 'Suzhou is the economic centre of Jiangsu.'],
      ['culture', '苏州的丝绸和刺绣很有名。', "Suzhou's silk and embroidery are famous."],
      ['history', '春秋时期，苏州是吴国的都城。', 'In the Spring and Autumn period Suzhou was the capital of the state of Wu.'],
      ['culture', '昆曲起源于苏州的昆山。', 'Kunqu opera comes from Kunshan, in Suzhou.'],
      ['economy', '苏州工业园区是中国和新加坡一起建的。', 'Suzhou Industrial Park was built by China and Singapore together.'],
    ],
  },
  'shaanxi.xian': {
    checked: ['西安市', '兵马俑', '西安城墙', '大雁塔', '羊肉泡馍', '丝绸之路'],
    facts: [
      ['capital', '西安是陕西的省会。', "Xi'an is the capital of Shaanxi."],
      ['culture', '兵马俑在西安的临潼区。', "The Terracotta Army is in Xi'an's Lintong District."],
      ['history', '西安古时候叫长安，是十三朝古都。', "In ancient times Xi'an was called Chang'an; thirteen dynasties had their capital here."],
      ['history', '丝绸之路从长安开始。', "The Silk Road began in Chang'an."],
      ['culture', '西安城墙是明朝修建的。', "Xi'an's city wall was built in the Ming dynasty."],
      ['food', '羊肉泡馍和肉夹馍是西安的名吃。', "Lamb stew with torn bread and roujiamo are Xi'an's famous dishes."],
      ['culture', '大雁塔是唐朝修建的。', 'The Giant Wild Goose Pagoda was built in the Tang dynasty.'],
    ],
  },
  'jiangsu.nanjing': {
    checked: ['南京市', '中山陵', '盐水鸭', '夫子庙', '侵华日军南京大屠杀遇难同胞纪念馆'],
    facts: [
      ['capital', '南京是江苏的省会。', 'Nanjing is the capital of Jiangsu.'],
      ['history', '南京是六朝古都。', 'Nanjing was the capital of six dynasties.'],
      ['history', '明朝刚建立的时候，首都在南京。', 'When the Ming dynasty was founded its capital was Nanjing.'],
      ['geography', '长江从南京流过。', 'The Yangtze flows through Nanjing.'],
      ['food', '盐水鸭是南京的特产。', "Salted duck is Nanjing's speciality."],
      ['culture', '中山陵是孙中山的陵墓。', 'The Sun Yat-sen Mausoleum is the tomb of Sun Yat-sen.'],
      ['culture', '夫子庙在秦淮河边。', 'The Confucius Temple is beside the Qinhuai River.'],
      ['history', '南京大屠杀遇难同胞纪念馆在南京。', 'The memorial hall for the victims of the 1937 Nanjing Massacre is here.'],
    ],
  },
  'hunan.changsha': {
    checked: ['长沙市', '橘子洲', '马王堆汉墓', '岳麓书院', '臭豆腐', '茶颜悦色', '湖南卫视'],
    facts: [
      ['capital', '长沙是湖南的省会。', 'Changsha is the capital of Hunan.'],
      ['geography', '湘江从长沙流过。', 'The Xiang River flows through Changsha.'],
      ['geography', '橘子洲是湘江里的一个小岛。', 'Orange Isle is a small island in the Xiang River.'],
      ['food', '臭豆腐是长沙有名的小吃。', 'Stinky tofu is a famous Changsha snack.'],
      ['history', '马王堆汉墓是在长沙发现的。', 'The Han tombs of Mawangdui were found in Changsha.'],
      ['culture', '岳麓书院有一千多年的历史。', 'Yuelu Academy has a history of over a thousand years.'],
      ['food', '奶茶品牌茶颜悦色来自长沙。', 'The milk-tea brand Chayan Yuese (Sexy Tea) comes from Changsha.'],
    ],
  },
  'henan.zhengzhou': {
    checked: ['郑州市', '郑州商城', '少林寺', '富士康科技集团', '蜜雪冰城', '烩面'],
    facts: [
      ['capital', '郑州是河南的省会。', 'Zhengzhou is the capital of Henan.'],
      ['geography', '黄河在郑州的北边。', 'The Yellow River is to the north of Zhengzhou.'],
      ['economy', '郑州是中国重要的铁路枢纽。', 'Zhengzhou is an important railway hub.'],
      ['culture', '少林寺在郑州的登封市。', 'The Shaolin Temple is in Dengfeng, part of Zhengzhou.'],
      ['history', '郑州有三千多年前的商代城墙。', 'Zhengzhou has Shang dynasty city walls over three thousand years old.'],
      ['economy', '富士康在郑州生产苹果手机。', 'Foxconn makes iPhones in Zhengzhou.'],
      ['food', '烩面是郑州有名的面食。', 'Huimian (braised noodles) are a famous Zhengzhou dish.'],
      ['economy', '蜜雪冰城的总部在郑州。', 'Mixue, the ice cream and tea chain, has its headquarters in Zhengzhou.'],
    ],
  },
  'anhui.hefei': {
    checked: ['合肥市', '巢湖', '中国科学技术大学', '包拯', '科大讯飞', '蔚来汽车'],
    facts: [
      ['capital', '合肥是安徽的省会。', 'Hefei is the capital of Anhui.'],
      ['geography', '巢湖在合肥，是中国五大淡水湖之一。', "Chaohu, one of China's five great freshwater lakes, is in Hefei."],
      ['culture', '中国科学技术大学在合肥。', 'The University of Science and Technology of China is in Hefei.'],
      ['people', '宋朝的包公是合肥人。', 'Bao Gong, the just judge of the Song dynasty, was from Hefei.'],
      ['economy', '科大讯飞的总部在合肥。', 'The speech technology company iFlytek has its headquarters in Hefei.'],
      ['economy', '电动汽车公司蔚来的中国总部在合肥。', 'The electric car maker NIO has its China headquarters in Hefei.'],
      ['history', '三国时期，合肥是重要的战场。', 'In the Three Kingdoms period Hefei was an important battlefield.'],
    ],
  },
  'shandong.qingdao': {
    checked: ['青岛市', '青岛啤酒', '胶州湾租借地', '海尔集团', '崂山', '2008年夏季奥林匹克运动会帆船比赛'],
    facts: [
      ['geography', '青岛在黄海边上。', 'Qingdao is on the Yellow Sea.'],
      ['food', '青岛啤酒一九零三年在这里创立。', 'Tsingtao beer was founded here in 1903.'],
      ['history', '青岛曾经是德国的租借地。', 'Qingdao was once leased by Germany.'],
      ['economy', '海尔和海信的总部都在青岛。', 'Haier and Hisense both have their headquarters in Qingdao.'],
      ['geography', '崂山在青岛，是道教名山。', 'Mount Lao, a famous Taoist mountain, is in Qingdao.'],
      ['history', '二零零八年奥运会的帆船比赛在青岛举行。', 'The sailing events of the 2008 Olympics were held in Qingdao.'],
      ['food', '青岛人喜欢吃蛤蜊，喝啤酒。', 'People in Qingdao like eating clams and drinking beer.'],
    ],
  },
  'guangdong.dongguan': {
    checked: ['东莞市', '虎门销烟', 'OPPO', '华为', '广东宏远篮球俱乐部'],
    facts: [
      ['geography', '东莞在广州和深圳之间。', 'Dongguan is between Guangzhou and Shenzhen.'],
      ['economy', '东莞的制造业很发达，有很多工厂。', 'Dongguan is a manufacturing city with many factories.'],
      ['people', '东莞的常住人口超过一千万。', 'More than ten million people live in Dongguan.'],
      ['history', '林则徐在东莞的虎门销毁了鸦片。', 'Lin Zexu destroyed the opium at Humen, in Dongguan.'],
      ['economy', '华为在东莞的松山湖有一个大园区。', 'Huawei has a large campus at Songshan Lake in Dongguan.'],
      ['economy', '手机品牌OPPO的总部在东莞。', 'The phone brand OPPO has its headquarters in Dongguan.', 'Shǒujī pǐnpái OPPO de zǒngbù zài Dōngguǎn.'],
      ['culture', '广东宏远篮球队来自东莞。', 'The Guangdong Southern Tigers basketball team is from Dongguan.'],
    ],
  },
  'zhejiang.ningbo': {
    checked: ['宁波市', '宁波舟山港', '汤圆', '天一阁', '杭州湾跨海大桥', '河姆渡遗址'],
    facts: [
      ['geography', '宁波在浙江的东部，靠近东海。', 'Ningbo is in the east of Zhejiang, by the East China Sea.'],
      ['economy', '宁波舟山港的货物吞吐量是世界第一。', 'Ningbo-Zhoushan Port handles more cargo than any other port in the world.'],
      ['food', '宁波汤圆很有名，里面是芝麻馅。', "Ningbo's rice-ball dumplings with sesame filling are famous."],
      ['culture', '天一阁是中国现存最古老的私家藏书楼。', "Tianyi Ge is China's oldest surviving private library."],
      ['geography', '杭州湾跨海大桥连接宁波和嘉兴。', 'The Hangzhou Bay Bridge links Ningbo and Jiaxing.'],
      ['history', '唐朝的时候，宁波叫明州。', 'In the Tang dynasty Ningbo was called Mingzhou.'],
      ['history', '河姆渡遗址在宁波，有约七千年历史。', 'The Hemudu site, about seven thousand years old, is in Ningbo.'],
    ],
  },
  'guangdong.foshan': {
    checked: ['佛山市', '黄飞鸿', '叶问', '顺德区', '广佛线'],
    facts: [
      ['geography', '佛山紧挨着广州，两个城市有地铁相连。', 'Foshan is right next to Guangzhou; a metro line links the two cities.'],
      ['people', '武术家黄飞鸿是佛山人。', 'The martial artist Wong Fei-hung was from Foshan.'],
      ['people', '叶问也是佛山人，他教过李小龙。', 'Ip Man was from Foshan too; he taught Bruce Lee.'],
      ['food', '佛山的顺德是联合国教科文组织的美食之都。', 'Shunde, in Foshan, is a UNESCO City of Gastronomy.'],
      ['economy', '海天酱油的总部在佛山。', 'The soy sauce maker Haitian has its headquarters in Foshan.'],
      ['culture', '佛山的石湾以陶瓷出名。', 'Shiwan, in Foshan, is famous for its ceramics.'],
      ['history', '明清时期，佛山是中国四大名镇之一。', "In Ming and Qing times Foshan was one of China's four famous towns."],
    ],
  },

  // ---------------------------------------------------------------- second tier · north
  'shandong.jinan': {
    checked: ['济南市', '趵突泉', '大明湖', '李清照'],
    facts: [
      ['capital', '济南是山东的省会。', 'Jinan is the capital of Shandong.'],
      ['geography', '济南有很多泉水，又叫泉城。', 'Jinan has many springs and is also called the City of Springs.'],
      ['geography', '趵突泉是济南最有名的泉。', "Baotu Spring is Jinan's most famous spring.", 'Bàotūquán shì Jǐnán zuì yǒumíng de quán.'],
      ['geography', '大明湖在济南的老城区。', "Daming Lake is in Jinan's old town.", 'Dàmínghú zài Jǐnán de lǎo chéngqū.'],
      ['people', '女词人李清照是济南人。', 'The poet Li Qingzhao was from Jinan.'],
    ],
  },
  'liaoning.shenyang': {
    checked: ['沈阳市', '沈阳故宫', '九一八事变', '老边饺子'],
    facts: [
      ['capital', '沈阳是辽宁的省会。', 'Shenyang is the capital of Liaoning.'],
      ['culture', '沈阳故宫是清朝早期的皇宫。', 'The Mukden Palace in Shenyang was the palace of the early Qing.'],
      ['economy', '沈阳是中国重要的重工业城市。', 'Shenyang is an important city for heavy industry.'],
      ['history', '沈阳以前叫盛京，也叫奉天。', 'Shenyang used to be called Shengjing, and also Fengtian.'],
      ['history', '一九三一年，九一八事变在沈阳发生。', 'The Mukden Incident of 18 September 1931 happened in Shenyang.'],
    ],
  },
  'hebei.shijiazhuang': {
    checked: ['石家庄市', '赵州桥', '正定县'],
    facts: [
      ['capital', '石家庄是河北的省会。', 'Shijiazhuang is the capital of Hebei.'],
      ['history', '石家庄是因为铁路发展起来的城市。', 'Shijiazhuang is a city that grew up because of the railway.'],
      ['culture', '赵州桥在石家庄的赵县，是隋朝修建的。', 'The Zhaozhou Bridge in Zhao County was built in the Sui dynasty.'],
      ['culture', '石家庄的正定有很多古老的寺庙。', 'Zhengding, in Shijiazhuang, has many old temples.'],
      ['economy', '石家庄的制药工业很发达。', 'Shijiazhuang has a big pharmaceutical industry.'],
    ],
  },
  'liaoning.dalian': {
    checked: ['大连市', '旅顺口区', '大连造船厂'],
    facts: [
      ['geography', '大连在辽东半岛的南端。', 'Dalian is at the southern tip of the Liaodong Peninsula.'],
      ['economy', '大连是中国东北重要的港口。', 'Dalian is an important port in north-east China.'],
      ['history', '俄国和日本都占领过大连。', 'Both Russia and Japan once occupied Dalian.'],
      ['culture', '大连的足球很有名。', 'Dalian is well known for football.'],
      ['food', '大连的海鲜很有名。', "Dalian's seafood is well known."],
    ],
  },
  'heilongjiang.haerbin': {
    checked: ['哈尔滨市', '圣索菲亚教堂 (哈尔滨)', '哈尔滨啤酒', '2025年亚洲冬季运动会'],
    facts: [
      ['capital', '哈尔滨是黑龙江的省会。', 'Harbin is the capital of Heilongjiang.'],
      ['geography', '哈尔滨的冬天很冷，又叫冰城。', "Harbin's winters are very cold; it is also called the Ice City."],
      ['culture', '哈尔滨每年冬天都有冰雪节。', 'Harbin has an ice and snow festival every winter.'],
      ['culture', '圣索菲亚教堂是俄式建筑。', "Saint Sophia's is a Russian-style church."],
      ['geography', '松花江从哈尔滨流过。', 'The Songhua River flows through Harbin.'],
      ['food', '哈尔滨红肠很有名。', "Harbin's red sausage is famous."],
      ['history', '二零二五年，哈尔滨举办了亚冬会。', 'Harbin hosted the Asian Winter Games in 2025.'],
    ],
  },
  'jilin.changchun': {
    checked: ['长春市', '中国第一汽车集团', '长春电影制片厂', '伪满皇宫博物院', '净月潭国家森林公园'],
    facts: [
      ['capital', '长春是吉林的省会。', 'Changchun is the capital of Jilin.'],
      ['economy', '长春以汽车工业出名。', 'Changchun is famous for making cars.'],
      ['economy', '红旗汽车是在长春生产的。', 'Hongqi (Red Flag) cars are made in Changchun.'],
      ['culture', '长春有历史悠久的电影制片厂。', 'Changchun has a film studio with a long history.'],
      ['history', '溥仪在长春的伪满皇宫住过。', "Puyi, the last emperor, lived in Changchun's Manchukuo palace."],
      ['geography', '净月潭是长春有名的森林公园。', 'Jingyuetan is a well-known forest park in Changchun.'],
    ],
  },
  'jiangsu.xuzhou': {
    checked: ['徐州市', '汉高祖', '徐州汉兵马俑博物馆', '徐工集团'],
    facts: [
      ['geography', '徐州在江苏的西北部。', 'Xuzhou is in the north-west of Jiangsu.'],
      ['economy', '徐州是中国重要的铁路枢纽。', 'Xuzhou is an important railway hub.'],
      ['history', '汉高祖刘邦的老家在徐州。', 'Liu Bang, the first Han emperor, came from Xuzhou.'],
      ['culture', '徐州也有兵马俑，是汉朝的。', 'Xuzhou has terracotta warriors too, from the Han dynasty.'],
      ['economy', '生产工程机械的徐工集团在徐州。', 'XCMG, which makes construction machinery, is in Xuzhou.'],
    ],
  },
  'shanxi.taiyuan': {
    checked: ['太原市', '晋祠', '刀削面', '晋阳', '太原钢铁集团'],
    facts: [
      ['capital', '太原是山西的省会。', 'Taiyuan is the capital of Shanxi.'],
      ['geography', '汾河从太原流过。', 'The Fen River flows through Taiyuan.'],
      ['culture', '晋祠在太原，有宋朝的建筑。', 'The Jinci temple in Taiyuan has buildings from the Song dynasty.'],
      ['food', '太原人爱吃刀削面，也爱吃醋。', 'People in Taiyuan love knife-cut noodles, and vinegar.'],
      ['history', '太原古时候叫晋阳。', 'In ancient times Taiyuan was called Jinyang.'],
      ['economy', '太原生产很多不锈钢。', 'Taiyuan makes a lot of stainless steel.'],
    ],
  },
  'shandong.yantai': {
    checked: ['烟台市', '张裕葡萄酒', '蓬莱阁'],
    facts: [
      ['geography', '烟台在山东半岛，靠近黄海和渤海。', 'Yantai is on the Shandong Peninsula, by the Yellow Sea and the Bohai Sea.'],
      ['economy', '张裕葡萄酒一八九二年在烟台创立。', 'Changyu wine was founded in Yantai in 1892.'],
      ['food', '烟台苹果很有名。', "Yantai's apples are famous."],
      ['culture', '蓬莱阁在烟台的海边。', 'The Penglai Pavilion is by the sea in Yantai.'],
      ['history', '烟台一八六一年开埠。', 'Yantai was opened as a treaty port in 1861.'],
    ],
  },
  'shandong.linyi': {
    checked: ['临沂市', '王羲之', '银雀山汉墓', '银雀山汉简', '沂河'],
    facts: [
      ['people', '临沂是山东人口最多的城市。', 'Linyi has the largest population of any city in Shandong.'],
      ['people', '书法家王羲之出生在临沂。', 'The calligrapher Wang Xizhi was born in Linyi.'],
      ['economy', '临沂有很大的批发市场。', 'Linyi has very large wholesale markets.'],
      ['geography', '沂河从临沂流过。', 'The Yi River flows through Linyi.'],
      ['history', '临沂出土过《孙子兵法》的竹简。', "Bamboo slips of Sun Tzu's Art of War were unearthed in Linyi."],
    ],
  },
  'hebei.baoding': {
    checked: ['保定市', '直隶总督署', '驴肉火烧', '长城汽车', '清西陵'],
    facts: [
      ['geography', '保定在北京和石家庄之间。', 'Baoding is between Beijing and Shijiazhuang.'],
      ['food', '驴肉火烧是保定有名的小吃。', 'Donkey burgers are a famous Baoding snack.'],
      ['history', '清朝的直隶总督住在保定。', 'The Qing governors of Zhili lived in Baoding.', 'Qīngcháo de Zhílì zǒngdū zhù zài Bǎodìng.'],
      ['economy', '长城汽车的总部在保定。', 'Great Wall Motor has its headquarters in Baoding.'],
      ['culture', '清西陵在保定，是清朝皇帝的陵墓。', 'The Western Qing Tombs, where Qing emperors are buried, are in Baoding.'],
    ],
  },
  'henan.luoyang': {
    checked: ['洛阳市', '龙门石窟', '白马寺', '洛阳牡丹花会'],
    facts: [
      ['culture', '龙门石窟在洛阳，是世界文化遗产。', 'The Longmen Grottoes, a World Heritage site, are in Luoyang.'],
      ['history', '洛阳是十三朝古都。', 'Luoyang was the capital of thirteen dynasties.'],
      ['culture', '洛阳的牡丹花很有名。', "Luoyang's peonies are famous."],
      ['culture', '白马寺是中国最早的佛教寺庙。', "The White Horse Temple is China's earliest Buddhist temple."],
      ['food', '洛阳水席有很多汤菜。', "Luoyang's water banquet has many soupy dishes."],
    ],
  },
  'shandong.weifang': {
    checked: ['潍坊市', '潍坊国际风筝会', '寿光市', '莫言'],
    facts: [
      ['culture', '潍坊是有名的风筝之都。', 'Weifang is known as the kite capital.'],
      ['culture', '潍坊每年春天都有国际风筝节。', 'Weifang has an international kite festival every spring.'],
      ['people', '作家莫言来自潍坊的高密。', 'The Nobel-winning writer Mo Yan comes from Gaomi, in Weifang.'],
      ['economy', '潍坊的寿光种很多蔬菜。', 'Shouguang, in Weifang, grows a lot of vegetables.'],
      ['geography', '潍坊在山东的中部。', 'Weifang is in the middle of Shandong.'],
    ],
  },

  // ---------------------------------------------------------------- second tier · south
  'jiangsu.wuxi': {
    checked: ['无锡市', '灵山大佛', '阿炳', '无锡排骨', '惠山泥人'],
    facts: [
      ['geography', '无锡在太湖的北边。', 'Wuxi is on the north side of Lake Tai.'],
      ['culture', '灵山大佛高八十八米。', 'The Lingshan Grand Buddha is 88 metres tall.'],
      ['food', '无锡排骨又甜又香。', "Wuxi's spare ribs are sweet and fragrant."],
      ['people', '写《二泉映月》的阿炳是无锡人。', 'Abing, who composed the erhu piece Erquan Yingyue, was from Wuxi.'],
      ['culture', '无锡的惠山泥人很有名。', "Wuxi's Huishan clay figures are famous."],
      ['economy', '无锡的芯片产业很发达。', 'Wuxi has a strong chip industry.'],
    ],
  },
  'yunnan.kunming': {
    checked: ['昆明市', '滇池', '石林彝族自治县', '国立西南联合大学', '斗南', '中国南方喀斯特'],
    facts: [
      ['capital', '昆明是云南的省会。', 'Kunming is the capital of Yunnan.'],
      ['geography', '昆明四季如春，又叫春城。', 'It is like spring all year in Kunming, so it is called the Spring City.'],
      ['geography', '滇池是昆明的一个大湖。', 'Dianchi is a large lake in Kunming.'],
      ['geography', '石林在昆明，是世界自然遗产。', 'The Stone Forest in Kunming is a natural World Heritage site.'],
      ['economy', '昆明的斗南是亚洲最大的鲜花市场。', "Kunming's Dounan is the largest fresh-flower market in Asia."],
      ['food', '昆明人爱吃米线。', 'People in Kunming love rice noodles.'],
      ['history', '抗战时期，西南联大在昆明。', "During the war against Japan, the National Southwestern Associated University was in Kunming."],
    ],
  },
  'fujian.fuzhou': {
    checked: ['福州市', '三坊七巷', '福州话', '佛跳墙', '林则徐'],
    facts: [
      ['capital', '福州是福建的省会。', 'Fuzhou is the capital of Fujian.'],
      ['culture', '三坊七巷是福州的老街区。', "Three Lanes and Seven Alleys is Fuzhou's old quarter."],
      ['geography', '福州有很多榕树，又叫榕城。', 'Fuzhou has many banyan trees and is also called the Banyan City.'],
      ['geography', '闽江从福州流过。', 'The Min River flows through Fuzhou.'],
      ['food', '佛跳墙是福州的名菜。', 'Buddha Jumps Over the Wall is a famous Fuzhou dish.', 'Fótiàoqiáng shì Fúzhōu de míngcài.'],
      ['language', '福州话和闽南话不一样。', "The Fuzhou dialect is different from Hokkien."],
      ['people', '林则徐是福州人。', 'Lin Zexu was from Fuzhou.'],
    ],
  },
  'fujian.xiamen': {
    checked: ['厦门市', '鼓浪屿', '厦门大学', '沙茶面', '厦门经济特区'],
    facts: [
      ['culture', '鼓浪屿是厦门的小岛，也是世界文化遗产。', 'Gulangyu, a small island in Xiamen, is a World Heritage site.', 'Gǔlàngyǔ shì Xiàmén de xiǎo dǎo, yě shì shìjiè wénhuà yíchǎn.'],
      ['economy', '厦门是中国最早的经济特区之一。', "Xiamen was one of China's first special economic zones."],
      ['language', '厦门人说闽南话。', 'People in Xiamen speak Hokkien (Southern Min).'],
      ['culture', '厦门大学是陈嘉庚创办的。', 'Xiamen University was founded by Tan Kah Kee.'],
      ['food', '沙茶面是厦门有名的小吃。', 'Satay noodles are a famous Xiamen snack.', 'Shāchá miàn shì Xiàmén yǒumíng de xiǎochī.'],
    ],
  },
  'zhejiang.wenzhou': {
    checked: ['温州市', '温州话', '雁荡山', '温州人'],
    facts: [
      ['people', '温州人很会做生意。', 'People from Wenzhou are known for doing business.'],
      ['language', '温州话很难懂，属于吴语。', 'The Wenzhou dialect, a kind of Wu, is hard to understand.'],
      ['geography', '雁荡山在温州。', 'The Yandang Mountains are in Wenzhou.'],
      ['economy', '温州生产很多皮鞋。', 'Wenzhou makes a lot of leather shoes.'],
      ['people', '很多欧洲华人的老家在温州。', 'Many Chinese people in Europe have their roots in Wenzhou.'],
    ],
  },
  'zhejiang.jinhua': {
    checked: ['金华市', '金华火腿', '义乌市', '横店影视城', '双龙洞'],
    facts: [
      ['food', '金华火腿非常有名。', 'Jinhua ham is very famous.'],
      ['economy', '金华的义乌有世界最大的小商品市场。', "Yiwu, in Jinhua, has the world's largest market for small goods."],
      ['culture', '很多古装剧在金华的横店拍摄。', 'Many costume dramas are filmed at Hengdian, in Jinhua.'],
      ['geography', '金华在浙江的中部。', 'Jinhua is in the middle of Zhejiang.'],
      ['geography', '双龙洞是金华有名的山洞。', 'Double Dragon Cave is a well-known cave in Jinhua.'],
    ],
  },
  'fujian.quanzhou': {
    checked: ['泉州市', '泉州：宋元中国的世界海洋商贸中心', '清净寺', '安溪铁观音', '安踏体育', '开元寺 (泉州)'],
    facts: [
      ['history', '宋朝和元朝时，泉州是世界大港。', 'In the Song and Yuan dynasties Quanzhou was one of the great ports of the world.'],
      ['culture', '泉州二零二一年成为世界文化遗产。', 'Quanzhou became a World Heritage site in 2021.'],
      ['culture', '泉州的清净寺是一座古老的清真寺。', "Quanzhou's Qingjing Mosque is very old."],
      ['food', '铁观音茶来自泉州的安溪。', 'Tieguanyin tea comes from Anxi, in Quanzhou.'],
      ['economy', '运动品牌安踏来自泉州的晋江。', 'The sports brand Anta comes from Jinjiang, in Quanzhou.'],
      ['language', '泉州人说闽南话。', 'People in Quanzhou speak Hokkien (Southern Min).'],
    ],
  },
  'guangxi.nanning': {
    checked: ['南宁市', '中国—东盟博览会', '老友粉', '邕江'],
    facts: [
      ['capital', '南宁是广西的首府。', 'Nanning is the capital of Guangxi.'],
      ['geography', '南宁又叫绿城。', 'Nanning is also called the Green City.'],
      ['people', '南宁的壮族人很多。', 'Many Zhuang people live in Nanning.'],
      ['economy', '东盟博览会每年在南宁举办。', 'The China–ASEAN Expo is held in Nanning every year.'],
      ['food', '老友粉是南宁有名的米粉。', 'Laoyou rice noodles are a famous Nanning dish.'],
      ['geography', '邕江从南宁流过。', 'The Yong River flows through Nanning.'],
    ],
  },
  'jiangsu.changzhou': {
    checked: ['常州市', '中华恐龙园', '天宁寺 (常州)', '周有光', '理想汽车'],
    facts: [
      ['culture', '常州有一个恐龙主题公园。', 'Changzhou has a dinosaur theme park.'],
      ['culture', '常州的天宁宝塔高一百五十多米。', "Changzhou's Tianning Pagoda is over 150 metres tall."],
      ['people', '参与制定汉语拼音的周有光是常州人。', 'Zhou Youguang, who helped create pinyin, was from Changzhou.'],
      ['economy', '理想汽车在常州有工厂。', 'The car maker Li Auto has its factory in Changzhou.'],
      ['geography', '常州在南京和上海之间。', 'Changzhou is between Nanjing and Shanghai.'],
    ],
  },
  'jiangxi.nanchang': {
    checked: ['南昌市', '滕王阁', '南昌起义', '海昏侯墓', '瓦罐汤'],
    facts: [
      ['capital', '南昌是江西的省会。', 'Nanchang is the capital of Jiangxi.'],
      ['culture', '滕王阁在赣江边上。', 'The Pavilion of Prince Teng stands by the Gan River.', 'Téngwánggé zài Gànjiāng biān shàng.'],
      ['history', '南昌起义发生在一九二七年。', 'The Nanchang Uprising took place in 1927.'],
      ['history', '海昏侯墓是在南昌发现的。', 'The tomb of the Marquis of Haihun was found in Nanchang.', 'Hǎihūnhóu mù shì zài Nánchāng fāxiàn de.'],
      ['food', '南昌人早上爱吃拌粉，喝瓦罐汤。', 'For breakfast people in Nanchang like mixed rice noodles and clay-pot soup.'],
    ],
  },
  'jiangsu.nantong': {
    checked: ['南通市', '苏通长江公路大桥', '南通博物苑', '张謇', '狼山'],
    facts: [
      ['geography', '南通在长江的北岸，对面是苏州。', 'Nantong is on the north bank of the Yangtze, across from Suzhou.'],
      ['geography', '苏通大桥连接南通和苏州。', 'The Sutong Bridge links Nantong and Suzhou.', 'Sū Tōng Dàqiáo liánjiē Nántōng hé Sūzhōu.'],
      ['culture', '南通博物苑是中国人办的第一座博物馆。', 'Nantong Museum was the first museum founded by a Chinese person.'],
      ['economy', '南通的纺织业很有名。', "Nantong's textile industry is well known."],
      ['geography', '狼山是南通有名的风景区。', 'Langshan (Wolf Hill) is a well-known beauty spot in Nantong.'],
    ],
  },
  'guizhou.guiyang': {
    checked: ['贵阳市', '甲秀楼', '老干妈', '丝娃娃', '肠旺面'],
    facts: [
      ['capital', '贵阳是贵州的省会。', 'Guiyang is the capital of Guizhou.'],
      ['geography', '贵阳夏天很凉快。', 'Summers in Guiyang are cool.'],
      ['culture', '甲秀楼是贵阳的标志。', "Jiaxiu Tower is Guiyang's landmark.", 'Jiǎxiùlóu shì Guìyáng de biāozhì.'],
      ['food', '老干妈辣椒酱来自贵阳。', 'Lao Gan Ma chilli sauce comes from Guiyang.'],
      ['economy', '贵阳有很多大数据公司。', 'Guiyang has many big-data companies.'],
      ['food', '丝娃娃和肠旺面是贵阳小吃。', 'Siwawa wraps and changwang noodles are Guiyang snacks.', 'Sīwáwa hé chángwàng miàn shì Guìyáng xiǎochī.'],
    ],
  },
  'zhejiang.jiaxing': {
    checked: ['嘉兴市', '五芳斋', '乌镇', '世界互联网大会', '海宁市', '金庸', '南湖 (嘉兴)'],
    facts: [
      ['food', '嘉兴的粽子很有名。', "Jiaxing's zongzi are famous."],
      ['culture', '水乡乌镇在嘉兴。', 'The water town of Wuzhen is in Jiaxing.'],
      ['economy', '世界互联网大会在乌镇举办。', 'The World Internet Conference is held in Wuzhen.'],
      ['geography', '很多人去嘉兴的海宁看钱塘江大潮。', 'Many people go to Haining, in Jiaxing, to see the Qiantang tidal bore.'],
      ['people', '写武侠小说的金庸是嘉兴海宁人。', 'Jin Yong, the author of martial arts novels, was from Haining in Jiaxing.'],
    ],
  },
  'guangdong.huizhou': {
    checked: ['惠州市', '惠州西湖', '苏轼', '罗浮山', 'TCL集团'],
    facts: [
      ['geography', '惠州也有一个西湖。', 'Huizhou has a West Lake too.'],
      ['history', '苏东坡在惠州住过。', 'The poet Su Dongpo once lived in Huizhou.'],
      ['geography', '罗浮山是惠州的道教名山。', 'Mount Luofu is a famous Taoist mountain in Huizhou.'],
      ['language', '很多惠州人说客家话。', 'Many people in Huizhou speak Hakka.'],
      ['economy', '生产电视机的TCL在惠州。', 'TCL, which makes televisions, is in Huizhou.', 'Shēngchǎn diànshìjī de TCL zài Huìzhōu.'],
    ],
  },
  'zhejiang.taizhou': {
    checked: ['台州市', '天台山 (浙江)', '国清寺', '台州府城墙', '吉利控股集团', '神仙居'],
    facts: [
      ['language', '台州的台读第一声，不读第二声。', 'The 台 in Taizhou is read in the first tone, not the second.', 'Tāizhōu de tāi dú dì yī shēng, bù dú dì èr shēng.'],
      ['culture', '台州的天台山是佛教天台宗的发源地。', "Taizhou's Mount Tiantai is where Tiantai Buddhism began.", 'Tāizhōu de Tiāntāishān shì Fójiào Tiāntāi Zōng de fāyuándì.'],
      ['economy', '吉利汽车是在台州创立的。', 'The car maker Geely was founded in Taizhou.'],
      ['history', '台州府城墙被叫作江南长城。', "The old city wall of Taizhou is called the Great Wall of the south.", 'Tāizhōu fǔ chéngqiáng bèi jiàozuò Jiāngnán Chángchéng.'],
      ['geography', '台州在浙江的海边。', 'Taizhou is on the coast of Zhejiang.'],
    ],
  },
  'zhejiang.shaoxing': {
    checked: ['绍兴市', '鲁迅', '绍兴酒', '乌篷船', '兰亭集序', '越国'],
    facts: [
      ['people', '绍兴是鲁迅的故乡。', "Shaoxing is Lu Xun's home town."],
      ['food', '绍兴黄酒很有名。', "Shaoxing's rice wine is famous."],
      ['culture', '绍兴是水乡，有很多小河和乌篷船。', 'Shaoxing is a water town with many small rivers and black-awning boats.'],
      ['culture', '王羲之在绍兴写了《兰亭集序》。', 'Wang Xizhi wrote the Preface to the Orchid Pavilion in Shaoxing.', 'Wáng Xīzhī zài Shàoxīng xiě le Lántíng Jí Xù.'],
      ['history', '春秋时期，绍兴是越国的都城。', 'In the Spring and Autumn period Shaoxing was the capital of the state of Yue.'],
    ],
  },
  'guangdong.zhuhai': {
    checked: ['珠海市', '港珠澳大桥', '中国国际航空航天博览会', '格力电器', '珠海渔女'],
    facts: [
      ['geography', '珠海紧挨着澳门。', 'Zhuhai is right next to Macao.'],
      ['economy', '珠海是中国最早的经济特区之一。', "Zhuhai was one of China's first special economic zones."],
      ['geography', '港珠澳大桥连接香港、珠海和澳门。', 'The Hong Kong–Zhuhai–Macao Bridge links the three places.', 'Gǎng Zhū Ào Dàqiáo liánjiē Xiānggǎng, Zhūhǎi hé Àomén.'],
      ['culture', '珠海每两年举办一次航展。', 'Zhuhai holds an air show every two years.'],
      ['economy', '格力空调的总部在珠海。', 'Gree, the air conditioner maker, has its headquarters in Zhuhai.'],
    ],
  },

  // ---------------------------------------------------------------- the other capitals
  'xizang.lasa': {
    checked: ['拉萨市', '布达拉宫', '大昭寺', '青藏铁路', '酥油茶'],
    facts: [
      ['capital', '拉萨是西藏的首府。', 'Lhasa is the capital of Tibet.'],
      ['culture', '布达拉宫在拉萨。', 'The Potala Palace is in Lhasa.'],
      ['geography', '拉萨的海拔有三千六百多米。', 'Lhasa is over 3,600 metres above sea level.'],
      ['geography', '拉萨阳光很多，又叫日光城。', 'Lhasa has a lot of sunshine and is also called the Sunlight City.'],
      ['culture', '大昭寺是藏传佛教的重要寺庙。', 'The Jokhang is an important temple of Tibetan Buddhism.'],
      ['history', '青藏铁路二零零六年通到拉萨。', 'The Qinghai–Tibet railway reached Lhasa in 2006.'],
      ['food', '拉萨人常喝酥油茶和甜茶。', 'People in Lhasa often drink butter tea and sweet tea.'],
    ],
  },
  'xinjiang.wulumuqi': {
    checked: ['乌鲁木齐市', '新疆国际大巴扎', '天山'],
    facts: [
      ['capital', '乌鲁木齐是新疆的首府。', 'Urumqi is the capital of Xinjiang.'],
      ['geography', '乌鲁木齐是世界上离海最远的大城市。', 'Urumqi is the big city farthest from the sea in the world.'],
      ['geography', '乌鲁木齐在天山的北边。', 'Urumqi is on the north side of the Tian Shan mountains.'],
      ['culture', '国际大巴扎是乌鲁木齐有名的市场。', 'The International Grand Bazaar is a famous market in Urumqi.', 'Guójì Dà Bāzhā shì Wūlǔmùqí yǒumíng de shìchǎng.'],
      ['people', '乌鲁木齐有汉族、维吾尔族、回族等民族。', 'Han, Uyghur, Hui and other peoples live in Urumqi.'],
      ['food', '乌鲁木齐人爱吃烤羊肉和馕。', 'People in Urumqi like roast lamb and nang bread.', 'Wūlǔmùqí rén ài chī kǎo yángròu hé náng.'],
    ],
  },
  'hainan.haikou': {
    checked: ['海口市', '骑楼', '琼州海峡', '海口石山火山群国家地质公园', '清补凉'],
    facts: [
      ['capital', '海口是海南的省会。', 'Haikou is the capital of Hainan.'],
      ['geography', '海口和广东隔着琼州海峡。', 'The Qiongzhou Strait lies between Haikou and Guangdong.', 'Hǎikǒu hé Guǎngdōng gé zhe Qióngzhōu Hǎixiá.'],
      ['culture', '海口的骑楼老街很有特色。', "Haikou's old arcade streets have a character of their own."],
      ['geography', '海口有一个火山公园。', 'Haikou has a volcano park.'],
      ['food', '清补凉是海口人爱吃的甜品。', 'Qingbuliang is a cold dessert people in Haikou love.', 'Qīngbǔliáng shì Hǎikǒu rén ài chī de tiánpǐn.'],
      ['geography', '海口有很多椰子树，又叫椰城。', 'Haikou has many coconut palms and is also called the Coconut City.'],
    ],
  },
  'neimenggu.huhehaote': {
    checked: ['呼和浩特市', '大召', '昭君墓', '伊利集团', '蒙牛乳业', '烧卖'],
    facts: [
      ['capital', '呼和浩特是内蒙古的首府。', 'Hohhot is the capital of Inner Mongolia.'],
      ['language', '呼和浩特在蒙古语里的意思是青色的城。', 'In Mongolian, Hohhot means "blue city".'],
      ['economy', '伊利和蒙牛的总部都在呼和浩特。', 'The dairy companies Yili and Mengniu both have their headquarters in Hohhot.'],
      ['culture', '大召是呼和浩特有名的寺庙。', 'Dazhao is a famous temple in Hohhot.', 'Dàzhào shì Hūhéhàotè yǒumíng de sìmiào.'],
      ['history', '王昭君的墓在呼和浩特。', 'The tomb of Wang Zhaojun is in Hohhot.'],
      ['food', '呼和浩特人早上爱吃烧卖。', 'People in Hohhot like shaomai for breakfast.'],
    ],
  },
  'gansu.lanzhou': {
    checked: ['兰州市', '兰州牛肉面', '中山桥 (兰州)', '甘肃省博物馆', '铜奔马', '读者 (杂志)'],
    facts: [
      ['capital', '兰州是甘肃的省会。', 'Lanzhou is the capital of Gansu.'],
      ['food', '兰州牛肉面全国有名。', "Lanzhou's beef noodles are famous all over China."],
      ['geography', '黄河从兰州市中心流过。', 'The Yellow River flows through the centre of Lanzhou.'],
      ['history', '中山桥是一座黄河上的老铁桥。', 'Zhongshan Bridge is an old iron bridge over the Yellow River.'],
      ['culture', '有名的铜奔马在甘肃省博物馆。', 'The famous bronze galloping horse is in the Gansu Provincial Museum.', 'Yǒumíng de Tóng Bēnmǎ zài Gānsù Shěng Bówùguǎn.'],
      ['culture', '《读者》杂志是在兰州出版的。', 'The magazine Duzhe (Readers) is published in Lanzhou.'],
    ],
  },
  'qinghai.xining': {
    checked: ['西宁市', '塔尔寺', '东关清真大寺'],
    facts: [
      ['capital', '西宁是青海的省会。', 'Xining is the capital of Qinghai.'],
      ['geography', '西宁在高原上，海拔两千多米。', 'Xining is on the plateau, over 2,000 metres above sea level.'],
      ['geography', '西宁夏天很凉快，又叫夏都。', 'Summers in Xining are cool; it is also called the Summer Capital.'],
      ['culture', '塔尔寺在西宁，是藏传佛教的名寺。', "Kumbum (Ta'er Monastery), a famous Tibetan Buddhist monastery, is in Xining."],
      ['culture', '东关清真大寺是西宁最大的清真寺。', "The Dongguan Mosque is the largest mosque in Xining."],
      ['geography', '青海湖在西宁的西边。', 'Qinghai Lake is to the west of Xining.'],
    ],
  },
  'ningxia.yinchuan': {
    checked: ['银川市', '西夏陵', '贺兰山', '镇北堡西部影城'],
    facts: [
      ['capital', '银川是宁夏的首府。', 'Yinchuan is the capital of Ningxia.'],
      ['history', '银川曾经是西夏的都城。', 'Yinchuan was once the capital of Western Xia.'],
      ['culture', '西夏陵二零二五年成为世界文化遗产。', 'The Xixia Imperial Tombs became a World Heritage site in 2025.'],
      ['geography', '贺兰山在银川的西边。', 'The Helan Mountains are to the west of Yinchuan.'],
      ['people', '银川有很多回族人。', 'Many Hui people live in Yinchuan.'],
      ['economy', '银川附近生产葡萄酒。', 'Wine is made near Yinchuan.'],
    ],
  },
};

/**
 * Names (and the few words the automatic pinyin misreads: 古都 gǔdū) in the cities' facts, 汉字 → pinyin as written. The
 * places of the map (places.ts) are added by the build.
 */
export const CITY_FACT_NAMES: Record<string, string> = {
  羊城: 'Yángchéng', 珠江: 'Zhūjiāng', 广州话: 'Guǎngzhōuhuà', 粤语: 'Yuèyǔ', 广交会: 'Guǎngjiāohuì', 清朝: 'Qīngcháo', 西方: 'Xīfāng', 广州塔: 'Guǎngzhōu Tǎ',
  华为: 'Huáwéi', 腾讯: 'Téngxùn', 比亚迪: 'Bǐyàdí', 深圳河: 'Shēnzhènhé', 宝安县: "Bǎo'ān Xiàn", 深圳市: 'Shēnzhèn Shì', 大疆: 'Dàjiāng', 平安金融中心: "Píng'ān Jīnróng Zhōngxīn",
  联合国教科文组织: 'Liánhéguó Jiàokēwén Zǔzhī', 美食之都: 'měishí zhī dū', 三国时期: 'Sānguó shíqī', 蜀汉: 'Shǔ Hàn', 都城: 'dūchéng', 交子: 'jiāozǐ', 杜甫: 'Dù Fǔ', 几年: 'jǐ nián',
  西湖: 'Xīhú', 阿里巴巴: 'Ālǐbābā', 龙井茶: 'Lóngjǐng chá', 南宋: 'Nán Sòng', 临安: "Lín'ān", 京杭大运河: 'Jīng-Háng Dà Yùnhé', 亚运会: 'Yàyùnhuì',
  长江: 'Chángjiāng', 汉江: 'Hànjiāng', 武昌: 'Wǔchāng', 汉口: 'Hànkǒu', 汉阳: 'Hànyáng', 三镇: 'sān zhèn', 热干面: 'règānmiàn', 黄鹤楼: 'Huánghèlóu', 蛇山上: 'Shéshān shàng', 辛亥革命: 'Xīnhài Gémìng',
  武汉长江大桥: 'Wǔhàn Chángjiāng Dàqiáo', 长江上: 'Chángjiāng shàng', 第一座: 'dì yī zuò', 武汉大学: 'Wǔhàn Dàxué',
  拙政园: 'Zhuōzhèngyuán', 太湖: 'Tàihú', 春秋时期: 'Chūnqiū shíqī', 吴国: 'Wúguó', 昆曲: 'Kūnqǔ', 昆山: 'Kūnshān', 苏州工业园区: 'Sūzhōu Gōngyè Yuánqū', 新加坡: 'Xīnjiāpō',
  临潼区: 'Líntóng Qū', 长安: "Cháng'ān", 十三朝: 'shísān cháo', 古都: 'gǔdū', 丝绸之路: 'Sīchóuzhīlù', 明朝: 'Míngcháo', 羊肉泡馍: 'yángròu pàomó', 肉夹馍: 'ròujiāmó', 名吃: 'míngchī', 大雁塔: 'Dàyàntǎ', 唐朝: 'Tángcháo',
  六朝: 'Liùcháo', 的时候: 'de shíhou', 盐水鸭: 'yánshuǐyā', 中山陵: 'Zhōngshānlíng', 孙中山: 'Sūn Zhōngshān', 夫子庙: 'Fūzǐmiào', 秦淮河: 'Qínhuáihé', 南京大屠杀遇难同胞纪念馆: 'Nánjīng Dàtúshā Yùnàn Tóngbāo Jìniànguǎn',
  湘江: 'Xiāngjiāng', 橘子洲: 'Júzizhōu', 小岛: 'xiǎo dǎo', 马王堆汉墓: 'Mǎwángduī Hànmù', 岳麓书院: 'Yuèlù Shūyuàn', 茶颜悦色: 'Cháyán Yuèsè',
  黄河: 'Huánghé', 少林寺: 'Shàolínsì', 登封市: 'Dēngfēng Shì', 商代: 'Shāngdài', 富士康: 'Fùshìkāng', 烩面: 'Huìmiàn', 蜜雪冰城: 'Mìxuě Bīngchéng',
  巢湖: 'Cháohú', 五大: 'wǔ dà', 中国科学技术大学: 'Zhōngguó Kēxué Jìshù Dàxué', 宋朝: 'Sòngcháo', 包公: 'Bāo Gōng', 科大讯飞: 'Kēdà Xùnfēi', 电动汽车: 'diàndòng qìchē', 战场: 'zhànchǎng',
  黄海边上: 'Huánghǎi biān shàng', 黄海: 'Huánghǎi', 渤海: 'Bóhǎi', 德国: 'Déguó', 海尔: "Hǎi'ěr", 海信: 'Hǎixìn', 崂山: 'Láoshān', 道教: 'Dàojiào', 奥运会: 'Àoyùnhuì', 蛤蜊: 'gélí',
  林则徐: 'Lín Zéxú', 虎门: 'Hǔmén', 松山湖: 'Sōngshānhú', 广东宏远: 'Guǎngdōng Hóngyuǎn', 东海: 'Dōnghǎi', 宁波舟山港: 'Níngbō Zhōushān Gǎng', 世界第一: 'shìjiè dì yī', 芝麻馅: 'zhīma xiàn', 蔚来: 'Wèilái', 理想汽车: 'Lǐxiǎng Qìchē',
  天一阁: 'Tiānyīgé', 杭州湾跨海大桥: 'Hángzhōu Wān Kuàhǎi Dàqiáo', 明州: 'Míngzhōu', 河姆渡遗址: 'Hémǔdù yízhǐ', 紧挨着: "jǐn'āizhe", 武术家: 'wǔshùjiā', 黄飞鸿: 'Huáng Fēihóng', 叶问: 'Yè Wèn', 李小龙: 'Lǐ Xiǎolóng',
  顺德区: 'Shùndé Qū', 顺德: 'Shùndé', 海天酱油: 'Hǎitiān jiàngyóu', 石湾: 'Shíwān', 明清时期: 'Míng Qīng shíqī', 四大名镇: 'sì dà míngzhèn',
  泉城: 'Quánchéng', 女词人: 'nǚ círén', 李清照: 'Lǐ Qīngzhào', 沈阳故宫: 'Shěnyáng Gùgōng', 盛京: 'Shèngjīng', 奉天: 'Fèngtiān', 九一八事变: 'Jiǔ-Yībā Shìbiàn', 赵州桥: 'Zhàozhōuqiáo', 赵县: 'Zhào Xiàn', 隋朝: 'Suícháo', 正定: 'Zhèngdìng',
  辽东半岛: 'Liáodōng Bàndǎo', 东北: 'Dōngběi', 俄国: 'Éguó', 日本: 'Rìběn', 冰城: 'Bīngchéng', 冰雪节: 'bīngxuějié', 圣索菲亚教堂: 'Shèng Suǒfēiyà Jiàotáng', 俄式: 'éshì', 松花江: 'Sōnghuājiāng', 红肠: 'hóngcháng', 亚冬会: 'Yàdōnghuì',
  红旗: 'Hóngqí', 历史悠久: 'lìshǐ yōujiǔ', 溥仪: 'Pǔyí', 伪满皇宫: 'Wěi-Mǎn Huánggōng', 净月潭: 'Jìngyuètán', 汉高祖刘邦: 'Hàn Gāozǔ Liú Bāng', 汉朝: 'Hàncháo', 徐工集团: 'Xúgōng Jítuán', 汾河: 'Fénhé', 晋祠: 'Jìncí', 晋阳: 'Jìnyáng', 不锈钢: 'búxiùgāng',
  山东半岛: 'Shāndōng Bàndǎo', 张裕: 'Zhāngyù', 蓬莱阁: 'Péngláigé', 王羲之: 'Wáng Xīzhī', 沂河: 'Yíhé', 孙子兵法: 'Sūnzǐ Bīngfǎ', 驴肉火烧: 'Lǘròu huǒshāo', 长城汽车: 'Chángchéng Qìchē', 清西陵: 'Qīng Xīlíng',
  龙门石窟: 'Lóngmén Shíkū', 白马寺: 'Báimǎsì', 佛教: 'Fójiào', 水席: 'shuǐxí', 汤菜: 'tāngcài', 风筝之都: 'fēngzheng zhī dū', 风筝节: 'fēngzheng jié', 莫言: 'Mò Yán', 高密: 'Gāomì', 寿光种: 'Shòuguāng zhòng',
  灵山大佛: 'Língshān Dàfó', 二泉映月: 'Èrquán Yìngyuè', 阿炳: 'Ābǐng', 惠山: 'Huìshān', 四季如春: 'sìjì rú chūn', 春城: 'Chūnchéng', 滇池: 'Diānchí', 大湖: 'dà hú', 石林: 'Shílín', 斗南: 'Dǒunán', 亚洲: 'Yàzhōu', 抗战时期: 'Kàngzhàn shíqī', 西南联大: 'Xīnán Liándà',
  三坊七巷: 'Sānfāng Qīxiàng', 榕城: 'Róngchéng', 闽江: 'Mǐnjiāng', 福州话: 'Fúzhōuhuà', 闽南话: 'Mǐnnánhuà', 不一样: 'bù yíyàng', 厦门大学: 'Xiàmén Dàxué', 陈嘉庚: 'Chén Jiāgēng', 做生意: 'zuò shēngyi', 温州话: 'Wēnzhōuhuà', 吴语: 'Wúyǔ', 雁荡山: 'Yàndàngshān', 欧洲: 'Ōuzhōu', 华人: 'Huárén',
  义乌: 'Yìwū', 小商品: 'xiǎo shāngpǐn', 横店: 'Héngdiàn', 双龙洞: 'Shuānglóngdòng', 元朝: 'Yuáncháo', 大港: 'dà gǎng', 清净寺: 'Qīngjìngsì', 铁观音茶: 'Tiěguānyīn chá', 安溪: 'Ānxī', 安踏: 'Āntà', 晋江: 'Jìnjiāng',
  绿城: 'Lǜchéng', 壮族: 'Zhuàngzú', 东盟博览会: 'Dōngméng Bólǎnhuì', 老友粉: 'Lǎoyǒufěn', 邕江: 'Yōngjiāng', 主题公园: 'zhǔtí gōngyuán', 天宁宝塔: 'Tiānníng Bǎotǎ', 汉语拼音: 'Hànyǔ Pīnyīn', 周有光: 'Zhōu Yǒuguāng', 南昌起义: 'Nánchāng Qǐyì', 拌粉: 'bànfěn', 瓦罐汤: 'wǎguàntāng',
  北岸: "běi'àn", 南通博物苑: 'Nántōng Bówùyuàn', 狼山: 'Lángshān', 老干妈: 'Lǎogānmā', 粽子: 'zòngzi', 乌镇: 'Wūzhèn', 世界互联网大会: 'Shìjiè Hùliánwǎng Dàhuì', 海宁: 'Hǎiníng', 钱塘江: 'Qiántángjiāng', 武侠小说: 'wǔxiá xiǎoshuō', 金庸: 'Jīn Yōng',
  苏东坡: 'Sū Dōngpō', 罗浮山: 'Luófúshān', 客家话: 'Kèjiāhuà', 吉利汽车: 'Jílì Qìchē', 鲁迅: 'Lǔ Xùn', 小河: 'xiǎo hé', 乌篷船: 'wūpéngchuán', 越国: 'Yuèguó', 每两年: 'měi liǎng nián', 格力: 'Gélì',
  布达拉宫: 'Bùdálāgōng', 日光城: 'Rìguāngchéng', 大昭寺: 'Dàzhāosì', 藏传佛教: 'Zàngchuán Fójiào', 青藏铁路: 'Qīng-Zàng Tiělù', 大城市: 'dà chéngshì', 天山: 'Tiānshān', 汉族: 'Hànzú', 维吾尔族: "Wéiwú'ěrzú", 回族: 'Huízú', 骑楼: 'qílóu', 椰子树: 'yēzishù', 椰城: 'Yēchéng',
  蒙古语: 'Měnggǔyǔ', 意思: 'yìsi', 伊利: 'Yīlì', 蒙牛: 'Měngniú', 王昭君: 'Wáng Zhāojūn', 中山桥: 'Zhōngshānqiáo', 黄河上: 'Huánghé shàng', 老铁桥: 'lǎo tiěqiáo', 读者: 'Dúzhě', 夏都: 'Xiàdū', 塔尔寺: "Tǎ'ěrsì", 名寺: 'míngsì', 东关清真大寺: 'Dōngguān Qīngzhēn Dàsì', 青海湖: 'Qīnghǎihú',
  西夏: 'Xīxià', 西夏陵: 'Xīxiàlíng', 贺兰山: 'Hèlánshān', 江南: 'Jiāngnán',
  市中心: 'shì zhōngxīn', 两次: 'liǎng cì', 六百米: 'liùbǎi mǐ', 一条: 'yì tiáo', 一座: 'yí zuò', 一个: 'yí gè', 两个: 'liǎng gè', 经济特区: 'jīngjì tèqū', 文化遗产: 'wénhuà yíchǎn',
  五百九十九米: 'wǔbǎi jiǔshíjiǔ mǐ', 八十八米: 'bāshíbā mǐ', 七千年: 'qīqiān nián', 多年: 'duō nián', 多米: 'duō mǐ', 很大: 'hěn dà', 古时候: 'gǔ shíhou', 那时候: 'nà shíhou', 最远: 'zuì yuǎn', 点心: 'diǎnxin',
};
