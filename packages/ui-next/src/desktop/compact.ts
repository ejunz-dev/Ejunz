import { useSyncExternalStore } from 'react';

/** Below this viewport width the desktop is compact, as in unkernel. */
export const COMPACT_PX = 640;

function query() {
  return window.matchMedia(`(max-width: ${COMPACT_PX - 0.02}px)`);
}

export function isMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  return coarse || /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
}

/** Phones, and viewports below COMPACT_PX. */
export function isCompact(): boolean {
  if (typeof window === 'undefined') return false;
  return isMobile() || query().matches;
}

function subscribe(onChange: () => void) {
  const narrow = query();
  const coarse = window.matchMedia('(pointer: coarse)');
  narrow.addEventListener('change', onChange);
  coarse.addEventListener('change', onChange);
  return () => {
    narrow.removeEventListener('change', onChange);
    coarse.removeEventListener('change', onChange);
  };
}

export function useCompact(): boolean {
  return useSyncExternalStore(subscribe, isCompact, () => false);
}
