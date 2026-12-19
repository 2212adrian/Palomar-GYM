// src/components/common/OfflineStatus.tsx
import React, { useState, useEffect, useRef } from 'react';
import { WifiOff, Wifi, CheckCircle2, CloudOff, ChevronDown, ChevronUp } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Network } from '@capacitor/network';

interface OfflineStatusProps {
  className?: string;
  position?: 'top-left' | 'top-right' | 'top-center' | 'bottom-left' | 'bottom-right' | 'bottom-center';
}

/**
 * OfflineStatus component:
 * Detects navigator.onLine and Capacitor Network changes once (without re-subscribing),
 * displays a tappable badge explaining what works offline vs what requires internet,
 * and shows a brief 'Back Online' confirmation on reconnect.
 */
export const OfflineStatus: React.FC<OfflineStatusProps> = ({
  className = '',
  position = 'top-left',
}) => {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const wasOfflineRef = useRef<boolean>(false);
  const [showReconnected, setShowReconnected] = useState<boolean>(false);
  const [showDetails, setShowDetails] = useState<boolean>(false);

  useEffect(() => {
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let isActive = true;

    const handleStatusChange = (online: boolean) => {
      if (!isActive) return;
      if (online) {
        setIsOnline(true);
        setShowDetails(false);
        if (wasOfflineRef.current) {
          setShowReconnected(true);
          if (reconnectTimeout) clearTimeout(reconnectTimeout);
          reconnectTimeout = setTimeout(() => {
            if (!isActive) return;
            setShowReconnected(false);
            wasOfflineRef.current = false;
          }, 2500);
        }
      } else {
        if (reconnectTimeout) clearTimeout(reconnectTimeout);
        setShowReconnected(false);
        setIsOnline(false);
        wasOfflineRef.current = true;
      }
    };

    const handleWindowOnline = () => handleStatusChange(true);
    const handleWindowOffline = () => handleStatusChange(false);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleWindowOnline);
      window.addEventListener('offline', handleWindowOffline);
    }

    // Also register native network listener for Capacitor platform
    let capNetworkListener: { remove?: () => void } | null = null;
    try {
      Network.getStatus()
        .then((status) => {
          handleStatusChange(status.connected);
        })
        .catch(() => {
          // Fallback to window events
        });

      Network.addListener('networkStatusChange', (status) => {
        handleStatusChange(status.connected);
      })
        .then((listener) => {
          if (!isActive) {
            listener?.remove?.();
            return;
          }
          capNetworkListener = listener;
        })
        .catch(() => {
          // Fallback
        });
    } catch {
      // Ignore Capacitor registration error on non-native environments
    }

    return () => {
      isActive = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleWindowOnline);
        window.removeEventListener('offline', handleWindowOffline);
      }
      if (capNetworkListener && typeof capNetworkListener.remove === 'function') {
        capNetworkListener.remove();
      }
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, []);

  const positionClasses = {
    'top-left': 'top-[calc(env(safe-area-inset-top,0px)+4.25rem)] md:top-5 left-4 md:left-1/2 md:-translate-x-1/2',
    'top-right': 'top-[calc(env(safe-area-inset-top,0px)+4.25rem)] md:top-4 right-4',
    'top-center': 'top-[calc(env(safe-area-inset-top,0px)+4.25rem)] md:top-4 left-1/2 -translate-x-1/2',
    'bottom-left': 'bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] left-4',
    'bottom-right': 'bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] right-4',
    'bottom-center': 'bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] left-1/2 -translate-x-1/2',
  }[position];

  const alignClasses =
    position === 'top-right' || position === 'bottom-right'
      ? 'items-end'
      : position === 'top-center' || position === 'bottom-center'
        ? 'items-center'
        : 'items-start md:items-center';

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-badge"
          initial={{ opacity: 0, y: -10, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.95 }}
          transition={{ duration: 0.2 }}
          className={`fixed ${positionClasses} z-50 select-none pointer-events-none flex flex-col gap-1.5 ${alignClasses} ${className}`}
        >
          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            aria-expanded={showDetails}
            aria-label="Offline mode details"
            className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-rose-500/35 dark:border-rose-500/45 text-rose-600 dark:text-rose-400 text-xs font-heading font-bold shadow-lg backdrop-blur-md pointer-events-auto cursor-pointer active:scale-95 transition-transform"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
            </span>
            <WifiOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="tracking-wide uppercase text-[10px]">Offline</span>
            {showDetails ? (
              <ChevronUp className="w-3 h-3 opacity-70 shrink-0" />
            ) : (
              <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
            )}
          </button>

          <AnimatePresence>
            {showDetails && (
              <motion.div
                key="offline-details"
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                role="status"
                className="pointer-events-auto w-64 max-w-[calc(100vw-2rem)] rounded-2xl bg-white/95 dark:bg-zinc-900/95 border border-slate-200 dark:border-white/10 shadow-xl backdrop-blur-md p-3 text-left space-y-2"
              >
                <div className="flex items-start gap-2 text-[11px] leading-snug text-slate-700 dark:text-slate-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-bold text-slate-900 dark:text-white">
                      Works offline:
                    </strong>{' '}
                    Product Sales &amp; Check-ins save locally and sync automatically.
                  </span>
                </div>
                <div className="flex items-start gap-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  <CloudOff className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-bold text-slate-900 dark:text-white">
                      Needs internet:
                    </strong>{' '}
                    Subscriptions, Renewals &amp; Card Purchases.
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}

      {showReconnected && (
        <motion.div
          key="reconnected-badge"
          initial={{ opacity: 0, y: -10, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.95 }}
          transition={{ duration: 0.2 }}
          className={`fixed ${positionClasses} z-50 select-none pointer-events-none ${className}`}
        >
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-emerald-500/35 dark:border-emerald-500/45 text-emerald-600 dark:text-emerald-400 text-xs font-heading font-bold shadow-lg backdrop-blur-md pointer-events-auto">
            <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="tracking-wide uppercase text-[10px]">Back Online</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};