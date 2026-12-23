import { describe, it, expect } from 'vitest';
import { deriveNavRole, STUDENT_ROLE } from './navRole';
import { tabsFor, activeTab, isImmersiveRoute } from './tabs';
import type { MyRelationships, TutorRelationshipWithUsers, RelationshipStatus } from '../../types';

function rel(status: RelationshipStatus): TutorRelationshipWithUsers {
  const user = { id: 'u', email: 'u@example.com', name: 'U', picture_url: null };
  return {
    id: `rel-${Math.random()}`,
    requester_id: 'a',
    recipient_id: 'b',
    requester_role: 'tutor',
    status,
    created_at: '',
    accepted_at: null,
    requester: user,
    recipient: user,
  };
}

function relationships(over: Partial<MyRelationships> = {}): MyRelationships {
  return {
    tutors: [],
    students: [],
    pending_incoming: [],
    pending_outgoing: [],
    pending_invitations: [],
    ...over,
  };
}

describe('deriveNavRole', () => {
  it('is the plain student role until relationships load', () => {
    expect(deriveNavRole({ relationships: undefined, deckCount: 3, dueCount: 5 })).toEqual(STUDENT_ROLE);
    expect(deriveNavRole({ relationships: null, deckCount: 0, dueCount: 0 }).loaded).toBe(false);
  });

  it('a student with a tutor: hasTutor, no students', () => {
    const role = deriveNavRole({ relationships: relationships({ tutors: [rel('active')] }), deckCount: 2, dueCount: 9 });
    expect(role).toEqual({ layout: 'learner', teacherApp: false, hasStudents: false, hasTutor: true, isTutorOnly: false, loaded: true, isTutorAccount: false });
  });

  it('only active relationships count', () => {
    const role = deriveNavRole({
      relationships: relationships({ students: [rel('pending'), rel('removed')], tutors: [rel('pending')] }),
      deckCount: 0,
      dueCount: 0,
    });
    expect(role.hasStudents).toBe(false);
    expect(role.hasTutor).toBe(false);
    expect(role.isTutorOnly).toBe(false);
  });

  it('tutor-only = students, no decks, nothing due', () => {
    const base = relationships({ students: [rel('active')] });
    expect(deriveNavRole({ relationships: base, deckCount: 0, dueCount: 0 }).isTutorOnly).toBe(true);
    expect(deriveNavRole({ relationships: base, deckCount: 1, dueCount: 0 }).isTutorOnly).toBe(false);
    expect(deriveNavRole({ relationships: base, deckCount: 0, dueCount: 4 }).isTutorOnly).toBe(false);
    // not while the counts are still loading — the tab set must not flash
    expect(deriveNavRole({ relationships: base, deckCount: 0, dueCount: 0, countsLoading: true }).isTutorOnly).toBe(false);
  });

  it('a tutor who also studies has both flags', () => {
    const role = deriveNavRole({
      relationships: relationships({ students: [rel('active')], tutors: [rel('active')] }),
      deckCount: 4,
      dueCount: 12,
    });
    expect(role.hasStudents).toBe(true);
    expect(role.hasTutor).toBe(true);
    expect(role.isTutorOnly).toBe(false);
    // ...and stays in the learner's app: ＋ Add in the tab bar, opens on Study
    expect(role.teacherApp).toBe(false);
    expect(tabsFor(role).map((t) => t.id)).toEqual(['study', 'chats', 'add', 'progress', 'more']);
    expect(activeTab(tabsFor(role), '/connections/1')).toBe('more');
  });

  it('"Use the app as" changes the layout, never who is connected', () => {
    const base = { relationships: relationships({ students: [rel('active')] }), deckCount: 4, dueCount: 12 };
    expect(deriveNavRole({ ...base, appMode: 'teacher' })).toMatchObject({ layout: 'teacher', teacherApp: true, isTutorOnly: false, hasStudents: true });
    expect(deriveNavRole({ ...base, accountRole: 'tutor', appMode: 'learner' })).toMatchObject({ layout: 'learner', isTutorAccount: false, isTutorOnly: false, hasStudents: true });
  });
});

describe('tabsFor', () => {
  it('student: Study · Chats · Add · Progress · More (no Tutor tab — the tutor is in Chats)', () => {
    expect(tabsFor({ layout: 'learner' }).map((t) => t.label))
      .toEqual(['Study', 'Chats', 'Add', 'Progress', 'More']);
  });

  it('the learner tab list is a copy (not shared state)', () => {
    const tabs = tabsFor({ layout: 'learner' });
    tabs.push(tabs[0]);
    expect(tabsFor({ layout: 'learner' })).toHaveLength(5);
  });

  it('the ＋ Add tab opens /add and only learners have it', () => {
    const add = tabsFor({ layout: 'learner' }).find((t) => t.id === 'add');
    expect(add?.to).toBe('/add');
    expect(add?.label).toBe('Add');
    for (const role of [{ layout: 'teacher' as const }, { layout: 'teacher_only' as const }, { layout: 'tutor_account' as const }]) {
      expect(tabsFor(role).map((t) => t.id)).not.toContain('add');
    }
  });

  it('a /connections page still lights Students for accounts with students', () => {
    expect(activeTab(tabsFor({ layout: 'teacher' }), '/connections/1')).toBe('students');
    expect(activeTab(tabsFor({ layout: 'tutor_account' }), '/connections')).toBe('students');
  });

  it('tutor-only: Students · Chats · Study · More', () => {
    expect(tabsFor({ layout: 'teacher_only' }).map((t) => t.label))
      .toEqual(['Students', 'Chats', 'Study', 'More']);
  });

  it('tutor who also studies gets Progress back', () => {
    expect(tabsFor({ layout: 'teacher' }).map((t) => t.label))
      .toEqual(['Students', 'Chats', 'Study', 'Progress', 'More']);
  });
});

