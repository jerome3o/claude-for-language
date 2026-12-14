/**
 * 🎧 Real voices search (docs/REAL_VOICES.md "The index"): where a word / phrase is said in the
 * audio the learner has.
 *
 * - A one-word query (one word of the shared segmenter, or one character) reads the inverted index
 *   for that exact term: one range of the WITHOUT ROWID table, at most PER_SOURCE per source,
 *   newest sources first — one query.
 * - Any query longer than one character also reads the index for its RAREST character (the shipped
 *   frequency list) with `instr(text, query)` — phrases, and a word inside a longer word (银行 in
 *   银行卡) — after the whole-word matches.
 * Access (my podcast episodes, my Watch videos, my lessons, my own sources) is part of each query.
 * - With a card (`note_id`) made in a lesson (notes.source_call_id) or ✨ from a recording (notes.recording_ref):
 *   the moments of THAT lesson (every call of it) / recording are read first, by a query limited to its
 *   sources, and marked `preferred`.
 * (No FTS5: the tests' SQLite (sql.js) has no FTS5, and the rarest-character + instr path is one
 * indexed query too.)
 */
import { characterRank, type FrequencyIndex } from '@shared/decks/frequency';
import { segmentTexts, type SegmentDictionary } from '@shared/chinese/segment';
import { preferSourceMatches } from '@shared/conversation';
import { normalizeRealVoiceQuery, orderRealVoiceMatches, type RealVoiceKind, type RealVoiceMatch, type RealVoicePlayable, type RealVoiceSearchResult } from '@shared/real-voices';
import { codePointIndexOf, matchTimes, parseCharTimes } from './build';
import { accessSql, addedAtSql } from './store';

/** Candidates read per query before the variety cut. */
export const CANDIDATES = 240;
export const DEFAULT_LIMIT = 12;
export const MAX_LIMIT = 40;

interface HitRow {
  src: number;
  idx: number;
  char_start: number;
  word: number;
  start_ms: number;
  end_ms: number;
  text: string;
  pinyin: string | null;
  english: string | null;
  speaker: string | null;
  char_times: string | null;
  ref: string;
  kind: RealVoiceKind;
  source_id: string;
  title: string;
  label: string | null;
  playable: RealVoicePlayable;
  media_path: string | null;
  group_id: string | null;
  own_voice: number;
  segment_count: number;
  added_at: string | null;
}

/** At most this many matches per source are read (variety: one long episode never fills the list). */
export const PER_SOURCE = 6;

/**
 * `groups` > 0: only sources of those groups (bound from ?4 / ?5 on). A phrase is matched with `instr`, not
 * LIKE: D1 refuses a LIKE pattern over 50 bytes ("LIKE or GLOB pattern too complex"), i.e. any query of 17+
 * Chinese characters — Dec 2026's GET /api/real-voices 500s (a sentence card asking for its sentence).
 */
