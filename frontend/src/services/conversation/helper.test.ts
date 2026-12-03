import { describe, expect, it, vi } from 'vitest';
import { ConversationHelperEngine, type HelperDeps, type ShownPopup } from './helper';
import type { WordFacts } from '@shared/conversation';

const facts = (w: string): WordFacts =>
  ({
    报销: { status: 'none', rank: 12000, in_dictionary: true, hsk: null },
    出差: { status: 'none', rank: 9800, in_dictionary: true, hsk: null },
    发票: { status: 'in_decks', rank: 10800, in_dictionary: true, hsk: 5 },
  } as Record<string, WordFacts>)[w] ?? { status: 'none', rank: 10, in_dictionary: true, hsk: 1 };

function setup(over: Partial<HelperDeps> = {}) {
  let now = 1_000_000;
  let n = 0;
  const popups: ShownPopup[] = [];
  const checks = vi.fn(async () => ({ show: true, hanzi: '发票', pinyin: 'fāpiào', english: 'receipt', why: 'Asked twice' }));
  const engine = new ConversationHelperEngine(
    {
      // A toy segmenter: known words first, else one character at a time.
      segment: (t) => {
        const out: string[] = [];
        const words = ['报销', '出差', '发票', '可以', '这个', '我们', '明天', 'receipt'];
        let i = 0;
        while (i < t.length) {
          const w = words.find((x) => t.startsWith(x, i));
          out.push(w ?? t[i]);
          i += w ? w.length : 1;
        }
        return out;
      },
      facts,
      describe: async (w) => ({ pinyin: `${w}-py`, english: `${w}-en` }),
      checkStruggle: checks,
      online: () => true,
      now: () => now,
      newId: () => `id_${++n}`,
      ...over,
    },
    { onPopup: (p) => popups.push(p) },
  );
  return { engine, popups, checks, advance: (ms: number) => (now += ms) };
}

describe('ConversationHelperEngine', () => {
  it('learns my voice, pops the other person’s unknown words, never mine', async () => {
    const { engine, popups, advance } = setup();
    engine.startCalibration();
    engine.hear({ speaker: '1', text: '我今天想练习说中文。', start_ms: 0, end_ms: 0 });
    expect(engine.calibrating).toBe(false);
    expect(engine.speakers).toEqual({ me: '1' });
    engine.hear({ speaker: '1', text: '我们明天出差。', start_ms: 0, end_ms: 0 });
    expect(popups).toHaveLength(0);
    advance(1000);
    engine.hear({ speaker: '2', text: '这个可以报销。', start_ms: 0, end_ms: 0 });
    expect(popups.map((p) => p.hanzi)).toEqual(['报销']);
    expect(engine.words.map((w) => w.speaker_role)).toEqual(['them']);
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.words[0].pinyin).toBe('报销-py');
  });

  it('asks twice → one check → an "In Chinese" pop-up at once', async () => {
    const { engine, popups, checks, advance } = setup();
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '1', text: 'receipt 怎么说？', start_ms: 0, end_ms: 0 });
    advance(3000);
    engine.hear({ speaker: '2', text: '嗯？', start_ms: 0, end_ms: 0 });
    advance(3000);
    engine.hear({ speaker: '1', text: 'receipt 怎么说？', start_ms: 0, end_ms: 0 });
    expect(checks).toHaveBeenCalledTimes(1);
    expect(checks.mock.calls[0]).toEqual([{ trigger: { kind: 'how_say', target: 'receipt' }, lines: [
      { role: 'me', text: 'receipt 怎么说？' },
      { role: 'them', text: '嗯？' },
      { role: 'me', text: 'receipt 怎么说？' },
    ] }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(popups.map((p) => [p.hanzi, p.reason, p.why])).toEqual([['发票', 'english_word', 'Asked twice']]);
  });

  it('offline → no check', () => {
    const { engine, checks, advance } = setup({ online: () => false });
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '1', text: '报销是什么意思', start_ms: 0, end_ms: 0 });
    advance(1000);
    engine.hear({ speaker: '1', text: '报销是什么意思', start_ms: 0, end_ms: 0 });
    expect(checks).not.toHaveBeenCalled();
  });

  it('afterwards, words that never got their turn go on the list too', async () => {
    const { engine, popups } = setup();
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '2', text: '这个可以报销，我们明天出差。', start_ms: 0, end_ms: 0 });
    expect(popups).toHaveLength(1);
    await engine.collectLeftovers();
    expect(engine.words.map((w) => w.hanzi)).toEqual(['报销', '出差']);
    expect(engine.words[1].english).toBe('出差-en');
  });
});

