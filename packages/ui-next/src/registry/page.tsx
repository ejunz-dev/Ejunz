import { lazy, type ComponentType } from 'react';
import { store } from './store';
import type { PageEntry, PageLoader, PageSlotName, RegisterPageOptions } from './types';

export function pageComponent(name: string): ComponentType | null {
  const entry = store.getDefault(`page:${name}` as PageSlotName) as PageEntry | undefined;
  return entry?.Page ?? null;
}

export function registerPage<P = any>(
  name: string,
  loader: PageLoader<P>,
  options: RegisterPageOptions = {},
) {
  const Page = lazy(loader);
  const entry: PageEntry<P> = {
    Page,
    layout: options.layout ?? 'plain',
    ...(options.container ? { container: options.container } : {}),
  };
  store.setDefault(`page:${name}` as PageSlotName, entry);
}
