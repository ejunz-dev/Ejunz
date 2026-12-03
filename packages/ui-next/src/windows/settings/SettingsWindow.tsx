import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Notification } from '../../components/notification';
import { PageDataProvider, usePageData, useUserContext, type PageData } from '../../context/page-data';
import { useBuildUrl } from '../../hooks/use-build-url';
import { useRouteMap } from '../../hooks/use-route-map';
import { getLocaleList, i18n } from '../../i18n';
import { pageComponent } from '../../registry/page';
import { windowEntry, windowPages } from '../../registry/window';
import { DesktopSettings } from '../../desktop/DesktopSettings';
import { FooterSettings } from '../../desktop/FooterSettings';
import { useFooterChanged, saveFooter } from '../../desktop/footer';
import { useDesktopChanged, saveDesktop } from '../../desktop/wallpaper';
import { KeyboardHelp } from '../../desktop/KeyboardHelp';
import { loadPage, PageRedirectError } from '../../desktop/load-page';
import { pageKey } from '../../desktop/nav';
import { useDeskReplaceUrl } from '../../desktop/session';
import { desktopBus } from '../../desktop/bus';
import { isSudoResponse, requestSudo } from '../../desktop/sudo';
import './settings.css';

type Section = {
  id: string;
  label: string;
  description: string;
  route?: string;
  page?: string;
  params?: Record<string, string>;
  family?: string;
  order?: number;
};

type SettingsFamily = {
  name: string;
  scope?: 'personal' | 'domain' | 'system';
  parent?: string;
  displayName?: string;
  order?: number;
};

type SettingsItem = {
  name: string;
  family: string;
  section?: string;
  route?: string;
  page?: string;
  params?: Record<string, string>;
  displayName?: string;
  description?: string;
  order?: number;
};

type SettingRow = {
  family: string;
  key: string;
  type: string;
  name?: string;
  desc?: string;
  subType?: string;
  range?: [string, string][] | Record<string, string> | null;
  flag?: number;
  value?: unknown;
};

const HIDDEN = 1;
const DISABLED = 2;
const SECRET = 4;

const stringValue = (value: unknown) => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
};

function optionsOf(range: SettingRow['range']): [string, string][] {
  if (Array.isArray(range)) return range.map((item) => [String(item[0]), String(item[1])]);
  if (range && typeof range === 'object') return Object.entries(range).map(([key, label]) => [key, String(label)]);
  return [];
}

