/**
 * 🌍 Map quiz — the hand-curated region lists (docs/MAP_QUIZ.md "The lists"). The INPUT of
 * `npm run build:map-quiz` (scripts/build-map-quiz.ts), which joins each entry to its Natural Earth outline by ISO
 * 3166-2 code and writes the accepted answers into shared/data/map-quiz/<country>.json. The page never imports this
 * file (it reads the JSON); shared/map-quiz/mapQuiz.test.ts fails while the JSON is behind it.
 *
 * Names are the usual English ones; `alt` lists the other accepted spellings / names (case, accents, spaces, hyphens
 * and "&" are forgiven anyway — see `normalizeAnswer`). China comes from the in-app game's list
 * (shared/data/geography/china-map.json) plus the English / pinyin forms below.
 */

export interface ListEntry {
  /** ISO 3166-2 (the Natural Earth `iso_3166_2` of its outline). */
  iso: string;
  name: string;
  kind: string;
  alt?: string[];
  optional?: boolean;
}

export interface CountryList {
  name: string;
  noun: string;
  nounOne: string;
  entries: ListEntry[];
}

// ---------------------------------------------------------------------------------------------------- India

const st = (iso: string, name: string, ...alt: string[]): ListEntry => ({ iso, name, kind: 'state', alt });
const ut = (iso: string, name: string, ...alt: string[]): ListEntry => ({ iso, name, kind: 'union territory', alt });

/** 28 states + 8 union territories (since 2020: Ladakh separate, Dadra & Nagar Haveli and Daman & Diu merged). */
export const INDIA: CountryList = {
  name: 'India',
  noun: 'states and union territories',
  nounOne: 'state or territory',
  entries: [
    st('IN-AP', 'Andhra Pradesh', 'Andhra'),
    st('IN-AR', 'Arunachal Pradesh', 'Arunachal'),
    st('IN-AS', 'Assam'),
    st('IN-BR', 'Bihar'),
    st('IN-CT', 'Chhattisgarh', 'Chattisgarh', 'Chhatisgarh'),
    st('IN-GA', 'Goa'),
    st('IN-GJ', 'Gujarat'),
    st('IN-HR', 'Haryana'),
    st('IN-HP', 'Himachal Pradesh', 'Himachal'),
    st('IN-JH', 'Jharkhand'),
    st('IN-KA', 'Karnataka'),
    st('IN-KL', 'Kerala'),
    st('IN-MP', 'Madhya Pradesh'),
    st('IN-MH', 'Maharashtra'),
    st('IN-MN', 'Manipur'),
    st('IN-ML', 'Meghalaya'),
    st('IN-MZ', 'Mizoram'),
    st('IN-NL', 'Nagaland'),
    st('IN-OR', 'Odisha', 'Orissa'),
    st('IN-PB', 'Punjab'),
    st('IN-RJ', 'Rajasthan'),
    st('IN-SK', 'Sikkim'),
    st('IN-TN', 'Tamil Nadu'),
    st('IN-TG', 'Telangana'),
    st('IN-TR', 'Tripura'),
    st('IN-UP', 'Uttar Pradesh'),
    st('IN-UT', 'Uttarakhand', 'Uttaranchal'),
    st('IN-WB', 'West Bengal', 'Bengal'),
    ut('IN-AN', 'Andaman and Nicobar Islands', 'Andaman and Nicobar', 'Andaman Islands', 'Andaman', 'Andamans', 'Nicobar'),
    ut('IN-CH', 'Chandigarh'),
    ut('IN-DH', 'Dadra and Nagar Haveli and Daman and Diu', 'Daman and Diu', 'Dadra and Nagar Haveli', 'Daman', 'Diu', 'Dadra', 'DNHDD'),
    ut('IN-DL', 'Delhi', 'New Delhi', 'NCT of Delhi', 'National Capital Territory of Delhi'),
    ut('IN-JK', 'Jammu and Kashmir', 'J&K', 'Jammu', 'Kashmir'),
    ut('IN-LA', 'Ladakh'),
    ut('IN-LD', 'Lakshadweep', 'Laccadive Islands', 'Laccadives'),
    ut('IN-PY', 'Puducherry', 'Pondicherry', 'Pondy'),
  ],
};

// ---------------------------------------------------------------------------------------------------- USA

const us = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `US-${code}`, name, kind: 'state', alt });

