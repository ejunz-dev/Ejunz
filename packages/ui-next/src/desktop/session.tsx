import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { PageData } from '../context/page-data';
import { usePageData } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { useRouteMap } from '../hooks/use-route-map';
import { i18n } from '../i18n';
import { store } from '../registry/store';
import type { PageEntry } from '../registry/types';
import { loadPage, PageRedirectError } from './load-page';
import { requestSudo } from './sudo';
import { desktopBus } from './bus';
import { desktopRoute, isActive, isDesktop, isSettingsRoute, pageKey, readNavItems, settingsShell, type NavItem } from './nav';
import { windowForRoute } from '../registry/window';

export const FILL_PAGES = new Set(['agent', 'agent_workspace', 'groupspace', 'lesson', 'learn_lesson', 'manage_setting', 'desktop_settings', 'desktop_security', 'domain_permission', 'domain_role', 'domain_user']);

export type DeskRect = { x: number; y: number; w: number; h: number };

export type DeskWindow = DeskRect & {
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
};

type SessionValue = {
  windows: DeskWindow[];
  focusedId: string | null;
  workspaceRef: RefObject<HTMLDivElement | null>;
  openItem: (item: NavItem) => void;
  openSudoWindow: () => void;
  focus: (id: string) => void;
  close: (id: string) => void;
  forget: (id: string) => void;
  minimize: (id: string) => void;
  toggleMax: (id: string) => void;
  move: (id: string, x: number, y: number) => void;
  resize: (id: string, rect: DeskRect) => void;
  navigate: (id: string, url: string) => void;
  replaceUrl: (id: string, url: string) => void;
};

const SESSION_KEY = 'ejunz.desktop.windows';

type SavedWindow = Pick<DeskWindow, 'id' | 'route' | 'x' | 'y' | 'w' | 'h' | 'z' | 'minimized' | 'maximized'> & { url: string };

