// src/components/ui/UndoToast.tsx
import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  RotateCcw,
  Trash2,
  X,
  ShoppingBag,
  Users,
  Clock,
  CreditCard,
  Pause,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { calculateToastDuration } from '../../lib/smartToast';

export interface UndoItemDetail {
  name: string;
  qty?: number;
  price?: number;
}

export interface UndoItem {
  id: string;
  title: string;
  type?: 'sale' | 'logbook' | 'general';
  customerName?: string;
  customerType?: string;
  categoryOrPlan?: string;
  paymentMethod?: string;
  amount?: number;
  items?: UndoItemDetail[];
  timestamp?: string;
  referenceNumber?: string;
  extraInfo?: string;
}

/**
 * Smart RBAC rule for undo-delete toasts:
 * - If the module has NO Recycle Bin (e.g., Incident Reports), ALWAYS show UndoToast.
 * - If the module HAS a Recycle Bin and the current user CAN access it (e.g., Admin),
 *   hide UndoToast because deletions are already recoverable from the Recycle Bin.
 * - If the user CANNOT access the Recycle Bin (e.g., Staff), show UndoToast.
 */
export function shouldShowUndoToast(options: {
  hasRecycleBin?: boolean;
  canAccessRecycleBin?: boolean;
}): boolean {
  const { hasRecycleBin = false, canAccessRecycleBin = false } = options;
  if (!hasRecycleBin) return true;
  return !canAccessRecycleBin;
}

export interface UndoToastProps {
  isOpen?: boolean;
  items: UndoItem[];
  duration?: number; // minimum duration in seconds (default: 6)
  hasRecycleBin?: boolean;
  canAccessRecycleBin?: boolean;
  onUndoItem: (id: string) => void;
  onConfirmItem: (id: string) => void;
  onUndoAll: () => void;
  onConfirmAll: () => void;
}

