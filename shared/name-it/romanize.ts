/**
 * 🌍 Name It — Japanese kana and Korean hangul in Latin letters, worked out in code (never by the model), so the reading
 * shown and the readings accepted always agree with the word.
 */

// ------------------------------------------------------------------------------------------------ Japanese

const KANA: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};
const SMALL_Y: Record<string, string> = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const SMALL_VOWEL: Record<string, string> = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
const MACRON: Record<string, string> = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };

/** カ → か (the long mark ー stays). */
export function toHiragana(text: string): string {
  return text.normalize('NFKC').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** Only kana (with ー), nothing else. */
export function isKana(text: string): boolean {
  return /^[ぁ-ゖァ-ヺー・\s]+$/.test(text.normalize('NFKC'));
}

/**
 * Kana → romaji. Plain keeps every vowel ("reizouko", ー repeats the vowel: "koohii"), so nothing is lost for
 * comparing; `macrons` is what is shown ("reizōko", "kōhī"). null when there is something that isn't kana.
 */
export function kanaToRomaji(kana: string, macrons = false): string | null {
  const s = toHiragana(kana).replace(/[・\s]/g, '');
  if (!s) return null;
  let out = '';
  let geminate = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === 'っ') {
      geminate = true;
      continue;
    }
    if (c === 'ー') {
      const v = /[aiueo]$/.exec(out);
      if (v) out += macrons ? '\u0304' : v[0];
      continue;
    }
    let r = KANA[c];
    if (!r) return null;
    const next = s[i + 1];
    if (next && SMALL_Y[next] && r.endsWith('i') && r.length > 1) {
      r = /^(sh|ch|j)i$/.test(r) ? r.slice(0, -1) + SMALL_Y[next] : `${r.slice(0, -1)}y${SMALL_Y[next]}`;
      i++;
    } else if (next && SMALL_VOWEL[next]) {
      // ティ ti, ファ fa, シェ she, ウィ wi, ヴァ va, デュ-style leftovers stay as they are.
      const v = SMALL_VOWEL[next];
      r = c === 'う' ? `w${v}` : c === 'い' && v === 'e' ? 'ye' : r.replace(/[aiueo]$/, '') + v;
      i++;
    }
    if (geminate) {
      out += r.startsWith('ch') ? 't' : r[0];
      geminate = false;
    }
    // ん before a vowel or y: "n'" keeps きんえん from reading as "kinen".
    if (/n$/.test(out) && s[i - 1] === 'ん' && /^[aiueoy]/.test(r) && macrons) out += "'";
    out += r;
  }
  if (!macrons) return out;
  return out
    .replace(/([aiueo])\u0304/g, (_m, v: string) => MACRON[v])
    .replace(/ou|oo/g, 'ō')
    .replace(/uu/g, 'ū')
    .replace(/aa/g, 'ā');
}

/**
 * Romaji as people type it → one key: macrons gone, Kunrei / wapuro spellings (si, tu, zya, nn, mb) as Hepburn, and
 * long vowels short ("reizōko", "reizouko", "reizoko" are one). `keepLong` keeps a long vowel long (ou = oo = ō).
 */
