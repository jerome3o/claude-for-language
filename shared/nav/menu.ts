/**
 * THE list behind More, Settings and their search, in both apps (docs/ROUTES.md "More and Settings"; Lab port core
 * `AppMenu`, parity-tested). A new feature or setting is ONE entry here: it then has its place in a group, turns up
 * in the search and may become a shortcut. Each thing lives in one place; keywords are how else someone would call it.
 *
 * - `MENU_ITEMS`: what More's groups hold (and the tabs, which only the search shows).
 * - `SETTINGS`: every setting, in the order its category page shows it. Each app maps the id to its control
 *   (web `pages/settings/settingViews.tsx`, Lab `ui/settings/SettingViews.kt`; both tested to cover the list).
 */
import { LAYOUT_TABS, type AppLayout } from './appMode';

export type MenuApp = 'web' | 'lab';

/** Who sees an entry. */
export type MenuRule =
  | 'all'
  /** Not in the tutor account's app: the learner's practice. */
  | 'learner'
  /** Anyone with cards of their own to study (not a teacher-only account). */
  | 'studies'
  /** The tutor's readers to share, or a learner's own. */
  | 'readers'
  /** Has students, uses the teacher's app, is an admin or has lessons in the library. */
  | 'teaching'
  /** The Students page under its own name (it is a tab in the teacher's app). */
  | 'my_students'
  /** Tutors & connections: someone without a students page. */
  | 'no_students';

export type MenuGroupId = 'decks' | 'lessons' | 'games' | 'listen' | 'claude' | 'teaching';

export interface MenuGroup {
  id: MenuGroupId;
  icon: string;
  label: string;
}

/** More's groups, in order; each opens `/more/<id>`. */
export const MENU_GROUPS: readonly MenuGroup[] = [
  { id: 'lessons', icon: '📒', label: 'Lessons & homework' },
  { id: 'decks', icon: '🗃️', label: 'Decks & words' },
  { id: 'listen', icon: '🎧', label: 'Watch & listen' },
  { id: 'games', icon: '🎮', label: 'Games & practice' },
  { id: 'claude', icon: '✦', label: 'Claude & tools' },
  { id: 'teaching', icon: '🏫', label: 'Teaching' },
];

export interface MenuItem {
  id: string;
  /** `tab`: a tab of the app, found by the search only. `top`: a row of More itself. */
  group: MenuGroupId | 'tab' | 'top';
  icon: string;
  label: string;
  /** Its Chinese name, shown after the label. */
  zh?: string;
  /** One short line, only where the name does not say it. */
  desc?: string;
  /** In-app path. */
  to: string;
  /** A public page of the web app: a full page load (the Lab app opens the browser). */
  external?: boolean;
  /** Early or experimental: under "Experiments" at the end of its group. */
  experiment?: boolean;
  show?: MenuRule;
  /** Only in this app. */
  app?: MenuApp;
  keywords?: string;
}

