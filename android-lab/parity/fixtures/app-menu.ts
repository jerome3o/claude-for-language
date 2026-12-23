/**
 * Golden vectors: More, Settings and their search (shared/nav/menu.ts) — the lists entry by entry, what each kind of
 * account sees, the shortcuts as they learn, the search. Writes app-menu.json; checked by core/…/AppMenuParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  MENU_GROUPS, MENU_ITEMS, SETTINGS, SETTINGS_CATEGORIES, categorySettings, groupItems, menuShortcuts, recordMenuUse, searchKey, searchMenu,
  settingsSummary, visibleCategories, visibleGroups, visibleItems, visibleSettings,
  type MenuContext, type MenuItem, type MenuRecent, type SettingItem,
} from '../../../shared/nav/menu';
import { LAYOUT_TABS, type AppLayout } from '../../../shared/nav/appMode';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const item = (i: MenuItem) => ({
  id: i.id, group: i.group, icon: i.icon, label: i.label, to: i.to, zh: i.zh ?? null, desc: i.desc ?? null, external: !!i.external,
  experiment: !!i.experiment, show: i.show ?? 'all', app: i.app ?? null, keywords: i.keywords ?? '',
});
const setting = (s: SettingItem) => ({ id: s.id, category: s.category, label: s.label, show: s.show ?? 'all', app: s.app ?? null, keywords: s.keywords ?? '' });
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);

const contexts: MenuContext[] = [];
for (const app of ['lab', 'web'] as const)
  for (const layout of Object.keys(LAYOUT_TABS) as AppLayout[])
    for (const hasStudents of [true, false])
      for (const [isAdmin, hasLibrary] of [[false, false], [true, false], [false, true]]) contexts.push({ app, layout, hasStudents, isAdmin, hasLibrary });

const views = contexts.map((context) => ({
  context,
  items: visibleItems(context).map((i) => `${i.group}/${i.id}`),
  settings: ids(visibleSettings(context)),
  groups: visibleGroups(context).map((g) => {
    const { main, experiments } = groupItems(g.id, context);
    return { id: g.id, hint: g.hint, main: ids(main), experiments: ids(experiments) };
  }),
  categories: visibleCategories(context).map((c) => ({ id: c.id, settings: ids(categorySettings(c.id, context)) })),
}));

const queries = [
  '', '  ', '?!', 'homework', '作业', 'speed', 'voice', 'budget', 'tones', 'tone', 'tone check', 'dark', 'majiang', '麻将', '麻', '中国地图', '地图', 'log out',
  'e-mail', 'email', 'learner', 'MINI LESSONS', ' up   next ', 'upnext', 'chéngyǔ', '成语', 'hard homework', 'zzz', 'a', 're', 'on', 'app', 'set', 'settings',
  'Ünïcode', 'Claude & tools', 'cards', 'card', 'student', 'podcast', 'vr', '写', 'e', 'sign-out', '4 am', 'ＡＢＣ', 'İstanbul', '你好',
  ...MENU_ITEMS.map((i) => i.label), ...SETTINGS.map((s) => s.label), ...MENU_ITEMS.flatMap((i) => (i.zh ? [i.zh] : [])),
];
const searches = contexts
  .filter((c) => !c.hasLibrary)
  .flatMap((context) => queries.map((query) => ({ context, query, hits: searchMenu(query, context).map((h) => ({ ...h, zh: h.zh ?? null, external: !!h.external })) })));

// A walk through the menus per kind of account, from nothing and from stale recents.
const walks = contexts.filter((c) => !c.hasLibrary && !c.isAdmin).flatMap((context) =>
  ([[], [['nope', 9], ['podcasts', 8], ['decks', 7]]] as MenuRecent[][]).map((start) => {
    const opened = ['homework', 'china-map', 'decks', 'watch', 'homework', 'readers', 'mahjong', 'study', 'profile', 'gone', 'students', 'dates', 'watch', 'clips', 'calls'];
    let recents: MenuRecent[] = start;
    const steps = opened.map((id, k) => {
      recents = recordMenuUse(context, recents, id, 100 + k);
      const s = menuShortcuts(context, recents);
      return { id, at: 100 + k, recents, pinned: ids(s.pinned), recent: ids(s.recent) };
    });
    const first = menuShortcuts(context, start);
    return { context, start, first: { pinned: ids(first.pinned), recent: ids(first.recent) }, steps };
  }),
);

const summaries = (Object.keys(LAYOUT_TABS) as AppLayout[]).flatMap((layout) =>
  (['zh', 'en'] as const).flatMap((claudeLanguage) => (['study', 'students', 'decks'] as const).map((startOn) => ({ layout, claudeLanguage, startOn, summary: settingsSummary({ newCards: 3, extraCards: 6, claudeLanguage, layout, startOn }) }))),
);

writeFileSync(
  join(out, 'app-menu.json'),
  JSON.stringify({
    groups: MENU_GROUPS, items: MENU_ITEMS.map(item), categories: SETTINGS_CATEGORIES, settings: (SETTINGS as readonly SettingItem[]).map(setting),
    keys: queries.map((q) => ({ query: q, key: searchKey(q) })), views, searches, walks, summaries,
  }),
);
console.log(`app-menu.json: ${MENU_ITEMS.length} items, ${SETTINGS.length} settings, ${searches.length} searches`);
