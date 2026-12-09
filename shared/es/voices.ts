/**
 * The Spanish app's voices (docs/SPANISH_APP.md "Audio"): Castilian Spanish (es-ES — vosotros,
 * ceceo), spoken by Azure neural voices through the worker's `callProviderTTS`. MiniMax and
 * Google are not used for Spanish: the house MiniMax voice is a Mandarin voice, and Azure's es-ES
 * neural voices are the reference Spain voices.
 */
export interface EsVoice {
  id: string;
  /** Shown to the learner (her UI is Chinese; the name is the voice's own). */
  label: string;
  gender: 'female' | 'male';
}

export const ES_VOICES: readonly EsVoice[] = [
  { id: 'es-ES-ElviraNeural', label: 'Elvira', gender: 'female' },
  { id: 'es-ES-AlvaroNeural', label: 'Álvaro', gender: 'male' },
  { id: 'es-ES-XimenaNeural', label: 'Ximena', gender: 'female' },
];

export const ES_DEFAULT_VOICE = 'es-ES-ElviraNeural';

/** SSML language of every Spanish clip. */
export const ES_TTS_LANG = 'es-ES';

/** The provider's own rate for card clips: natural, a little slower for an A2 learner. */
export const ES_TTS_RATE = 0.9;

/** A voice id the app may store for an account; anything else → null (= the default). */
export function parseEsVoice(value: unknown): string | null {
  return typeof value === 'string' && ES_VOICES.some((v) => v.id === value) ? value : null;
}

/** The voice an account's clips are made with. */
export function esVoiceFor(stored: string | null | undefined): string {
  return parseEsVoice(stored) ?? ES_DEFAULT_VOICE;
}

/** The sample line every voice reads for the admin / the learner to choose by (everyday life in Spain). */
export const ES_VOICE_SAMPLE_TEXT = 'Buenos días. Quería pedir cita previa en el centro de salud para esta semana, por favor.';

/**
 * Soniox language hints for an es account's speech: Spanish first, Mandarin because a Chinese
 * speaker switches to it when a word is missing ("quiero pedir 一个 cita").
 */
export const ES_SONIOX_LANGUAGE_HINTS = ['es', 'zh'] as const;
