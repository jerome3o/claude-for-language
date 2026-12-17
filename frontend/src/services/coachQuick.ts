/**
 * Jev in the Coach, the device side (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"; rules in
 * shared/coach/quick.ts):
 * - the Coach's mode (Full | ⚡ Quick), remembered per device (localStorage);
 * - the current Quick check chain, kept on this device so leaving and coming back finds it (never synced: a Quick
 *   check is practice — nothing is stored on the server but the cached reads / help) — unless it is stale
 *   (`quickStale`: over an hour since the last try), when the screen opens on a fresh page (`openQuickChain`);
 * - ✏️ Check's instant read fired the moment he taps (in parallel with starting Claude's check);
 * - `POST /api/coach/quick-help` (💡 hints, Explain, the answer), once per (attempt, pills) a session.
 */
import { coachInstantRequest, emptyQuickChain, parseCoachMode, parseQuickChain, quickStale, quickTouch, type CoachMode, type QuickChain, type QuickHelp } from '@shared/coach/quick';
import { parseInstantResult } from '@shared/instant-feedback';
import { API_BASE, getAuthHeaders } from '../api/client';
import { getInstantFeedback } from '../api/instantFeedback';

const MODE_KEY = 'coach-mode-v1';
const CHAIN_KEY = 'coach-quick-chain-v1';
const MEANING_KEY = 'coach-quick-meaning-v1';

export function getCoachMode(): CoachMode {
  try {
    return parseCoachMode(localStorage.getItem(MODE_KEY));
  } catch {
    return 'full';
  }
}

export function setCoachMode(mode: CoachMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Private mode: the switch still works for this visit.
  }
}

export function loadQuickChain(): QuickChain {
  try {
    const raw = localStorage.getItem(CHAIN_KEY);
    return raw ? parseQuickChain(JSON.parse(raw), parseInstantResult) : emptyQuickChain();
  } catch {
    return emptyQuickChain();
  }
}

export function saveQuickChain(chain: QuickChain): void {
  try {
    localStorage.setItem(CHAIN_KEY, JSON.stringify(chain));
  } catch {
    // Not kept: fine.
  }
}

/**
 * What the Quick check screen opens on: the stored chain + meaning, or — when the chain is stale — a fresh page (both
 * cleared on the device; `wiped` = what was cleared, for `coach.quick_fresh { reason: 'stale_open' }`).
 */
export function openQuickChain(now = Date.now()): { chain: QuickChain; meaning: string; wiped: { attempts: number; hints: number } | null } {
  const chain = loadQuickChain();
  if (!quickStale(chain, now)) return { chain, meaning: loadQuickMeaning(), wiped: null };
  const fresh = quickTouch(emptyQuickChain(), now);
  saveQuickChain(fresh);
  saveQuickMeaning('');
  return { chain: fresh, meaning: '', wiped: { attempts: chain.attempts.length, hints: chain.hints.length } };
}

export function loadQuickMeaning(): string {
  try {
    return localStorage.getItem(MEANING_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveQuickMeaning(meaning: string): void {
  try {
    if (meaning.trim()) localStorage.setItem(MEANING_KEY, meaning);
    else localStorage.removeItem(MEANING_KEY);
  } catch {
    // Not kept: fine.
  }
}

/** When ✏️ Check was tapped for a sentence (the instant line's `ms`). */
const tappedAt = new Map<string, number>();

/** ✏️ Check: start the instant read now, alongside Claude's check (never throws, nothing when offline). */
export function prefetchCoachInstant(text: string, spoken: boolean): void {
  const req = coachInstantRequest(text, { spoken });
  if (!req) return;
  tappedAt.set(req.answer, Date.now());
  void getInstantFeedback(req);
}

export function coachInstantTappedAt(text: string): number | null {
  return tappedAt.get(text.trim()) ?? null;
}

/** The help could not be had: `offline` = no connection. */
export class QuickHelpUnavailable extends Error {
  constructor(message: string, readonly offline = false) { super(message); }
}

const helps = new Map<string, Promise<{ help: QuickHelp; cached: boolean }>>();

export interface QuickHelpRequest {
  text: string;
  meaning?: string;
  pills?: string[];
  input?: 'spoken' | 'typed';
}

/** ⚡ Quick check's help for one attempt (hints, Explain, the answer). Throws QuickHelpUnavailable. */
export function getQuickHelp(req: QuickHelpRequest): Promise<{ help: QuickHelp; cached: boolean }> {
  const key = JSON.stringify([req.text.trim(), req.meaning ?? '', [...(req.pills ?? [])].sort()]);
  const hit = helps.get(key);
  if (hit) return hit;
  const p = (async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new QuickHelpUnavailable('offline', true);
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/api/coach/quick-help`, {
          method: 'POST',
          credentials: 'include',
          headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify(req),
        });
      } catch {
        throw new QuickHelpUnavailable('network', true);
      }
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { help?: QuickHelp; cached?: boolean } | null;
        const help = body?.help;
        if (help && typeof help.explanation === 'string' && Array.isArray(help.hints) && help.hints.length === 3) return { help, cached: body?.cached === true };
        throw new QuickHelpUnavailable('bad reply');
      }
      const err = (await res.json().catch(() => ({}))) as { retryable?: boolean };
      if (res.status === 503 && err.retryable && attempt === 0) continue;
      throw new QuickHelpUnavailable(`HTTP ${res.status}`);
    }
    throw new QuickHelpUnavailable('busy');
  })();
  helps.set(key, p);
  p.catch(() => helps.delete(key));
  return p;
}
