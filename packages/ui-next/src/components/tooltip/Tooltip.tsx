import "../../share/styles";
import "./tooltip.css";

import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type FocusEvent,
} from "react";

export type TooltipPlacement = "above" | "below" | "start" | "end";
export type TooltipAlignment = "start" | "center" | "end";

export interface TooltipProps {
  /** The element or text that opens the tooltip. */
  children: ReactNode;
  /** Short, non-interactive information about the trigger. */
  content: ReactNode;
  /** Side of the trigger on which the tooltip appears. */
  placement?: TooltipPlacement;
  /** Alignment along the trigger. */
  alignment?: TooltipAlignment;
  /** Hover delay in milliseconds. */
  delay?: number;
  /** Delay before hiding after leaving the trigger. */
  hideDelay?: number;
  /** Whether hover and focus can open the tooltip. */
  isEnabled?: boolean;
  /** Controlled visibility. */
  isOpen?: boolean;
  /** Initial visibility when uncontrolled. */
  isDefaultOpen?: boolean;
  /** Called when the tooltip requests a visibility change. */
  onOpenChange?: (open: boolean) => void;
  /** Underline text-only triggers on hover and keyboard focus. */
  hasHoverIndication?: "auto" | boolean;
}

interface Position {
  left: number;
  top: number;
}

const GAP = 8;
const VIEWPORT_PADDING = 8;
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function mergeIds(...values: Array<string | undefined>): string | undefined {
  const ids = new Set(values.flatMap((value) => value?.split(/\s+/).filter(Boolean) ?? []));
  return ids.size ? [...ids].join(" ") : undefined;
}

