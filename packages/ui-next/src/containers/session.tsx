import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { PageData } from '../context/page-data';
import { usePageData } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../service/i18n';
import { store } from '../registry/store';
import type { PageEntry } from '../registry/types';
import { loadPage, PageRedirectError } from '../desktop/load-page';
import { isSudoUrl, requestSudo } from '../components/sudo/sudo';
import { desktopBus } from '../desktop/bus';
import { containerSectionForPage } from '../registry/container';

type NavItem = {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
  href?: string;
  icon?: unknown;
};

function pageKey(name: string, template: string): string {
  if (name === 'desktop') return name;
  const fromTemplate = typeof template === 'string' ? template.replace(/\.html$/, '') : '';
  return fromTemplate || name;
}

function isActive(item: NavItem, page: string): boolean {
  if (item.prefix) return page === item.name || page.startsWith(item.prefix);
  return page === item.name;
}

function readNavItems(value: unknown): NavItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NavItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}

export type ContainerRect = { x: number; y: number; w: number; h: number };

export type ContainerWindow = ContainerRect & {
  id: string;
  route: string;
  title: string;
  page: PageData;
  z: number;
  minimized: boolean;
  maximized: boolean;
  loading: boolean;
  error: string;
  closing?: boolean;
  tiled?: 'left' | 'right';
  restoreRect?: ContainerRect;
};

type SessionValue = {
  containers: ContainerWindow[];
  focusedId: string | null;
  windowSwitcherOpen: boolean;
  setWindowSwitcherOpen: (open: boolean) => void;
  workspaceRef: RefObject<HTMLDivElement | null>;
  openItem: (item: NavItem) => void;
  openSudoContainer: () => void;
  focus: (id: string) => void;
  close: (id: string, animate?: boolean) => void;
  forget: (id: string) => void;
  minimize: (id: string) => void;
  minimizeAll: () => void;
  toggleMax: (id: string) => void;
  snap: (id: string, side: 'left' | 'right' | null) => void;
  move: (id: string, x: number, y: number) => void;
  resize: (id: string, rect: ContainerRect) => void;
  navigate: (id: string, url: string) => void;
  replaceUrl: (id: string, url: string) => void;
};

const SessionContext = createContext<SessionValue | null>(null);
const ContainerNavContext = createContext<((url: string) => void) | null>(null);
const ContainerUrlContext = createContext<((url: string) => void) | null>(null);

export function useContainerSession(): SessionValue | null {
  return useContext(SessionContext);
}

export function useContainerNavigate(): ((url: string) => void) | null {
  return useContext(ContainerNavContext);
}

export function useContainerReplaceUrl(): ((url: string) => void) | null {
  return useContext(ContainerUrlContext);
}

export function ContainerPageNavigation({ id, children }: { id: string; children: ReactNode }) {
  const session = useContainerSession();
  const navigate = useCallback((url: string) => session?.navigate(id, url), [id, session]);
  const replaceUrl = useCallback((url: string) => session?.replaceUrl(id, url), [id, session]);
  return (
    <ContainerNavContext.Provider value={navigate}>
      <ContainerUrlContext.Provider value={replaceUrl}>{children}</ContainerUrlContext.Provider>
    </ContainerNavContext.Provider>
  );
}

export function pageEntry(data: PageData): PageEntry | undefined {
  if ((data.args as Record<string, unknown>)?.error) return store.getDefault('page:error') as PageEntry | undefined;
  const templateName = typeof data.template === 'string' ? data.template.replace(/\.html$/, '') : '';
  if (templateName) {
    const templated = store.getDefault(`page:${templateName}` as `page:${string}`);
    if (templated) return templated;
  }
  return store.getDefault(`page:${data.name}` as `page:${string}`);
}

function titleFor(data: PageData, items: NavItem[]): string {
  const page = pageKey(data.name, data.template);
  const section = containerSectionForPage(page, data.args.UiContext);
  const launchPage = typeof section?.launchPage === 'string' ? section.launchPage : '';
  const containerName = typeof section?.container === 'string' ? section.container : '';
  const launcher = launchPage ? items.find((item) => item.name === launchPage) : undefined;
  const match = items.find((item) => isActive(item, page));
  return i18n(launcher?.displayName || match?.displayName || match?.name || containerName || page || data.name || 'Ejunz');
}