export const MENU_ITEMS: readonly MenuItem[] = [
  // Tabs: the search knows them, no menu repeats them.
  { id: 'study', group: 'tab', icon: '📖', label: 'Study', to: '/', keywords: 'home review today cards due 学习 复习' },
  { id: 'chats', group: 'tab', icon: '💬', label: 'Chats', to: '/chats', keywords: 'messages tutor inbox 聊天 消息' },
  { id: 'add', group: 'tab', icon: '➕', label: 'Add a word', to: '/add', keywords: 'new card create photo camera ocr 添加 生词', show: 'learner' },
  { id: 'progress', group: 'tab', icon: '📊', label: 'Progress', to: '/progress', keywords: 'stats statistics streak history mastered 进度 统计', show: 'studies' },

  { id: 'profile', group: 'top', icon: '👤', label: 'Profile', to: '/profile', keywords: 'name photo picture avatar about me bio time zone timezone gender 个人资料 头像' },
  { id: 'my-students', group: 'top', icon: '👥', label: 'My students', to: '/connections', show: 'my_students', keywords: 'student teach dashboard invite 学生' },

  // Lessons & homework
  { id: 'homework', group: 'lessons', icon: '✅', label: 'Homework', to: '/homework', show: 'studies', keywords: 'assignment due stack 作业' },
  { id: 'calendar', group: 'lessons', icon: '🗓️', label: 'Lesson calendar', desc: 'When you’re both free, and booked lessons', to: '/calendar', keywords: 'schedule book lesson time free availability time zone timezone travel week 日历 约课 时间' },
  { id: 'calls', group: 'lessons', icon: '📹', label: 'Video calls', to: '/calls', keywords: 'lesson live whiteboard board transcript recording zoom 视频 上课' },
  { id: 'lessons', group: 'lessons', icon: '🎓', label: 'Mini lessons', to: '/lessons', show: 'learner', keywords: 'exercise grammar revision 小课' },
  { id: 'readers', group: 'lessons', icon: '📚', label: 'Readers', to: '/readers', show: 'readers', keywords: 'story stories graded reading book 阅读 故事' },
  { id: 'tutor-notes', group: 'lessons', icon: '🗒', label: 'Tutor notes', desc: 'Comments on your recordings and flagged cards', to: '/tutor-notes', show: 'studies', keywords: 'feedback flags recordings comments 批注' },
  { id: 'lesson-notes', group: 'lessons', icon: '📝', label: 'Lesson notes', desc: 'What you wrote down or your tutor sent', to: '/lesson-notes', show: 'studies', keywords: 'paste notes 笔记' },
  { id: 'connections', group: 'lessons', icon: '🤝', label: 'Tutors & connections', to: '/connections', show: 'no_students', keywords: 'tutor teacher invite request connect 老师' },

  // Decks & words
  { id: 'decks', group: 'decks', icon: '🗃️', label: 'Decks', to: '/decks', keywords: 'cards flashcards folders vocabulary import export anki 卡组' },
  { id: 'up-next', group: 'decks', icon: '↑', label: 'Up next', desc: 'The words you learn next', to: '/up-next', show: 'learner', keywords: 'queue order bump new words' },
  { id: 'find', group: 'decks', icon: '🔍', label: 'Find a card', to: '/find', show: 'learner', keywords: 'search word lookup 查找' },
  { id: 'held', group: 'decks', icon: '⏸️', label: 'Suspended & snoozed', desc: 'Cards you took out of study for now', to: '/cards/held', show: 'learner', keywords: 'pause paused hold leech unsuspend' },
  { id: 'duplicates', group: 'decks', icon: '🪞', label: 'Duplicate finder', desc: 'Words that are in more than one deck', to: '/duplicate-finder', keywords: 'duplicates double same' },
  { id: 'idioms', group: 'decks', icon: '📜', label: 'Idioms', zh: '成语', desc: 'The story behind each one', to: '/idioms', experiment: true, keywords: 'chengyu saying proverb' },

  // Watch & listen
  { id: 'podcasts', group: 'listen', icon: '🎙', label: 'Podcasts', to: '/podcasts', app: 'lab', keywords: 'listen episode 播客' },
  { id: 'watch', group: 'listen', icon: '📺', label: 'Watch', zh: '追剧', desc: 'Chinese TV, line by line', to: '/watch', keywords: 'video youtube tv drama subtitles transcript 电视' },
  { id: 'audio-lessons', group: 'listen', icon: '🎧', label: 'Audio lessons', desc: 'For the train, or falling asleep', to: '/audio-lessons', show: 'learner', keywords: 'listening sleep feed 听力' },
  { id: 'my-audio', group: 'listen', icon: '🎵', label: 'My audio', desc: 'Your own files, transcribed', to: '/my-audio', keywords: 'upload mp3 file transcribe real voices 录音' },
  { id: 'clips', group: 'listen', icon: '🎬', label: 'Clips', desc: 'Short vertical videos on your words', to: '/clips', show: 'learner', experiment: true, keywords: 'short video tiktok 短视频' },
  { id: 'meme-review', group: 'listen', icon: '🌀', label: 'Meme review', zh: '梗', desc: 'What the Chinese internet said this month', to: '/meme-review', experiment: true, keywords: 'internet slang news' },

  // Games & practice
  { id: 'china-map', group: 'games', icon: '🗺️', label: 'China map', zh: '中国地图', to: '/practice/geography', show: 'learner', keywords: 'geography province city provinces cities 地理' },
  { id: 'tone-ear', group: 'games', icon: '👂', label: 'Tone ear', zh: '听声调', desc: 'Hear a word, tap which one', to: '/practice/tones', show: 'learner', keywords: 'tones listening pitch 声调 misheard' },
  { id: 'dates', group: 'games', icon: '📅', label: 'Dates by ear', zh: '听日期', to: '/practice/dates', keywords: 'numbers calendar listening' },
  { id: 'strokes', group: 'games', icon: '✍️', label: 'Write characters', zh: '写汉字', to: '/practice/strokes', show: 'learner', keywords: 'stroke order handwriting hanzi draw 笔顺' },
  { id: 'mahjong', group: 'games', icon: '🀄', label: 'Mahjong', zh: '麻将', to: '/mahjong', keywords: 'majiang game bots 胡牌 hupai money 算钱' },
  { id: 'in-person', group: 'games', icon: '🎲', label: 'Games in person', desc: 'For two people on two phones', to: '/in-person', keywords: 'qr code together party friend' },
  { id: 'party', group: 'games', icon: '🎉', label: 'Family party games', desc: 'With people who speak no Chinese', to: '/party-games', keywords: 'family friends english kids remote control bad subtitles guess qr code together' },
  { id: 'picture-hunt', group: 'games', icon: '🔎', label: 'Picture hunt', zh: '看图找词', to: '/picture-hunt', show: 'learner', keywords: 'image vocabulary' },
  { id: 'phone', group: 'games', icon: '📱', label: 'Phone practice', zh: '手机练习', desc: 'Everyday tasks on a Chinese phone', to: '/phone', keywords: 'app train order food taxi simulator' },
  { id: 'map-quiz', group: 'games', icon: '🌍', label: 'Map quiz', desc: 'A public daily quiz to share', to: '/maps', external: true, show: 'learner', keywords: 'countries india usa brazil geography' },
  { id: 'quests', group: 'games', icon: '🏝️', label: 'Quests', desc: 'Follow instructions in a tiny world', to: '/quests', show: 'learner', experiment: true, keywords: 'game world adventure' },
  { id: 'vr', group: 'games', icon: '🥽', label: 'VR', desc: 'Study in a headset', to: '/vr', show: 'learner', app: 'web', experiment: true, keywords: 'headset quest webxr virtual reality' },
  { id: 'vr-worlds', group: 'games', icon: '🌏', label: 'VR worlds', zh: '语言世界', to: '/vr/worlds', show: 'learner', app: 'web', experiment: true, keywords: 'headset kitchen virtual reality' },

  // Claude & tools
  { id: 'ask-claude', group: 'claude', icon: '✦', label: 'Ask Claude / Coach', desc: 'Ask, check or translate a sentence', to: '/chats?compose=1', keywords: 'ai question check correct translate grammar explain coach' },
  { id: 'claude-chats', group: 'claude', icon: '💬', label: 'Claude conversations', desc: 'What you asked about your cards', to: '/claude-chats', show: 'studies', keywords: 'history ai asked' },
  { id: 'analyze', group: 'claude', icon: '🧩', label: 'Sentence breakdown', desc: 'Split a sentence into words', to: '/analyze', keywords: 'analyse analyze parse segment grammar' },
  { id: 'conversation', group: 'claude', icon: '🗣️', label: 'Conversation helper', desc: 'New words pop up while you talk with someone', to: '/conversation', show: 'learner', experiment: true, keywords: 'live talk speak transcribe subtitles' },

  // Teaching
  { id: 'students', group: 'teaching', icon: '👥', label: 'Students', to: '/connections', show: 'teaching', keywords: 'student dashboard progress homework invite 学生' },
  { id: 'library', group: 'teaching', icon: '🗂️', label: 'Lesson library', to: '/library', show: 'teaching', keywords: 'assign lessons mini 课程库' },
  { id: 'catalogue', group: 'teaching', icon: '🧭', label: 'Exercise catalogue', desc: 'Every exercise type, with a sample', to: '/library/catalogue', show: 'teaching', keywords: 'catalog types samples' },
  { id: 'group-class', group: 'teaching', icon: '🧪', label: 'Group class', desc: 'A few students on one call', to: '/group-classes', show: 'teaching', app: 'web', experiment: true, keywords: 'class several' },
];