export function romajiKey(text: string, keepLong = false): string {
  let s = text.normalize('NFC').toLowerCase();
  s = s.replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu').replace(/[ēê]/g, 'ee').replace(/[ōô]/g, 'ou');
  s = s.replace(/n['’`]/g, 'n').replace(/-/g, '').replace(/[^a-z]/g, '');
  s = s
    .replace(/l/g, 'r')
    .replace(/m(?=[bpm])/g, 'n')
    .replace(/nn(?![aiueoy])/g, 'n')
    .replace(/(^|[^s])sy([auo])/g, '$1sh$2').replace(/ssy([auo])/g, 'ssh$1')
    .replace(/ty([auo])/g, 'ch$1').replace(/cy([auo])/g, 'ch$1')
    .replace(/[zj]y([auo])/g, 'j$1').replace(/dy([auo])/g, 'j$1')
    .replace(/si/g, 'shi').replace(/ti/g, 'chi').replace(/tu/g, 'tsu').replace(/zi/g, 'ji').replace(/di/g, 'ji')
    .replace(/d[zu]u?/g, 'zu')
    .replace(/(^|[^sc])hu/g, '$1fu')
    .replace(/tch/g, 'ch').replace(/ssh/g, 'sh').replace(/cch/g, 'ch').replace(/tts/g, 'ts')
    .replace(/nn/g, 'n')
    .replace(/([kstpgdbzr])\1/g, (_m, c: string) => (keepLong ? c + c : c));
  s = s.replace(/ou/g, 'oo').replace(/ei/g, 'ee');
  return keepLong ? s : s.replace(/([aiueo])\1+/g, '$1');
}

// ------------------------------------------------------------------------------------------------ Korean

const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
/** Final consonant: how it closes a syllable, and what moves to the next one when that starts with a vowel. */
const FINAL: Array<[string, string]> = [
  ['', ''], ['k', 'g'], ['k', 'kk'], ['k', 'ks'], ['n', 'n'], ['n', 'nj'], ['n', 'n'], ['t', 'd'], ['l', 'r'], ['k', 'lg'], ['m', 'lm'], ['l', 'lb'], ['l', 'ls'], ['l', 'lt'],
  ['p', 'lp'], ['l', 'r'], ['m', 'm'], ['p', 'b'], ['p', 'ps'], ['t', 's'], ['t', 'ss'], ['ng', 'ng'], ['t', 'j'], ['t', 'ch'], ['k', 'k'], ['t', 't'], ['p', 'p'], ['', ''],
];
const H_FINAL = 27; // ㅎ
const HAS_H = new Set([6, 15, H_FINAL]); // ㄶ ㅀ ㅎ

export function hasHangul(text: string): boolean {
  return /[가-힣]/.test(text);
}

/**
 * Hangul → Revised Romanisation, with the sound changes it writes (냉장고 naengjanggo, 식물 singmul, 텔레비전 tellebijeon,
 * 같이 gachi, 좋다 jota). Anything that isn't a hangul syllable passes through lower-cased. `plain` = letter by letter,
 * no changes between syllables — the way many people type it.
 */
export function romanizeHangul(text: string, plain = false): string {
  const chars = Array.from(text.normalize('NFC'));
  const syl = chars.map((c) => {
    const n = c.codePointAt(0)! - 0xac00;
    return n >= 0 && n < 11172 ? { i: Math.floor(n / 588), v: Math.floor((n % 588) / 28), f: n % 28 } : null;
  });
  let out = '';
  let start: string | null = null; // the next syllable's initial, already decided by the one before
  for (let k = 0; k < chars.length; k++) {
    const s = syl[k];
    if (!s) {
      out += chars[k].toLowerCase();
      start = null;
      continue;
    }
    out += (start ?? INITIAL[s.i]) + VOWEL[s.v];
    start = null;
    const next = syl[k + 1];
    if (!next || plain) {
      out += FINAL[s.f][0];
      continue;
    }
    if (!s.f) continue;
    const [closed, linked] = FINAL[s.f];
    const ni = INITIAL[next.i];
    if (next.i === 11) {
      // A vowel follows: the final moves over (ㄷ / ㅌ + 이 → ji / chi; ㅎ is silent; ㅇ stays).
      if (s.f === 21) out += 'ng';
      else if (next.v === 20 && s.f === 7) start = 'j';
      else if (next.v === 20 && s.f === 25) start = 'ch';
      else start = linked;
      continue;
    }
    if (HAS_H.has(s.f) && ['g', 'd', 'j'].includes(ni)) {
      out += closed;
      start = ni === 'g' ? 'k' : ni === 'd' ? 't' : 'ch';
      continue;
    }
    const nasal = ni === 'n' || ni === 'm';
    if (closed === 'k' && (nasal || ni === 'r')) out += 'ng';
    else if (closed === 't' && (nasal || ni === 'r')) out += 'n';
    else if (closed === 'p' && (nasal || ni === 'r')) out += 'm';
    else if (closed === 'n' && ni === 'r') out += 'l';
    else out += closed;
    if (ni === 'r') start = closed === 'l' || closed === 'n' ? 'l' : closed ? 'n' : 'r';
    else if (ni === 'n' && closed === 'l') start = 'l';
  }
  return out;
}

/**
 * Romanised Korean as people type it → one key: Revised and McCune-ish spellings, single / double and hard / soft
 * consonants, and the vowels learners mix up (eo / o / u, ae / e, eu / u, oo / u) fall together. A LOOSE key: used only
 * when it points at one thing in the picture (match.ts).
 */
export function koreanLooseKey(text: string): string {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')
    .replace(/oo/g, 'u').replace(/ee/g, 'i')
    .replace(/ui/g, 'i').replace(/eo|eu|uh|u/g, 'o')
    .replace(/yae|yeh|ye/g, 'e').replace(/wae|oe/g, 'we').replace(/ae|eh|ai/g, 'e')
    .replace(/sh/g, 's').replace(/tch|ch|jj|j/g, 'c')
    .replace(/kk|gg|k|g/g, 'k').replace(/tt|dd|d|t/g, 't').replace(/pp|bb|b|p/g, 'p')
    .replace(/l/g, 'r')
    .replace(/(.)\1+/g, '$1');
}
