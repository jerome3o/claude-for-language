import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { menuShortcuts, parseMenuRecents, recordMenuUse, type MenuContext, type MenuRecent } from '@shared/nav/menu';
import { listLibrary } from '../../api/lessonEditor';
import { useAuth } from '../../contexts/AuthContext';
import { useNavRole } from './useNavRole';

/** Who is looking at the menus (shared/nav/menu.ts): the layout, their students, admin, a lesson library. */
export function useMenuContext(): MenuContext {
  const { user } = useAuth();
  const role = useNavRole();
  // A tutor between students still has their lessons: the Teaching group stays.
  const libraryQuery = useQuery({
    queryKey: ['lesson-library-count'],
    queryFn: async () => (await listLibrary()).length,
    enabled: role.loaded && !role.hasStudents && !role.teacherApp && !user?.is_admin,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const hasLibrary = (libraryQuery.data ?? 0) > 0;
  return useMemo(
    () => ({ app: 'web', layout: role.layout, hasStudents: role.hasStudents, isAdmin: !!user?.is_admin, hasLibrary }),
    [role.layout, role.hasStudents, user?.is_admin, hasLibrary],
  );
}

const recentsKey = (userId: string | undefined) => `menuRecents:${userId ?? ''}`;

function readRecents(userId: string | undefined): MenuRecent[] {
  try {
    return parseMenuRecents(localStorage.getItem(recentsKey(userId)));
  } catch {
    return [];
  }
}

/** The shortcut tiles on More, and the call that remembers what was opened (this device only). */
export function useMenuShortcuts(context: MenuContext) {
  const { user } = useAuth();
  const [recents] = useState(() => readRecents(user?.id));
  const shortcuts = useMemo(() => menuShortcuts(context, recents), [context, recents]);
  const used = useCallback(
    (id: string) => {
      try {
        localStorage.setItem(recentsKey(user?.id), JSON.stringify(recordMenuUse(context, readRecents(user?.id), id, Date.now())));
      } catch {
        // storage full / private mode: the tiles stay as they are
      }
    },
    [context, user?.id],
  );
  return { ...shortcuts, used };
}