export type SettingsCategoryId = 'study' | 'cards' | 'lessons' | 'listening' | 'chat' | 'notifications' | 'app' | 'account' | 'advanced';

export interface SettingsCategory {
  id: SettingsCategoryId;
  icon: string;
  label: string;
  /** What is inside, in a few words (an app may show the current values instead). */
  hint: string;
}

/** Settings, in order; each opens `/settings/<id>`. */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  { id: 'study', icon: '📆', label: 'Study', hint: 'New cards a day · Order · Today’s plan' },
  { id: 'cards', icon: '🃏', label: 'Cards & answers', hint: 'Hard mode · Tones · Sentences' },
  { id: 'lessons', icon: '📒', label: 'Lessons & homework', hint: 'Revision · Hard mode · Handwriting' },
  { id: 'listening', icon: '🔊', label: 'Listening & voices', hint: 'Speed · Voices · Podcast feed' },
  { id: 'chat', icon: '💬', label: 'Claude & chat', hint: 'Answer language · Checks · Privacy' },
  { id: 'notifications', icon: '🔔', label: 'Notifications', hint: 'Messages · Calls · E-mails' },
  { id: 'app', icon: '📱', label: 'App', hint: 'Learner or teacher · Start on · Offline' },
  { id: 'account', icon: '👤', label: 'Account & backup', hint: 'Backup · Sign out' },
  { id: 'advanced', icon: '🛠️', label: 'Advanced', hint: 'Sync · Audio quality · Debug' },
];

