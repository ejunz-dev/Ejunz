import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { cancelSudoRequests } from '../components/sudo/sudo';
import { i18n } from '../service/i18n';
import { useContainerSession, type ContainerWindow } from '../containers/session';
import { useCompact } from './compact';

type Card = { win: ContainerWindow; width: number; slot: number };
type Drag = { id: string; x: number; y: number; at: number; axis: 'x' | 'y' | null };
type SavedStyle = { transform: string; transformOrigin: string; borderRadius: string; overflow: string; transition: string; opacity: string; zIndex: string };

const DURATION = 300;
const CLOSE_DURATION = 300;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const elementFor = (id: string) => document.getElementById(`desk-window-${id}`);
const labelFor = (id: string) => document.getElementById(`desk-window-label-${id}`);
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function WindowSwitcher() {
  const session = useContainerSession();
  const compact = useCompact();
  const workspaceRef = session?.workspaceRef;
  const windows = useMemo(() => (
    (session?.containers || []).filter((win) => !win.closing).sort((a, b) => a.z - b.z)
  ), [session?.containers]);
  const top = [...windows].reverse().find((win) => !win.minimized);
  const initialId = session?.focusedId && windows.some((win) => win.id === session.focusedId)
    ? session.focusedId
    : top?.id ?? windows.at(-1)?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const stripRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fromRef = useRef<string | null>(initialId);
  const restoreTriggerRef = useRef(true);
  const goBackRef = useRef<() => void>(() => {});
  const leavingRef = useRef(false);
  const dragRef = useRef<Drag | null>(null);
  const liftRef = useRef(new Map<string, number>());
  const savedRef = useRef(new Map<string, SavedStyle>());

  const cardHeight = Math.max(180, Math.round(Math.min(viewport.height * 0.66, 620)));
  const cards = useMemo<Card[]>(() => windows.map((win) => {
    const aspect = compact || win.maximized ? viewport.width / Math.max(1, viewport.height) : win.w / Math.max(1, win.h);
    const width = Math.max(1, Math.round(Math.min(viewport.width * 0.78, cardHeight * aspect)));
    return { win, width, slot: Math.max(48, Math.round(width * 0.78)) };
  }), [windows, compact, viewport.width, viewport.height, cardHeight]);
  const padStart = cards.length ? Math.max(0, Math.round((viewport.width - cards[0]!.slot) / 2)) : 0;
  const padEnd = cards.length ? Math.max(0, Math.round((viewport.width - cards[cards.length - 1]!.slot) / 2)) : 0;

  const restoreOne = useCallback((id: string) => {
    const saved = savedRef.current.get(id);
    const element = elementFor(id);
    if (saved && element) {
      element.style.transform = saved.transform;
      element.style.transformOrigin = saved.transformOrigin;
      element.style.borderRadius = saved.borderRadius;
      element.style.overflow = saved.overflow;
      element.style.transition = saved.transition;
      element.style.opacity = saved.opacity;
      element.style.zIndex = saved.zIndex;
    }
    savedRef.current.delete(id);
    liftRef.current.delete(id);
  }, []);

  const restoreAll = useCallback(() => {
    for (const id of [...savedRef.current.keys()]) restoreOne(id);
  }, [restoreOne]);

  const layout = useCallback((animate = false, duration = DURATION) => {
    const workspace = workspaceRef?.current;
    const strip = stripRef.current;
    if (!workspace || !strip) return;
    const bounds = workspace.getBoundingClientRect();
    let start = padStart;
    const scroll = strip.scrollLeft;
    for (const card of cards) {
      const element = elementFor(card.win.id);
      if (!element || !element.offsetWidth || !element.offsetHeight) {
        start += card.slot;
        continue;
      }
      if (!savedRef.current.has(card.win.id)) {
        savedRef.current.set(card.win.id, {
          transform: element.style.transform,
          transformOrigin: element.style.transformOrigin,
          borderRadius: element.style.borderRadius,
          overflow: element.style.overflow,
          transition: element.style.transition,
          opacity: element.style.opacity,
          zIndex: element.style.zIndex,
        });
      }
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const scale = Math.min(card.width / width, cardHeight / height);
      const left = start + card.slot / 2 - scroll - card.width / 2;
      const top = Math.round((viewport.height - cardHeight) / 2);
      const x = left + (card.width - width * scale) / 2 - bounds.left - element.offsetLeft;
      const y = top + (cardHeight - height * scale) / 2 - bounds.top - element.offsetTop + (liftRef.current.get(card.win.id) ?? 0);
      element.style.transformOrigin = '0 0';
      element.style.overflow = 'hidden';
      element.style.borderRadius = `${Math.round(20 / Math.max(scale, 0.01))}px`;
      element.style.transition = animate && !reduceMotion()
        ? `transform ${duration}ms ${EASE}, border-radius ${duration}ms ${EASE}, opacity ${duration}ms`
        : 'none';
      element.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      element.style.opacity = String(Math.max(0, 1 + (liftRef.current.get(card.win.id) ?? 0) / (cardHeight * 1.4)));
      start += card.slot;
    }
    const live = new Set(cards.map((card) => card.win.id));
    for (const id of [...savedRef.current.keys()]) if (!live.has(id)) restoreOne(id);
  }, [workspaceRef, cards, cardHeight, padStart, viewport.height, restoreOne]);

  const centerIndex = (index: number) => {
    const strip = stripRef.current;
    if (!strip || !cards.length) return;
    let before = 0;
    for (let i = 0; i < index; i += 1) before += cards[i]!.slot;
    const card = cards[index]!;
    const target = Math.max(0, padStart + before + card.slot / 2 - viewport.width / 2);
    strip.scrollTo({ left: target, behavior: reduceMotion() ? 'auto' : 'smooth' });
    setSelectedId(card.win.id);
  };

  useLayoutEffect(() => {
    const id = cards.some((card) => card.win.id === selectedRef.current) ? selectedRef.current : cards.at(-1)?.win.id ?? null;
    if (id !== selectedRef.current) {
      selectedRef.current = id;
      setSelectedId(id);
    }
    const index = Math.max(0, cards.findIndex((card) => card.win.id === id));
    const strip = stripRef.current;
    if (strip && cards.length) {
      let before = 0;
      for (let i = 0; i < index; i += 1) before += cards[i]!.slot;
      const card = cards[index]!;
      strip.scrollLeft = Math.max(0, padStart + before + card.slot / 2 - viewport.width / 2);
    }
    layout(!savedRef.current.size);
  }, [cards, layout, padStart, viewport.width]);

  useEffect(() => {
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => () => restoreAll(), [restoreAll]);

  useEffect(() => {
    if (session && session.windowSwitcherOpen && !windows.length) {
      restoreTriggerRef.current = false;
      session.setWindowSwitcherOpen(false);
    }
  }, [session, windows.length]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !rootRef.current?.contains(event.target as Node)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        goBackRef.current();
      }
    };
    rootRef.current?.focus({ preventScroll: true });
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      if (restoreTriggerRef.current && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const pick = (id: string) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    restoreTriggerRef.current = id === fromRef.current;
    const element = elementFor(id);
    if (!element || reduceMotion()) {
      restoreAll();
      session?.focus(id);
      window.requestAnimationFrame(() => elementFor(id)?.focus({ preventScroll: true }));
      return;
    }
    for (const card of cards) {
      if (card.win.id === id) continue;
      const other = elementFor(card.win.id);
      if (other) {
        other.style.transition = `opacity ${DURATION / 2}ms`;
        other.style.opacity = '0';
      }
    }
    element.style.transition = `transform ${DURATION}ms ${EASE}, border-radius ${DURATION}ms ${EASE}`;
    element.style.transform = 'none';
    element.style.borderRadius = '0px';
    element.style.zIndex = '1000';
    window.setTimeout(() => {
      restoreAll();
      session?.focus(id);
      window.requestAnimationFrame(() => elementFor(id)?.focus({ preventScroll: true }));
    }, DURATION);
  };

  const goHome = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    restoreTriggerRef.current = false;
    for (const card of cards) {
      const element = elementFor(card.win.id);
      if (element) {
        element.style.transition = `opacity ${DURATION / 2}ms`;
        element.style.opacity = '0';
      }
    }
    window.setTimeout(() => {
      restoreAll();
      session?.minimizeAll();
    }, reduceMotion() ? 0 : DURATION / 2);
  };

  const goBack = () => {
    const previous = fromRef.current;
    if (previous && windows.some((win) => win.id === previous)) pick(previous);
    else goHome();
  };
  goBackRef.current = goBack;

  const closeWindow = (id: string) => {
    if (leavingRef.current) return;
    if (windows.length <= 1) restoreTriggerRef.current = false;
    const element = elementFor(id);
    const close = () => {
      const win = session?.containers.find((item) => item.id === id);
      if (win?.route === 'sudo_auth') cancelSudoRequests();
      session?.close(id, false);
    };
    if (!element || reduceMotion()) {
      close();
      return;
    }
    liftRef.current.set(id, -viewport.height);
    layout(true, CLOSE_DURATION);
    const label = labelFor(id);
    if (label) {
      label.style.transition = `transform ${CLOSE_DURATION}ms ${EASE}, opacity ${CLOSE_DURATION}ms ${EASE}`;
      label.style.transform = `translateY(${-viewport.height}px)`;
      label.style.opacity = '0';
    }
    window.setTimeout(close, CLOSE_DURATION);
  };

  const onPointerDown = (id: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { id, x: event.clientX, y: event.clientY, at: performance.now(), axis: null };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.axis && Math.hypot(dx, dy) > 8) {
      drag.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
      if (drag.axis === 'y') {
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture may not be available. */ }
      }
    }
    if (drag.axis === 'y') {
      liftRef.current.set(drag.id, dy < 0 ? dy : dy * 0.2);
      layout(false);
    }
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    const dy = event.clientY - drag.y;
    const elapsed = performance.now() - drag.at;
    if (!drag.axis) {
      if (Math.hypot(event.clientX - drag.x, dy) < 10) pick(drag.id);
      return;
    }
    if (drag.axis !== 'y') return;
    if (-dy > cardHeight * 0.3 || -dy / Math.max(1, elapsed) > 0.6) closeWindow(drag.id);
    else {
      liftRef.current.delete(drag.id);
      layout(true);
    }
  };
  const onPointerCancel = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag) {
      liftRef.current.delete(drag.id);
      layout(true);
    }
  };

  const onScroll = () => {
    const strip = stripRef.current;
    if (!strip) return;
    layout(false);
    const center = strip.scrollLeft + viewport.width / 2 - padStart;
    let before = 0;
    let nearest = cards[0]?.win.id ?? null;
    let distance = Infinity;
    for (const card of cards) {
      const current = before + card.slot / 2;
      if (Math.abs(current - center) < distance) {
        nearest = card.win.id;
        distance = Math.abs(current - center);
      }
      before += card.slot;
    }
    setSelectedId(nearest);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((event.key === 'Enter' || event.key === ' ') && (event.target as Element).closest('.desk-window-switcher__close-card, .desk-window-switcher__hit')) return;
    const index = cards.findIndex((card) => card.win.id === selectedId);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); goBack(); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); centerIndex(Math.max(0, index - 1)); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); centerIndex(Math.min(cards.length - 1, index + 1)); return; }
    if (event.key === 'Home') { event.preventDefault(); centerIndex(0); return; }
    if (event.key === 'End') { event.preventDefault(); centerIndex(cards.length - 1); return; }
    if (event.key === 'Enter' || event.key === ' ') { if (selectedId) { event.preventDefault(); pick(selectedId); } return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { if (selectedId) { event.preventDefault(); closeWindow(selectedId); } }
  };

  if (!session) return null;

  return (
    <>
      <div className="desk-window-switcher__backdrop" aria-hidden="true" />
      <div
        ref={rootRef}
        className="desk-window-switcher"
        role="dialog"
        aria-modal="true"
        aria-label={i18n('All Windows')}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onClick={(event) => {
          if (!(event.target as Element).closest('.desk-window-switcher__slot')) goHome();
        }}
      >
        <div
          ref={stripRef}
          className="desk-window-switcher__strip"
          role="listbox"
          aria-label={i18n('Windows')}
          aria-orientation="horizontal"
          onScroll={onScroll}
          style={{ '--desk-sw-pad-start': `${padStart}px`, '--desk-sw-pad-end': `${padEnd}px` } as CSSProperties}
        >
          {cards.map((card) => (
            <div
              key={card.win.id}
              className="desk-window-switcher__slot"
              role="option"
              aria-selected={card.win.id === selectedId}
              data-selected={card.win.id === selectedId || undefined}
              style={{
                '--desk-sw-slot': `${card.slot}px`,
                '--desk-sw-width': `${card.width}px`,
                '--desk-sw-height': `${cardHeight}px`,
                '--desk-sw-top': `${Math.round((viewport.height - cardHeight) / 2)}px`,
              } as CSSProperties}
            >
              <div id={`desk-window-label-${card.win.id}`} className="desk-window-switcher__label" onClick={() => pick(card.win.id)}>
                <span className="desk-window-switcher__name">{card.win.title}</span>
                {card.win.minimized ? <small>{i18n('Minimized')}</small> : null}
                <button
                  type="button"
                  className="desk-window-switcher__close-card"
                  aria-label={`${i18n('Close')} ${card.win.title}`}
                  onClick={(event) => { event.stopPropagation(); closeWindow(card.win.id); }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
              <button
                type="button"
                className="desk-window-switcher__hit"
                aria-label={`${i18n('Show')} ${card.win.title}`}
                onPointerDown={onPointerDown(card.win.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onClick={(event) => { if (event.detail === 0) pick(card.win.id); }}
              />
            </div>
          ))}
          {!cards.length ? <p className="desk-window-switcher__empty">{i18n('No open windows')}</p> : null}
        </div>
      </div>
    </>
  );
}
