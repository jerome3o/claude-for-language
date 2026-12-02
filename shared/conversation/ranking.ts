/**
 * 💬 Conversation helper × 🎧 Real voices (docs/CONVERSATION_HELPER.md "Kept audio and flashcards"):
 * a card made from a word heard in a kept conversation plays THAT conversation first — "💬 From your
 * conversation · 3 Dec" —, the other person's voice before mine. The worker's search passes the
 * conversation sources the learner's cards for this word were made in (`prefer`); this puts their
 * clips ahead of the usual order.
 */
import { isOwnVoice, type RealVoiceMatch } from '../real-voices';

/** At most this many clips from preferred sources lead; the usual mix follows. */
export const PREFERRED_CLIPS = 2;

/**
 * `ordered` (orderRealVoiceMatches' result) with up to PREFERRED_CLIPS clips of the `prefer`
 * sources first: the other person's lines (never mine — `isOwnVoice`: mine stay where the usual
 * order puts them, last), whole-word matches first, then in time order; one clip per line;
 * nothing twice; at most `limit`.
 */
export function preferSourceMatches(
  candidates: readonly RealVoiceMatch[],
  ordered: readonly RealVoiceMatch[],
  prefer: ReadonlySet<string>,
  limit: number,
): RealVoiceMatch[] {
  const lead: RealVoiceMatch[] = [];
  const segs = new Set<string>();
  const sorted = candidates
    .filter((m) => prefer.has(m.src) && !isOwnVoice(m))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.segment.start_ms - b.segment.start_ms);
  for (const m of sorted) {
    const seg = `${m.src}:${m.segment.i}`;
    if (segs.has(seg)) continue;
    segs.add(seg);
    lead.push(m);
    if (lead.length >= PREFERRED_CLIPS) break;
  }
  const out = [...lead];
  for (const m of ordered) {
    if (segs.has(`${m.src}:${m.segment.i}`)) continue;
    out.push(m);
  }
  return out.slice(0, Math.max(0, Math.floor(limit)));
}
