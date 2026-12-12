import { Suspense, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { PageDataProvider, usePageData, type PageData } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';
import { pageComponent } from '../registry/page';
import { loadPage } from './load-page';
import { useCompact } from './compact';
import { Dock } from '../components/Dock';
import { TopBar, TopBarSidebar } from '../components/TopBar';
import { SidebarProvider } from '../components/sidebar';
import { Apps } from './Apps';
import { Icon } from '../components/icon';
import { useCovered } from './useCovered';
import { WallpaperLayer } from '../components/wallpaper/WallpaperLayer';
import { ContainerFrame } from '../containers/UnitContainerFrame';
import { useContainerSession, ContainerSession } from '../containers/session';
import { useDocumentTheme } from '../service/theme/useDocumentTheme';
import { SudoGate } from '../components/sudo/SudoGate';
import { WindowSwitcher } from './WindowSwitcher';
import './desktop.css';
import './interior.css';

export function PlainLayout({ children }: PropsWithChildren) {
  const theme = useDocumentTheme();
  return <div className={`desk-plain theme--${theme}`}>{children}</div>;
}

function DesktopWidgets() {
  const shell = usePageData();
  const buildUrl = useBuildUrl();
  const Page = pageComponent('desktop');
  const shellUi = shell.args.UiContext || {};
  const shellColumns = shell.args.desktopColumns ?? shellUi.desktopColumns;
  const hasDesktopContext = shellUi.desktopShellLoaded === true
    || (Array.isArray(shellColumns) && shellColumns.length > 0);
  const [desktopPage, setDesktopPage] = useState<PageData | null>(() => (
    hasDesktopContext ? shell : null
  ));
  const domainId = shellUi.domainId;

  useEffect(() => {
    let active = true;
    if (hasDesktopContext) {
      setDesktopPage(shell);
      return () => { active = false; };
    }
    setDesktopPage(null);
    void loadPage(buildUrl('desktop'), shell, { followRedirect: false })
      .then((page) => { if (active) setDesktopPage(page); })
      .catch(() => { if (active) setDesktopPage(null); });
    return () => { active = false; };
  }, [buildUrl, domainId, shellColumns, shell]);

  const desktopUi = desktopPage?.args.UiContext || {};
  const columns = desktopPage?.args.desktopColumns ?? desktopUi.desktopColumns;
  if (!Page || !desktopPage || !Array.isArray(columns) || !columns.length) return null;
  return (
    <div className="desk-widgets">
      <PageDataProvider initial={{
        ...desktopPage,
        name: 'desktop',
        template: 'desktop',
        args: {
          ...desktopPage.args,
          desktopColumns: columns,
          udict: desktopPage.args.udict ?? desktopUi.desktopUdict ?? {},
          domain: desktopPage.args.domain ?? desktopUi.desktopDomain ?? desktopUi.domain ?? {},
        },
      }}>
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </PageDataProvider>
    </div>
  );
}

function useKeyboard(root: { current: HTMLDivElement | null }) {
  useEffect(() => {
    const el = root.current;
    const vv = window.visualViewport;
    if (!el) return undefined;
    const apply = () => {
      const keyboard = !!vv && Math.abs(vv.scale - 1) <= 0.01 && vv.height < document.documentElement.clientHeight - 120;
      el.classList.toggle('is-kb', keyboard);
      if (!vv || Math.abs(vv.scale - 1) > 0.01) {
        el.style.height = '';
        el.style.top = '';
        return;
      }
      el.style.height = `${Math.floor(vv.height)}px`;
      el.style.top = `${Math.floor(vv.offsetTop)}px`;
    };
    const later = () => window.setTimeout(apply, 0);
    apply();
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    window.addEventListener('orientationchange', later);
    document.addEventListener('focusout', later);
    return () => {
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      window.removeEventListener('orientationchange', later);
      document.removeEventListener('focusout', later);
    };
  }, [root]);
}

function Chrome() {
  const theme = useDocumentTheme();
  const session = useContainerSession();
  const covered = useCovered();
  const compact = useCompact();
  const [appsOpen, setAppsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useKeyboard(root);
  return (
    <SidebarProvider defaultOpen={false} breakpoint={701} className="desk-sidebar-wrapper">
      <div ref={root} className={`desk theme--${theme}${covered ? ' is-covered' : ''}${compact ? ' is-compact' : ''}`} data-ui-next-refraction="off">
        <WallpaperLayer />
        <TopBar />
        <div className="desk-workspace" ref={session?.workspaceRef}>
          <DesktopWidgets />
          {session?.containers.map((win) => <ContainerFrame key={win.id} win={win} />)}
        </div>
        <Apps open={appsOpen} onClose={() => setAppsOpen(false)} />
        <Dock
          appsOpen={appsOpen}
          onToggleApps={() => setAppsOpen((open) => !open)}
          covered={covered}
          compact={compact}
          getIcon={(item) => <Icon icon={item.icon} title={i18n(item.displayName || item.name)} />}
        />
        <SudoGate />
        {session?.windowSwitcherOpen ? <WindowSwitcher /> : null}
      </div>
      <TopBarSidebar />
    </SidebarProvider>
  );
}

export function DesktopLayout(_props: PropsWithChildren) {
  return (
    <ContainerSession>
      <Chrome />
    </ContainerSession>
  );
}
