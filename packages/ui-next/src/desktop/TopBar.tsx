import { useEffect, useMemo, useState } from 'react';
import brandMark from '../components/navigation/nav-logo-small_dark.png';
import { Link } from '../components/link';
import { usePageData, useUiContext, useUserContext } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../i18n';
import { desktopRoute, isActive, isNavigable, pageKey, readNavItems, type NavItem } from './nav';
import { containerSectionForPage } from '../registry/container';
import { useContainerSession } from '../containers/session';

interface DomainItem {
  _id?: string;
  name?: string;
  avatar?: string;
  avatarUrl?: string;
}

interface NavDropdownData {
  badge?: 'SU' | 'MOD' | null;
  items?: NavItem[];
}

function avatarUrl(domain: DomainItem | null | undefined): string {
  return domain?.avatarUrl || '';
}

function isGuest(user: Record<string, any>): boolean {
  return !user || user._id == null || user._id === 0 || user._id === '0';
}

function useClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function useMenuCloser(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest('.desk-menu, .desk-menu__trigger')) close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [close, open]);
}

function LogoutButton() {
  const [busy, setBusy] = useState(false);
  const buildUrl = useBuildUrl();
  const logout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(buildUrl('user_logout'), { method: 'POST', credentials: 'same-origin' });
      if (response.redirected) window.location.href = response.url;
      else window.location.reload();
    } catch {
      window.location.href = buildUrl('user_logout');
    }
  };
  return (
    <button type="button" className="desk-menu__item" role="menuitem" onClick={() => void logout()} disabled={busy}>
      {busy ? i18n('Logging out…') : i18n('Logout')}
    </button>
  );
}

