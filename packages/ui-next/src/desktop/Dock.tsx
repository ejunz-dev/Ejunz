import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { usePageData, useUiContext } from '../context/page-data';
import { setTileLocator } from './fx';
import { useBuildUrl } from '../hooks/use-build-url';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../i18n';
import { Apps } from './Apps';
import { isCompact, useCompact } from './compact';
import { footerShown, useFooterPins } from './footer';
import { isActive, isDesktop, isNavigable, pageKey, readNavItems, type NavItem } from './nav';
import { containerSectionForPage } from '../registry/container';
import { useContainerSession } from '../containers/session';

const COLORS = ['#3b82f6', '#8b5cf6', '#14b8a6', '#f59e0b', '#ef4444', '#ec4899', '#22c55e', '#6366f1'];

export function colorFor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}

export function Glyph({ name }: { name: string }) {
  const kind = /agent|groupspace/.test(name) ? 'spark'
    : /git/.test(name) ? 'git'
      : /mcp|api|endpoint/.test(name) ? 'plug'
        : /lesson|learn/.test(name) ? 'book'
          : /market/.test(name) ? 'grid'
            : /setting|security|permission|role/.test(name) ? 'gear'
              : /domain|user|group/.test(name) ? 'people'
                : /desktop|dashboard/.test(name) ? 'desktop'
                  : 'app';
  if (kind === 'desktop') {
    return <svg viewBox="0 0 24 24" aria-hidden><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" /></svg>;
  }
  if (kind === 'spark') {
    return <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3.2 13.7 9 19.6 10.6 13.7 12.2 12 18l-1.7-5.8L4.4 10.6 10.3 9z" /></svg>;
  }
  if (kind === 'gear') {
    return <svg viewBox="0 0 24 24" aria-hidden><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z" /><path d="M12 3.5 13.2 6l2.6.4 1.6-1.5 1.7 1.7-1.5 1.6.4 2.6 2.5 1.2-2.5 1.2-.4 2.6 1.5 1.6-1.7 1.7-1.6-1.5-2.6.4L12 20.5 10.8 18l-2.6-.4-1.6 1.5-1.7-1.7 1.5-1.6-.4-2.6L3.5 12l2.5-1.2.4-2.6L4.9 6.6l1.7-1.7 1.6 1.5 2.6-.4z" /></svg>;
  }
  if (kind === 'people') {
    return <svg viewBox="0 0 24 24" aria-hidden><circle cx="9" cy="9" r="3" /><path d="M3.8 18.5c.7-2.4 2.7-3.7 5.2-3.7s4.5 1.3 5.2 3.7" /><circle cx="16.2" cy="9.2" r="2.2" /><path d="M15.2 14.8c1.8.2 3.2 1.2 3.9 3" /></svg>;
  }
  if (kind === 'grid') {
    return <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="4" width="6.5" height="6.5" rx="1.4" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" /></svg>;
  }
  if (kind === 'book') {
    return <svg viewBox="0 0 24 24" aria-hidden><path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v16H7.5A2.5 2.5 0 0 0 5 21.5z" /><path d="M5 5.5A2.5 2.5 0 0 1 7.5 8H19" /></svg>;
  }
  if (kind === 'git') {
    return <svg viewBox="0 0 24 24" aria-hidden><circle cx="7" cy="6.5" r="2.1" /><circle cx="17" cy="12" r="2.1" /><circle cx="7" cy="17.5" r="2.1" /><path d="M7 8.6v6.8M9 7.2c2.4.4 5.2 1.6 6 2.8" /></svg>;
  }
  if (kind === 'plug') {
    return <svg viewBox="0 0 24 24" aria-hidden><path d="M8 8V4M16 8V4M7 8h10v4a5 5 0 0 1-10 0zM12 17v3" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden><rect x="5" y="5" width="14" height="14" rx="3.5" /></svg>;
}

function tilesFor(items: NavItem[], routeMap: Record<string, string>): NavItem[] {
  const visible = items.filter((item) => !isDesktop(item.name) && isNavigable(item, routeMap));
  return visible.filter((item) => footerShown(item.name, visible.map((entry) => entry.name)));
}

const MAG_MAX = 1.3;
const MAG_REACH = 2.5;
const LABEL_GAP = 6;
const LABEL_EDGE = 8;
const LABEL_STILL = 8;

function canMagnify() {
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    && !isCompact();
}

export function useCovered() {
  const session = useContainerSession();
  const compact = useCompact();
  return !compact && (session?.containers.some((win) => win.maximized && !win.minimized && !win.closing) ?? false);
}

function useMagnify(pill: RefObject<HTMLElement | null>, strip: RefObject<HTMLElement | null>, epoch: number) {
  useEffect(() => {
    const nav = pill.current;
    if (!nav) return undefined;
    const styled = new Set<HTMLElement>();
    let x = 0;
    let frame = 0;
    const clear = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const el of styled) {
        el.style.removeProperty('--mx');
        el.style.removeProperty('--m');
      }
      styled.clear();
      nav.style.removeProperty('--grow-l');
      nav.style.removeProperty('--grow-r');
    };
    const apply = () => {
      frame = 0;
      if (strip.current?.hasAttribute('data-scroll') || !canMagnify()) {
        clear();
        return;
      }
      const els = [...nav.children].flatMap((el) => (el === strip.current ? [...el.children] : [el])) as HTMLElement[];
      const items = els.map((el) => ({ el, c: el.offsetLeft + el.offsetWidth / 2, w: el.offsetWidth, tile: el.classList.contains('desk-tile') }));
      const unit = (items.find((it) => it.tile)?.w ?? 40) + 10;
      const grown = items.map((it) => {
        const t = Math.abs(x - it.c) / (MAG_REACH * unit);
        return { ...it, g: it.tile && t < 1 ? (it.w * (MAG_MAX - 1) * (1 + Math.cos(Math.PI * t))) / 2 : 0 };
      });
      let k = 0;
      let total = 0;
      let left = 0;
      for (const it of grown) k += it.g * Math.min(1, Math.max(0, (x - it.c + it.w / 2) / (it.w || 1)));
      for (const it of grown) total += it.g;
      for (const it of grown) {
        it.el.style.setProperty('--mx', `${(left + it.g / 2 - k).toFixed(2)}px`);
        if (it.tile) it.el.style.setProperty('--m', (1 + it.g / it.w).toFixed(4));
        left += it.g;
        styled.add(it.el);
      }
      nav.style.setProperty('--grow-l', `${k.toFixed(2)}px`);
      nav.style.setProperty('--grow-r', `${(total - k).toFixed(2)}px`);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !canMagnify() || strip.current?.hasAttribute('data-scroll')) {
        if (styled.size || frame) clear();
        return;
      }
      x = event.clientX - nav.getBoundingClientRect().left - nav.clientLeft;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const leave = () => clear();
    nav.addEventListener('pointermove', move);
    nav.addEventListener('pointerleave', leave);
    return () => {
      nav.removeEventListener('pointermove', move);
      nav.removeEventListener('pointerleave', leave);
      clear();
    };
  }, [epoch, pill, strip]);
}

