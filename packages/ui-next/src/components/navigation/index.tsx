import { useEffect, useMemo, useState } from 'react';
import navLogo from './nav-logo-small_dark.png';
import { Link } from '../link';
import { usePageData, useUiContext, useUserContext } from '../../context/page-data';
import { useBuildUrl } from '../../hooks/use-build-url';
import { useRouteMap } from '../../hooks/use-route-map';
import { i18n } from '../../i18n';
import { useNavigationActions, type MobileNavAction } from './context';
import './navigation.css';

interface DomainItem {
  _id?: string;
  name?: string;
  avatar?: string;
  avatarUrl?: string;
}

interface NavItem {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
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

function activeFor(name: string, prefix: string | undefined, pageName: string, template: string): boolean {
  const page = template.replace(/\.html$/, '') || pageName;
  if (!prefix) return page === name;
  return page === name || page.startsWith(prefix);
}

function HamburgerIcon({ active = false }: { active?: boolean }) {
  return (
    <span className={`uix-hamburger${active ? ' is-active' : ''}`} aria-hidden>
      <span />
      <span />
      <span />
    </span>
  );
}

function MobileNavActions({ actions, side }: { actions: MobileNavAction[]; side: 'left' | 'right' }) {
  if (!actions.length) return null;
  return (
    <div className={`uix-mobile-header__actions uix-mobile-header__actions--${side}`}>
      {actions.map((action) => (
        <div className="uix-mobile-header__action-wrap" key={action.id}>
          <button
            type="button"
            className={`uix-mobile-header__action${action.active ? ' is-active' : ''}`}
            onClick={action.onClick}
            aria-label={action.label}
            aria-pressed={action.active}
            aria-expanded={action.popup ? action.popupOpen : undefined}
            title={action.label}
          >
            {action.icon}
          </button>
          {action.popup && action.popupOpen ? action.popup : null}
        </div>
      ))}
    </div>
  );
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
  return <button type="button" className="uix-nav__menu-link" onClick={() => void logout()} disabled={busy}>{busy ? i18n('Logging out…') : i18n('Logout')}</button>;
}

function UserMenu({ user, domain, navDropdown, mobile = false }: { user: Record<string, any>; domain: DomainItem | null; navDropdown?: NavDropdownData; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const buildUrl = useBuildUrl();
  const routeMap = useRouteMap();
  const uid = String(user._id);
  const avatar = user.avatarUrl || user.avatar;
  const avatarLabel = String(user.uname || `#${uid}`).slice(0, 1).toUpperCase();
  return (
    <div
      className="uix-nav__menu-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button type="button" className="uix-nav__user" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {avatar ? <img src={avatar} alt="" /> : <span className="uix-nav__avatar-placeholder" aria-hidden>{avatarLabel}</span>}
        <span>{user.uname || `#${uid}`}</span><span aria-hidden>⌄</span>
      </button>
      <div className={`uix-nav__menu${open ? ' is-open' : ''}`} role="menu" aria-hidden={!open}>
        {routeMap.user_detail ? <Link href={buildUrl('user_detail', { uid })} className="uix-nav__menu-link">{i18n('My Profile')}</Link> : null}
        {routeMap.desktop_messages ? <Link to="desktop_messages" className="uix-nav__menu-link">{i18n('desktop_messages')}</Link> : null}
        {routeMap.desktop_settings ? <>
          <div className="uix-nav__menu-separator" />
          <Link to="desktop_settings" params={{ category: 'domain' }} className="uix-nav__menu-link">@ {domain?.name || i18n('Domain')}</Link>
          <Link to="desktop_settings" params={{ category: 'account' }} className="uix-nav__menu-link">{i18n('desktop_account')}</Link>
          <Link to="desktop_settings" params={{ category: 'preference' }} className="uix-nav__menu-link">{i18n('desktop_preference')}</Link>
        </> : null}
        {routeMap.desktop_security ? <Link to="desktop_security" className="uix-nav__menu-link">{i18n('desktop_security')}</Link> : null}
        {routeMap.desktop_domain ? <Link to="desktop_domain" className="uix-nav__menu-link">{i18n('desktop_domain')}</Link> : null}
        {mobile && navDropdown?.items?.length ? <>
          {navDropdown.items.some((item) => routeMap[item.name]) ? <div className="uix-nav__menu-separator" /> : null}
          {navDropdown.items.filter((item) => routeMap[item.name]).map((item) => <Link key={item.name} to={item.name} params={item.args} className="uix-nav__menu-link" onClick={() => setOpen(false)}>{i18n(item.displayName || item.name)}</Link>)}
        </> : null}
        {routeMap.desktop_files && user.priv != null && user.priv !== 0 ? <Link to="desktop_files" className="uix-nav__menu-link">{i18n('desktop_files')}</Link> : null}
        <div className="uix-nav__menu-separator" />
        <LogoutButton />
      </div>
    </div>
  );
}

function AdminMenu({ menu }: { menu: NavDropdownData }) {
  const [open, setOpen] = useState(false);
  const routeMap = useRouteMap();
  const items = Array.isArray(menu.items) ? menu.items.filter((item) => routeMap[item.name]) : [];
  if (!items.length) return null;
  const badge = menu.badge || '⚙';
  const badgeClass = menu.badge === 'SU' ? 'uix-nav__admin-badge--su' : menu.badge === 'MOD' ? 'uix-nav__admin-badge--mod' : 'uix-nav__admin-badge--generic';
  const badgeTitle = menu.badge === 'SU' ? i18n('SuperUser') : menu.badge === 'MOD' ? i18n('Moderator') : i18n('Management');
  return (
    <div className="uix-nav__admin-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" className="uix-nav__admin" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={i18n('Management')}>
        <span className={`uix-nav__admin-badge ${badgeClass}`} title={badgeTitle}>{badge}</span><span aria-hidden>⌄</span>
      </button>
      <div className={`uix-nav__admin-menu${open ? ' is-open' : ''}`} role="menu" aria-hidden={!open}>
        {items.map((item) => <Link key={item.name} to={item.name} params={item.args} className="uix-nav__menu-link" onClick={() => setOpen(false)}>{i18n(item.displayName || item.name)}</Link>)}
      </div>
    </div>
  );
}

function DomainMenu({ current, domains, mobile = false, inline = false, onClose, targetRoute = 'desktop' }: { current: string; domains: DomainItem[]; mobile?: boolean; inline?: boolean; onClose?: () => void; targetRoute?: string }) {
  const buildUrl = useBuildUrl();
  const routeMap = useRouteMap();
  const target = routeMap[targetRoute] ? targetRoute : desktopRoute(routeMap);
  return (
    <div className={`${inline ? 'uix-domain-menu__panel' : 'uix-domain-menu'}${mobile ? ' uix-domain-menu--mobile' : ''}`}>
      <div className="uix-domain-menu__title">{i18n('desktop_domain')}</div>
      <div className="uix-domain-menu__list">
        {domains.map((domain) => {
          const id = String(domain._id || 'system');
          const href = target ? buildUrl(target, { domainId: id }) : '/';
          return <a key={id} href={href} className={`uix-domain-menu__item${id === current ? ' is-active' : ''}`} onClick={onClose}><img src={avatarUrl(domain)} alt="" /><span>{domain.name || id}{domain.name && domain.name !== id ? ` (${id})` : ''}</span></a>;
        })}
      </div>
      {routeMap.desktop_domain ? <Link to="desktop_domain" className="uix-domain-menu__footer" onClick={onClose}>⚙ {i18n('desktop_domain')}</Link> : null}
    </div>
  );
}

export function Navigation() {
  const { name, template } = usePageData();
  const { mobileNavLeft, mobileNavRight } = useNavigationActions();
  const ui = useUiContext();
  const routeMap = useRouteMap();
  const pageRoute = typeof template === 'string' ? template.replace(/\.html$/, '') : name;
  const domainTargetRoute = pageRoute === 'market' ? 'market' : pageRoute === 'ejunz_agent' ? 'ejunz_agent' : (desktopRoute(routeMap) || 'desktop');
  const user = useUserContext();
  const navItems = (Array.isArray(ui.navItems) ? ui.navItems as NavItem[] : []).filter((item) => Boolean(routeMap[item.name]));
  const navDropdown = ui.navDropdown && typeof ui.navDropdown === 'object' ? ui.navDropdown as NavDropdownData : {};
  const brandLogo = ui.navBrandLogo || navLogo;
  const brandUrl = ui.navBrandUrl || '/';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [domainsOpen, setDomainsOpen] = useState(false);
  const [mobileDomainsOpen, setMobileDomainsOpen] = useState(false);
  const guest = isGuest(user);
  const currentDomain = String(ui.domainId || 'system');
  const domains = useMemo(() => {
    const items = ui.joinedDomains || [];
    return Array.isArray(items) ? items : [];
  }, [ui.joinedDomains]);

  useEffect(() => {
    if (!mobileOpen && !domainsOpen && !mobileDomainsOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMobileOpen(false); setDomainsOpen(false); setMobileDomainsOpen(false); } };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [domainsOpen, mobileDomainsOpen, mobileOpen]);

  const closeDrawers = () => { setMobileOpen(false); setDomainsOpen(false); setMobileDomainsOpen(false); };

  return (
    <>
      <nav className="uix-nav" aria-label={i18n('Desktop')}>
        <div className="uix-nav__inner">
          <a className="uix-nav__logo" href={brandUrl} aria-label="Ejunz"><img src={brandLogo} alt="Ejunz" /></a>
          <div className="uix-nav__main">
            {navItems.map((item) => (
              <Link key={item.name} to={item.name} params={item.args} className={`uix-nav__item${activeFor(item.name, item.prefix, name, template) ? ' is-active' : ''}`}>{i18n(item.displayName || item.name)}</Link>
            ))}
          </div>
          <div className="uix-nav__secondary">
            {guest ? <><Link to="user_login" className="uix-nav__item">{i18n('Login')}</Link>{routeMap.user_register ? <Link to="user_register" className="uix-nav__signup">{i18n('Sign Up')}</Link> : null}<span className="uix-nav__badge">{i18n('Guest')}</span></> : <><div className="uix-nav__domain-wrap" onMouseEnter={() => setDomainsOpen(true)} onMouseLeave={() => setDomainsOpen(false)}><button type="button" className="uix-nav__domain" onClick={() => setDomainsOpen((value) => !value)} aria-expanded={domainsOpen}><img src={avatarUrl(ui.domain)} alt="" />{ui.domain?.name || currentDomain}<span>⌄</span></button><div className={`uix-nav__domain-dropdown${domainsOpen ? ' is-open' : ''}`}><DomainMenu inline current={currentDomain} domains={domains} targetRoute={domainTargetRoute} onClose={() => setDomainsOpen(false)} /></div></div><UserMenu user={user} domain={ui.domain} /><AdminMenu menu={navDropdown} /></>}
          </div>
          <button type="button" className="uix-nav__mobile-button" onClick={() => { setDomainsOpen(false); setMobileOpen((open) => !open); }} aria-label={i18n('Open')} aria-expanded={mobileOpen}><HamburgerIcon active={mobileOpen} /></button>
        </div>
      </nav>
      <div className={`uix-mobile-header${mobileNavLeft.length || mobileNavRight.length ? ' uix-mobile-header--base-detail' : ''}`}>
        <div className="uix-mobile-header__cluster uix-mobile-header__cluster--left">
          <button type="button" onClick={() => { setMobileOpen(false); setDomainsOpen(false); setMobileDomainsOpen((open) => !open); }} aria-label={i18n('Open')} aria-expanded={mobileDomainsOpen}><HamburgerIcon active={mobileDomainsOpen} /></button>
          <MobileNavActions actions={mobileNavLeft} side="left" />
        </div>
        <a href={brandUrl}><img src={brandLogo} alt="Ejunz" /></a>
        <div className="uix-mobile-header__cluster uix-mobile-header__cluster--right">
          <MobileNavActions actions={mobileNavRight} side="right" />
          <button type="button" onClick={() => { setDomainsOpen(false); setMobileDomainsOpen(false); setMobileOpen((open) => !open); }} aria-label={i18n('Open')} aria-expanded={mobileOpen}><HamburgerIcon active={mobileOpen} /></button>
        </div>
      </div>
      {(mobileOpen || mobileDomainsOpen) && <button type="button" className="uix-shell-backdrop" onClick={closeDrawers} aria-label={i18n('Close')} />}
      {mobileOpen ? <aside className="uix-mobile-menu"><button type="button" className="uix-mobile-menu__close" onClick={() => setMobileOpen(false)} aria-label={i18n('Close')}>×</button><div className="uix-mobile-menu__links">{navItems.map((item) => <Link key={item.name} to={item.name} params={item.args} onClick={() => setMobileOpen(false)} className={`uix-nav__item${activeFor(item.name, item.prefix, name, template) ? ' is-active' : ''}`}>{i18n(item.displayName || item.name)}</Link>)}{guest ? <><Link to="user_login" onClick={() => setMobileOpen(false)} className="uix-nav__item">{i18n('Login')}</Link>{routeMap.user_register ? <Link to="user_register" onClick={() => setMobileOpen(false)} className="uix-nav__item">{i18n('Sign Up')}</Link> : null}</> : <UserMenu user={user} domain={ui.domain} navDropdown={navDropdown} mobile />}</div></aside> : null}
      {mobileDomainsOpen && !guest ? <aside className="uix-domain-drawer"><DomainMenu current={currentDomain} domains={domains} mobile inline targetRoute={domainTargetRoute} onClose={() => setMobileDomainsOpen(false)} /></aside> : null}
    </>
  );
}