describe('finding the word (an explicit ask at once; Jev as a router)', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const rocket = { found: true, hanzi: '火箭', pinyin: 'huǒjiàn', english: 'rocket', source: 'dictionary' as const };

  it('Jerome alone: "我不知道怎么说"rocket"。" said once → rocket → 火箭 at once', async () => {
    const findWord = vi.fn(async () => rocket);
    const searching = vi.fn(async () => ({ outcome: 'no' as const, p_yes: 0.1 }));
    const events: unknown[] = [];
    const { engine, popups, checks, advance } = setup({ findWord, searching });
    (engine as unknown as { events: { onWordSearch: (r: unknown) => void } }).events.onWordSearch = (r) => events.push(r);
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '1', text: '没有别的人。', start_ms: 0, end_ms: 0 });
    advance(3000);
    engine.hear({ speaker: '1', text: '现在。', start_ms: 0, end_ms: 0 });
    advance(3000);
    engine.hear({ speaker: '1', text: '我不知道怎么说"rocket"。', start_ms: 0, end_ms: 0 });
    expect(findWord).toHaveBeenCalledTimes(1);
    expect(findWord.mock.calls[0]).toEqual([{ trigger: { kind: 'how_say', target: 'rocket' }, lines: [
      { role: 'me', text: '没有别的人。' },
      { role: 'me', text: '现在。' },
      { role: 'me', text: '我不知道怎么说"rocket"。' },
    ] }]);
    expect(checks).not.toHaveBeenCalled();
    expect(searching).not.toHaveBeenCalled(); // an explicit ask is answered on its own
    await flush();
    expect(popups.map((p) => [p.hanzi, p.reason, p.why, p.pinyin])).toEqual([['火箭', 'asked', 'rocket → 火箭 huǒjiàn', 'huǒjiàn']]);
    expect(engine.words.map((w) => [w.hanzi, w.reason])).toEqual([['火箭', 'asked']]);
    expect(events).toEqual([{ trigger: 'ask', jev: 'none', routed: false, found: true, source: 'dictionary', outcome: 'ok', ms: 0 }]);
  });

  it('Jev at a struggle signal: a strong yes → the word search → a "searching" pop-up', async () => {
    const findWord = vi.fn(async () => rocket);
    const searching = vi.fn(async () => ({ outcome: 'yes' as const, p_yes: 0.85 }));
    const { engine, popups } = setup({ findWord, searching });
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '1', text: '我想坐 rocket 去月球。', start_ms: 0, end_ms: 0 });
    expect(searching).toHaveBeenCalledWith({ lines: [{ role: 'me', text: '我想坐 rocket 去月球。' }] });
    await flush();
    expect(findWord).toHaveBeenCalledWith({ trigger: { kind: 'searching', target: 'rocket' }, lines: [{ role: 'me', text: '我想坐 rocket 去月球。' }] });
    await flush();
    expect(popups.map((p) => [p.hanzi, p.reason, p.why])).toEqual([['火箭', 'searching', 'rocket → 火箭 huǒjiàn']]);
  });

  it('partly waits for a second signal; no never routes', async () => {
    const findWord = vi.fn(async () => rocket);
    const answers = [{ outcome: 'partly' as const, p_yes: 0.3 }, { outcome: 'partly' as const, p_yes: 0.4 }];
    const searching = vi.fn(async () => answers.shift() ?? { outcome: 'no' as const, p_yes: 0 });
    const { engine, advance } = setup({ findWord, searching });
    engine.setSpeakers({ me: '1' });
    engine.hear({ speaker: '1', text: '我想，呃，去', start_ms: 0, end_ms: 0 });
    await flush();
    expect(findWord).not.toHaveBeenCalled();
    advance(5000);
    engine.hear({ speaker: '1', text: '那个地方。', start_ms: 0, end_ms: 0 }); // armed: checked at once
    await flush();
    await flush();
    expect(searching).toHaveBeenCalledTimes(2);
    expect(findWord).toHaveBeenCalledTimes(1);
    expect(findWord.mock.calls[0]).toEqual([expect.objectContaining({ trigger: { kind: 'searching', target: null } })]);
  });
});

describe('🎙 Keep the audio: lines placed in the recording', () => {
  it('turns wall-clock token times into ms from the recording’s start', async () => {
    const { wallClock } = await import('./liveStream');
    const t0 = 1_764_000_000_000;
    expect(wallClock({ speaker: '2', text: '这个可以报销。', start_ms: 1200, end_ms: 2400 }, t0)).toMatchObject({ start_ms: t0 + 1200, end_ms: t0 + 2400 });
    expect(wallClock({ speaker: '2', text: 'x', start_ms: -1, end_ms: -1 }, t0)).toMatchObject({ start_ms: -1, end_ms: -1 });

    const { engine } = setup();
    engine.recordingStartedAt = t0;
    engine.hear({ speaker: '2', text: '这个可以报销。', start_ms: t0 + 31_000, end_ms: t0 + 33_200 });
    engine.hear({ speaker: '2', text: '没有时间。', start_ms: -1, end_ms: -1 });
    const t = engine.transcript();
    expect(t[0]).toMatchObject({ text: '这个可以报销。', start_ms: 31_000, end_ms: 33_200 });
    expect(t[1].start_ms).toBeUndefined();

    // Without a recording: no times.
    const other = setup().engine;
    other.hear({ speaker: '2', text: '这个可以报销。', start_ms: t0 + 31_000, end_ms: t0 + 33_200 });
    expect(other.transcript()[0].start_ms).toBeUndefined();
  });
});
