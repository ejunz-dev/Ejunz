import { useUiContext } from '../../context/page-data';
import { useRouteMap } from '../../hooks/use-route-map';
import { i18n } from '../../service/i18n';
import { footerDraftShown, toggleFooter, useFooterRevision } from './footer';
import './dock-settings.css';

type NavItem = { name: string; displayName?: string; href?: string };

function readNavItems(value: unknown): NavItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NavItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}

export function DockSettings() {
  const ui = useUiContext();
  const routeMap = useRouteMap();
  useFooterRevision();
  const apps = readNavItems(ui.navItems).filter((item) => item.name !== 'desktop' && (item.href || routeMap[item.name]));
  const names = apps.map((item) => item.name);
  return (
    <div className="dock-settings">
      <p className="dock-settings__note">{i18n('Choose the apps kept in the bottom bar. Stored on this server when you save. Every app stays in Apps.')}</p>
      <div className="dock-settings__checks" role="group" aria-label={i18n('Footer')}>
      {apps.map((item) => {
        const on = footerDraftShown(item.name, names);
        const label = i18n(item.displayName || item.name);
        return (
          <button
            key={item.name}
            type="button"
            className="dock-settings__check"
            aria-pressed={on}
            onClick={() => toggleFooter(item.name, names)}
          >
            <span className="dock-settings__box" aria-hidden>[<b>{on ? 'x' : ' '}</b>]</span>
            <span className={on ? 'is-on' : ''}>{label}</span>
          </button>
        );
      })}
      </div>
    </div>
  );
}
