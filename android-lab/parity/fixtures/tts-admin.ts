/**
 * /admin/audio golden vectors (shared/tts/config.ts + voicePool.ts, frontend/src/utils/ttsOrder.ts):
 *   - `drafts`: seeded edits of the settings page's draft → mergeTtsConfig(DEFAULT, draft).problems (the live
 *     validation that enables Save), providerRate at the card speeds, effectiveVoicePool, sameTtsConfig vs the default;
 *   - `orders`: moveProvider / toggleProvider / orderRows; `pool`: togglePoolVoice / setPoolSpeed;
 *   - `voices`: poolVoiceGender / poolVoiceName; `catalogue`: every list and constant the page shows.
 * NaN (an emptied number field) is written as the string "NaN". Writes tts-admin.json; core TtsAdminParityTest
 * asserts core/admin/TtsSettings.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  AZURE_VOICES,
  DEFAULT_TTS_CONFIG,
  GOOGLE_VOICES,
  MINIMAX_POOL_VOICES,
  MINIMAX_VOICES,
  PROVIDER_RATE_RANGE,
  REMOVED_MINIMAX_VOICES,
  TTS_PROVIDER_NAMES,
  cloneTtsConfig,
  mergeTtsConfig,
  providerRate,
  type TtsConfig,
  type TtsProviderId,
} from '../../../shared/tts/config';
import { effectiveVoicePool, poolVoiceGender, poolVoiceName } from '../../../shared/tts/voicePool';
import { moveProvider, orderRows, sameTtsConfig, setPoolSpeed, togglePoolVoice, toggleProvider } from '../../../frontend/src/utils/ttsOrder';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: tts-admin <out-dir>');
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const PROVIDERS: TtsProviderId[] = ['minimax', 'azure', 'google'];
const enc = (v: unknown): unknown => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : Array.isArray(v) ? v.map(enc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v);

const VOICE_CHOICES: Record<TtsProviderId, string[]> = {
  minimax: [...MINIMAX_VOICES.map((v) => v.id), ...MINIMAX_POOL_VOICES.map((v) => v.id), ...REMOVED_MINIMAX_VOICES.map((v) => v.id), 'Chinese (Mandarin)_Custom_Voice', 'bad/voice!', '', '  presenter_male  ', 'x'],
  azure: [...AZURE_VOICES.map((v) => v.id), 'zh-CN-NewVoiceNeural', 'zh-CN-Yunxi', 'en-US-JennyNeural', 'zh-CN-Foo:DragonHDLatestNeural', 'nope'],
  google: [...GOOGLE_VOICES.map((v) => v.id), 'cmn-CN-Standard-A', 'cmn-cn-Wavenet-A', 'en-GB-Neural2-B', '!!'],
};
const POOL_CHOICES = [...MINIMAX_POOL_VOICES.map((v) => v.id), ...REMOVED_MINIMAX_VOICES.map((v) => v.id), 'presenter_female', 'Chinese (Mandarin)_Cute_Spirit', ''];
const NUMBERS = [Number.NaN, 0, 0.3, 0.5, 0.55, 0.6, 0.75, 0.8, 0.85, 1, 1.05, 1.2, 1.25, 2, 2.5, 1.234, 0.799, 15, 55, 60, 600, 601, -1, 12.5];

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)];
}

function randomOrder(r: () => number): TtsProviderId[] {
  const n = Math.floor(r() * 4); // 0..3
  const out: TtsProviderId[] = [];
  for (let i = 0; i < n; i++) out.push(pick(r, PROVIDERS));
  if (r() < 0.7) return Array.from(new Set(out));
  return out;
}

function randomDraft(seed: number): TtsConfig {
  const r = rng(seed);
  const c = cloneTtsConfig(DEFAULT_TTS_CONFIG);
  const edits = 1 + Math.floor(r() * 6);
  for (let e = 0; e < edits; e++) {
    const what = Math.floor(r() * 12);
    const p = pick(r, PROVIDERS);
    switch (what) {
      case 0: c.stored_order = randomOrder(r); break;
      case 1: c.live_order = randomOrder(r); break;
      case 2: c.upgrade_backup_clips = r() < 0.5; c.upgrade_backup_window_days = pick(r, [null, 1, 3, 7, 60, 61, 0, 2.5]); break;
      case 3: c.providers[p].enabled = r() < 0.5; break;
      case 4: c.providers[p].max_rpm = pick(r, NUMBERS); break;
      case 5: c.providers[p].speed_factor = pick(r, NUMBERS); break;
      case 6: c.providers[p].conversation_rate = pick(r, NUMBERS); break;
      case 7: c.providers[p].voices[pick(r, ['default', 'female', 'male'] as const)] = pick(r, VOICE_CHOICES[p]); break;
      case 8: {
        const n = Math.floor(r() * 5);
        c.voice_pool = Array.from({ length: n }, () => ({ id: pick(r, POOL_CHOICES), speed_factor: pick(r, [0.8, 0.85, 1, 1.15, 1.2, 0.7, 1.3, Number.NaN, 0.999]) }));
        break;
      }
      case 9: c.card_speed = pick(r, NUMBERS); break;
      case 10: c.accepted_card_speeds = Array.from({ length: Math.floor(r() * 6) }, () => pick(r, [0.6, 0.8, 0.45, 2.1, 1, 0.6])); break;
      default: c.providers.minimax.voices.default = pick(r, VOICE_CHOICES.minimax); break;
    }
  }
  return c;
}

const drafts = [];
for (let seed = 1; seed <= 600; seed++) {
  const draft = randomDraft(seed);
  const { problems } = mergeTtsConfig(DEFAULT_TTS_CONFIG, draft);
  drafts.push({
    draft: enc(draft),
    problems,
    rates: PROVIDERS.map((p) => [providerRate(draft.providers[p], 0.6), providerRate(draft.providers[p], 0.8), providerRate(draft.providers[p], 0.9)]),
    pool: effectiveVoicePool(draft),
    same: sameTtsConfig(DEFAULT_TTS_CONFIG, draft),
  });
}

const orders = [];
for (let seed = 1; seed <= 200; seed++) {
  const r = rng(seed * 7);
  const order = Array.from(new Set(randomOrder(r)));
  const id = pick(r, PROVIDERS);
  orders.push({
    order,
    id,
    up: moveProvider(order, id, -1),
    down: moveProvider(order, id, 1),
    include: toggleProvider(order, id, true),
    exclude: toggleProvider(order, id, false),
    rows: orderRows(order),
  });
}

const catalogueOrder = MINIMAX_POOL_VOICES.map((v) => v.id);
const pool = [];
for (let seed = 1; seed <= 200; seed++) {
  const r = rng(seed * 13);
  const house = pick(r, [MINIMAX_POOL_VOICES[0].id, MINIMAX_POOL_VOICES[2].id, 'presenter_male']);
  const start = Array.from(new Set(Array.from({ length: Math.floor(r() * 5) }, () => pick(r, POOL_CHOICES).trim()).filter(Boolean))).map((id) => ({ id, speed_factor: pick(r, [0.8, 1, 1.1]) }));
  const id = pick(r, [...catalogueOrder, 'presenter_male', 'Unknown_Voice']);
  const on = r() < 0.6;
  pool.push({ house, start, id, on, toggled: togglePoolVoice(start, id, on, house, catalogueOrder), speed: setPoolSpeed(start, id, 1.15) });
}

const voiceIds = [...new Set([...MINIMAX_VOICES, ...MINIMAX_POOL_VOICES, ...REMOVED_MINIMAX_VOICES].map((v) => v.id)), 'Chinese (Mandarin)_Lady_Voice', 'Chinese (Mandarin)_Some_Man', 'AuntieX', 'presenter_girl'];
const voices = voiceIds.map((id) => ({ id, gender: poolVoiceGender(id), name: poolVoiceName(id) }));

const catalogue = {
  names: TTS_PROVIDER_NAMES,
  minimax: MINIMAX_VOICES,
  azure: AZURE_VOICES,
  google: GOOGLE_VOICES,
  pool: MINIMAX_POOL_VOICES,
  removed: REMOVED_MINIMAX_VOICES,
  rate_range: PROVIDER_RATE_RANGE,
  defaults: DEFAULT_TTS_CONFIG,
};

writeFileSync(join(OUT, 'tts-admin.json'), JSON.stringify({ drafts, orders, pool, voices, catalogue }));
const withProblems = drafts.filter((d) => d.problems.length).length;
console.log(`tts-admin: ${drafts.length} drafts (${withProblems} with problems), ${orders.length} orders, ${pool.length} pool toggles, ${voices.length} voices`);
