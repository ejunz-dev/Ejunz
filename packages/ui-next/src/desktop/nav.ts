export interface NavItem {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
  href?: string;
}

const SETTINGS_SECTIONS = new Set([
  'desktop_settings',
  'desktop_security',
  'domain_edit',
  'domain_permission',
  'domain_role',
  'domain_user',
]);

export function settingsShell(page: string): boolean {
  return SETTINGS_SECTIONS.has(page);
}

export function isDesktop(page: string): boolean {
  return page === 'desktop';
}

/** Resolve the desktop route. */
export function desktopRoute(routeMap: Record<string, string>): string | undefined {
  return routeMap.desktop ? 'desktop' : undefined;
}

export function isSettingsRoute(page: string): boolean {
  return page === 'manage_setting' || settingsShell(page);
}

export function pageKey(name: string, template: string): string {
  if (name === 'desktop') return name;
  const fromTemplate = typeof template === 'string' ? template.replace(/\.html$/, '') : '';
  return fromTemplate || name;
}

export function isActive(item: NavItem, page: string): boolean {
  if (item.prefix) return page === item.name || page.startsWith(item.prefix);
  return page === item.name;
}

export function isNavigable(item: NavItem, routeMap: Record<string, string>): boolean {
  return Boolean(item.href || routeMap[item.name]);
}

export function readNavItems(value: unknown): NavItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NavItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}
