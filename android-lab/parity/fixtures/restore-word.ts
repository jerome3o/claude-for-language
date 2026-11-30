/**
 * Golden vectors for "transcription slips" (shared/cards/answer.ts `restoreTargetWord`, `restoredHint`; docs/INSTANT_FEEDBACK.md):
 * the card's word put back where the recogniser wrote characters that sound exactly like it (先你需要编饭 for 煸 biān →
 * 先你需要煸饭), never for another tone. A hand-made table plus seeded cases built from a pool of common characters
 * grouped by their toned pinyin: a word said inside a sentence as is / with a homophone / with another tone / not at
 * all, with punctuation, alternatives and the note's pinyin. Writes restore-word.json into process.argv[2];
 * RestoreWordParityTest asserts core AnswerKey.restoreTargetWord gives exactly the same answers. Plus `pinyinWithoutHanzi`
 * (shared/pinyin/noHanzi.ts → core PinyinLine.withoutHanzi): pinyin lines with hanzi glued in, with and without a reading.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pinyin } from 'pinyin-pro';
import { restoreTargetWord, restoredHint, normalizeSpokenPinyin, tonelessPinyin } from '../../../shared/cards/answer';
import { pinyinWithoutHanzi } from '../../../shared/pinyin/noHanzi';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: restore-word <out-dir>');
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261130);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

interface Case { transcript: string; word: string; alternatives: string[]; note_pinyin: string }

const TABLE: Case[] = [
  { transcript: '先你需要编饭', word: '煸', alternatives: [], note_pinyin: 'biān' },
  { transcript: '先你需要编饭', word: '煸', alternatives: [], note_pinyin: '' },
  { transcript: '先你需要便饭', word: '煸', alternatives: [], note_pinyin: 'biān' },
  { transcript: '你需要先煸饭', word: '煸', alternatives: [], note_pinyin: 'biān' },
  { transcript: '嗯，先编饭。好吗？', word: '煸', alternatives: [], note_pinyin: 'biān' },
  { transcript: '我去银航取钱', word: '银行', alternatives: [], note_pinyin: 'yínháng' },
  { transcript: '我去因行取钱', word: '银行', alternatives: [], note_pinyin: '' },
  { transcript: '我明天在来', word: '再', alternatives: [], note_pinyin: 'zài' },
  { transcript: '他在这里', word: '再', alternatives: ['在'], note_pinyin: 'zài' },
  { transcript: '我想买东西', word: '卖', alternatives: [], note_pinyin: 'mài' },
  { transcript: '他涨得很高', word: '长得', alternatives: [], note_pinyin: 'zhǎngde' },
  { transcript: '他涨的很高', word: '长得', alternatives: [], note_pinyin: 'zhǎng de' },
  { transcript: '我觉的很好', word: '觉得', alternatives: [], note_pinyin: 'juéde' },
  { transcript: '老师泥好', word: '你好', alternatives: ['您好'], note_pinyin: 'nǐ hǎo' },
  { transcript: '我有点累', word: '有点儿', alternatives: [], note_pinyin: 'yǒudiǎnr' },
  { transcript: '我们衣起去吧', word: '一起', alternatives: [], note_pinyin: 'yìqǐ' },
  { transcript: '我喜欢吃饭', word: '煸', alternatives: [], note_pinyin: 'biān' },
  { transcript: 'hello', word: '煸', alternatives: [], note_pinyin: '' },
  { transcript: '', word: '煸', alternatives: [], note_pinyin: '' },
  { transcript: '我编了7个', word: '煸', alternatives: [], note_pinyin: '' },
  { transcript: 'ok编饭', word: '煸', alternatives: [], note_pinyin: '' },
  { transcript: '我去銀航', word: '银行', alternatives: [], note_pinyin: '' },
];

// A pool of common characters, grouped by toned and toneless pinyin.
const POOL = Array.from(new Set(Array.from(
  '的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应向头文体美相见被利什二等产或新己制身果加西月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平气题活更别打女变四总何电数安少报才结反受目太量再感建务做接必场件计管期市直资命山金指许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元士证近失转夫令准布始怎呢存未远叫台单影具罗字爱击流备兵连调深商算质团集百需价花华城石级整府离况请技际约示复病息究线似官火断精满支视消越器容照须九增研写称企八功吗包片史委乎查轻易早曾除农找装广显吧李标谈吃图念六引历首医局突专费号尽另周较注语仅考落青随选列武红响虽推势参希古众构房半节土投某案黑维划敌致陈律足态护七兴派孩验责营星够章音跟志底站严巴例防族供效续施留讲型料终答紧黄绝奇察母京段依批群项故按河米围江织害斗双境客纪采举杀攻父苏密低朝友诉止细愿千值仍男钱破网热助倒育属坐帝限船脸职速刻乐否刚威毛状率甚独球般普怕弹校苦创假久错承印晚兰试股拿脑预谁益阳若哪微尼继送急血惊伤素药适波夜省初喜卫源食险待述陆习置居劳财环排福纳欢雷警获模充负云停木游龙树疑层冷洲冲射略范竟句室异激汉村哈策演简卡罪判担州静退既衣您宗积余痛检差富灵协角占配征修皮挥胜降阶审沉坚善妈刘读啊超免压银买皇养伊怀执副乱抗犯追帮宣佛岁航优怪香著田铁控税左右份穿艺背阵草脚概恶块顿敢守酒岛托央户烈洋哥索胡款靠评版宝座释景顾弟登货互付伯慢欧换闻危忙核暗姐介坏讨丽良序升监临亮露永呼味野架域沙掉括舰鱼杂误湖钟奔孙赶贵妹吸卖汽票牌泪油狗猫旅吕绿涨衣宁泥拟编煸边便').filter(c => /\p{Script=Han}/u.test(c))));
const toned = new Map<string, string[]>();
const bare = new Map<string, string[]>();
const add = (m: Map<string, string[]>, k: string, c: string) => { const l = m.get(k); if (l) l.push(c); else m.set(k, [c]); };
const readingOf = new Map<string, string>();
for (const c of POOL) {
  const py = pinyin(c, { toneType: 'symbol', type: 'string' });
  readingOf.set(c, py);
  add(toned, py, c);
  add(bare, tonelessPinyin(normalizeSpokenPinyin(py)), c);
}

function swap(word: string[], i: number, how: 'homophone' | 'tone' | 'any'): string[] {
  const c = word[i];
  const py = readingOf.get(c) ?? '';
  let options: string[] = [];
  if (how === 'homophone') options = (toned.get(py) ?? []).filter(x => x !== c);
  else if (how === 'tone') options = (bare.get(tonelessPinyin(normalizeSpokenPinyin(py))) ?? []).filter(x => readingOf.get(x) !== py);
  else options = POOL.filter(x => x !== c);
  if (options.length === 0) return word;
  const out = [...word];
  out[i] = pick(options);
  return out;
}

const PUNCT = ['。', '！', '？', '，', ' ', '.', '?'];
const around = () => Array.from({ length: int(0, 5) }, () => pick(POOL)).join('');
const cases: Case[] = [...TABLE];
for (let n = 0; n < 4000; n++) {
  const word = Array.from({ length: int(1, 3) }, () => pick(POOL));
  const kind = pick(['same', 'homophone', 'homophone', 'homophone', 'tone', 'any', 'two', 'missing'] as const);
  let said = word;
  if (kind === 'homophone' || kind === 'tone' || kind === 'any') said = swap(word, int(0, word.length - 1), kind);
  if (kind === 'two') said = swap(swap(word, 0, 'homophone'), word.length - 1, 'homophone');
  let transcript = kind === 'missing' ? around() + around() : around() + (rand() < 0.2 ? pick(PUNCT) : '') + said.join('') + around();
  if (rand() < 0.4) transcript += pick(PUNCT);
  const notePinyin = rand() < 0.5 ? pinyin(word.join(''), { toneType: 'symbol', type: 'string' }).replace(/ /g, rand() < 0.5 ? ' ' : '') : '';
  const alternatives = rand() < 0.15 ? [swap(word, 0, 'any').join('')] : [];
  cases.push({ transcript, word: word.join(''), alternatives, note_pinyin: notePinyin });
}

const out = cases.map((c) => {
  const r = restoreTargetWord(c.transcript, c.word, c.alternatives, c.note_pinyin);
  return { ...c, text: r.text, swap: r.swap, hint: r.swap ? restoredHint(r.swap) : null };
});
const restored = out.filter((c) => c.swap).length;

// Pinyin lines with hanzi left in them (a source that didn't know a character): readings for some characters only.
const READINGS: Record<string, string> = { 煸: 'biān', 饭: 'fàn', 嗯: 'ǹg' };
const LINES = [
  'xiān nǐ xūyào煸fàn', 'Xiān nǐ xūyào 煸 fàn.', '煸fàn', 'wǒ 煸 le dòujiǎo', 'nǐ hǎo', '', 'hǎo 嗯 ，ma？', '嗯嗯 hǎo',
  'xūyào鱻fàn', 'a鱻b鱻c', 'dàjiā 𠀾 hǎo', 'wǒ 饭 。',
];
const lines = LINES.flatMap((line) => [
  { line, readings: false, out: pinyinWithoutHanzi(line) },
  { line, readings: true, out: pinyinWithoutHanzi(line, (ch) => READINGS[ch]) },
]);
writeFileSync(join(OUT, 'restore-word.json'), JSON.stringify({ cases: out, restored, readings: READINGS, lines }));
