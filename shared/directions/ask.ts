/**
 * 🧭 Directions: "请问，银行怎么走？" — what a passer-by answers when the walker asks the way (E next
 * to someone). A hint, not the route: the compass direction as the crow flies, roughly how far, and
 * where that is from where he faces (在你的左前方). The guide still does the real guiding.
 * docs/VIDEO_CALLS.md "In-call activities → Directions".
 */
import { compassDir, type Landmark, type WalkerPos } from './world';

export interface Phrase {
  zh: string;
  pinyin: string;
  en: string;
}

const COMPASS: Record<string, Phrase> = {
  n: { zh: '北', pinyin: 'běi', en: 'north' },
  s: { zh: '南', pinyin: 'nán', en: 'south' },
  e: { zh: '东', pinyin: 'dōng', en: 'east' },
  w: { zh: '西', pinyin: 'xī', en: 'west' },
  ne: { zh: '东北', pinyin: 'dōngběi', en: 'north-east' },
  nw: { zh: '西北', pinyin: 'xīběi', en: 'north-west' },
  se: { zh: '东南', pinyin: 'dōngnán', en: 'south-east' },
  sw: { zh: '西南', pinyin: 'xīnán', en: 'south-west' },
};

const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const DIGITS_PY = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];

/** 10 … 990 (a multiple of ten) in characters and pinyin: 八十 bāshí, 一百二十 yìbǎi èrshí, 两百 liǎngbǎi. */
export function metresZh(n: number): { zh: string; pinyin: string } {
  const m = Math.max(10, Math.min(990, Math.round(n / 10) * 10));
  const h = Math.floor(m / 100);
  const t = (m % 100) / 10;
  const tens = (lead: boolean): { zh: string; pinyin: string } => {
    if (t === 0) return { zh: '', pinyin: '' };
    if (t === 1 && lead) return { zh: '十', pinyin: 'shí' };
    return { zh: `${DIGITS[t]}十`, pinyin: `${DIGITS_PY[t]}shí` };
  };
  if (h === 0) return tens(true);
  const head = h === 1 ? { zh: '一百', pinyin: 'yìbǎi' } : h === 2 ? { zh: '两百', pinyin: 'liǎngbǎi' } : { zh: `${DIGITS[h]}百`, pinyin: `${DIGITS_PY[h]}bǎi` };
  const rest = tens(false);
  return { zh: head.zh + rest.zh, pinyin: rest.pinyin ? `${head.pinyin} ${rest.pinyin}` : head.pinyin };
}

/** Where the target is from where he faces: 前面 / 右前方 / 右边 / 右后方 / 后面 … */
export function relativeSide(from: WalkerPos, yaw: number, to: { x: number; z: number }): Phrase {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const vx = to.x - from.x;
  const vz = to.z - from.z;
  const cross = fx * vz - fz * vx; // > 0: to his right (x east, z south)
  const dot = fx * vx + fz * vz;
  const deg = (Math.atan2(cross, dot) * 180) / Math.PI;
  const a = Math.abs(deg);
  const right = deg > 0;
  if (a <= 30) return { zh: '前面', pinyin: 'qiánmiàn', en: 'ahead of you' };
  if (a <= 70) return right ? { zh: '右前方', pinyin: 'yòu qiánfāng', en: 'ahead on your right' } : { zh: '左前方', pinyin: 'zuǒ qiánfāng', en: 'ahead on your left' };
  if (a <= 115) return right ? { zh: '右边', pinyin: 'yòubian', en: 'on your right' } : { zh: '左边', pinyin: 'zuǒbian', en: 'on your left' };
  if (a <= 155) return right ? { zh: '右后方', pinyin: 'yòu hòufāng', en: 'behind you on the right' } : { zh: '左后方', pinyin: 'zuǒ hòufāng', en: 'behind you on the left' };
  return { zh: '后面', pinyin: 'hòumiàn', en: 'behind you' };
}

/** The question he asks: 请问，银行怎么走？ */
export function askQuestion(target: Pick<Landmark, 'zh' | 'pinyin' | 'en'>): Phrase {
  return { zh: `请问，${target.zh}怎么走？`, pinyin: `Qǐngwèn, ${target.pinyin} zěnme zǒu?`, en: `Excuse me, how do I get to the ${target.en}?` };
}

/** The passer-by's answer (as the crow flies — they point, they don't know the alleys). */
export function askAnswer(target: Landmark, from: WalkerPos, yaw: number): Phrase {
  const d = Math.hypot(target.x - from.x, target.z - from.z);
  if (d < 14) {
    return {
      zh: `${target.zh}？就在这儿附近，你看看周围！`,
      pinyin: `${capital(target.pinyin)}? Jiù zài zhèr fùjìn, nǐ kànkan zhōuwéi!`,
      en: `The ${target.en}? It's right around here — have a look around!`,
    };
  }
  const dir = COMPASS[compassDir(from, target)];
  const m = metresZh(d);
  const side = relativeSide(from, yaw, target);
  const level = target.y < -1 ? { zh: '在地下，', pinyin: 'zài dìxià, ', en: ' It is underground,' } : target.y > 1 ? { zh: '在上面，', pinyin: 'zài shàngmiàn, ', en: ' It is up high,' } : { zh: '', pinyin: '', en: '' };
  return {
    zh: `${target.zh}？往${dir.zh}走，大概${m.zh}米，${level.zh}在你的${side.zh}。`,
    pinyin: `${capital(target.pinyin)}? Wǎng ${dir.pinyin} zǒu, dàgài ${m.pinyin} mǐ, ${level.pinyin}zài nǐ de ${side.pinyin}.`,
    en: `The ${target.en}? Head ${dir.en}, about ${Math.round(d / 10) * 10} m.${level.en} ${side.en}.`.replace(/\s+/g, ' '),
  };
}

function capital(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
