import { Navigate, useParams } from 'react-router-dom';
import { MENU_GROUPS, groupItems, type MenuGroupId, type MenuItem } from '@shared/nav/menu';
import { useMenuContext, useMenuShortcuts } from '../../components/nav/useMenuContext';
import { MenuBack, MenuCard, MenuRow } from '../../components/nav/MenuList';
import { track } from '../../services/analytics';

/** `/more/:group`: one of More's groups (shared/nav/menu.ts), its experiments at the end. */
export function MoreGroupPage() {
  const { group: id } = useParams<{ group: string }>();
  const context = useMenuContext();
  const { used } = useMenuShortcuts(context);
  const group = MENU_GROUPS.find((g) => g.id === id);
  if (!group) return <Navigate to="/more" replace />;
  const { main, experiments } = groupItems(id as MenuGroupId, context);

  const row = (item: MenuItem) => (
    <MenuRow
      key={item.id}
      icon={item.icon}
      label={item.label}
      zh={item.zh}
      desc={item.desc}
      to={item.to}
      external={item.external}
      onOpen={() => {
        used(item.id);
        track('menu.open_item', { item: item.id, from: 'group' });
      }}
      testId={`menu-item-${item.id}`}
    />
  );

  return (
    <div className="page">
      <div className="container menu-page">
        <MenuBack to="/more" label="More" />
        <h1>{group.label}</h1>
        {main.length > 0 && <MenuCard label={group.label}>{main.map(row)}</MenuCard>}
        {experiments.length > 0 && (
          <>
            <h2 className="menu-section-title">Experiments</h2>
            <MenuCard label="Experiments">{experiments.map(row)}</MenuCard>
          </>
        )}
      </div>
    </div>
  );
}
