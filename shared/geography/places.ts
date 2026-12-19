/**
 * 🗺️ China map (docs/GEOGRAPHY.md) — the hand-curated list of places: the 34 provincial-level divisions as Chinese
 * textbooks list them (23 provinces, 5 autonomous regions, 4 municipalities, 2 SARs) and, for the 31 on the mainland,
 * their prefecture-level divisions (the municipalities: their districts), plus a few very famous county-level cities
 * as optional extras.
 *
 * This file is the INPUT of `scripts/build-china-map.ts`, which adds the outlines (Natural Earth) and the city points
 * (GeoNames) and writes `shared/data/geography/china-map.json` — the one file both apps read (web through
 * `shared/geography/data.ts`, Lab as a classpath resource). Change a name here, then rerun `npm run build:china-map`;
 * `geography.test.ts` fails while the JSON is behind.
 *
 * Left out on purpose (docs/GEOGRAPHY.md "Data choices"): 三沙 (no land on the map), the counties of 重庆, the
 * province-administered county-level cities (济源, 仙桃 …), and city rounds for 香港 / 澳门 / 台湾 (other systems).
 */

export type RegionKind = 'province' | 'autonomous_region' | 'municipality' | 'sar';
export type CityKind = 'city' | 'district' | 'autonomous_prefecture' | 'league' | 'prefecture' | 'county_city';

export interface CitySource {
  hanzi: string;
  pinyin: string;
  english: string;
  kind: CityKind;
  /** The official full name when it isn't hanzi + the kind's suffix (自治州 names, 浦东新区). */
  full?: string;
  /** More accepted answers (博州, 内蒙). */
  alts?: string[];
  /** The seat's name to find its point by (autonomous prefectures, leagues, prefectures). */
  seat?: string;
  /** A point given by hand [lat, lon] when the seat isn't a good marker (大兴安岭: its seat lies over the border). */
  at?: [number, number];
  /** An optional extra (a famous county-level city): it fills in, never needed for mastery. */
  bonus?: boolean;
}

export interface RegionSource {
  id: string;
  /** ISO 3166-2 / the Natural Earth unit it is drawn from. */
  iso: string;
  hanzi: string;
  full: string;
  pinyin: string;
  english: string;
  kind: RegionKind;
  /** The capital's hanzi (null for the municipalities and SARs). */
  capital: string | null;
  alts?: string[];
  /** Its prefecture-level cities (districts for a municipality); none = no city round. */
  cities: CitySource[];
}

/**
 * Points given by hand [lat, lon] (the seat's government) where GeoNames has no row under the place's Chinese name.
 * Keyed by hanzi; only places whose hanzi is unique across the list.
 */
const AT: Record<string, [number, number]> = {
  崇明: [31.62, 121.7],
  都江堰: [30.99, 103.62],
  峨眉山: [29.6, 103.48],
  渝中: [29.556, 106.568],
  沙坪坝: [29.541, 106.457],
  綦江: [29.028, 106.651],
  大足: [29.707, 105.721],
  璧山: [29.595, 106.225],
  铜梁: [29.845, 106.056],
  潼南: [30.191, 105.84],
  荣昌: [29.405, 105.594],
  开州: [31.17, 108.403],
  瑞丽: [24.013, 97.851],
  西青: [39.14, 117.01],
  武清: [39.384, 117.044],
  宝坻: [39.717, 117.309],
  宁河: [39.33, 117.83],
  蓟州: [40.045, 117.408],
};

/** 'hanzi|pinyin|english' → a city (or `kind`). */
function c(spec: string, kind: CityKind = 'city', extra: Partial<CitySource> = {}): CitySource {
  const [hanzi, pinyin, english] = spec.split('|');
  const at = AT[hanzi];
  return { hanzi, pinyin, english: english ?? '', kind, ...(at ? { at } : {}), ...extra };
}
const cities = (kind: CityKind, ...specs: string[]) => specs.map((s) => c(s, kind));
const ap = (spec: string, full: string, seat: string, alts?: string[]) => c(spec, 'autonomous_prefecture', { full, seat, ...(alts ? { alts } : {}) });
const bonus = (spec: string) => c(spec, 'county_city', { bonus: true });

/**
 * The 34, in FAME order — how well known each is to a learner (hints prefer the earlier ones; the city rounds unlock
 * in this order, skipping the three without one).
 */