export function TopBar() {
  const { name, template } = usePageData();
  const ui = useUiContext();
  const user = useUserContext();
  const routeMap = useRouteMap();
  const buildUrl = useBuildUrl();
  const clock = useClock();
  const page = pageKey(name, template);
  const guest = isGuest(user);
  const session = useContainerSession();
  const navItems = readNavItems(ui.navItems).filter((item) => isNavigable(item, routeMap));
  const brandUrl = ui.navBrandUrl || '/';
  const navDropdown = ui.navDropdown && typeof ui.navDropdown === 'object' ? ui.navDropdown as NavDropdownData : {};
  const adminItems = (Array.isArray(navDropdown.items) ? navDropdown.items : []).filter((item) => routeMap[item.name]);
  const currentDomain = String(ui.domainId || 'system');
  const domains = useMemo(() => (Array.isArray(ui.joinedDomains) ? ui.joinedDomains as DomainItem[] : []), [ui.joinedDomains]);
  const desktop = desktopRoute(routeMap);
  const preferred = page === 'market' ? 'market' : page === 'ejunz_agent' ? 'ejunz_agent' : desktop;
  const domainTarget = preferred && routeMap[preferred] ? preferred : desktop;

  const [domainOpen, setDomainOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const closeMenus = () => {
    setDomainOpen(false);
    setUserOpen(false);
    setAdminOpen(false);
    setAppOpen(false);
  };
  useMenuCloser(domainOpen || userOpen || adminOpen || appOpen, closeMenus);

  const alive = session?.containers.filter((win) => !win.closing) ?? [];
  const front = alive.find((win) => win.id === session?.focusedId && !win.minimized)
    ?? alive.filter((win) => !win.minimized).sort((a, b) => b.z - a.z)[0];
  const frontRoute = front ? pageKey(front.page.name, front.page.template) : '';
  const frontContext = front?.page.args.UiContext || ui;
  const frontSection = containerSectionForPage(frontRoute, frontContext);
  const frontItem = navItems.find((item) => isActive(item, frontSection?.launchPage || frontRoute));
  const appName = front ? i18n(frontItem?.displayName || front.title) : i18n('Desktop');
  const appDetail = front && front.title !== appName ? front.title : '';

  const uid = String(user._id ?? '');
  const avatar = user.avatarUrl || user.avatar;
  const avatarLabel = String(user.uname || `#${uid}`).slice(0, 1).toUpperCase();

  return (
    <header className="desk-topbar" id="topbar">
      <div className="desk-topbar__side desk-topbar__side--left">
        <a className="desk-brand" href={brandUrl} aria-label="Ejunz">
          <img src={brandMark} alt="" />
        </a>
        <nav className="desk-topbar__nav" aria-label={i18n('Menus')}>
        {front ? (
          <div className="desk-menu desk-menu--app">
            <button
              type="button"
              className="desk-app desk-menu__trigger"
              aria-expanded={appOpen}
              aria-haspopup="menu"
              title={appDetail ? `${appName}: ${appDetail}` : appName}
              onClick={() => {
                setDomainOpen(false);
                setUserOpen(false);
                setAdminOpen(false);
                setAppOpen((open) => !open);
              }}
            >
              <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden>
                <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="#000" stroke="#333" />
                <path d="M9 11l5.5 5L9 21" stroke="#ededed" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M16.5 21.5H23" stroke="#ededed" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
              <span className="desk-app__name">{appName}</span>
              {appDetail ? <span className="desk-app__detail">{appDetail}</span> : null}
            </button>
            {appOpen ? (
              <div className="desk-menu__panel" role="menu">
                <div className="desk-menu__label">{appName}</div>
                <button type="button" className="desk-menu__item" role="menuitem" onClick={() => { session?.minimize(front.id); closeMenus(); }}>{i18n('Minimize')}</button>
                <button type="button" className="desk-menu__item" role="menuitem" onClick={() => { session?.toggleMax(front.id); closeMenus(); }}>{front.maximized ? i18n('Restore Size') : i18n('Maximize')}</button>
                <button type="button" className="desk-menu__item" role="menuitem" onClick={() => { session?.close(front.id); closeMenus(); }}>{i18n('Close Container')}</button>
              </div>
            ) : null}
          </div>
        ) : (
          <span className="desk-app desk-app--idle">
            <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden>
              <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="#000" stroke="#333" />
              <path d="M9 11l5.5 5L9 21" stroke="#ededed" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M16.5 21.5H23" stroke="#ededed" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            <span className="desk-app__name">{i18n('Desktop')}</span>
          </span>
        )}
          <div className="desk-topbar__items" aria-label={i18n('Menus')}>
            {navItems.map((item) => {
              const itemPage = frontSection?.launchPage || frontRoute || page;
              const active = isActive(item, itemPage);
              const label = i18n(item.displayName || item.name);
              const href = item.href || buildUrl(item.name, item.args);
              return (
                <a
                  key={`${item.name}:${item.href || item.prefix || ''}`}
                  href={href}
                  className={`desk-topbar__link desk-topbar__nav-item${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  title={label}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    closeMenus();
                    session?.openItem(item);
                  }}
                >
                  {label}
                </a>
              );
            })}
          </div>
        </nav>
      </div>
      <div className="desk-topbar__side desk-topbar__side--right">
        {guest ? (
          <>
            <Link to="user_login" className="desk-topbar__link">{i18n('Login')}</Link>
            {routeMap.user_register ? <Link to="user_register" className="desk-topbar__link">{i18n('Sign Up')}</Link> : null}
          </>
        ) : (
          <>
            <div className="desk-menu">
              <button
                type="button"
                className="desk-topbar__btn desk-menu__trigger"
                aria-expanded={domainOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setUserOpen(false);
                  setAdminOpen(false);
                  setDomainOpen((open) => !open);
                }}
              >
                {avatarUrl(ui.domain) ? <img className="desk-avatar" src={avatarUrl(ui.domain)} alt="" /> : null}
                <span>{ui.domain?.name || currentDomain}</span>
              </button>
              {domainOpen ? (
                <div className="desk-menu__panel" role="menu">
                  <div className="desk-menu__label">{i18n('desktop_domain')}</div>
                  {domains.map((domain) => {
                    const id = String(domain._id || 'system');
                    const href = domainTarget ? buildUrl(domainTarget, { domainId: id }) : '/';
                    return (
                      <a key={id} href={href} className={`desk-menu__item${id === currentDomain ? ' is-active' : ''}`} role="menuitem" onClick={closeMenus}>
                        {avatarUrl(domain) ? <img className="desk-avatar" src={avatarUrl(domain)} alt="" /> : null}
                        <span>{domain.name || id}</span>
                      </a>
                    );
                  })}
                  {routeMap.desktop_domain ? <Link to="desktop_domain" className="desk-menu__item" role="menuitem" onClick={closeMenus}>{i18n('desktop_domain')}</Link> : null}
                </div>
              ) : null}
            </div>
            <div className="desk-menu">
              <button
                type="button"
                className="desk-topbar__btn desk-menu__trigger"
                aria-expanded={userOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setDomainOpen(false);
                  setAdminOpen(false);
                  setUserOpen((open) => !open);
                }}
              >
                {avatar ? <img className="desk-avatar" src={avatar} alt="" /> : <span className="desk-avatar desk-avatar--letter" aria-hidden>{avatarLabel}</span>}
                <span>{user.uname || `#${uid}`}</span>
              </button>
              {userOpen ? (
                <div className="desk-menu__panel" role="menu">
                  {routeMap.user_detail ? <Link href={buildUrl('user_detail', { uid })} className="desk-menu__item" role="menuitem">{i18n('My Profile')}</Link> : null}
                  {routeMap.desktop_messages ? <Link to="desktop_messages" className="desk-menu__item" role="menuitem">{i18n('desktop_messages')}</Link> : null}
                  {routeMap.desktop_settings ? <Link to="desktop_settings" params={{ category: 'account' }} className="desk-menu__item" role="menuitem">{i18n('desktop_account')}</Link> : null}
                  {routeMap.desktop_settings ? <Link to="desktop_settings" params={{ category: 'preference' }} className="desk-menu__item" role="menuitem">{i18n('desktop_preference')}</Link> : null}
                  {routeMap.desktop_security ? (
                    <a
                      href={buildUrl('desktop_security')}
                      className="desk-menu__item"
                      role="menuitem"
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                        event.preventDefault();
                        closeMenus();
                        session?.openItem({ name: 'desktop_security', displayName: 'Settings' });
                      }}
                    >
                      {i18n('Settings')}
                    </a>
                  ) : null}
                  <LogoutButton />
                </div>
              ) : null}
            </div>
            {adminItems.length ? (
              <div className="desk-menu">
                <button
                  type="button"
                  className="desk-topbar__btn desk-menu__trigger"
                  aria-expanded={adminOpen}
                  aria-label={i18n('Management')}
                  aria-haspopup="menu"
                  onClick={() => {
                    setDomainOpen(false);
                    setUserOpen(false);
                    setAdminOpen((open) => !open);
                  }}
                >
                  {navDropdown.badge || '⚙'}
                </button>
                {adminOpen ? (
                  <div className="desk-menu__panel" role="menu">
                    {adminItems.map((item) => (
                      <Link key={item.name} to={item.name} params={item.args} className="desk-menu__item" role="menuitem" onClick={closeMenus}>
                        {i18n(item.displayName || item.name)}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
        <time className="desk-clock" dateTime={new Date().toISOString()}>{clock}</time>
      </div>
    </header>
  );
}
