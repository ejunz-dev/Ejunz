import { useEffect, useMemo, useRef, useState } from 'react';
import { useUiContext } from '../context/page-data';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../service/i18n';
import { MetaIcon, type IconSource } from '../components/icons';
import { containerSectionForPage } from '../registry/container';
import { useContainerSession } from '../containers/session';

interface NavItem {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
  href?: string;
  icon?: IconSource;
}

function pageKey(name: string, template: string): string {
  if (name === 'desktop') return name;
  const fromTemplate = typeof template === 'string' ? template.replace(/\.html$/, '') : '';
  return fromTemplate || name;
}

function isDesktop(page: string): boolean {
  return page === 'desktop';
}

function isActive(item: NavItem, page: string): boolean {
  if (item.prefix) return page === item.name || page.startsWith(item.prefix);
  return page === item.name;
}

function isNavigable(item: NavItem, routeMap: Record<string, string>): boolean {
  return Boolean(item.href || routeMap[item.name]);
}

function readNavItems(value: unknown): NavItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NavItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}

export function Apps({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ui = useUiContext();
  const routeMap = useRouteMap();
  const session = useContainerSession();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const items = useMemo(
    () => readNavItems(ui.navItems).filter((item) => !isDesktop(item.name) && isNavigable(item, routeMap)),
    [routeMap, ui.navItems],
  );
  const shown = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return items;
    return items.filter((item) => `${item.displayName || ''} ${item.name}`.toLowerCase().includes(text));
  }, [items, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelected(0);
      return undefined;
    }
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (!coarse) input.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;
  const current = shown[Math.min(selected, Math.max(0, shown.length - 1))];

  const openItem = (index: number) => {
    const item = shown[index];
    if (!item) return;
    session?.openItem(item);
    onClose();
  };

  return (
    <div
      className="desk-apps"
      role="dialog"
      aria-modal="true"
      aria-label={i18n('Apps')}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget || (event.target as HTMLElement).dataset.backdrop) onClose();
      }}
    >
      <label className="desk-apps__search">
        <svg viewBox="0 0 24 24" aria-hidden><circle cx="11" cy="11" r="6" /><path d="M20 20l-3.5-3.5" /></svg>
        <input
          ref={input}
          type="search"
          value={query}
          placeholder={i18n('Search')}
          aria-label={i18n('Search the apps')}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') { event.preventDefault(); setSelected((index) => Math.min(shown.length - 1, index + 1)); }
            else if (event.key === 'ArrowLeft') { event.preventDefault(); setSelected((index) => Math.max(0, index - 1)); }
            else if (event.key === 'Enter') { event.preventDefault(); openItem(selected); }
          }}
        />
      </label>
      <div className="desk-apps__scroll" data-backdrop="1">
        <div className="desk-apps__grid" role="listbox" aria-label={query.trim() ? i18n('Search results') : i18n('Apps')} data-backdrop="1">
          {shown.map((item, index) => {
            const label = i18n(item.displayName || item.name);
            const section = containerSectionForPage(item.name, ui);
            const route = section?.launchPage || item.name;
            const running = session?.containers.some((win) => {
              if (win.closing) return false;
              const page = pageKey(win.page.name, win.page.template);
              const pageSection = containerSectionForPage(page, win.page.args.UiContext);
              return isActive(item, page) || Boolean(section?.launchPage && pageSection?.launchPage === section.launchPage);
            }) ?? false;
            return (
              <button
                key={`${item.name}:${item.href || ''}`}
                type="button"
                role="option"
                aria-selected={index === selected}
                className="desk-apps__cell"
                title={label}
                onMouseEnter={() => setSelected(index)}
                onClick={() => openItem(index)}
              >
                <span className="desk-apps__icon">
                  <MetaIcon icon={item.icon} title={label} size={38} />
                </span>
                <span className="desk-apps__name">{label}</span>
                <span className={`desk-apps__dot${running ? ' is-on' : ''}`} />
              </button>
            );
          })}
          {query.trim() && !shown.length ? <p className="desk-apps__empty">{i18n('Nothing matches')} “{query.trim()}”</p> : null}
        </div>
      </div>
      <p className="desk-apps__hint">{current ? i18n(current.displayName || current.name) : ''}</p>
    </div>
  );
}
