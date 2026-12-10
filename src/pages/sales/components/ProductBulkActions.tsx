// src/pages/sales/components/ProductBulkActions.tsx
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useMotionValue, animate } from 'motion/react';
import {
  X,
  Pencil,
  Trash2,
  Printer,
  Boxes,
  CheckSquare,
  ScanBarcode,
  MoreVertical,
  Package,
} from 'lucide-react';
import { useNavbarStore } from '../../../stores/useNavbarStore';

export interface SelectedProductSummary {
  name: string;
  barcode?: string | null;
  price?: number;
  stockText?: string;
}

interface ProductBulkActionsProps {
  selectedCount: number;
  selectedSummary?: SelectedProductSummary | null;
  onClear: () => void;
  onPrint: () => void;
  onBulkEdit: () => void;
  onRestock?: () => void;
  onBulkDelete: () => void;
  onOpenBarcode?: () => void;
  isHidden?: boolean;
  barcodeSlot?: React.ReactNode;
  isMultiSelect?: boolean;
  onToggleMultiSelect?: () => void;
  defaultShowBarcode?: boolean;
}

export const ProductBulkActions: React.FC<ProductBulkActionsProps> = ({
  selectedCount,
  selectedSummary,
  onClear,
  onPrint,
  onBulkEdit,
  onRestock,
  onBulkDelete,
  onOpenBarcode,
  isHidden = false,
  barcodeSlot,
  isMultiSelect = false,
  onToggleMultiSelect,
  defaultShowBarcode = true,
}) => {
  const [showBarcode, setShowBarcode] = useState(defaultShowBarcode);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);

  const getRestingSheetY = () =>
    typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.42) : 320;

  const [snappedSheetOffsetPx, setSnappedSheetOffsetPx] = useState<number>(() =>
    getRestingSheetY()
  );
  const sheetY = useMotionValue<number>(
    typeof window !== 'undefined' ? window.innerHeight || 800 : 320
  );
  const isDraggingSheetRef = useRef(false);
  const pointerStartYRef = useRef(0);
  const startSheetYRef = useRef(getRestingSheetY());
  const hasMovedRef = useRef(false);

  const isNavFloatingOpen =
    Boolean(useNavbarStore((s) => s.activeFloating)) || isHidden;

  useEffect(() => {
    if (selectedCount < 1 && isMobileSheetOpen) {
      setIsMobileSheetOpen(false);
    }
  }, [selectedCount, isMobileSheetOpen]);

  useEffect(() => {
    if (!isMobileSheetOpen) return;
    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const targetY = Math.round(screenH * 0.42);
    setIsSheetExpanded(false);
    setSnappedSheetOffsetPx(targetY);
    sheetY.set(screenH);
    const controls = animate(sheetY, targetY, {
      type: 'spring',
      damping: 30,
      stiffness: 340,
      mass: 0.85,
    });
    return () => controls.stop();
  }, [isMobileSheetOpen, sheetY]);

  const closeSheetSmoothly = () => {
    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    animate(sheetY, screenH, {
      duration: 0.18,
      ease: 'easeIn',
    }).then(() => {
      setIsMobileSheetOpen(false);
    });
  };

  const handleSheetPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('textarea')
    ) {
      return;
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    sheetY.stop();
    isDraggingSheetRef.current = true;
    hasMovedRef.current = false;
    pointerStartYRef.current = e.clientY;
    startSheetYRef.current = sheetY.get();
  };

  const handleSheetPointerMove = (e: React.PointerEvent) => {
    if (!isDraggingSheetRef.current) return;
    const deltaY = e.clientY - pointerStartYRef.current;

    if (Math.abs(deltaY) > 4) {
      hasMovedRef.current = true;
    }

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const maxDragY = Math.round(screenH * 0.88);
    const nextY = Math.max(0, Math.min(maxDragY, startSheetYRef.current + deltaY));
    // Pure compositor translateY update: zero per-frame React re-render or reflow
    sheetY.set(nextY);
  };

  const handleSheetPointerUp = (e: React.PointerEvent) => {
    if (!isDraggingSheetRef.current) return;
    isDraggingSheetRef.current = false;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const currentY = sheetY.get();
    const restingY = Math.round(screenH * 0.42);

    // Quick tap toggles resting height <-> expanded 100% height
    if (!hasMovedRef.current) {
      const expanding = currentY > screenH * 0.14;
      const targetY = expanding ? 0 : restingY;
      setIsSheetExpanded(expanding);
      setSnappedSheetOffsetPx(targetY);
      animate(sheetY, targetY, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    const visiblePercent = ((screenH - currentY) / screenH) * 100;

    // Pulling below 35% visible height dismisses cleanly
    if (visiblePercent < 35) {
      closeSheetSmoothly();
      return;
    }

    // Pulling near the top (> 86% visible) snaps to full screen
    if (visiblePercent > 86) {
      setIsSheetExpanded(true);
      setSnappedSheetOffsetPx(0);
      animate(sheetY, 0, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    // Rest freely wherever released
    const clampedY = Math.round(currentY);
    setIsSheetExpanded(false);
    setSnappedSheetOffsetPx(clampedY);
  };

  if (selectedCount < 1) {
    return null;
  }

  const canShowSingleBarcode = selectedCount === 1 && (Boolean(barcodeSlot) || Boolean(onOpenBarcode));

  return (
    <>
      {/* 1. DESKTOP & TABLET FLOATING DOCK (768px+) */}
      <div
        style={{ position: 'fixed' }}
        className={`hidden md:flex fixed md:bottom-[6.75rem] lg:bottom-6 left-1/2 -translate-x-1/2 z-[210] flex-col items-center gap-2 select-none transition-all duration-300 ease-in-out w-max max-w-[calc(100vw-2rem)] pointer-events-auto ${
          isNavFloatingOpen
            ? 'translate-y-24 opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100'
        }`}
      >
        {/* Barcode & Image Card (Elevated above dock on desktop/tablet) */}
        {barcodeSlot && showBarcode && (
          <div className="relative w-full max-w-md animate-slide-up shadow-2xl rounded-2xl overflow-hidden">
            {barcodeSlot}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowBarcode(false);
              }}
              className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center rounded-full bg-slate-900/70 hover:bg-slate-900 text-white transition-colors cursor-pointer shadow-md active:scale-95 z-20"
              title="Dismiss preview"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Desktop Floating Action Buttons Dock */}
        <div className="w-auto bg-(--bg-card)/98 dark:bg-[#161920]/98 backdrop-blur-xl text-(--color-text) px-4 py-2.5 rounded-2xl shadow-2xl border border-(--border-color) flex items-center justify-between gap-3">
          {/* Selected Counter Badge + Multi-Select Toggle */}
          <div className="flex items-center gap-2 pr-2.5 border-r border-(--border-color) shrink-0">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-mono font-bold text-xs flex items-center justify-center shadow-xs shrink-0">
              {selectedCount}
            </span>
            <span className="font-heading text-xs font-bold uppercase tracking-wider text-(--color-text)">
              Selected
            </span>

            {onToggleMultiSelect && (
              <button
                type="button"
                onClick={onToggleMultiSelect}
                className={`flex px-2.5 py-1.5 rounded-xl text-[10px] font-heading font-bold uppercase tracking-wider cursor-pointer items-center gap-1.5 transition-all border active:scale-95 ${
                  isMultiSelect
                    ? 'bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-400/30'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 border-(--border-color)'
                }`}
                title={
                  isMultiSelect
                    ? 'Multi-select is active (click to switch to single-select)'
                    : 'Enable multi-select mode'
                }
              >
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                <span>Multi-Select</span>
                <span
                  className={`text-[9px] px-1 py-0.2 rounded font-extrabold uppercase ${
                    isMultiSelect
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 dark:bg-zinc-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isMultiSelect ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {barcodeSlot && (
              <button
                type="button"
                onClick={() => setShowBarcode((prev) => !prev)}
                className={`px-3 py-2 rounded-xl font-heading font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-all border active:scale-95 ${
                  showBarcode
                    ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 border-blue-500/30 ring-1 ring-blue-400/20'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-slate-400 border-(--border-color)'
                }`}
                title={showBarcode ? 'Hide barcode card' : 'Show barcode card'}
              >
                <ScanBarcode className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10px] leading-none">Barcode</span>
              </button>
            )}

            <button
              type="button"
              onClick={onPrint}
              className="px-3.5 py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 rounded-xl font-heading font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-colors border border-blue-500/20 active:scale-95"
              title="Print Labels"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[10px] leading-none">Print</span>
            </button>

            {onRestock && (
              <button
                type="button"
                onClick={onRestock}
                className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-xl font-heading font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-colors border border-emerald-500/20 active:scale-95"
                title="Restock Selected Limited Products"
              >
                <Boxes className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10px] leading-none">Restock</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBulkEdit}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-200 rounded-xl font-heading font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-colors border border-(--border-color) active:scale-95"
              title="Edit Items"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[10px] leading-none">Edit</span>
            </button>

            <button
              type="button"
              onClick={onBulkDelete}
              className="px-3.5 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 rounded-xl font-heading font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-colors border border-rose-500/20 active:scale-95"
              title="Remove Selected Items"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[10px] leading-none">Remove</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClear}
            className="w-8 h-8 rounded-full text-slate-400 hover:text-(--color-text) hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer flex items-center justify-center transition-colors active:scale-95 shrink-0"
            title="Clear selection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. MOBILE FLOATING ACTION DOCK (< 768px) */}
      <div
        style={{ position: 'fixed' }}
        className={`md:hidden fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] left-2 right-2 h-14 z-[210] bg-(--bg-card)/98 dark:bg-[#161920]/98 text-(--color-text) px-2.5 py-2 rounded-2xl shadow-2xl border border-(--border-color) flex items-center justify-between gap-2 select-none transition-all duration-300 ease-in-out ${
          isNavFloatingOpen
            ? 'translate-y-24 opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100 pointer-events-auto'
        }`}
      >
        {/* Selected Counter Badge */}
        <div className="flex items-center pr-2 border-r border-(--border-color) shrink-0">
          <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-mono font-bold text-xs flex items-center justify-center shadow-xs shrink-0">
            {selectedCount}
          </span>
        </div>

        {/* Primary Dock Actions + 3-Dots Trigger */}
        <div className="flex-1 flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onBulkEdit}
            className="flex-1 min-w-0 h-9 px-2 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-200 rounded-xl flex items-center justify-center gap-1.5 text-[11px] font-heading font-bold uppercase tracking-tight border border-(--border-color) active:scale-95 transition-colors cursor-pointer"
            title="Edit Selected"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Edit</span>
          </button>

          <button
            type="button"
            onClick={onBulkDelete}
            className="flex-1 min-w-0 h-9 px-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 rounded-xl flex items-center justify-center gap-1.5 text-[11px] font-heading font-bold uppercase tracking-tight border border-rose-500/20 active:scale-95 transition-colors cursor-pointer"
            title="Remove Selected"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Remove</span>
          </button>

          {/* 3-Dots Lifting Sheet Trigger (Barcode, Print, Restock, Multi-Select) */}
          <button
            type="button"
            onClick={() => setIsMobileSheetOpen(true)}
            className={`w-9 h-9 rounded-full flex items-center justify-center border active:scale-95 cursor-pointer transition-colors shrink-0 ${
              isMobileSheetOpen
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-(--bg-page) text-slate-500 dark:text-slate-300 border-(--border-color) hover:text-(--color-text)'
            }`}
            title="More Product Actions (Barcode, Print, Restock)"
            aria-label="More Product Actions"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>

        {/* Clear Selection Button */}
        <div className="flex items-center pl-1.5 border-l border-(--border-color) shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsMobileSheetOpen(false);
              onClear();
            }}
            className="w-8 h-8 rounded-full text-slate-400 hover:text-(--color-text) hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer flex items-center justify-center transition-colors active:scale-95 shrink-0"
            title="Clear selection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3. MOBILE LIFTING 3-DOTS ACTION SHEET (COMPOSITOR-ONLY DRAG LIKE MEMBER PROFILE) */}
      {createPortal(
        <AnimatePresence>
          {isMobileSheetOpen && (
            <motion.div
              key="product-mobile-sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={closeSheetSmoothly}
              className="md:hidden fixed inset-0 z-[300] flex items-end justify-center bg-black/65 font-body text-xs text-(--color-text)"
            >
              <motion.div
                key="product-mobile-sheet-panel"
                initial={false}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                style={{
                  y: sheetY,
                  height: '100dvh',
                  paddingBottom: `${snappedSheetOffsetPx}px`,
                  willChange: 'transform',
                }}
                onClick={(e) => e.stopPropagation()}
                className={`w-full bg-white dark:bg-[#16181a] border-t border-(--border-color) shadow-2xl flex flex-col overflow-hidden relative [contain:layout_style] select-none transition-[border-radius] duration-200 ease-out ${
                  isSheetExpanded ? 'rounded-none' : 'rounded-t-3xl'
                }`}
              >
                {/* Pullable / Tappable Top Drag Handle */}
                <div
                  onPointerDown={handleSheetPointerDown}
                  onPointerMove={handleSheetPointerMove}
                  onPointerUp={handleSheetPointerUp}
                  onPointerCancel={handleSheetPointerUp}
                  className="w-full flex flex-col items-center justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing select-none shrink-0 bg-(--bg-page) touch-none"
                  style={{ touchAction: 'none' }}
                  title="Tap to expand/collapse or drag up and down"
                >
                  <div className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700 hover:bg-slate-400 dark:hover:bg-zinc-600 transition-colors" />
                </div>

                {/* Sheet Header (Also Draggable) */}
                <div
                  onPointerDown={handleSheetPointerDown}
                  onPointerMove={handleSheetPointerMove}
                  onPointerUp={handleSheetPointerUp}
                  onPointerCancel={handleSheetPointerUp}
                  style={{ touchAction: 'none' }}
                  className="px-4 pb-3.5 border-b border-(--border-color) flex items-center justify-between gap-3 bg-(--bg-page) shrink-0 touch-none cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-heading text-sm font-black shrink-0 shadow-xs">
                      {selectedCount > 1 ? selectedCount : <Package className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-heading font-bold text-sm text-(--color-text) truncate uppercase">
                        {selectedCount === 1 && selectedSummary?.name
                          ? selectedSummary.name
                          : `${selectedCount} Products Selected`}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400 block truncate">
                        {selectedCount === 1 && selectedSummary
                          ? [
                              selectedSummary.barcode || 'No Barcode',
                              selectedSummary.price !== undefined
                                ? `₱${selectedSummary.price.toFixed(2)}`
                                : null,
                              selectedSummary.stockText || null,
                            ]
                              .filter(Boolean)
                              .join(' • ')
                          : 'Barcode, Label Printing & Inventory Tools'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={closeSheetSmoothly}
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-(--color-text) hover:bg-slate-500/10 transition-colors cursor-pointer shrink-0"
                    title="Close Menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Scrollable Action Tools & Barcode Preview */}
                <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    {/* 1. Barcode Action */}
                    <button
                      type="button"
                      disabled={!canShowSingleBarcode}
                      onClick={() => {
                        if (!canShowSingleBarcode) return;
                        if (onOpenBarcode) {
                          setIsMobileSheetOpen(false);
                          onOpenBarcode();
                        } else {
                          setShowBarcode((prev) => !prev);
                        }
                      }}
                      className={`p-3.5 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-center text-xs font-heading font-bold uppercase tracking-wider border transition-all ${
                        !canShowSingleBarcode
                          ? 'bg-slate-400/10 text-slate-400 border-slate-500/20 opacity-60 cursor-not-allowed'
                          : 'bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 border-cyan-500/25 active:scale-[0.98] cursor-pointer shadow-xs'
                      }`}
                    >
                      <ScanBarcode className="w-5 h-5" />
                      <span>Barcode</span>
                      {selectedCount > 1 && (
                        <span className="text-[9px] font-mono font-normal normal-case opacity-75">
                          Single item only
                        </span>
                      )}
                    </button>

                    {/* 2. Print Labels */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileSheetOpen(false);
                        onPrint();
                      }}
                      className="p-3.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/25 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-center text-xs font-heading font-bold uppercase tracking-wider active:scale-[0.98] transition-all cursor-pointer shadow-xs"
                    >
                      <Printer className="w-5 h-5" />
                      <span>Print Labels</span>
                    </button>

                    {/* 3. Restock Limited Items */}
                    {onRestock && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileSheetOpen(false);
                          onRestock();
                        }}
                        className="p-3.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-center text-xs font-heading font-bold uppercase tracking-wider active:scale-[0.98] transition-all cursor-pointer shadow-xs"
                      >
                        <Boxes className="w-5 h-5" />
                        <span>Restock</span>
                      </button>
                    )}

                    {/* 4. Multi-Select Toggle */}
                    {onToggleMultiSelect && (
                      <button
                        type="button"
                        onClick={onToggleMultiSelect}
                        className={`p-3.5 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-center text-xs font-heading font-bold uppercase tracking-wider border active:scale-[0.98] transition-all cursor-pointer shadow-xs ${
                          isMultiSelect
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-(--bg-page) text-(--color-text) border-(--border-color)'
                        }`}
                      >
                        <CheckSquare className="w-5 h-5" />
                        <span>Multi-Select: {isMultiSelect ? 'ON' : 'OFF'}</span>
                      </button>
                    )}
                  </div>

                  {/* Inline Live Barcode Card when single item is selected */}
                  {selectedCount === 1 && barcodeSlot && (
                    <div
                      onClick={() => setIsMobileSheetOpen(false)}
                      className="pt-1"
                    >
                      {barcodeSlot}
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};