/** The 50 states; Washington, D.C. as an optional extra (fills in, never counted). No postal codes (NE, IN, OK …
 *  are the start of other names). */
export const USA: CountryList = {
  name: 'USA',
  noun: 'states',
  nounOne: 'state',
  entries: [
    us('AL', 'Alabama'), us('AK', 'Alaska'), us('AZ', 'Arizona'), us('AR', 'Arkansas'), us('CA', 'California'),
    us('CO', 'Colorado'), us('CT', 'Connecticut'), us('DE', 'Delaware'), us('FL', 'Florida'), us('GA', 'Georgia'),
    us('HI', 'Hawaii', "Hawai'i"), us('ID', 'Idaho'), us('IL', 'Illinois'), us('IN', 'Indiana'), us('IA', 'Iowa'),
    us('KS', 'Kansas'), us('KY', 'Kentucky'), us('LA', 'Louisiana'), us('ME', 'Maine'), us('MD', 'Maryland'),
    us('MA', 'Massachusetts'), us('MI', 'Michigan'), us('MN', 'Minnesota'), us('MS', 'Mississippi'), us('MO', 'Missouri'),
    us('MT', 'Montana'), us('NE', 'Nebraska'), us('NV', 'Nevada'), us('NH', 'New Hampshire'), us('NJ', 'New Jersey'),
    us('NM', 'New Mexico'), us('NY', 'New York', 'New York State'), us('NC', 'North Carolina'), us('ND', 'North Dakota'), us('OH', 'Ohio'),
    us('OK', 'Oklahoma'), us('OR', 'Oregon'), us('PA', 'Pennsylvania'), us('RI', 'Rhode Island'), us('SC', 'South Carolina'),
    us('SD', 'South Dakota'), us('TN', 'Tennessee'), us('TX', 'Texas'), us('UT', 'Utah'), us('VT', 'Vermont'),
    us('VA', 'Virginia'), us('WA', 'Washington', 'Washington State'), us('WV', 'West Virginia'), us('WI', 'Wisconsin'), us('WY', 'Wyoming'),
    // "Washington DC" is left out on purpose: typing it names Washington (the state) at "Washington", then "DC" names D.C.
    { iso: 'US-DC', name: 'Washington, D.C.', kind: 'federal district', alt: ['DC', 'District of Columbia'], optional: true },
  ],
};

// ---------------------------------------------------------------------------------------------------- Brazil

const br = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `BR-${code}`, name, kind: 'state', alt });

/** 26 states + the Federal District. Accents are optional (Sao Paulo = São Paulo). */
export const BRAZIL: CountryList = {
  name: 'Brazil',
  noun: 'states',
  nounOne: 'state',
  entries: [
    br('AC', 'Acre'), br('AL', 'Alagoas'), br('AP', 'Amapá'), br('AM', 'Amazonas'), br('BA', 'Bahia'),
    br('CE', 'Ceará'), br('ES', 'Espírito Santo'), br('GO', 'Goiás'), br('MA', 'Maranhão'), br('MT', 'Mato Grosso'),
    br('MS', 'Mato Grosso do Sul'), br('MG', 'Minas Gerais', 'Minas'), br('PA', 'Pará'), br('PB', 'Paraíba'), br('PR', 'Paraná'),
    br('PE', 'Pernambuco'), br('PI', 'Piauí'), br('RJ', 'Rio de Janeiro'), br('RN', 'Rio Grande do Norte'), br('RS', 'Rio Grande do Sul'),
    br('RO', 'Rondônia'), br('RR', 'Roraima'), br('SC', 'Santa Catarina'), br('SP', 'São Paulo'), br('SE', 'Sergipe'),
    br('TO', 'Tocantins'),
    { iso: 'BR-DF', name: 'Federal District', kind: 'federal district', alt: ['Distrito Federal', 'Brasília', 'DF'] },
  ],
};

// ---------------------------------------------------------------------------------------------------- Russia

const rep = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `RU-${code}`, name, kind: 'republic', alt: [`Republic of ${name}`, `${name} Republic`, ...alt] });
const krai = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `RU-${code}`, name: `${name} Krai`, kind: 'krai', alt: [name, `${name} Territory`, ...alt] });
const obl = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `RU-${code}`, name: `${name} Oblast`, kind: 'oblast', alt: [name, `${name} Region`, ...alt] });
const okrug = (code: string, name: string, ...alt: string[]): ListEntry => ({ iso: `RU-${code}`, name, kind: 'autonomous okrug', alt: [`${name} Autonomous Okrug`, `${name} AO`, ...alt] });

