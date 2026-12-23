import { describe, expect, it } from 'vitest';
import {
  MENU_GROUPS, MENU_ITEMS, SETTINGS, SETTINGS_CATEGORIES, categorySettings, groupItems, menuShortcuts, parseMenuRecents, recordMenuUse,
  searchKey, searchMenu, settingsSummary, visibleCategories, visibleGroups, visibleItems, visibleSettings, type MenuContext, type MenuRecent,
} from './menu';

const learner: MenuContext = { app: 'web', layout: 'learner', hasStudents: false, isAdmin: false, hasLibrary: false };
const ctx = (over: Partial<MenuContext>): MenuContext => ({ ...learner, ...over });
const find = (q: string, c: MenuContext = learner) => searchMenu(q, c).map((h) => h.id);
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);

describe('the list', () => {
  it('has unique ids and paths, and every entry has a place', () => {
    const all = [...ids(MENU_ITEMS), ...SETTINGS.map((s) => `setting:${s.id}`)];
    expect(new Set(all).size).toBe(all.length);
    const groups = new Set<string>([...ids(MENU_GROUPS), 'tab', 'top']);
    for (const i of MENU_ITEMS) {
      expect(groups.has(i.group), i.id).toBe(true);
      expect(i.to.startsWith('/'), i.id).toBe(true);
    }
    for (const s of SETTINGS) expect(ids(SETTINGS_CATEGORIES)).toContain(s.category);
    // Only the Students page is named twice: "My students" for a learner, "Students" for a teacher, connections for the rest.
    const paths = MENU_ITEMS.filter((i) => i.to !== '/connections').map((i) => i.to);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('shows everyone each path once', () => {
    for (const layout of ['learner', 'teacher', 'teacher_only', 'tutor_account'] as const)
      for (const hasStudents of [true, false])
        for (const app of ['web', 'lab'] as const) {
          const paths = visibleItems(ctx({ layout, hasStudents, app, isAdmin: true })).map((i) => i.to);
          expect(paths.filter((p, k) => paths.indexOf(p) !== k), `${layout} ${hasStudents} ${app}`).toEqual([]);
        }
  });
});

describe('who sees what', () => {
  it('a learner: five groups, no Teaching', () => {
    expect(ids(visibleGroups(learner))).toEqual(['lessons', 'decks', 'listen', 'games', 'claude']);
    expect(ids(visibleItems(learner))).toContain('connections');
    expect(ids(visibleItems(learner))).not.toContain('my-students');
  });

  it('a learner with a student: My students of their own, and Teaching', () => {
    const c = ctx({ hasStudents: true });
    const items = ids(visibleItems(c));
    expect(items).toContain('my-students');
    expect(items).not.toContain('connections');
    expect(items).not.toContain('students');
    expect(ids(groupItems('teaching', c).main)).toEqual(['library', 'catalogue']);
  });

  it('a tutor account: Teaching first, none of the learner’s practice', () => {
    const c = ctx({ layout: 'tutor_account', hasStudents: true });
    expect(visibleGroups(c)[0].id).toBe('teaching');
    const items = ids(visibleItems(c));
    for (const id of ['students', 'library', 'readers', 'calls', 'decks', 'dates', 'watch']) expect(items).toContain(id);
    for (const id of ['homework', 'lessons', 'up-next', 'china-map', 'clips']) expect(items).not.toContain(id);
    expect(ids(visibleSettings(c))).not.toContain('new-cards');
    expect(ids(visibleCategories(c))).toEqual(['cards', 'listening', 'chat', 'notifications', 'app', 'account', 'advanced']);
  });

  it('a teacher with nothing to study sees no study extras', () => {
    const items = ids(visibleItems(ctx({ layout: 'teacher_only', hasStudents: true })));
    for (const id of ['homework', 'readers', 'lesson-notes', 'claude-chats', 'progress']) expect(items).not.toContain(id);
    expect(ids(groupItems('decks', ctx({ layout: 'teacher_only' })).main)).toContain('add');
  });

  it('each app has its own extras', () => {
    expect(ids(visibleItems(learner))).toContain('vr');
    expect(ids(visibleItems(learner))).not.toContain('podcasts');
    const lab = ctx({ app: 'lab' });
    expect(ids(visibleItems(lab))).toContain('podcasts');
    expect(ids(categorySettings('app', lab))).toContain('haptics');
    expect(ids(categorySettings('app', learner))).not.toContain('haptics');
  });

  it('experiments are kept apart', () => {
    const games = groupItems('games', learner);
    expect(ids(games.experiments)).toEqual(['quests', 'vr', 'vr-worlds']);
    expect(ids(games.main)[0]).toBe('china-map');
  });
});

describe('search', () => {
  it.each([
    ['homework', 'homework'], ['作业', 'homework'], ['speed', 'listening-speed'], ['voice', 'conversation-voices'], ['budget', 'new-cards'],
    ['tones', 'tone-ear'], ['tone check', 'tone-check'], ['majiang', 'mahjong'], ['麻将', 'mahjong'], ['geography', 'china-map'], ['中国地图', 'china-map'],
    ['log out', 'sign-out'], ['email', 'notifications'], ['learner', 'app-mode'], ['midnight', 'day-start'], ['stats', 'progress'], ['coach', 'ask-claude'],
    ['MINI LESSONS', 'lessons'], ['  up   next ', 'up-next'], ['chéngyǔ', 'idioms'], ['photo', 'profile'], ['upnext', 'up-next'],
  ])('“%s” finds %s first or close to it', (q, id) => {
    expect(find(q).slice(0, 4)).toContain(id);
  });

  it('names come before other words for a thing', () => {
    expect(find('re')[0]).toBe('readers');
    expect(find('settings')[0]).toBe('settings');
    expect(find('hard')[0]).toBe('hard-mode');
  });

  it('does not match the middle of another word for a thing', () => {
    expect(find('tone')).toEqual(['tone-ear', 'tone-check']);
  });

  it('says where a setting lives and goes to it', () => {
    expect(searchMenu('tone check', learner)[0]).toMatchObject({ kind: 'setting', place: 'Settings › Cards & answers', to: '/settings/cards?focus=tone-check' });
  });

  it('every word must match; nothing for an empty or unknown query', () => {
    expect(find('hard homework')).toEqual(['homework-hard-mode']);
    expect(find('   ')).toEqual([]);
    expect(find('zzz')).toEqual([]);
    expect(find('?!')).toEqual([]);
  });

  it('never offers what the account or the app does not have', () => {
    expect(find('podcasts')).not.toContain('podcasts');
    expect(find('podcasts', ctx({ app: 'lab' }))[0]).toBe('podcasts');
    expect(find('homework', ctx({ layout: 'tutor_account' }))).not.toContain('homework');
    expect(find('dark', ctx({ app: 'lab' }))[0]).toBe('dark-mode');
  });

  it('every entry is found by its own name', () => {
    for (const app of ['web', 'lab'] as const) {
      const c = ctx({ app, hasStudents: true, isAdmin: true });
      for (const e of [...visibleItems(c), ...visibleSettings(c)]) expect(searchMenu(e.label, c).slice(0, 3).map((h) => h.label), e.label).toContain(e.label);
    }
  });

  it('strips tone marks and punctuation', () => {
    expect(searchKey('  Nǐ hǎo!  E-mail ')).toBe('ni hao e mail');
  });
});

describe('shortcuts', () => {
  const tiles = (c: MenuContext, r: MenuRecent[]) => ids(menuShortcuts(c, r).recent);

  it('a new learner starts with sensible ones', () => {
    expect(tiles(learner, [])).toEqual(['homework', 'calls', 'lessons', 'readers']);
    expect(menuShortcuts(learner, []).pinned).toEqual([]);
  });

  it('a new one takes the place of the one unused longest; the others do not move', () => {
    let r = recordMenuUse(learner, [], 'homework', 1);
    r = recordMenuUse(learner, r, 'china-map', 2);
    expect(tiles(learner, r)).toEqual(['homework', 'calls', 'lessons', 'china-map']);
    r = recordMenuUse(learner, r, 'decks', 3);
    r = recordMenuUse(learner, r, 'watch', 4);
    expect(tiles(learner, r)).toEqual(['homework', 'watch', 'decks', 'china-map']);
    r = recordMenuUse(learner, r, 'homework', 5);
    expect(tiles(learner, r)).toEqual(['homework', 'watch', 'decks', 'china-map']);
    r = recordMenuUse(learner, r, 'readers', 6);
    expect(tiles(learner, r)).toEqual(['homework', 'watch', 'decks', 'readers']);
  });

  it('a tutor keeps the everyday teaching ones in place', () => {
    const c = ctx({ layout: 'tutor_account', hasStudents: true });
    expect(ids(menuShortcuts(c, []).pinned)).toEqual(['students', 'library', 'readers', 'calls']);
    const r = recordMenuUse(c, [], 'mahjong', 1);
    expect(ids(menuShortcuts(c, r).pinned)).toEqual(['students', 'library', 'readers', 'calls']);
    expect(tiles(c, r)).toContain('mahjong');
    expect(recordMenuUse(c, r, 'readers', 2)).toEqual(r);
  });

  it('ignores what is not a shortcut, is gone, or is broken', () => {
    expect(recordMenuUse(learner, [], 'study', 1)).toEqual([]);
    expect(recordMenuUse(learner, [], 'profile', 1)).toEqual([]);
    expect(tiles(learner, [['podcasts', 9], ['nope', 8], ['decks', 7]])).toEqual(['decks', 'homework', 'calls', 'lessons']);
    expect(parseMenuRecents('[["decks",3],["x"],5,null,["a","b"]]')).toEqual([['decks', 3]]);
    for (const bad of [null, '', '{', '{}', '3']) expect(parseMenuRecents(bad)).toEqual([]);
  });
});

it('the category rows show the values that matter', () => {
  expect(settingsSummary({ newCards: 3, extraCards: 6, claudeLanguage: 'zh', layout: 'learner', startOn: 'study' })).toEqual({
    study: '3 new + 6 extra cards a day', chat: 'Claude answers in Chinese', app: 'Learner · opens on Study',
  });
  expect(settingsSummary({ newCards: 3, extraCards: 6, claudeLanguage: 'zh', layout: 'tutor_account', startOn: 'students' })).toEqual({ app: 'Teacher · opens on Students' });
});