function useScrollFlag(strip: RefObject<HTMLElement | null>, epoch: number) {
  const check = () => {
    const node = strip.current;
    if (node) node.toggleAttribute('data-scroll', node.scrollWidth > node.clientWidth + 1);
  };
  useLayoutEffect(check);
  useEffect(() => {
    const node = strip.current;
    if (!node) return undefined;
    const observer = new ResizeObserver(check);
    observer.observe(node);
    if (node.parentElement) observer.observe(node.parentElement);
    return () => observer.disconnect();
  }, [epoch, strip]);
}

function useDockLabel(dock: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, label: RefObject<HTMLElement | null>, off: boolean, epoch: number) {
  const offRef = useRef(off);
  offRef.current = off;
  useEffect(() => {
    const root = dock.current;
    const nav = bar.current;
    const el = label.current;
    if (!root || !nav || !el) return undefined;
    const nameEl = el.firstElementChild as HTMLElement | null;
    let tile: HTMLElement | null = null;
    let frame = 0;
    let still = 0;
    let last = '';
    let text = '';
    let width = 0;
    const hide = () => {
      tile = null;
      cancelAnimationFrame(frame);
      frame = 0;
      last = '';
      el.removeAttribute('data-show');
    };
    const place = () => {
      frame = 0;
      if (!tile || offRef.current || !nav.contains(tile) || !nameEl) {
        hide();
        return;
      }
      const next = tile.dataset.label ?? '';
      if (next !== text) {
        text = next;
        nameEl.textContent = next;
        width = 0;
      }
      const face = (tile.querySelector('.desk-tile__face') ?? tile).getBoundingClientRect();
      const host = root.getBoundingClientRect();
      if (!face.width) {
        hide();
        return;
      }
      if (!width) width = el.offsetWidth;
      const key = `${face.left} ${face.top} ${face.width} ${host.left} ${width}`;
      if (key === last) still += 1;
      else {
        still = 0;
        last = key;
        const half = width / 2;
        const view = document.documentElement.clientWidth;
        const cx = Math.min(Math.max(face.left + face.width / 2, LABEL_EDGE + half), view - LABEL_EDGE - half);
        el.style.transform = `translate(${(cx - host.left).toFixed(1)}px, ${(face.top - host.top - LABEL_GAP).toFixed(1)}px) translate(-50%, -100%)`;
      }
      if (!el.hasAttribute('data-show')) el.setAttribute('data-show', '');
      if (still < LABEL_STILL) frame = requestAnimationFrame(place);
    };
    const follow = () => {
      if (offRef.current) {
        if (tile) hide();
        return;
      }
      still = 0;
      if (tile && !frame) frame = requestAnimationFrame(place);
    };
    const tileOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('.desk-tile') : null);
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const next = tileOf(event.target);
      if (next) tile = next;
      follow();
    };
    const down = () => hide();
    nav.addEventListener('pointermove', move);
    nav.addEventListener('pointerleave', hide);
    nav.addEventListener('pointerdown', down);
    return () => {
      hide();
      nav.removeEventListener('pointermove', move);
      nav.removeEventListener('pointerleave', hide);
      nav.removeEventListener('pointerdown', down);
    };
  }, [bar, dock, epoch, label]);
}