export interface SettingItem {
  id: string;
  category: SettingsCategoryId;
  label: string;
  show?: MenuRule;
  app?: MenuApp;
  keywords?: string;
}

const setting = <const S extends SettingItem>(s: S) => s;

export const SETTINGS = [
  setting({ id: 'new-cards', category: 'study', label: 'New cards a day', show: 'studies', keywords: 'budget limit load daily pause heavy days reviews 每天新卡' }),
  setting({ id: 'new-card-order', category: 'study', label: 'Order new cards by', show: 'studies', keywords: 'sort priority everyday formal first' }),
  setting({ id: 'day-start', category: 'study', label: 'New day starts at', show: 'studies', keywords: 'rollover midnight 4 am late night hour' }),
  setting({ id: 'daily-plan', category: 'study', label: 'Today’s plan', show: 'studies', keywords: 'queue next steps routine exercises after flashcards order todo' }),
  setting({ id: 'mini-goal', category: 'study', label: 'Mini goal', show: 'studies', keywords: 'celebrate milestone confetti chunk' }),
  setting({ id: 'bury-siblings', category: 'study', label: 'One card type per word a day', show: 'studies', keywords: 'bury siblings same word other card types' }),

  setting({ id: 'hard-mode', category: 'cards', label: 'Hard mode', show: 'studies', keywords: 'difficult sentence round check answer' }),
  setting({ id: 'sentences-by-ear', category: 'cards', label: 'Sentences by ear', show: 'studies', keywords: 'hard mode listening' }),
  setting({ id: 'spoken-answers', category: 'cards', label: 'Spoken answers', show: 'studies', keywords: 'microphone skip review submit speak say voice answer' }),
  setting({ id: 'tone-check', category: 'cards', label: 'Tone check', show: 'studies', keywords: 'tones pronunciation fussy strict 声调' }),
  setting({ id: 'sentence-style', category: 'cards', label: 'Example sentence style', show: 'studies', keywords: 'everyday casual formal examples' }),
  setting({ id: 'word-tags', category: 'cards', label: 'Word tags on the answer', show: 'studies', keywords: 'hsk measure word noun verb pills register' }),
  setting({ id: 'card-pictures', category: 'cards', label: 'Pictures on cards', show: 'studies', keywords: 'image photo illustration' }),
  setting({ id: 'new-characters', category: 'cards', label: 'Shimmer new characters', show: 'studies', keywords: 'sparkle highlight hanzi' }),
  setting({ id: 'study-feel', category: 'cards', label: 'Haptics and sounds on right answers', show: 'studies', app: 'web', keywords: 'vibrate buzz chime sound mute' }),
  setting({ id: 'card-check', category: 'cards', label: 'Check new words for mistakes', keywords: 'errors correct typo pinyin' }),

  setting({ id: 'homework-hard-mode', category: 'lessons', label: 'Hard mode in homework', show: 'studies', keywords: 'difficult pass one-off' }),
  setting({ id: 'revision', category: 'lessons', label: 'Revision a day', show: 'studies', keywords: 'minutes lessons today repeat' }),
  setting({ id: 'stack-revisions', category: 'lessons', label: 'Revisions in the homework stack', show: 'studies', keywords: 'exercises a day' }),
  setting({ id: 'handwriting', category: 'lessons', label: 'Skip handwriting exercises', show: 'studies', keywords: 'write strokes draw characters' }),

  setting({ id: 'listening-speed', category: 'listening', label: 'Listening speed', show: 'studies', keywords: 'slow fast playback rate audio 语速' }),
  setting({ id: 'real-voices', category: 'listening', label: 'Real voices', show: 'studies', keywords: 'people native podcast clips experimental' }),
  setting({ id: 'conversation-voices', category: 'listening', label: 'Conversation voices', keywords: 'voice male female accent speaker lesson dialogue' }),
  setting({ id: 'podcast-feed', category: 'listening', label: 'Podcast feed', keywords: 'rss audio lessons apple pocket casts link' }),

  setting({ id: 'ask-claude-language', category: 'chat', label: 'Ask Claude answers in', show: 'studies', keywords: 'chinese english language ai listen first hidden' }),
  setting({ id: 'chat-listening', category: 'chat', label: 'Listening mode in chats', keywords: 'hide text play messages audio' }),
  setting({ id: 'chat-check', category: 'chat', label: 'Check my Chinese automatically', keywords: 'correct mistakes messages' }),
  setting({ id: 'tutor-visibility', category: 'chat', label: 'What your tutor can see', show: 'learner', keywords: 'privacy share claude chats private' }),

  setting({ id: 'reminders', category: 'notifications', label: 'Due-card notifications', app: 'lab', keywords: 'reminder remind hourly push' }),
  setting({ id: 'notifications', category: 'notifications', label: 'Notifications', keywords: 'push messages calls e-mail email ring alerts silent mute 通知' }),

  setting({ id: 'app-mode', category: 'app', label: 'Use the app as', keywords: 'learner teacher tutor student mode role switch' }),
  setting({ id: 'start-on', category: 'app', label: 'Start on', keywords: 'opening page landing home tab first' }),
  setting({ id: 'offline-audio', category: 'app', label: 'Offline audio', show: 'studies', keywords: 'download clips storage train' }),
  setting({ id: 'offline-mode', category: 'app', label: 'Offline mode', app: 'lab', keywords: 'train airplane no connection force' }),
  setting({ id: 'sounds', category: 'app', label: 'Sounds', app: 'lab', keywords: 'mute volume flip celebration' }),
  setting({ id: 'haptics', category: 'app', label: 'Haptics', app: 'lab', keywords: 'vibrate vibration buzz' }),
  setting({ id: 'dark-mode', category: 'app', label: 'Dark mode', app: 'lab', keywords: 'theme night light black appearance' }),
  setting({ id: 'widget', category: 'app', label: 'Home-screen widget', app: 'lab', keywords: 'launcher android' }),
  setting({ id: 'shake', category: 'app', label: 'Shake to send feedback', keywords: 'bug report idea' }),
  setting({ id: 'main-app', category: 'app', label: 'Open the main app', app: 'lab', keywords: 'web browser website' }),
  setting({ id: 'update', category: 'app', label: 'Update the app', keywords: 'version new release upgrade' }),
  setting({ id: 'about', category: 'app', label: 'About and licences', app: 'web', keywords: 'dictionary cc-cedict licenses credits' }),

  setting({ id: 'backup', category: 'account', label: 'Backup', keywords: 'download export json data 备份' }),
  setting({ id: 'sign-out', category: 'account', label: 'Sign out', keywords: 'log out logout all devices leave account 退出' }),

  setting({ id: 'full-sync', category: 'advanced', label: 'Full sync', keywords: 'resync refresh missing cards upload' }),
  setting({ id: 'sentence-coverage', category: 'advanced', label: 'Sentence coverage', keywords: 'example sentences generate' }),
  setting({ id: 'audio-quality', category: 'advanced', label: 'Audio quality', keywords: 'crunchy regenerate clips playback google minimax' }),
  setting({ id: 'feature-requests', category: 'advanced', label: 'Feedback you sent', keywords: 'feature requests ideas bugs' }),
  setting({ id: 'usage-data', category: 'advanced', label: 'Share usage data', keywords: 'analytics privacy tracking' }),
  setting({ id: 'debug', category: 'advanced', label: 'Debug tools', keywords: 'console dump report logs' }),
] as const;

