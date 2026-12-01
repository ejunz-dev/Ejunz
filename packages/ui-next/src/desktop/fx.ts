import { isCompact } from './compact';

type Kind = 'open' | 'close' | 'minimize' | 'restore' | 'flip';
type Rect = { x: number; y: number; w: number; h: number };

const MS: Record<Kind, number> = { minimize: 300, restore: 280, open: 170, close: 140, flip: 200 };
const EASE: Record<Kind, string> = {
  minimize: 'cubic-bezier(.4, 0, .7, .4)',
  restore: 'cubic-bezier(.3, .6, .6, 1)',
  open: 'cubic-bezier(.2, .8, .2, 1)',
  close: 'cubic-bezier(.4, 0, 1, 1)',
  flip: 'cubic-bezier(.2, .8, .2, 1)',
};
const OPEN_FROM = 0.94;
const CLOSE_TO = 0.94;
const INPLACE = 0.7;
const GENIE = { at: 0.45, w: 0.62, h: 0.22, x: 0.72, bottom: 0.38 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const scaled = (box: Rect, k: number): Rect => ({
  x: box.x + (box.w * (1 - k)) / 2,
  y: box.y + (box.h * (1 - k)) / 2,
  w: box.w * k,
  h: box.h * k,
});

function into(box: Rect, tile: Rect): Rect {
  const s = Math.min(tile.w / box.w, tile.h / box.h);
  return { x: tile.x + tile.w / 2 - (box.w * s) / 2, y: tile.y + tile.h / 2 - (box.h * s) / 2, w: box.w * s, h: box.h * s };
}

function genieMid(box: Rect, tile: Rect): Rect {
  const end = into(box, tile);
  const w = lerp(box.w, end.w, GENIE.w);
  const h = lerp(box.h, end.h, GENIE.h);
  const cx = lerp(box.x + box.w / 2, end.x + end.w / 2, GENIE.x);
  const bottom = lerp(box.y + box.h, end.y + end.h, GENIE.bottom);
  return { x: cx - w / 2, y: bottom - h, w, h };
}

const mapTo = (box: Rect, next: Rect) => `translate(${next.x - box.x}px, ${next.y - box.y}px) scale(${next.w / box.w}, ${next.h / box.h})`;

export function boxOf(el: HTMLElement): Rect {
  const parent = el.offsetParent as HTMLElement | null;
  if (!parent) {
    const rect = el.getBoundingClientRect();
    return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
  }
  const rect = parent.getBoundingClientRect();
  return {
    x: rect.left + parent.clientLeft + el.offsetLeft,
    y: rect.top + parent.clientTop + el.offsetTop,
    w: el.offsetWidth,
    h: el.offsetHeight,
  };
}

let tileOf: ((route: string) => DOMRect | null) | null = null;

export function setTileLocator(locator: ((route: string) => DOMRect | null) | null) {
  tileOf = locator;
}

function tileRect(route: string): Rect | null {
  const rect = tileOf?.(route);
  return rect && rect.width > 0 && rect.height > 0 ? { x: rect.left, y: rect.top, w: rect.width, h: rect.height } : null;
}

let armed = false;

export function effectsReady() {
  if (armed) return true;
  requestAnimationFrame(() => { armed = true; });
  return false;
}

export function motionOn() {
  return armed
    && typeof Element.prototype.animate === 'function'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    && !isCompact()
    && document.visibilityState !== 'hidden'
    && !document.documentElement.classList.contains('desk-dragging');
}

type Run = { anim: Animation; finish?: () => void };
const runs = new Map<HTMLElement, Run>();

function clean(el: HTMLElement) {
  delete el.dataset.fx;
  el.style.removeProperty('transform-origin');
  el.style.removeProperty('will-change');
}

export function playFx(el: HTMLElement, route: string, kind: Kind, opt: { from?: Rect; finish?: () => void } = {}) {
  const current = runs.get(el);
  if (!motionOn()) {
    current?.anim.cancel();
    runs.delete(el);
    clean(el);
    return false;
  }
  const box = boxOf(el);
  if (!box.w || !box.h) return false;
  const tile = kind === 'minimize' || kind === 'restore' ? tileRect(route) : null;
  let start: Keyframe | null = null;
  if (current) {
    const computed = getComputedStyle(el);
    start = { transform: computed.transform, opacity: computed.opacity };
    current.anim.cancel();
    runs.delete(el);
  }
  const rest: Keyframe = { transform: 'none', opacity: 1 };
  let frames: Keyframe[];
  if (kind === 'open') frames = [start ?? { transform: mapTo(box, scaled(box, OPEN_FROM)), opacity: 0 }, rest];
  else if (kind === 'close') frames = [start ?? rest, { transform: mapTo(box, scaled(box, CLOSE_TO)), opacity: 0 }];
  else if (kind === 'minimize') {
    const end: Keyframe = { transform: mapTo(box, tile ? into(box, tile) : scaled(box, INPLACE)), opacity: 0 };
    frames = start || !tile
      ? [start ?? rest, end]
      : [{ ...rest, offset: 0 }, { transform: mapTo(box, genieMid(box, tile)), offset: GENIE.at }, { opacity: 1, offset: 0.5 }, { ...end, offset: 1 }];
  } else if (kind === 'restore') {
    const from: Keyframe = { transform: mapTo(box, tile ? into(box, tile) : scaled(box, INPLACE)), opacity: 0 };
    frames = start || !tile
      ? [start ?? from, rest]
      : [{ ...from, offset: 0 }, { opacity: 1, offset: 0.4 }, { transform: mapTo(box, genieMid(box, tile)), offset: 1 - GENIE.at }, { ...rest, offset: 1 }];
  } else {
    frames = [{ transform: opt.from ? mapTo(box, opt.from) : 'none', opacity: start?.opacity ?? 1 }, rest];
  }
  el.dataset.fx = kind === 'minimize' || kind === 'close' ? 'out' : 'in';
  el.style.transformOrigin = '0 0';
  el.style.willChange = 'transform, opacity';
  const anim = el.animate(frames, { duration: MS[kind], easing: EASE[kind], fill: 'both' });
  const run: Run = { anim, finish: opt.finish };
  runs.set(el, run);
  anim.addEventListener('finish', () => {
    if (runs.get(el) !== run) return;
    runs.delete(el);
    clean(el);
    anim.cancel();
    run.finish?.();
  });
  return true;
}