export const UndoToast: React.FC<UndoToastProps> = ({
  items,
  duration = 6,
  hasRecycleBin = false,
  canAccessRecycleBin = false,
  onUndoItem,
  onConfirmItem,
  onUndoAll,
  onConfirmAll,
}) => {
  const isAllowedByRbac = shouldShowUndoToast({
    hasRecycleBin,
    canAccessRecycleBin,
  });

  // Match smartToast readable duration rule (4s + 1s per 10 words, min caller duration, max 12s)
  const headlineText =
    items.length === 1
      ? `Removing ${items[0]?.title || 'item'}`
      : `Removing ${items.length} items`;
  const smartMs = calculateToastDuration(headlineText);
  const totalMs = Math.min(12000, Math.max(duration * 1000, smartMs));

  const [mounted, setMounted] = useState(false);
  const [remainingMs, setRemainingMs] = useState(totalMs);
  const [isPaused, setIsPaused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [isExpanded, setIsExpanded] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingItemIds, setProcessingItemIds] = useState<string[]>([]);

  const prevItemsLength = useRef(items.length);
  const onConfirmAllRef = useRef(onConfirmAll);
  onConfirmAllRef.current = onConfirmAll;

  const handleConfirmAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isProcessing) return;
    setIsProcessing(true);
    onConfirmAll();
  };

  const handleUndoAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isProcessing) return;
    setIsProcessing(true);
    onUndoAll();
  };

  const handleConfirmItem = (id: string) => {
    if (isProcessing || processingItemIds.includes(id)) return;
    setProcessingItemIds((prev) => [...prev, id]);
    onConfirmItem(id);
  };

  const handleUndoItem = (id: string) => {
    if (isProcessing || processingItemIds.includes(id)) return;
    setProcessingItemIds((prev) => [...prev, id]);
    onUndoItem(id);
  };

  // Mount to body via portal once ready
  useEffect(() => {
    setMounted(true);
  }, []);

  // Pause countdown whenever the browser tab/app is backgrounded (matches SmartToastHost)
  useEffect(() => {
    const handleVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (items.length > prevItemsLength.current) {
      setRemainingMs(totalMs);
      setIsProcessing(false);
    }
    prevItemsLength.current = items.length;
  }, [items.length, totalMs]);

  // Reset states when empty or prune removed item ids
  useEffect(() => {
    if (items.length === 0) {
      setIsProcessing(false);
      setIsExpanded(false);
      setIsPaused(false);
      setRemainingMs(totalMs);
      setProcessingItemIds([]);
    } else {
      setProcessingItemIds((prev) =>
        prev.filter((id) => items.some((item) => item.id === id))
      );
    }
  }, [items, totalMs]);

  const effectivelyPaused = isPaused || isExpanded || isTabHidden;

  // High-precision ticker (pauses on hover, touch, expand, or hidden tab)
  useEffect(() => {
    if (
      !isAllowedByRbac ||
      items.length === 0 ||
      isProcessing ||
      effectivelyPaused
    ) {
      return;
    }

    const intervalStep = 50;
    const timer = setInterval(() => {
      setRemainingMs((prev) => {
        if (prev <= intervalStep) {
          clearInterval(timer);
          setIsProcessing(true);
          onConfirmAllRef.current();
          return 0;
        }
        return prev - intervalStep;
      });
    }, intervalStep);

    return () => clearInterval(timer);
  }, [isAllowedByRbac, items.length, effectivelyPaused, isProcessing]);

  if (!mounted || !isAllowedByRbac || items.length === 0) return null;

  const secondsLeft = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressPercent = Math.max(
    0,
    Math.min(100, (remainingMs / totalMs) * 100)
  );

  const formatTimestamp = (raw?: string) => {
    if (!raw) return null;
    try {
      const d = typeof raw === 'string' ? parseISO(raw) : new Date(raw);
      return format(d, 'hh:mm:ss a');
    } catch {
      return raw;
    }
  };

  const totalAmountSum = items.reduce(
    (acc, it) => acc + (Number(it.amount) || 0),
    0
  );

  const toastContent = (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 lg:left-auto lg:translate-x-0 lg:right-5 lg:bottom-5 z-[100002] flex flex-col items-center lg:items-end w-[calc(100vw-1.5rem)] max-w-[420px] lg:w-[400px] pointer-events-none"
    >
      <motion.div
        layout
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.94 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onTouchStart={() => setIsPaused(true)}
        onTouchEnd={() => {
          if (!isExpanded) setIsPaused(false);
        }}
        className={`pointer-events-auto w-full bg-(--bg-card)/95 backdrop-blur-xl text-(--color-text) rounded-2xl shadow-[0_14px_36px_-10px_rgba(0,0,0,0.35),0_4px_12px_-4px_rgba(0,0,0,0.2)] border transition-colors duration-200 overflow-hidden select-none ${
          effectivelyPaused && !isProcessing
            ? 'border-amber-500/65'
            : 'border-amber-500/40'
        }`}
      >
        {/* TOP BAR / SUMMARY ROW */}
        <div className="p-3 sm:p-3.5">
          <div className="flex items-center justify-between gap-2.5">
            {/* Left badge & summary text (Click to Toggle Drawer) */}
            <div
              onClick={() => setIsExpanded((prev) => !prev)}
              className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
            >
              <div className="relative w-9 h-9 rounded-xl bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/25 flex items-center justify-center shrink-0 text-rose-600 dark:text-rose-400">
                {items.length > 1 ? (
                  <Layers className="w-4 h-4" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                {items.length > 1 && (
                  <span
                    className="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-teal-500 text-slate-950 font-mono text-[10px] font-black shadow-md border-2 border-(--bg-card) tabular-nums"
                    aria-label={`${items.length} queued items`}
                  >
                    ×{items.length}
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-xs sm:text-[13px] font-bold truncate leading-tight text-(--color-text)">
                    {headlineText}
                  </p>

                  {effectivelyPaused && !isProcessing && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-heading font-black tracking-wider uppercase px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                      <Pause className="w-2.5 h-2.5" />
                      PAUSED
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                  {items.length > 1
                    ? `${items[0].title} + ${items.length - 1} more • Tap to inspect`
                    : 'No Recycle Bin • Tap to inspect before removal'}
                </p>
              </div>
            </div>

            {/* Right Global Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                className="w-8 h-8 aspect-square p-0 rounded-full bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title={isExpanded ? 'Collapse list' : 'View all items'}
                aria-label={isExpanded ? 'Collapse queued items' : 'Expand queued items'}
              >
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleUndoAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-heading font-bold text-[11px] rounded-xl bg-(--color-primary) hover:bg-(--color-primary-hover) active:scale-95 text-white cursor-pointer shadow-xs transition-all tabular-nums disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {items.length > 1
                    ? `Undo All (${secondsLeft}s)`
                    : `Undo (${secondsLeft}s)`}
                </span>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConfirmAll}
                className="w-8 h-8 aspect-square p-0 rounded-full flex items-center justify-center shrink-0 text-slate-400 hover:text-(--color-text) hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
                title="Dismiss and remove immediately"
                aria-label="Dismiss and remove immediately"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* EXPANDABLE DRAWER (OPENS ON CLICK ONLY) */}
          <AnimatePresence>
            {isExpanded && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginTop: 0 }}
                animate={{ opacity: 1, height: 'auto', marginTop: 10 }}
                exit={{ opacity: 0, height: 0, marginTop: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden border-t border-(--border-color) pt-2.5 space-y-2"
              >
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1">
                  <span>Pending Removal ({items.length})</span>
                  {totalAmountSum > 0 && (
                    <span className="text-(--color-text) font-heading font-black">
                      Total: ₱{totalAmountSum.toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {items.map((item) => (
                      <motion.div
                        key={item.id}
                        layout
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="p-2.5 rounded-xl bg-(--bg-page) border border-(--border-color) flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            {item.type === 'sale' ? (
                              <ShoppingBag className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                            ) : (
                              <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            )}
                            <span className="font-bold text-xs text-(--color-text) truncate">
                              {item.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={
                                isProcessing ||
                                processingItemIds.includes(item.id)
                              }
                              onClick={() => handleUndoItem(item.id)}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 font-heading font-bold text-[10px] uppercase flex items-center gap-1 border border-amber-500/25 active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
                              title="Undo this item only"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              <span>Undo</span>
                            </button>

                            <button
                              type="button"
                              disabled={
                                isProcessing ||
                                processingItemIds.includes(item.id)
                              }
                              onClick={() => handleConfirmItem(item.id)}
                              className="w-7 h-7 aspect-square p-0 rounded-full flex items-center justify-center shrink-0 text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
                              title="Remove this item now"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {item.type === 'sale' &&
                          item.items &&
                          item.items.length > 0 && (
                            <div className="pl-5 space-y-0.5">
                              {item.items.map((sub, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-medium"
                                >
                                  <span className="truncate">
                                    {sub.name}{' '}
                                    {sub.qty && sub.qty > 1
                                      ? `(${sub.qty}x)`
                                      : ''}
                                  </span>
                                  {sub.price !== undefined && (
                                    <span className="font-mono text-(--color-text) shrink-0">
                                      ₱{(sub.price * (sub.qty || 1)).toFixed(2)}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10px] text-slate-500 dark:text-slate-400 pl-5">
                          <div className="flex items-center gap-2">
                            {item.paymentMethod && (
                              <span className="flex items-center gap-1">
                                <CreditCard className="w-3 h-3 text-slate-400" />
                                {item.paymentMethod}
                              </span>
                            )}
                            {item.timestamp && (
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3 text-slate-400" />
                                {formatTimestamp(item.timestamp)}
                              </span>
                            )}
                          </div>
                          {item.amount !== undefined && (
                            <span className="font-heading font-black text-(--color-text)">
                              ₱{Number(item.amount).toFixed(2)}
                            </span>
                          )}
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Progress Countdown Bar (matches SmartToastHost 3px bar) */}
        <div className="relative w-full h-[3px] bg-slate-200/70 dark:bg-white/10">
          <div
            style={{
              width: `${isProcessing ? 100 : progressPercent}%`,
              transition: effectivelyPaused ? 'none' : 'width 50ms linear',
            }}
            className={`h-full ${
              isProcessing
                ? 'bg-slate-400 dark:bg-zinc-600'
                : effectivelyPaused
                  ? 'bg-teal-500'
                  : 'bg-amber-500'
            }`}
          />
        </div>
      </motion.div>
    </div>
  );

  return createPortal(toastContent, document.body);
};