export type SettingId = (typeof SETTINGS)[number]['id'];
/** The settings one app has (the other app's own are left out). */
export type SettingIdOf<App extends MenuApp> = Exclude<(typeof SETTINGS)[number], { app: Exclude<MenuApp, App> }>['id'];

// ---------------------------------------------------------------- who sees what

export interface MenuContext {
  app: MenuApp;
  layout: AppLayout;
  hasStudents: boolean;
  isAdmin: boolean;
  /** Has lessons in the library (a tutor between students). */
  hasLibrary: boolean;
}

export function menuRuleShows(rule: MenuRule | undefined, c: MenuContext): boolean {
  const tutorAccount = c.layout === 'tutor_account';
  const studies = c.layout === 'learner' || c.layout === 'teacher';
  switch (rule) {
    case 'learner': return !tutorAccount;
    case 'studies': return studies;
    case 'readers': return tutorAccount || studies;
    case 'teaching': return c.layout !== 'learner' || c.hasStudents || c.isAdmin || c.hasLibrary;
    case 'my_students': return c.layout === 'learner' && c.hasStudents;
    case 'no_students': return c.layout === 'learner' && !c.hasStudents;
    default: return true;
  }
}

const shows = (e: { show?: MenuRule; app?: MenuApp; id: string }, c: MenuContext) =>
  (!e.app || e.app === c.app) && menuRuleShows(e.show, c);