function hitSql(like: boolean, groups = 0, includeOwn = false): string {
  const first = like ? 5 : 4;
  // A preferred "group" is an event id (a lesson's call) or a whole source ref (✨ the recording a card was made from).
  const marks = Array.from({ length: groups }, (_, k) => `?${first + k}`).join(', ');
  const groupClause = groups > 0 ? ` AND (s.group_id IN (${marks}) OR s.ref IN (${marks}))` : '';
  // The learner's OWN voice (his lesson microphone, the "me" of a kept conversation) is left out unless
  // asked for: he wants to hear his tutor and real speakers, never his own halting lines (Dec 2026).
  // The recordings themselves are kept (lesson review, the source page).
  const ownClause = includeOwn
    ? ''
    : ` AND NOT (s.kind = 'call' AND EXISTS (SELECT 1 FROM call_recording_pieces op WHERE op.id = s.source_id AND op.user_id = ?2))` +
      ` AND NOT (s.kind = 'conversation' AND g.speaker = 'me')`;
  return `SELECT h.src, h.idx, h.char_start, h.word, g.start_ms, g.end_ms, g.text, g.pinyin, g.english, g.speaker, g.char_times,
      s.ref, s.kind, s.source_id, s.title, s.label, s.playable, s.media_path, s.group_id, s.segment_count, ${addedAtSql('s', '?2')} AS added_at,
      CASE WHEN s.kind = 'call' THEN EXISTS (SELECT 1 FROM call_recording_pieces op WHERE op.id = s.source_id AND op.user_id = ?2) ELSE 0 END AS own_voice
    FROM (
      SELECT t.src, t.idx, t.char_start, t.word, ROW_NUMBER() OVER (PARTITION BY t.src ORDER BY t.idx, t.char_start) AS rn
        FROM real_audio_terms t${like ? ' JOIN real_audio_segments g0 ON g0.src = t.src AND g0.idx = t.idx' : ''}
       WHERE t.term = ?1${like ? ' AND instr(g0.text, ?4) > 0' : ''}
    ) h
    JOIN real_audio_sources s ON s.rid = h.src
    JOIN real_audio_segments g ON g.src = h.src AND g.idx = h.idx
    WHERE h.rn <= ${PER_SOURCE} AND s.status = 'ready' AND ${accessSql('s', '?2')}${groupClause}${ownClause}
    ORDER BY h.src DESC, h.rn LIMIT ?3`;
}


/** The query's character the fewest segments are likely to have (highest frequency rank). */
export function rarestChar(q: string, freq: FrequencyIndex | null): string {
  const chars = Array.from(q).filter((c) => /[㐀-鿿豈-﫿]/.test(c));
  if (!freq) return chars[chars.length - 1] ?? '';
  let best = chars[0] ?? '';
  let bestRank = -1;
  for (const c of chars) {
    const r = characterRank(c, freq);
    if (r > bestRank) {
      best = c;
      bestRank = r;
    }
  }
  return best;
}

function toMatch(r: HitRow, charStart: number, len: number, exact: boolean, preferred: ReadonlySet<string>): RealVoiceMatch {
  const seg = { i: r.idx, start_ms: r.start_ms, end_ms: r.end_ms, text: r.text, pinyin: r.pinyin, english: r.english, speaker: r.speaker };
  const times = matchTimes(seg, parseCharTimes(r.char_times), charStart, charStart + len);
  return {
    id: `${r.ref}:${r.idx}:${charStart}`,
    src: r.ref,
    kind: r.kind,
    source_id: r.source_id,
    title: r.title,
    label: r.label,
    playable: r.playable,
    media_path: r.media_path,
    group_id: r.group_id,
    ...((r.group_id && preferred.has(r.group_id)) || preferred.has(r.ref) ? { preferred: true } : {}),
    // The searcher's own voice (shared/real-voices `isOwnVoice`): his own lesson microphone, or the "me" of
    // his kept conversation — every match, so no app ever plays his halting lines as a model.
    ...(Number(r.own_voice) === 1 || (r.kind === 'conversation' && r.speaker === 'me') ? { own_voice: true } : {}),
    segment_count: r.segment_count,
    added_at: r.added_at,
    segment: seg,
    char_start: charStart,
    char_end: charStart + len,
    word_start_ms: times.start_ms,
    word_end_ms: times.end_ms,
    approx: times.approx,
    exact,
  };
}