function settingInput(row: SettingRow, value: unknown, onChange: (value: unknown) => void): ReactNode {
  const disabled = Boolean((row.flag || 0) & DISABLED);
  const secret = Boolean((row.flag || 0) & SECRET);
  const label = i18n(row.name || row.key);
  const current = secret ? '' : stringValue(value);
  const help = row.desc ? <small className="desk-settings__help">{i18n(row.desc)}</small> : null;

  if (row.type === 'boolean') {
    return (
      <label className="desk-settings__check">
        <input type="checkbox" name={row.key} value="on" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} />
        <span>{label}</span>
        {help}
        {!disabled ? <input type="hidden" name={`booleanKeys.${row.key}`} value="true" /> : null}
      </label>
    );
  }

  if (row.type === 'select') {
    return (
      <label className="desk-settings__field">
        <span>{label}</span>
        <select name={row.key} value={current} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}>
          {optionsOf(row.range).map(([key, text]) => <option key={key} value={key}>{i18n(text)}</option>)}
        </select>
        {help}
      </label>
    );
  }

  if (['textarea', 'yaml', 'json', 'markdown'].includes(row.type)) {
    return (
      <label className="desk-settings__field">
        <span>{label}</span>
        <textarea
          name={row.key}
          value={current}
          disabled={disabled}
          rows={row.subType === 'yaml' ? 10 : row.type === 'markdown' ? 6 : 4}
          placeholder={secret ? i18n('(Not changed)') : undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        {help}
      </label>
    );
  }

  const type = row.type === 'password' ? 'password' : ['number', 'float'].includes(row.type) ? 'number' : 'text';
  return (
    <label className="desk-settings__field">
      <span>{label}</span>
      <input
        name={row.key}
        type={type}
        step={row.type === 'float' ? 'any' : undefined}
        value={current}
        disabled={disabled}
        placeholder={secret ? i18n('(Not changed)') : undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {help}
    </label>
  );
}

function systemRows(data: PageData | null): SettingRow[] {
  return Array.isArray(data?.args.settings) ? data.args.settings as SettingRow[] : [];
}

function systemGroups(data: PageData | null): [string, SettingRow[]][] {
  const groups = new Map<string, SettingRow[]>();
  for (const row of systemRows(data).filter((item) => !((item.flag || 0) & HIDDEN) && item.family !== 'setting_storage')) {
    const group = groups.get(row.family) || [];
    group.push(row);
    groups.set(row.family, group);
  }
  return [...groups.entries()];
}

function valuesFromSystem(data: PageData | null): Record<string, unknown> {
  const rows = systemRows(data);
  const current = data?.args.current && typeof data.args.current === 'object' ? data.args.current as Record<string, unknown> : {};
  return Object.fromEntries(rows.map((row) => [row.key, (row.flag || 0) & SECRET ? '' : current[row.key] ?? row.value]));
}

function SystemSettings({ data, family, values, onChange }: {
  data: PageData;
  family: string;
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const rows = systemGroups(data).find(([name]) => name === family)?.[1] || [];
  return (
    <div className="desk-settings__system">
      {rows.map((row) => (
        <div className="desk-settings__system-row" key={row.key}>
          {settingInput(row, values[row.key], (value) => onChange(row.key, value))}
          <code>{row.key}</code>
        </div>
      ))}
    </div>
  );
}

function About() {
  const versions = typeof window === 'undefined'
    ? {}
    : (window as Window & { EjunzVersions?: Record<string, string> }).EjunzVersions ?? {};
  return (
    <dl className="desk-settings__about">
      <div><dt>{i18n('Ejunz')}</dt><dd>{versions.ejunz || versions.uiServer || 'Ejunz'}</dd></div>
      <div><dt>{i18n('UI')}</dt><dd>{versions.uiNext || versions.ui || 'ui-next'}</dd></div>
    </dl>
  );
}

function Icon({ name }: { name: string }) {
  const path = /security/.test(name)
    ? 'M12 3l7 3v6c0 4.2-2.8 7.2-7 9-4.2-1.8-7-4.8-7-9V6z'
    : /permission/.test(name)
      ? 'M8 11V8a4 4 0 0 1 8 0v3M6 11h12v8H6z'
      : /role/.test(name)
        ? 'M12 4l2.2 4.4L19 9.2l-3.4 3.3.8 4.7L12 15.2 7.6 17.2l.8-4.7L5 9.2l4.8-.8z'
        : /user/.test(name)
          ? 'M12 12a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 12 12zM6 19c.8-2.4 3-3.6 6-3.6s5.2 1.2 6 3.6'
          : /desktop/.test(name)
            ? 'M4 16l8-8 8 8M6 14v6h12v-6'
            : /footer/.test(name)
              ? 'M4 18h16M8 14h2M12 14h2M16 14h2'
              : /language/.test(name)
                ? 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18'
                : /theme/.test(name)
                  ? 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z'
                  : /keyboard/.test(name)
                    ? 'M4 6h16v12H4zM7 9h1M10 9h1M13 9h1M16 9h1M7 12h1M10 12h1M13 12h1M16 12h1M9 15h6'
                    : /about/.test(name)
                      ? 'M12 8h.01M11 12h1v4m-8 0h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2z'
                      : 'M12 4v16M4 12h16';
  return <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden><path d={path} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>;
}

async function savePreference(url: string, failure: string) {
  if (!url || url === '#') throw new Error(failure);
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'manual' });
  if (response.type === 'opaqueredirect' || (response.status >= 200 && response.status < 400)) return;
  throw new Error(failure);
}

function sectionError(error: unknown) {
  if (error instanceof Error && error.message === 'redirect') return i18n('This section requires extra authorization. Open it directly to continue.');
  return error instanceof Error ? error.message : String(error);
}

function sectionForPage(data: PageData): string {
  const route = pageKey(data.name, data.template);
  if (route === 'manage_setting') return 'system';
  const registered = windowPages('settings').find((item) => (
    item.route === route
    && Object.entries(item.params || {}).every(([key, value]) => String(data.args[key] ?? (key === 'category' ? 'preference' : '')) === value)
  ));
  if (registered) return registered.section || registered.id;
  const settingsItems = data.args.UiContext?.settingsItems;
  const hostItem = Array.isArray(settingsItems)
    ? settingsItems.find((item: SettingsItem) => item.route === route)
    : undefined;
  return hostItem?.section || hostItem?.name || 'desktop';
}