export const REGION_SOURCES: RegionSource[] = [
  {
    id: 'beijing', iso: 'CN-BJ', hanzi: '北京', full: '北京市', pinyin: 'Běijīng', english: 'Beijing', kind: 'municipality', capital: null,
    cities: cities('district',
      '东城|Dōngchéng|Dongcheng', '西城|Xīchéng|Xicheng', '朝阳|Cháoyáng|Chaoyang', '海淀|Hǎidiàn|Haidian', '丰台|Fēngtái|Fengtai',
      '石景山|Shíjǐngshān|Shijingshan', '门头沟|Méntóugōu|Mentougou', '房山|Fángshān|Fangshan', '通州|Tōngzhōu|Tongzhou',
      '顺义|Shùnyì|Shunyi', '昌平|Chāngpíng|Changping', '大兴|Dàxīng|Daxing', '怀柔|Huáiróu|Huairou', '平谷|Pínggǔ|Pinggu',
      '密云|Mìyún|Miyun', '延庆|Yánqìng|Yanqing'),
  },
  {
    id: 'shanghai', iso: 'CN-SH', hanzi: '上海', full: '上海市', pinyin: 'Shànghǎi', english: 'Shanghai', kind: 'municipality', capital: null,
    cities: [
      ...cities('district', '黄浦|Huángpǔ|Huangpu', '徐汇|Xúhuì|Xuhui', '长宁|Chángníng|Changning', '静安|Jìng\'ān|Jing\'an',
        '普陀|Pǔtuó|Putuo', '虹口|Hóngkǒu|Hongkou', '杨浦|Yángpǔ|Yangpu', '闵行|Mǐnháng|Minhang', '宝山|Bǎoshān|Baoshan',
        '嘉定|Jiādìng|Jiading'),
      c('浦东|Pǔdōng|Pudong', 'district', { full: '浦东新区' }),
      ...cities('district', '金山|Jīnshān|Jinshan', '松江|Sōngjiāng|Songjiang', '青浦|Qīngpǔ|Qingpu', '奉贤|Fèngxián|Fengxian',
        '崇明|Chóngmíng|Chongming'),
    ],
  },
  {
    id: 'guangdong', iso: 'CN-GD', hanzi: '广东', full: '广东省', pinyin: 'Guǎngdōng', english: 'Guangdong', kind: 'province', capital: '广州',
    cities: cities('city', '广州|Guǎngzhōu|Guangzhou', '韶关|Sháoguān|Shaoguan', '深圳|Shēnzhèn|Shenzhen', '珠海|Zhūhǎi|Zhuhai',
      '汕头|Shàntóu|Shantou', '佛山|Fóshān|Foshan', '江门|Jiāngmén|Jiangmen', '湛江|Zhànjiāng|Zhanjiang', '茂名|Màomíng|Maoming',
      '肇庆|Zhàoqìng|Zhaoqing', '惠州|Huìzhōu|Huizhou', '梅州|Méizhōu|Meizhou', '汕尾|Shànwěi|Shanwei', '河源|Héyuán|Heyuan',
      '阳江|Yángjiāng|Yangjiang', '清远|Qīngyuǎn|Qingyuan', '东莞|Dōngguǎn|Dongguan', '中山|Zhōngshān|Zhongshan',
      '潮州|Cháozhōu|Chaozhou', '揭阳|Jiēyáng|Jieyang', '云浮|Yúnfú|Yunfu'),
  },
  {
    id: 'xianggang', iso: 'HK', hanzi: '香港', full: '香港特别行政区', pinyin: 'Xiānggǎng', english: 'Hong Kong', kind: 'sar', capital: null,
    cities: [],
  },
  {
    id: 'sichuan', iso: 'CN-SC', hanzi: '四川', full: '四川省', pinyin: 'Sìchuān', english: 'Sichuan', kind: 'province', capital: '成都',
    cities: [
      ...cities('city', '成都|Chéngdū|Chengdu', '自贡|Zìgòng|Zigong', '攀枝花|Pānzhīhuā|Panzhihua', '泸州|Lúzhōu|Luzhou',
        '德阳|Déyáng|Deyang', '绵阳|Miányáng|Mianyang', '广元|Guǎngyuán|Guangyuan', '遂宁|Suìníng|Suining', '内江|Nèijiāng|Neijiang',
        '乐山|Lèshān|Leshan', '南充|Nánchōng|Nanchong', '眉山|Méishān|Meishan', '宜宾|Yíbīn|Yibin', '广安|Guǎng\'ān|Guang\'an',
        '达州|Dázhōu|Dazhou', '雅安|Yǎ\'ān|Ya\'an', '巴中|Bāzhōng|Bazhong', '资阳|Zīyáng|Ziyang'),
      ap('阿坝|Ābà|Aba', '阿坝藏族羌族自治州', '马尔康'),
      ap('甘孜|Gānzī|Garze', '甘孜藏族自治州', '康定'),
      ap('凉山|Liángshān|Liangshan', '凉山彝族自治州', '西昌'),
      bonus('都江堰|Dūjiāngyàn|Dujiangyan'),
      bonus('峨眉山|Éméishān|Emeishan'),
    ],
  },
  {
    id: 'zhejiang', iso: 'CN-ZJ', hanzi: '浙江', full: '浙江省', pinyin: 'Zhèjiāng', english: 'Zhejiang', kind: 'province', capital: '杭州',
    cities: [
      ...cities('city', '杭州|Hángzhōu|Hangzhou', '宁波|Níngbō|Ningbo', '温州|Wēnzhōu|Wenzhou', '嘉兴|Jiāxīng|Jiaxing',
        '湖州|Húzhōu|Huzhou', '绍兴|Shàoxīng|Shaoxing', '金华|Jīnhuá|Jinhua', '衢州|Qúzhōu|Quzhou', '舟山|Zhōushān|Zhoushan',
        '台州|Tāizhōu|Taizhou', '丽水|Líshuǐ|Lishui'),
      bonus('义乌|Yìwū|Yiwu'),
    ],
  },
  {
    id: 'jiangsu', iso: 'CN-JS', hanzi: '江苏', full: '江苏省', pinyin: 'Jiāngsū', english: 'Jiangsu', kind: 'province', capital: '南京',
    cities: [
      ...cities('city', '南京|Nánjīng|Nanjing', '无锡|Wúxī|Wuxi', '徐州|Xúzhōu|Xuzhou', '常州|Chángzhōu|Changzhou', '苏州|Sūzhōu|Suzhou',
        '南通|Nántōng|Nantong', '连云港|Liányúngǎng|Lianyungang', '淮安|Huái\'ān|Huai\'an', '盐城|Yánchéng|Yancheng',
        '扬州|Yángzhōu|Yangzhou', '镇江|Zhènjiāng|Zhenjiang', '泰州|Tàizhōu|Taizhou', '宿迁|Sùqiān|Suqian'),
      bonus('昆山|Kūnshān|Kunshan'),
    ],
  },
  {
    id: 'chongqing', iso: 'CN-CQ', hanzi: '重庆', full: '重庆市', pinyin: 'Chóngqìng', english: 'Chongqing', kind: 'municipality', capital: null,
    cities: cities('district', '渝中|Yúzhōng|Yuzhong', '江北|Jiāngběi|Jiangbei', '南岸|Nán\'àn|Nan\'an', '沙坪坝|Shāpíngbà|Shapingba',
      '九龙坡|Jiǔlóngpō|Jiulongpo', '大渡口|Dàdùkǒu|Dadukou', '渝北|Yúběi|Yubei', '巴南|Bānán|Banan', '北碚|Běibèi|Beibei',
      '万州|Wànzhōu|Wanzhou', '涪陵|Fúlíng|Fuling', '黔江|Qiánjiāng|Qianjiang', '长寿|Chángshòu|Changshou', '江津|Jiāngjīn|Jiangjin',
      '合川|Héchuān|Hechuan', '永川|Yǒngchuān|Yongchuan', '南川|Nánchuān|Nanchuan', '綦江|Qíjiāng|Qijiang', '大足|Dàzú|Dazu',
      '璧山|Bìshān|Bishan', '铜梁|Tóngliáng|Tongliang', '潼南|Tóngnán|Tongnan', '荣昌|Róngchāng|Rongchang', '开州|Kāizhōu|Kaizhou',
      '梁平|Liángpíng|Liangping', '武隆|Wǔlóng|Wulong'),
  },
  {
    id: 'taiwan', iso: 'TW', hanzi: '台湾', full: '台湾省', pinyin: 'Táiwān', english: 'Taiwan', kind: 'province', capital: null,
    cities: [],
  },
  {
    id: 'shaanxi', iso: 'CN-SN', hanzi: '陕西', full: '陕西省', pinyin: 'Shǎnxī', english: 'Shaanxi', kind: 'province', capital: '西安',
    cities: cities('city', '西安|Xī\'ān|Xi\'an', '铜川|Tóngchuān|Tongchuan', '宝鸡|Bǎojī|Baoji', '咸阳|Xiányáng|Xianyang',
      '渭南|Wèinán|Weinan', '延安|Yán\'ān|Yan\'an', '汉中|Hànzhōng|Hanzhong', '榆林|Yúlín|Yulin', '安康|Ānkāng|Ankang',
      '商洛|Shāngluò|Shangluo'),
  },
  {
    id: 'yunnan', iso: 'CN-YN', hanzi: '云南', full: '云南省', pinyin: 'Yúnnán', english: 'Yunnan', kind: 'province', capital: '昆明',
    cities: [
      ...cities('city', '昆明|Kūnmíng|Kunming', '曲靖|Qūjìng|Qujing', '玉溪|Yùxī|Yuxi', '保山|Bǎoshān|Baoshan', '昭通|Zhāotōng|Zhaotong',
        '丽江|Lìjiāng|Lijiang', '普洱|Pǔ\'ěr|Pu\'er', '临沧|Líncāng|Lincang'),
      ap('楚雄|Chǔxióng|Chuxiong', '楚雄彝族自治州', '楚雄'),
      ap('红河|Hónghé|Honghe', '红河哈尼族彝族自治州', '蒙自'),
      ap('文山|Wénshān|Wenshan', '文山壮族苗族自治州', '文山'),
      ap('西双版纳|Xīshuāngbǎnnà|Xishuangbanna', '西双版纳傣族自治州', '景洪'),
      ap('大理|Dàlǐ|Dali', '大理白族自治州', '大理'),
      ap('德宏|Déhóng|Dehong', '德宏傣族景颇族自治州', '芒市'),
      ap('怒江|Nùjiāng|Nujiang', '怒江傈僳族自治州', '泸水'),
      ap('迪庆|Díqìng|Diqing', '迪庆藏族自治州', '香格里拉'),
      bonus('香格里拉|Xiānggélǐlā|Shangri-La'),
      bonus('瑞丽|Ruìlì|Ruili'),
    ],
  },
  {
    id: 'xizang', iso: 'CN-XZ', hanzi: '西藏', full: '西藏自治区', pinyin: 'Xīzàng', english: 'Xizang (Tibet)', kind: 'autonomous_region', capital: '拉萨',
    cities: [
      ...cities('city', '拉萨|Lāsà|Lhasa', '日喀则|Rìkāzé|Shigatse', '昌都|Chāngdū|Qamdo', '林芝|Línzhī|Nyingchi', '山南|Shānnán|Shannan',
        '那曲|Nàqū|Nagqu'),
      c('阿里|Ālǐ|Ngari', 'prefecture', { seat: '噶尔' }),
    ],
  },
  {
    id: 'xinjiang', iso: 'CN-XJ', hanzi: '新疆', full: '新疆维吾尔自治区', pinyin: 'Xīnjiāng', english: 'Xinjiang', kind: 'autonomous_region', capital: '乌鲁木齐',
    cities: [
      ...cities('city', '乌鲁木齐|Wūlǔmùqí|Urumqi', '克拉玛依|Kèlāmǎyī|Karamay', '吐鲁番|Tǔlǔfān|Turpan', '哈密|Hāmì|Hami'),
      ap('昌吉|Chāngjí|Changji', '昌吉回族自治州', '昌吉'),
      ap('博尔塔拉|Bó\'ěrtǎlā|Bortala', '博尔塔拉蒙古自治州', '博乐', ['博州']),
      ap('巴音郭楞|Bāyīnguōlèng|Bayingolin', '巴音郭楞蒙古自治州', '库尔勒', ['巴州']),
      ap('克孜勒苏|Kèzīlèsū|Kizilsu', '克孜勒苏柯尔克孜自治州', '阿图什', ['克州']),
      ap('伊犁|Yīlí|Ili', '伊犁哈萨克自治州', '伊宁'),
      ...['阿克苏|Ākèsū|Aksu', '喀什|Kāshí|Kashgar', '和田|Hétián|Hotan', '塔城|Tǎchéng|Tacheng', '阿勒泰|Ālètài|Altay']
        .map((s) => c(s, 'prefecture', { seat: s.split('|')[0] })),
      bonus('石河子|Shíhézǐ|Shihezi'),
    ],
  },
  {
    id: 'fujian', iso: 'CN-FJ', hanzi: '福建', full: '福建省', pinyin: 'Fújiàn', english: 'Fujian', kind: 'province', capital: '福州',
    cities: [
      ...cities('city', '福州|Fúzhōu|Fuzhou', '厦门|Xiàmén|Xiamen', '莆田|Pútián|Putian', '三明|Sānmíng|Sanming', '泉州|Quánzhōu|Quanzhou',
        '漳州|Zhāngzhōu|Zhangzhou', '南平|Nánpíng|Nanping', '龙岩|Lóngyán|Longyan', '宁德|Níngdé|Ningde'),
      bonus('武夷山|Wǔyíshān|Wuyishan'),
    ],
  },
  {
    id: 'hubei', iso: 'CN-HB', hanzi: '湖北', full: '湖北省', pinyin: 'Húběi', english: 'Hubei', kind: 'province', capital: '武汉',
    cities: [
      ...cities('city', '武汉|Wǔhàn|Wuhan', '黄石|Huángshí|Huangshi', '十堰|Shíyàn|Shiyan', '宜昌|Yíchāng|Yichang', '襄阳|Xiāngyáng|Xiangyang',
        '鄂州|Èzhōu|Ezhou', '荆门|Jīngmén|Jingmen', '孝感|Xiàogǎn|Xiaogan', '荆州|Jīngzhōu|Jingzhou', '黄冈|Huánggāng|Huanggang',
        '咸宁|Xiánníng|Xianning', '随州|Suízhōu|Suizhou'),
      ap('恩施|Ēnshī|Enshi', '恩施土家族苗族自治州', '恩施'),
    ],
  },
  {
    id: 'shandong', iso: 'CN-SD', hanzi: '山东', full: '山东省', pinyin: 'Shāndōng', english: 'Shandong', kind: 'province', capital: '济南',
    cities: [
      ...cities('city', '济南|Jǐnán|Jinan', '青岛|Qīngdǎo|Qingdao', '淄博|Zībó|Zibo', '枣庄|Zǎozhuāng|Zaozhuang', '东营|Dōngyíng|Dongying',
        '烟台|Yāntái|Yantai', '潍坊|Wéifāng|Weifang', '济宁|Jìníng|Jining', '泰安|Tài\'ān|Tai\'an', '威海|Wēihǎi|Weihai',
        '日照|Rìzhào|Rizhao', '临沂|Línyí|Linyi', '德州|Dézhōu|Dezhou', '聊城|Liáochéng|Liaocheng', '滨州|Bīnzhōu|Binzhou',
        '菏泽|Hézé|Heze'),
      bonus('曲阜|Qūfù|Qufu'),
    ],
  },
  {
    id: 'tianjin', iso: 'CN-TJ', hanzi: '天津', full: '天津市', pinyin: 'Tiānjīn', english: 'Tianjin', kind: 'municipality', capital: null,
    cities: [
      ...cities('district', '和平|Hépíng|Heping', '河东|Hédōng|Hedong', '河西|Héxī|Hexi', '南开|Nánkāi|Nankai', '河北|Héběi|Hebei',
        '红桥|Hóngqiáo|Hongqiao', '东丽|Dōnglì|Dongli', '西青|Xīqīng|Xiqing', '津南|Jīnnán|Jinnan', '北辰|Běichén|Beichen',
        '武清|Wǔqīng|Wuqing', '宝坻|Bǎodǐ|Baodi'),
      c('滨海|Bīnhǎi|Binhai', 'district', { full: '滨海新区', at: [39.03, 117.71] }),
      ...cities('district', '宁河|Nínghé|Ninghe', '静海|Jìnghǎi|Jinghai', '蓟州|Jìzhōu|Jizhou'),
    ],
  },
  {
    id: 'hunan', iso: 'CN-HN', hanzi: '湖南', full: '湖南省', pinyin: 'Húnán', english: 'Hunan', kind: 'province', capital: '长沙',
    cities: [
      ...cities('city', '长沙|Chángshā|Changsha', '株洲|Zhūzhōu|Zhuzhou', '湘潭|Xiāngtán|Xiangtan', '衡阳|Héngyáng|Hengyang',
        '邵阳|Shàoyáng|Shaoyang', '岳阳|Yuèyáng|Yueyang', '常德|Chángdé|Changde', '张家界|Zhāngjiājiè|Zhangjiajie', '益阳|Yìyáng|Yiyang',
        '郴州|Chēnzhōu|Chenzhou', '永州|Yǒngzhōu|Yongzhou', '怀化|Huáihuà|Huaihua', '娄底|Lóudǐ|Loudi'),
      ap('湘西|Xiāngxī|Xiangxi', '湘西土家族苗族自治州', '吉首'),
    ],
  },
  {
    id: 'hainan', iso: 'CN-HI', hanzi: '海南', full: '海南省', pinyin: 'Hǎinán', english: 'Hainan', kind: 'province', capital: '海口',
    cities: cities('city', '海口|Hǎikǒu|Haikou', '三亚|Sānyà|Sanya', '儋州|Dānzhōu|Danzhou'),
  },
  {
    id: 'aomen', iso: 'MO', hanzi: '澳门', full: '澳门特别行政区', pinyin: 'Àomén', english: 'Macao', kind: 'sar', capital: null,
    cities: [],
  },
  {
    id: 'henan', iso: 'CN-HA', hanzi: '河南', full: '河南省', pinyin: 'Hénán', english: 'Henan', kind: 'province', capital: '郑州',
    cities: cities('city', '郑州|Zhèngzhōu|Zhengzhou', '开封|Kāifēng|Kaifeng', '洛阳|Luòyáng|Luoyang', '平顶山|Píngdǐngshān|Pingdingshan',
      '安阳|Ānyáng|Anyang', '鹤壁|Hèbì|Hebi', '新乡|Xīnxiāng|Xinxiang', '焦作|Jiāozuò|Jiaozuo', '濮阳|Púyáng|Puyang',
      '许昌|Xǔchāng|Xuchang', '漯河|Luòhé|Luohe', '三门峡|Sānménxiá|Sanmenxia', '南阳|Nányáng|Nanyang', '商丘|Shāngqiū|Shangqiu',
      '信阳|Xìnyáng|Xinyang', '周口|Zhōukǒu|Zhoukou', '驻马店|Zhùmǎdiàn|Zhumadian'),
  },
  {
    id: 'guangxi', iso: 'CN-GX', hanzi: '广西', full: '广西壮族自治区', pinyin: 'Guǎngxī', english: 'Guangxi', kind: 'autonomous_region', capital: '南宁',
    cities: cities('city', '南宁|Nánníng|Nanning', '柳州|Liǔzhōu|Liuzhou', '桂林|Guìlín|Guilin', '梧州|Wúzhōu|Wuzhou', '北海|Běihǎi|Beihai',
      '防城港|Fángchénggǎng|Fangchenggang', '钦州|Qīnzhōu|Qinzhou', '贵港|Guìgǎng|Guigang', '玉林|Yùlín|Yulin', '百色|Bósè|Baise',
      '贺州|Hèzhōu|Hezhou', '河池|Héchí|Hechi', '来宾|Láibīn|Laibin', '崇左|Chóngzuǒ|Chongzuo'),
  },
  {
    id: 'heilongjiang', iso: 'CN-HL', hanzi: '黑龙江', full: '黑龙江省', pinyin: 'Hēilóngjiāng', english: 'Heilongjiang', kind: 'province', capital: '哈尔滨',
    cities: [
      ...cities('city', '哈尔滨|Hā\'ěrbīn|Harbin', '齐齐哈尔|Qíqíhā\'ěr|Qiqihar', '鸡西|Jīxī|Jixi', '鹤岗|Hègǎng|Hegang',
        '双鸭山|Shuāngyāshān|Shuangyashan', '大庆|Dàqìng|Daqing', '伊春|Yīchūn|Yichun', '佳木斯|Jiāmùsī|Jiamusi',
        '七台河|Qītáihé|Qitaihe', '牡丹江|Mǔdānjiāng|Mudanjiang', '黑河|Hēihé|Heihe', '绥化|Suíhuà|Suihua'),
      c('大兴安岭|Dàxīng\'ānlǐng|Da Hinggan Ling', 'prefecture', { at: [52.3, 124.4] }),
    ],
  },
  {
    id: 'liaoning', iso: 'CN-LN', hanzi: '辽宁', full: '辽宁省', pinyin: 'Liáoníng', english: 'Liaoning', kind: 'province', capital: '沈阳',
    cities: cities('city', '沈阳|Shěnyáng|Shenyang', '大连|Dàlián|Dalian', '鞍山|Ānshān|Anshan', '抚顺|Fǔshùn|Fushun', '本溪|Běnxī|Benxi',
      '丹东|Dāndōng|Dandong', '锦州|Jǐnzhōu|Jinzhou', '营口|Yíngkǒu|Yingkou', '阜新|Fùxīn|Fuxin', '辽阳|Liáoyáng|Liaoyang',
      '盘锦|Pánjǐn|Panjin', '铁岭|Tiělǐng|Tieling', '朝阳|Cháoyáng|Chaoyang', '葫芦岛|Húludǎo|Huludao'),
  },
  {
    id: 'neimenggu', iso: 'CN-NM', hanzi: '内蒙古', full: '内蒙古自治区', pinyin: 'Nèi Měnggǔ', english: 'Inner Mongolia', kind: 'autonomous_region', capital: '呼和浩特',
    alts: ['内蒙'],
    cities: [
      ...cities('city', '呼和浩特|Hūhéhàotè|Hohhot', '包头|Bāotóu|Baotou', '乌海|Wūhǎi|Wuhai', '赤峰|Chìfēng|Chifeng', '通辽|Tōngliáo|Tongliao',
        '鄂尔多斯|È\'ěrduōsī|Ordos', '呼伦贝尔|Hūlúnbèi\'ěr|Hulunbuir', '巴彦淖尔|Bāyànnào\'ěr|Bayannur', '乌兰察布|Wūlánchábù|Ulanqab'),
      c('兴安|Xīng\'ān|Hinggan', 'league', { seat: '乌兰浩特' }),
      c('锡林郭勒|Xīlínguōlè|Xilingol', 'league', { seat: '锡林浩特' }),
      c('阿拉善|Ālāshàn|Alxa', 'league', { seat: '巴彦浩特' }),
      bonus('满洲里|Mǎnzhōulǐ|Manzhouli'),
    ],
  },
  {
    id: 'anhui', iso: 'CN-AH', hanzi: '安徽', full: '安徽省', pinyin: 'Ānhuī', english: 'Anhui', kind: 'province', capital: '合肥',
    cities: cities('city', '合肥|Héféi|Hefei', '芜湖|Wúhú|Wuhu', '蚌埠|Bèngbù|Bengbu', '淮南|Huáinán|Huainan', '马鞍山|Mǎ\'ānshān|Ma\'anshan',
      '淮北|Huáiběi|Huaibei', '铜陵|Tónglíng|Tongling', '安庆|Ānqìng|Anqing', '黄山|Huángshān|Huangshan', '滁州|Chúzhōu|Chuzhou',
      '阜阳|Fùyáng|Fuyang', '宿州|Sùzhōu|Suzhou', '六安|Lù\'ān|Lu\'an', '亳州|Bózhōu|Bozhou', '池州|Chízhōu|Chizhou',
      '宣城|Xuānchéng|Xuancheng'),
  },
  {
    id: 'jiangxi', iso: 'CN-JX', hanzi: '江西', full: '江西省', pinyin: 'Jiāngxī', english: 'Jiangxi', kind: 'province', capital: '南昌',
    cities: [
      ...cities('city', '南昌|Nánchāng|Nanchang', '景德镇|Jǐngdézhèn|Jingdezhen', '萍乡|Píngxiāng|Pingxiang', '九江|Jiǔjiāng|Jiujiang',
        '新余|Xīnyú|Xinyu', '鹰潭|Yīngtán|Yingtan', '赣州|Gànzhōu|Ganzhou', '吉安|Jí\'ān|Ji\'an', '宜春|Yíchūn|Yichun',
        '抚州|Fǔzhōu|Fuzhou', '上饶|Shàngráo|Shangrao'),
      bonus('井冈山|Jǐnggāngshān|Jinggangshan'),
    ],
  },
  {
    id: 'hebei', iso: 'CN-HE', hanzi: '河北', full: '河北省', pinyin: 'Héběi', english: 'Hebei', kind: 'province', capital: '石家庄',
    cities: cities('city', '石家庄|Shíjiāzhuāng|Shijiazhuang', '唐山|Tángshān|Tangshan', '秦皇岛|Qínhuángdǎo|Qinhuangdao', '邯郸|Hándān|Handan',
      '邢台|Xíngtái|Xingtai', '保定|Bǎodìng|Baoding', '张家口|Zhāngjiākǒu|Zhangjiakou', '承德|Chéngdé|Chengde', '沧州|Cāngzhōu|Cangzhou',
      '廊坊|Lángfāng|Langfang', '衡水|Héngshuǐ|Hengshui'),
  },
  {
    id: 'shanxi', iso: 'CN-SX', hanzi: '山西', full: '山西省', pinyin: 'Shānxī', english: 'Shanxi', kind: 'province', capital: '太原',
    cities: cities('city', '太原|Tàiyuán|Taiyuan', '大同|Dàtóng|Datong', '阳泉|Yángquán|Yangquan', '长治|Chángzhì|Changzhi', '晋城|Jìnchéng|Jincheng',
      '朔州|Shuòzhōu|Shuozhou', '晋中|Jìnzhōng|Jinzhong', '运城|Yùnchéng|Yuncheng', '忻州|Xīnzhōu|Xinzhou', '临汾|Línfén|Linfen',
      '吕梁|Lǚliáng|Lüliang'),
  },
  {
    id: 'guizhou', iso: 'CN-GZ', hanzi: '贵州', full: '贵州省', pinyin: 'Guìzhōu', english: 'Guizhou', kind: 'province', capital: '贵阳',
    cities: [
      ...cities('city', '贵阳|Guìyáng|Guiyang', '六盘水|Liùpánshuǐ|Liupanshui', '遵义|Zūnyì|Zunyi', '安顺|Ānshùn|Anshun', '毕节|Bìjié|Bijie',
        '铜仁|Tóngrén|Tongren'),
      ap('黔西南|Qiánxīnán|Qianxinan', '黔西南布依族苗族自治州', '兴义'),
      ap('黔东南|Qiándōngnán|Qiandongnan', '黔东南苗族侗族自治州', '凯里'),
      ap('黔南|Qiánnán|Qiannan', '黔南布依族苗族自治州', '都匀'),
    ],
  },
  {
    id: 'jilin', iso: 'CN-JL', hanzi: '吉林', full: '吉林省', pinyin: 'Jílín', english: 'Jilin', kind: 'province', capital: '长春',
    cities: [
      ...cities('city', '长春|Chángchūn|Changchun', '吉林|Jílín|Jilin', '四平|Sìpíng|Siping', '辽源|Liáoyuán|Liaoyuan', '通化|Tōnghuà|Tonghua',
        '白山|Báishān|Baishan', '松原|Sōngyuán|Songyuan', '白城|Báichéng|Baicheng'),
      ap('延边|Yánbiān|Yanbian', '延边朝鲜族自治州', '延吉'),
      bonus('延吉|Yánjí|Yanji'),
    ],
  },
  {
    id: 'gansu', iso: 'CN-GS', hanzi: '甘肃', full: '甘肃省', pinyin: 'Gānsù', english: 'Gansu', kind: 'province', capital: '兰州',
    cities: [
      ...cities('city', '兰州|Lánzhōu|Lanzhou', '嘉峪关|Jiāyùguān|Jiayuguan', '金昌|Jīnchāng|Jinchang', '白银|Báiyín|Baiyin', '天水|Tiānshuǐ|Tianshui',
        '武威|Wǔwēi|Wuwei', '张掖|Zhāngyè|Zhangye', '平凉|Píngliáng|Pingliang', '酒泉|Jiǔquán|Jiuquan', '庆阳|Qìngyáng|Qingyang',
        '定西|Dìngxī|Dingxi', '陇南|Lǒngnán|Longnan'),
      ap('临夏|Línxià|Linxia', '临夏回族自治州', '临夏'),
      ap('甘南|Gānnán|Gannan', '甘南藏族自治州', '合作'),
      bonus('敦煌|Dūnhuáng|Dunhuang'),
    ],
  },
  {
    id: 'qinghai', iso: 'CN-QH', hanzi: '青海', full: '青海省', pinyin: 'Qīnghǎi', english: 'Qinghai', kind: 'province', capital: '西宁',
    cities: [
      ...cities('city', '西宁|Xīníng|Xining', '海东|Hǎidōng|Haidong'),
      ap('海北|Hǎiběi|Haibei', '海北藏族自治州', '西海'),
      ap('黄南|Huángnán|Huangnan', '黄南藏族自治州', '同仁'),
      ap('海南|Hǎinán|Hainan', '海南藏族自治州', '共和'),
      ap('果洛|Guǒluò|Golog', '果洛藏族自治州', '玛沁'),
      ap('玉树|Yùshù|Yushu', '玉树藏族自治州', '玉树'),
      ap('海西|Hǎixī|Haixi', '海西蒙古族藏族自治州', '德令哈'),
      bonus('格尔木|Gé\'ěrmù|Golmud'),
    ],
  },
  {
    id: 'ningxia', iso: 'CN-NX', hanzi: '宁夏', full: '宁夏回族自治区', pinyin: 'Níngxià', english: 'Ningxia', kind: 'autonomous_region', capital: '银川',
    cities: cities('city', '银川|Yínchuān|Yinchuan', '石嘴山|Shízuǐshān|Shizuishan', '吴忠|Wúzhōng|Wuzhong', '固原|Gùyuán|Guyuan',
      '中卫|Zhōngwèi|Zhongwei'),
  },
];
