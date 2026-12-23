import { useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { resolveLandingPage } from '@shared/nav/appMode';
import { settingsPath, settingsSummary, visibleCategories } from '@shared/nav/menu';
import { effectiveAskLanguage } from '@shared/study/askClaude';
import { useAuth } from '../../contexts/AuthContext';
import { useNavRole } from '../../components/nav/useNavRole';
import { useMenuContext } from '../../components/nav/useMenuContext';
import { MenuBack, MenuCard, MenuRow } from '../../components/nav/MenuList';
import { readStudyBudget } from '../../services/studyBudget';
import { track } from '../../services/analytics';

/** `/settings`: a short list of categories, each its own page (shared/nav/menu.ts SETTINGS). */
export function SettingsPage() {
  const { user } = useAuth();
  const { layout } = useNavRole();
  const context = useMenuContext();
  const { hash } = useLocation();
  const categories = useMemo(() => visibleCategories(context), [context]);
  // The podcast feed's old address.
  if (hash === '#podcast-feed') return <Navigate to={settingsPath('listening', 'podcast-feed')} replace />;

  const budget = readStudyBudget();
  const summary = settingsSummary({
    newCards: user?.new_cards_per_day ?? budget.new_cards_per_day,
    extraCards: user?.secondary_cards_per_day ?? budget.secondary_cards_per_day,
    claudeLanguage: effectiveAskLanguage(user?.ask_claude_language),
    layout,
    startOn: resolveLandingPage(user?.landing_page, layout),
  });

  return (
    <div className="page">
      <div className="container menu-page">
        <MenuBack to="/more" label="More" />
        <h1>Settings</h1>
        <MenuCard label="Settings" testId="settings-categories">
          {categories.map((c) => (
            <MenuRow
              key={c.id}
              icon={c.icon}
              label={c.label}
              desc={summary[c.id] ?? c.hint}
              to={settingsPath(c.id)}
              onOpen={() => track('settings.category_open', { category: c.id })}
            />
          ))}
        </MenuCard>
      </div>
    </div>
  );
}
