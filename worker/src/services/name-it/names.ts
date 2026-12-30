/**
 * 🌍 Name It — the names of every thing in six languages (docs/NAME_IT.md "The names"), made ONCE when a game is made
 * public, so nobody who plays ever causes a model call. Claude sees the picture and each thing's English and Chinese and
 * gives, per language, the everyday word, its article, its reading and the other answers to take. Code decides what is
 * good enough (shared/name-it/validate.ts); what isn't gets one more try with the reasons, then the thing is left out.
 * Chinese is the hunt's own name (already checked, and shown to the maker); romaji and Korean romanisation are ours.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { HuntObject } from '@shared/picture-hunt';
import { NAME_IT_LANGUAGES, type NameItLang, type NameItName, type NameItNames } from '@shared/name-it';
import { cleanName, settleAccepts, wordProblem, type RawName } from '@shared/name-it/validate';
import { applyYiBuToneChanges } from '@shared/pinyin/toneChange';
import { appPinyin } from '../answer-check';
import { checkAuthoredPinyin, type PinyinReadingSources } from '../pinyin-check';
import { SONNET_MODEL } from '../models';
import { structuredCall } from '../structured-call';

/** Things per call: small enough that an answer is never cut off, and the calls run side by side. */
export const NAMES_PER_CALL = 8;
const CLAUDE_IMAGE_MAX_BYTES = 3_700_000;

type ModelLang = Exclude<NameItLang, 'zh'>;
const MODEL_LANGS: readonly ModelLang[] = ['ja', 'es', 'de', 'fr', 'ko'];

export interface NameDeps {
  apiKey: string;
  claude?: Pick<Anthropic, 'messages'>;
  sleep?: (ms: number) => Promise<void>;
  pinyin?: PinyinReadingSources;
}

type RawItem = Partial<Record<ModelLang, RawName>> & { zh?: RawName };

const accept = { type: 'array', items: { type: 'string' } } as const;
const latin = (articles: string) => ({
  type: 'object',
  properties: { word: { type: 'string', description: 'Singular, without the article' }, article: { type: 'string', description: articles }, plural: { type: 'string', description: 'Without the article' }, accept },
  required: ['word', 'article', 'accept'],
});

const TOOL = {
  name: 'name_things',
  description: 'The name of each numbered thing in every language.',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            n: { type: 'integer' },
            ja: { type: 'object', properties: { word: { type: 'string' }, kana: { type: 'string', description: 'The whole word in kana' }, accept }, required: ['word', 'kana', 'accept'] },
            es: latin('el / la / los / las'),
            de: latin('der / die / das'),
            fr: latin("le / la / l' / les"),
            ko: { type: 'object', properties: { word: { type: 'string', description: 'Hangul' }, accept }, required: ['word', 'accept'] },
            zh: { type: 'object', properties: { accept }, required: ['accept'] },
          },
          required: ['n', 'ja', 'es', 'de', 'fr', 'ko', 'zh'],
        },
      },
    },
    required: ['items'],
  },
};

const SYSTEM = `You write the answer key of a picture game. Friends who learn different languages look at the same picture and type what they can see, each in their own language. You get the picture and a numbered list of things in it (English, Chinese, where it is). Give EVERY number its name in Japanese, Spanish, German, French and Korean, and the other answers to accept in all of them and in Chinese.

word: the everyday word a native speaker would say on seeing THIS thing in THIS picture. The plain word a beginner would try (tree, not the species; bag, not "muesli pouch"), not a catalogue term, a brand or a description. The sky, the sea, a wall, the ground are things here like any other. One plain word or fixed phrase: no slashes, brackets, commas or notes.
- Japanese: as it is normally written (冷蔵庫, コップ, いす or 椅子), with its whole reading in kana.
- Spanish, German, French: singular, the article given separately. Only a thing that is always plural (las tijeras, les ciseaux) is plural. The article is the definite one that is really said with the word (el agua, l'horloge). German nouns with a capital. Spanish: the word most widely understood; the other countries' words go in accept.
- Korean: hangul, the everyday word (loanwords as people write them).

accept: what else a fair player might type for this same thing and be right: common synonyms, regional words, the more general word (cup for teacup), the more exact one (palm tree for tree), the usual short form, a common other spelling. Each entry one plain word, no article. Up to 6, most likely first; an empty list is fine. Never a word for a different thing, and never the name of another thing on the list.
- Japanese: give an alternative that has kanji twice, once in kanji and once in kana.
- Chinese: characters only; include the traditional form of the given Chinese name when it differs.

If two numbers are the same kind of thing in a language, give them the same word there. Answer with the name_things tool.`;

