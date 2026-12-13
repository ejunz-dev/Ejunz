import { Suspense, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { PageDataProvider } from '../context/page-data';
import { i18n } from '../service/i18n';
import { Menu } from '../components/menu';
import { store } from '../registry/store';
import { containerForPage } from '../registry/container';
import SudoContainer from '../components/sudo/SudoContainer';
import { useCompact } from '../desktop/compact';
import { useDocumentTheme } from '../service/theme/useDocumentTheme';
import { boxOf, effectsReady, playFx } from '../desktop/fx';
import { cancelSudoRequests } from '../components/sudo/sudo';
import { ContainerPageNavigation, pageEntry, useContainerSession, type ContainerRect, type ContainerWindow } from './session';
import './container.css';

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const windowMenuGlassStyle = {
  '--lg-glass-depth': 0.55,
  '--lg-glass-bend': 1.7,
  '--lg-glass-dispersion': 1.4,
  '--lg-glass-zoom': 1.29,
  '--lg-blur': '6.5px',
  '--lg-filter': 'saturate(1)',
  '--lg-glass': 'rgb(255 255 255 / 0.03)',
  '--lg-rim-shine': 0.8,
} as CSSProperties;

function usePageVersion(name: string) {
  const slot = `page:${name}` as `page:${string}`;
  return useSyncExternalStore(
    (cb) => store.subscribe(slot, cb),
    () => store.getVersion(slot),
  );
}

function useContainerVersion(name: string) {
  const slot = `container:${name}` as `container:${string}`;
  return useSyncExternalStore(
    (cb) => store.subscribe(slot, cb),
    () => store.getVersion(slot),
  );
}

export function ContainerFrame({ win }: { win: ContainerWindow }) {
  const session = useContainerSession();
  const compact = useCompact();
  const theme = useDocumentTheme();
  const page = win.page.name === 'desktop'
    ? 'desktop'
    : (typeof win.page.template === 'string' ? win.page.template.replace(/\.html$/, '') : '') || win.page.name;
  const isSudoContainer = win.route === 'sudo_auth';
  const directSudo = isSudoContainer && win.page.args.__sudoDirect === true;
  const sudoMethod = String(win.page.args.sudoMethod || '').toLowerCase();
  const pageContainer = containerForPage(page);
  usePageVersion(page);
  usePageVersion(win.page.name);
  useContainerVersion(pageContainer?.name || '');

  const frameRef = useRef<HTMLElement>(null);
  const prevRef = useRef<{ minimized: boolean; maximized: boolean; closing: boolean; box: { x: number; y: number; w: number; h: number } } | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useLayoutEffect(() => {
    const el = frameRef.current;
    const live = sessionRef.current;
    if (!el || !live) return;
    const now = { minimized: win.minimized, maximized: win.maximized, closing: !!win.closing };
    if (!effectsReady()) {
      prevRef.current = { ...now, box: boxOf(el) };
      return;
    }
    const prev = prevRef.current;
    let started = false;
    const drop = () => live.forget(win.id);
    if (!prev) started = !now.closing && !now.minimized && playFx(el, win.route, 'open');
    else if (now.closing && !prev.closing) started = playFx(el, win.route, 'close', { finish: drop });
    else if (now.minimized !== prev.minimized) started = playFx(el, win.route, now.minimized ? 'minimize' : 'restore');
    else if (!now.minimized && !now.closing && now.maximized !== prev.maximized) started = playFx(el, win.route, 'flip', { from: prev.box });
    if (now.closing && !prev?.closing && !started) drop();
    prevRef.current = { ...now, box: boxOf(el) };
  }, [win.closing, win.id, win.maximized, win.minimized, win.route, win.x, win.y, win.w, win.h]);

  if (!session) return null;
  const entry = pageEntry(win.page);
  const Page = entry?.Page;
  const Container = pageContainer?.Component;
  const fill = !!pageContainer;
  const front = session.containers.filter((item) => !item.minimized && !item.closing).sort((a, b) => b.z - a.z)[0];
  const back = compact && !win.minimized && front?.id !== win.id;
  const drawnMax = win.maximized || compact;
  const focused = session.focusedId === win.id;

  const drag = (event: ReactPointerEvent) => {
    if (drawnMax || win.closing) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    document.documentElement.classList.add('desk-dragging');
    session.focus(win.id);
    const origin = { x: event.clientX, y: event.clientY, left: win.x, top: win.y };
    const move = (ev: PointerEvent) => session.move(win.id, origin.left + ev.clientX - origin.x, origin.top + ev.clientY - origin.y);
    const end = () => {
      document.documentElement.classList.remove('desk-dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };

  const resize = (edge: Edge, event: ReactPointerEvent) => {
    if (drawnMax) return;
    event.preventDefault();
    event.stopPropagation();
    session.focus(win.id);
    document.documentElement.classList.add('desk-dragging');
    const origin = { x: event.clientX, y: event.clientY, left: win.x, top: win.y, w: win.w, h: win.h };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - origin.x;
      const dy = ev.clientY - origin.y;
      const next: ContainerRect = { x: origin.left, y: origin.top, w: origin.w, h: origin.h };
      if (edge.includes('e')) next.w = origin.w + dx;
      if (edge.includes('s')) next.h = origin.h + dy;
      if (edge.includes('w')) {
        next.w = origin.w - dx;
        next.x = origin.left + dx;
      }
      if (edge.includes('n')) {
        next.h = origin.h - dy;
        next.y = origin.top + dy;
      }
      next.w = Math.max(360, next.w);
      next.h = Math.max(240, next.h);
      session.resize(win.id, next);
    };
    const end = () => {
      document.documentElement.classList.remove('desk-dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };

  const style = drawnMax
    ? { zIndex: win.z }
    : { left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z };

  return (
    <section
      ref={frameRef}
      id={`desk-window-${win.id}`}
      tabIndex={-1}
      className={`desk-container${fill ? ' desk-container--fill' : ''}${drawnMax ? ' is-max' : ''}${win.tiled ? ' is-tiled' : ''}${focused ? ' is-focused' : ''}${win.minimized ? ' is-min' : ''}${back ? ' is-back' : ''}${win.closing ? ' is-closing' : ''}`}
      style={style}
      aria-label={win.title}
      inert={back || win.minimized || undefined}
      onPointerDown={() => { if (!win.closing) session.focus(win.id); }}
    >
      {drawnMax ? null : (['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as Edge[]).map((edge) => (
        <span key={edge} className={`desk-container__edge desk-container__edge--${edge}`} onPointerDown={(event) => resize(edge, event)} />
      ))}
      <header
        className="desk-container__title"
        onPointerDown={drag}
        onDoubleClick={() => { if (!compact) session.toggleMax(win.id); }}
      >
        <h1 className={compact ? 'is-compact' : undefined}>{win.title}</h1>
        <div className="desk-container__window-menu-wrap" onDoubleClick={(event) => event.stopPropagation()}>
          <Menu
            className="desk-container__window-menu"
            aria-label={i18n('Window menu')}
            align="start"
            glassStyle={windowMenuGlassStyle}
            items={[
              { label: i18n('Home Screen'), onSelect: session.minimizeAll },
              { label: i18n('All Windows'), onSelect: () => session.setWindowSwitcherOpen(true) },
              'separator',
              { label: i18n('Minimize'), disabled: win.minimized, onSelect: () => session.minimize(win.id) },
              ...(!compact ? [
                { label: i18n(win.maximized ? 'Restore Size' : 'Maximize'), onSelect: () => session.toggleMax(win.id) },
                ...(win.tiled && !win.maximized ? [{ label: i18n('Restore Size'), onSelect: () => session.snap(win.id, null) }] : []),
                { label: i18n('Tile Left'), disabled: win.tiled === 'left', onSelect: () => session.snap(win.id, 'left') },
                { label: i18n('Tile Right'), disabled: win.tiled === 'right', onSelect: () => session.snap(win.id, 'right') },
              ] : []),
              'separator',
              { label: i18n('Close Window'), onSelect: () => { if (isSudoContainer) cancelSudoRequests(); session.close(win.id); } },
            ]}
          />
        </div>
        <div className="desk-container__controls" onDoubleClick={(event) => event.stopPropagation()}>
          {compact ? null : (
            <>
              <button type="button" className="desk-container__btn" aria-label={i18n('Minimize')} onClick={() => session.minimize(win.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 12h12" /></svg>
              </button>
              <button type="button" className="desk-container__btn" aria-label={win.maximized ? i18n('Restore') : i18n('Maximize')} onClick={() => session.toggleMax(win.id)}>
                {win.maximized
                  ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="8.5" width="10.5" height="10.5" rx="1.5" /><path d="M8.5 8.5V6.5A1.5 1.5 0 0 1 10 5h7.5A1.5 1.5 0 0 1 19 6.5V14a1.5 1.5 0 0 1-1.5 1.5h-2" /></svg>
                  : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5.5" y="5.5" width="13" height="13" rx="1.5" /></svg>}
              </button>
            </>
          )}
          <button type="button" className="desk-container__btn desk-container__btn--close" aria-label={i18n('Close')} onClick={() => { if (isSudoContainer) cancelSudoRequests(); session.close(win.id); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>
          </button>
        </div>
      </header>
      <div className={`desk-container__body uix-shell theme--${theme}`}>
        {win.loading ? <p className="desk-container__status">{i18n('Loading...')}</p> : null}
        {win.error ? <p className="desk-container__status">{win.error}</p> : null}
        {!win.loading && !win.error && (Page || Container || isSudoContainer) ? (
          <PageDataProvider key={`${win.id}:${win.page.url}`} initial={win.page}>
            <ContainerPageNavigation id={win.id}>
              <Suspense fallback={<p className="desk-container__status">{i18n('Loading...')}</p>}>
                {isSudoContainer
                  ? (
                    <SudoContainer
                      embedded={!directSudo || sudoMethod === 'get'}
                      onComplete={() => {
                        if (!(directSudo && sudoMethod === 'get')) session.close(win.id);
                      }}
                    />
                  )
                  : Container ? (Page ? <Container><Page /></Container> : <Container />) : Page ? <Page /> : null}
              </Suspense>
            </ContainerPageNavigation>
          </PageDataProvider>
        ) : null}
        {!win.loading && !win.error && !Page && !Container && !isSudoContainer ? <p className="desk-container__status">{i18n('Page not found:')} {page}</p> : null}
      </div>
    </section>
  );
}
