import { describe, it, expect } from 'vitest';
import {
  esDayNumber,
  esFillerCount,
  esFluency,
  esMonologueTopicFor,
  esPausesFromPcm,
  esPcmFromWav,
  esSpokenWordCount,
  parseStoredEsFluency,
  validateEsMonologueFeedback,
  ES_MONOLOGUE_TOPICS,
} from './monologue';
import { esCardTextProblems } from './standard';
import { countsAsEsMistake, esWeeklyCounts, parseEsErrorTag, ES_ERROR_TAGS, ES_ERROR_TYPES } from './errors';

const RATE = 16_000;

/** 16-bit PCM: segments of [ms, amplitude 0..1] (a 220 Hz tone, or silence at 0). */
function pcm(segments: Array<[number, number]>): Int16Array {
  const total = segments.reduce((n, [ms]) => n + Math.round((RATE * ms) / 1000), 0);
  const out = new Int16Array(total);
  let at = 0;
  for (const [ms, amp] of segments) {
    const n = Math.round((RATE * ms) / 1000);
    for (let i = 0; i < n; i++) out[at + i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * amp * 32767);
    at += n;
  }
  return out;
}

function wav(samples: Int16Array, sampleRate = RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const put = (at: number, s: string) => [...s].forEach((ch, i) => (bytes[at + i] = ch.charCodeAt(0)));
  put(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return bytes;
}

describe('一分钟独白 topics', () => {
  it('rotate one per study day, 换一个 moves on, every prompt is Chinese + Spanish with a unique id', () => {
    const ids = ES_MONOLOGUE_TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of ES_MONOLOGUE_TOPICS) {
      expect(t.zh).toMatch(/[一-鿿]/);
      expect(t.es).not.toMatch(/[一-鿿]/);
      expect(['A2', 'B1']).toContain(t.level);
    }
    expect(esDayNumber('1970-01-02')).toBe(1);
    const today = esMonologueTopicFor('2026-12-09');
    expect(esMonologueTopicFor('2026-12-09')).toBe(today);
    expect(esMonologueTopicFor('2026-12-10')).not.toBe(today);
    expect(esMonologueTopicFor('2026-12-09', 1)).toBe(esMonologueTopicFor('2026-12-10'));
    expect(esMonologueTopicFor('2026-12-09', ES_MONOLOGUE_TOPICS.length)).toBe(today);
    // The rotation the phone uses (MonologueZh.topicFor): day number mod the list.
    expect(today).toBe(ES_MONOLOGUE_TOPICS[esDayNumber('2026-12-09') % ES_MONOLOGUE_TOPICS.length]);
  });
});