describe('activeTab', () => {
  const tabs = tabsFor({ layout: 'learner' });
  it.each([
    ['/', 'study'],
    ['/study/review/abc', 'study'],
    ['/chats', 'chats'],
    ['/decks', 'more'],
    ['/decks/123', 'more'],
    ['/generate', 'more'],
    ['/search', 'more'],
    ['/connections', 'more'],
    ['/connections/1', 'more'],
    ['/connections/1/insights', 'more'],
    ['/progress/day/2026-01-01', 'progress'],
    ['/more', 'more'],
    ['/settings/sentences', 'more'],
    ['/coach', 'more'],
    ['/lesson-notes', 'more'],
    ['/add', 'add'],
    ['/chats/claude/new', 'chats'],
  ])('%s → %s', (path, id) => {
    expect(activeTab(tabs, path)).toBe(id);
  });

  it('does not light Study up on unrelated routes', () => {
    expect(activeTab(tabs, '/join/xyz')).toBeNull();
  });
});

describe('isImmersiveRoute', () => {
  it.each(['/study', '/study/', '/quests/abc', '/picture-hunt/h1', '/readers/r1', '/readers/r1/edit', '/readers/r1/print',
    '/library/l1/edit', '/lessons/l1/print', '/lessons/l1/play', '/revision', '/homework-stack', '/coach/c1/lesson/m1', '/library/catalogue/conversation', '/connections/1/chat/2', '/connections/1/chat/new', '/connections/1/chat', '/join/token', '/calls/c1', '/group-class/g1', '/homework/a1', '/tutor-notes/practice', '/clips', '/clips/c1', '/conversation', '/coach/chat/c1', '/coach/chat/c1/recap', '/coach/quick', '/chats/claude/t1', '/chats/claude/new', '/chats/claude/t1/recap', '/readers/r1/recap', '/connections/1/claude/t1', '/watch/abcdefghijk'])(
    '%s hides the bar', (p) => expect(isImmersiveRoute(p)).toBe(true),
  );
  it.each(['/', '/study/review/abc', '/quests', '/picture-hunt', '/readers', '/readers/generate', '/library', '/library/l1', '/library/catalogue',
    '/lessons', '/connections/1', '/decks', '/chats', '/more', '/settings', '/calls', '/calls/c1/review', '/group-classes', '/homework', '/tutor-notes', '/coach', '/coach/chat/c1/other', '/chats/claude/t1/other', '/connections/1/claude-chats', '/claude', '/add', '/watch', '/watch/share'])(
    '%s keeps the bar', (p) => expect(isImmersiveRoute(p)).toBe(false),
  );
});

describe('tutor account (users.role = tutor)', () => {
  it('is tutor-first even before relationships load, and whatever its decks', () => {
    expect(deriveNavRole({ relationships: undefined, deckCount: 4, dueCount: 12, accountRole: 'tutor' }).isTutorAccount).toBe(true);
    const role = deriveNavRole({ relationships: relationships(), deckCount: 4, dueCount: 12, accountRole: 'tutor' });
    expect(role).toMatchObject({ isTutorAccount: true, isTutorOnly: true, hasStudents: false });
  });

  it('gets Students · Chats · Decks · Library · More, with no Study or Progress tab', () => {
    const role = deriveNavRole({ relationships: relationships({ students: [rel('active')] }), deckCount: 2, dueCount: 5, accountRole: 'tutor' });
    expect(tabsFor(role).map((t) => t.id)).toEqual(['students', 'chats', 'decks', 'library', 'more']);
    expect(activeTab(tabsFor(role), '/library/abc')).toBe('library');
  });

  it('a deck page lights the Decks tab (not More) for a tutor account', () => {
    const tabs = tabsFor({ layout: 'tutor_account' });
    expect(activeTab(tabs, '/decks')).toBe('decks');
    expect(activeTab(tabs, '/decks/d1')).toBe('decks');
    expect(activeTab(tabs, '/generate')).toBe('decks');
    expect(activeTab(tabs, '/more')).toBe('more');
    expect(activeTab(tabs, '/settings')).toBe('more');
  });

  it('a student account is unchanged', () => {
    const role = deriveNavRole({ relationships: relationships(), deckCount: 2, dueCount: 5, accountRole: 'student' });
    expect(tabsFor(role).map((t) => t.id)).toEqual(['study', 'chats', 'add', 'progress', 'more']);
  });

  it('try pages are immersive', () => {
    expect(isImmersiveRoute('/decks/d1/try')).toBe(true);
    expect(isImmersiveRoute('/library/l1/try')).toBe(true);
    expect(isImmersiveRoute('/decks/d1')).toBe(false);
  });
});
