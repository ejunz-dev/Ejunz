import { lazy } from 'react';
import { store } from './store';
import type { RegisterWindowOptions, WindowEntry, WindowPageEntry, WindowSlotName } from './types';

export function registerWindow(name: string, options: RegisterWindowOptions = {}) {
  const previous = windowEntry(name);
  const { component, families: familyOptions, pages: pageOptions, items: itemOptions, routes: routeOptions, ...windowOptions } = options;
  const routes = new Set(previous?.routes || []);
  for (const route of routeOptions || []) routes.add(route);
  const families = new Map((previous?.families || []).map((family) => [family.name, family] as const));
  for (const family of familyOptions || []) families.set(family.name, family);
  const pages = new Map((previous?.pages || []).map((page) => [page.id, page] as const));
  for (const page of pageOptions || []) {
    const id = page.id || page.page;
    pages.set(id, { ...page, id, route: page.route || page.page });
  }
  const items = new Map((previous?.items || []).map((item) => [item.name, item] as const));
  for (const item of itemOptions || []) items.set(item.name, item);
  const entry: WindowEntry = {
    ...previous,
    ...windowOptions,
    name,
    ...(component ? { Component: lazy(component) } : {}),
    ...(routes.size ? { routes: [...routes] } : {}),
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
