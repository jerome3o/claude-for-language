import { describe, expect, it } from 'vitest';
import { LAYOUT_TABS, appModeSummary, isTutorApp, parseAppMode, resolveAppLayout, resolveLandingPage, type AppLayoutInputs } from './appMode';

const base: AppLayoutInputs = { setting: null, accountRole: 'student', hasStudents: false, deckCount: 0, dueCount: 0, countsLoading: false };
const layout = (over: Partial<AppLayoutInputs>) => resolveAppLayout({ ...base, ...over });

describe('Automatic', () => {
  it('a learner stays a learner when they get a student', () => {
    expect(layout({ hasStudents: true, deckCount: 100, dueCount: 80 })).toBe('learner');
    // ...on a day with nothing left to study too
    expect(layout({ hasStudents: true, deckCount: 100 })).toBe('learner');
    expect(layout({ hasStudents: true, dueCount: 3 })).toBe('learner');
  });

  it('students and nothing of their own to study: the teacher layout', () => {
    expect(layout({ hasStudents: true })).toBe('teacher_only');
    expect(layout({ hasStudents: false })).toBe('learner');
  });

  it('a tutor account keeps the tutor app, whatever its decks or relationships', () => {
    for (const hasStudents of [true, false, null]) {
      expect(layout({ accountRole: 'tutor', hasStudents, deckCount: 4, dueCount: 9 })).toBe('tutor_account');
    }
  });

  it('while things load: a deck settles it, otherwise the layout last seen on this device', () => {
    expect(layout({ hasStudents: true, countsLoading: true })).toBe('learner');
    expect(layout({ hasStudents: true, countsLoading: true, lastKnown: 'teacher_only' })).toBe('teacher_only');
    expect(layout({ hasStudents: null, lastKnown: 'teacher_only' })).toBe('teacher_only');
    expect(layout({ hasStudents: true, countsLoading: true, deckCount: 1, lastKnown: 'teacher_only' })).toBe('learner');
    // the student is gone: a stale layout does not survive the relationships
    expect(layout({ hasStudents: false, countsLoading: true, lastKnown: 'teacher_only' })).toBe('learner');
    // left over from "Teacher" or the tutor role
    expect(layout({ hasStudents: true, countsLoading: true, lastKnown: 'teacher' })).toBe('learner');
    expect(layout({ hasStudents: true, countsLoading: true, lastKnown: 'tutor_account' })).toBe('learner');
  });
});

describe('an explicit choice', () => {
  it('Learner always wins, for a tutor account too', () => {
    expect(layout({ setting: 'learner', hasStudents: true })).toBe('learner');
    expect(layout({ setting: 'learner', accountRole: 'tutor', hasStudents: true })).toBe('learner');
    expect(isTutorApp('tutor', 'learner')).toBe(false);
    expect(isTutorApp('tutor', null)).toBe(true);
    expect(isTutorApp('student', 'teacher')).toBe(false);
  });

  it('Teacher puts students first and keeps Study and Progress for someone who studies', () => {
    expect(layout({ setting: 'teacher', hasStudents: true, deckCount: 100, dueCount: 80 })).toBe('teacher');
    expect(layout({ setting: 'teacher', hasStudents: true })).toBe('teacher_only');
    expect(layout({ setting: 'teacher', accountRole: 'tutor' })).toBe('tutor_account');
    expect(layout({ setting: 'teacher', countsLoading: true })).toBe('teacher');
  });

  it('unknown stored values are Automatic', () => {
    expect(parseAppMode('learner')).toBe('learner');
    for (const v of [null, undefined, '', 'tutor', 3]) expect(parseAppMode(v)).toBeNull();
  });
});

describe('landing and tabs', () => {
  it('"Start on" wins; Automatic follows the layout', () => {
    expect(resolveLandingPage('students', 'learner')).toBe('students');
    expect(resolveLandingPage(null, 'learner')).toBe('study');
    expect(resolveLandingPage(null, 'teacher')).toBe('students');
  });

  it('only the learner has ＋ Add, everyone has Chats and More', () => {
    for (const [name, tabs] of Object.entries(LAYOUT_TABS)) {
      expect(tabs.includes('add')).toBe(name === 'learner');
      expect(tabs.includes('chats')).toBe(true);
      expect(tabs[tabs.length - 1]).toBe('more');
    }
  });

  it('says what the choice does', () => {
    expect(appModeSummary('learner', 'learner')).toContain('Your students are in More');
    expect(appModeSummary(null, 'tutor_account')).toContain('tutor account');
  });
});
