/**
 * Transcription slips (docs/INSTANT_FEEDBACK.md): Jerome said 煸 biān in a sentence, the recogniser wrote 先你需要编饭.
 * - the word is put back before any grading (spoken only, never another tone);
 * - the graders get the transcript's pinyin; a pinyin line never holds hanzi (CC-CEDICT, else the syllable left out).
 */
import { describe, it, expect } from 'vitest';
import { restoreSpokenWords, transcriptPinyinLine, wordWithPinyin } from '../transcript-slips';
import { appPinyin, appPinyinFull } from '../answer-check';

describe('restoreSpokenWords', () => {
  it('先你需要编饭 with card 煸 biān → 先你需要煸饭 (spoken)', () => {
    expect(restoreSpokenWords('先你需要编饭', ['煸'], 'spoken')).toEqual({ text: '先你需要煸饭', swaps: [{ at: 4, word: '煸', heard: '编' }] });
    expect(restoreSpokenWords('先你需要编饭', ['煸'], 'edited').text).toBe('先你需要煸饭');
  });
  it('typed (or unknown input) is never touched; another tone is never restored', () => {
    expect(restoreSpokenWords('先你需要编饭', ['煸'], 'typed').text).toBe('先你需要编饭');
    expect(restoreSpokenWords('先你需要编饭', ['煸'], undefined).text).toBe('先你需要编饭');
    expect(restoreSpokenWords('先你需要便饭', ['煸'], 'spoken').swaps).toEqual([]);
  });
  it('each target word in turn', () => {
    expect(restoreSpokenWords('因位堵车锁以我迟到了', ['因为', '所以'], 'spoken').text).toBe('因为堵车所以我迟到了');
  });
});

describe('the pinyin graders read', () => {
  it('the transcript\'s pinyin line (spoken only) and the word with its pinyin', () => {
    expect(transcriptPinyinLine('先你需要煸饭', 'spoken')).toBe('Its pinyin (with tones, from the app): Xiān nǐ xūyào biān fàn');
    expect(transcriptPinyinLine('先你需要煸饭', 'typed')).toBe('');
    expect(wordWithPinyin('煸')).toBe('煸 (biān)');
  });

  it('the pinyin of 煸饭 has no hanzi', () => {
    expect(appPinyin('煸饭')).toBe('biān fàn');
    expect(appPinyin('先你需要煸饭')).not.toMatch(/\p{Script=Han}/u);
  });

  it('a character pinyin-pro doesn\'t know: CC-CEDICT\'s reading, else left out — never glued in', async () => {
    const line = appPinyin('我𠀾饭');
    expect(line).not.toMatch(/\p{Script=Han}/u);
    expect(line).toBe('wǒ fàn');
    const asked: string[][] = [];
    const full = await appPinyinFull('我𠀾饭', { charReadings: async (chars) => { asked.push(chars); return { '𠀾': ['qiè'] }; } });
    expect(asked).toEqual([['𠀾']]);
    expect(full).toBe('wǒ qiè fàn');
    // Nothing missing: no dictionary call.
    const none = await appPinyinFull('我吃饭', { charReadings: async () => { throw new Error('not asked'); } });
    expect(none).toBe('wǒ chīfàn');
    // The dictionary failing: left out.
    expect(await appPinyinFull('我𠀾饭', { charReadings: async () => { throw new Error('down'); } })).toBe('wǒ fàn');
  });
});