describe('fluency (deterministic)', () => {
  it('counts words without fillers, and the fillers (eh, mmm, o sea, 嗯, 那个) — never pues / bueno / este', () => {
    const text = 'Eh, el sábado fui, mmm, a la playa. O sea, bueno, pues comimos paella. 嗯 那个 este fin de semana.';
    expect(esFillerCount(text)).toBe(5);
    // el sábado fui a la playa (6) bueno pues comimos paella (4) este fin de semana (4)
    expect(esSpokenWordCount(text)).toBe(14);
    expect(esFillerCount('Ehh... emm, ahh, uhm.')).toBe(4);
  });

  it('finds pauses ≥ 0.7 s between her words, not the silence before and after', () => {
    const s = pcm([[1000, 0], [2000, 0.5], [300, 0], [1500, 0.4], [1200, 0], [2500, 0.6], [800, 0.003], [2000, 0.5], [1500, 0]]);
    const p = esPausesFromPcm(s, RATE)!;
    expect(p.count).toBe(2);
    expect(p.longest_ms).toBe(1200);
    expect(p.total_ms).toBe(2000);
    // From her first sound to her last.
    expect(p.speech_ms).toBeGreaterThanOrEqual(10_250);
    expect(p.speech_ms).toBeLessThanOrEqual(10_350);
    expect(esPausesFromPcm(pcm([[2000, 0]]), RATE)).toBeNull();
  });

  it('reads the recorder WAV (and one cut short), refuses anything else', () => {
    const s = pcm([[500, 0.5]]);
    const read = esPcmFromWav(wav(s))!;
    expect(read.sampleRate).toBe(RATE);
    expect(read.samples.length).toBe(s.length);
    // A header still saying 0 bytes (the take's thread died): reads to the end.
    const cut = wav(s);
    new DataView(cut.buffer).setUint32(40, 0, true);
    expect(esPcmFromWav(cut)!.samples.length).toBe(s.length);
    expect(esPcmFromWav(new TextEncoder().encode('ID3 not a wav file at all, sorry, no, never'))).toBeNull();
    // A sample rate no recorder makes (it would stretch the take's length): refused.
    expect(esPcmFromWav(wav(s, 1))).toBeNull();
    expect(esPcmFromWav(wav(s, 96_000))).toBeNull();
  });

  it('words per minute over her talking time; too short to say → null', () => {
    const pauses = { speech_ms: 60_000, count: 3, longest_ms: 1800, total_ms: 4000 };
    const words = Array.from({ length: 90 }, () => 'hola').join(' ');
    const f = esFluency(`eh ${words}`, 65_000, pauses);
    expect(f).toEqual({ words: 90, wpm: 90, fillers: 1, pauses: 3, longest_pause_ms: 1800, pause_share: 0.07, duration_ms: 65_000, speech_ms: 60_000 });
    expect(esFluency('hola', 2_000, null).wpm).toBeNull();
    // A quiet microphone: the loud part is a sliver of the take — the take's length is used, never ~3000 wpm.
    expect(esFluency(words, 60_000, { speech_ms: 1_800, count: 0, longest_ms: 0, total_ms: 0 })).toMatchObject({ wpm: 90, speech_ms: 60_000 });
    expect(esFluency('una dos tres', 30_000, null)).toMatchObject({ wpm: 6, pauses: null, speech_ms: 30_000 });
    expect(parseStoredEsFluency(JSON.stringify(f))).toEqual(f);
    expect(parseStoredEsFluency('nope')).toBeNull();
  });
});

describe('feedback + error tags', () => {
  it('every correction keeps its tag (unknown → other) and its better is a card text', () => {
    const fb = validateEsMonologueFeedback({
      overall: '说得很流利！',
      corrections: [
        { said: 'soy cansada', better: 'Estoy cansada', meaning: '我很累', why: '状态用 estar。', tag: 'ser_estar' },
        { said: '', better: 'Me lo pasé genial', meaning: '我玩得很开心', why: '很常用。', tag: 'nonsense' },
      ],
    });
    expect(fb.corrections.map((c) => c.tag)).toEqual(['ser_estar', 'other']);
    for (const c of fb.corrections) expect(esCardTextProblems({ spanish: c.better, meaning: c.meaning })).toEqual([]);
    expect(() => validateEsMonologueFeedback({ overall: '好', corrections: [{ said: 'x', better: 'una cita / la cita', meaning: '预约', why: '阴性。' }] })).toThrow();
  });

  it('the taxonomy: one type per tag, Chinese titles; only her own words that are not "我们听到的是…" count', () => {
    expect(ES_ERROR_TYPES.map((t) => t.tag)).toEqual([...ES_ERROR_TAGS]);
    for (const t of ES_ERROR_TYPES) expect(t.title_zh + t.desc_zh).toMatch(/[一-鿿]/);
    expect(parseEsErrorTag('por_para')).toBe('por_para');
    expect(parseEsErrorTag(undefined)).toBe('other');
    expect(countsAsEsMistake({ said: 'un cita', why: 'cita 是阴性。' })).toBe(true);
    expect(countsAsEsMistake({ said: 'un cita', why: '我们听到的是「un cita」——如果你说的是 una cita 就对了。' })).toBe(false);
    expect(countsAsEsMistake({ said: '', why: '很常用。' })).toBe(false);
  });

  it('weekly counts: 7-day windows ending now, oldest first', () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    const counts = esWeeklyCounts(['2026-12-09 10:00:00', '2026-12-03T13:00:00Z', '2026-12-02T11:00:00Z', '2026-10-01T00:00:00Z', 'bad', '2026-12-10T00:00:00Z'], now, 4);
    expect(counts).toEqual([0, 0, 1, 2]);
  });
});