export function visibleItems(c: MenuContext): MenuItem[] {
  return MENU_ITEMS.flatMap((i) => {
    // "My students" is the learner's row for the same page: never both.
    if (!shows(i, c) || (i.id === 'students' && c.layout === 'learner')) return [];
    // ＋ Add is only a tab in the learner's app; a teacher who has it finds it with the decks.
    if (i.id === 'add' && !LAYOUT_TABS[c.layout].includes('add')) return [{ ...i, group: 'decks' as const }];
    return [i];
  });
}

export function visibleSettings(c: MenuContext): SettingItem[] {
  return (SETTINGS as readonly SettingItem[]).filter((s) => shows(s, c));
}

export function groupItems(group: MenuGroupId, c: MenuContext): { main: MenuItem[]; experiments: MenuItem[] } {
  const items = visibleItems(c).filter((i) => i.group === group);
  return { main: items.filter((i) => !i.experiment), experiments: items.filter((i) => i.experiment) };
}

/** The groups with something in them, with the line that says what: its first items. */
export function visibleGroups(c: MenuContext): (MenuGroup & { hint: string })[] {
  const order = c.layout === 'learner' ? MENU_GROUPS : [...MENU_GROUPS].sort((a, b) => Number(b.id === 'teaching') - Number(a.id === 'teaching'));
  return order.flatMap((g) => {
    const { main, experiments } = groupItems(g.id, c);
    const all = [...main, ...experiments];
    return all.length ? [{ ...g, hint: all.slice(0, 3).map((i) => i.label).join(' · ') }] : [];
  });
}

