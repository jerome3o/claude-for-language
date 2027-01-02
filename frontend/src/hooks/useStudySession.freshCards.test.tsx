/**
 * Fresh words wait (shared/decks/fresh-cards.ts; docs/STUDY_SESSION.md "Fresh words wait"): a word bumped ⚡
 * DURING a session — the sentence breakdown → explorer → "+ Add as card" → ⚡, any ⚡ — joins the session but is
 * NOT the next card: it comes once 8 other cards have been rated (or 5 min), at once when nothing else is left.
 * Jerome, Nov 2026: "I just don't want: add a card / Study today → it immediately comes up."
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { db, type LocalCard, type LocalDeck, type LocalNote } from '../db/database';
import { useStudySession } from './useStudySession';
import { _resetStudyResume } from '../services/studyResume';
import { bumpNotes } from '../services/studyBumps';
import { writeStudyBudget } from '../services/studyBudget';
import { _resetContextScenes, scenesWaiting, syncContextScenes, writeContextMode } from '../services/contextScenes';

vi.mock('../services/sentence-sets', () => ({ ensureSentenceSetForNote: vi.fn(async () => {}) }));
vi.mock('../services/sync', () => ({ syncService: { syncEvents: vi.fn(async () => {}), syncInBackground: vi.fn(), addSyncListener: vi.fn(() => () => true) } }));
vi.mock('../services/analytics', () => ({ track: vi.fn(), trackError: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DUE = Date.now() - 3_600_000;
const NOTES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];

function deck(): LocalDeck {
  return {
    id: 'deck-1', user_id: 'u1', name: 'HSK 3', description: null, new_cards_per_day: 3, secondary_cards_per_day: 6,
    request_retention: 0.9, fsrs_weights: null, learning_steps: '1 10', graduating_interval: 1, easy_interval: 4,
    relearning_steps: '10', starting_ease: 2.5, minimum_ease: 1.3, maximum_ease: 3, interval_modifier: 1,
    hard_multiplier: 1.2, easy_bonus: 1.3, maximum_interval: 36500, study_priority: 0,
    created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', _synced_at: Date.now(),
  };
}

function note(id: string, hanzi: string): LocalNote {
  return {
    id, deck_id: 'deck-1', hanzi, pinyin: 'x', english: 'y', audio_url: null, audio_provider: null, fun_facts: 'f',
    context: null, sentence_clue: 's', sentence_clue_pinyin: null, sentence_clue_translation: null,
    sentence_clue_audio_url: null, multiple_choice_options: null, pinyin_only: 0, alternatives: null,
    created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', _synced_at: Date.now(),
  } as LocalNote;
}

function reviewCard(id: string, noteId: string): LocalCard {
  return {
    id, note_id: noteId, deck_id: 'deck-1', card_type: 'hanzi_to_meaning', queue: 2, stability: 10, difficulty: 5,
    lapses: 0, learning_step: 0, ease_factor: 2.5, interval: 10, repetitions: 3, next_review_at: new Date(DUE).toISOString(),
    due_timestamp: DUE, last_reviewed_at: new Date(DUE - 10 * 86_400_000).toISOString(),
    created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', _synced_at: Date.now(),
  } as LocalCard;
}

function newSibling(id: string, noteId: string): LocalCard {
  return {
    id, note_id: noteId, deck_id: 'deck-1', card_type: 'meaning_to_hanzi', queue: 0, stability: 0, difficulty: 0,
    lapses: 0, learning_step: 0, ease_factor: 2.5, interval: 0, repetitions: 0, next_review_at: null, due_timestamp: null,
    created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', _synced_at: Date.now(),
  } as LocalCard;
}

let latest: ReturnType<typeof useStudySession>;
function Harness() {
  latest = useStudySession({ deckId: 'deck-1' });
  return null;
}

let root: Root | null = null;
async function mount() {
  const container = document.createElement('div');
  const client = new QueryClient();
  await act(async () => {
    root = createRoot(container);
    root.render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>);
  });
  await vi.waitFor(() => expect(latest.isLoading).toBe(false), { timeout: 8000 });
  await vi.waitFor(() => expect(latest.currentCard).not.toBeNull());
}

function freshCard(id: string, noteId: string, type: LocalCard['card_type']): LocalCard {
  return { ...newSibling(id, noteId), card_type: type };
}

async function rate() {
  await act(async () => { await latest.rateCard(2, 3_000); });
  return latest.currentCard?.note_id ?? null;
}

describe('⚡ during a session: the word just seen waits (fresh-cards.ts)', () => {
  beforeEach(async () => {
    _resetStudyResume();
    localStorage.clear();
    // The ⚡ mix draws 0: a bumped card that may come, comes (so "after 8" is exact).
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await Promise.all([db.decks.clear(), db.notes.clear(), db.cards.clear(), db.reviewEvents.clear(), db.studyBumps.clear()]);
    // The daily budget is spent: new cards only come in through the ⚡ pocket.
    writeStudyBudget({ new_cards_per_day: 0, secondary_cards_per_day: 0, is_default: false, set_by: null, set_by_name: null, set_at: null } as never);
    await db.decks.put(deck());
    await db.notes.bulkPut(NOTES.map((n, i) => note(`n-${n}`, '一二三四五六七八九十百千'[i])));
    await db.cards.bulkPut(NOTES.map((n) => reviewCard(`c-${n}`, `n-${n}`)));
    // Two words added earlier (not fresh: their notes are old): three NEW cards each.
    for (const [id, hanzi] of [['w1', '右侧'], ['w2', '左边']]) {
      await db.notes.put(note(`n-${id}`, hanzi));
      await db.cards.bulkPut([
        freshCard(`${id}-h`, `n-${id}`, 'hanzi_to_meaning'),
        freshCard(`${id}-m`, `n-${id}`, 'meaning_to_hanzi'),
        freshCard(`${id}-a`, `n-${id}`, 'audio_to_hanzi'),
      ]);
    }
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('a word bumped mid-session is not the next card — it comes after 8 other cards', async () => {
    await mount();
    const onScreen = latest.currentCard!.id;
    await act(async () => { await bumpNotes(['n-w1'], 'explorer'); });
    await vi.waitFor(() => expect([...latest.bumpedCardIds].some((id) => id.startsWith('w1-'))).toBe(true));
    expect(latest.currentCard!.id).toBe(onScreen); // the card on screen stays
    const seen: (string | null)[] = [];
    for (let i = 0; i < 8; i++) seen.push(await rate());
    // The card on screen + 7 more = 8 other cards rated: none of them was the word…
    expect(seen.slice(0, 7)).not.toContain('n-w1');
    // …and once the 8th is rated, it comes (the ⚡ mix, not the end of the session: reviews are left).
    expect(seen[7]).toBe('n-w1');
  });

  it('nothing else left → the fresh word comes at once (before the card just rated comes round again)', async () => {
    // One review today (no history on the device: rated, it goes into learning, due again in minutes).
    await db.cards.bulkDelete(NOTES.slice(1).map((n) => `c-${n}`));
    await mount();
    expect(latest.currentCard!.note_id).toBe('n-a');
    await act(async () => { await bumpNotes(['n-w1'], 'explorer'); });
    await vi.waitFor(() => expect([...latest.bumpedCardIds].some((id) => id.startsWith('w1-'))).toBe(true));
    expect(await rate()).toBe('n-w1');
  });

  it('two words bumped mid-session come in the order bumped, both after the gap', async () => {
    await mount();
    await act(async () => { await bumpNotes(['n-w2'], 'explorer'); });
    await new Promise((r) => setTimeout(r, 5));
    await act(async () => { await bumpNotes(['n-w1'], 'ask_claude'); });
    await vi.waitFor(() => expect([...latest.bumpedCardIds].filter((id) => id.startsWith('w')).length).toBe(2));
    const seen: (string | null)[] = [];
    for (let i = 0; i < 10; i++) seen.push(await rate());
    expect(seen.slice(0, 7).filter((n) => n?.startsWith('n-w'))).toEqual([]);
    const order = seen.filter((n) => n?.startsWith('n-w'));
    expect(order).toEqual(['n-w2', 'n-w1']);
  });

  it('a bump from before the session (an hour ago) is not fresh: mixed in at once', async () => {
    await db.studyBumps.put({
      id: 'b-old', note_id: 'n-w1', created_at: new Date(Date.now() - 3_600_000).toISOString(), source: 'homework_pass',
      bumped_by_name: null, card_types: ['hanzi_to_meaning'], planned: true, pending: null,
    });
    await mount();
    expect(latest.currentCard!.note_id).toBe('n-w1');
  });

  it('a bump made a minute before Study opened is still fresh (it survives a reload)', async () => {
    await db.studyBumps.put({
      id: 'b-new', note_id: 'n-w1', created_at: new Date(Date.now() - 60_000).toISOString(), source: 'explorer',
      bumped_by_name: null, card_types: ['hanzi_to_meaning'], planned: true, pending: null,
    });
    await mount();
    expect(latest.currentCard!.note_id).not.toBe('n-w1');
    expect(latest.bumpedCardIds.has('w1-h')).toBe(true);
  });

  it("the tutor's ⚡ is not fresh — he hasn't seen the word", async () => {
    await db.studyBumps.put({
      id: 'b-tutor', note_id: 'n-w1', created_at: new Date(Date.now() - 60_000).toISOString(), source: 'tutor',
      bumped_by_name: 'Minghui', card_types: ['hanzi_to_meaning'], planned: true, pending: null,
    });
    await mount();
    expect(latest.currentCard!.note_id).toBe('n-w1');
  });

  describe('💬 Context mode: a new listening card waits for its conversation (docs/STUDY_SESSION.md)', () => {
    let ready: boolean;
    let coming: boolean;
    let asked: string[][];
    beforeEach(async () => {
      _resetContextScenes();
      await db.contextDialogues.clear();
      [ready, coming, asked] = [false, true, []];
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      localStorage.setItem('context-scenes-v1', JSON.stringify({ version: null, active: true }));
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (!String(url).includes('/context-scenes')) throw new Error('offline');
        if (String(url).endsWith('/ensure')) {
          const { note_ids } = JSON.parse(String(init?.body)) as { note_ids: string[] };
          asked.push(note_ids);
          return new Response(JSON.stringify({ queued: 1, coming: coming ? note_ids : [] }));
        }
        return new Response(JSON.stringify({
          active: true, version: ready ? 'v2' : 'v1',
          scenes: ready ? [{ note_id: 'n-w1', word: '右侧', situation: 's', speakers: [], lines: [], image_key: 'p.png' }] : [],
        }));
      }));
      // Added and bumped an hour ago, so not fresh: without Context mode it comes first (the draws are 0).
      await db.studyBumps.put({
        id: 'b-old', note_id: 'n-w1', created_at: new Date(Date.now() - 3_600_000).toISOString(), source: 'explorer',
        bumped_by_name: null, card_types: ['audio_to_hanzi'], planned: true, pending: null,
      });
    });
    afterEach(() => _resetContextScenes());

    it('on: it stays back while it is being written, and comes once it is here', async () => {
      writeContextMode(true);
      await mount();
      expect(asked).toEqual([['n-w1']]);
      expect(latest.currentCard!.note_id).not.toBe('n-w1');
      expect(await rate()).not.toBe('n-w1');
      expect(await rate()).not.toBe('n-w1');
      ready = true;
      await syncContextScenes();
      expect(scenesWaiting().size).toBe(0);
      expect(await rate()).toBe('n-w1');
    });

    it('on, but none is on its way: it comes as it is', async () => {
      coming = false;
      writeContextMode(true);
      await mount();
      await vi.waitFor(() => expect(scenesWaiting().size).toBe(0));
      // The answer may be in before the first card is dealt or just after.
      const first = latest.currentCard!.note_id;
      expect([first, await rate()]).toContain('n-w1');
    });

    it('on, nothing else left: it comes rather than ending the session', async () => {
      await db.cards.bulkDelete(NOTES.map((n) => `c-${n}`));
      writeContextMode(true);
      await mount();
      expect(latest.currentCard!.note_id).toBe('n-w1');
    });

    it('off: straight in, and nothing is asked for', async () => {
      await mount();
      expect(latest.currentCard!.note_id).toBe('n-w1');
      expect(asked).toEqual([]);
    });
  });
});
