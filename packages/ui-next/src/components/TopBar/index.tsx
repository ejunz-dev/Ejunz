import { useEffect, useMemo, useState, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import brandMark from '../../../pub/nav-logo-small_dark.png';
import { useUiContext, useUserContext } from '../../context/page-data';
import { useNavigate } from '../../context/router';
import { useBuildUrl } from '../../hooks/use-build-url';
import { useRouteMap } from '../../hooks/use-route-map';
import { i18n } from '../../service/i18n';
import { useContainerNavigate, useContainerSession } from '../../containers/session';
import { Symbol } from '../symbol';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from '../sidebar';

interface NavItem {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
  href?: string;
}

function isNavigable(item: NavItem, routeMap: Record<string, string>): boolean {
  return Boolean(item.href || routeMap[item.name]);
}

function readNavItems(value: unknown): NavItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NavItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}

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

type TopBarLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href?: string;
  to?: string;
  params?: Record<string, string>;
  children?: ReactNode;
};

function isModifiedEvent(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

function TopBarLink({ href, to, params, onClick, target, download = false, children, ...rest }: TopBarLinkProps) {
  const buildUrl = useBuildUrl();
  const navigate = useNavigate();
  const deskNavigate = useContainerNavigate();
  const resolvedHref = to ? buildUrl(to, params) : (href ?? '#');

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || isModifiedEvent(event)) return;
    if (target && target !== '_self') return;
    if (download || resolvedHref.startsWith('#')) return;
    const resolved = new URL(resolvedHref, window.location.href);
    if (resolved.pathname === window.location.pathname && resolved.hash) return;
    event.preventDefault();
    if (deskNavigate) deskNavigate(resolvedHref);
    else navigate(resolvedHref);
  };

  return <a href={resolvedHref} onClick={handleClick} target={target} download={download} {...rest}>{children}</a>;
}

function LogoutButton({ sidebar = false }: { sidebar?: boolean }) {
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
  const label = busy ? i18n('Logging out…') : i18n('Logout');
  if (sidebar) return <SidebarMenuButton onClick={() => void logout()} disabled={busy}>{label}</SidebarMenuButton>;
  return <button type="button" className="desk-menu__item" role="menuitem" onClick={() => void logout()} disabled={busy}>{label}</button>;
}

