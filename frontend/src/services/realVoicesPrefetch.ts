/**
 * 🎧 Real voices kept ahead (docs/REAL_VOICES.md "Offline"): the searches of the coming cards' words and
 * the clips a listening card's question side would play, so the card has its real rows at once — on the
 * train too. A small budget: REAL_VOICES_PREFETCH_MAX searches a run (a search already fresh on the device
 * costs nothing), up to LISTEN_REAL_MAX short clips each.
 *
 * - In every sync (at most every 30 minutes): today's study queue (`getStudyQueue`) and the words of the
 *   active one-off homework (word lists): listening cards first (`realVoicesPrefetchNotes`).
 * - When a homework pass opens: that pass's words (`prefetchRealVoicesForNotes`).
 * Nothing while the setting is off or offline.
 */
import { db, getStudyQueue } from '../db/database';
import { readBonus } from '../utils/bonusNewCards';
import { isEffectivelyOffline } from './offlineMode';
import { cachedSearch, prefetchQuestionClips, readRealVoicesEnabled, searchRealVoices } from './realVoices';
import { passItemIds } from '@shared/homework';
import { realVoicesPrefetchNotes, REAL_VOICES_PREFETCH_MAX } from '@shared/real-voices';

const LAST_RUN_KEY = 'real-voices-prefetch-last-run';
const EVERY_MS = 30 * 60 * 1000;

const offline = () => (typeof navigator !== 'undefined' && !navigator.onLine) || isEffectivelyOffline();

/** Keep these notes' searches (and, for listening cards, their question clips) on the device. */
export async function prefetchRealVoicesForNotes(
  notes: readonly { id: string; hanzi: string; listening: boolean }[],
  budget: number = REAL_VOICES_PREFETCH_MAX,
): Promise<{ searched: number; clips: number }> {
  const out = { searched: 0, clips: 0 };
  if (!readRealVoicesEnabled() || offline()) return out;
  for (const n of notes) {
    if (out.searched >= budget) break;
    if (!n.hanzi?.trim()) continue;
    try {
      const kept = await cachedSearch(n.hanzi, n.id);
      let result = kept?.fresh ? kept.result : null;
      if (!result) {
        result = await searchRealVoices(n.hanzi, 12, n.id);
        out.searched++;
      }
      if (n.listening && result.matches.length) out.clips += await prefetchQuestionClips(result.matches);
    } catch {
      // offline / failed: the next run
    }
  }
  return out;
}

/** The sync's run (throttled): today's queue, then the active word-list homework. */
export async function prefetchRealVoicesIfDue(now = Date.now()): Promise<{ searched: number; clips: number } | null> {
  if (!readRealVoicesEnabled() || offline()) return null;
  try {
    if (now - Number(localStorage.getItem(LAST_RUN_KEY) || 0) < EVERY_MS) return null;
    localStorage.setItem(LAST_RUN_KEY, String(now));
  } catch {
    // private mode: run anyway
  }
  const queue = await getStudyQueue(undefined, readBonus(undefined));
  const cards = queue.dueCards.map((c) => ({ noteId: c.note_id, cardType: c.card_type as string }));
  const homework = await db.homeworkAssignments.where('status').equals('active').toArray().catch(() => []);
  for (const a of homework) {
    if (a.kind !== 'deck') continue;
    for (const id of passItemIds(a)) cards.push({ noteId: id, cardType: 'audio_to_hanzi' });
  }
  const listening = new Set(cards.filter((c) => c.cardType === 'audio_to_hanzi').map((c) => c.noteId));
  const ids = realVoicesPrefetchNotes(cards, [], REAL_VOICES_PREFETCH_MAX * 3);
  const notes = (await db.notes.bulkGet(ids)).filter((n): n is NonNullable<typeof n> => !!n);
  return prefetchRealVoicesForNotes(notes.map((n) => ({ id: n.id, hanzi: n.hanzi, listening: listening.has(n.id) })));
}
