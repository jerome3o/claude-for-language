/**
 * 🚕 打滴滴 · 🏨 酒店入住 / 退房 — real-life errands (docs/VIDEO_CALLS.md "In-call activities → Errands").
 *
 * The STUDENT (a) has a task card in ENGLISH — where he is, his phone's last four digits, what he booked,
 * what he had from the minibar — and makes the Chinese himself (💡 中文 peeks; after the check every line
 * shows its Chinese: the answer key). He also NOTES what he finds out (the plate, the room number, the
 * total). The TUTOR (b) has a console in Chinese — the order, the car and a small map; the arrivals, the
 * room, the deposit, the bill — and fills in what the student tells them. Done (`reveal`, either player)
 * checks BOTH forms against the deal, field by field, on both screens.
 *
 * Every task is DEALT (`errandDeal`) from (session id, round, deal) with a seeded generator (FNV-1a +
 * xorshift32, the engine's): the room and both screens get the same card, console and answers; a swap /
 * restart deals fresh ones (`data.deal`). Nothing dealt is stored in the session.
 *
 * Pure and parity-tested: the Lab app's `Errands.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { BOOKING_SURNAMES, countWords, nightsWords, normSurname, timeWords, type BookingSurname } from './booking';
import { numberReading } from './numbers';
import type {
  ActivityAction,
  ActivityRole,
  ActivityRoundResult,
  ActivitySession,
  ActivitySummary,
  ActivityWord,
  ErrandFieldType,
  ErrandOption,
  ErrandPlace,
  ErrandSpec,
  ErrandSpot,
} from './types';

// ------------------------------------------------------------------ constants

/** The longest typed value a form keeps (digits, a plate, a surname). */
export const ERRAND_MAX_TEXT = 20;
/** The longest field id an action may name. */
export const ERRAND_MAX_ID = 40;
/** The task modes each venue's deal knows. */
export const ERRAND_MODES: Record<string, string[]> = {
  didi: ['arrived', 'wrong_pin', 'no_stop'],
  hotel: ['checkin', 'requests', 'problem', 'checkout', 'bill'],
};

export type ErrandVerdict = 'right' | 'missing' | 'wrong';

/** Why a field is wrong, in a few words (the check). */
export const ERRAND_REASON: Record<Exclude<ErrandVerdict, 'right'>, string> = {
  missing: 'not filled in',
  wrong: 'not what was said',
};

// ------------------------------------------------------------------ the deal

/** One field of a form: who fills it in, how, and what is right. Values are canonical (`errandSetValue`). */
export interface ErrandField {
  id: string;
  /** Whose form it is on: a = the student's notes, b = the tutor's console form. */
  by: ActivityRole;
  type: ErrandFieldType;
  label: ActivityWord;
  /** choice / multi ([] for typed fields). */
  options: ErrandOption[];
  /** The right answer (canonical; a plate / digits as compared). */
  want: string;
  /** Every right answer (want first). */
  ok: string[];
}

/** A line of the student's card (English first) or of the console (Chinese first). `field` = the field it is about ('' = none). */
export interface ErrandLine extends ActivityWord {
  icon: string;
  field: string;
}

export interface ErrandSection {
  title: ActivityWord;
  lines: ErrandLine[];
}

/** didi: the console's map — the place, where the app put the pin, where the car is ('' = on its way), where to meet. */
export interface ErrandMap {
  place: string;
  pin: string;
  car: string;
  meet: string;
}

/** hotel: one line of the bill. */
export interface ErrandBillLine {
  id: string;
  item: ActivityWord;
  amount: number;
}

/** hotel: the bill — its lines, the multi field whose options ADD their price (the minibar), the multi field that REMOVES lines. */
export interface ErrandBill {
  lines: ErrandBillLine[];
  add: string;
  remove: string;
}

/** What a task (round) deals: both forms, the card, the console, and the map / the bill. */
export interface ErrandDeal {
  fields: ErrandField[];
  card: ErrandLine[];
  console: ErrandSection[];
  map: ErrandMap | null;
  bill: ErrandBill | null;
}

/** A seeded uint32 stream (FNV-1a of the key, then xorshift32) — the same as the engine's shuffle. */
function stream(key: string): () => number {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    x ^= key.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  x = x >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

const w = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });
const line = (icon: string, field: string, hanzi: string, pinyin: string, english: string): ErrandLine => ({ icon, field, hanzi, pinyin, english });
const opt = (id: string, x: ActivityWord): ErrandOption => ({ id, hanzi: x.hanzi, pinyin: x.pinyin, english: x.english });

const PY_DIGITS = ['líng', 'yāo', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];
/** Digits read one by one, 1 as 幺 (yāo) — a room number, the last four digits of a phone. */
export function digitsWords(d: string): ActivityWord {
  return { hanzi: d, pinyin: d.split('').map((c) => (c >= '0' && c <= '9' ? PY_DIGITS[Number(c)] : c)).join(' '), english: d };
}

/** "两分钟" / "十五分钟": minutes as said. */
function minutesWords(m: number): ActivityWord {
  const c = countWords(m);
  return { hanzi: `${c.hanzi}分钟`, pinyin: `${c.pinyin} fēnzhōng`, english: `${m} minute${m === 1 ? '' : 's'}` };
}

/** "五百块" — whole yuan as said (numberReading, with its 一 tone changes). */
function yuanWords(n: number): ActivityWord {
  const r = n === 2 ? { hanzi: '两', pinyin: 'liǎng' } : numberReading(n);
  return { hanzi: `${r.hanzi}块`, pinyin: `${r.pinyin} kuài`, english: `¥${n}` };
}

/** "A", "A和B", "A、B和C" (English "a, b and c"). */
function listWords(xs: ActivityWord[]): ActivityWord {
  if (xs.length === 0) return w('', '', '');
  if (xs.length === 1) return { ...xs[0] };
  const head = xs.slice(0, -1);
  const last = xs[xs.length - 1];
  return {
    hanzi: `${head.map((x) => x.hanzi).join('、')}和${last.hanzi}`,
    pinyin: `${head.map((x) => x.pinyin).join(', ')} hé ${last.pinyin}`,
    english: `${head.map((x) => x.english).join(', ')} and ${last.english}`,
  };
}

