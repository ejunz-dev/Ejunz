import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { createPortal } from 'react-dom';
import { PageDataProvider, usePageData, type PageData } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../i18n';
import { pageComponent } from '../registry/page';
import { loadPage } from './load-page';
import UserSudo from '../pages/user_sudo';
import { cancelSudoRequests, completeSudoRequests, getSudoOverlayTarget, hasSudoRequests, installSudoFetch, requestSudo, subscribeSudo, subscribeSudoOverlayTarget } from './sudo';
import { pageKey } from './nav';
import { useCompact } from './compact';
import { Dock, useCovered } from './Dock';
import { TopBar } from './TopBar';
import { WallpaperLayer } from './DesktopSettings';
import { WindowFrame } from './WindowFrame';
import { useDeskSession, DeskSession } from './session';
import { useDocumentTheme } from './useDocumentTheme';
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

function SudoGate() {
  const shell = usePageData();
  const directSudo = pageKey(shell.name, shell.template) === 'user_sudo';
  const sudoMethod = String(shell.args.sudoMethod || '').toLowerCase();
  const sudoTarget = typeof shell.args.sudoTarget === 'string' ? shell.args.sudoTarget : '';
  const [open, setOpen] = useState(hasSudoRequests());
  const sudoOverlayTarget = useSyncExternalStore(subscribeSudoOverlayTarget, getSudoOverlayTarget, getSudoOverlayTarget);

  useEffect(() => {
    const update = () => setOpen(hasSudoRequests());
    const unsubscribe = subscribeSudo(update);
    update();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!directSudo) return;
    let target = '/';
    try {
      const url = new URL(sudoTarget, window.location.href);
      if (url.origin === window.location.origin) target = `${url.pathname}${url.search}${url.hash}`;
    } catch { /* keep the safe fallback */ }
    history.replaceState(history.state, '', target);
    requestSudo(() => {
      if (sudoMethod === 'get') window.location.assign(target);
    });
  }, [directSudo, sudoMethod, sudoTarget]);

  if (!open) return null;
  const close = () => { if (!directSudo) cancelSudoRequests(); };
  const complete = completeSudoRequests;
  const embedded = !directSudo || sudoMethod === 'get';
  const inWindow = !!sudoOverlayTarget && !directSudo;
  const overlay = (
    <div
      className={`desk-sudo-overlay${inWindow ? ' desk-sudo-overlay--window' : ''}`}
      role="presentation"
      onPointerDown={(event) => { if (!inWindow && event.target === event.currentTarget) close(); }}
    >
      <section
        className={`desk-sudo-dialog${inWindow ? ' desk-sudo-dialog--window' : ''}`}
        role={inWindow ? 'region' : 'dialog'}
        aria-modal={inWindow ? undefined : true}
        aria-labelledby="desk-sudo-title"
      >
        <header>
          <h2 id="desk-sudo-title">{i18n('Confirm Access')}</h2>
          {!directSudo ? <button type="button" aria-label={i18n('Close')} onClick={close}>×</button> : null}
        </header>
        <UserSudo embedded={embedded} onComplete={complete} />
      </section>
    </div>
  );
  return inWindow && sudoOverlayTarget ? createPortal(overlay, sudoOverlayTarget) : overlay;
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
  const session = useDeskSession();
  const covered = useCovered();
  const compact = useCompact();
  const root = useRef<HTMLDivElement>(null);
  useKeyboard(root);
  useEffect(() => installSudoFetch(), []);
  return (
    <div ref={root} className={`desk theme--${theme}${covered ? ' is-covered' : ''}${compact ? ' is-compact' : ''}`}>
      <WallpaperLayer />
      <TopBar />
      <div className="desk-workspace" ref={session?.workspaceRef}>
        <DesktopWidgets />
        {session?.windows.map((win) => <WindowFrame key={win.id} win={win} />)}
      </div>
      <Dock />
      <SudoGate />
    </div>
  );
}

export function DesktopLayout(_props: PropsWithChildren) {
  return (
    <DeskSession>
      <Chrome />
    </DeskSession>
  );
}
