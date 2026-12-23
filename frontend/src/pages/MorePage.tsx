import { useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { menuGroupPath, searchMenu, settingsPath, visibleGroups, visibleItems, type MenuItem } from '@shared/nav/menu';
import { useAuth } from '../contexts/AuthContext';
import { useNavRole } from '../components/nav/useNavRole';
import { useMenuContext, useMenuShortcuts } from '../components/nav/useMenuContext';
import { MenuCard, MenuRow } from '../components/nav/MenuList';
import { getPendingFeatureRequestCount } from '../api/client';
import { useFeedback } from '../components/feedback/FeedbackProvider';
import { track } from '../services/analytics';

/**
 * The More tab (docs/ROUTES.md "More and Settings"): about one phone screen — the profile card, a search over every
 * feature and setting, a few shortcuts, then the groups, each with its own page. What is in them comes from the one
 * list both apps share (shared/nav/menu.ts).
 */
export function MorePage() {
  const { user } = useAuth();
  const role = useNavRole();
  const context = useMenuContext();
  const { pinned, recent, used } = useMenuShortcuts(context);
  const { openFeedback } = useFeedback();
  const [params, setParams] = useSearchParams();
  // In the URL, so ‹ from a result comes back to the results.
  const query = params.get('q') ?? '';
  const setQuery = (q: string) => setParams(q ? { q } : {}, { replace: true });

  const pendingQuery = useQuery({
    queryKey: ['pending-feature-requests'],
    queryFn: getPendingFeatureRequestCount,
    enabled: !!user?.is_admin,
    retry: false,
  });
  const pendingCount = pendingQuery.data ?? 0;

  const hits = useMemo(() => searchMenu(query, context), [query, context]);
  const groups = useMemo(() => visibleGroups(context), [context]);
  const myStudents = useMemo(() => visibleItems(context).find((i) => i.id === 'my-students'), [context]);
  const searching = query.trim() !== '';

  // One event per search: what was opened, or that nothing was. Never the text.
  const search = useRef({ active: false, results: 0 });
  useEffect(() => {
    search.current.results = hits.length;
  }, [hits.length]);
  const searchDone = (kind: string, item?: string) => {
    if (!search.current.active) return;
    track('menu.search', { results: search.current.results, kind, ...(item ? { item } : {}) });
    search.current.active = false;
  };
  const leave = useRef(searchDone);
  leave.current = searchDone;
  useEffect(() => () => leave.current('none'), []);

  const openItem = (item: MenuItem, from: string) => {
    used(item.id);
    track('menu.open_item', { item: item.id, from });
  };

  // "Use the app as" matters to someone on both sides (or who has set it).
  const showMode = role.hasStudents || user?.role === 'tutor' || !!user?.app_mode;

  return (
    <div className="page">
      <div className="container menu-page">
        <h1>More</h1>

        {user && (
          <div className="menu-profile">
            <Link to="/profile" className="menu-profile-link" aria-label="Edit your profile">
              {user.picture_url ? (
                <img src={user.picture_url} alt="" className="more-user-avatar" />
              ) : (
                <span className="more-user-avatar more-user-avatar-placeholder">{user.name?.[0] || user.email?.[0] || '?'}</span>
              )}
              <span className="menu-row-text">
                <span className="menu-row-label">{user.name || 'You'}</span>
                <span className="menu-row-desc">Profile</span>
              </span>
            </Link>
            {showMode && (
              <Link
                to={settingsPath('app', 'app-mode')}
                state={{ fromMenu: true }}
                className="menu-mode"
                aria-label={`Use the app as: ${role.teacherApp ? 'Teacher' : 'Learner'}. Change`}
                data-testid="menu-app-mode"
              >
                {role.teacherApp ? 'Teacher' : 'Learner'} ⇄
              </Link>
            )}
          </div>
        )}

        <div className="menu-search" role="search">
          <span className="menu-search-icon" aria-hidden="true">🔍</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              if (e.target.value.trim()) search.current.active = true;
              setQuery(e.target.value);
            }}
            placeholder="Find a feature or a setting"
            aria-label="Find a feature or a setting"
            autoComplete="off"
            enterKeyHint="search"
            data-testid="menu-search"
          />
          {query && (
            <button type="button" className="menu-search-clear" onClick={() => { searchDone('none'); setQuery(''); }} aria-label="Clear">✕</button>
          )}
        </div>

        {searching ? (
          <div data-testid="menu-results" aria-live="polite">
            {hits.length > 0 ? (
              <MenuCard label="Results">
                {hits.map((h) => (
                  <MenuRow
                    key={`${h.kind}-${h.id}`}
                    icon={h.icon}
                    label={h.label}
                    zh={h.zh}
                    desc={h.place}
                    to={h.to}
                    external={h.external}
                    onOpen={() => {
                      if (h.kind === 'item') used(h.id);
                      searchDone(h.kind, h.id);
                    }}
                  />
                ))}
              </MenuCard>
            ) : (
              <p className="menu-none">Nothing in the menus is called that.</p>
            )}
            <MenuCard label="Search your cards">
              <MenuRow icon="🃏" label={`Search your cards for “${query.trim()}”`} to={`/find?q=${encodeURIComponent(query.trim())}`} onOpen={() => searchDone('cards')} />
            </MenuCard>
          </div>
        ) : (
          <>
            <div className="menu-tiles" data-testid="menu-shortcuts">
              {[...pinned, ...recent].map((item) => (
                <Link key={item.id} to={item.to} state={{ fromMenu: true }} className="menu-tile" onClick={() => openItem(item, 'shortcut')} data-item={item.id}>
                  <span className="menu-tile-icon" aria-hidden="true">{item.icon}</span>
                  {item.label.replace(/ \/ .*/, '')}
                </Link>
              ))}
            </div>

            <MenuCard label="Everything" className="menu-columns" testId="menu-groups">
              {myStudents && (
                <MenuRow icon={myStudents.icon} label={myStudents.label} desc="Progress · Homework" to={myStudents.to} onOpen={() => track('menu.open_item', { item: myStudents.id, from: 'more' })} />
              )}
              {groups.map((g) => (
                <MenuRow key={g.id} icon={g.icon} label={g.label} desc={g.hint} to={menuGroupPath(g.id)} onOpen={() => track('menu.group_open', { group: g.id })} />
              ))}
              <MenuRow icon="⚙️" label="Settings" desc="Study · Voices · Notifications · Sign out" to="/settings" onOpen={() => track('menu.group_open', { group: 'settings' })} />
            </MenuCard>

            <div className="menu-foot">
              <button type="button" onClick={() => openFeedback('menu')}>💬 Send feedback</button>
              {user?.is_admin && (
                <Link to="/admin">
                  🛠️ Admin{pendingCount > 0 && <span className="menu-badge" aria-label={`${pendingCount} waiting`}>{pendingCount}</span>}
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
