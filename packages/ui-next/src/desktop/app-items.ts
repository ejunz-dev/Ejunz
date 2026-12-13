import type { IconSource } from '../components/icon';

export interface AppItem {
  name: string;
  displayName?: string;
  args?: Record<string, string>;
  prefix?: string;
  href?: string;
  icon?: IconSource;
}

export function readApps(value: unknown): AppItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AppItem => !!item && typeof item === 'object' && typeof item.name === 'string');
}