type SettingsPanelLocation = { family: string; itemId: string | null };
type SettingsPanelHistory = { entries: SettingsPanelLocation[]; index: number };

function rootFamily(family: string, families: SettingsFamily[]): string {
  const parents = new Map(families.map((item) => [item.name, item.parent || '']));
  const visited = new Set<string>();
  let current = family;
  while (parents.get(current) && !visited.has(current)) {
    visited.add(current);
    current = parents.get(current)!;
  }
  return current;
}

function initialPanelHistory(data: PageData): SettingsPanelHistory {
  const route = pageKey(data.name, data.template);
  if (route === 'manage_setting') return { entries: [{ family: 'system', itemId: null }], index: 0 };
  const itemId = sectionForPage(data);
  const hostItems = Array.isArray(data.args.UiContext?.settingsItems) ? data.args.UiContext.settingsItems as SettingsItem[] : [];
  const hostItem = hostItems.find((item) => item.section === itemId || item.name === itemId || item.route === route);
  const page = windowPages('settings').find((item) => item.section === itemId || item.id === itemId || item.route === route);
  const family = rootFamily(hostItem?.family || page?.family || 'personal', [
    ...(Array.isArray(data.args.UiContext?.settingsFamilies) ? data.args.UiContext.settingsFamilies as SettingsFamily[] : []),
    ...(windowEntry('settings')?.families || []),
  ]);
  const items = [{ family, itemId: null }, { family, itemId }];
  return { entries: items, index: 1 };
}

