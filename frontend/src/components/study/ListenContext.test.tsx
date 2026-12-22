/**
 * "Listen in context" (a listening card's question side): the showing's sentences — picked fresh
 * and shuffled with the showing's seed (pinned here) — as audio-only rows: no Chinese on screen,
 * EN shows only the English, a dot on never-heard ones; each played once recorded as heard; the
 * first sentence auto-played (the word when none has a clip), "Try the sentences first?" before
 * the word, "+ More sentences" (online), offline rows without a cached clip, and the fresh top-up.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sets = vi.hoisted(() => ({
  local: [] as Array<Record<string, unknown>>,
  getNoteSentenceRows: vi.fn(),
  putLocalNoteSentences: vi.fn(),
  cacheSentenceAudio: vi.fn(),
  generateAndStoreSentenceSet: vi.fn(),
  awaitSentenceAudio: vi.fn(),
  ensureSentenceAudio: vi.fn(),
  topUpListeningSentences: vi.fn(),
  getSentenceTranslation: vi.fn(),
  SENTENCE_AUDIO_COMING_LABEL: 'Audio coming…',
}));
vi.mock('../../services/sentence-sets', () => sets);
const cache = vi.hoisted(() => ({ cached: new Set<string>(), isAudioCached: vi.fn() }));
vi.mock('../../services/audioCache', () => cache);
vi.mock('../../api/client', () => ({ fetchNoteSentences: vi.fn().mockResolvedValue([]) }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../services/analytics', () => analytics);
const practice = vi.hoisted(() => ({
  stats: new Map(),
  useSentenceStats: vi.fn(),
  recordSentenceHeard: vi.fn(),
  requestMoreSentences: vi.fn(),
}));
vi.mock('../../services/sentencePractice', () => practice);
const shown = vi.hoisted(() => ({
  previous: [] as string[],
  lastShownListenKeys: vi.fn(),
  rememberShownListenKeys: vi.fn(),
  newListenSeed: vi.fn(),
}));
vi.mock('../../services/listenShown', () => shown);
// 🎧 Real voices: the device's search (cachedSearch), the late one (searchRealVoices), the player.
const rv = vi.hoisted(() => ({
  enabled: false,
  onDevice: new Set<string>(),
  cachedSearch: vi.fn(),
  searchRealVoices: vi.fn(),
  playRealClip: vi.fn(),
  playAroundClip: vi.fn(async () => ({ cached: false, segments: 3 })),
}));
vi.mock('../../services/realVoices', async () => {
  const { listenRealRows } = await import('@shared/real-voices');
  return {
    readRealVoicesEnabled: () => rv.enabled,
    REAL_VOICES_CHANGED: 'real-voices-changed',
    OfflineError: class extends Error {},
    stopRealClip: vi.fn(),
    getSegments: vi.fn(),
    cachedSearch: rv.cachedSearch,
    searchRealVoices: rv.searchRealVoices,
    playRealClip: rv.playRealClip,
    playAroundClip: rv.playAroundClip,
    listenRealRowsFor: async (ms: never[], online: boolean) => {
      const rows = listenRealRows(ms, { available: (m) => online || rv.onDevice.has(m.id) });
      return { rows, cached: rows.map((m) => rv.onDevice.has(m.id)) };
    },
  };
});

// A word he hasn't studied (services/unseenWords.ts): null = the kit isn't there (nothing flagged, no `flagged` prop).
const unseen = vi.hoisted(() => ({ kit: null as null | Record<string, unknown> }));
vi.mock('../../services/unseenWords', () => ({
  useUnseenWords: () => unseen.kit,
  unseenContext: (k: Record<string, unknown>, w: string | null | undefined) => ({ ...k, cardWord: w ?? '' }),
}));

import { ListenContext, type ListenContextStats } from './ListenContext';
import { buildSegmentDictionary, segmentTexts } from '@shared/chinese/segment';
import { noteWordsOf } from '@shared/study/unseenWords';
import { listenContextRows, pickListenRows } from '@shared/study/listenContext';
import { withCardSentence, type NoteCardSentenceFields } from '@shared/study/cardSentence';
import { questionClipWindow, type RealVoiceMatch } from '@shared/real-voices';

/** A made-up real match of 银行 (synthetic; no real audio or transcript). */
function realMatch(over: Partial<RealVoiceMatch> & { src: string; i: number }): RealVoiceMatch {
  const { i, ...rest } = over;
  return {
    id: `${over.src}:${i}:3`, kind: 'podcast', source_id: over.src.split(':')[1], title: 'Episode 1', label: 'Show', playable: 'clip',
    segment_count: 20, added_at: '2026-11-01', char_start: 3, char_end: 5, word_start_ms: 1500, word_end_ms: 2000, approx: false, exact: true,
    segment: { i, start_ms: 0, end_ms: 4000, text: '我们去银行吧', pinyin: null, english: 'Let us go to the bank.', speaker: null },
    ...rest,
  };
}
const TUTOR = realMatch({ src: 'call:p-t', i: 1, kind: 'call', preferred: true, title: 'Minghui in your lesson', label: '3 Oct', segment: { i: 1, start_ms: 0, end_ms: 4000, text: '我们去银行吧', pinyin: null, english: null, speaker: 'Minghui' } });
const MINE = realMatch({ src: 'call:p-me', i: 2, kind: 'call', preferred: true, own_voice: true, title: 'Jerome in your lesson', label: '3 Oct' });
const POD = realMatch({ src: 'podcast:e1', i: 4 });
const result = (matches: RealVoiceMatch[]) => ({ q: '银行', matches, total: matches.length, sources: matches.length });

