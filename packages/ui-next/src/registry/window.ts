import { store } from './store';
import type { RegisterWindowOptions, WindowEntry, WindowPageEntry, WindowSlotName } from './types';

export function registerWindow(name: string, options: RegisterWindowOptions = {}) {
  const previous = windowEntry(name);
  const { families: familyOptions, pages: pageOptions, ...windowOptions } = options;
  const families = new Map((previous?.families || []).map((family) => [family.name, family] as const));
  for (const family of familyOptions || []) families.set(family.name, family);
  const pages = new Map((previous?.pages || []).map((page) => [page.id, page] as const));
  for (const page of pageOptions || []) {
    const id = page.id || page.page;
    pages.set(id, { ...page, id, route: page.route || page.page });
  }
  const entry: WindowEntry = {
    ...previous,
    ...windowOptions,
    name,
    ...(families.size ? { families: [...families.values()] } : {}),
    ...(pages.size ? { pages: [...pages.values()] } : {}),
  };
  store.setDefault(`window:${name}` as WindowSlotName, entry);
}

export function windowEntry(name: string): WindowEntry | undefined {
  return store.getDefault(`window:${name}` as WindowSlotName) as WindowEntry | undefined;
}

export function windowPages(name: string): WindowPageEntry[] {
  return windowEntry(name)?.pages || [];
}
