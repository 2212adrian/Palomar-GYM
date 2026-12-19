import React, { useEffect, useState } from 'react';
import { ToastContainer, toast, type ToastOptions, type Id } from 'react-toastify';
import { Undo2 } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info' | 'warn' | 'warning' | 'default';

interface ActiveToastMeta {
  id: Id;
  count: number;
  kind: ToastKind;
  message: string;
}

const activeByKey = new Map<string, ActiveToastMeta>();
const idToKey = new Map<Id, string>();
let isInterceptorInstalled = false;

/**
 * Calculates readable toast duration using the 4s + 1s per 10 words rule.
 * Minimum 4000ms, capped at 12000ms so unusually long messages still clear naturally.
 */
export function calculateToastDuration(message: string): number {
  const words = message.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 4000;
  return Math.min(12000, Math.max(4000, 4000 + Math.ceil(words / 10) * 1000));
}

function renderMessageWithCount(message: string, count: number): React.ReactNode {
  if (count <= 1) return message;
  return (
    <span className="flex items-center justify-between gap-2.5 w-full min-w-0">
      <span className="min-w-0 break-words leading-snug">{message}</span>
      <span
        className="shrink-0 inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-full text-[10px] font-mono font-extrabold bg-slate-200 dark:bg-white/15 text-slate-800 dark:text-white tabular-nums"
        aria-label={`Repeated ${count} times`}
      >
        ×{count}
      </span>
    </span>
  );
}

/**
 * Wraps react-toastify string calls globally so every toast across the app:
 * 1. Stays visible for at least 4s + 1s per 10 words.
 * 2. Deduplicates identical active messages into a single toast with a ×N counter.
 * 3. Uses polite status announcements without stealing focus.
 */
export function installSmartToastInterceptor(): void {
  if (isInterceptorInstalled) return;
  isInterceptorInstalled = true;

  toast.onChange((item) => {
    if (item.status === 'removed') {
      const key = idToKey.get(item.id);
      if (key) {
        activeByKey.delete(key);
        idToKey.delete(item.id);
      }
    }
  });

  const methods: Array<Exclude<ToastKind, 'default'>> = [
    'success',
    'error',
    'info',
    'warn',
    'warning',
  ];

  const originalMap: Record<string, (...args: any[]) => Id> = {};

  for (const method of methods) {
    const orig = (toast as any)[method];
    if (typeof orig !== 'function') continue;
    originalMap[method] = orig.bind(toast);

    (toast as any)[method] = (content: any, options?: ToastOptions): Id => {
      const baseFn = originalMap[method];
      const normalizedKind: ToastKind = method === 'warning' ? 'warn' : method;

      if (typeof content !== 'string') {
        const mergedOptions: ToastOptions = {
          role: 'status',
          pauseOnHover: true,
          pauseOnFocusLoss: true,
          ...options,
        };
        return baseFn(content, mergedOptions);
      }

      const trimmed = content.trim();
      const computedDuration = calculateToastDuration(trimmed);
      const userAutoClose = options?.autoClose;
      const finalAutoClose =
        userAutoClose === false
          ? false
          : typeof userAutoClose === 'number'
            ? Math.max(userAutoClose, computedDuration)
            : computedDuration;

      const dedupeKey = `${normalizedKind}::${trimmed.toLowerCase()}`;
      const existing = activeByKey.get(dedupeKey);

      if (existing && toast.isActive(existing.id)) {
        const nextCount = existing.count + 1;
        existing.count = nextCount;
        activeByKey.set(dedupeKey, existing);

        toast.update(existing.id, {
          render: renderMessageWithCount(trimmed, nextCount),
          autoClose: finalAutoClose,
          role: 'status',
        });
        return existing.id;
      }

      const id = baseFn(trimmed, {
        ...options,
        autoClose: finalAutoClose,
        role: 'status',
        pauseOnHover: true,
        pauseOnFocusLoss: true,
      });

      activeByKey.set(dedupeKey, {
        id,
        count: 1,
        kind: normalizedKind,
        message: trimmed,
      });
      idToKey.set(id, dedupeKey);

      return id;
    };
  }
}

