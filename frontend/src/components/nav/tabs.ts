import { LAYOUT_TABS, type AppLayout, type AppTabId } from '@shared/nav/appMode';

export type TabId = AppTabId;

export interface TabSpec {
  id: TabId;
  label: string;
  to: string;
  /** Route prefixes that light this tab up (exact match for '/'). */
  match: string[];
}

const STUDY: TabSpec = { id: 'study', label: 'Study', to: '/', match: ['/', '/study', '/find'] };
const CHATS: TabSpec = { id: 'chats', label: 'Chats', to: '/chats', match: ['/chats'] };
/** Tutor accounts only (Minghui asked for Decks one tap away); everyone else finds Decks first in More. */
const DECKS: TabSpec = { id: 'decks', label: 'Decks', to: '/decks', match: ['/decks', '/generate', '/search'] };
const STUDENTS: TabSpec = { id: 'students', label: 'Students', to: '/connections', match: ['/connections', '/homework-library'] };
const LIBRARY: TabSpec = { id: 'library', label: 'Library', to: '/library', match: ['/library'] };
const PROGRESS: TabSpec = { id: 'progress', label: 'Progress', to: '/progress', match: ['/progress'] };
/**
 * A learner's ＋ Add tab (docs/ADD_TAB.md; Jerome, Nov 2026: "a landing page where it's super easy to
 * add a new card, super easy to ask for new content"): 📷 / ✏️ / 🎤 a word → the explorer → + Add as
 * card / ⚡ Study it today, and one tile per thing Claude can make (pages/AddPage.tsx). It took the ✦
 * Claude tab's slot — the Claude box lives on the Chats tab; `/claude` redirects there.
 */
export const ADD_TAB_PATH = '/add';
const ADD: TabSpec = { id: 'add', label: 'Add', to: ADD_TAB_PATH, match: [ADD_TAB_PATH] };
const MORE: TabSpec = {
  id: 'more',
  label: 'More',
  to: '/more',
  match: [
    // Decks moved from the tab bar into More (its first row), so a deck page lights More up —
    // except for a tutor account, whose Decks tab comes first in tabsFor and wins the tie.
    // The learner's Tutor tab is gone (Nov 2026): their tutor page is reached from the chat, and
    // connections from More → Lessons & homework → "Tutors & connections", so /connections lights More — except where
    // a Students tab comes first in tabsFor and wins the tie.
    '/more', '/connections', '/decks', '/up-next', '/plan', '/cards/held', '/generate', '/search', '/settings', '/profile', '/coach', '/analyze', '/readers', '/lessons', '/lesson-notes',
    '/quests', '/picture-hunt', '/idioms', '/meme-review', '/clips', '/audio-lessons', '/watch', '/library', '/duplicate-finder', '/admin',
  ],
};

/**
 * A learner's tabs. The Tutor tab went (Jerome, Nov 2026: "it seems like a dud page" — the tutor
 * page is the chat header's name, connections are More → Lessons & homework → "Tutors & connections"); its slot became
 * ✦ Claude, then (Nov 2026: "I don't really use this page") ＋ Add — the Claude box is on Chats.
 */
export const LEARNER_TABS: readonly TabSpec[] = [STUDY, CHATS, ADD, PROGRESS, MORE];

const TABS: Record<TabId, TabSpec> = {
  study: STUDY, chats: CHATS, add: ADD, decks: DECKS, students: STUDENTS, library: LIBRARY, progress: PROGRESS, more: MORE,
};

/**
 * The tab bar of the account's layout (LAYOUT_TABS in shared/nav/appMode.ts):
 *   learner        Study · Chats · ＋ Add · Progress · More — also a learner who has students
 *   teacher        Students · Chats · Study · Progress · More
 *   teacher_only   Students · Chats · Study · More
 *   tutor_account  Students · Chats · Decks · Library · More
 * Decks are also the first row of More (and Home's "See all").
 */
export function tabsFor({ layout }: { layout: AppLayout }): TabSpec[] {
  return LAYOUT_TABS[layout].map((id) => TABS[id]);
}

/** Which tab is active for a pathname (the longest matching prefix wins). */
export function activeTab(tabs: TabSpec[], pathname: string): TabId | null {
  let best: { id: TabId; len: number } | null = null;
  for (const tab of tabs) {
    for (const prefix of tab.match) {
      const hit = prefix === '/'
        ? pathname === '/'
        : pathname === prefix || pathname.startsWith(prefix + '/');
      if (hit && (!best || prefix.length > best.len)) best = { id: tab.id, len: prefix.length };
    }
  }
  return best?.id ?? null;
}

/**
 * Routes that take over the whole screen: no header, no tab bar. `/study`
 * itself is immersive (a session is running).
 */
const IMMERSIVE = [
  /^\/study\/?$/,
  /^\/quests\/[^/]+\/?$/,
  /^\/picture-hunt\/[^/]+\/?$/,
  /^\/audio-lessons\/[^/]+\/?$/,
  /^\/readers\/(?!generate$)[^/]+(\/(edit|print|recap))?\/?$/,
  /^\/library\/[^/]+\/(edit|print|try)\/?$/,
  /^\/library\/catalogue\/[^/]+\/?$/,
  /^\/decks\/[^/]+\/try\/?$/,
  /^\/lessons\/[^/]+\/(edit|print|play)\/?$/,
  // 🔁 Today's revision (docs/STUDY_SESSION.md "Today's revision"): the lesson player.
  /^\/revision\/?$/,
  // 📚 The homework stack (docs/HOMEWORK.md "Homework stack (experimental)"): one exercise per card.
  /^\/homework-stack\/?$/,
  /^\/coach\/[^/]+\/lesson\/[^/]+\/?$/,
  /^\/coach\/quick\/?$/,
  /^\/connections\/[^/]+\/chat(\/|$)/,
  /^\/connections\/[^/]+\/claude\/[^/]+\/?$/,
  /^\/join\//,
  /^\/calls\/[^/]+\/?$/,
  /^\/group-class\/[^/]+\/?$/,
  /^\/homework\/[^/]+\/?$/,
  /^\/tutor-notes\/practice\/?$/,
  /^\/clips(\/[^/]+)?\/?$/,
  /^\/vr\/?$/,
  /^\/vr\/worlds\/[^/]+\/?$/,
  /^\/phone\/[^/]+\/?$/,
  // 📅 Dates by ear (docs/DATES_GAME.md): a timed round — its own chrome.
  /^\/practice\/dates\/?$/,
  // 🤝 Games in person (docs/IN_PERSON_GAMES.md): one game.
  /^\/in-person\/[^/]+\/?$/,
  // 🎉 Party games (docs/PARTY_GAMES.md): one party.
  /^\/party-games\/[^/]+\/?$/,
  // 🎧 Tone ear (docs/TONES.md): quick-fire listening — its own chrome.
  /^\/practice\/tones(\/misheard)?\/?$/,
  // 🗺️ China map (docs/GEOGRAPHY.md): the map + input — its own chrome.
  /^\/practice\/geography\/?$/,
  // 💬 Conversation helper: the live screen (dark, phone on the table).
  /^\/conversation\/?$/,
  // 📺 Watch (docs/WATCH.md): the player.
  /^\/watch\/(?!share$)[^/]+\/?$/,
  /^\/coach\/chat\/[^/]+(\/recap)?\/?$/,
  /^\/chats\/claude\/[^/]+(\/recap)?\/?$/,
];

export function isImmersiveRoute(pathname: string): boolean {
  return IMMERSIVE.some((re) => re.test(pathname));
}
