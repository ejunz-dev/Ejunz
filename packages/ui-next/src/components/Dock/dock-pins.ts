import { useSyncExternalStore } from 'react';
import { injectedValue, putSetting } from '../../desktop/persist';

function storedPins(value: unknown): string[] | null | undefined {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (!value || typeof value !== 'object' || !('pins' in value)) return undefined;
  const pins = (value as { pins?: unknown }).pins;
  if (pins === null) return null;
  if (!Array.isArray(pins)) return undefined;
  return pins.filter((item): item is string => typeof item === 'string');
}

function bootPins(): string[] | null {
  return storedPins(injectedValue('dockPins')) ?? null;
}

let pins: string[] | null = bootPins();
let draft: string[] | null | undefined;
let catalog: string[] = [];
let revision = 0;
const listeners = new Set<() => void>();

function emit() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

function namesOf(value: string[] | null, all: string[]): string[] {
  if (!value) return [...all];
  const chosen = new Set(value);
  return all.filter((name) => chosen.has(name));
}

function sameList(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  const names = new Set(left);
  return right.every((name) => names.has(name));
}

export function dockPins(): string[] | null {
  return pins;
}

export function dockShown(name: string, all: string[]): boolean {
  return namesOf(pins, all).includes(name);
}

export function dockDraftShown(name: string, all: string[]): boolean {
  return namesOf(draft === undefined ? pins : draft, all).includes(name);
}

export function toggleDock(name: string, all: string[]) {
  catalog = all;
  const applied = namesOf(pins, all);
  const current = namesOf(draft === undefined ? pins : draft, all);
  const chosen = new Set(current);
  if (chosen.has(name)) chosen.delete(name);
  else chosen.add(name);
  const next = all.filter((item) => chosen.has(item));
  draft = sameList(next, applied) ? undefined : next;
  emit();
}

export function dockChanged(): boolean {
  return draft !== undefined;
}

export async function saveDock(all: string[] = catalog) {
  if (draft === undefined) return;
  const list = all.length ? all : catalog;
  const chosen = list.length ? namesOf(draft, list) : (draft ?? []);
  const next = list.length > 0 && chosen.length === list.length ? null : chosen;
  const domainId = String(injectedValue('domainId') || 'system');
  await putSetting('dock.pins', { pins: next, domainId });
  pins = next;
  draft = undefined;
  emit();
}

export function useDockRevision(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => revision,
  );
}

export function useDockPins(): string[] | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dockPins,
  );
}

export function useDockChanged(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dockChanged,
  );
}