function isTextOnly(children: ReactNode): boolean {
  return typeof children === "string" || typeof children === "number";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function getPosition(
  anchor: HTMLElement,
  surface: HTMLElement,
  placement: TooltipPlacement,
  alignment: TooltipAlignment,
): Position {
  const anchorRect = anchor.getBoundingClientRect();
  const surfaceRect = surface.getBoundingClientRect();
  const rtl = getComputedStyle(anchor).direction === "rtl";
  const startIsLeft = !rtl;
  let left = anchorRect.left + (anchorRect.width - surfaceRect.width) / 2;
  let top = anchorRect.top - surfaceRect.height - GAP;

  if (placement === "below") top = anchorRect.bottom + GAP;
  if (placement === "start") {
    left = startIsLeft ? anchorRect.left - surfaceRect.width - GAP : anchorRect.right + GAP;
    top = anchorRect.top + (anchorRect.height - surfaceRect.height) / 2;
  }
  if (placement === "end") {
    left = startIsLeft ? anchorRect.right + GAP : anchorRect.left - surfaceRect.width - GAP;
    top = anchorRect.top + (anchorRect.height - surfaceRect.height) / 2;
  }

  if (placement === "above" || placement === "below") {
    if (alignment === "start") left = rtl ? anchorRect.right - surfaceRect.width : anchorRect.left;
    if (alignment === "end") left = rtl ? anchorRect.left : anchorRect.right - surfaceRect.width;
  } else {
    if (alignment === "start") top = anchorRect.top;
    if (alignment === "end") top = anchorRect.bottom - surfaceRect.height;
  }

  return {
    left: clamp(left, VIEWPORT_PADDING, window.innerWidth - surfaceRect.width - VIEWPORT_PADDING),
    top: clamp(top, VIEWPORT_PADDING, window.innerHeight - surfaceRect.height - VIEWPORT_PADDING),
  };
}

export function Tooltip({
  children,
  content,
  placement = "above",
  alignment = "center",
  delay = 200,
  hideDelay = 100,
  isEnabled = true,
  isOpen,
  isDefaultOpen = false,
  onOpenChange,
  hasHoverIndication = "auto",
}: TooltipProps) {
  const generatedId = useId();
  const descriptionId = `lg-tooltip-description-${generatedId}`;
  const surfaceId = `lg-tooltip-surface-${generatedId}`;
  const wrapperRef = useRef<HTMLElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const timers = useRef<{ show?: ReturnType<typeof setTimeout>; hide?: ReturnType<typeof setTimeout> }>({});
  const pinned = useRef(false);
  const controlled = isOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(isDefaultOpen);
  const open = controlled ? isOpen : uncontrolledOpen;
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<Position>({ left: 0, top: 0 });
  const textOnly = isTextOnly(children);
  const showHoverIndication = hasHoverIndication === true || (hasHoverIndication === "auto" && textOnly);
  const contentText = typeof content === "string" || typeof content === "number" ? String(content) : null;

  const clearTimers = useCallback(() => {
    if (timers.current.show) clearTimeout(timers.current.show);
    if (timers.current.hide) clearTimeout(timers.current.hide);
    timers.current = {};
  }, []);

  const requestOpen = useCallback(() => {
    clearTimers();
    if (!isEnabled || open) return;
    if (!controlled) setUncontrolledOpen(true);
    onOpenChange?.(true);
  }, [clearTimers, controlled, isEnabled, onOpenChange, open]);

  const requestClose = useCallback(() => {
    clearTimers();
    pinned.current = false;
    if (!open) return;
    if (!controlled) setUncontrolledOpen(false);
    onOpenChange?.(false);
  }, [clearTimers, controlled, onOpenChange, open]);

  const togglePinned = useCallback(() => {
    clearTimers();
    if (!isEnabled) return;
    if (pinned.current) {
      requestClose();
      return;
    }
    pinned.current = true;
    requestOpen();
  }, [clearTimers, isEnabled, requestClose, requestOpen]);

  const scheduleOpen = useCallback(() => {
    clearTimers();
    if (!isEnabled || open) return;
    timers.current.show = setTimeout(requestOpen, Math.max(0, delay));
  }, [clearTimers, delay, isEnabled, open, requestOpen]);

  const scheduleClose = useCallback(() => {
    if (pinned.current) return;
    if (timers.current.show) clearTimeout(timers.current.show);
    timers.current.show = undefined;
    if (timers.current.hide) clearTimeout(timers.current.hide);
    timers.current.hide = setTimeout(requestClose, Math.max(0, hideDelay));
  }, [hideDelay, requestClose]);

  const anchor = useCallback((): HTMLElement | null => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return null;
    const child = wrapper.firstElementChild;
    return child instanceof HTMLElement ? child : wrapper;
  }, []);

  useIsomorphicLayoutEffect(() => {
    const trigger = anchor();
    const describedById = contentText == null
      ? open ? surfaceId : undefined
      : descriptionId;
    if (!trigger || !describedById) return;
    const existing = trigger.getAttribute("aria-describedby") ?? undefined;
    trigger.setAttribute("aria-describedby", mergeIds(existing, describedById) ?? describedById);
    return () => {
      const remaining = existing?.split(/\s+/).filter((id) => id !== describedById);
      if (remaining?.length) trigger.setAttribute("aria-describedby", remaining.join(" "));
      else trigger.removeAttribute("aria-describedby");
    };
  }, [anchor, children, contentText, descriptionId, open, surfaceId]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !isEnabled) {
      setHost(null);
      return;
    }
    const trigger = anchor();
    if (!trigger) return;
    setHost(trigger.closest("dialog") ?? document.body);
  }, [anchor, isEnabled, open]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !host) return;
    const trigger = anchor();
    const surface = surfaceRef.current;
    if (!trigger || !surface) return;
    const update = () => setPosition(getPosition(trigger, surface, placement, alignment));
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(trigger);
    observer?.observe(surface);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      observer?.disconnect();
    };
  }, [alignment, anchor, host, open, placement]);

  useEffect(() => {
    if (isEnabled) return;
    clearTimers();
    pinned.current = false;
    if (!controlled) setUncontrolledOpen(false);
  }, [clearTimers, controlled, isEnabled]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, requestClose]);

  useEffect(() => clearTimers, [clearTimers]);

  const onBlurCapture = (event: FocusEvent<HTMLElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    pinned.current = false;
    scheduleClose();
  };

  const wrapperClass = [
    "lg-tooltip-anchor",
    showHoverIndication && "lg-tooltip-anchor-indicated",
  ].filter(Boolean).join(" ");
  const Wrapper = textOnly ? "span" : "div";
  const surfaceStyle: CSSProperties = { left: position.left, top: position.top };

  return (
    <>
      <Wrapper
        ref={(node) => { wrapperRef.current = node; }}
        className={wrapperClass}
        data-text-only={textOnly ? "" : undefined}
        tabIndex={textOnly ? 0 : undefined}
        onPointerEnter={(event) => event.pointerType !== "touch" && scheduleOpen()}
        onPointerLeave={scheduleClose}
        onClick={togglePinned}
        onFocusCapture={requestOpen}
        onBlurCapture={onBlurCapture}
        onKeyDown={(event) => event.key === "Escape" && requestClose()}
      >
        {children}
      </Wrapper>
      {contentText != null && <span id={descriptionId} className="lg-tooltip-description">{contentText}</span>}
      {open && host && createPortal(
        <div
          ref={surfaceRef}
          id={surfaceId}
          role="tooltip"
          className="lg-tooltip"
          data-placement={placement}
          style={surfaceStyle}
          onPointerEnter={clearTimers}
          onPointerLeave={scheduleClose}
        >
          <div className="lg-tooltip-surface">{content}</div>
        </div>,
        host,
      )}
    </>
  );
}