/**
 * The 83 federal subjects as internationally recognised — Crimea and Sevastopol are left out (Natural Earth's
 * default view draws them with Russia; the list follows the UN position). 21 republics, 9 krais, 46 oblasts,
 * 2 federal cities, 1 autonomous oblast, 4 autonomous okrugs.
 */
export const RUSSIA: CountryList = {
  name: 'Russia',
  noun: 'federal subjects',
  nounOne: 'region',
  entries: [
    rep('AD', 'Adygea', 'Adygeya', 'Adygey'),
    // Not bare "Altai": that names neither (the republic and the krai are neighbours).
    { iso: 'RU-AL', name: 'Altai Republic', kind: 'republic', alt: ['Republic of Altai', 'Altay Republic', 'Gorno-Altai', 'Gorno-Altay', 'Gorny Altai'] },
    rep('BA', 'Bashkortostan', 'Bashkiria', 'Bashkiriya'),
    rep('BU', 'Buryatia', 'Buryat', 'Buryatiya'),
    rep('CE', 'Chechnya', 'Chechen Republic', 'Chechen', 'Chechnia'),
    rep('CU', 'Chuvashia', 'Chuvash', 'Chuvash Republic', 'Chuvashiya'),
    rep('DA', 'Dagestan', 'Daghestan'),
    rep('IN', 'Ingushetia', 'Ingush', 'Ingushetiya'),
    rep('KB', 'Kabardino-Balkaria', 'Kabardino-Balkar', 'Kabardin-Balkar', 'Kabardino-Balkariya'),
    rep('KL', 'Kalmykia', 'Kalmyk', 'Kalmykiya'),
    rep('KC', 'Karachay-Cherkessia', 'Karachay-Cherkess', 'Karachai-Cherkessia', 'Karachayevo-Cherkessia'),
    rep('KR', 'Karelia', 'Kareliya'),
    rep('KK', 'Khakassia', 'Khakas', 'Khakass', 'Khakasia', 'Khakasiya'),
    rep('KO', 'Komi'),
    rep('ME', 'Mari El', 'Mariy El', 'Mari'),
    rep('MO', 'Mordovia', 'Mordoviya'),
    rep('SA', 'Sakha', 'Yakutia', 'Sakha (Yakutia)', 'Yakutiya', 'Sakha Yakutia'),
    rep('SE', 'North Ossetia', 'North Ossetia-Alania', 'Alania', 'North Osetia'),
    rep('TA', 'Tatarstan', 'Tataria'),
    rep('TY', 'Tuva', 'Tyva'),
    rep('UD', 'Udmurtia', 'Udmurt', 'Udmurtiya'),
    { iso: 'RU-ALT', name: 'Altai Krai', kind: 'krai', alt: ['Altay Krai', 'Altai Territory', 'Altay Territory'] },
    krai('KAM', 'Kamchatka'),
    krai('KHA', 'Khabarovsk'),
    krai('KDA', 'Krasnodar', 'Kuban'),
    krai('KYA', 'Krasnoyarsk'),
    krai('PER', 'Perm'),
    krai('PRI', 'Primorsky', 'Primorye', 'Primorskiy', 'Primorie', 'Primorsky Kray'),
    krai('STA', 'Stavropol'),
    krai('ZAB', 'Zabaykalsky', 'Zabaikalsky', 'Transbaikal', 'Transbaikalia', 'Zabaykalye', 'Trans-Baikal'),
    obl('AMU', 'Amur'),
    obl('ARK', 'Arkhangelsk', 'Archangel'),
    obl('AST', 'Astrakhan'),
    obl('BEL', 'Belgorod'),
    obl('BRY', 'Bryansk'),
    obl('CHE', 'Chelyabinsk'),
    obl('IRK', 'Irkutsk'),
    obl('IVA', 'Ivanovo'),
    obl('KGD', 'Kaliningrad'),
    obl('KLU', 'Kaluga'),
    obl('KEM', 'Kemerovo', 'Kuzbass'),
    obl('KIR', 'Kirov'),
    obl('KOS', 'Kostroma'),
    obl('KGN', 'Kurgan'),
    obl('KRS', 'Kursk'),
    obl('LEN', 'Leningrad'),
    obl('LIP', 'Lipetsk'),
    obl('MAG', 'Magadan'),
    // Not bare "Moscow": that is the city.
    { iso: 'RU-MOS', name: 'Moscow Oblast', kind: 'oblast', alt: ['Moscow Region', 'Moskovskaya', 'Moskovskaya Oblast', 'Podmoskovye'] },
    obl('MUR', 'Murmansk'),
    obl('NIZ', 'Nizhny Novgorod', 'Nizhniy Novgorod', 'Nizhegorod', 'Nizhegorodskaya'),
    obl('NGR', 'Novgorod'),
    obl('NVS', 'Novosibirsk'),
    obl('OMS', 'Omsk'),
    obl('ORE', 'Orenburg'),
    obl('ORL', 'Oryol', 'Orel', 'Oriol'),
    obl('PNZ', 'Penza'),
    obl('PSK', 'Pskov'),
    obl('ROS', 'Rostov'),
    obl('RYA', 'Ryazan'),
    obl('SAK', 'Sakhalin'),
    obl('SAM', 'Samara'),
    obl('SAR', 'Saratov'),
    obl('SMO', 'Smolensk'),
    obl('SVE', 'Sverdlovsk'),
    obl('TAM', 'Tambov'),
    obl('TOM', 'Tomsk'),
    obl('TUL', 'Tula'),
    obl('TVE', 'Tver'),
    obl('TYU', 'Tyumen'),
    obl('ULY', 'Ulyanovsk'),
    obl('VLA', 'Vladimir'),
    obl('VGG', 'Volgograd'),
    obl('VLG', 'Vologda'),
    obl('VOR', 'Voronezh'),
    obl('YAR', 'Yaroslavl'),
    { iso: 'RU-MOW', name: 'Moscow', kind: 'federal city', alt: ['Moscow City', 'Moskva', 'City of Moscow'] },
    { iso: 'RU-SPE', name: 'Saint Petersburg', kind: 'federal city', alt: ['St Petersburg', 'St. Petersburg', 'Sankt-Peterburg', 'Petersburg', 'City of Saint Petersburg', 'SPb'] },
    { iso: 'RU-YEV', name: 'Jewish Autonomous Oblast', kind: 'autonomous oblast', alt: ['Jewish Autonomous Region', 'Jewish', 'Jewish Oblast', 'Yevreyskaya', 'Birobidzhan'] },
    okrug('CHU', 'Chukotka', 'Chukchi', 'Chukotka Okrug'),
    okrug('KHM', 'Khanty-Mansi', 'Khanty-Mansiysk', 'Yugra', 'Ugra', 'Khanty-Mansi Okrug'),
    okrug('NEN', 'Nenets', 'Nenetsia', 'Nenets Okrug'),
    okrug('YAN', 'Yamalo-Nenets', 'Yamal-Nenets', 'Yamal', 'Yamalo-Nenets Okrug'),
  ],
};

