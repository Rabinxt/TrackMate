/**
 * Accessible modal base (dialogs, confirm, side sheets). Rendered in a portal with role="dialog"
 * and aria-modal; focus moves inside on open, Tab stays inside, and focus returns to the opener on
 * close. Escape and a backdrop click close it. No dependency (the design system is ours; Phase 6).
 */
import { X } from 'lucide-react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  side,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Side sheet instead of a centred dialog. */
  side?: 'left' | 'right';
  className?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const { panel: spring } = useMotionPresets();
  const titleId = useId();
  const descId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Before paint, so focus is inside the dialog as soon as it is visible.
  useLayoutEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const el = panel.current;
    const first =
      el?.querySelector<HTMLElement>('[data-autofocus]') ??
      el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [open]);

  // Fallback for when focus has left the dialog (e.g. the focused element re-rendered away):
  // Escape still closes and Tab brings focus back inside. Events from inside are handled below.
  useEffect(() => {
    if (!open) return;
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      const el = panel.current;
      if (!el || el.contains(document.activeElement)) return;
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'Tab') {
        e.preventDefault();
        (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
      }
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [open]);

  // A React handler (not a listener added in an effect), so Escape works from the first frame.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCloseRef.current();
      return;
    }
    const el = panel.current;
    if (e.key !== 'Tab' || !el) return;
    const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) return;
    const [a, z] = [items[0]!, items.at(-1)!];
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <Layer key="modal" side={side} onKeyDown={onKeyDown} onClose={onClose}>
          <motion.div
            {...panelMotion(side)}
            transition={spring}
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            tabIndex={-1}
            className={cn(
              'flex flex-col bg-card text-card-foreground shadow-xl outline-none',
              side
                ? cn(
                    'absolute inset-y-0 w-full max-w-md',
                    side === 'right' ? 'right-0 border-l-2' : 'left-0 max-w-72 border-r-2',
                  )
                : 'relative max-h-[90dvh] w-full max-w-md rounded-lg border-2 border-foreground',
              className,
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b px-4 py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="text-lg font-bold">
                  {title}
                </h2>
                {description && (
                  <p id={descId} className="text-sm text-muted-foreground">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
          </motion.div>
        </Layer>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Dialogs rise slightly into place; side sheets slide in from their edge. */
function panelMotion(side: 'left' | 'right' | undefined) {
  if (side) {
    const off = side === 'right' ? '100%' : '-100%';
    return { initial: { x: off }, animate: { x: 0 }, exit: { x: off } };
  }
  return {
    initial: { opacity: 0, y: 12, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: 8, scale: 0.98 },
  };
}

/**
 * Backdrop and positioning. While the dialog animates out it ignores the pointer, so closing
 * never blocks the page underneath.
 */
function Layer({
  side,
  onKeyDown,
  onClose,
  children,
}: {
  side: 'left' | 'right' | undefined;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const { panel, fade } = useMotionPresets();
  return (
    <motion.div
      className={cn('fixed inset-0 z-50', !side && 'grid place-items-center p-4')}
      style={{ pointerEvents: present ? 'auto' : 'none' }}
      // Leaving: out of the tab order and the accessibility tree straight away.
      inert={!present}
      onKeyDown={onKeyDown}
      transition={panel}
    >
      <motion.div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={fade}
      />
      {children}
    </motion.div>
  );
}