function useReveal(dock: RefObject<HTMLElement | null>, edge: RefObject<HTMLElement | null>, auto: boolean) {
  const [shown, setShown] = useState(false);
  const over = useRef(false);
  const timer = useRef(0);
  const later = (on: boolean, ms: number) => {
    window.clearTimeout(timer.current);
    if (ms) timer.current = window.setTimeout(() => setShown(on), ms);
    else setShown(on);
  };
  useEffect(() => {
    const root = dock.current;
    if (!root) return undefined;
    const enter = () => { over.current = true; later(true, 0); };
    const leave = (event: PointerEvent) => { over.current = false; later(false, event.pointerType === 'mouse' ? 350 : 2500); };
    root.addEventListener('pointerenter', enter);
    root.addEventListener('pointerleave', leave);
    return () => {
      window.clearTimeout(timer.current);
      root.removeEventListener('pointerenter', enter);
      root.removeEventListener('pointerleave', leave);
    };
  }, [dock]);
  useEffect(() => {
    const el = edge.current;
    if (!auto || !el) return undefined;
    const enter = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.buttons) return;
      over.current = true;
      later(true, event.pointerType === 'mouse' ? 120 : 0);
    };
    const leave = (event: PointerEvent) => { over.current = false; later(false, event.pointerType === 'mouse' ? 350 : 2500); };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
    };
  }, [auto, edge]);
  useEffect(() => {
    if (auto && !over.current) later(false, 0);
  }, [auto]);
  return auto && !shown;
}