export function visibleCategories(c: MenuContext): SettingsCategory[] {
  const settings = visibleSettings(c);
  return SETTINGS_CATEGORIES.filter((cat) => settings.some((s) => s.category === cat.id));
}

export function categorySettings(category: SettingsCategoryId, c: MenuContext): SettingItem[] {
  return visibleSettings(c).filter((s) => s.category === category);
}

/** The current values a category row shows instead of its hint; a category that is not here keeps the hint. */
export function settingsSummary(v: {
  newCards: number;
  extraCards: number;
  claudeLanguage: 'zh' | 'en';
  layout: AppLayout;
  startOn: 'study' | 'students' | 'decks';
}): Partial<Record<SettingsCategoryId, string>> {
  const start = { study: 'Study', students: 'Students', decks: 'Decks' }[v.startOn];
  return {
    ...(v.layout === 'learner' || v.layout === 'teacher' ? { study: `${v.newCards} new + ${v.extraCards} extra cards a day`, chat: `Claude answers in ${v.claudeLanguage === 'zh' ? 'Chinese' : 'English'}` } : {}),
    app: `${v.layout === 'learner' ? 'Learner' : 'Teacher'} · opens on ${start}`,
  };
}

export const menuGroupPath = (id: MenuGroupId) => `/more/${id}`;
/** A category's page; `focus` scrolls to one setting on it. */
export const settingsPath = (category: SettingsCategoryId, focus?: string) => `/settings/${category}${focus ? `?focus=${focus}` : ''}`;

// ---------------------------------------------------------------- shortcuts

/** One use of a menu item, on this device: `[id, ms]`. */
export type MenuRecent = readonly [id: string, at: number];

export const SHORTCUT_COUNT = 4;

/** The teacher's everyday things keep a fixed tile each: they never move. */
const TEACHER_PINNED = ['students', 'library', 'readers', 'calls'];
const LEARNER_DEFAULTS = ['homework', 'calls', 'lessons', 'readers', 'decks'];
const TEACHER_DEFAULTS = ['ask-claude', 'decks', 'catalogue', 'watch', 'dates', 'phone'];

/** Items a shortcut can be: something More holds. */
const canBeShortcut = (i: MenuItem) => i.group !== 'tab' && i.group !== 'top';

/**
 * The shortcut tiles at the top of More: what this person last opened from the menus, on defaults that suit a new
 * account. A tile keeps its place while it is there (a used one is not moved to the front; a new one takes the place
 * of the one unused longest), so the thumb finds it again.
 */
export function menuShortcuts(c: MenuContext, recents: readonly MenuRecent[]): { pinned: MenuItem[]; recent: MenuItem[] } {
  const items = new Map(visibleItems(c).filter(canBeShortcut).map((i) => [i.id, i] as const));
  const teacher = c.layout !== 'learner';
  const pinned = teacher ? TEACHER_PINNED.flatMap((id) => items.get(id) ?? []) : [];
  const taken = new Set(pinned.map((i) => i.id));
  const recent: MenuItem[] = [];
  for (const id of [...recents.map(([r]) => r), ...(teacher ? TEACHER_DEFAULTS : LEARNER_DEFAULTS)]) {
    const item = items.get(id);
    if (!item || taken.has(id) || recent.length >= SHORTCUT_COUNT) continue;
    taken.add(id);
    recent.push(item);
  }
  return { pinned, recent };
}

/** `recents` after opening `id` at `at`. Starts from the tiles on screen, so the defaults make way one at a time. */
export function recordMenuUse(c: MenuContext, recents: readonly MenuRecent[], id: string, at: number): MenuRecent[] {
  const { pinned, recent } = menuShortcuts(c, recents);
  const item = visibleItems(c).find((i) => i.id === id);
  if (!item || !canBeShortcut(item) || pinned.some((p) => p.id === id)) return [...recents];
  const used = new Map(recents);
  const next: [string, number][] = recent.map((i) => [i.id, used.get(i.id) ?? 0]);
  const slot = next.findIndex(([i]) => i === id);
  if (slot >= 0) next[slot] = [id, at];
  else if (next.length < SHORTCUT_COUNT) next.push([id, at]);
  else {
    // The one unused longest; among the never used, the last one shown.
    let oldest = 0;
    next.forEach(([, t], k) => { if (t <= next[oldest][1]) oldest = k; });
    next[oldest] = [id, at];
  }
  return next;
}

