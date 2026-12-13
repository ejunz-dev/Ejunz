import { useUiContext } from '../../context/page-data';
import { i18n } from '../../service/i18n';
import { dockDraftShown, toggleDock, useDockRevision } from './dock-pins';
import { readApps } from '../../desktop/app-items';
import './dock-settings.css';

export function DockSettings() {
  const ui = useUiContext();
  useDockRevision();
  const apps = readApps(ui.apps);
  const names = apps.map((item) => item.name);
  return (
    <div className="dock-settings">
      <p className="dock-settings__note">{i18n('Choose the apps kept in the bottom bar. Stored on this server when you save. Every app stays in Apps.')}</p>
      <div className="dock-settings__checks" role="group" aria-label={i18n('Dock')}>
      {apps.map((item) => {
        const on = dockDraftShown(item.name, names);
        const label = i18n(item.displayName || item.name);
        return (
          <button
            key={item.name}
            type="button"
            className="dock-settings__check"
            aria-pressed={on}
            onClick={() => toggleDock(item.name, names)}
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
