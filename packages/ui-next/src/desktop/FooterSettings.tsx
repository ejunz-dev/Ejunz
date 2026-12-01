import { useUiContext } from '../context/page-data';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../i18n';
import { footerDraftShown, toggleFooter, useFooterRevision } from './footer';
import { isDesktop, isNavigable, readNavItems } from './nav';
import './desktop-settings.css';

export function FooterSettings() {
  const ui = useUiContext();
  const routeMap = useRouteMap();
  useFooterRevision();
  const apps = readNavItems(ui.navItems).filter((item) => !isDesktop(item.name) && isNavigable(item, routeMap));
  const names = apps.map((item) => item.name);
  return (
    <div className="uk-desk">
      <p className="uk-desk__note">{i18n('Choose the apps kept in the bottom bar. Stored on this server when you save. Every app stays in Apps.')}</p>
      <div className="uk-desk__checks" role="group" aria-label={i18n('Footer')}>
      {apps.map((item) => {
        const on = footerDraftShown(item.name, names);
        const label = i18n(item.displayName || item.name);
        return (
          <button
            key={item.name}
            type="button"
            className="uk-desk__check"
            aria-pressed={on}
            onClick={() => toggleFooter(item.name, names)}
          >
            <span className="uk-desk__box" aria-hidden>[<b>{on ? 'x' : ' '}</b>]</span>
            <span className={on ? 'is-on' : ''}>{label}</span>
          </button>
        );
      })}
      </div>
    </div>
  );
}