export async function searchRealVoices(
  db: D1Database,
  userId: string,
  rawQuery: string,
  opts: { limit?: number; dict: SegmentDictionary; freq: FrequencyIndex | null; preferGroups?: string[]; prefer?: ReadonlySet<string>; includeOwn?: boolean },
): Promise<RealVoiceSearchResult> {
  const q = normalizeRealVoiceQuery(rawQuery);
  const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(opts.limit ?? DEFAULT_LIMIT)));
  if (!q) return { q, matches: [], total: 0, sources: 0 };
  const len = Array.from(q).length;
  const isOneWord = len === 1 || segmentTexts(q, opts.dict).length === 1;

  const candidates: RealVoiceMatch[] = [];
  const seen = new Set<string>();
  const groups = (opts.preferGroups ?? []).filter(Boolean).slice(0, 20);
  const preferred = new Set(groups);
  // The lesson's own moments first (a common word's newest sources must never crowd them out).
  for (const g of groups.length ? [groups, []] : [[]]) {
    if (isOneWord) {
      const rows = await db.prepare(hitSql(false, g.length, opts.includeOwn)).bind(q, userId, CANDIDATES, ...g).all<HitRow>();
      for (const r of rows.results ?? []) {
        const key = `${r.src}:${r.idx}:${r.char_start}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push(toMatch(r, r.char_start, len, len > 1 || r.word === 1, preferred));
      }
    }
    if (len > 1) await phraseHits(db, userId, q, len, opts.freq, g, preferred, seen, candidates, opts.includeOwn);
  }
  const ordered = orderRealVoiceMatches(candidates, limit);
  // The hook for sources the learner's own cards came from (💬 a conversation his card was made in): first.
  const matches = opts.prefer?.size ? preferSourceMatches(candidates, ordered, opts.prefer, limit) : ordered;
  return { q, matches, total: candidates.length, sources: new Set(candidates.map((c) => c.src)).size };
}

/** Matches of a phrase / a word inside a longer word (rarest character + instr). */
async function phraseHits(
  db: D1Database,
  userId: string,
  q: string,
  len: number,
  freq: FrequencyIndex | null,
  groups: string[],
  preferred: ReadonlySet<string>,
  seen: Set<string>,
  candidates: RealVoiceMatch[],
  includeOwn = false,
): Promise<void> {
  {
    const driver = rarestChar(q, freq);
    const rows = await db.prepare(hitSql(true, groups.length, includeOwn)).bind(driver, userId, CANDIDATES, q, ...groups).all<HitRow>();
    const doneSeg = new Set<string>();
    for (const r of rows.results ?? []) {
      const segKey = `${r.src}:${r.idx}`;
      if (doneSeg.has(segKey)) continue;
      doneSeg.add(segKey);
      const at = codePointIndexOf(r.text, q);
      if (at < 0) continue;
      const key = `${r.src}:${r.idx}:${at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(toMatch(r, at, len, false, preferred));
    }
  }
}

/**
 * What a card was made from, as the "groups" its search prefers: the call ids of the lesson it was made in
 * (calls of the same lesson are one lesson: services/calls/lessons.ts), and ✨ the recording it was made
 * from (`notes.recording_ref`, a source ref — a Watch video, an upload, a podcast episode: docs/REAL_VOICES.md
 * "Flashcards from a recording"). Empty for a card made from neither, or not this user's.
 */
export async function lessonGroupsForNote(db: D1Database, userId: string, noteId: string | null | undefined): Promise<string[]> {
  if (!noteId) return [];
  const note = await db
    .prepare('SELECT n.source_call_id AS call_id, n.recording_ref FROM notes n JOIN decks d ON d.id = n.deck_id WHERE n.id = ? AND d.user_id = ?')
    .bind(noteId, userId)
    .first<{ call_id: string | null; recording_ref: string | null }>();
  const recording = note?.recording_ref ? [note.recording_ref] : [];
  if (!note?.call_id) return recording;
  const rows = await db
    .prepare('SELECT id FROM calls WHERE id = ?1 OR (lesson_id IS NOT NULL AND lesson_id = (SELECT lesson_id FROM calls WHERE id = ?1)) LIMIT 20')
    .bind(note.call_id)
    .all<{ id: string }>();
  const ids = (rows.results ?? []).map((r) => r.id);
  return [...(ids.length ? ids : [note.call_id]), ...recording];
}

/** How many indexed sources this user can hear (the empty state says "nothing indexed yet"). */
export async function countMySources(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM real_audio_sources s WHERE s.status = 'ready' AND ${accessSql('s', '?1')}`).bind(userId).first<{ n: number }>();
  return Number(row?.n ?? 0);
}
