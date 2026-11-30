import { describe, it, expect } from 'vitest';
import {
  homeHomework,
  homeHomeworkRows,
  homeRowKind,
  homeworkRowActionConfirm,
  homeworkRowActionLabel,
  homeworkRowActions,
  homeworkRowActionToast,
  homeworkRowActionUndoable,
  homeworkRowDetail,
  isSelfAssignment,
  selfHomeworkAddedToast,
  selfHomeworkDueChoices,
  sortHomeworkItems,
  toHomeworkItems,
  SELF_RELATIONSHIP_ID,
  type HomeLesson,
  type HomeworkAssignment,
  type HomeworkEvent,
} from './index';

const TODAY = '2026-11-30';

function assignment(over: Partial<HomeworkAssignment> & Pick<HomeworkAssignment, 'id' | 'kind' | 'target_id'>): HomeworkAssignment {
  return {
    relationship_id: 'rel-1',
    tutor_id: 'tutor',
    student_id: 'me',
    batch_id: null,
    source_id: null,
    title: over.id,
    mode: 'one_off',
    due_date: TODAY,
    item_ids: null,
    item_count: 1,
    part_index: 0,
    part_count: 1,
    status: 'active',
    done_count: 0,
    completed_at: null,
    created_at: '2026-11-29T10:00:00.000Z',
    updated_at: '2026-11-29T10:00:00.000Z',
    tutor_name: '明慧老师',
    ...over,
  };
}

const self = (over: Partial<HomeworkAssignment> & Pick<HomeworkAssignment, 'id' | 'kind' | 'target_id'>) =>
  assignment({ relationship_id: SELF_RELATIONSHIP_ID, tutor_id: 'me', tutor_name: null, ...over });

const lesson = (id: string, over: Partial<HomeLesson> = {}): HomeLesson => ({
  id, title: id, created_at: '2026-11-20T00:00:00.000Z', status: 'new', locked: false, revision_due: false,
  revision: 0, due_ms: null, size: '9 exercises · ~6 min', tutor_name: null, ...over,
});

describe('self-set homework on Home', () => {
  const tutorHw = assignment({ id: 'a-tutor', kind: 'lesson', target_id: 'l-tutor', due_date: '2026-12-01' });
  const hotel = self({ id: 'a-hotel', kind: 'lesson', target_id: 'l-hotel', title: '订酒店' });

  it('his own lesson is a row only once he adds it to his homework — beside the tutor’s, marked self, no tutor', () => {
    const lessons = [lesson('l-tutor', { tutor_name: '明慧老师' }), lesson('l-hotel')];
    // Before: his own never-started lesson is not a row.
    expect(homeHomeworkRows(sortHomeworkItems(toHomeworkItems([tutorHw], [], TODAY)).todo, [], { lessons }).map((r) => r.key)).toEqual(['a-tutor']);
    // After "📌 Add to my homework": a regular row, due today, first by due date.
    const rows = homeHomeworkRows(sortHomeworkItems(toHomeworkItems([tutorHw, hotel], [], TODAY)).todo, [], { lessons });
    expect(rows.map((r) => [r.key, r.self, r.tutor_name, r.due, r.route])).toEqual([
      ['a-hotel', true, null, 'due today', '/homework/a-hotel'],
      ['a-tutor', false, '明慧老师', 'due tomorrow', '/homework/a-tutor'],
    ]);
  });

  it('the heading never says "From <tutor>" over a row he set himself', () => {
    const items = sortHomeworkItems(toHomeworkItems([tutorHw, hotel], [], TODAY)).todo;
    expect(homeHomework(items, []).heading).toBe('Homework');
    expect(homeHomework(sortHomeworkItems(toHomeworkItems([hotel], [], TODAY)).todo, []).heading).toBe('To do');
    expect(homeHomework(sortHomeworkItems(toHomeworkItems([tutorHw], [], TODAY)).todo, []).heading).toBe('From 明慧老师');
  });

  it('"Remove from my homework" (a skip) takes it out of every list — no "Skipped" section for it', () => {
    const events: HomeworkEvent[] = [
      { id: 's1', assignment_id: 'a-hotel', item_id: 'l-hotel', result: 'skip', created_at: '2026-11-30T09:00:00Z' },
      { id: 's2', assignment_id: 'a-tutor', item_id: 'l-tutor', result: 'skip', created_at: '2026-11-30T09:00:00Z' },
    ];
    const sorted = sortHomeworkItems(toHomeworkItems([tutorHw, hotel], events, TODAY));
    expect(sorted.todo).toEqual([]);
    expect(sorted.skipped.map((i) => i.assignment.id)).toEqual(['a-tutor']);
    // Undo brings it back.
    const undone = sortHomeworkItems(toHomeworkItems([hotel], [events[0], { id: 'u', assignment_id: 'a-hotel', item_id: 'l-hotel', result: 'undo', undoes: 's1', created_at: '2026-11-30T09:01:00Z' }], TODAY));
    expect(undone.todo.map((i) => i.assignment.id)).toEqual(['a-hotel']);
  });

  it('the /homework row line says "set by you" instead of a tutor', () => {
    const [item] = toHomeworkItems([hotel], [], TODAY);
    expect(isSelfAssignment(hotel)).toBe(true);
    expect(homeworkRowDetail(item, true)).toBe('mini lesson · set by you');
    expect(homeworkRowDetail(item, false)).toBe('mini lesson');
  });
});