const LABEL = {
  pickup: w('上车点', 'shàngchē diǎn', 'Pick-up point'),
  last4: w('手机尾号', 'shǒujī wěihào', 'Last four digits of the phone'),
  people: w('人数', 'rénshù', 'Passengers'),
  dest: w('目的地', 'mùdìdì', 'Destination'),
  meet: w('在哪儿上车', 'zài nǎr shàngchē', 'Where you meet'),
  plate: w('车牌号', 'chēpáihào', 'Number plate'),
  colour: w('车的颜色', 'chē de yánsè', 'Colour of the car'),
  minutes: w('几分钟到', 'jǐ fēnzhōng dào', 'Minutes until they get to you'),
  surname: w('姓', 'xìng', 'Surname'),
  room: w('房型', 'fángxíng', 'Room type'),
  nights: w('住几晚', 'zhù jǐ wǎn', 'Nights'),
  requests: w('要求', 'yāoqiú', 'Requests'),
  roomno: w('房间号', 'fángjiān hào', 'Room number'),
  deposit: w('押金', 'yājīn', 'Deposit (¥)'),
  breakfast: w('早餐几点开始', 'zǎocān jǐ diǎn kāishǐ', 'Breakfast starts at'),
  checkout: w('几点退房', 'jǐ diǎn tuìfáng', 'Check-out time'),
  latefee: w('要不要加钱', 'yào bu yào jiā qián', 'Extra charge?'),
  problem: w('什么问题', 'shénme wèntí', 'The problem'),
  fix: w('怎么办', 'zěnme bàn', 'What they’ll do'),
  wait: w('几分钟到', 'jǐ fēnzhōng dào', 'Minutes until someone comes'),
  newroom: w('新房间号', 'xīn fángjiān hào', 'New room number'),
  minibar: w('迷你吧', 'mínǐbā', 'Minibar'),
  invoice: w('发票', 'fāpiào', 'Invoice'),
  remove: w('从账单上去掉', 'cóng zhàngdān shang qùdiào', 'Taken off the bill'),
  total: w('一共多少钱', 'yígòng duōshao qián', 'Total to pay (¥)'),
};

const field = (id: keyof typeof LABEL, by: ActivityRole, type: ErrandFieldType, want: string, ok: string[] = [want], options: ErrandOption[] = []): ErrandField => ({ id, by, type, label: { ...LABEL[id] }, options, want, ok });

/** Letters on a number plate (no I or O). */
const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEPOSITS = [300, 500, 800, 1000];
const BREAKFAST_TIMES = ['06:30', '07:00', '07:30'];
const CHECKOUT_TIMES = ['12:00', '13:00', '14:00'];
const WAIT_MINUTES = [5, 10, 15, 20];
/** Look-alike surnames in pairs (张 / 章 …): the requests task spells them. */
const LOOKALIKES = ['张', '章', '陈', '程', '王', '汪'];
/** A night of breakfast for one. */
const BREAKFAST_PRICE = 58;

const EMPTY: ErrandDeal = { fields: [], card: [], console: [], map: null, bill: null };

/**
 * Deal task `round` (session `sessionId`, deal `deal`): both forms with their right answers, the student's
 * card, the console and the map / the bill. Deterministic: the same arguments always deal the same.
 */
export function errandDeal(spec: ErrandSpec, sessionId: string, round: number, deal = 0): ErrandDeal {
  const task = spec.tasks[round];
  if (!task) return { ...EMPTY };
  const next = stream(`${sessionId}:${round}:${deal}:errand`);
  const int = (n: number) => (n > 0 ? next() % n : 0);
  if (spec.venue === 'didi') return didiDeal(spec, task.mode, int);
  if (spec.venue === 'hotel') return hotelDeal(spec, task.mode, int);
  return { ...EMPTY };
}

/** The deal a session's current round plays. */
export function errandDealOf(s: Pick<ActivitySession, 'spec' | 'session_id' | 'round' | 'data'>): ErrandDeal | null {
  if (s.spec.kind !== 'errand') return null;
  return errandDeal(s.spec, s.session_id, s.round, s.data.deal ?? 0);
}

// ------------------------------------------------------------------ 🚕 didi

