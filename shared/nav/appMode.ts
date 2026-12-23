/**
 * Which app an account sees — the learner's or the teacher's (docs/ROUTES.md "Learner or teacher").
 *
 * One rule for both apps (Lab port: core `AppModes`, parity-tested): the tab bar, the page the app opens on and
 * what the menus lead with. It answers "how do I use this app", never "do I have students": who is connected
 * to whom still decides what a page about people shows.
 *
 * Settings → App → "Use the app as" stores the choice on the account (`users.app_mode`, NULL = Automatic).
 */

export type AppMode = 'learner' | 'teacher';
export const APP_MODES: readonly AppMode[] = ['learner', 'teacher'];

/** `users.app_mode`; anything unknown is Automatic (null). */
export function parseAppMode(value: unknown): AppMode | null {
  return value === 'learner' || value === 'teacher' ? value : null;
}

/** The setting's choices, in order ('' = Automatic). */
export const APP_MODE_OPTIONS: readonly { value: AppMode | ''; label: string }[] = [
  { value: '', label: 'Automatic' },
  { value: 'learner', label: 'Learner' },
  { value: 'teacher', label: 'Teacher' },
];

/**
 * - `learner`       Study · Chats · ＋ Add · Progress · More; opens on Study.
 * - `teacher`       an account that asked for Teacher and has cards of its own: Students first, Study and Progress kept.
 * - `teacher_only`  students and nothing of its own to study: Students first, no study extras.
 * - `tutor_account` users.role = 'tutor': the tutor's app (Decks and Library in the tab bar).
 */
export type AppLayout = 'learner' | 'teacher' | 'teacher_only' | 'tutor_account';

export interface AppLayoutInputs {
  /** Settings → App → "Use the app as" (null = Automatic). */
  setting: AppMode | null;
  /** users.role. */
  accountRole: string | null | undefined;
  /** At least one active student; null = the relationships are not known yet. */
  hasStudents: boolean | null;
  deckCount: number;
  dueCount: number;
  /** The device's counts are not known yet (still reading, or never synced). */
  countsLoading: boolean;
  /** The layout this device last showed this account: used while something is still loading, so tabs never flash. */
  lastKnown?: AppLayout | null;
}

export function parseAppLayout(value: unknown): AppLayout | null {
  return value === 'learner' || value === 'teacher' || value === 'teacher_only' || value === 'tutor_account' ? value : null;
}

/** A tutor account that did not ask for the learner's app. */
export function isTutorApp(accountRole: string | null | undefined, setting: AppMode | null | undefined): boolean {
  return accountRole === 'tutor' && setting !== 'learner';
}

export function resolveAppLayout(i: AppLayoutInputs): AppLayout {
  if (i.setting === 'learner') return 'learner';
  if (isTutorApp(i.accountRole, i.setting)) return 'tutor_account';
  const wantsTeacher = i.setting === 'teacher';
  // Automatic with no students can only be a learner, whatever is still loading.
  if (!wantsTeacher && i.hasStudents === false) return 'learner';
  // A deck or a due card settles it before every count is in.
  const studies = i.deckCount > 0 || i.dueCount > 0;
  if (studies) return wantsTeacher ? 'teacher' : 'learner';
  if (i.countsLoading || i.hasStudents === null) {
    const last = i.lastKnown;
    if (wantsTeacher) return last === 'teacher_only' ? last : 'teacher';
    return last === 'teacher_only' ? last : 'learner';
  }
  return 'teacher_only';
}

export type AppTabId = 'study' | 'chats' | 'add' | 'decks' | 'students' | 'library' | 'progress' | 'more';

/** The tab bar of each layout. */
export const LAYOUT_TABS: Record<AppLayout, readonly AppTabId[]> = {
  learner: ['study', 'chats', 'add', 'progress', 'more'],
  teacher: ['students', 'chats', 'study', 'progress', 'more'],
  teacher_only: ['students', 'chats', 'study', 'more'],
  tutor_account: ['students', 'chats', 'decks', 'library', 'more'],
};

export type LandingChoice = 'study' | 'students' | 'decks';

/** Where the app opens: an explicit "Start on" wins; Automatic follows the layout. */
export function resolveLandingPage(pref: string | null | undefined, layout: AppLayout): LandingChoice {
  if (pref === 'study' || pref === 'students' || pref === 'decks') return pref;
  return layout === 'learner' ? 'study' : 'students';
}

/** The one line under "Use the app as" that says what the current choice does. */
export function appModeSummary(setting: AppMode | null, layout: AppLayout): string {
  if (setting === 'learner') return 'Study first, whoever you teach. Your students are in More.';
  if (setting === 'teacher') return 'Your students first.';
  if (layout === 'tutor_account') return 'Automatic: your students first, because this is a tutor account.';
  return layout === 'learner'
    ? 'Automatic: Study first. Your students only come first while you have nothing of your own to study.'
    : 'Automatic: your students first, while you have nothing of your own to study.';
}