describe('the row menu for self-set homework', () => {
  const base = { assignment_id: null, lesson_id: null, has_handwriting: false, skip_handwriting: false };

  it('a self-set row offers Remove from my homework (no confirm, Undo)', () => {
    expect(homeRowKind({ key: 'a-hotel', kind: 'lesson', self: true })).toBe('self_assignment');
    expect(homeRowKind({ key: 'a-tutor', kind: 'lesson', self: false })).toBe('assignment');
    const actions = homeworkRowActions({ ...base, kind: 'self_assignment', assignment_id: 'a1', lesson_id: 'l1', has_handwriting: true });
    expect(actions).toEqual(['remove_homework', 'skip_handwriting']);
    expect(homeworkRowActionLabel('remove_homework', 'self_assignment')).toBe('Remove from my homework');
    expect(homeworkRowActionConfirm('remove_homework', { title: 'x', tutor_name: null })).toBeNull();
    expect(homeworkRowActionToast('remove_homework', { tutor_name: null })).toBe('Removed from your homework');
    expect(homeworkRowActionUndoable('remove_homework')).toBe(true);
  });

  it('his own lesson on the Mini Lessons page offers 📌 Add to my homework first', () => {
    expect(homeworkRowActions({ ...base, kind: 'lesson', lesson_id: 'l1', can_add_to_homework: true })).toEqual(['add_to_homework', 'done_for_good', 'delete_lesson']);
    expect(homeworkRowActions({ ...base, kind: 'revision', lesson_id: 'l1', can_add_to_homework: true })).toEqual(['add_to_homework', 'done_for_good', 'delete_lesson']);
    // Not where the caller didn't ask (Home's revision rows), nor on homework.
    expect(homeworkRowActions({ ...base, kind: 'lesson', lesson_id: 'l1' })).toEqual(['done_for_good', 'delete_lesson']);
    expect(homeworkRowActions({ ...base, kind: 'assignment', assignment_id: 'a1', lesson_id: 'l1', can_add_to_homework: true })).toEqual(['skip_homework']);
    expect(homeworkRowActionLabel('add_to_homework', 'lesson')).toBe('Add to my homework');
    expect(homeworkRowActionUndoable('add_to_homework')).toBe(false);
  });
});

describe('the due-date picker', () => {
  it('Today first (the default), then tomorrow, in 3 days, in a week', () => {
    expect(selfHomeworkDueChoices(TODAY)).toEqual([
      { key: 'today', label: 'Today', date: '2026-11-30' },
      { key: 'tomorrow', label: 'Tomorrow', date: '2026-12-01' },
      { key: 'in_3_days', label: 'In 3 days', date: '2026-12-03' },
      { key: 'in_a_week', label: 'In a week', date: '2026-12-07' },
    ]);
  });
  it('the toast says when it is due', () => {
    expect(selfHomeworkAddedToast(TODAY, TODAY)).toBe('📌 Added to your homework — due today');
    expect(selfHomeworkAddedToast('2026-12-01', TODAY)).toBe('📌 Added to your homework — due tomorrow');
    expect(selfHomeworkAddedToast('2026-12-07', TODAY)).toBe('📌 Added to your homework — due in 7 days');
    expect(selfHomeworkAddedToast(null, TODAY)).toBe('📌 Added to your homework');
  });
});
