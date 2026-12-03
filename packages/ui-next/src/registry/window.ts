import { lazy } from 'react';
import { store } from './store';
import type { RegisterWindowOptions, WindowEntry, WindowPageEntry, WindowSlotName } from './types';

export function registerWindow(name: string, options: RegisterWindowOptions = {}) {
  const { component, families: familyOptions, pages: pageOptions, items: itemOptions, routes: routeOptions, ...windowOptions } = options;
  const families = new Map((familyOptions || []).map((family) => [family.name, family] as const));
  const pages = new Map<string, WindowPageEntry>();
  for (const page of pageOptions || []) {
    const id = page.id || page.page;
    pages.set(id, { ...page, id, route: page.route || page.page });
  }
  const items = new Map((itemOptions || []).map((item) => [item.name, item] as const));
  const entry: WindowEntry = {
    ...windowOptions,
    name,
    ...(component ? { Component: lazy(component) } : {}),
    ...(routeOptions?.length ? { routes: [...new Set(routeOptions)] } : {}),
    ...(families.size ? { families: [...families.values()] } : {}),
    ...(pages.size ? { pages: [...pages.values()] } : {}),
    ...(items.size ? { items: [...items.values()] } : {}),
  };
  store.setDefault(`window:${name}` as WindowSlotName, entry);
}

export function windowEntry(name: string): WindowEntry | undefined {
  return store.getDefault(`window:${name}` as WindowSlotName) as WindowEntry | undefined;
}

export function windowForRoute(route: string): WindowEntry | undefined {
  return store.getDefaults('window:')
    .map(([, value]) => value as WindowEntry)
    .find((entry) => entry.routes?.includes(route) || entry.pages?.some((page) => page.route === route || page.page === route));
}

export function windowPages(name: string): WindowPageEntry[] {
  return windowEntry(name)?.pages || [];
}