export function Dock() {
  const { name, template } = usePageData();
  const ui = useUiContext();
  const routeMap = useRouteMap();
  const buildUrl = useBuildUrl();
  const session = useContainerSession();
  const covered = useCovered();
  const dockRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const edgeRef = useRef<HTMLDivElement>(null);
  const page = pageKey(name, template);
  useFooterPins();
  const tiles = tilesFor(readNavItems(ui.navItems), routeMap);
  const [appsOpen, setAppsOpen] = useState(false);
  const hidden = useReveal(dockRef, edgeRef, covered);
  useMagnify(pillRef, stripRef, tiles.length);
  useScrollFlag(stripRef, tiles.length);
  useDockLabel(dockRef, pillRef, labelRef, hidden || appsOpen, tiles.length);
  const focused = session?.containers.find((win) => win.id === session.focusedId && !win.closing);
  const focusedRaw = focused ? pageKey(focused.page.name, focused.page.template) : page;
  const focusedPage = containerSectionForPage(focusedRaw, ui)?.launchPage || focusedRaw;
  useEffect(() => {
    setTileLocator((route) => {
      const tiles = [...document.querySelectorAll<HTMLElement>('.desk-tile')];
      const key = containerSectionForPage(route, ui)?.launchPage || route;
      const tile = tiles.find((el) => el.dataset.route === key);
      const face = tile?.querySelector('.desk-tile__face');
      return face?.getBoundingClientRect() ?? null;
    });
    return () => setTileLocator(null);
  }, [ui]);

  return (
    <>
      <Apps open={appsOpen} onClose={() => setAppsOpen(false)} />
      <footer className={`desk-nav${covered ? ' is-auto' : ''}${hidden ? ' is-hidden' : ''}`} id="footer" ref={dockRef} aria-label={i18n('Desktop')}>
        <div className="desk-nav__label" ref={labelRef} aria-hidden><span /></div>
        <div className="desk-nav__pill" ref={pillRef}>
          <button
            type="button"
            className={`desk-tile${appsOpen ? ' is-active' : ''}`}
            data-label={i18n('Apps')}
            aria-label={i18n('Apps')}
            aria-pressed={appsOpen}
            onClick={() => setAppsOpen((open) => !open)}
          >
            <span className="desk-tile__face">
              <span className="desk-tile__disc" style={{ background: colorFor('apps') }}>
                <svg viewBox="0 0 24 24" aria-hidden>
                  <rect x="4" y="4" width="6.5" height="6.5" rx="1.4" />
                  <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" />
                  <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" />
                  <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" />
                </svg>
              </span>
            </span>
            <span className="desk-tile__dot desk-tile__dot--idle" />
          </button>
          <div className="desk-nav__apps" ref={stripRef}>
            {tiles.map((item) => {
              const open = session?.containers.some((win) => {
                if (win.closing) return false;
                const route = pageKey(win.page.name, win.page.template);
                return isActive(item, route) || containerSectionForPage(route, win.page.args.UiContext)?.launchPage === item.name;
              }) ?? false;
              const active = isActive(item, focusedPage);
              const label = i18n(item.displayName || item.name);
              const href = item.href || buildUrl(item.name, item.args);
              return (
                <a
                  key={`${item.name}:${item.href || item.prefix || ''}`}
                  href={href}
                  data-route={item.name}
                  data-label={label}
                  className={`desk-tile${active ? ' is-active' : ''}`}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    session?.openItem(item);
                  }}
                >
                  <span className="desk-tile__face">
                    <span className="desk-tile__disc" style={{ background: colorFor(item.name) }}>
                      <Glyph name={item.name} />
                    </span>
                  </span>
                  {open ? <span className={`desk-tile__dot${active ? '' : ' desk-tile__dot--dim'}`} /> : <span className="desk-tile__dot desk-tile__dot--idle" />}
                </a>
              );
            })}
          </div>
        </div>
      </footer>
      {covered ? <div className="desk-nav__edge" ref={edgeRef} /> : null}
    </>
  );
}
