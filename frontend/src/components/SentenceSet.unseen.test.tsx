/**
 * A word he hasn't studied on a listening card's answer side (docs/STUDY_SESSION.md "A word you haven't studied";
 * shared/study/unseenWords.ts): with `markUnseen`, a revealed sentence's unseen words carry a dotted underline
 * (`.unseen-word`) and a tap on one opens the explorer at that word — the rest of the line still reveals the next
 * step; without it (any other card) the sentence is plain. Made-up sentences and a tiny dictionary.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { buildSegmentDictionary, segmentTexts } from '@shared/chinese/segment';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dict = vi.hoisted(() => ({ value: null as null | ReturnType<typeof buildSegmentDictionary> }));
const tiny = () => buildSegmentDictionary(new Map(Object.entries({ 银行: 500, 在: 10, 哪儿: 400, 我: 2, 去: 30, 取钱: 9000, 取: 800, 钱: 600 })));
vi.mock('../services/chineseSegmenter', () => ({
  preloadSegmenter: () => {},
  useSegmentedWords: (text: string, enabled = true) => (enabled && dict.value ? segmentTexts(text, dict.value).map((t) => ({ text: t, pinyin: '' })) : null),
}));
vi.mock('../services/unseenWords', () => ({
  useUnseenWords: (enabled = true) => (enabled && dict.value
    ? {
        seen: new Set([...'在哪儿我去']),
        lexicon: { rank: () => null, inDictionary: (w: string) => dict.value!.costs.has(w), pos: () => [], hsk: () => null },
        segment: (t: string) => segmentTexts(t, dict.value!),
      }
    : null),
  unseenContext: (k: Record<string, unknown>, w: string | null | undefined) => ({ ...k, cardWord: w ?? '' }),
}));
const explorer = vi.hoisted(() => ({ open: vi.fn(), push: vi.fn() }));
vi.mock('./explorer/ExplorerContext', () => ({ useExplorer: () => ({ open: explorer.open, push: explorer.push, inside: false }) }));

vi.mock('../hooks/useVoiceDictation', () => ({
  useVoiceDictation: () => ({
    state: { mode: 'voice', phase: 'idle', failure: null, blocked: null },
    finalText: '', partialText: '', listening: false, busy: false, level: 0,
    say: vi.fn(), stop: vi.fn(), cancel: vi.fn(), retake: vi.fn(), retryUpload: vi.fn(), edit: vi.fn(), type: vi.fn(), submit: vi.fn(), canSubmit: false, reset: vi.fn(),
  }),
}));
vi.mock('../services/analytics', () => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('../contexts/NetworkContext', () => ({ useNetwork: () => ({ isOnline: true }) }));
vi.mock('../hooks/useAudio', () => ({ useNoteAudio: () => ({ isPlaying: false, play: vi.fn() }) }));
vi.mock('../services/offlineMode', () => ({ isEffectivelyOffline: () => false }));
vi.mock('../api/client', () => ({ fetchNoteSentences: vi.fn(async () => []), deleteNoteSentenceSet: vi.fn(), API_BASE: '' }));
vi.mock('../services/sentencePractice', () => ({
  useSentenceStats: () => new Map(),
  recordSentenceAttempt: vi.fn(),
  hideSentence: vi.fn(),
  unhideSentence: vi.fn(),
  requestMoreSentences: vi.fn(),
  sentencesComing: () => false,
}));
vi.mock('./upNext/UpNextBoard', () => ({ UndoToast: ({ text }: { text: string }) => <div>{text}</div> }));
const SET = [
  { id: 's1', note_id: 'n1', position: 0, hanzi: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔqián.', translation: 'I go to the bank to get money.', audio_url: null, focus: 'core', focus_note: null, explanation: null },
  { id: 's2', note_id: 'n1', position: 1, hanzi: '银行在哪儿？', pinyin: 'Yínháng zài nǎr?', translation: 'Where is the bank?', audio_url: null, focus: 'core', focus_note: null, explanation: null },
];
vi.mock('../services/sentence-sets', () => ({
  getLocalNoteSentences: vi.fn(async () => SET),
  generateAndStoreSentenceSet: vi.fn(), putLocalNoteSentences: vi.fn(), clearLocalNoteSentences: vi.fn(), cacheSentenceAudio: vi.fn(),
  resetSentenceSetSyncCursor: vi.fn(), getSentenceExplanation: vi.fn(), getCachedTextExplanation: vi.fn(async () => null), getSentenceTranslation: vi.fn(),
  cachedSentenceTranslation: (r: { translation?: string | null }) => r.translation?.trim() || null,
  awaitSentenceAudio: vi.fn(), ensureSentenceAudio: vi.fn(), SENTENCE_AUDIO_COMING_LABEL: 'Audio coming…',
}));

let host: HTMLDivElement;
let root: Root;
const rows = () => [...host.querySelectorAll('.sentence-set-row')] as HTMLElement[];
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function render(markUnseen: boolean) {
  const { SentenceSet } = await import('./SentenceSet');
  await act(async () => root.render(<SentenceSet noteId="n1" word="银行" compact showingKey="c1" markUnseen={markUnseen} />));
  await flush();
}
const reveal = (i: number) => act(() => (rows()[i].querySelector('.sentence-set-hidden, .sentence-set-reveal') as HTMLElement).click());

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  dict.value = tiny();
  explorer.open.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('SentenceSet markUnseen', { timeout: 30_000 }, () => {
  it('dots the words he has never had on a card; a tap opens that word, the rest still reveals', async () => {
    await render(true);
    reveal(0);
    const marked = [...rows()[0].querySelectorAll('.unseen-word')] as HTMLElement[];
    expect(marked.map((m) => m.textContent)).toEqual(['取钱']);
    expect(rows()[0].querySelector('.sentence-set-hanzi')?.textContent).toBe('我去银行取钱。');
    // A tap on the word opens the explorer (Word view) and doesn't advance the row.
    act(() => marked[0].click());
    expect(explorer.open).toHaveBeenCalledTimes(1);
    expect(explorer.open.mock.calls[0][0]).toMatchObject({ kind: 'word', hanzi: '取钱' });
    expect(rows()[0].querySelector('.sentence-set-pinyin')).toBeNull();
    // Only the unseen word is a tap target: everything else is plain text.
    expect(rows()[0].querySelectorAll('.sentence-set-hanzi [role="button"]')).toHaveLength(1);
    // A sentence with nothing new: plain.
    reveal(1);
    expect(rows()[1].querySelector('.unseen-word')).toBeNull();
  });

  it('is off without markUnseen (any card but a listening one)', async () => {
    await render(false);
    reveal(0);
    expect(rows()[0].querySelector('.unseen-word')).toBeNull();
    expect(rows()[0].querySelector('.sentence-set-hanzi')?.textContent).toBe('我去银行取钱。');
  });
});
