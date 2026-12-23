/**
 * App-wide feedback: toasts (`useToast`) and confirmation dialogs (`useConfirm`, a promise-based
 * replacement for window.confirm). Both are provided once by <FeedbackProvider>.
 */
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useMotionPresets } from '@/lib/motion';
import { ApiError } from '@/services/api/client';
import { Button } from './button';
import { Modal } from './modal';

type ToastVariant = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  title: string;
  description?: string | undefined;
  variant: ToastVariant;
}
interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  destructive?: boolean;
}

interface FeedbackApi {
  toast: (t: { title: string; description?: string; variant?: ToastVariant }) => void;
  confirm: (o: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);
const TOAST_MS = 4500;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<
    (ConfirmOptions & { resolve: (v: boolean) => void }) | null
  >(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback<FeedbackApi['toast']>(
    ({ title, description, variant = 'success' }) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-3), { id, title, description, variant }]);
      window.setTimeout(() => dismiss(id), TOAST_MS);
    },
    [dismiss],
  );
  const confirm = useCallback<FeedbackApi['confirm']>(
    (o) => new Promise<boolean>((resolve) => setPending({ ...o, resolve })),
    [],
  );
  const close = (v: boolean) => {
    pending?.resolve(v);
    setPending(null);
  };
  const api = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  const { panel, layout } = useMotionPresets();

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <Modal
        open={!!pending}
        onClose={() => close(false)}
        title={pending?.title ?? ''}
        description={pending?.description}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            data-autofocus
            variant={pending?.destructive ? 'destructive' : 'default'}
            onClick={() => close(true)}
          >
            {pending?.confirmLabel ?? 'Confirm'}
          </Button>
        </div>
      </Modal>
      {createPortal(
        <div
          aria-live="polite"
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end"
        >
          <AnimatePresence initial={false}>
            {toasts.map((t) => (
              // Toasts rise in, slide out sideways, and the stack closes up (layout animation).
              <motion.div
                key={t.id}
                layout="position"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0, x: 0 }}
                exit={{ opacity: 0, x: 32 }}
                transition={{ default: panel, layout }}
                className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border-2 border-foreground bg-card p-4 text-sm shadow-lg"
              >
                {t.variant === 'success' ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : t.variant === 'error' ? (
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                ) : (
                  <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{t.title}</p>
                  {t.description && <p className="text-muted-foreground">{t.description}</p>}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => dismiss(t.id)}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>,
        document.body,
      )}
    </FeedbackContext.Provider>
  );
}

function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('FeedbackProvider is missing');
  return ctx;
}
export const useToast = () => useFeedback().toast;

/**
 * Toasts the outcome of a mutation promise (`mutateAsync`). Unlike per-call `onSuccess`, this
 * still fires when the component that started it has unmounted (e.g. a completed task leaving a
 * filtered list). Failures become error toasts, never silently dropped.
 */
export function useNotify() {
  const toast = useToast();
  return useCallback(
    <T,>(promise: Promise<T>, success: string | null, description?: string) => {
      promise.then(
        () => success && toast({ title: success, description }),
        (err: unknown) =>
          toast({
            title: 'That did not work',
            description:
              err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
            variant: 'error',
          }),
      );
      return promise;
    },
    [toast],
  );
}
export const useConfirm = () => useFeedback().confirm;