/** Stored recents, whatever is in there. */
export function parseMenuRecents(json: string | null | undefined): MenuRecent[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((r): r is [string, number] => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'number').map(([id, at]) => [id, at]);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- search

export interface MenuSearchHit {
  kind: 'item' | 'setting' | 'group' | 'category';
  id: string;
  icon: string;
  label: string;
  zh?: string;
  /** Where it lives: "Games & practice", "Settings › Study". */
  place: string;
  to: string;
  external?: boolean;
}

/** Lower case, no tone marks or accents, punctuation as spaces. */
export function searchKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ')
    .trim();
}

/** How well one word matches an entry: 4 the name starts with it, 3 a word of the name does, 2 a keyword does, 1 inside, 0 not. */
function wordScore(word: string, name: string, zh: string, keywords: string): number {
  const compact = name.replace(/ /g, '');
  if (name.startsWith(word) || compact.startsWith(word)) return 4;
  if (` ${name}`.includes(` ${word}`) || (zh && zh.includes(word))) return 3;
  if (` ${keywords}`.includes(` ${word}`)) return 2;
  // Inside a word: Chinese, which has no spaces, or three letters of the name ("tone" is not "milestone").
  if (/[\u3400-\u9fff]/.test(word) ? keywords.includes(word) : word.length >= 3 && (name.includes(word) || compact.includes(word))) return 1;
  return 0;
}

/**
 * Finds a feature or a setting by name, Chinese name or another word for it. Every word must match; the best name
 * matches come first, in the menus' own order. Settings the account does not have never show up.
 */
export function searchMenu(query: string, c: MenuContext, limit = 12): MenuSearchHit[] {
  const words = searchKey(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const groupLabel = new Map<string, string>(MENU_GROUPS.map((g) => [g.id, g.label]));
  const category = new Map(SETTINGS_CATEGORIES.map((s) => [s.id, s] as const));
  const entries: (MenuSearchHit & { keywords: string })[] = [
    ...visibleItems(c).map((i) => ({
      kind: 'item' as const, id: i.id, icon: i.icon, label: i.label, ...(i.zh ? { zh: i.zh } : {}),
      place: i.group === 'tab' ? 'Tab bar' : i.group === 'top' ? 'More' : groupLabel.get(i.group)!,
      to: i.to, ...(i.external ? { external: true } : {}), keywords: `${i.keywords ?? ''} ${i.desc ?? ''}`,
    })),
    ...visibleSettings(c).map((s) => ({
      kind: 'setting' as const, id: s.id, icon: category.get(s.category)!.icon, label: s.label,
      place: `Settings › ${category.get(s.category)!.label}`, to: settingsPath(s.category, s.id), keywords: s.keywords ?? '',
    })),
    ...visibleGroups(c).map((g) => ({ kind: 'group' as const, id: g.id, icon: g.icon, label: g.label, place: 'More', to: menuGroupPath(g.id), keywords: '' })),
    { kind: 'category' as const, id: 'settings', icon: '⚙️', label: 'Settings', place: 'More', to: '/settings', keywords: 'preferences options 设置' },
    ...visibleCategories(c).map((s) => ({ kind: 'category' as const, id: s.id, icon: s.icon, label: s.label, place: 'Settings', to: settingsPath(s.id), keywords: '' })),
  ];
  const scored: { hit: MenuSearchHit; score: number; order: number }[] = [];
  entries.forEach(({ keywords, ...hit }, order) => {
    const name = searchKey(hit.label);
    const zh = hit.zh ?? '';
    const key = searchKey(keywords);
    let score = 0;
    for (const w of words) {
      const s = wordScore(w, name, zh, key);
      if (!s) return;
      score += s;
    }
    scored.push({ hit, score, order });
  });
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map((s) => s.hit);
}