export interface UndoToastOptions {
  message: string;
  onUndo: () => void | Promise<void>;
  undoLabel?: string;
  undoneMessage?: string;
  duration?: number;
  toastId?: string;
}

/**
 * Displays a reversible-action toast with an inline Undo button (5–8s window).
 */
export function showUndoToast({
  message,
  onUndo,
  undoLabel = 'Undo',
  undoneMessage = 'Action undone',
  duration = 6500,
  toastId,
}: UndoToastOptions): Id {
  const safeDuration = Math.min(8000, Math.max(5000, duration));
  const id = toast.info(
    ({ closeToast }) => (
      <div className="flex items-center justify-between gap-3 w-full min-w-0">
        <span className="min-w-0 break-words leading-snug text-xs font-semibold">
          {message}
        </span>
        <button
          type="button"
          onClick={async (e) => {
            e.stopPropagation();
            try {
              await onUndo();
              if (id !== undefined) {
                toast.update(id, {
                  render: undoneMessage,
                  type: 'success',
                  autoClose: 4000,
                  closeOnClick: true,
                });
              }
            } catch {
              closeToast?.();
            }
          }}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-(--color-primary) hover:bg-(--color-primary-hover) text-white text-[11px] font-bold transition-colors cursor-pointer active:scale-95"
        >
          <Undo2 className="w-3 h-3" />
          <span>{undoLabel}</span>
        </button>
      </div>
    ),
    {
      toastId,
      autoClose: safeDuration,
      closeOnClick: false,
      role: 'status',
      pauseOnHover: true,
      pauseOnFocusLoss: true,
    }
  );
  return id;
}

/**
 * Global toast host implementing:
 * - Bottom-center on mobile, bottom-right on desktop
 * - Max 3 stacked toasts (newest on top, older tucked behind)
 * - Pause on hover & pause when browser tab is hidden (visibilityState === 'hidden')
 * - Accessible role="status" / aria-live="polite" without stealing focus
 */
export const SmartToastHost: React.FC = () => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [activeCount, setActiveCount] = useState<number>(0);

  useEffect(() => {
    installSmartToastInterceptor();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setIsMobile(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Pause timers while the tab/page is hidden so toasts never expire unread
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        toast.pause();
      } else {
        toast.play();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Keep lightweight active count for the subtle stack count badge
  useEffect(() => {
    const activeIds = new Set<Id>();
    const unsubscribe = toast.onChange((item) => {
      if (item.status === 'added') activeIds.add(item.id);
      if (item.status === 'removed') activeIds.delete(item.id);
      setActiveCount(activeIds.size);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Ensure screen readers announce politely without stealing focus
  useEffect(() => {
    const applyLiveAttr = () => {
      document.querySelectorAll('.Toastify__toast-container').forEach((el) => {
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'false');
        el.setAttribute('role', 'status');
      });
    };
    applyLiveAttr();
    const timer = setTimeout(applyLiveAttr, 150);
    return () => clearTimeout(timer);
  }, [isMobile, activeCount]);

  return (
    <div className="smart-toast-host" data-active-count={activeCount}>
      <ToastContainer
        stacked
        limit={3}
        position={isMobile ? 'bottom-center' : 'bottom-right'}
        autoClose={5000}
        hideProgressBar={false}
        newestOnTop={true}
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        role="status"
        theme="dark"
      />
      {activeCount > 1 && (
        <div
          aria-hidden="true"
          className={`fixed z-[100001] pointer-events-none select-none inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-teal-500 text-slate-950 font-mono text-[10px] font-black shadow-lg border-2 border-white dark:border-[#0c0e12] tabular-nums transition-opacity duration-200 ${
            isMobile
              ? 'right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px)+3.25rem)]'
              : 'right-2 bottom-[4.75rem]'
          }`}
        >
          {activeCount > 3 ? `${activeCount}` : activeCount}
        </div>
      )}
    </div>
  );
};