function readSavedWindows(shell: PageData): SavedWindow[] {
  if (typeof localStorage === 'undefined') return [];
  const userId = shell.args.UserContext?._id ?? 'anonymous';
  try {
    const value = JSON.parse(localStorage.getItem(`${SESSION_KEY}.${userId}`) || '[]');
    if (!Array.isArray(value)) return [];
    return value.flatMap((item): SavedWindow[] => {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.route !== 'string' || typeof item.url !== 'string') return [];
      const rect = [item.x, item.y, item.w, item.h, item.z];
      if (!rect.every((number) => typeof number === 'number' && Number.isFinite(number))) return [];
      try {
        const url = new URL(item.url, window.location.origin);
        if (url.origin !== window.location.origin) return [];
        const w = Math.min(Math.max(320, item.w), Math.max(320, window.innerWidth - 40));
        const h = Math.min(Math.max(240, item.h), Math.max(240, window.innerHeight - 120));
        return [{
          id: item.id,
          route: item.route,
          url: `${url.pathname}${url.search}${url.hash}`,
          x: Math.min(Math.max(0, item.x), Math.max(0, window.innerWidth - w)),
          y: Math.min(Math.max(0, item.y), Math.max(0, window.innerHeight - h - 80)),
          w,
          h,
          z: item.z,
          minimized: item.minimized === true,
          maximized: item.maximized === true,
        }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

const SessionContext = createContext<SessionValue | null>(null);
const WindowNavContext = createContext<((url: string) => void) | null>(null);
const WindowUrlContext = createContext<((url: string) => void) | null>(null);

export function useDeskSession(): SessionValue | null {
  return useContext(SessionContext);
}

export function useDeskNavigate(): ((url: string) => void) | null {
  return useContext(WindowNavContext);
}

export function useDeskReplaceUrl(): ((url: string) => void) | null {
  return useContext(WindowUrlContext);
}

export function DeskWindowNav({ id, children }: { id: string; children: ReactNode }) {
  const session = useDeskSession();
  const navigate = useCallback((url: string) => session?.navigate(id, url), [id, session]);
  const replaceUrl = useCallback((url: string) => session?.replaceUrl(id, url), [id, session]);
  return (
    <WindowNavContext.Provider value={navigate}>
      <WindowUrlContext.Provider value={replaceUrl}>{children}</WindowUrlContext.Provider>
    </WindowNavContext.Provider>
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
  if (isSettingsRoute(page)) {
    const settings = items.find((item) => item.name === 'manage_setting');
    return i18n(settings?.displayName || 'Settings');
  }
  const match = items.find((item) => isActive(item, page));
  return i18n(match?.displayName || match?.name || page || data.name || 'Ejunz');
}

function matches(win: DeskWindow, item: NavItem): boolean {
  const route = pageKey(win.page.name, win.page.template);
  if (isSettingsRoute(item.name) && (isSettingsRoute(route) || isSettingsRoute(win.route))) return true;
  return win.route === item.name || isActive(item, route);
}

function isSudoUrl(value: string): boolean {
  try {
    return /(?:^|\/)user\/sudo\/?$/.test(new URL(value, window.location.href).pathname);
  } catch {
    return false;
  }
}

export function DeskSession({ children }: { children: ReactNode }) {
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
  const [windows, setWindows] = useState<DeskWindow[]>(() => {
    const page = pageKey(shell.name, shell.template);
    if (isDesktop(page) || page === 'user_sudo') {
      return readSavedWindows(shell).map((saved) => ({
        ...saved,
        title: saved.route,
        page: { ...shell, name: saved.route, template: saved.route, url: saved.url },
        loading: true,
        error: '',
      }));
    }
    return [{
      id: 'w0',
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
  const windowUrlsRef = useRef(new Map(windows.map((win) => [win.id, win.page.url] as const)));
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const bootRoute = pageKey(shell.name, shell.template);
  const restoredIds = useRef(isDesktop(bootRoute) || bootRoute === 'user_sudo' ? windows.map((win) => win.id) : []);
  idRef.current = windows.reduce((max, win) => Math.max(max, Number(win.id.slice(1)) || 0), 0);
  zRef.current = windows.reduce((max, win) => Math.max(max, win.z), 1);
  const initialFocus = [...windows].filter((win) => !win.minimized).sort((a, b) => b.z - a.z)[0]?.id ?? null;
  const focusedIdRef = useRef<string | null>(initialFocus);
  const [focusedId, setFocusedId] = useState<string | null>(initialFocus);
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
    const z = ++zRef.current;
    setWindows((list) => list.map((win) => (win.id === id ? { ...win, z, minimized: false } : win)));
    setFocusedId(id);
    const win = windowsRef.current.find((item) => item.id === id);
    if (!win) return;
    const next = windowUrlsRef.current.get(id) || win.page.url;
    const current = window.location.pathname + window.location.search;
    if (next && next !== current) {
      seenUrl.current = next;
      history.pushState({ url: next }, '', next);
    }
  }, []);

  const openSudoWindow = useCallback(() => {
    const existing = windowsRef.current.find((win) => win.route === 'sudo_auth' && !win.closing);
    if (existing) {
      focus(existing.id);
      return;
    }
    const shell = shellRef.current;
    const directSudo = pageKey(shell.name, shell.template) === 'user_sudo';
    const box = bounds();
    const width = Math.min(480, Math.max(320, box.w - 48));
    const height = Math.min(560, Math.max(320, box.h - 48));
    const currentWindow = windowsRef.current.find((win) => win.id === focusedIdRef.current && !win.closing);
    const returnUrl = (currentWindow && (windowUrlsRef.current.get(currentWindow.id) || currentWindow.page.url)) || shell.url;
    const id = `w${++idRef.current}`;
    const sudoWindow: DeskWindow = {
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
    windowUrlsRef.current.set(id, returnUrl);
    setWindows((list) => [...list.map((win) => ({ ...win, maximized: false })), sudoWindow]);
    setFocusedId(id);
  }, [bounds, focus]);

  const navigate = useCallback(async (id: string, url: string) => {
    setWindows((list) => list.map((win) => (win.id === id ? { ...win, loading: true, error: '' } : win)));
    try {
      const page = await loadPage(url, shellRef.current, { followRedirect: false });
      const route = pageKey(page.name, page.template);
      if (!windowForRoute(route)) {
        window.location.assign(url);
        return;
      }
      const title = titleFor(page, itemsRef.current);
      windowUrlsRef.current.set(id, url);
      setWindows((list) => list.map((win) => (win.id === id ? { ...win, page, route, title, loading: false, error: '' } : win)));
      seenUrl.current = url;
      if (window.location.pathname + window.location.search !== url) history.pushState({ url }, '', url);
    } catch (error) {
      if (error instanceof PageRedirectError) {
        if (isSudoUrl(error.url)) {
          setWindows((list) => list.map((win) => (win.id === id ? { ...win, loading: false, error: '' } : win)));
          requestSudo(() => void navigate(id, url));
          return;
        }
        window.location.assign(error.url);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setWindows((list) => list.map((win) => (win.id === id ? { ...win, loading: false, error: message } : win)));
    }
  }, []);

  useEffect(() => {
    const ids = restoredIds.current;
    restoredIds.current = [];
    for (const id of ids) {
      const saved = windowsRef.current.find((win) => win.id === id);
      if (saved) void navigate(id, windowUrlsRef.current.get(id) || saved.page.url);
    }
  }, [navigate]);

  useEffect(() => {
    if (bootRoute === 'user_sudo' || bootRoute === 'user_sudo_redirect' || typeof localStorage === 'undefined') return undefined;
    const userId = shell.args.UserContext?._id ?? 'anonymous';
    const saved = windows
      .filter((win) => !win.closing && win.route !== 'sudo_auth')
      .map(({ id, route, x, y, w, h, z, minimized, maximized }) => ({
        id, route, x, y, w, h, z, minimized, maximized,
        url: windowUrlsRef.current.get(id) || windowsRef.current.find((item) => item.id === id)?.page.url || '',
      }))
      .filter((win) => win.url);
    const key = `${SESSION_KEY}.${userId}`;
    const value = JSON.stringify(saved);
    const save = () => {
      try { localStorage.setItem(key, value); } catch { /* this tab only */ }
    };
    const timer = window.setTimeout(save, 250);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [bootRoute, shell.args.UserContext, windows]);

  const replaceUrl = useCallback((id: string, url: string) => {
    if (!url || url === '#') return;
    windowUrlsRef.current.set(id, url);
    seenUrl.current = url;
    history.replaceState({ url }, '', url);
  }, []);

  const openItem = useCallback((item: NavItem) => {
    if (isDesktop(item.name)) {
      setWindows((list) => list.map((win) => ({ ...win, minimized: true })));
      setFocusedId(null);
      const href = item.href || buildUrl(item.name, item.args);
      seenUrl.current = href;
      if (window.location.pathname + window.location.search !== href) history.pushState({ url: href }, '', href);
      return;
    }
    if (!windowForRoute(item.name)) {
      window.location.assign(item.href || buildUrl(item.name, item.args));
      return;
    }
    const existing = windowsRef.current.find((win) => !win.closing && matches(win, item));
    if (existing && settingsShell(item.name)) {
      if (existing.minimized || existing.id !== focusedIdRef.current) focus(existing.id);
      desktopBus.emit('desktop/settings/select', item.name);
      return;
    }
    if (existing) {
      const route = pageKey(existing.page.name, existing.page.template);
      const same = existing.route === item.name || isActive(item, route);
      const settingsToggle = item.name === 'manage_setting' && isSettingsRoute(route);
      if ((same || settingsToggle) && !existing.minimized && existing.id === focusedIdRef.current) {
        setWindows((list) => list.map((win) => (win.id === existing.id ? { ...win, minimized: true } : win)));
        return;
      }
      focus(existing.id);
      if (!same && !settingsToggle) void navigate(existing.id, item.href || buildUrl(item.name, item.args));
      return;
    }
    const href = item.href || buildUrl(item.name, item.args);
    const box = bounds();
    const top = [...windowsRef.current].sort((a, b) => b.z - a.z)[0];
    const id = `w${++idRef.current}`;
    const z = ++zRef.current;
    const win: DeskWindow = {
      id,
      route: item.name,
      title: isSettingsRoute(item.name) ? i18n('Settings') : i18n(item.displayName || item.name),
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
    windowUrlsRef.current.set(id, href);
    setWindows((list) => [...list.map((item) => ({ ...item, maximized: false })), win]);
    setFocusedId(id);
    void navigate(id, href);
  }, [bounds, buildUrl, focus, navigate]);

  useEffect(() => {
    if (shell.url === shellUrl.current) return;
    shellUrl.current = shell.url;
    seenUrl.current = shell.url;
    setWindows((list) => {
      const route = pageKey(shell.name, shell.template);
      if (isDesktop(route)) return list;
      const title = titleFor(shell, itemsRef.current);
      const current = list.find((win) => win.id === focusedIdRef.current && !win.closing);
      if (!current) {
        const id = `w${++idRef.current}`;
        windowUrlsRef.current.set(id, shell.url);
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
      windowUrlsRef.current.set(current.id, shell.url);
      return list.map((win) => (win.id === current.id ? { ...win, page: shell, route, title, loading: false, error: '' } : win));
    });
  }, [shell]);

  const value = useMemo<SessionValue>(() => ({
    windows,
    focusedId,
    workspaceRef,
    openItem,
    openSudoWindow,
    focus,
    close: (id) => {
      const next = windowsRef.current.filter((win) => win.id !== id && !win.closing && !win.minimized);
      const top = [...next].sort((a, b) => b.z - a.z)[0];
      setWindows((list) => list.map((win) => (win.id === id ? { ...win, closing: true } : win)));
      setFocusedId(top?.id ?? null);
      showUrl((top && windowUrlsRef.current.get(top.id)) || buildUrl('desktop'));
    },
    forget: (id) => {
      windowUrlsRef.current.delete(id);
      setWindows((list) => list.filter((win) => win.id !== id));
    },
    minimize: (id) => {
      const rest = windowsRef.current.filter((win) => win.id !== id && !win.closing && !win.minimized);
      const next = rest.find((win) => win.id === focusedIdRef.current) ?? [...rest].sort((a, b) => b.z - a.z)[0];
      setWindows((list) => list.map((win) => (win.id === id ? { ...win, minimized: true } : win)));
      setFocusedId(next?.id ?? null);
      showUrl((next && windowUrlsRef.current.get(next.id)) || buildUrl('desktop'));
    },
    toggleMax: (id) => setWindows((list) => list.map((win) => (win.id === id ? { ...win, maximized: !win.maximized, minimized: false } : win))),
    move: (id, x, y) => setWindows((list) => list.map((win) => (win.id === id ? { ...win, x, y, maximized: false } : win))),
    resize: (id, rect) => setWindows((list) => list.map((win) => (win.id === id ? { ...win, ...rect, maximized: false } : win))),
    navigate,
    replaceUrl,
  }), [buildUrl, focus, focusedId, navigate, openItem, openSudoWindow, replaceUrl, windows]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