const where = (o: HuntObject) => {
  const b = o.regions[0].box;
  const at = (v: number, names: [string, string, string]) => (v < 0.34 ? names[0] : v > 0.66 ? names[2] : names[1]);
  return `${at(b.y + b.h / 2, ['top', 'middle', 'bottom'])} ${at(b.x + b.w / 2, ['left', 'centre', 'right'])}`;
};

export function buildNamesPrompt(objects: readonly HuntObject[], notes: ReadonlyMap<string, string[]> = new Map()): string {
  const list = objects.map((o, i) => {
    const fix = notes.get(o.id);
    return `${i + 1}. ${o.english} · ${o.hanzi} · ${where(o)}${fix?.length ? `\n   Fix from last time: ${fix.join('; ')}` : ''}`;
  });
  return `The things in the picture:\n${list.join('\n')}`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function ask(objects: readonly HuntObject[], image: { bytes: Uint8Array; mime: string }, notes: ReadonlyMap<string, string[]>, deps: NameDeps): Promise<Map<string, RawItem>> {
  const user: Anthropic.ContentBlockParam[] = [];
  if (image.bytes.length <= CLAUDE_IMAGE_MAX_BYTES) user.push({ type: 'image', source: { type: 'base64', media_type: image.mime as 'image/jpeg', data: toBase64(image.bytes) } });
  user.push({ type: 'text', text: buildNamesPrompt(objects, notes) });
  return structuredCall({
    apiKey: deps.apiKey,
    model: SONNET_MODEL,
    system: SYSTEM,
    user,
    tool: TOOL as unknown as { name: string; description: string; input_schema: Anthropic.Tool.InputSchema },
    maxTokens: 6_000,
    timeoutMs: 90_000,
    // Three attempts of its own are enough: with a repair round it still ends before the game counts as stuck (NAME_IT_STALE_SECONDS).
    maxRetries: 0,
    client: deps.claude,
    sleep: deps.sleep,
    validate: (input) => {
      const items = (input as { items?: unknown } | null)?.items;
      if (!Array.isArray(items) || !items.length) throw new Error('no items in the answer');
      const out = new Map<string, RawItem>();
      for (const it of items) {
        const n = Number((it as { n?: unknown } | null)?.n);
        const o = Number.isInteger(n) ? objects[n - 1] : undefined;
        if (o && !out.has(o.id)) out.set(o.id, it as RawItem);
      }
      return out;
    },
  });
}

/** Chinese: the hunt's own name and alternatives, the model's extras checked, and the pinyin of each accepted word. */
export async function chineseName(o: HuntObject, extra: unknown, sources: PinyinReadingSources = {}): Promise<NameItName | null> {
  if (wordProblem('zh', o.hanzi)) return null;
  const pinyin = applyYiBuToneChanges(o.hanzi, (await checkAuthoredPinyin(o.hanzi, o.pinyin, sources)).pinyin);
  const words: string[] = [];
  for (const raw of [...o.alternatives, ...(Array.isArray(extra) ? extra : [])]) {
    const w = typeof raw === 'string' ? raw.normalize('NFC').trim() : '';
    if (w !== o.hanzi && !wordProblem('zh', w) && !words.includes(w)) words.push(w);
    if (words.length >= 10) break;
  }
  const readings = words.map((w) => appPinyin(w).toLowerCase()).filter((p) => p && p.replace(/\s/g, '') !== pinyin.replace(/\s/g, '').toLowerCase());
  return { word: o.hanzi, reading: pinyin, accept: [...words, ...new Set(readings)] };
}

/** One thing's six names, or what is wrong per language. */
async function assemble(o: HuntObject, raw: RawItem | undefined, sources?: PinyinReadingSources): Promise<{ names: Partial<NameItNames>; problems: string[] }> {
  const names: Partial<NameItNames> = {};
  const problems: string[] = [];
  for (const lang of MODEL_LANGS) {
    const r = cleanName(lang, raw?.[lang]);
    if ('name' in r) names[lang] = r.name;
    else problems.push(`${NAME_IT_LANGUAGES[lang].en}: ${r.problem}`);
  }
  const zh = await chineseName(o, raw?.zh?.accept, sources);
  if (zh) names.zh = zh;
  return { names, problems };
}

const isWhole = (n: Partial<NameItNames>): n is NameItNames => MODEL_LANGS.every((l) => n[l]) && !!n.zh;

/** One batch: asked, checked, the bad ones asked once more, still bad = not in the answer. Throws when no answer came. */
export async function nameBatch(objects: readonly HuntObject[], image: { bytes: Uint8Array; mime: string }, deps: NameDeps): Promise<Record<string, NameItNames>> {
  const first = await ask(objects, image, new Map(), deps);
  const got = new Map<string, Partial<NameItNames>>();
  const notes = new Map<string, string[]>();
  for (const o of objects) {
    const { names, problems } = await assemble(o, first.get(o.id), deps.pinyin);
    got.set(o.id, names);
    if (problems.length) notes.set(o.id, problems);
  }
  if (notes.size) {
    const broken = objects.filter((o) => notes.has(o.id));
    try {
      const second = await ask(broken, image, notes, deps);
      for (const o of broken) {
        const { names } = await assemble(o, second.get(o.id), deps.pinyin);
        // What was right the first time stays; only what was missing is filled in.
        got.set(o.id, { ...names, ...got.get(o.id) });
      }
    } catch (err) {
      console.warn('[name-it] the second try failed, leaving those things out:', err instanceof Error ? err.message : err);
    }
  }
  const out: Record<string, NameItNames> = {};
  for (const [id, names] of got) if (isWhole(names)) out[id] = names;
  return out;
}

/**
 * Names for all these things. Batches run side by side; `onDone` gets what is ready so far even when another batch
 * failed (it is then thrown), so trying again never pays twice.
 */
export async function nameThings(objects: readonly HuntObject[], image: { bytes: Uint8Array; mime: string }, deps: NameDeps, onDone: (names: Record<string, NameItNames>) => Promise<void>): Promise<Record<string, NameItNames>> {
  const batches: HuntObject[][] = [];
  const per = Math.max(1, Math.ceil(objects.length / Math.max(1, Math.ceil(objects.length / NAMES_PER_CALL))));
  for (let i = 0; i < objects.length; i += per) batches.push(objects.slice(i, i + per));
  const results = await Promise.allSettled(batches.map((b) => nameBatch(b, image, deps)));
  const names: Record<string, NameItNames> = {};
  for (const r of results) if (r.status === 'fulfilled') Object.assign(names, r.value);
  if (Object.keys(names).length) await onDone(names);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
  return names;
}

/** The names as they go into the game: no accepted word that is another thing's own name. */
export function settledNames(objects: readonly HuntObject[], names: Readonly<Record<string, NameItNames>>): Array<{ object: HuntObject; names: NameItNames }> {
  const kept = objects.filter((o) => names[o.id]);
  const settled = settleAccepts(kept.map((o) => names[o.id]));
  return kept.map((object, i) => ({ object, names: settled[i] }));
}