export default function ManageSetting() {
  const data = usePageData();
  const user = useUserContext();
  const ui = data.args.UiContext || {};
  const settingsWindow = windowEntry('settings');
  const registeredPages = windowPages('settings');
  const routeMap = useRouteMap();
  const buildUrl = useBuildUrl();
  const replaceWindowUrl = useDeskReplaceUrl();
  const desktopChanged = useDesktopChanged();
  const footerChanged = useFooterChanged();
  const initialSystemData = pageKey(data.name, data.template) === 'manage_setting' && Array.isArray(data.args.settings) ? data : null;
  const [panelHistory, setPanelHistory] = useState(() => initialPanelHistory(data));
  const panelLocation = panelHistory.entries[panelHistory.index] || { family: 'personal', itemId: null };
  const active = panelLocation.itemId || '';
  const activeFamily = panelLocation.family;
  const [language, setLanguage] = useState(String(user.viewLang || 'zh'));
  const [theme, setTheme] = useState(user.theme === 'dark' ? 'dark' : 'light');
  const [saving, setSaving] = useState(false);
  const [embeddedDirty, setEmbeddedDirty] = useState(false);
  const [loadedPages, setLoadedPages] = useState<Record<string, PageData>>(() => {
    const section = sectionForPage(data);
    return section !== 'desktop' && section !== 'system' ? { [section]: data } : {};
  });
  const [systemData, setSystemData] = useState<PageData | null>(() => initialSystemData);
  const [activeSystemFamily, setActiveSystemFamily] = useState(() => systemGroups(initialSystemData)[0]?.[0]
    || (Array.isArray(ui.settingsSystemFamilies) ? String(ui.settingsSystemFamilies[0] || '') : ''));
  const [systemValues, setSystemValues] = useState<Record<string, unknown>>(() => valuesFromSystem(initialSystemData));
  const [savedSystemValues, setSavedSystemValues] = useState<Record<string, unknown>>(() => valuesFromSystem(initialSystemData));
  const autoSystemLoad = useRef(false);
  const selectSectionRef = useRef<(name: string) => void>(() => {});
  const [loadingSection, setLoadingSection] = useState('');
  const [loadError, setLoadError] = useState('');
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(true);

  useEffect(() => {
    if (!root) return undefined;
    const measure = () => setWide(root.clientWidth >= 600);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [root]);
  useEffect(() => {
    if (!systemData) return;
    const values = valuesFromSystem(systemData);
    const groups = systemGroups(systemData);
    setSystemValues(values);
    setSavedSystemValues(values);
    setActiveSystemFamily((current) => groups.some(([family]) => family === current) ? current : groups[0]?.[0] || '');
  }, [systemData]);

  const sections = useMemo(() => {
    const pagesById = new Map<string, Section>();
    for (const item of registeredPages.filter((page) => Boolean(routeMap[page.route || page.page]))) {
      pagesById.set(item.section || item.id || item.page, {
        id: item.section || item.id || item.page,
        label: item.displayName,
        description: item.description || '',
        route: item.route || item.page,
        page: item.page,
        params: item.params,
        family: item.family,
      });
    }
    const hostItems = Array.isArray(ui.settingsItems) ? ui.settingsItems as SettingsItem[] : [];
    for (const item of hostItems) {
      if (!item.section || !item.route || !routeMap[item.route]) continue;
      pagesById.set(item.section, {
        id: item.section,
        label: item.displayName || item.name,
        description: item.description || '',
        route: item.route,
        page: item.page || item.route,
        params: item.params,
        family: item.family,
      });
    }
    const pages = [...pagesById.values()];
    const security = pages.filter((section) => section.id === 'security');
    const otherPages = pages.filter((section) => section.id !== 'security');
    const hasSystemAccess = Boolean(systemData) || (Array.isArray(ui.navDropdown?.items) && ui.navDropdown.items.some((item: { name?: string }) => item.name === 'manage_setting'));
    const localSectionsById = new Map<string, Section>();
    for (const item of (settingsWindow?.items || []).filter((item) => Boolean(item.section && !item.route))) {
      if (item.section === 'system' && !hasSystemAccess) continue;
      localSectionsById.set(item.section!, {
        id: item.section!,
        label: item.displayName,
        description: item.description || '',
        family: item.family,
        order: item.order,
      });
    }
    for (const item of hostItems) {
      if (!item.section || item.route || (item.section === 'system' && !hasSystemAccess)) continue;
      localSectionsById.set(item.section, {
        id: item.section,
        label: item.displayName || item.name,
        description: item.description || '',
        family: item.family,
        order: item.order,
      });
    }
    const localSections = [...localSectionsById.values()]
      .sort((left, right) => (left.order || 0) - (right.order || 0));
    const result = [...security, ...localSections, ...otherPages];
    return result;
  }, [registeredPages, routeMap, settingsWindow, systemData, ui.navDropdown, ui.settingsItems]);

  const settingsFamilies = useMemo(() => {
    const byName = new Map<string, SettingsFamily>();
    for (const family of [
      ...(Array.isArray(ui.settingsFamilies) ? ui.settingsFamilies as SettingsFamily[] : []),
      ...(settingsWindow?.families || []),
    ]) {
      if (typeof family.name === 'string' && ['personal', 'domain', 'system'].includes(family.scope || '')) byName.set(family.name, family);
    }
    return [...byName.values()].sort((left, right) => (left.order || 0) - (right.order || 0));
  }, [settingsWindow, ui.settingsFamilies]);
  const settingsItems = useMemo(() => {
    const byName = new Map<string, SettingsItem>();
    for (const item of [
      ...(Array.isArray(ui.settingsItems) ? ui.settingsItems as SettingsItem[] : []),
      ...(settingsWindow?.items || []),
      ...registeredPages.map((page) => ({
        name: page.id || page.page,
        family: page.family,
        section: page.section,
        route: page.route || page.page,
        page: page.page,
        params: page.params,
        displayName: page.displayName,
        description: page.description,
        order: page.order,
      })),
    ]) {
      if (typeof item.name === 'string' && typeof item.family === 'string') byName.set(item.name, item);
    }
    return [...byName.values()]
      .filter((item) => item.section ? sections.some((section) => section.id === item.section) : Boolean(item.route && routeMap[item.route]))
      .sort((left, right) => (left.order || 0) - (right.order || 0));
  }, [registeredPages, routeMap, sections, settingsWindow, ui.settingsItems]);

  function pushPanelLocation(location: SettingsPanelLocation) {
    setPanelHistory((current) => {
      const previous = current.entries[current.index];
      if (previous?.family === location.family && previous.itemId === location.itemId) return current;
      const entries = [...current.entries.slice(0, current.index + 1), location];
      return { entries, index: entries.length - 1 };
    });
  }

  function syncSectionUrl(id: string) {
    const section = sections.find((item) => item.id === id);
    const settingItem = settingsItems.find((item) => item.name === id || item.section === id);
    const currentRoute = pageKey(data.name, data.template);
    const route = section?.route || settingItem?.route || (id === 'system' || currentRoute === 'manage_setting' ? 'manage_setting' : 'desktop_settings');
    const params = section?.params || settingItem?.params || (route === 'desktop_settings' ? { category: 'preference' } : {});
    replaceWindowUrl?.(buildUrl(route, params));
  }

  function syncSectionListUrl(family: string) {
    const route = family === 'system' ? 'manage_setting' : 'desktop_settings';
    const params = route === 'desktop_settings' ? { category: family === 'domain' ? 'domain' : 'preference' } : undefined;
    replaceWindowUrl?.(buildUrl(route, params));
  }

  async function select(id: string, recordHistory = true) {
    const section = sections.find((item) => item.id === id);
    const settingItem = settingsItems.find((item) => item.name === id || item.section === id);
    const family = rootFamily(settingItem?.family || section?.family || activeFamily, settingsFamilies);
    if (recordHistory) pushPanelLocation({ family, itemId: id });
    if (id !== active) setEmbeddedDirty(false);
    syncSectionUrl(id);
    setLoadError('');
    if (id === 'system') {
      setLoadingSection(id);
      const target = buildUrl('manage_setting');
      try {
        const page = systemData || await loadPage(target, data, { followRedirect: false });
        setSystemData(page);
      } catch (error) {
        if (error instanceof PageRedirectError) requestSudo(() => { void select(id, false); });
        else setLoadError(sectionError(error));
      } finally {
        setLoadingSection('');
      }
      return;
    }
    const route = section?.route || settingItem?.route;
    if (!route || loadedPages[id]) return;
    setLoadingSection(id);
    const target = buildUrl(route, section?.params || settingItem?.params);
    try {
      const page = await loadPage(target, data, { followRedirect: false });
      setLoadedPages((previous) => ({ ...previous, [id]: page }));
    } catch (error) {
      if (error instanceof PageRedirectError) requestSudo(() => { void select(id, false); });
      else setLoadError(sectionError(error));
    } finally {
      setLoadingSection('');
    }
  }

  function movePanelHistory(delta: -1 | 1) {
    const index = panelHistory.index + delta;
    const location = panelHistory.entries[index];
    if (!location) return;
    setPanelHistory((current) => ({ ...current, index }));
    setEmbeddedDirty(false);
    setLoadError('');
    if (!location.itemId) {
      syncSectionListUrl(location.family);
      return;
    }
    const item = settingsItems.find((entry) => entry.name === location.itemId || entry.section === location.itemId);
    const section = sections.find((entry) => entry.id === location.itemId);
    syncSectionUrl(location.itemId);
    if (location.itemId === 'system' || ((section?.route || item?.route) && !loadedPages[location.itemId])) {
      void select(location.itemId, false);
    }
  }

  function selectSection(family: string) {
    pushPanelLocation({ family, itemId: null });
    setEmbeddedDirty(false);
    setLoadError('');
    syncSectionListUrl(family);
  }

  selectSectionRef.current = (name) => {
    const section = sections.find((item) => item.id === name || item.route === name);
    const setting = settingsItems.find((item) => item.name === name || item.route === name);
    const id = section?.id || setting?.section || setting?.name;
    if (id) void select(id);
  };

  useEffect(() => desktopBus.on('desktop/settings/select', (name) => selectSectionRef.current(name)), []);

  useEffect(() => {
    if (active !== 'system') {
      autoSystemLoad.current = false;
      return;
    }
    if (systemData || loadingSection === 'system' || autoSystemLoad.current) return;
    autoSystemLoad.current = true;
    const target = buildUrl('manage_setting');
    setLoadingSection('system');
    void loadPage(target, data, { followRedirect: false })
      .then(setSystemData)
      .catch((error) => {
        if (error instanceof PageRedirectError) requestSudo(() => { void select('system'); });
        else setLoadError(sectionError(error));
      })
      .finally(() => setLoadingSection(''));
  }, [active, buildUrl, data, loadingSection, systemData]);

  const visibleSystemRows = systemRows(systemData).filter((row) => !((row.flag || 0) & HIDDEN));
  const visibleSystemGroups: [string, SettingRow[]][] = systemGroups(systemData);
  if (!visibleSystemGroups.length && Array.isArray(ui.settingsSystemFamilies)) {
    for (const family of ui.settingsSystemFamilies) {
      if (typeof family === 'string') visibleSystemGroups.push([family, []]);
    }
  }
  const systemDirty = visibleSystemRows.some((row) => stringValue(systemValues[row.key]) !== stringValue(savedSystemValues[row.key]));

  async function submitEmbeddedForm(form: HTMLFormElement) {
    if (!form.reportValidity()) return;
    const target = loadedPages[active]?.url;
    if (!target) throw new Error(i18n('Request failed'));
    const body = new URLSearchParams();
    new FormData(form).forEach((value, key) => {
      if (typeof value === 'string') body.append(key, value);
    });
    const submit = async () => {
      const response = await fetch(target, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-ejunz-inject': 'uicontext,usercontext,pagename',
        },
        body,
      });
      if (isSudoResponse(response)) {
        requestSudo(() => {
          void submit().catch(async (error) => {
            await Notification.show({ message: error instanceof Error ? error.message : String(error), type: 'error', duration: 6000 });
          });
        });
        return;
      }
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const page = await loadPage(target, data, { followRedirect: false });
      setLoadedPages((previous) => ({ ...previous, [active]: page }));
      setEmbeddedDirty(false);
      await Notification.show({ message: i18n('Settings saved.'), type: 'success', duration: 2200 });
    };
    await submit();
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      if (systemDirty && systemData) {
        const body = new URLSearchParams();
        for (const row of visibleSystemRows) {
          if ((row.flag || 0) & DISABLED) continue;
          const value = systemValues[row.key];
          if (row.type === 'boolean') {
            if (value) body.append(row.key, 'on');
            body.append(`booleanKeys.${row.key}`, 'true');
          } else if (!((row.flag || 0) & SECRET) || stringValue(value)) {
            body.append(row.key, stringValue(value));
          }
        }
        const response = await fetch(systemData.url, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
        if (isSudoResponse(response)) {
          requestSudo(() => { void save(); });
          return;
        }
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
        setSavedSystemValues(systemValues);
      }
      if (desktopChanged) await saveDesktop();
      if (footerChanged) await saveFooter();
      let reload = false;
      if (theme !== (user.theme === 'dark' ? 'dark' : 'light')) {
        await savePreference(buildUrl('set_theme', { theme }), i18n('Could not save the theme.'));
        document.documentElement.dataset.theme = theme;
        document.documentElement.classList.toggle('theme--dark', theme === 'dark');
        document.documentElement.classList.toggle('theme--light', theme === 'light');
        reload = true;
      }
      if (language !== String(user.viewLang || 'zh')) {
        window.location.href = buildUrl('switch_language', { lang: language });
        return;
      }
      if (reload) { window.location.reload(); return; }
      if (embeddedDirty) {
        const form = root?.querySelector<HTMLFormElement>('.desk-settings__embed [data-settings-save-form]');
        if (form) {
          await submitEmbeddedForm(form);
          return;
        }
        const saveButton = root?.querySelector<HTMLButtonElement>('.desk-settings__embed .uix-domain-group__save-settings');
        if (saveButton && !saveButton.disabled) {
          saveButton.click();
          setEmbeddedDirty(false);
          return;
        }
      }
      await Notification.show({ message: i18n('Settings saved.'), type: 'success', duration: 2200 });
    } catch (error) {
      if (error instanceof PageRedirectError) requestSudo(() => { void save(); });
      else await Notification.show({ message: error instanceof Error ? error.message : String(error), type: 'error', duration: 6000 });
    } finally {
      setSaving(false);
    }
  }

  const activeSettingItem = settingsItems.find((item) => (item.name === active || item.section === active) && item.route);
  const current = active ? sections.find((section) => section.id === active) || (activeSettingItem ? {
    id: activeSettingItem.section || activeSettingItem.name,
    label: activeSettingItem.displayName || activeSettingItem.name,
    description: activeSettingItem.description || '',
    route: activeSettingItem.route,
    page: activeSettingItem.page,
    params: activeSettingItem.params,
    family: activeSettingItem.family,
  } : undefined) : undefined;
  const embeddedData = loadedPages[active];
  const Embedded = current?.route ? pageComponent(current.page || current.route) : null;
  const languages = Object.entries(getLocaleList());
  const languageDirty = language !== String(user.viewLang || 'zh');
  const themeDirty = theme !== (user.theme === 'dark' ? 'dark' : 'light');
  const dirtyIds = new Set([
    desktopChanged ? 'desktop' : '',
    footerChanged ? 'footer' : '',
    languageDirty ? 'language' : '',
    themeDirty ? 'theme' : '',
    systemDirty ? 'system' : '',
    embeddedDirty ? active : '',
  ].filter(Boolean));
  const dirtyNames = sections.filter((section) => dirtyIds.has(section.id)).map((section) => i18n(section.label));
  if (embeddedDirty && !sections.some((section) => section.id === active)) dirtyNames.push(i18n(current?.label || 'Settings'));
  const dirty = dirtyNames.length > 0;
  const changedText = `${i18n('Changed')}: ${dirtyNames.join(', ')}`;
  const familiesByParent = new Map<string, SettingsFamily[]>();
  const itemsByFamily = new Map<string, SettingsItem[]>();
  for (const family of settingsFamilies) {
    const parent = family.parent || '';
    const group = familiesByParent.get(parent) || [];
    group.push(family);
    familiesByParent.set(parent, group);
  }
  for (const item of settingsItems) {
    const group = itemsByFamily.get(item.family) || [];
    group.push(item);
    itemsByFamily.set(item.family, group);
  }
  const orderedFamilies = (parent: string) => (familiesByParent.get(parent) || [])
    .sort((left, right) => (left.order || 0) - (right.order || 0));
  const openSettingItem = (item: SettingsItem) => {
    if (item.section && sections.some((section) => section.id === item.section)) {
      void select(item.section);
    } else if (item.route) {
      void select(item.name);
    }
  };
  const itemsInFamily = (familyName: string): SettingsItem[] => [
    ...(itemsByFamily.get(familyName) || []),
    ...orderedFamilies(familyName).flatMap((family) => itemsInFamily(family.name)),
  ];
  const sectionItems = itemsInFamily(activeFamily);
  const activeFamilyEntry = settingsFamilies.find((family) => family.name === activeFamily);
  const rootFamilies = orderedFamilies('');
  const canGoBack = panelHistory.index > 0;
  const canGoForward = panelHistory.index < panelHistory.entries.length - 1;
  const renderSettingItem = (item: SettingsItem): ReactNode => {
    const groups = item.section === 'system' ? visibleSystemGroups : [];
    if (groups.length) return groups.map(([family, rows]) => {
      const selected = active === 'system' && activeSystemFamily === family;
      return (
        <button
          key={`${item.name}:${family}`}
          type="button"
          className={`desk-settings__item${selected ? ' is-active' : ''}`}
          aria-current={selected ? 'page' : undefined}
          onClick={() => {
            setActiveSystemFamily(family);
            openSettingItem(item);
          }}
        >
          <span>{i18n(family)}</span>{rows.length ? <span className="desk-settings__family-count">{rows.length}</span> : null}
        </button>
      );
    });
    const selected = item.section === active || (!item.section && item.name === active);
    return (
      <button
        key={item.name}
        type="button"
        className={`desk-settings__item${selected ? ' is-active' : ''}`}
        aria-current={selected ? 'page' : undefined}
        onClick={() => openSettingItem(item)}
      >
        <span className="desk-settings__item-copy">
          <span>{i18n(item.displayName || item.name)}</span>
          {item.description ? <small>{i18n(item.description)}</small> : null}
        </span>
        <span className="desk-settings__item-trailing">
          {item.section && dirtyIds.has(item.section)
            ? <span className="desk-settings__dot" aria-label={i18n('changed')} />
            : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6" /></svg>}
        </span>
      </button>
    );
  };

  return (
    <main ref={setRoot} className={`desk-settings desk-settings--section-nav${wide ? ' desk-settings--wide' : ''}`}>
      <div className="desk-settings__body">
        <nav className="desk-settings__tabs" aria-label={i18n('Settings sections')}>
          {rootFamilies.map((family) => {
            const hasChanges = itemsInFamily(family.name).some((item) => Boolean(item.section && dirtyIds.has(item.section)));
            return (
              <button
                key={family.name}
                type="button"
                className="desk-settings__tab"
                aria-current={activeFamily === family.name ? 'page' : undefined}
                onClick={() => selectSection(family.name)}
              >
                <span className="desk-settings__glyph" aria-hidden><Icon name={family.name} /></span>
                <span>{i18n(family.displayName || family.name)}</span>
                {hasChanges ? <span className="desk-settings__dot" aria-label={i18n('changed')} /> : null}
              </button>
            );
          })}
        </nav>
        <section
          className="desk-settings__panes"
          role="tabpanel"
          aria-live="polite"
          onChange={(event) => {
            const target = event.target;
            if (target instanceof Element && (target.closest('[data-settings-save-form]') || target.closest('.uix-domain-group'))) {
              setEmbeddedDirty(true);
            }
          }}
          onSubmit={(event) => {
            const target = event.target;
            if (target instanceof HTMLFormElement && target.hasAttribute('data-settings-save-form')) {
              event.preventDefault();
              if (!saving) void save();
            }
          }}
        >
          {!active ? (
            <>
              <header className="desk-settings__section-head desk-settings__section-head--list">
                <div className="desk-settings__history-layout">
                  <div className="desk-settings__history-controls" role="group" aria-label={i18n('Page history')}>
                    <button type="button" className="desk-settings__history-button" aria-label={i18n('Back')} disabled={!canGoBack} onClick={() => movePanelHistory(-1)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
                    </button>
                    <button type="button" className="desk-settings__history-button" aria-label={i18n('Forward')} disabled={!canGoForward} onClick={() => movePanelHistory(1)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M12 5l7 7-7 7" /></svg>
                    </button>
                  </div>
                  <div className="desk-settings__history-title">
                    <h2>{i18n(activeFamilyEntry?.displayName || activeFamily)}</h2>
                  </div>
                </div>
                <p>{i18n('Choose a setting to open its details.')}</p>
              </header>
              <div className="desk-settings__section-items">
                {sectionItems.length ? sectionItems.map(renderSettingItem) : <p className="desk-settings__status">{i18n('No settings are available in this section.')}</p>}
              </div>
            </>
          ) : (
            <>
              <header className="desk-settings__section-head desk-settings__section-head--detail">
                <div className="desk-settings__history-layout">
                  <div className="desk-settings__history-controls" role="group" aria-label={i18n('Page history')}>
                    <button type="button" className="desk-settings__history-button" aria-label={i18n('Back')} disabled={!canGoBack} onClick={() => movePanelHistory(-1)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
                    </button>
                    <button type="button" className="desk-settings__history-button" aria-label={i18n('Forward')} disabled={!canGoForward} onClick={() => movePanelHistory(1)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M12 5l7 7-7 7" /></svg>
                    </button>
                  </div>
                  <div className="desk-settings__history-title">
                    <h2>{i18n(activeFamilyEntry?.displayName || activeFamily)}</h2>
                    {current?.label && current.label !== activeFamilyEntry?.displayName ? <p>{i18n(current.label)}</p> : null}
                  </div>
                </div>
                {current?.description ? <p>{i18n(current.description)}</p> : null}
              </header>
              {active === 'desktop' ? <DesktopSettings /> : null}
              {active === 'footer' ? <FooterSettings /> : null}
              {active === 'language' ? (
                <label className="desk-settings__choice">
                  <span className="desk-settings__choice-name">{i18n('Language')}</span>
                  <select className="desk-settings__select" value={language} onChange={(event) => setLanguage(event.currentTarget.value)}>
                    {languages.map(([key, locale]) => <option key={key} value={key}>{locale.name}</option>)}
                  </select>
                </label>
              ) : null}
              {active === 'theme' ? (
                <div className="desk-settings__theme" role="group" aria-label={i18n('Theme')}>
                  {(['light', 'dark'] as const).map((value) => <button key={value} type="button" className={theme === value ? 'is-active' : ''} aria-pressed={theme === value} onClick={() => setTheme(value)}><span className={`desk-settings__theme-swatch theme--${value}`} />{i18n(value === 'light' ? 'Light' : 'Dark')}</button>)}
                </div>
              ) : null}
              {active === 'keyboard' ? <KeyboardHelp /> : null}
              {active === 'about' ? <About /> : null}
              {active === 'system' && systemData ? <SystemSettings
                data={systemData}
                family={activeSystemFamily}
                values={systemValues}
                onChange={(key, value) => setSystemValues((previous) => ({ ...previous, [key]: value }))}
              /> : null}
              {current?.route && embeddedData && Embedded ? (
                <div className="desk-settings__embed">
                  <PageDataProvider key={active} initial={embeddedData}>
                    <Suspense fallback={<p className="desk-settings__status" role="status">{i18n('Loading...')}</p>}>
                      <Embedded />
                    </Suspense>
                  </PageDataProvider>
                </div>
              ) : null}
            </>
          )}
          {loadingSection === active ? <p className="desk-settings__status" role="status">{i18n('Loading...')}</p> : null}
          {loadError ? <p className="desk-settings__error" role="alert">{loadError}</p> : null}
        </section>
      </div>
      <footer className="desk-settings__footer">
        <p className={dirty ? 'is-dirty' : ''} title={dirty ? changedText : undefined}>{dirty ? `${changedText}. ${i18n('Applies when you save')}` : i18n('Options apply when you save')}</p>
        <button type="button" className={`desk-settings__save${dirty ? ' is-ready' : ''}`} disabled={!dirty || saving} onClick={() => void save()}>{i18n(saving ? 'Saving…' : 'Save')}</button>
      </footer>
    </main>
  );
}