function matches(win: ContainerWindow, item: NavItem): boolean {
  const route = pageKey(win.page.name, win.page.template);
  const context = win.page.args.UiContext;
  const currentSection = containerSectionForPage(route, context);
  const targetSection = containerSectionForPage(item.name, context);
  if (currentSection?.container && targetSection?.container === currentSection.container) return true;
  return win.route === item.name || isActive(item, route);
}


export function ContainerSession({ children }: { children: ReactNode }) {
  const shell = usePageData();
  const buildUrl = useBuildUrl();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const items = readNavItems(shell.args.UiContext?.navItems);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const idRef = useRef(0);
  const zRef = useRef(1);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [containers, setContainers] = useState<ContainerWindow[]>(() => {
    const page = pageKey(shell.name, shell.template);
    if (page === 'desktop' || page === 'user_sudo') return [];
    return [{
      id: 'c0',
      route: page,
      title: titleFor(shell, items),
      page: shell,
      x: Math.max(24, Math.round((window.innerWidth - 960) / 2)),
      y: Math.max(16, Math.round((window.innerHeight - 36 - 68 - 640) / 2)),
      w: Math.min(960, Math.max(640, window.innerWidth - 160)),
      h: Math.min(680, Math.max(420, window.innerHeight - 200)),
      z: 1,
      minimized: false,
      maximized: false,
      loading: false,
      error: '',
    }];
  });
  const containerUrlsRef = useRef(new Map(containers.map((win) => [win.id, win.page.url] as const)));
  const containersRef = useRef(containers);
  containersRef.current = containers;
  idRef.current = containers.reduce((max, win) => Math.max(max, Number(win.id.slice(1)) || 0), 0);
  zRef.current = containers.reduce((max, win) => Math.max(max, win.z), 1);
  const initialFocus = [...containers].filter((win) => !win.minimized).sort((a, b) => b.z - a.z)[0]?.id ?? null;
  const focusedIdRef = useRef<string | null>(initialFocus);
  const [focusedId, setFocusedId] = useState<string | null>(initialFocus);
  const [windowSwitcherOpen, setWindowSwitcherOpen] = useState(false);
  focusedIdRef.current = focusedId;
  const seenUrl = useRef(shell.url);
  const shellUrl = useRef(shell.url);
  const showUrl = (url: string) => {
    if (!url || url === '#') return;
    seenUrl.current = url;
    const here = window.location.pathname + window.location.search;
    if (here !== url) history.pushState({ url }, '', url);
  };

  const bounds = useCallback(() => {
    const el = workspaceRef.current;
    if (!el) return { w: 1100, h: 720 };
    return { w: el.clientWidth, h: el.clientHeight };
  }, []);

  const focus = useCallback((id: string) => {
    setWindowSwitcherOpen(false);
    const z = ++zRef.current;
    setContainers((list) => list.map((win) => (win.id === id ? { ...win, z, minimized: false } : win)));
    setFocusedId(id);
    const win = containersRef.current.find((item) => item.id === id);
    if (!win) return;
    const next = containerUrlsRef.current.get(id) || win.page.url;
    const current = window.location.pathname + window.location.search;
    if (next && next !== current) {
      seenUrl.current = next;
      history.pushState({ url: next }, '', next);
    }
  }, []);

  const openSudoContainer = useCallback(() => {
    const existing = containersRef.current.find((win) => win.route === 'sudo_auth' && !win.closing);
    if (existing) {
      focus(existing.id);
      return;
    }
    const shell = shellRef.current;
    const directSudo = pageKey(shell.name, shell.template) === 'user_sudo';
    const box = bounds();
    const width = Math.min(480, Math.max(320, box.w - 48));
    const height = Math.min(560, Math.max(320, box.h - 48));
    const currentContainer = containersRef.current.find((win) => win.id === focusedIdRef.current && !win.closing);
    const returnUrl = (currentContainer && (containerUrlsRef.current.get(currentContainer.id) || currentContainer.page.url)) || shell.url;
    const id = `c${++idRef.current}`;
    const sudoContainer: ContainerWindow = {
      id,
      route: 'sudo_auth',
      title: i18n('Confirm Access'),
      page: {
        ...shell,
        name: 'sudo_auth',
        template: 'sudo_auth',
        url: returnUrl,
        args: directSudo ? { ...shell.args, __sudoDirect: true } : shell.args,
      },
      x: Math.max(16, Math.round((box.w - width) / 2)),
      y: Math.max(16, Math.round((box.h - height) / 2)),
      w: width,
      h: height,
      z: ++zRef.current,
      minimized: false,
      maximized: false,
      loading: false,
      error: '',
    };
    containerUrlsRef.current.set(id, returnUrl);
    setContainers((list) => [...list.map((win) => ({ ...win, maximized: false })), sudoContainer]);
    setFocusedId(id);
  }, [bounds, focus]);

  const navigate = useCallback(async (id: string, url: string) => {
    setContainers((list) => list.map((win) => (win.id === id ? { ...win, loading: true, error: '' } : win)));
    try {
      const page = await loadPage(url, shellRef.current, { followRedirect: false });
      const route = pageKey(page.name, page.template);
      if (pageEntry(page)?.layout !== 'desktop') {
        window.location.assign(url);
        return;
      }
      const title = titleFor(page, itemsRef.current);
      containerUrlsRef.current.set(id, url);
      setContainers((list) => list.map((win) => (win.id === id ? { ...win, page, route, title, loading: false, error: '' } : win)));
      seenUrl.current = url;
      if (window.location.pathname + window.location.search !== url) history.pushState({ url }, '', url);
    } catch (error) {
      if (error instanceof PageRedirectError) {
        if (isSudoUrl(error.url)) {
          setContainers((list) => list.map((win) => (win.id === id ? { ...win, loading: false, error: '' } : win)));
          requestSudo(() => void navigate(id, url));
          return;
        }
        window.location.assign(error.url);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setContainers((list) => list.map((win) => (win.id === id ? { ...win, loading: false, error: message } : win)));
    }
  }, []);

  const replaceUrl = useCallback((id: string, url: string) => {
    if (!url || url === '#') return;
    containerUrlsRef.current.set(id, url);
    seenUrl.current = url;
    history.replaceState({ url }, '', url);
  }, []);

  const openItem = useCallback((item: NavItem) => {
    const entry = store.getDefault(`page:${item.name}` as `page:${string}`) as PageEntry | undefined;
    const href = item.href || buildUrl(item.name, item.args);
    if (item.name === 'desktop') {
      setContainers((list) => list.map((win) => ({ ...win, minimized: true })));
      setFocusedId(null);
      seenUrl.current = href;
      if (window.location.pathname + window.location.search !== href) history.pushState({ url: href }, '', href);
      return;
    }
    if (entry?.layout !== 'desktop') {
      window.location.assign(href);
      return;
    }
    const context = shellRef.current.args.UiContext;
    const targetSection = containerSectionForPage(item.name, context);
    const existing = containersRef.current.find((win) => !win.closing && matches(win, item));
    if (existing) {
      const route = pageKey(existing.page.name, existing.page.template);
      const currentSection = containerSectionForPage(route, existing.page.args.UiContext);
      const same = existing.route === item.name || isActive(item, route);
      const sameContainer = Boolean(targetSection?.container && targetSection.container === currentSection?.container);
      const launcherToggle = sameContainer && targetSection?.launchPage === item.name && route !== item.name;
      if ((same || launcherToggle) && !existing.minimized && existing.id === focusedIdRef.current) {
        setContainers((list) => list.map((win) => (win.id === existing.id ? { ...win, minimized: true } : win)));
        return;
      }
      focus(existing.id);
      if (sameContainer && !same && typeof targetSection?.container === 'string') {
        desktopBus.emit('desktop/container/select', targetSection.container, item.name);
      } else if (!same && !launcherToggle) {
        void navigate(existing.id, href);
      }
      return;
    }
    const box = bounds();
    const top = [...containersRef.current].sort((a, b) => b.z - a.z)[0];
    const id = `c${++idRef.current}`;
    const z = ++zRef.current;
    const pageSection = containerSectionForPage(item.name, context);
    const launchPage = typeof pageSection?.launchPage === 'string' ? pageSection.launchPage : '';
    const containerName = typeof pageSection?.container === 'string' ? pageSection.container : '';
    const launcher = launchPage ? itemsRef.current.find((entry) => entry.name === launchPage) : undefined;
    const win: ContainerWindow = {
      id,
      route: item.name,
      title: i18n(launcher?.displayName || item.displayName || containerName || item.name),
      page: { ...shellRef.current, name: item.name, template: item.name, url: href },
      x: Math.min(box.w - 380, (top?.x ?? 24) + 28),
      y: Math.min(box.h - 280, (top?.y ?? 24) + 28),
      w: Math.max(420, Math.min(920, box.w - 80)),
      h: Math.max(320, Math.min(680, box.h - 80)),
      z,
      minimized: false,
      maximized: false,
      loading: true,
      error: '',
    };
    containerUrlsRef.current.set(id, href);
    setContainers((list) => [...list.map((win) => ({ ...win, maximized: false })), win]);
    setFocusedId(id);
    void navigate(id, href);
  }, [bounds, buildUrl, focus, navigate]);

  useEffect(() => {
    if (shell.url === shellUrl.current) return;
    shellUrl.current = shell.url;
    seenUrl.current = shell.url;
    setContainers((list) => {
      const route = pageKey(shell.name, shell.template);
      if (route === 'desktop') return list;
      const title = titleFor(shell, itemsRef.current);
      const current = list.find((win) => win.id === focusedIdRef.current && !win.closing);
      if (!current) {
        const id = `c${++idRef.current}`;
        containerUrlsRef.current.set(id, shell.url);
        setFocusedId(id);
        return [...list, {
          id,
          route,
          title,
          page: shell,
          x: 0,
          y: 0,
          w: 880,
          h: 640,
          z: ++zRef.current,
          minimized: false,
          maximized: true,
          loading: false,
          error: '',
        }];
      }
      containerUrlsRef.current.set(current.id, shell.url);
      return list.map((win) => (win.id === current.id ? { ...win, page: shell, route, title, loading: false, error: '' } : win));
    });
  }, [shell]);

  const value = useMemo<SessionValue>(() => ({
    containers,
    focusedId,
    windowSwitcherOpen,
    setWindowSwitcherOpen,
    workspaceRef,
    openItem,
    openSudoContainer,
    focus,
    close: (id, animate = true) => {
      const next = containersRef.current.filter((win) => win.id !== id && !win.closing && !win.minimized);
      const top = [...next].sort((a, b) => b.z - a.z)[0];
      if (animate) {
        setContainers((list) => list.map((win) => (win.id === id ? { ...win, closing: true } : win)));
      } else {
        containerUrlsRef.current.delete(id);
        setContainers((list) => list.filter((win) => win.id !== id));
      }
      setFocusedId(top?.id ?? null);
      showUrl((top && containerUrlsRef.current.get(top.id)) || buildUrl('desktop'));
    },
    forget: (id) => {
      containerUrlsRef.current.delete(id);
      setContainers((list) => list.filter((win) => win.id !== id));
    },
    minimize: (id) => {
      const rest = containersRef.current.filter((win) => win.id !== id && !win.closing && !win.minimized);
      const next = rest.find((win) => win.id === focusedIdRef.current) ?? [...rest].sort((a, b) => b.z - a.z)[0];
      setContainers((list) => list.map((win) => (win.id === id ? { ...win, minimized: true } : win)));
      setFocusedId(next?.id ?? null);
      showUrl((next && containerUrlsRef.current.get(next.id)) || buildUrl('desktop'));
    },
    minimizeAll: () => {
      setContainers((list) => list.map((win) => (win.closing ? win : { ...win, minimized: true })));
      setFocusedId(null);
      setWindowSwitcherOpen(false);
      showUrl(buildUrl('desktop'));
    },
    toggleMax: (id) => setContainers((list) => list.map((win) => (win.id === id ? { ...win, maximized: !win.maximized, minimized: false } : win))),
    snap: (id, side) => {
      const box = bounds();
      setContainers((list) => list.map((win) => {
        if (win.id !== id) return win;
        if (!side) {
          return win.restoreRect
            ? { ...win, ...win.restoreRect, maximized: false, minimized: false, tiled: undefined, restoreRect: undefined }
            : { ...win, maximized: false, tiled: undefined };
        }
        const half = Math.floor(box.w / 2);
        return {
          ...win,
          x: side === 'left' ? 0 : half,
          y: 0,
          w: side === 'left' ? half : box.w - half,
          h: box.h,
          maximized: false,
          minimized: false,
          tiled: side,
          restoreRect: win.restoreRect || { x: win.x, y: win.y, w: win.w, h: win.h },
        };
      }));
    },
    move: (id, x, y) => setContainers((list) => list.map((win) => (win.id === id ? { ...win, x, y, maximized: false, tiled: undefined, restoreRect: undefined } : win))),
    resize: (id, rect) => setContainers((list) => list.map((win) => (win.id === id ? { ...win, ...rect, maximized: false, tiled: undefined, restoreRect: undefined } : win))),
    navigate,
    replaceUrl,
  }), [bounds, buildUrl, focus, focusedId, navigate, openItem, openSudoContainer, replaceUrl, containers, windowSwitcherOpen]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
