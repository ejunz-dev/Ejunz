import { lazy } from 'react';
import { store } from './store';
import type { RegisterContainerOptions, ContainerEntry, ContainerPageEntry, ContainerSlotName, PageSlotName } from './types';

export function registerContainer(name: string, options: RegisterContainerOptions = {}) {
  const { component, families: familyOptions, pages: pageOptions, items: itemOptions, ...containerOptions } = options;
  const families = new Map((familyOptions || []).map((family) => [family.name, family] as const));
  const pages = new Map<string, ContainerPageEntry>();
  for (const page of pageOptions || []) {
    const id = page.id || page.page;
    pages.set(id, { ...page, id });
  }
  const items = new Map((itemOptions || []).map((item) => [item.name, item] as const));
  const entry: ContainerEntry = {
    ...containerOptions,
    name,
    ...(component ? { Component: lazy(component) } : {}),
    ...(families.size ? { families: [...families.values()] } : {}),
    ...(pages.size ? { pages: [...pages.values()] } : {}),
    ...(items.size ? { items: [...items.values()] } : {}),
  };
  store.setDefault(`container:${name}` as ContainerSlotName, entry);
}

export function containerEntry(name: string): ContainerEntry | undefined {
  return store.getDefault(`container:${name}` as ContainerSlotName) as ContainerEntry | undefined;
}

export type ContainerContext = {
  containerRoutes?: { container?: unknown; page?: unknown; launchPage?: unknown }[];
};

export function containerSectionForPage(page: string, context?: ContainerContext) {
  return context?.containerRoutes?.find((section) => section.page === page);
}

export function containerForPage(page: string, context?: ContainerContext): ContainerEntry | undefined {
  const pageEntry = store.getDefault(`page:${page}` as PageSlotName) as { container?: string } | undefined;
  if (pageEntry?.container) {
    const registeredContainer = containerEntry(pageEntry.container);
    if (registeredContainer) return registeredContainer;
  }

  const section = containerSectionForPage(page, context);
  if (typeof section?.container === 'string') {
    const injectedContainer = containerEntry(section.container);
    if (injectedContainer) return injectedContainer;
  }
  return store.getDefaults('container:')
    .map(([, value]) => value as ContainerEntry)
    .find((entry) => entry.pages?.some((item) => item.page === page || item.id === page));
}

export function containerPages(name: string): ContainerPageEntry[] {
  return containerEntry(name)?.pages || [];
}
