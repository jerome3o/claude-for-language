import { parseAppMode, resolveAppLayout, type AppLayout } from '@shared/nav/appMode';
import type { MyRelationships, UserRole } from '../../types';

/**
 * What the navigation needs to know about the account. Derived, never stored:
 * relationships come from GET /api/relationships (cached for offline boots),
 * deck and due counts from IndexedDB, "Use the app as" from the signed-in user.
 *
 * Two different questions (docs/ROUTES.md "Learner or teacher"):
 * - `layout` / `teacherApp` / `isTutorOnly` / `isTutorAccount`: how this person uses the app
 *   (tabs, landing, what a menu leads with). One rule: shared/nav/appMode.ts.
 * - `hasStudents` / `hasTutor`: who they are connected to — anything about those people.
 */
export interface NavRole {
  layout: AppLayout;
  /** The teacher's app in any form (Students comes first). */
  teacherApp: boolean;
  /** At least one active student. */
  hasStudents: boolean;
  /** At least one active tutor → Lesson Notes is worth showing. */
  hasTutor: boolean;
  /**
   * The teacher's app with nothing of its own to study: never sees the study-side
   * extras (Lesson Notes, Readers, Personal Bio, Offline audio).
   */
  isTutorOnly: boolean;
  /** False until the relationships have been fetched (or read from the cache). */
  loaded: boolean;
  /**
   * The tutor-first app of a `tutor` account (users.role, set by the admin):
   * Students · Chats · Decks · Library · More, opens on Students, no study nagging.
   * Known from the signed-in user, so it never waits for relationships.
   */
  isTutorAccount: boolean;
}

export interface NavRoleInputs {
  relationships: MyRelationships | null | undefined;
  deckCount: number;
  dueCount: number;
  /** The local counts are still loading: the layout last seen on this device stands in (no tab flash). */
  countsLoading?: boolean;
  /** users.role of the signed-in account. */
  accountRole?: UserRole | null;
  /** Settings → App → "Use the app as" (null = automatic). */
  appMode?: string | null;
  lastKnown?: AppLayout | null;
}

export const STUDENT_ROLE: NavRole = {
  layout: 'learner',
  teacherApp: false,
  hasStudents: false,
  hasTutor: false,
  isTutorOnly: false,
  loaded: false,
  isTutorAccount: false,
};

export function deriveNavRole({ relationships, deckCount, dueCount, countsLoading, accountRole, appMode, lastKnown }: NavRoleInputs): NavRole {
  const hasStudents = relationships?.students.some((r) => r.status === 'active') ?? false;
  const layout = resolveAppLayout({
    setting: parseAppMode(appMode),
    accountRole,
    hasStudents: relationships ? hasStudents : null,
    deckCount,
    dueCount,
    countsLoading: !!countsLoading,
    lastKnown,
  });
  return {
    layout,
    teacherApp: layout !== 'learner',
    hasStudents,
    hasTutor: relationships?.tutors.some((r) => r.status === 'active') ?? false,
    isTutorOnly: layout === 'tutor_account' || layout === 'teacher_only',
    loaded: !!relationships,
    isTutorAccount: layout === 'tutor_account',
  };
}