/** The nearest spot a car may stop at (by |dx| + |dy|; the first on a tie). */
function nearestStop(place: ErrandPlace, from: ErrandSpot): ErrandSpot | null {
  let best: ErrandSpot | null = null;
  let bestD = 0;
  for (const s of place.spots) {
    if (!s.stop || s.id === from.id) continue;
    const d = Math.abs(s.x - from.x) + Math.abs(s.y - from.y);
    if (!best || d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

function didiDeal(spec: ErrandSpec, mode: string, int: (n: number) => number): ErrandDeal {
  const places = spec.pickups ?? [];
  const dests = spec.destinations ?? [];
  const colours = spec.colours ?? [];
  const cars = spec.cars ?? [];
  const provs = spec.provinces ?? [];
  if (!places.length || !dests.length || !colours.length || !cars.length || !provs.length) return { ...EMPTY };
  const place = places[int(places.length)];
  const stops = place.spots.filter((s) => s.stop);
  const noStops = place.spots.filter((s) => !s.stop);
  if (!stops.length) return { ...EMPTY };
  // Where the passenger is, where the app put the pin, where the car is, where they should meet.
  let m = mode;
  if (m === 'no_stop' && !noStops.length) m = 'arrived';
  if (m === 'wrong_pin' && stops.length < 2) m = 'arrived';
  let you: ErrandSpot;
  let pin: ErrandSpot;
  let meet: ErrandSpot;
  let car = '';
  if (m === 'no_stop') {
    you = noStops[int(noStops.length)];
    pin = you;
    meet = nearestStop(place, you) ?? stops[0];
  } else if (m === 'wrong_pin') {
    you = stops[int(stops.length)];
    const others = stops.filter((s) => s.id !== you.id);
    pin = others[int(others.length)];
    meet = you;
    car = pin.id;
  } else {
    you = stops[int(stops.length)];
    pin = you;
    meet = you;
    car = you.id;
  }
  const dest = dests[int(dests.length)];
  const otherDests = dests.filter((d) => d.id !== dest.id);
  const newDest = m === 'no_stop' && otherDests.length ? otherDests[int(otherDests.length)] : dest;
  const colour = colours[int(colours.length)];
  const carType = cars[int(cars.length)];
  const prov = provs[int(provs.length)];
  const city = 'ABC'[int(3)];
  let tail = int(2) === 0 ? PLATE_LETTERS[int(PLATE_LETTERS.length)] : String(int(10));
  for (let i = 0; i < 4; i++) tail += String(int(10));
  let last4 = '';
  for (let i = 0; i < 4; i++) last4 += String(int(10));
  // wrong_pin: minutes from the pin to every other spot; no_stop: minutes to the place.
  const mins: Record<string, number> = {};
  for (const s of place.spots) if (s.id !== pin.id) mins[s.id] = 2 + int(7);
  const eta = 2 + int(6);
  const people = 2 + int(3);
  const bags = 1 + int(2);

  const plate = `${prov.hanzi}${city}·${tail}`;
  const platePy = `${prov.pinyin} ${city} ${tail.split('').map((c) => (c >= '0' && c <= '9' ? PY_DIGITS[Number(c)] : c)).join(' ')}`;
  const pl = place.name;
  const four = digitsWords(last4);

  // ---- the forms
  const spotOptions = place.spots.map((s) => opt(s.id, s.name));
  const fields: ErrandField[] = [];
  if (m !== 'arrived') fields.push(field('pickup', 'b', 'choice', meet.id, [meet.id], spotOptions));
  fields.push(field('last4', 'b', 'digits', last4));
  if (m === 'no_stop') {
    fields.push(field('people', 'b', 'choice', String(people), [String(people)], [1, 2, 3, 4].map((n) => opt(String(n), { hanzi: `${countWords(n).hanzi}个人`, pinyin: `${countWords(n).pinyin} gè rén`, english: `${n}` }))));
    fields.push(field('dest', 'b', 'choice', newDest.id, [newDest.id], dests.map((d) => opt(d.id, d))));
    fields.push(field('meet', 'a', 'choice', meet.id, [meet.id], spotOptions));
  }
  fields.push(field('plate', 'a', 'plate', `${city}${tail}`, [`${city}${tail}`, tail]));
  fields.push(field('colour', 'a', 'choice', colour.id, [colour.id], colours.map((c) => opt(c.id, c))));
  if (m === 'wrong_pin') fields.push(field('minutes', 'a', 'digits', String(mins[you.id] ?? 0)));

  // ---- the passenger's card (English first)
  const card: ErrandLine[] = [];
  card.push(line('📍', m === 'wrong_pin' ? 'pickup' : '', `我在${pl.hanzi}${you.name.hanzi}，就在${you.near.hanzi}。`, `Wǒ zài ${pl.pinyin} ${you.name.pinyin}, jiù zài ${you.near.pinyin}.`, `You’re waiting at ${you.name.english} of ${pl.english}, ${you.near.english}.`));
  if (m === 'no_stop') {
    card.push(line('🔁', 'dest', `订单上写的是${dest.hanzi}，可是我现在要去${newDest.hanzi}。`, `Dìngdān shang xiě de shì ${dest.pinyin}, kěshì wǒ xiànzài yào qù ${newDest.pinyin}.`, `The order says ${dest.english}, but now you want to go to ${newDest.english}.`));
  } else {
    card.push(line('🏁', '', `我要去${dest.hanzi}。`, `Wǒ yào qù ${dest.pinyin}.`, `You’re going to ${dest.english}.`));
  }
  card.push(line('☎️', 'last4', `我的手机尾号是${last4}。`, `Wǒ de shǒujī wěihào shì ${four.pinyin}.`, `Your phone number ends in ${last4}.`));
  if (m === 'wrong_pin') {
    card.push(line('🤷', 'pickup', `你在哪儿？我在${you.name.hanzi}等你。`, `Nǐ zài nǎr? Wǒ zài ${you.name.pinyin} děng nǐ.`, `The driver can’t find you — tell them where you are and wait there.`));
  }
  if (m === 'no_stop') {
    const c = countWords(people);
    const b = countWords(bags);
    card.push(line('🚫', 'meet', '我这儿不能停车，我们换个地方上车吧。', 'Wǒ zhèr bù néng tíngchē, wǒmen huàn ge dìfang shàngchē ba.', 'Cars can’t stop where you are — agree on a place close by and walk there.'));
    card.push(line('🧳', 'people', `我们一共${c.hanzi}个人，还有${b.hanzi}个大箱子。`, `Wǒmen yígòng ${c.pinyin} gè rén, hái yǒu ${b.pinyin} gè dà xiāngzi.`, `There are ${people} of you, with ${bags} big suitcase${bags === 1 ? '' : 's'}.`));
  }
  card.push(line('🚗', 'plate', '你的车牌号是多少？', 'Nǐ de chēpáihào shì duōshao?', 'Find out the number plate.'));
  card.push(line('🎨', 'colour', '你的车是什么颜色的？', 'Nǐ de chē shì shénme yánsè de?', 'Find out what colour the car is.'));
  if (m === 'wrong_pin') card.push(line('⏱', 'minutes', '你几分钟能到？', 'Nǐ jǐ fēnzhōng néng dào?', 'Find out how many minutes until they get to you.'));
  if (m === 'no_stop') card.push(line('📍', 'meet', '我们在哪儿上车？', 'Wǒmen zài nǎr shàngchē?', 'Find out where to meet.'));

  // ---- the driver's console (Chinese first)
  const order: ErrandLine[] = [
    line('📍', '', `上车点：${pl.hanzi}${pin.name.hanzi}（${pin.near.hanzi}）`, `shàngchē diǎn: ${pl.pinyin} ${pin.name.pinyin} (${pin.near.pinyin})`, `Pick-up: ${pin.name.english} of ${pl.english} (${pin.near.english})`),
    line('🏁', '', `目的地：${dest.hanzi}`, `mùdìdì: ${dest.pinyin}`, `To: ${dest.english}`),
    line('📱', 'last4', '乘客手机尾号：问一下乘客', 'chéngkè shǒujī wěihào: wèn yíxià chéngkè', 'Passenger’s last four digits: ask them'),
  ];
  const myCar: ErrandLine[] = [
    line('🚗', 'colour', `${colour.hanzi}的${carType.hanzi}`, `${colour.pinyin} de ${carType.pinyin}`, `a ${colour.english} ${carType.english}`),
    line('🔢', 'plate', `车牌：${plate}`, `chēpái: ${platePy}`, `Plate: ${plate}`),
  ];
  const now: ErrandLine[] = [];
  if (m === 'arrived') {
    now.push(line('🚘', '', `你已经到了${pin.name.hanzi}，就在${pin.near.hanzi}。`, `Nǐ yǐjīng dào le ${pin.name.pinyin}, jiù zài ${pin.near.pinyin}.`, `You’re already at ${pin.name.english}, ${pin.near.english}.`));
  } else if (m === 'wrong_pin') {
    now.push(line('🚘', '', `你到了${pin.name.hanzi}，可是没看到乘客。`, `Nǐ dào le ${pin.name.pinyin}, kěshì méi kàndào chéngkè.`, `You’re at ${pin.name.english}, but you can’t see the passenger.`));
    for (const s of place.spots) {
      if (s.id === pin.id) continue;
      if (!s.stop) {
        now.push(line('🚫', '', `${s.name.hanzi}不能停车（${s.why?.hanzi ?? ''}）`, `${s.name.pinyin} bù néng tíngchē (${s.why?.pinyin ?? ''})`, `${s.name.english}: no stopping (${s.why?.english ?? ''})`));
        continue;
      }
      const mw = minutesWords(mins[s.id] ?? 0);
      now.push(line('⏱', s.id === you.id ? 'minutes' : '', `开到${s.name.hanzi}要${mw.hanzi}`, `kāi dào ${s.name.pinyin} yào ${mw.pinyin}`, `${mw.english} to ${s.name.english}`));
    }
  } else {
    const ew = minutesWords(eta);
    now.push(line('🚘', '', `你还有${ew.hanzi}到${pl.hanzi}。`, `Nǐ hái yǒu ${ew.pinyin} dào ${pl.pinyin}.`, `You’re ${ew.english} from ${pl.english}.`));
    now.push(line('🚫', '', `${you.name.hanzi}不能停车：${you.why?.hanzi ?? ''}。`, `${you.name.pinyin} bù néng tíngchē: ${you.why?.pinyin ?? ''}.`, `No stopping at ${you.name.english}: ${you.why?.english ?? ''}.`));
    now.push(line('🅿️', 'pickup', `${meet.name.hanzi}可以停车（${meet.near.hanzi}），让乘客走过去。`, `${meet.name.pinyin} kěyǐ tíngchē (${meet.near.pinyin}), ràng chéngkè zǒu guòqù.`, `You can stop at ${meet.name.english} (${meet.near.english}) — ask the passenger to walk there.`));
    now.push(line('🧳', 'people', '后备箱能放两个大箱子，最多坐四个人。', 'Hòubèixiāng néng fàng liǎng gè dà xiāngzi, zuìduō zuò sì gè rén.', 'The boot takes two big suitcases; four passengers at most.'));
  }
  const console: ErrandSection[] = [
    { title: w('订单', 'dìngdān', 'The order'), lines: order },
    { title: w('你的车', 'nǐ de chē', 'Your car'), lines: myCar },
    { title: w('现在', 'xiànzài', 'Right now'), lines: now },
  ];
  return { fields, card, console, map: { place: place.id, pin: pin.id, car, meet: meet.id }, bill: null };
}

// ------------------------------------------------------------------ 🏨 hotel

const surnameOf = (hanzi: string): BookingSurname => BOOKING_SURNAMES.find((s) => s.hanzi === hanzi) ?? BOOKING_SURNAMES[0];

function hotelDeal(spec: ErrandSpec, mode: string, int: (n: number) => number): ErrandDeal {
  const rooms = spec.room_types ?? [];
  const reqs = spec.requests ?? [];
  const bar = spec.minibar ?? [];
  const probs = spec.problems ?? [];
  if (!rooms.length || !bar.length || !probs.length) return { ...EMPTY };
  const room = rooms[int(rooms.length)];
  const nights = 1 + int(4);
  const floor = 2 + int(17);
  const num = 1 + int(30);
  const roomno = `${floor}${num < 10 ? '0' : ''}${num}`;
  const deposit = DEPOSITS[int(DEPOSITS.length)];
  const nw = nightsWords(nights);
  const rn = digitsWords(roomno);
  const nightOptions = [1, 2, 3, 4, 5].map((n) => opt(String(n), nightsWords(n)));
  const roomOptions = rooms.map((r) => opt(r.id, r));
  const roomnoField = (by: ActivityRole) => field('roomno', by, 'digits', roomno);
  const fields: ErrandField[] = [];
  const card: ErrandLine[] = [];
  const console: ErrandSection[] = [];
  let bill: ErrandBill | null = null;

  if (mode === 'checkin' || mode === 'requests') {
    const spell = mode === 'requests';
    const easy = BOOKING_SURNAMES.filter((s) => s.easy).map((s) => s.hanzi);
    let me: BookingSurname;
    const used: string[] = [];
    if (spell) {
      const i = int(LOOKALIKES.length);
      me = surnameOf(LOOKALIKES[i]);
      used.push(me.hanzi, LOOKALIKES[i ^ 1]);
    } else {
      me = surnameOf(easy[int(easy.length)]);
      used.push(me.hanzi);
    }
    // Today's arrivals: the guest and three others (with requests: the look-alike surname among them).
    const others: string[] = spell ? [used[1]] : [];
    while (others.length < 3) {
      const left = easy.filter((h) => !used.includes(h));
      if (!left.length) break;
      const h = left[int(left.length)];
      used.push(h);
      others.push(h);
    }
    const guests: ErrandLine[] = others.map((h) => {
      const r = rooms[int(rooms.length)];
      const n = nightsWords(1 + int(4));
      const s = surnameOf(h);
      return line('🧾', '', `${s.hanzi}　${r.hanzi}　${n.hanzi}`, `${s.pinyin} · ${r.pinyin} · ${n.pinyin}`, `${s.english} (${s.hanzi}) · ${r.english} · ${n.english}`);
    });
    const at = int(guests.length + 1);
    guests.splice(at, 0, line('🧾', 'surname', `${me.hanzi}　${room.hanzi}　${nw.hanzi}`, `${me.pinyin} · ${room.pinyin} · ${nw.pinyin}`, `${me.english} (${me.hanzi}) · ${room.english} · ${nw.english}`));
    const breakfast = BREAKFAST_TIMES[int(BREAKFAST_TIMES.length)];
    const bw = timeWords(breakfast);
    const dw = yuanWords(deposit);

    fields.push(field('surname', 'b', 'surname', me.hanzi));
    fields.push(field('room', 'b', 'choice', room.id, [room.id], roomOptions));
    fields.push(field('nights', 'b', 'choice', String(nights), [String(nights)], nightOptions));
    card.push(spell
      ? line('👤', 'surname', `我姓${me.hanzi}，${me.spell.hanzi}。`, `Wǒ xìng ${me.pinyin}, ${me.spell.pinyin}.`, `The booking is under ${me.english} (${me.hanzi}) — ${me.spell.english}.`)
      : line('👤', 'surname', `我姓${me.hanzi}，我订了房间。`, `Wǒ xìng ${me.pinyin}, wǒ dìng le fángjiān.`, `The booking is under ${me.english} (${me.hanzi}).`));
    card.push(line('🛏', 'room', `我订的是${room.hanzi}。`, `Wǒ dìng de shì ${room.pinyin}.`, `You booked ${room.english}.`));
    card.push(line('🌙', 'nights', `我住${nw.hanzi}。`, `Wǒ zhù ${nw.pinyin}.`, `You’re staying ${nw.english}.`));
    card.push(line('🛂', '', '这是我的护照。', 'Zhè shì wǒ de hùzhào.', 'When they ask for ID, hand over your passport.'));

    const give: ErrandLine[] = [
      line('🔑', 'roomno', `房间：${roomno}`, `fángjiān: ${rn.pinyin}`, `Room ${roomno}`),
      line('💰', spell ? '' : 'deposit', `押金：${dw.hanzi}，退房的时候退`, `yājīn: ${dw.pinyin}, tuìfáng de shíhou tuì`, `Deposit: ${dw.english}, back at check-out`),
      line('🍳', spell ? '' : 'breakfast', `早餐：${bw.hanzi}到十点，在二楼餐厅`, `zǎocān: ${bw.pinyin} dào shí diǎn, zài èr lóu cāntīng`, `Breakfast: ${bw.english} to 10 am, restaurant on the 2nd floor`),
      line('🕛', '', '退房：中午十二点以前', "tuìfáng: zhōngwǔ shí'èr diǎn yǐqián", 'Check-out: before 12 noon'),
    ];
    if (!spell) {
      fields.push(roomnoField('a'));
      fields.push(field('deposit', 'a', 'digits', String(deposit)));
      fields.push(field('breakfast', 'a', 'choice', breakfast, [breakfast], BREAKFAST_TIMES.map((t) => opt(t, timeWords(t)))));
      card.push(line('🔑', 'roomno', '我的房间号是多少？', 'Wǒ de fángjiān hào shì duōshao?', 'Find out your room number.'));
      card.push(line('💰', 'deposit', '押金是多少？', 'Yājīn shì duōshao?', 'Find out how much the deposit is.'));
      card.push(line('🍳', 'breakfast', '早餐几点开始？', 'Zǎocān jǐ diǎn kāishǐ?', 'Find out what time breakfast starts.'));
    } else {
      // Requests: one or two of the room requests, and always a late check-out (the console's policy decides).
      const pool = reqs.filter((r) => r.id !== 'late');
      const k = Math.min(pool.length, 1 + int(2));
      const chosen: string[] = [];
      for (let i = 0; i < k; i++) chosen.push(pool.splice(int(pool.length), 1)[0].id);
      const policy = int(4);
      const outTime = policy === 0 ? '13:00' : policy === 3 ? '12:00' : '14:00';
      const fee = policy === 1 ? 'pay' : 'free';
      const want = reqs.map((r) => r.id).filter((id) => id === 'late' || chosen.includes(id)).join(',');
      fields.push(field('requests', 'b', 'multi', want, [want], reqs.map((r) => opt(r.id, r))));
      fields.push(roomnoField('a'));
      fields.push(field('checkout', 'a', 'choice', outTime, [outTime], CHECKOUT_TIMES.map((t) => opt(t, timeWords(t)))));
      fields.push(field('latefee', 'a', 'choice', fee, [fee], [opt('free', w('不加钱', 'bù jiā qián', 'free')), opt('pay', w('要加钱', 'yào jiā qián', 'extra charge'))]));
      for (const id of reqs.map((r) => r.id).filter((x) => chosen.includes(x))) {
        const r = reqs.find((x) => x.id === id)!;
        const say = r.say ?? r;
        card.push(line('🙏', 'requests', `我想要${say.hanzi}。`, `Wǒ xiǎng yào ${say.pinyin}.`, `Ask for ${say.english}.`));
      }
      card.push(line('⏰', 'requests', '最后一天我想下午两点退房，可以吗？', 'Zuìhòu yì tiān wǒ xiǎng xiàwǔ liǎng diǎn tuìfáng, kěyǐ ma?', 'Ask to check out late — at 2 pm on your last day.'));
      card.push(line('🔑', 'roomno', '我的房间号是多少？', 'Wǒ de fángjiān hào shì duōshao?', 'Find out your room number.'));
      card.push(line('🕑', 'checkout', '我几点退房？要加钱吗？', 'Wǒ jǐ diǎn tuìfáng? Yào jiā qián ma?', 'Find out what time you can check out, and whether it costs extra.'));
      const late = [
        line('⏰', 'latefee', '延迟退房：最晚下午一点，不加钱', 'yánchí tuìfáng: zuì wǎn xiàwǔ yī diǎn, bù jiā qián', 'Late check-out: 1 pm at the latest, free'),
        line('⏰', 'latefee', '延迟退房：下午两点可以，加收一百块', 'yánchí tuìfáng: xiàwǔ liǎng diǎn kěyǐ, jiā shōu yìbǎi kuài', 'Late check-out: 2 pm is fine, ¥100 extra'),
        line('⏰', 'latefee', '延迟退房：下午两点可以，不加钱', 'yánchí tuìfáng: xiàwǔ liǎng diǎn kěyǐ, bù jiā qián', 'Late check-out: 2 pm is fine, free'),
        line('⏰', 'latefee', '那天客满，不能延迟退房', 'nà tiān kè mǎn, bù néng yánchí tuìfáng', 'Fully booked that day — no late check-out'),
      ][policy];
      give.push(late);
      give.push(line('📝', 'requests', '客人的要求都可以安排', 'kèrén de yāoqiú dōu kěyǐ ānpái', 'Every room request can be arranged'));
    }
    console.push({ title: w('今天到店的客人', 'jīntiān dào diàn de kèrén', 'Arriving today'), lines: guests });
    console.push({ title: w('给这位客人', 'gěi zhè wèi kèrén', 'For this guest'), lines: give });
    return { fields, card, console, map: null, bill: null };
  }

  if (mode === 'problem') {
    const p = probs[int(probs.length)];
    const fix = int(2) === 0 ? 'fix' : 'move';
    const wait = WAIT_MINUTES[int(WAIT_MINUTES.length)];
    let num2 = 1 + int(30);
    if (num2 === num) num2 = (num % 30) + 1;
    const newno = `${floor}${num2 < 10 ? '0' : ''}${num2}`;
    const say = p.say ?? p;
    fields.push(roomnoField('b'));
    fields.push(field('problem', 'b', 'choice', p.id, [p.id], probs.map((x) => opt(x.id, x))));
    fields.push(field('fix', 'a', 'choice', fix, [fix], [opt('fix', w('派人来修', 'pài rén lái xiū', 'someone comes to fix it')), opt('move', w('换房间', 'huàn fángjiān', 'move to another room'))]));
    if (fix === 'fix') fields.push(field('wait', 'a', 'digits', String(wait)));
    else fields.push(field('newroom', 'a', 'digits', newno));
    card.push(line('🛏', 'roomno', `我是${roomno}房间的客人。`, `Wǒ shì ${rn.pinyin} fángjiān de kèrén.`, `You’re in room ${roomno}.`));
    card.push(line('⚠️', 'problem', `${say.hanzi}。`, `${say.pinyin.charAt(0).toUpperCase()}${say.pinyin.slice(1)}.`, `${say.english}.`));
    card.push(line('📞', '', '能不能帮我看一下？', 'Néng bu néng bāng wǒ kàn yíxià?', 'Call reception and get it sorted.'));
    card.push(line('🛠', 'fix', '你们怎么处理？', 'Nǐmen zěnme chǔlǐ?', 'Find out what they’ll do about it.'));
    card.push(fix === 'fix'
      ? line('⏱', 'wait', '要等多久？', 'Yào děng duōjiǔ?', 'Find out how soon someone comes — or your new room number.')
      : line('🔑', 'newroom', '新的房间号是多少？', 'Xīn de fángjiān hào shì duōshao?', 'Find out how soon someone comes — or your new room number.'));
    const ww = minutesWords(wait);
    const nn = digitsWords(newno);
    console.push({ title: w('客人来电', 'kèrén láidiàn', 'A guest is calling'), lines: [
      line('📞', 'roomno', '问一下房间号和什么问题', 'wèn yíxià fángjiān hào hé shénme wèntí', 'Ask for the room number and what’s wrong'),
    ] });
    console.push({ title: w('怎么办', 'zěnme bàn', 'What you can do'), lines: [
      line('🙇', '', '先说“不好意思”', 'xiān shuō “bù hǎoyìsi”', 'Say sorry first'),
      fix === 'fix'
        ? line('🛠', 'wait', `派师傅上去修，${ww.hanzi}到`, `pài shīfu shàngqù xiū, ${ww.pinyin} dào`, `Send someone up to fix it — there in ${ww.english}`)
        : line('🔑', 'newroom', `今天修不好，给客人换一间：${newno}`, `jīntiān xiū bu hǎo, gěi kèrén huàn yì jiān: ${nn.pinyin}`, `It can’t be fixed today — move the guest to room ${newno}`),
    ] });
    return { fields, card, console, map: null, bill: null };
  }

  // ---- check-out (and the wrong bill): the bill is the nights, then the minibar.
  const price = room.price ?? 0;
  const pool = bar.slice();
  const k = Math.min(pool.length, 1 + int(mode === 'bill' ? 2 : 3));
  const had: ErrandOption[] = [];
  for (let i = 0; i < k; i++) had.push(pool.splice(int(pool.length), 1)[0]);
  const hadIds = bar.map((b) => b.id).filter((id) => had.some((h) => h.id === id));
  const hadInOrder = hadIds.map((id) => bar.find((b) => b.id === id)!);
  const hadWords = listWords(hadInOrder.map((h) => h.say ?? h));
  const nightLine = (i: number): ErrandBillLine => {
    const ord = numberReading(i);
    return { id: `night${i}`, item: w(`第${ord.hanzi}晚房费`, `dì ${ord.pinyin} wǎn fángfèi`, `Night ${i}`), amount: price };
  };
  const dw = yuanWords(deposit);
  card.push(line('🧳', 'roomno', `你好，我要退房，房间号是${roomno}。`, `Nǐ hǎo, wǒ yào tuìfáng, fángjiān hào shì ${rn.pinyin}.`, `Check out of room ${roomno}.`));

  if (mode === 'checkout') {
    const inv = int(3);
    const invoice = ['none', 'personal', 'company'][inv];
    const lines: ErrandBillLine[] = [];
    for (let i = 1; i <= nights; i++) lines.push(nightLine(i));
    bill = { lines, add: 'minibar', remove: '' };
    const total = price * nights + hadInOrder.reduce((t, h) => t + (h.price ?? 0), 0);
    fields.push(roomnoField('b'));
    fields.push(field('minibar', 'b', 'multi', hadIds.join(','), [hadIds.join(',')], bar.map((b) => ({ ...opt(b.id, b), price: b.price ?? 0 }))));
    fields.push(field('invoice', 'b', 'choice', invoice, [invoice], [opt('none', w('不要发票', 'bú yào fāpiào', 'no invoice')), opt('personal', w('个人', 'gèrén', 'personal')), opt('company', w('公司', 'gōngsī', 'for a company'))]));
    fields.push(field('total', 'a', 'digits', String(total)));
    card.push(line('🥤', 'minibar', `迷你吧我用了${hadWords.hanzi}。`, `Mínǐbā wǒ yòng le ${hadWords.pinyin}.`, `From the minibar you had ${hadWords.english}.`));
    card.push([
      line('🧾', 'invoice', '我不要发票。', 'Wǒ bú yào fāpiào.', 'You don’t need an invoice.'),
      line('🧾', 'invoice', '我要开发票，个人的。', 'Wǒ yào kāi fāpiào, gèrén de.', 'Ask for an invoice (a fapiao) in your own name.'),
      line('🧾', 'invoice', '我要开发票，公司的。', 'Wǒ yào kāi fāpiào, gōngsī de.', 'Ask for an invoice (a fapiao) for your company.'),
    ][inv]);
    card.push(line('💴', 'total', '一共多少钱？', 'Yígòng duōshao qián?', 'Find out how much you pay in total.'));
    console.push({ title: w('账单', 'zhàngdān', 'The bill'), lines: [
      line('🛏', '', `${room.hanzi}，${price}块一晚，住了${nw.hanzi}`, `${room.pinyin}, ${yuanWords(price).pinyin} yì wǎn, zhù le ${nw.pinyin}`, `${room.english}, ¥${price} a night, ${nw.english}`),
      line('🥤', 'minibar', '迷你吧：还没查房，问一下客人用了什么', 'mínǐbā: hái méi cháfáng, wèn yíxià kèrén yòng le shénme', 'Minibar: not checked yet — ask the guest what they had'),
      line('💰', '', `押金${dw.hanzi}：退回原来的卡`, `yājīn ${dw.pinyin}: tuì huí yuánlái de kǎ`, `Deposit ${dw.english}: back to their card`),
    ] });
    console.push({ title: w('迷你吧价格', 'mínǐbā jiàgé', 'Minibar prices'), lines: bar.map((b) => {
      const y = yuanWords(b.price ?? 0);
      return line('🏷', '', `${b.hanzi} ${y.hanzi}`, `${b.pinyin} ${y.pinyin}`, `${b.english}: ${y.english}`);
    }) });
    return { fields, card, console, map: null, bill };
  }

  // mode 'bill' (and anything unknown): one wrong line on the bill — a night too many, a drink they never
  // had, or breakfast they didn't eat. The guest says what is wrong; reception takes it off.
  const error = int(3);
  const lines: ErrandBillLine[] = [];
  for (let i = 1; i <= nights + (error === 0 ? 1 : 0); i++) lines.push(nightLine(i));
  for (const h of hadInOrder) lines.push({ id: `mb_${h.id}`, item: w(`迷你吧：${h.hanzi}`, `mínǐbā: ${h.pinyin}`, `Minibar: ${h.english}`), amount: h.price ?? 0 });
  let wrong = `night${nights + 1}`;
  if (error === 1) {
    const extra = pool[int(pool.length)] ?? bar[0];
    lines.push({ id: `mb_${extra.id}`, item: w(`迷你吧：${extra.hanzi}`, `mínǐbā: ${extra.pinyin}`, `Minibar: ${extra.english}`), amount: extra.price ?? 0 });
    wrong = `mb_${extra.id}`;
  } else if (error === 2) {
    lines.push({ id: 'breakfast', item: w('早餐两份', 'zǎocān liǎng fèn', 'Breakfast ×2'), amount: BREAKFAST_PRICE * 2 });
    wrong = 'breakfast';
  }
  bill = { lines, add: '', remove: 'remove' };
  const total = lines.filter((l) => l.id !== wrong).reduce((t, l) => t + l.amount, 0);
  fields.push(roomnoField('b'));
  fields.push(field('remove', 'b', 'multi', wrong, [wrong], lines.map((l) => ({ ...opt(l.id, l.item), price: l.amount }))));
  fields.push(field('total', 'a', 'digits', String(total)));
  card.push(line('🌙', 'remove', `我住了${nw.hanzi}。`, `Wǒ zhù le ${nw.pinyin}.`, `You stayed ${nw.english}.`));
  card.push(line('🥤', 'remove', `迷你吧我只用了${hadWords.hanzi}。`, `Mínǐbā wǒ zhǐ yòng le ${hadWords.pinyin}.`, `From the minibar you only had ${hadWords.english}.`));
  card.push(line('🍳', 'remove', '我没在酒店吃早餐。', 'Wǒ méi zài jiǔdiàn chī zǎocān.', 'You didn’t have breakfast at the hotel.'));
  card.push(line('❗', 'remove', '能给我看一下账单吗？这个不对。', 'Néng gěi wǒ kàn yíxià zhàngdān ma? Zhège bú duì.', 'Ask them to go through the bill with you — if something is wrong, say so.'));
  card.push(line('💴', 'total', '改了以后一共多少钱？', 'Gǎi le yǐhòu yígòng duōshao qián?', 'Find out the right total.'));
  console.push({ title: w('账单', 'zhàngdān', 'The bill'), lines: [
    line('🧾', 'remove', '把账单念给客人听；客人说不对的，就从账单上去掉', 'bǎ zhàngdān niàn gěi kèrén tīng; kèrén shuō bú duì de, jiù cóng zhàngdān shang qùdiào', 'Read the bill to the guest; take off anything they say is wrong'),
    line('💰', '', `押金${dw.hanzi}：退回原来的卡`, `yājīn ${dw.pinyin}: tuì huí yuánlái de kǎ`, `Deposit ${dw.english}: back to their card`),
  ] });
  return { fields, card, console, map: null, bill };
}

// ------------------------------------------------------------------ the forms

/** The field `id` of the deal (null = none). */
export const errandField = (deal: ErrandDeal, id: string): ErrandField | null => deal.fields.find((f) => f.id === id) ?? null;

/**
 * The canonical form value for `raw` in field `f` (what the room stores), '' to clear, or null when it isn't
 * a value this field can take: an option id; a comma list of option ids (kept in option order, each once);
 * typed text (cut to ERRAND_MAX_TEXT).
 */
export function errandSetValue(f: ErrandField, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === '') return '';
  switch (f.type) {
    case 'choice':
      return f.options.some((o) => o.id === raw) ? raw : null;
    case 'multi': {
      const ids = raw.split(',');
      if (ids.some((id) => !f.options.some((o) => o.id === id))) return null;
      return f.options.map((o) => o.id).filter((id) => ids.includes(id)).join(',');
    }
    default:
      return raw.slice(0, ERRAND_MAX_TEXT);
  }
}

/** Only the digits of typed text. */
export const errandDigits = (v: string) => v.split('').filter((c) => c >= '0' && c <= '9').join('');
/** A typed number plate as compared: upper case, letters and digits only (the province character and ·, spaces dropped). */
export const errandPlate = (v: string) => v.toUpperCase().split('').filter((c) => (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')).join('');

/** A form value as compared with the answers. */
export function errandNorm(f: ErrandField, v: string): string {
  switch (f.type) {
    case 'digits':
      return errandDigits(v);
    case 'plate':
      return errandPlate(v);
    case 'surname':
      return normSurname(v);
    default:
      return v;
  }
}

/** How a value reads on the check / the forms ("北门", "矿泉水、可乐", "1208", "AD7352"); '—' when empty. */
export function errandValueText(f: ErrandField, value: string): string {
  if (value === '') return '—';
  switch (f.type) {
    case 'choice':
      return f.options.find((o) => o.id === value)?.hanzi ?? value;
    case 'multi':
      return value.split(',').map((id) => f.options.find((o) => o.id === id)?.hanzi ?? id).join('、');
    default:
      return errandNorm(f, value) || '—';
  }
}

/** One field of the check. */
export interface ErrandFieldCheck {
  field: string;
  by: ActivityRole;
  verdict: ErrandVerdict;
  /** The right answer ("北门", "1208"). */
  asked: string;
  /** What the form says ('—' when empty). */
  got: string;
}

const formGet = (form: Record<string, string> | undefined, id: string) => (form && Object.prototype.hasOwnProperty.call(form, id) && typeof form[id] === 'string' ? form[id] : '');

/** Score both forms against the deal, field by field (the deal's order): empty → missing; not an answer → wrong. */
export function errandChecks(deal: ErrandDeal, form: Record<string, string> | undefined): ErrandFieldCheck[] {
  return deal.fields.map((f) => {
    const value = formGet(form, f.id);
    const n = errandNorm(f, value);
    const verdict: ErrandVerdict = n === '' ? 'missing' : f.ok.includes(n) ? 'right' : 'wrong';
    return { field: f.id, by: f.by, verdict, asked: errandValueText(f, f.want), got: errandValueText(f, value) };
  });
}

/** One line per field for the result: "车牌号 ✓ AD7352" / "上车点 ✗ 北门 — should be 东门". */
export function errandDetail(deal: ErrandDeal, checks: readonly ErrandFieldCheck[]): string[] {
  return checks.map((c) => {
    const label = errandField(deal, c.field)?.label.hanzi ?? c.field;
    if (c.verdict === 'right') return `${label} ✓ ${c.got}`;
    if (c.verdict === 'missing') return `${label} ✗ not filled in — ${c.asked}`;
    return `${label} ✗ ${c.got} — should be ${c.asked}`;
  });
}

/** hotel: the bill's total as the console's form now has it (lines not removed + the minibar ticked). 0 without a bill. */
export function errandTotal(deal: ErrandDeal, form: Record<string, string> | undefined): number {
  const b = deal.bill;
  if (!b) return 0;
  const removed = b.remove ? formGet(form, b.remove).split(',') : [];
  let t = 0;
  for (const l of b.lines) if (!removed.includes(l.id)) t += l.amount;
  if (b.add) {
    const f = errandField(deal, b.add);
    const added = formGet(form, b.add).split(',');
    for (const o of f?.options ?? []) if (added.includes(o.id)) t += o.price ?? 0;
  }
  return t;
}

/** How full one side's form is (the other side's "3 / 4 filled in"). */
export function errandFilled(deal: ErrandDeal, form: Record<string, string> | undefined, by: ActivityRole): { filled: number; total: number } {
  const fields = deal.fields.filter((f) => f.by === by);
  return { filled: fields.filter((f) => formGet(form, f.id) !== '').length, total: fields.length };
}

/** Fields right / checked over the session's checked tasks (skipped ones don't count). */
export function errandTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
  }
  return { right, total };
}

/** The `errand` block of the summary (the review page, the homework agent). */
export function errandSummary(s: Pick<ActivitySession, 'results'> & { spec: ErrandSpec }): NonNullable<ActivitySummary['errand']> {
  const t = errandTally(s.results);
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped) continue;
    for (const l of r.detail ?? []) {
      const i = l.indexOf(' ✗');
      if (i > 0 && !missed.includes(l.slice(0, i))) missed.push(l.slice(0, i));
    }
  }
  return {
    venue: s.spec.venue,
    tasks: s.results.filter((r) => !r.skipped && typeof r.items_total === 'number').length,
    fields_right: t.right,
    fields_total: t.total,
    missed,
  };
}

