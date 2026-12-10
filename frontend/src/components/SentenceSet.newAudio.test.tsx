/**
 * 🔁 New audio in an example sentence's long-press menu (docs/AUDIO.md "New audio on one sentence"): the
 * sheet offers it next to Hide; a tap shows "Making new audio…", then the sheet closes and the NEW clip plays
 * (and later plays of the row use it); busy / failed stay in the sheet with a line; offline the button is off
 * with "Needs a connection" and nothing is asked. The analytics event carries the outcome only.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  online: true,
  play: vi.fn(),
  track: vi.fn(),
  remake: vi.fn(),
}));
vi.mock('../services/analytics', () => ({ track: (...a: unknown[]) => h.track(...a), trackError: vi.fn() }));
vi.mock('../contexts/NetworkContext', () => ({ useNetwork: () => ({ isOnline: h.online }) }));
vi.mock('../hooks/useAudio', () => ({ useNoteAudio: () => ({ isPlaying: false, play: h.play }) }));
vi.mock('../hooks/useVoiceDictation', () => ({
  useVoiceDictation: () => ({
    state: { mode: 'voice', phase: 'idle', failure: null, blocked: null }, finalText: '', partialText: '', listening: false, busy: false, level: 0,
    say: vi.fn(), stop: vi.fn(), cancel: vi.fn(), retake: vi.fn(), retryUpload: vi.fn(), edit: vi.fn(), type: vi.fn(), submit: vi.fn(), canSubmit: false, reset: vi.fn(),
  }),
}));
vi.mock('../services/offlineMode', () => ({ isEffectivelyOffline: () => !h.online }));
vi.mock('../api/client', () => ({ fetchNoteSentences: vi.fn(async () => []), deleteNoteSentenceSet: vi.fn(), API_BASE: '' }));
vi.mock('../services/sentencePractice', () => ({
  useSentenceStats: () => new Map(),
  recordSentenceAttempt: vi.fn(),
  hideSentence: vi.fn(async () => {}),
  unhideSentence: vi.fn(async () => {}),
  requestMoreSentences: vi.fn(),
  sentencesComing: () => false,
}));
vi.mock('./upNext/UpNextBoard', () => ({ UndoToast: ({ text }: { text: string }) => <div>{text}</div> }));
const SET = [
  { id: 's1', note_id: 'n1', position: 0, hanzi: '没有咖啡了，他只好喝茶。', pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', translation: 'There was no coffee left, so he had to drink tea.', audio_url: 'generated/s1-sentence_old.mp3', focus: 'core', focus_note: null, explanation: null },
  { id: 's2', note_id: 'n1', position: 1, hanzi: '他只好走路回家。', pinyin: 'Tā zhǐhǎo zǒulù huí jiā.', translation: 'He had to walk home.', audio_url: 'generated/s2.mp3', focus: 'core', focus_note: null, explanation: null },
];
vi.mock('../services/sentence-sets', () => ({
  getLocalNoteSentences: vi.fn(async () => SET),
  generateAndStoreSentenceSet: vi.fn(), putLocalNoteSentences: vi.fn(), clearLocalNoteSentences: vi.fn(), cacheSentenceAudio: vi.fn(),
  resetSentenceSetSyncCursor: vi.fn(), getSentenceExplanation: vi.fn(), getCachedTextExplanation: vi.fn(async () => null), getSentenceTranslation: vi.fn(),
  cachedSentenceTranslation: (r: { translation?: string | null }) => r.translation?.trim() || null,
  awaitSentenceAudio: vi.fn(), ensureSentenceAudio: vi.fn(), SENTENCE_AUDIO_COMING_LABEL: 'Audio coming…',
  remakeSentenceAudio: (...a: unknown[]) => h.remake(...a),
}));

let host: HTMLDivElement;
let root: Root;
const byId = (id: string) => host.ownerDocument.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const rows = () => [...host.querySelectorAll('.sentence-set-row')] as HTMLElement[];
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function render() {
  // (The first import of SentenceSet is slow on a cold run: it is imported once in beforeAll.)
  const { SentenceSet } = await import('./SentenceSet');
  await act(async () => root.render(<SentenceSet noteId="n1" word="只好" compact practise showingKey="c1" />));
  await flush();
}

/** A finger held on the row (the long-press menu). */
async function longPress(row: HTMLElement) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const down = new Event('pointerdown', { bubbles: true }) as Event & { pointerType?: string; clientX?: number; clientY?: number };
    Object.assign(down, { pointerType: 'touch', clientX: 10, clientY: 10 });
    act(() => {
      row.dispatchEvent(down);
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
  } finally {
    vi.useRealTimers();
  }
}

