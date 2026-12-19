// src/components/ui/Modal.tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

// 1. Create a depth context to track nesting levels
const ModalDepthContext = createContext(0);

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode; // Optional pinned bottom action bar (never scrolled away)
  zIndex?: number; // Optional prop to manually override if needed
  className?: string; // Support layout/size customization
  bodyClassName?: string; // Optional override for scrollable content wrapper when footer is used
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  zIndex: customZIndex,
  className = 'max-w-sm text-center p-8', // Default styles reside entirely here
  bodyClassName = '',
}) => {
  // Ensure we only render the portal in the browser
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // 2. Consume parent depth and calculate current depth
  const parentDepth = useContext(ModalDepthContext);
  const currentDepth = parentDepth + 1;

  // 3. Compute dynamic z-index. Base level is 9999 so it covers all sidebars, FABs, and headers
  const baseZIndex = 9999;
  const computedZIndex = customZIndex ?? baseZIndex + currentDepth * 10;

  const hasCustomPadding = /(?:^|\s)(?:!)?p(?:[xytrbl])?-/.test(className);
  const resolvedClassName = hasCustomPadding
    ? className
    : `p-6 sm:p-8 ${className}`;

  // When a pinned footer is provided, split header / scrollable body / fixed footer cleanly
  const containerLayoutClasses = footer
    ? `relative modal-readable-surface bg-white dark:bg-[#17191c] text-slate-900 dark:text-slate-100 border border-slate-300/90 dark:border-slate-700/80 rounded-3xl w-full shadow-2xl font-body z-10 my-auto max-h-[88vh] sm:max-h-[90vh] flex flex-col overflow-hidden ${className
        .replace(/(?:^|\s)(?:!)?p(?:[xytrbl])?-[^\s]+/g, '')
        .replace(/(?:^|\s)overflow-y-auto\b/g, '')
        .trim()}`
    : `relative modal-readable-surface bg-white dark:bg-[#17191c] text-slate-900 dark:text-slate-100 border border-slate-300/90 dark:border-slate-700/80 rounded-3xl w-full shadow-2xl space-y-4 font-body z-10 my-auto max-h-[85vh] sm:max-h-[90vh] overflow-y-auto ${resolvedClassName}`;

  const modalContent = (
    <AnimatePresence>
      {isOpen && (
        /* Outer backdrop overlay with top/bottom safe-area padding & flex centering */
        <div
          className="fixed inset-0 flex items-center justify-center p-4 sm:p-6 overflow-hidden pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]"
          style={{ zIndex: computedZIndex }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-md"
          />
          <motion.div
            initial={{ opacity: 0, y: 15, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 15, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            /* Safe viewport bounds & high-contrast surface positioning */
            className={containerLayoutClasses}
          >
            <ModalDepthContext.Provider value={currentDepth}>
              {footer ? (
                <>
                  {title && (
                    <div className="px-5 sm:px-6 pt-5 sm:pt-6 pb-3 border-b border-slate-200/80 dark:border-slate-800 shrink-0 pr-14">
                      <h3 className="text-base sm:text-lg font-heading font-black text-slate-900 dark:text-white uppercase tracking-wider leading-snug">
                        {title}
                      </h3>
                    </div>
                  )}

                  <div
                    className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-4 space-y-4 ${bodyClassName}`.trim()}
                  >
                    {children}
                  </div>

                  <div className="shrink-0 px-5 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#17191c]/95 backdrop-blur-xs">
                    {footer}
                  </div>
                </>
              ) : (
                <>
                  {title && (
                    <h3 className="text-base sm:text-lg font-heading font-black text-slate-900 dark:text-white uppercase tracking-wider leading-snug">
                      {title}
                    </h3>
                  )}
                  {children}
                </>
              )}
            </ModalDepthContext.Provider>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (!mounted) return null;
  return createPortal(modalContent, document.body);
};
