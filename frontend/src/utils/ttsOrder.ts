/**
 * The provider order lists on /admin/audio (stored clips, live playback):
 * pure moves so the page and its tests agree.
 */
import { TTS_PROVIDERS, type TtsConfig, type TtsPoolVoice, type TtsProviderId } from '@shared/tts';

/**
 * Put a voice in the pool or take it out (the voice pool on /admin/audio, docs/AUDIO.md "Voice pool").
 * The house voice can't be taken out; the pool keeps the catalogue's order; a voice keeps its speed factor.
 */
export function togglePoolVoice(
  pool: readonly TtsPoolVoice[],
  id: string,
  on: boolean,
  house: string,
  catalogueOrder: readonly string[],
): TtsPoolVoice[] {
  if (!on && id === house) return [...pool];
  const has = pool.some((v) => v.id === id);
  const next = on ? (has ? [...pool] : [...pool, { id, speed_factor: 1 }]) : pool.filter((v) => v.id !== id);
  if (!next.some((v) => v.id === house)) next.unshift({ id: house, speed_factor: 1 });
  const rank = (vid: string) => (vid === house ? -1 : catalogueOrder.includes(vid) ? catalogueOrder.indexOf(vid) : catalogueOrder.length);
  return next.sort((a, b) => rank(a.id) - rank(b.id));
}

/** Set one pool voice's speed factor (a voice not in the pool is left alone). */
export function setPoolSpeed(pool: readonly TtsPoolVoice[], id: string, factor: number): TtsPoolVoice[] {
  return pool.map((v) => (v.id === id ? { ...v, speed_factor: factor } : v));
}

/** Move `id` one step up (-1) or down (+1); unchanged at the ends or when absent. */
export function moveProvider(order: readonly TtsProviderId[], id: TtsProviderId, dir: -1 | 1): TtsProviderId[] {
  const out = [...order];
  const i = out.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * Include (append at the end) or exclude a provider. Excluding the last one is
 * refused (at least one must remain): the order comes back unchanged.
 */
export function toggleProvider(order: readonly TtsProviderId[], id: TtsProviderId, include: boolean): TtsProviderId[] {
  if (include) return order.includes(id) ? [...order] : [...order, id];
  if (!order.includes(id) || order.length <= 1) return [...order];
  return order.filter((p) => p !== id);
}

/** The rows a list shows: the order first, then the providers left out (in catalogue order). */
export function orderRows(order: readonly TtsProviderId[]): Array<{ id: TtsProviderId; included: boolean; position: number | null }> {
  const rows: Array<{ id: TtsProviderId; included: boolean; position: number | null }> = order.map((id, i) => ({ id, included: true, position: i + 1 }));
  for (const id of TTS_PROVIDERS) if (!order.includes(id)) rows.push({ id, included: false, position: null });
  return rows;
}

/** Deep equality for two configs (key order of the JSON is stable: both come from the same shapes). */
export function sameTtsConfig(a: TtsConfig, b: TtsConfig): boolean {
  return JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));
}

function normalise(c: TtsConfig) {
  return {
    stored_order: c.stored_order,
    live_order: c.live_order,
    upgrade_backup_clips: c.upgrade_backup_clips,
    upgrade_backup_window_days: c.upgrade_backup_window_days ?? null,
    voice_pool: (c.voice_pool ?? []).map((v) => ({ id: v.id, speed_factor: v.speed_factor })),
    // Card speed (Dec 2026) was left out, so changing only it never enabled Save.
    card_speed: c.card_speed ?? null,
    accepted_card_speeds: c.accepted_card_speeds ?? [],
    providers: Object.fromEntries(
      TTS_PROVIDERS.map((id) => {
        const p = c.providers[id];
        return [id, { enabled: p.enabled, max_rpm: p.max_rpm, speed_factor: p.speed_factor, conversation_rate: p.conversation_rate, voices: { default: p.voices.default, female: p.voices.female, male: p.voices.male } }];
      }),
    ),
  };
}
