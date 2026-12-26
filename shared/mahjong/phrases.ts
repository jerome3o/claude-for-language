/**
 * 🀄 Things to say at the table (docs/MAHJONG.md "Things to say"): the phrase strip under the table suggests what a
 * player would say right now (轮到我了, 碰！, 打五条 …) — he says it out loud to his tutor; nothing is sent — and the
 * announcements are the bubbles a seat "says" when it discards or claims (王老师: 五条！). Pinyin follows the card
 * standard (tone marks, 一 / 不 changes written; phrases.test.ts). Lab port: core/…/mahjong/MahjongPhrases.kt
 * (parity-tested).
 */
import { tileName, type Suit, type Tile } from './tiles';
import type { MahjongTableEvent } from './table';
import type { MahjongView } from './view';

export interface MahjongPhrase {
  /** A stable id (analytics, tests). Dynamic phrases: `discard` (打 + the tile), `void_m` … */
  id: string;
  zh: string;
  pinyin: string;
  en: string;
}

function p(id: string, zh: string, pinyin: string, en: string): MahjongPhrase {
  return { id, zh, pinyin, en };
}

/** The fixed phrases. */
export const MAHJONG_PHRASES = {
  my_turn: p('my_turn', '轮到我了', 'lún dào wǒ le', 'My turn'),
  i_draw: p('i_draw', '我摸牌', 'wǒ mō pái', 'I draw a tile'),
  let_me_think: p('let_me_think', '让我想想', 'ràng wǒ xiǎngxiang', 'Let me think'),
  your_turn: p('your_turn', '轮到你了', 'lún dào nǐ le', 'Your turn'),
  youre_up: p('youre_up', '该你了', 'gāi nǐ le', 'You’re up'),
  hurry: p('hurry', '快点儿！', 'kuài diǎnr!', 'Hurry up!'),
  pung: p('pung', '碰！', 'pèng!', 'Pung! (three the same)'),
  chow: p('chow', '吃！', 'chī!', 'Chow! (a run)'),
  kong: p('kong', '杠！', 'gàng!', 'Kong! (four the same)'),
  hu: p('hu', '胡了！', 'hú le!', 'I win!'),
  zimo: p('zimo', '自摸！', 'zìmō!', 'Self-drawn win!'),
  pass: p('pass', '过', 'guò', 'Pass'),
  ready: p('ready', '我听牌了', 'wǒ tīng pái le', 'I’m one tile from winning'),
  nice_tile: p('nice_tile', '好牌！', 'hǎo pái!', 'Nice tile!'),
  congrats: p('congrats', '恭喜！', 'gōngxǐ!', 'Congratulations!'),
  lucky: p('lucky', '你运气真好', 'nǐ yùnqi zhēn hǎo', 'You’re so lucky'),
  again: p('again', '再来一局', 'zài lái yì jú', 'Another hand'),
  how_many_fan: p('how_many_fan', '几番？', 'jǐ fān?', 'How many fan?'),
  you_deal: p('you_deal', '你坐庄', 'nǐ zuò zhuāng', 'You’re the dealer'),
  i_deal: p('i_deal', '我坐庄', 'wǒ zuò zhuāng', 'I’m the dealer'),
  roll_dice: p('roll_dice', '掷骰子', 'zhì shǎizi', 'Roll the dice'),
  no_winner: p('no_winner', '流局了', 'liújú le', 'Nobody won'),
  i_won: p('i_won', '我赢了！', 'wǒ yíng le!', 'I won!'),
  want_it: p('want_it', '你要吗？', 'nǐ yào ma?', 'Do you want it?'),
  so_close: p('so_close', '差一点儿', 'chà yìdiǎnr', 'So close'),
  flower: p('flower', '补花', 'bǔ huā', 'A flower — draw again'),
  who_pays: p('who_pays', '谁给钱？', 'shéi gěi qián?', 'Who pays?'),
  how_much: p('how_much', '多少钱？', 'duōshao qián?', 'How much is it?'),
} as const satisfies Record<string, MahjongPhrase>;

export type MahjongPhraseId = keyof typeof MAHJONG_PHRASES;

const SUIT_ZH: Record<Suit, [string, string]> = { m: ['万', 'wàn'], p: ['筒', 'tǒng'], s: ['条', 'tiáo'] };

/** 打五条 dǎ wǔ tiáo — "I throw the five of bamboo". */
export function discardPhrase(tile: Tile): MahjongPhrase {
  const n = tileName(tile);
  return p('discard', `打${n.zh}`, `dǎ ${n.pinyin}`, `I throw ${n.en}`);
}

/** 我缺条 wǒ quē tiáo — the suit I drop (缺一门). */
export function voidPhrase(suit: Suit): MahjongPhrase {
  const [zh, py] = SUIT_ZH[suit];
  return p(`void_${suit}`, `我缺${zh}`, `wǒ quē ${py}`, `I’m dropping ${suit === 'm' ? 'characters' : suit === 'p' ? 'dots' : 'bamboo'}`);
}

const P = MAHJONG_PHRASES;

/**
 * What to say now, for the hand at `seat` (one of mine): a few phrases, most useful first. `selected`: the tile
 * I'm about to throw (打 + its name). Only what my own view shows decides — never anything about another hand.
 */