// ---------------------------------------------------------------------------------------------------- China

/**
 * China: the 34 of the in-app game (shared/data/geography/china-map.json: its hanzi answers 广东 / 广东省 …), plus
 * the English name and toneless pinyin, plus these. 山西 Shanxi and 陕西 Shaanxi: "shanxi" is 山西 only.
 */
export const CHINA_EXTRA_ALT: Record<string, string[]> = {
  neimenggu: ['Inner Mongolia', 'Nei Mongol', 'Nei Menggu', 'Neimenggu'],
  xizang: ['Tibet', 'Xizang'],
  xianggang: ['Hong Kong', 'Hongkong', 'Xianggang'],
  aomen: ['Macau', 'Macao', 'Aomen'],
  shaanxi: ['Shaanxi'],
  xinjiang: ['Xinjiang'],
  guangxi: ['Guangxi'],
  ningxia: ['Ningxia'],
  taiwan: ['Taiwan'],
};

/** Pinyin forms the toneless rule would make but that belong to another region (陕西 Shǎnxī → "shanxi" is 山西's). */
export const CHINA_SKIP_PINYIN: Record<string, true> = { shaanxi: true };

export const CHINA_KIND_WORD: Record<string, string> = {
  province: 'province',
  autonomous_region: 'autonomous region',
  municipality: 'municipality',
  sar: 'special administrative region',
};
