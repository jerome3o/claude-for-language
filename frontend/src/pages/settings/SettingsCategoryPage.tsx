import { useEffect, useRef } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { SETTINGS_CATEGORIES, categorySettings, type SettingIdOf, type SettingsCategoryId } from '@shared/nav/menu';
import { useMenuContext } from '../../components/nav/useMenuContext';
import { MenuBack } from '../../components/nav/MenuList';
import { SETTING_VIEWS } from './settingViews';

/**
 * `/settings/:category`: that category's settings, in the shared list's order. `?focus=<setting>` (the search, a
 * "change" link) scrolls to one and shows which it is.
 */
export function SettingsCategoryPage() {
  const { category: id } = useParams<{ category: string }>();
  const context = useMenuContext();
  const [params] = useSearchParams();
  const focus = params.get('focus');
  const ref = useRef<HTMLDivElement>(null);
  const category = SETTINGS_CATEGORIES.find((c) => c.id === id);
  const settings = category ? categorySettings(category.id as SettingsCategoryId, context) : [];
  const present = settings.some((s) => s.id === focus);

  useEffect(() => {
    if (!focus || !present) return;
    const el = ref.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(focus)}"]`);
    el?.scrollIntoView?.({ block: 'start' });
    el?.classList.add('setting-focus');
  }, [focus, present]);

  if (!category) return <Navigate to="/settings" replace />;
  return (
    <div className="page">
      <div className="container menu-page settings-page" ref={ref}>
        <MenuBack to="/settings" label="Settings" />
        <h1>{category.label}</h1>
        {settings.map((s) => {
          const { View, card } = SETTING_VIEWS[s.id as SettingIdOf<'web'>];
          return (
            <div key={s.id} className="setting" data-setting={s.id}>
              {card ? <div className="settings-section setting-card"><View /></div> : <View />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
