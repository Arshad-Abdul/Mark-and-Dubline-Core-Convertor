import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type HoverTipSide = 'top' | 'bottom' | 'left' | 'right';

interface HoverTipProps {
  /** Short plain-English title shown in bold at top of tooltip (optional) */
  heading?: string;
  /** Main plain-English explanation of what this option does */
  text: string;
  /** Optional bulleted list of exact actions/details (e.g. Task Preset steps) */
  steps?: string[];
  /** Preferred side to display tooltip; flips automatically if near screen edge */
  side?: HoverTipSide;
  /** Delay in ms before showing on mouse hover (default 140ms) */
  delayMs?: number;
  /** Wrapper element className (e.g. 'block w-full' or 'inline-flex') */
  className?: string;
  /** Render block wrapper instead of inline-flex */
  block?: boolean;
  /** Disable tooltip rendering */
  disabled?: boolean;
  children: ReactNode;
}

const GAP = 8;
const VIEWPORT_PAD = 10;

export default function HoverTip({
  heading,
  text,
  steps,
  side = 'top',
  delayMs = 140,
  className,
  block = false,
  disabled = false,
  children,
}: HoverTipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const tipId = useId();

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const show = useCallback(() => {
    if (disabled) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, delayMs);
  }, [clearTimer, delayMs, disabled]);

  const showOnMouse = useCallback(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      // Skip synthetic mouseenter triggered by taps on touch-only phones/tablets
      if (window.matchMedia('(hover: none)').matches) return;
    }
    show();
  }, [show]);

  const showOnKeyboardFocus = useCallback(
    (e: React.FocusEvent<HTMLDivElement>) => {
      // Show on keyboard Tab focus, skip touch/mouse click focus
      const target = e.target as HTMLElement | null;
      if (target && typeof target.matches === 'function') {
        try {
          if (!target.matches(':focus-visible')) return;
        } catch {
          // Fallback for browsers without :focus-visible
        }
      }
      show();
    },
    [show],
  );

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setCoords(null);
  }, [clearTimer]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  useEffect(() => {
    if (!open) return;

    const position = () => {
      const trigger = triggerRef.current;
      const tip = tipRef.current;
      if (!trigger || !tip) return;

      const rect = trigger.getBoundingClientRect();
      const tipRect = tip.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const fits = (s: HoverTipSide): boolean => {
        if (s === 'left') return rect.left - GAP - tipRect.width >= VIEWPORT_PAD;
        if (s === 'right') return rect.right + GAP + tipRect.width <= vw - VIEWPORT_PAD;
        if (s === 'top') return rect.top - GAP - tipRect.height >= VIEWPORT_PAD;
        return rect.bottom + GAP + tipRect.height <= vh - VIEWPORT_PAD;
      };

      const order: HoverTipSide[] =
        side === 'left'
          ? ['left', 'top', 'bottom', 'right']
          : side === 'right'
            ? ['right', 'top', 'bottom', 'left']
            : side === 'bottom'
              ? ['bottom', 'top', 'left', 'right']
              : ['top', 'bottom', 'left', 'right'];

      const chosen = order.find(fits) ?? side;

      let top: number;
      let left: number;

      if (chosen === 'left') {
        left = rect.left - GAP - tipRect.width;
        top = rect.top + rect.height / 2 - tipRect.height / 2;
      } else if (chosen === 'right') {
        left = rect.right + GAP;
        top = rect.top + rect.height / 2 - tipRect.height / 2;
      } else if (chosen === 'bottom') {
        left = rect.left + rect.width / 2 - tipRect.width / 2;
        top = rect.bottom + GAP;
      } else {
        left = rect.left + rect.width / 2 - tipRect.width / 2;
        top = rect.top - GAP - tipRect.height;
      }

      // Clamp inside viewport so nothing is ever clipped off-screen
      left = Math.max(VIEWPORT_PAD, Math.min(vw - tipRect.width - VIEWPORT_PAD, left));
      top = Math.max(VIEWPORT_PAD, Math.min(vh - tipRect.height - VIEWPORT_PAD, top));

      setCoords({ top, left });
    };

    // Position on next animation frame after portal mounts
    const raf = window.requestAnimationFrame(position);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, side, hide]);

  const wrapperCls = className ?? (block ? 'block w-full' : 'inline-flex');

  return (
    <div
      ref={triggerRef}
      className={wrapperCls}
      onMouseEnter={showOnMouse}
      onMouseLeave={hide}
      onFocusCapture={showOnKeyboardFocus}
      onBlurCapture={hide}
      onMouseDown={hide}
      onTouchStart={hide}
      aria-describedby={open ? tipId : undefined}
    >
      {children}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            id={tipId}
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords ? `${coords.top}px` : '-9999px',
              left: coords ? `${coords.left}px` : '-9999px',
              visibility: coords ? 'visible' : 'hidden',
              zIndex: 9999,
            }}
            className="pointer-events-none max-w-[280px] rounded border border-[#323A46] bg-[#1A2029] text-zinc-100 px-2.5 py-2 shadow-lg text-[11px] leading-snug font-sans font-normal text-left whitespace-normal"
          >
            {heading && (
              <div className="font-semibold text-white mb-0.5 text-[11px] leading-tight">
                {heading}
              </div>
            )}
            <div className="text-zinc-200">{text}</div>
            {steps && steps.length > 0 && (
              <ul className="mt-1.5 pt-1.5 border-t border-white/10 space-y-0.5 text-[11px] text-zinc-300 list-disc pl-3.5">
                {steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