/**
 * The errand actions (after the engine's shared controls and `mayAct`): `errand_set` — a field of this
 * task, on the ACTOR's form (a solo player holds both), a value the field can take, a change — and
 * `reveal` (Done), which checks both forms and shows the check to both.
 */
export function stepErrand(s: ActivitySession, spec: ErrandSpec, action: ActivityAction, actor: string): ActivitySession | null {
  const d = s.data;
  const form = d.form ?? {};
  switch (action.type) {
    case 'errand_set': {
      if (s.phase !== 'play' || typeof action.field !== 'string' || action.field.length > ERRAND_MAX_ID) return null;
      const deal = errandDeal(spec, s.session_id, s.round, d.deal ?? 0);
      const f = errandField(deal, action.field);
      if (!f || s.roles[f.by] !== actor) return null;
      const v = errandSetValue(f, action.value);
      if (v === null) return null;
      const has = Object.prototype.hasOwnProperty.call(form, f.id);
      if (v === '' ? !has : has && form[f.id] === v) return null;
      const next: Record<string, string> = {};
      for (const [k, x] of Object.entries(form)) if (k !== f.id) next[k] = x;
      if (v !== '') next[f.id] = v;
      return { ...s, data: { ...d, form: next } };
    }
    case 'reveal': {
      if (s.phase !== 'play') return null;
      const deal = errandDeal(spec, s.session_id, s.round, d.deal ?? 0);
      const checks = errandChecks(deal, form);
      const right = checks.filter((c) => c.verdict === 'right').length;
      const result: ActivityRoundResult = {
        round: s.round,
        correct: right === checks.length,
        answer: `${right}/${checks.length}`,
        detail: errandDetail(deal, checks),
        by: actor,
        items_right: right,
        items_total: checks.length,
      };
      return {
        ...s,
        phase: 'reveal',
        data: { ...d, wrong: checks.filter((c) => c.verdict !== 'right').map((c) => c.field) },
        results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
      };
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ validation

/** Problems with an errand spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateErrandSpec(spec: ErrandSpec): string[] {
  const p: string[] = [];
  const modes = ERRAND_MODES[spec.venue];
  if (!modes) p.push(`unknown venue ${spec.venue}`);
  if (!spec.business?.hanzi) p.push('needs a business name');
  if (!spec.card_title?.english || !spec.console_title?.hanzi) p.push('needs a card title and a console title');
  if (!spec.badges?.a || !spec.badges?.b) p.push('needs both role badges');
  if (spec.tasks.length === 0) p.push('needs tasks');
  spec.tasks.forEach((t, i) => {
    if (!t.title || !t.title_zh) p.push(`task ${i + 1}: needs a title`);
    if (modes && !modes.includes(t.mode)) p.push(`task ${i + 1}: unknown mode ${t.mode}`);
  });
  if (spec.staff_phrases.length === 0 || spec.caller_phrases.length === 0) p.push('needs phrases for both sides');
  const ids = (xs: { id: string }[] | undefined, what: string, min: number) => {
    const list = xs ?? [];
    if (list.length < min) p.push(`needs at least ${min} ${what}`);
    if (new Set(list.map((x) => x.id)).size !== list.length || list.some((x) => !x.id || x.id.includes(','))) p.push(`${what}: ids empty, with a comma or repeated`);
  };
  if (spec.venue === 'didi') {
    ids(spec.pickups, 'pick-up places', 1);
    for (const pl of spec.pickups ?? []) {
      ids(pl.spots, `spots of ${pl.id}`, 3);
      if (pl.spots.filter((s) => s.stop).length < 2) p.push(`${pl.id}: needs two spots a car may stop at`);
      if (!pl.spots.some((s) => !s.stop)) p.push(`${pl.id}: needs a spot a car may not stop at`);
      for (const s of pl.spots) {
        if (!(s.x >= 0 && s.x <= 100 && s.y >= 0 && s.y <= 100)) p.push(`${pl.id}.${s.id}: off the map`);
        if (!s.stop && !s.why?.hanzi) p.push(`${pl.id}.${s.id}: says why a car can’t stop`);
      }
    }
    ids(spec.destinations, 'destinations', 2);
    ids(spec.colours, 'colours', 2);
    ids(spec.cars, 'cars', 1);
    ids(spec.provinces, 'provinces', 1);
  }
  if (spec.venue === 'hotel') {
    ids(spec.room_types, 'room types', 2);
    ids(spec.requests, 'requests', 3);
    ids(spec.minibar, 'minibar items', 4);
    ids(spec.problems, 'problems', 2);
    if (!(spec.requests ?? []).some((r) => r.id === 'late')) p.push('requests: needs late (late check-out)');
    for (const r of spec.room_types ?? []) if (!(typeof r.price === 'number' && r.price > 0)) p.push(`room ${r.id}: needs a price`);
    for (const m of spec.minibar ?? []) if (!(typeof m.price === 'number' && m.price > 0)) p.push(`minibar ${m.id}: needs a price`);
  }
  return p;
}