beforeAll(async () => {
  await import('./SentenceSet');
}, 60_000);

beforeEach(() => {
  try { localStorage.removeItem('sentence-voice-pool-v1'); } catch { /* none */ }
  h.online = true;
  h.play.mockReset();
  h.track.mockReset();
  h.remake.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('🔁 New audio in the sentence long-press menu', () => {
  it('long-press → 🔁 New audio → "Making new audio…" → the sheet closes and the NEW clip plays; ▶ then uses it', async () => {
    await render();
    await longPress(rows()[0]);
    expect(byId('sentence-hide-sheet')).not.toBeNull();
    const button = byId('sentence-new-audio')!;
    expect(button.textContent).toBe('🔁 New audio');
    expect(byId('sentence-new-audio-note')!.textContent).toBe('Sounds wrong? Make this sentence’s audio again.');
    // Hide is still there, in the same sheet.
    expect(byId('sentence-hide-weird')).not.toBeNull();

    let finish!: (v: unknown) => void;
    h.remake.mockReturnValue(new Promise((r) => { finish = r; }));
    act(() => button.click());
    expect(h.remake).toHaveBeenCalledWith({ id: 's1', audio_url: 'generated/s1-sentence_old.mp3' });
    expect(byId('sentence-new-audio')!.textContent).toContain('Making new audio…');
    expect((byId('sentence-new-audio') as HTMLButtonElement).disabled).toBe(true);
    // A second tap while it works asks nothing more.
    act(() => byId('sentence-new-audio')!.click());
    expect(h.remake).toHaveBeenCalledTimes(1);

    await act(async () => { finish({ kind: 'ready', url: 'generated/s1-sentence_new.mp3' }); });
    await flush();
    expect(byId('sentence-hide-sheet')).toBeNull();
    expect(h.play).toHaveBeenCalledWith('generated/s1-sentence_new.mp3', SET[0].hanzi, '');
    expect(h.track).toHaveBeenCalledWith('study.sentence_new_audio', expect.objectContaining({ outcome: 'ready', where: 'list', ms: expect.any(Number) }));
    // ▶ on the row now plays the new clip.
    h.play.mockReset();
    act(() => (rows()[0].querySelector('.sentence-set-play') as HTMLElement).click());
    expect(h.play).toHaveBeenCalledWith('generated/s1-sentence_new.mp3', SET[0].hanzi, '');
  });

  it('a busy voice or a failure: a line in the sheet, which stays open; the old clip still plays', async () => {
    await render();
    await longPress(rows()[0]);
    h.remake.mockResolvedValueOnce({ kind: 'busy' });
    await act(async () => byId('sentence-new-audio')!.click());
    await flush();
    expect(byId('sentence-hide-sheet')).not.toBeNull();
    expect(byId('sentence-new-audio-note')!.textContent).toBe('The voice is busy — try again in a minute.');
    expect(byId('sentence-new-audio')!.textContent).toBe('🔁 New audio');
    h.remake.mockResolvedValueOnce({ kind: 'limited', message: "You've made new audio 30 times in the last hour — please wait a little before making more." });
    await act(async () => byId('sentence-new-audio')!.click());
    await flush();
    expect(byId('sentence-new-audio-note')!.textContent).toMatch(/30 times in the last hour/);
    expect(h.play).not.toHaveBeenCalled();
    expect(h.track).toHaveBeenCalledWith('study.sentence_new_audio', expect.objectContaining({ outcome: 'busy' }));
  });

  it('a voice pool of 2+ (cached from /api/auth/me): "🔁 New audio · another voice"; one voice: plain', async () => {
    const { writeSentenceVoicePool } = await import('../services/sentenceVoicePool');
    writeSentenceVoicePool({ sentence_voice_pool: 3 });
    await render();
    await longPress(rows()[0]);
    expect(byId('sentence-new-audio')!.textContent).toBe('🔁 New audio · another voice');
    act(() => (host.ownerDocument.querySelector('.sheet-footer button') as HTMLElement).click());
    writeSentenceVoicePool({ sentence_voice_pool: 1 });
    await longPress(rows()[0]);
    expect(byId('sentence-new-audio')!.textContent).toBe('🔁 New audio');
  });

  it('offline: the button is off with "Needs a connection" and nothing is asked', async () => {
    h.online = false;
    await render();
    await longPress(rows()[0]);
    const button = byId('sentence-new-audio') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(byId('sentence-new-audio-note')!.textContent).toBe('Needs a connection');
    act(() => button.click());
    expect(h.remake).not.toHaveBeenCalled();
  });
});
