/**
 * 🔁 New audio in an example sentence's long-press menu (docs/AUDIO.md "Pick the voice and speed"): the sheet offers
 * it next to Hide; a tap opens the voice + speed picker in the same sheet — voice chips (the current voice marked), a
 * speed slider starting at the card speed, ▶ Preview (a take, not the clip yet), ↻ Try again (another take; the one it
 * replaces is discarded), ✓ Use this (in the sheet's footer) → the sheet closes and the NEW clip plays (and later plays
 * of the row use it); busy / the hourly cap stay in the panel with a line; offline the button is off with "Needs a
 * connection" and nothing is asked. The analytics events carry ids / enums / counts only.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  online: true,
  play: vi.fn(),
  track: vi.fn(),
  choices: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
  discard: vi.fn(),
  adopt: vi.fn(),
  playerPlay: vi.fn(),
}));
vi.mock('../services/analytics', () => ({ track: (...a: unknown[]) => h.track(...a), trackError: vi.fn() }));
vi.mock('../contexts/NetworkContext', () => ({ useNetwork: () => ({ isOnline: h.online }) }));
vi.mock('../hooks/useAudio', () => ({
  useNoteAudio: () => ({ isPlaying: false, play: h.play }),
  resolveNoteAudioSource: async (url: string) => url,
}));
vi.mock('../utils/audioPlayback', async (orig) => ({
  ...(await orig<typeof import('../utils/audioPlayback')>()),
  createAudioPlayer: () => {
    let n = 0;
    let cur = 0;
    return {
      claim: () => (cur = ++n),
      isCurrent: (id: number) => id === cur,
      setRate: vi.fn(),
      play: (src: unknown, handlers: unknown) => h.playerPlay(src, handlers),
      stop: vi.fn(),
      dispose: vi.fn(),
    };
  },
}));
vi.mock('../hooks/useVoiceDictation', () => ({
  useVoiceDictation: () => ({
    state: { mode: 'voice', phase: 'idle', failure: null, blocked: null }, finalText: '', partialText: '', listening: false, busy: false, level: 0,
    say: vi.fn(), stop: vi.fn(), cancel: vi.fn(), retake: vi.fn(), retryUpload: vi.fn(), edit: vi.fn(), type: vi.fn(), submit: vi.fn(), canSubmit: false, reset: vi.fn(),
  }),
}));
vi.mock('../services/offlineMode', () => ({ isEffectivelyOffline: () => !h.online }));
vi.mock('../api/client', () => ({
  fetchNoteSentences: vi.fn(async () => []), deleteNoteSentenceSet: vi.fn(), API_BASE: '',
  getSentenceAudioChoices: (...a: unknown[]) => h.choices(...a),
  previewSentenceAudio: (...a: unknown[]) => h.preview(...a),
  applySentenceAudioPreview: (...a: unknown[]) => h.apply(...a),
  discardSentenceAudioPreview: (...a: unknown[]) => h.discard(...a),
}));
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
const VOICES = [
  { id: 'Chinese (Mandarin)_Radio_Host', name: 'Radio Host', gender: 'male', note: null },
  { id: 'Chinese (Mandarin)_Kind-hearted_Antie', name: 'Kind-hearted Auntie', gender: 'female', note: null },
];
vi.mock('../services/sentence-sets', () => ({
  getLocalNoteSentences: vi.fn(async () => SET),
  generateAndStoreSentenceSet: vi.fn(), putLocalNoteSentences: vi.fn(), clearLocalNoteSentences: vi.fn(), cacheSentenceAudio: vi.fn(),
  resetSentenceSetSyncCursor: vi.fn(), getSentenceExplanation: vi.fn(), getCachedTextExplanation: vi.fn(async () => null), getSentenceTranslation: vi.fn(),
  cachedSentenceTranslation: (r: { translation?: string | null }) => r.translation?.trim() || null,
  awaitSentenceAudio: vi.fn(), ensureSentenceAudio: vi.fn(), SENTENCE_AUDIO_COMING_LABEL: 'Audio coming…',
  adoptSentenceClip: (...a: unknown[]) => h.adopt(...a),
  // The real mapping, minus the network check (h.online drives it).
  sentencePickStep: async (run: (s: AbortSignal) => Promise<unknown>) => {
    if (!h.online) return { kind: 'offline' };
    try {
      return { kind: 'ready', value: await run(new AbortController().signal) };
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 503) return { kind: 'busy' };
      if (status === 429) return { kind: 'limited', message: (err as Error).message };
      return { kind: 'failed' };
    }
  },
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
  for (const f of [h.play, h.track, h.choices, h.preview, h.apply, h.discard, h.adopt, h.playerPlay]) f.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('🔁 New audio in the sentence long-press menu → pick a voice + speed', () => {
  const ready = () => {
    h.choices.mockResolvedValue({ voices: VOICES, current_voice: VOICES[0].id, current_speed: 0.6, speed: 0.8, min_speed: 0.5, max_speed: 1, step: 0.05 });
    let n = 0;
    h.preview.mockImplementation(async (_id: string, c: { voice: string; speed: number }) => ({ status: 'ready', preview_key: `generated/s1-sentence_take${++n}-r${Math.round(c.speed * 100)}.mp3`, voice: c.voice, speed: c.speed }));
    h.apply.mockImplementation(async (_id: string, key: string) => ({ status: 'ready', audio_url: key }));
    h.discard.mockResolvedValue(undefined);
    h.adopt.mockResolvedValue(undefined);
  };

  it('long-press → 🔁 New audio → voice + speed → ▶ Preview → ↻ Try again → ✓ Use this: the sheet closes and the take plays', async () => {
    ready();
    await render();
    await longPress(rows()[0]);
    expect(byId('sentence-hide-sheet')).not.toBeNull();
    const button = byId('sentence-new-audio')!;
    expect(button.textContent).toBe('🔁 New audio');
    expect(byId('sentence-new-audio-note')!.textContent).toBe('Sounds wrong? Pick a voice and a speed and make it again.');
    expect(byId('sentence-hide-weird')).not.toBeNull();

    await act(async () => button.click());
    await flush();
    expect(byId('sentence-audio-picker')).not.toBeNull();
    expect(h.choices).toHaveBeenCalledWith('s1', expect.anything());
    // The current voice is marked and chosen; the slider starts at the card speed.
    expect(byId('sentence-pick-voice-0')!.textContent).toContain('now');
    expect(byId('sentence-pick-voice-0')!.getAttribute('aria-checked')).toBe('true');
    expect(byId('sentence-pick-speed-label')!.textContent).toBe('80% · A little slow');
    // Use this is off until there is a take.
    expect((byId('sentence-pick-use') as HTMLButtonElement).disabled).toBe(true);
    // Another voice, a slower speed.
    act(() => byId('sentence-pick-voice-1')!.click());
    const slider = byId('sentence-pick-speed') as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(slider, '0.7');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(byId('sentence-pick-speed-label')!.textContent).toBe('70% · A little slow');

    await act(async () => byId('sentence-pick-preview')!.click());
    await flush();
    expect(h.preview).toHaveBeenCalledWith('s1', { voice: VOICES[1].id, speed: 0.7, discard: null }, expect.anything());
    expect(h.playerPlay).toHaveBeenCalledWith('generated/s1-sentence_take1-r70.mp3', expect.anything());
    // The sentence itself is untouched by a preview.
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.play).not.toHaveBeenCalled();

    await act(async () => byId('sentence-pick-retry')!.click());
    await flush();
    expect(h.preview).toHaveBeenLastCalledWith('s1', { voice: VOICES[1].id, speed: 0.7, discard: 'generated/s1-sentence_take1-r70.mp3' }, expect.anything());

    await act(async () => byId('sentence-pick-use')!.click());
    await flush();
    expect(h.apply).toHaveBeenCalledWith('s1', 'generated/s1-sentence_take2-r70.mp3', expect.anything());
    expect(h.adopt).toHaveBeenCalledWith({ id: 's1', audio_url: 'generated/s1-sentence_old.mp3' }, 'generated/s1-sentence_take2-r70.mp3');
    expect(byId('sentence-hide-sheet')).toBeNull();
    expect(h.play).toHaveBeenCalledWith('generated/s1-sentence_take2-r70.mp3', SET[0].hanzi, '');
    expect(h.track).toHaveBeenCalledWith('study.sentence_audio_pick', expect.objectContaining({ action: 'use', outcome: 'ready', where: 'list', voice_index: 1, speed_pct: 70, takes: 2 }));
    // The take used is never discarded.
    expect(h.discard).not.toHaveBeenCalled();
    // ▶ on the row now plays the new clip.
    h.play.mockReset();
    act(() => (rows()[0].querySelector('.sentence-set-play') as HTMLElement).click());
    expect(h.play).toHaveBeenCalledWith('generated/s1-sentence_take2-r70.mp3', SET[0].hanzi, '');
  });

  it('a busy voice or the hourly cap: a line in the panel, which stays open; Back + Cancel discards an unused take', async () => {
    ready();
    await render();
    await longPress(rows()[0]);
    await act(async () => byId('sentence-new-audio')!.click());
    await flush();
    h.preview.mockRejectedValueOnce(Object.assign(new Error('busy'), { status: 503 }));
    await act(async () => byId('sentence-pick-preview')!.click());
    await flush();
    expect(byId('sentence-pick-status')!.textContent).toBe('The voice is busy — try again in a minute.');
    h.preview.mockRejectedValueOnce(Object.assign(new Error("You've made new audio 30 times in the last hour — please wait a little before making more."), { status: 429 }));
    await act(async () => byId('sentence-pick-preview')!.click());
    await flush();
    expect(byId('sentence-pick-status')!.textContent).toMatch(/30 times in the last hour/);
    // A take, then Back without using it: the take is thrown away.
    await act(async () => byId('sentence-pick-preview')!.click());
    await flush();
    await act(async () => byId('sentence-pick-back')!.click());
    await flush();
    expect(byId('sentence-audio-picker')).toBeNull();
    expect(h.discard).toHaveBeenCalledWith('s1', expect.stringMatching(/^generated\/s1-sentence_take\d-r80\.mp3$/));
    expect(h.play).not.toHaveBeenCalled();
  });

  it('offline: the button is off with "Needs a connection" and nothing is asked', async () => {
    h.online = false;
    ready();
    await render();
    await longPress(rows()[0]);
    const button = byId('sentence-new-audio') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(byId('sentence-new-audio-note')!.textContent).toBe('Needs a connection');
    act(() => button.click());
    expect(byId('sentence-audio-picker')).toBeNull();
    expect(h.choices).not.toHaveBeenCalled();
  });
});
