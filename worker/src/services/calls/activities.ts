/**
 * In-call activities' results (shared/call-activities): the CallRoom upserts one
 * row per session in `call_activities` (migration 0094); the review page and the
 * homework agent read them per lesson.
 */

import { activitySummary, type ActivitySession, type ActivitySummary } from '@shared/call-activities';

export interface CallActivityResult {
  id: string;
  call_id: string;
  activity_id: string;
  kind: string;
  title: string;
  started_by: string | null;
  started_at: number;
  updated_at: number;
  summary: ActivitySummary;
}

/** Keep (or update) a session's summary. Nothing is written for a session nobody played yet. */
export async function saveActivityResult(
  db: D1Database,
  session: ActivitySession,
  where: { callId: string; lessonId: string | null; relationshipId: string | null; startedBy: string | null },
): Promise<boolean> {
  const summary = activitySummary(session);
  if (summary.played === 0 && !summary.finished) return false;
  await db
    .prepare(
      `INSERT INTO call_activities (id, call_id, lesson_id, relationship_id, activity_id, kind, title, started_by, started_at, updated_at, summary_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, summary_json = excluded.summary_json`,
    )
    .bind(session.session_id, where.callId, where.lessonId, where.relationshipId, session.spec.id, session.spec.kind, session.spec.title, where.startedBy, session.started_at, session.updated_at, JSON.stringify(summary))
    .run();
  return true;
}

/** Every activity played in these calls, oldest first. */
export async function listCallActivities(db: D1Database, callIds: string[]): Promise<CallActivityResult[]> {
  if (callIds.length === 0) return [];
  const marks = callIds.map(() => '?').join(',');
  const rows = await db
    .prepare(`SELECT id, call_id, activity_id, kind, title, started_by, started_at, updated_at, summary_json FROM call_activities WHERE call_id IN (${marks}) ORDER BY started_at`)
    .bind(...callIds)
    .all<Omit<CallActivityResult, 'summary'> & { summary_json: string }>();
  const out: CallActivityResult[] = [];
  for (const { summary_json, ...r } of rows.results ?? []) {
    try {
      out.push({ ...r, summary: JSON.parse(summary_json) as ActivitySummary });
    } catch {
      /* a broken row is skipped */
    }
  }
  return out;
}

/** The tutor of a relationship (null for a solo call / unknown). */
export async function relationshipTutor(db: D1Database, relationshipId: string | null): Promise<string | null> {
  if (!relationshipId) return null;
  const rel = await db
    .prepare('SELECT requester_id, recipient_id, requester_role FROM tutor_relationships WHERE id = ?')
    .bind(relationshipId)
    .first<{ requester_id: string; recipient_id: string; requester_role: string }>();
  if (!rel) return null;
  return rel.requester_role === 'tutor' ? rel.requester_id : rel.recipient_id;
}

/** The activities as text for the homework agent's notes ("IN-CALL ACTIVITIES"). */
export function activitiesNotes(results: Pick<CallActivityResult, 'summary'>[], max = 6000): string {
  const parts: string[] = [];
  for (const { summary: s } of results) {
    const score = s.scored > 0 ? ` — ${s.correct}/${s.scored} right` : '';
    parts.push(`"${s.title}" (${s.kind}; ${s.played} of ${s.total_rounds} rounds played${score}${s.finished ? '' : ', not finished'})`);
    parts.push(`Roles: ${s.roles.join('; ')}`);
    if (s.arrange) {
      parts.push(`Scene: ${s.arrange.scene}; ${s.arrange.items_right}/${s.arrange.items_total} things put in the right place over ${s.arrange.rounds} round(s); position words used: ${s.arrange.words.join(' ') || '—'}`);
    }
    if (s.numbers) {
      parts.push(`Numbers (heard and typed; levels: ${s.numbers.level}): ${s.numbers.right}/${s.numbers.tried} right over ${s.numbers.rounds} round(s); missed: ${s.numbers.missed.join(' | ') || '—'}`);
    }
    if (s.booking) {
      parts.push(`Booking by phone (${s.booking.venue}): ${s.booking.fields_right}/${s.booking.fields_total} details booked right over ${s.booking.calls} call(s); what got lost on the phone: ${s.booking.missed.join(' ') || '—'}`);
    }
    if (s.meet) {
      parts.push(`Let's meet (the student invited a friend out in Chinese — day, time, place, where exactly to meet; the friend's diary sometimes clashed): ${s.meet.fields_right}/${s.meet.fields_total} details agreed right over ${s.meet.rounds} level(s); diary clashes sorted out: ${s.meet.clashes_solved}/${s.meet.clashes}; what got lost: ${s.meet.missed.join(' ') || '—'}`);
    }
    if (s.errand) {
      parts.push(`Real-life errand (${s.errand.venue === 'didi' ? 'calling a Didi' : s.errand.venue === 'hotel' ? 'hotel check-in / check-out' : s.errand.venue}): ${s.errand.fields_right}/${s.errand.fields_total} details right over ${s.errand.tasks} task(s) — the student gave his details and noted what he heard; what got lost: ${s.errand.missed.join(' ') || '—'}`);
    }
    if (s.haggle) {
      parts.push(`Haggling (${s.haggle.market}): ${s.haggle.deals} deal(s) over ${s.haggle.rounds} thing(s), ${s.haggle.on_target} at or under the aim, ${s.haggle.walked} walk-away(s); on average ${s.haggle.avg_pct}% of the way down to the vendor's lowest price`);
    }
    if (s.bill) {
      parts.push(`Fighting to pay the bill: ${s.bill.won}/${s.bill.rounds} situation(s) ended the way the student wanted; ${s.bill.used}/${s.bill.total} strategies pulled off in Chinese: ${s.bill.phrases.join(' ') || '—'}`);
    }
    if (s.scenario) {
      parts.push(`Scenario game (${s.scenario.category}): ${s.scenario.fields_right}/${s.scenario.fields_total} details right over ${s.scenario.rounds} round(s), ${s.scenario.stars} star(s) — each side asked for what was on the other's secret card and noted it down; what got lost: ${s.scenario.missed.join(' ') || '—'}`);
    }
    if (s.showme) {
      parts.push(`Show me (listening — the student heard instructions in Chinese and did them): ${s.showme.right}/${s.showme.total} done right over ${s.showme.rounds} level(s); missed: ${s.showme.missed.join(' ') || '—'}`);
    }
    if (s.shop) {
      parts.push(`Shopkeeper (buying real things priced in Chinese, haggling): ${s.shop.done}/${s.shop.rounds} trip(s) with everything on the list bought within budget; on average ${s.shop.avg_off}% off the first prices`);
    }
    if (s.draw) {
      parts.push(`Draw what I say (the student described a picture in Chinese, the other drew it): ${s.draw.right}/${s.draw.total} details came out right over ${s.draw.rounds} picture(s); what got lost: ${s.draw.missed.join(' · ') || '—'}`);
    }
    if (s.twenty) {
      parts.push(`Twenty questions (asking yes / no questions in Chinese): ${s.twenty.won}/${s.twenty.rounds} secret(s) guessed${s.twenty.won > 0 ? `, ${s.twenty.questions} question(s) for those` : ''}: ${s.twenty.secrets.join(' ') || '—'}`);
    }
    for (const l of s.lines) parts.push(`- ${l}`);
  }
  const text = parts.join('\n');
  return text.length > max ? `${text.slice(0, max)}\n[… cut for length …]` : text;
}