export function TopBarSidebar() {
  const ui = useUiContext();
  const user = useUserContext();
  const routeMap = useRouteMap();
  const buildUrl = useBuildUrl();
  const session = useContainerSession();
  const { setOpenMobile } = useSidebar();
  const navItems = readNavItems(ui.navItems).filter((item) => isNavigable(item, routeMap));
  const guest = isGuest(user);
  const uid = String(user._id ?? '');
  const currentDomain = String(ui.domainId || 'system');
  const domains = useMemo(() => (Array.isArray(ui.joinedDomains) ? ui.joinedDomains as DomainItem[] : []), [ui.joinedDomains]);
  const domainTarget = routeMap.manage_setting ? 'manage_setting' : undefined;
  const navDropdown = ui.navDropdown && typeof ui.navDropdown === 'object' ? ui.navDropdown as NavDropdownData : {};
  const adminItems = (Array.isArray(navDropdown.items) ? navDropdown.items : []).filter((item) => routeMap[item.name]);
  const closeSidebar = () => setOpenMobile(false);

  return (
    <Sidebar className="desk-mobile-sidebar" collapsible="offcanvas" aria-label={i18n('Menus')}>
      <SidebarHeader className="desk-mobile-sidebar__header">
        <div className="desk-mobile-sidebar__brand">
          <img src={brandMark} alt="" />
          <span>{i18n('Menus')}</span>
        </div>
        <button type="button" className="desk-mobile-sidebar__close" aria-label={i18n('Close')} onClick={closeSidebar}>
          <Symbol name="history:close-outline-16" size={18} />
        </button>
      </SidebarHeader>
      <SidebarContent>
        {navItems.length ? (
          <SidebarGroup>
            <SidebarGroupLabel>{i18n('Menus')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map((item) => {
                  const label = i18n(item.displayName || item.name);
                  const href = item.href || buildUrl(item.name, item.args);
                  return (
                    <SidebarMenuItem key={`${item.name}:${item.href || item.prefix || ''}`}>
                      <SidebarMenuButton
                        render={<a href={href} />}
                        onClick={(event) => {
                          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                          event.preventDefault();
                          closeSidebar();
                          session?.openItem(item);
                        }}
                      >
                        {label}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null}
        {guest ? null : (
          <>
            {domains.length ? (
              <SidebarGroup>
                <SidebarGroupLabel>{i18n('desktop_domain')}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {domains.map((domain) => {
                      const id = String(domain._id || 'system');
                      return (
                        <SidebarMenuItem key={id}>
                          <SidebarMenuButton isActive={id === currentDomain} render={(
                            <TopBarLink
                              to={domainTarget}
                              href={domainTarget ? undefined : '/'}
                              params={domainTarget ? { domainId: id } : undefined}
                              onClick={closeSidebar}
                            />
                          )}>
                            {domain.name || id}
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ) : null}
            <SidebarGroup>
              <SidebarGroupLabel>{user.uname || `#${uid}`}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {routeMap.user_detail ? (
                    <SidebarMenuItem>
                      <SidebarMenuButton render={<TopBarLink href={buildUrl('user_detail', { uid })} onClick={closeSidebar} />}>
                        {i18n('My Profile')}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ) : null}
                  {routeMap.desktop_messages ? (
                    <SidebarMenuItem>
                      <SidebarMenuButton render={<TopBarLink to="desktop_messages" onClick={closeSidebar} />}>
                        {i18n('desktop_messages')}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ) : null}
                  {routeMap.manage_setting ? (
                    <SidebarMenuItem>
                      <SidebarMenuButton render={<TopBarLink to="manage_setting" onClick={closeSidebar} />}>
                        {i18n('Settings')}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ) : null}
                  <SidebarMenuItem><LogoutButton sidebar /></SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            {adminItems.length ? (
              <SidebarGroup>
                <SidebarGroupLabel>{i18n('Management')}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {adminItems.map((item) => (
                      <SidebarMenuItem key={item.name}>
                        <SidebarMenuButton render={<TopBarLink to={item.name} params={item.args} onClick={closeSidebar} />}>
                          {i18n(item.displayName || item.name)}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ) : null}
          </>
        )}
      </SidebarContent>
    </Sidebar>
  );
}

export interface TopBarProps {
  className?: string;
  id?: string;
}

export function TopBar({ className = 'desk-topbar', id = 'topbar' }: TopBarProps) {
  const ui = useUiContext();
  const user = useUserContext();
  const routeMap = useRouteMap();
  const buildUrl = useBuildUrl();
  const clock = useClock();
  const guest = isGuest(user);
  const session = useContainerSession();
  const navItems = readNavItems(ui.navItems).filter((item) => isNavigable(item, routeMap));
  const brandUrl = ui.navBrandUrl || '/';
  const navDropdown = ui.navDropdown && typeof ui.navDropdown === 'object' ? ui.navDropdown as NavDropdownData : {};
  const adminItems = (Array.isArray(navDropdown.items) ? navDropdown.items : []).filter((item) => routeMap[item.name]);
  const currentDomain = String(ui.domainId || 'system');
  const domains = useMemo(() => (Array.isArray(ui.joinedDomains) ? ui.joinedDomains as DomainItem[] : []), [ui.joinedDomains]);
  const domainTarget = routeMap.manage_setting ? 'manage_setting' : undefined;

  const [domainOpen, setDomainOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const closeMenus = () => {
    setDomainOpen(false);
    setUserOpen(false);
    setAdminOpen(false);
  };
  useMenuCloser(domainOpen || userOpen || adminOpen, closeMenus);

  const uid = String(user._id ?? '');
  const avatar = user.avatarUrl || user.avatar;
  const avatarLabel = String(user.uname || `#${uid}`).slice(0, 1).toUpperCase();

  return (
    <header className={className} id={id}>
      <div className="desk-topbar__side desk-topbar__side--left">
        <a className="desk-brand" href={brandUrl} aria-label="Ejunz">
          <img src={brandMark} alt="" />
        </a>
        <nav className="desk-topbar__nav" aria-label={i18n('Menus')}>
          <div className="desk-topbar__items">
            {navItems.map((item) => {
              const label = i18n(item.displayName || item.name);
              const href = item.href || buildUrl(item.name, item.args);
              return (
                <a
                  key={`${item.name}:${item.href || item.prefix || ''}`}
                  href={href}
                  className="desk-topbar__link desk-topbar__nav-item"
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
        {guest ? null : (
          <div className="desk-topbar__desktop-actions">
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
                  {routeMap.user_detail ? <TopBarLink href={buildUrl('user_detail', { uid })} className="desk-menu__item" role="menuitem">{i18n('My Profile')}</TopBarLink> : null}
                  {routeMap.desktop_messages ? <TopBarLink to="desktop_messages" className="desk-menu__item" role="menuitem">{i18n('desktop_messages')}</TopBarLink> : null}
                  {routeMap.manage_setting ? <TopBarLink to="manage_setting" className="desk-menu__item" role="menuitem" onClick={closeMenus}>{i18n('Settings')}</TopBarLink> : null}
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
                      <TopBarLink key={item.name} to={item.name} params={item.args} className="desk-menu__item" role="menuitem" onClick={closeMenus}>
                        {i18n(item.displayName || item.name)}
                      </TopBarLink>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
        <time className="desk-clock" dateTime={new Date().toISOString()}>{clock}</time>
        <SidebarTrigger className="desk-topbar__nav-toggle desk-topbar__btn" aria-label={i18n('Menus')} />
      </div>
    </header>
  );
}