export function suggestedPhrases(v: MahjongView, seat: number, selected: Tile | null = null): MahjongPhrase[] {
  const out: MahjongPhrase[] = [];
  const add = (x: MahjongPhrase) => {
    if (!out.some((o) => o.id === x.id && o.zh === x.zh)) out.push(x);
  };
  const mine = v.me.includes(seat);
  if (v.phase === 'over') {
    const r = v.result;
    const wins = r?.wins ?? [];
    const worth = () => {
      if (v.rules.scoring !== 'money') return add(P.how_many_fan);
      add(P.who_pays);
      add(P.how_much);
    };
    if (wins.length === 0) {
      add(P.no_winner);
    } else if (wins.some((w) => v.me.includes(w.seat))) {
      add(P.i_won);
      worth();
    } else {
      add(P.congrats);
      add(P.lucky);
      worth();
      add(P.so_close);
    }
    add(P.again);
    return out;
  }
  const claim = v.claim?.mine.find((m) => m.seat === seat && !m.response);
  if (v.phase === 'claim' && claim) {
    if (claim.option.win) add(P.hu);
    if (claim.option.kong) add(P.kong);
    if (claim.option.pung) add(P.pung);
    if (claim.option.chows.length > 0) add(P.chow);
    add(P.pass);
    add(P.let_me_think);
    return out;
  }
  if (v.phase === 'void' && mine && v.seat[seat]?.void_suit === null) {
    for (const s of ['m', 'p', 's'] as Suit[]) add(voidPhrase(s));
    return out;
  }
  const isDeal = v.last?.type === 'deal';
  if (isDeal) {
    add(P.roll_dice);
    add(v.me.includes(v.dealer) ? P.i_deal : P.you_deal);
  }
  const t = v.turn_options && v.turn_options.seat === seat ? v.turn_options : null;
  if (v.phase === 'play' && t) {
    if (t.win) add(P.zimo);
    if (selected && t.discards.includes(selected)) add(discardPhrase(selected));
    if (t.kongs.length > 0) add(P.kong);
    if (selected && t.ready_discards.includes(selected)) add(P.ready);
    add(P.my_turn);
    add(P.i_draw);
    add(P.let_me_think);
    return out;
  }
  if (v.phase === 'play' && !v.me.includes(v.turn)) {
    add(P.your_turn);
    add(P.youre_up);
    add(P.hurry);
    if (v.last?.type === 'discard' || v.last?.type === 'ready') add(P.nice_tile);
  }
  if (v.phase === 'claim' && v.claim) {
    if (v.me.includes(v.claim.from)) add(P.want_it);
    else add(P.nice_tile);
  }
  if (v.seat[seat]?.ready) add(P.ready);
  if (out.length === 0) add(v.me.includes(v.turn) ? P.let_me_think : P.your_turn);
  return out;
}

/** What a seat "says" for an event (the speech bubble, and the clip read aloud), or null for none (a draw). */
export interface MahjongAnnouncement {
  seat: number;
  zh: string;
  pinyin: string;
  en: string;
  /** The text read aloud (a stored practice clip). */
  say: string;
}

export function announcement(e: MahjongTableEvent): MahjongAnnouncement | null {
  const a = (zh: string, pinyin: string, en: string, say: string = zh): MahjongAnnouncement => ({ seat: e.seat, zh, pinyin, en, say });
  switch (e.type) {
    case 'discard': {
      if (!e.tile) return null;
      const n = tileName(e.tile);
      if (e.ready) return a(`听！${n.zh}`, `tīng! ${n.pinyin}`, `Ready! ${n.en}`, `听！${n.zh}`);
      return a(`${n.zh}！`, `${n.pinyin}!`, n.en, n.zh);
    }
    case 'chow': return a('吃！', 'chī!', 'Chow!');
    case 'pung': return a('碰！', 'pèng!', 'Pung!');
    case 'kong': return e.concealed ? a('暗杠！', 'àn gàng!', 'A hidden kong!') : a('杠！', 'gàng!', 'Kong!');
    case 'flower': return a('补花', 'bǔ huā', 'A flower — draw again');
    case 'ready': return a('听！', 'tīng!', 'Ready!');
    case 'win': return e.self_draw ? a('自摸！', 'zìmō!', 'Self-drawn win!') : a('胡了！', 'hú le!', 'I win!');
    case 'draw_game': return a('流局', 'liújú', 'Nobody won');
    default: return null;
  }
}

/** Every text the table may read aloud — the clips kept on the device so announcements work offline. */
export function mahjongSpokenTexts(tiles: readonly Tile[]): string[] {
  const out = new Set<string>();
  for (const x of Object.values(MAHJONG_PHRASES)) out.add(x.zh);
  for (const x of ['吃！', '碰！', '杠！', '暗杠！', '补花', '听！', '自摸！', '胡了！', '流局']) out.add(x);
  for (const t of tiles) {
    out.add(tileName(t).zh);
    out.add(discardPhrase(t).zh);
    out.add(`听！${tileName(t).zh}`);
  }
  for (const s of ['m', 'p', 's'] as Suit[]) out.add(voidPhrase(s).zh);
  return [...out];
}