const SET = [
  { id: 's1', note_id: 'n1', position: 0, hanzi: '银行在哪儿？', pinyin: 'yínháng zài nǎr?', translation: 'Where is the bank?', audio_url: 'generated/s1.mp3' },
  { id: 's2', note_id: 'n1', position: 1, hanzi: '我去银行取钱。', pinyin: '', translation: 'I go to the bank to get money.', audio_url: null },
];

let container: HTMLDivElement;
let root: Root;
const playAudio = vi.fn();
const onPlayWord = vi.fn();
const onAutoplayWord = vi.fn();
let stats: ListenContextStats | null = null;

async function render(props: { online?: boolean; autoplay?: boolean; clue?: { hanzi: string; translation?: string; audio_url?: string | null } | null; shownKeys?: string[]; onShown?: (keys: string[]) => void } = {}) {
  await act(async () => {
    root.render(
      <ListenContext
        noteId="n1"
        word="银行"
        note={noteOf(props.clue === undefined ? CLUE : props.clue)}
        online={props.online ?? true}
        playAudio={playAudio}
        isPlaying={false}
        onPlayWord={onPlayWord}
        onAutoplayWord={onAutoplayWord}
        autoplay={props.autoplay ?? false}
        onStats={(s) => { stats = s; }}
        shownKeys={props.shownKeys}
        onShown={props.onShown}
      />,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const CLUE = { hanzi: '这是银行。', translation: 'This is a bank.', audio_url: 'generated/clue.mp3' };
/** The note as the study card passes it: its card sentence becomes the row `n1-card` (cardSentence.ts). */
function noteOf(clue: { hanzi: string; translation?: string; audio_url?: string | null } | null): NoteCardSentenceFields {
  return { id: 'n1', sentence_clue: clue?.hanzi ?? null, sentence_clue_translation: clue?.translation ?? null, sentence_clue_audio_url: clue?.audio_url ?? null };
}
/** The showing's order with the pinned seed and nothing heard. */
const order = (clue: { hanzi: string } | null = CLUE) => pickListenRows(listenContextRows(withCardSentence(noteOf(clue), SET.map((s) => ({ focus: null, focus_note: null, explanation: null, ...s })))), new Map(), { seed: 'seed-1', word: '银行' }).rows.map((r) => r.key);
const rowOf = (key: string) => container.querySelector(`[data-testid="listen-row"][data-key="${key}"]`) as HTMLElement;
const inRow = (key: string, id: string) => rowOf(key).querySelector(`[data-testid="${id}"]`) as HTMLElement;

const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const all = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
async function click(el: Element | null) {
  if (!el) throw new Error('missing element');
  await act(async () => { (el as HTMLElement).click(); });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  sets.local = SET;
  sets.getNoteSentenceRows.mockImplementation(async (_id: string, note: NoteCardSentenceFields) => withCardSentence(note, sets.local as never));
  sets.topUpListeningSentences.mockResolvedValue(0);
  sets.generateAndStoreSentenceSet.mockReset();
  sets.getSentenceTranslation.mockReset();
  cache.cached = new Set();
  cache.isAudioCached.mockImplementation(async (u: string) => cache.cached.has(u));
  playAudio.mockReset();
  onPlayWord.mockReset();
  onAutoplayWord.mockReset();
  analytics.track.mockReset();
  practice.stats = new Map();
  practice.useSentenceStats.mockImplementation(() => practice.stats);
  practice.recordSentenceHeard.mockReset();
  practice.requestMoreSentences.mockReset();
  shown.previous = [];
  shown.lastShownListenKeys.mockImplementation(() => shown.previous);
  shown.rememberShownListenKeys.mockReset();
  shown.newListenSeed.mockReturnValue('seed-1');
  stats = null;
  unseen.kit = null;
  rv.enabled = false;
  rv.onDevice = new Set();
  rv.cachedSearch.mockReset().mockResolvedValue(null);
  rv.searchRealVoices.mockReset().mockRejectedValue(new Error('offline'));
  rv.playRealClip.mockReset().mockResolvedValue({ cached: true });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ListenContext', () => {
  it('a row with words he has never had on a card carries "!" / "!2" — how many, never which', async () => {
    // A tiny made-up dictionary; he has reviewed notes with 这 是 在 哪 儿 我 去 (not 取, 钱).
    const dict = buildSegmentDictionary(new Map(Object.entries({ 银行: 500, 在: 10, 哪儿: 400, 这: 5, 是: 3, 我: 2, 去: 30, 取钱: 9000, 取: 800, 钱: 600 })));
    unseen.kit = {
      seen: new Set([...'这是在哪儿我去']),
      lexicon: { rank: () => null, inDictionary: (w: string) => dict.costs.has(w), pos: () => [], hsk: () => null },
      segment: (t: string) => segmentTexts(t, dict),
    };
    await render();
    // 我去银行取钱。 → 取钱 (取 and 钱 never studied) → "!"; the others hold only the card's word and studied ones.
    expect(inRow('s2', 'listen-row-unseen').textContent).toBe('!');
    expect(inRow('s2', 'listen-row-unseen').getAttribute('aria-label')).toBe("Has a word you haven't studied");
    expect(inRow('s1', 'listen-row-unseen')).toBeNull();
    expect(inRow('n1-card', 'listen-row-unseen')).toBeNull();
    // Never which: no Chinese on the question.
    expect(container.textContent).not.toContain('取钱');
    expect(analytics.track).toHaveBeenCalledWith('study.listen_context_shown', { shown: 3, fresh: 3, heard_before: 0, real: 0, flagged: 1, flagged_not_added: 0 });
  });

  it('a row whose only unfamiliar word isn\'t in his cards at all carries "!" too (the word rule)', async () => {
    // 取 and 钱 are studied (取款, 钱包) — the character rule lets 取钱 through — but no note of his holds 取钱.
    const dict = buildSegmentDictionary(new Map(Object.entries({ 银行: 500, 在: 10, 哪儿: 400, 这: 5, 是: 3, 我: 2, 去: 30, 取钱: 9000, 取: 800, 钱: 600, 取款: 9500, 钱包: 7000 })));
    const notes = ['这', '是', '在', '哪儿', '我', '去', '银行', '取款', '钱包'];
    unseen.kit = {
      seen: new Set(notes.join('')),
      have: noteWordsOf(notes),
      lexicon: { rank: () => null, inDictionary: (w: string) => dict.costs.has(w), pos: () => [], hsk: () => null },
      segment: (t: string) => segmentTexts(t, dict),
    };
    await render();
    expect(inRow('s2', 'listen-row-unseen').textContent).toBe('!');
    expect(inRow('s2', 'listen-row-unseen').getAttribute('aria-label')).toBe("Has a word that isn't in your cards");
    expect(inRow('s1', 'listen-row-unseen')).toBeNull();
    expect(container.textContent).not.toContain('取钱');
    expect(analytics.track).toHaveBeenCalledWith('study.listen_context_shown', { shown: 3, fresh: 3, heard_before: 0, real: 0, flagged: 1, flagged_not_added: 1 });
  });

  it('lists the showing\'s sentences in its shuffled order — audio only, never the Chinese, all new', async () => {
    await render();
    expect(all('listen-row')).toHaveLength(3);
    expect(all('listen-row').map((r) => r.getAttribute('data-key'))).toEqual(order());
    expect(all('listen-row-new')).toHaveLength(3);
    expect(container.textContent).not.toContain('银行');
    expect(container.textContent).not.toContain('Where is the bank?');
    expect(all('listen-row-play').map((b) => b.getAttribute('aria-label'))).toEqual(['Sentence 1', 'Sentence 2', 'Sentence 3']);
    // The set is remembered and counted.
    expect(shown.rememberShownListenKeys).toHaveBeenCalledWith('n1', order());
    expect(analytics.track).toHaveBeenCalledWith('study.listen_context_shown', { shown: 3, fresh: 3, heard_before: 0, real: 0 });
    // EN shows just the English of that row.
    await click(inRow('s1', 'listen-row-en'));
    expect(q('listen-row-translation')?.textContent).toBe('Where is the bank?');
    expect(container.textContent).not.toContain('银行');
  });

  it('the card sentence row without English still has EN: the line is fetched, then shown', async () => {
    sets.getSentenceTranslation.mockResolvedValue('This is a bank.');
    await render({ clue: { hanzi: '这是银行。', audio_url: 'generated/clue.mp3' } });
    expect(all('listen-row-en')).toHaveLength(3);
    await click(inRow('n1-card', 'listen-row-en'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(sets.getSentenceTranslation).toHaveBeenCalledWith({ id: 'n1-card', translation: null, explanation: null });
    expect(q('listen-row-translation')?.textContent).toBe('This is a bank.');
    expect(container.textContent).not.toContain('银行');
  });

  it('offline and never fetched, the card sentence says the translation needs a connection', async () => {
    await render({ online: false, clue: { hanzi: '这是银行。', audio_url: 'generated/clue.mp3' } });
    await click(inRow('n1-card', 'listen-row-en'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(sets.getSentenceTranslation).not.toHaveBeenCalled();
    expect(q('listen-row-translation')?.textContent).toBe('Translation needs a connection');
  });

  it('auto-plays the first sentence with a clip, not the word', async () => {
    await render({ autoplay: true });
    const first = order().find((k) => k !== 's2')!;
    expect(playAudio).toHaveBeenCalledWith(first === 's1' ? 'generated/s1.mp3' : 'generated/clue.mp3', first === 's1' ? '银行在哪儿？' : '这是银行。');
    expect(practice.recordSentenceHeard).toHaveBeenCalledWith('n1', first);
    expect(onAutoplayWord).not.toHaveBeenCalled();
    expect(stats?.sentencesPlayed).toBe(1);
    // A sentence was heard: the word plays at once.
    await click(q('listen-word'));
    expect(onPlayWord).toHaveBeenCalledTimes(1);
    expect(q('listen-word-prompt')).toBeNull();
  });

  it('auto-plays the word when no sentence has a clip', async () => {
    sets.local = [];
    await render({ autoplay: true, clue: null });
    expect(onAutoplayWord).toHaveBeenCalledTimes(1);
    expect(playAudio).not.toHaveBeenCalled();
  });

  it('asks "Try the sentences first?" before the word, and still lets him play it', async () => {
    await render();
    await click(q('listen-word'));
    expect(onPlayWord).not.toHaveBeenCalled();
    expect(q('listen-word-prompt')?.textContent).toContain('Try the sentences first?');
    await click(q('listen-word-anyway'));
    expect(onPlayWord).toHaveBeenCalledTimes(1);
    expect(stats).toEqual({ sentencesPlayed: 0, realPlayed: 0, wordFirstPromptShown: true, playedWordAnyway: true });
    // Chosen once: no second ask on this card.
    await click(q('listen-word'));
    expect(onPlayWord).toHaveBeenCalledTimes(2);
  });

  it('"Play a sentence" in the ask plays the first one and marks it heard', async () => {
    await render();
    await click(q('listen-word'));
    await click(q('listen-word-sentence'));
    expect(q('listen-word-prompt')).toBeNull();
    expect(all('listen-row-play')[0].getAttribute('aria-label')).toBe('Sentence 1, played');
    expect(practice.recordSentenceHeard).toHaveBeenCalledWith('n1', order()[0]);
  });

  it('records each sentence heard once per showing, and its dot goes', async () => {
    await render();
    await click(inRow('n1-card', 'listen-row-play'));
    await click(inRow('n1-card', 'listen-row-play'));
    expect(practice.recordSentenceHeard).toHaveBeenCalledTimes(1);
    expect(practice.recordSentenceHeard).toHaveBeenCalledWith('n1', 'n1-card');
    expect(all('listen-row-new')).toHaveLength(2);
  });

  it('fresh sentences first: heard ones wait while unheard ones are left', async () => {
    const heard = (n: number) => ({ heard: { count: n, last_at: '2026-11-01T00:00:00Z' }, hidden: null });
    practice.stats = new Map([['n1-card', heard(2)], ['s1', heard(1)]]);
    await render();
    const keys = all('listen-row').map((r) => r.getAttribute('data-key'));
    // All three still fit (four a showing), but the never-heard one is the only "new".
    expect(new Set(keys)).toEqual(new Set(['n1-card', 's1', 's2']));
    expect(all('listen-row-new').map((d) => d.closest('[data-testid="listen-row"]')?.getAttribute('data-key'))).toEqual(['s2']);
    expect(analytics.track).toHaveBeenCalledWith('study.listen_context_shown', { shown: 3, fresh: 1, heard_before: 2, real: 0 });
  });

  it('offline: rows without a cached clip are unavailable, the cached ones play, no + More', async () => {
    cache.cached = new Set(['generated/s1.mp3']);
    await render({ online: false });
    const play = (key: string) => inRow(key, 'listen-row-play') as HTMLButtonElement;
    expect(play('n1-card').disabled).toBe(true);
    expect(play('n1-card').textContent).toContain('Not downloaded');
    expect(play('s1').disabled).toBe(false);
    expect(play('s2').disabled).toBe(true);
    expect(q('listen-more')).toBeNull();
    await click(play('s1'));
    expect(playAudio).toHaveBeenCalledWith('generated/s1.mp3', '银行在哪儿？');
  });

  it('+ More sentences adds to the set (keepExisting) and shows the new rows', async () => {
    // The new rows land on the device (the list then reads them, the card's own row included).
    sets.generateAndStoreSentenceSet.mockImplementation(async () => {
      sets.local = [
        ...SET,
        { id: 's3', note_id: 'n1', position: 2, hanzi: '银行几点开门？', pinyin: '', translation: 'When does the bank open?', audio_url: null },
      ];
      return sets.local;
    });
    await render();
    await click(q('listen-more'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(sets.generateAndStoreSentenceSet).toHaveBeenCalledWith('n1', { count: 5, keepExisting: true });
    expect(all('listen-row')).toHaveLength(4);
    // The new one joins the showing after the ones up, new.
    expect(all('listen-row').map((r) => r.getAttribute('data-key'))).toEqual([...order(), 's3']);
    expect(rowOf('s3').getAttribute('data-fresh')).toBe('true');
    expect(analytics.track).toHaveBeenCalledWith('study.listen_more_sentences', { before: 3, after: 4 });
  });

  it('a showing leaving fewer than four unheard asks for more (the fresh buffer)', async () => {
    await render();
    expect(practice.requestMoreSentences).toHaveBeenCalledWith('n1', { reason: 'fresh', count: 8 });
  });

  it('reports the rows it shows (the answer side follows them) and shows a kept pick again as it was', async () => {
    const onShown = vi.fn();
    await render({ onShown });
    expect(onShown).toHaveBeenLastCalledWith(order());
    // The same showing again (a peek back, the resume point): its rows in its order — not re-picked,
    // nothing remembered or tracked twice, even with a different seed and that set as "previous".
    act(() => root.unmount());
    root = createRoot(container);
    analytics.track.mockReset();
    shown.rememberShownListenKeys.mockReset();
    shown.newListenSeed.mockReturnValue('seed-2');
    shown.previous = order();
    const kept = [...order()].reverse();
    await render({ shownKeys: kept, onShown });
    expect(all('listen-row').map((r) => r.getAttribute('data-key'))).toEqual(kept);
    expect(shown.rememberShownListenKeys).not.toHaveBeenCalled();
    expect(analytics.track).not.toHaveBeenCalledWith('study.listen_context_shown', expect.anything());
    // A kept pick none of whose sentences is still there: picked afresh.
    act(() => root.unmount());
    root = createRoot(container);
    await render({ shownKeys: ['gone'], onShown });
    expect(all('listen-row')).toHaveLength(3);
    expect(shown.rememberShownListenKeys).toHaveBeenCalled();
  });

  describe('🎧 real voices under the sentences', () => {
    it('lists the full four TTS sentences, then the real rows under them (lesson first, never his own voice), audio only', async () => {
      rv.enabled = true;
      // The card's sentence + four set sentences: more than the four a showing offers.
      sets.local = [
        ...SET,
        { id: 's3', note_id: 'n1', position: 2, hanzi: '银行几点开门？', pinyin: '', translation: 'What time does the bank open?', audio_url: 'generated/s3.mp3' },
        { id: 's4', note_id: 'n1', position: 3, hanzi: '我在银行工作。', pinyin: '', translation: 'I work at a bank.', audio_url: 'generated/s4.mp3' },
      ];
      rv.cachedSearch.mockResolvedValue({ result: result([POD, MINE, TUTOR]), fresh: true });
      const onRealShown = vi.fn();
      await act(async () => {
        root.render(
          <ListenContext noteId="n1" word="银行" note={noteOf(CLUE)} online playAudio={playAudio} isPlaying={false}
            onPlayWord={onPlayWord} autoplay={false} onStats={(st) => { stats = st; }} onRealShown={onRealShown} />,
        );
      });
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      const real = all('listen-real-row');
      expect(real.map((r) => r.getAttribute('data-src'))).toEqual(['call:p-t', 'podcast:e1']);
      expect(real[0].textContent).toContain('🎧 Real · lesson · 3 Oct · Minghui');
      // Which podcast it came from: the show and the episode (neither says 银行 or "bank").
      expect(real[1].textContent).toContain('🎧 Real · Show · Episode 1');
      // Two real rows never cut the TTS sentences: all four, the real rows under them.
      expect(all('listen-row')).toHaveLength(4);
      expect(all('listen-row')[3].compareDocumentPosition(real[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // …and the real rows come before "+ More sentences" and the word.
      expect(real[1].compareDocumentPosition(q('listen-more')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Never the text or the English.
      expect(container.textContent).not.toContain('银行');
      expect(container.textContent).not.toContain('Let us go');
      expect(analytics.track).toHaveBeenCalledWith('study.listen_context_shown', { shown: 4, fresh: 4, heard_before: 0, real: 2 });
      expect(onRealShown).toHaveBeenLastCalledWith([TUTOR.id, POD.id]);
      // ▶ plays the question clip; it is not a "heard" TTS sentence.
      await click(real[0].querySelector('[data-testid="listen-real-play"]'));
      expect(rv.playRealClip).toHaveBeenCalledWith('call:p-t', questionClipWindow(TUTOR), expect.anything(), expect.anything());
      expect(practice.recordSentenceHeard).not.toHaveBeenCalled();
      expect(stats).toMatchObject({ sentencesPlayed: 0, realPlayed: 1 });
      // A real row heard counts for "Try the sentences first?": the word plays at once.
      await click(q('listen-word'));
      expect(onPlayWord).toHaveBeenCalledTimes(1);
      // ⟲ Around: the line with the one before and after — audio only, as a question.
      await click(real[1].querySelector('[data-testid="listen-real-around"]'));
      expect(rv.playAroundClip).toHaveBeenCalledWith(POD, true, expect.anything());
      expect(analytics.track).toHaveBeenCalledWith('real_voices.hear_around', { kind: 'podcast', where: 'question', segments: 3, cached: false });
      expect(container.textContent).not.toContain('银行');
    });

    it('leaves a source name out of a question row when it gives the card away', async () => {
      rv.enabled = true;
      const spoiler = realMatch({ src: 'podcast:e2', i: 5, title: 'Episode 9: 去银行', label: 'Show' });
      const bank = realMatch({ src: 'podcast:e3', i: 6, title: 'At the Bank', label: 'Banks of China' });
      rv.cachedSearch.mockResolvedValue({ result: result([spoiler, bank]), fresh: true });
      await act(async () => {
        root.render(
          <ListenContext noteId="n1" word="银行" english="bank" note={noteOf(CLUE)} online playAudio={playAudio} isPlaying={false}
            onPlayWord={onPlayWord} autoplay={false} />,
        );
      });
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      const labels = all('listen-real-row').map((r) => r.querySelector('.listen-real-label')?.textContent);
      expect(labels).toEqual(['🎧 Real · Show', '🎧 Real · podcast']);
    });

    it('offline: only real rows whose clip is on the device; auto-play is still the first TTS sentence, never a real row', async () => {
      rv.enabled = true;
      rv.onDevice = new Set([POD.id]);
      rv.cachedSearch.mockResolvedValue({ result: result([TUTOR, POD]), fresh: false });
      cache.cached = new Set(['generated/s1.mp3', 'generated/clue.mp3']);
      await render({ online: false, autoplay: true });
      expect(all('listen-real-row').map((r) => r.getAttribute('data-src'))).toEqual(['podcast:e1']);
      expect(all('listen-row')).toHaveLength(3);
      expect(rv.playRealClip).not.toHaveBeenCalled();
      expect(playAudio).toHaveBeenCalledTimes(1);
      expect(rv.searchRealVoices).not.toHaveBeenCalled();
    });

    it('"Play a sentence" plays the first TTS sentence, not a real row', async () => {
      rv.enabled = true;
      rv.cachedSearch.mockResolvedValue({ result: result([POD]), fresh: true });
      cache.cached = new Set(['generated/s1.mp3', 'generated/clue.mp3']);
      await render();
      expect(all('listen-real-row')).toHaveLength(1);
      await click(q('listen-word'));
      await click(q('listen-word-sentence'));
      expect(playAudio).toHaveBeenCalledTimes(1);
      expect(rv.playRealClip).not.toHaveBeenCalled();
    });

    it('a search that arrives late fills an empty showing under its sentences without reshuffling them', async () => {
      rv.enabled = true;
      let answer: (v: unknown) => void = () => {};
      rv.searchRealVoices.mockReturnValue(new Promise((r) => { answer = r; }));
      await render({ autoplay: true });
      const before = all('listen-row').map((r) => r.getAttribute('data-key'));
      expect(before).toEqual(order());
      expect(all('listen-real-row')).toHaveLength(0);
      await act(async () => { answer(result([POD])); await new Promise((r) => setTimeout(r, 0)); });
      expect(all('listen-real-row')).toHaveLength(1);
      expect(all('listen-row').map((r) => r.getAttribute('data-key'))).toEqual(before);
    });
  });
});
