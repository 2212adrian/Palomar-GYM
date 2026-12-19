// src/App.tsx
import React, { useEffect, useState, useRef } from 'react';
import {
  useAuthStore,
  getLocalActiveSessionId,
  markPendingNewLogin,
} from './stores/authStore';
import { AppRoutes, navigateApp } from './routes';
import { toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { SmartToastHost } from './lib/smartToast';

// Component Imports
import { Modal } from './components/ui/Modal';
import { Button } from './components/ui/Button';

// Capacitor and Supabase Imports
import { App as CapApp } from '@capacitor/app';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { supabase } from './lib/supabase/client';

import { promptInitialPermissionsOnLogin } from './lib/permissions';
import { swapNoemailWithGoogleIdentity } from './lib/oauthCallback';
import { fetchLatestRelease, reloadPwaApp } from './lib/appUpdateService';
import { initBackgroundSyncService } from './lib/backgroundSyncService';
import { MotionConfig } from 'motion/react';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { WhatsNewModal } from './components/ui/WhatsNewModal';
import { OfflineStatus } from './components/common/OfflineStatus';
import { VersionUpdateManager } from './components/common/VersionUpdateManager';
import { useBatterySaver } from './hooks/useBatterySaver';
import { useHeadingFont } from './hooks/useHeadingFont';
import { useDisplayScale } from './hooks/useDisplayScale';
import { useNotificationStore } from './stores/useNotificationStore';
import pkg from '../package.json';

// Single deduplicated session toast notification helper
const notifySessionTerminated = (message: string) => {
  if (!toast.isActive('session-terminated')) {
    toast.error(message, {
      toastId: 'session-terminated',
      autoClose: 5000,
    });
  }
};

export const App: React.FC = () => {
  const checkSession = useAuthStore((state) => state.checkSession);
  const validateSession = useAuthStore((state) => state.validateSession);
  const forceSessionLogout = useAuthStore((state) => state.forceSessionLogout);
  const user = useAuthStore((state) => state.user);
  const profileRole = useAuthStore((state) => state.profile?.role);
  const { isBatterySaver, isAutoTriggered, batteryLevel } = useBatterySaver();
  const [oauthRelayUrls, setOauthRelayUrls] = useState<{
    customUrl: string;
    intentUrl: string;
  } | null>(null);
  useHeadingFont();
  useDisplayScale();
  const autoBatteryNotifiedRef = useRef(false);

  // Notify once when Power Saving Mode is automatically turned on at 20% or under battery
  useEffect(() => {
    if (isAutoTriggered) {
      if (!autoBatteryNotifiedRef.current) {
        autoBatteryNotifiedRef.current = true;
        toast.info(
          `Power Saving Mode automatically turned on${batteryLevel !== null ? ` (${batteryLevel}% battery)` : ''}.`,
          { toastId: 'battery-saver-auto-enabled' }
        );
      }
    } else if (batteryLevel !== null && batteryLevel > 20) {
      autoBatteryNotifiedRef.current = false;
    }
  }, [isAutoTriggered, batteryLevel]);

  // State to manage the exit confirmation modal
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);

  // Ref to track modal state inside the persistent listener closure
  const isExitModalOpenRef = useRef(isExitModalOpen);

  useEffect(() => {
    isExitModalOpenRef.current = isExitModalOpen;
  }, [isExitModalOpen]);

  // Prompt camera and notification permissions when idle after login so startup stays responsive
  useEffect(() => {
    if (!user?.id) return;
    const askedKey = `palomar_perm_asked_${user.id}`;
    const alreadyAsked = sessionStorage.getItem(askedKey);
    if (alreadyAsked) return;

    sessionStorage.setItem(askedKey, 'true');
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const runPrompt = () => {
      promptInitialPermissionsOnLogin().catch((err) => {
        console.warn('Initial permissions prompt handled:', err);
      });
    };

    let idleId: number | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runPrompt, { timeout: 1500 });
    } else {
      fallbackTimer = setTimeout(runPrompt, 800);
    }

    return () => {
      if (idleId !== undefined && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
      }
    };
  }, [user?.id]);

  // Background Sync & ServiceWorker coordination for offline transactions & daily session consolidation
  useEffect(() => {
    const cleanup = initBackgroundSyncService();
    return () => {
      cleanup();
    };
  }, []);

  // ─── Real-Time Single Active Session & Revocation Listener ───
  useEffect(() => {
    if (!user?.id) return;

    const sessionSyncChannel = supabase
      .channel('user-session-sync')
      .on('broadcast', { event: 'FORCE_SIGNOUT_USER' }, async ({ payload }) => {
        if (payload?.userId !== user.id) return;

        const localSessionId = getLocalActiveSessionId(user.id);

        // If this broadcast is from a new login claiming a specific sessionId:
        if (payload?.sessionId) {
          if (localSessionId && payload.sessionId === localSessionId) {
            return;
          }

          notifySessionTerminated(
            'Your account was signed in on another device or browser. You have been logged out.'
          );
          await forceSessionLogout();
          return;
        }

        // Administrator manual session termination
        notifySessionTerminated(
          'Your session has been terminated by an administrator.'
        );
        await forceSessionLogout();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const currentLocalSessionId = getLocalActiveSessionId(user.id);
          if (currentLocalSessionId) {
            sessionSyncChannel
              .send({
                type: 'broadcast',
                event: 'FORCE_SIGNOUT_USER',
                payload: {
                  userId: user.id,
                  sessionId: currentLocalSessionId,
                  reason: 'SESSION_REPLACED',
                },
              })
              .catch(() => {});
          }
        }
      });

    return () => {
      supabase.removeChannel(sessionSyncChannel);
    };
  }, [user?.id, forceSessionLogout]);

  // ─── Active Session Validity Heartbeat & Focus Verification ───
  useEffect(() => {
    if (!user?.id) return;

    const verifyCurrentSession = async () => {
      const isValid = await validateSession();
      if (!isValid) {
        notifySessionTerminated(
          'Your account was signed in on another device or browser. You have been logged out.'
        );
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        verifyCurrentSession();
      }
    };

    window.addEventListener('focus', verifyCurrentSession);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const isMobileOrNative =
      Capacitor.isNativePlatform() ||
      (typeof window !== 'undefined' && window.innerWidth < 1024);
    const intervalId = setInterval(
      verifyCurrentSession,
      isBatterySaver || isMobileOrNative ? 30000 : 10000
    );

    return () => {
      window.removeEventListener('focus', verifyCurrentSession);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(intervalId);
    };
  }, [user?.id, validateSession, isBatterySaver]);

  // Global Platform & Theme Initialization
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (Capacitor.isNativePlatform()) {
        document.documentElement.classList.add('is-capacitor');
      }
      if (
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        window.innerWidth < 1024
      ) {
        document.documentElement.classList.add('is-mobile-device');
      }
    }
  }, []);

  // Global Theme Initialization & Native System Bars Sync
  useEffect(() => {
    const saved = localStorage.getItem('theme');
    const systemPrefersDark = window.matchMedia(
      '(prefers-color-scheme: dark)'
    ).matches;
    const activeTheme =
      saved === 'dark' || saved === 'light'
        ? saved
        : systemPrefersDark
          ? 'dark'
          : 'light';

    const root = document.documentElement;
    root.classList.toggle('dark', activeTheme === 'dark');
    root.classList.toggle('light', activeTheme === 'light');

    const syncNativeSystemBars = async () => {
      if (!Capacitor.isNativePlatform()) return;
      const isDark = root.classList.contains('dark');
      try {
        await SystemBars.setStyle({
          style: isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
        });
      } catch {
        // Ignore if SystemBars style is unavailable on older platform
      }
      try {
        const bridge = (
          window as unknown as {
            NativeThemeBridge?: { setBackgroundColor?: (hex: string) => void };
          }
        ).NativeThemeBridge;
        bridge?.setBackgroundColor?.(isDark ? '#161920' : '#ffffff');
      } catch {
        // Ignore if bridge is unavailable
      }
    };

    syncNativeSystemBars();

    const observer = new MutationObserver(() => {
      syncNativeSystemBars();
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  // ─── PWA Out-of-Date Detection & Refresh Handling ───
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;

    let isSubscribed = true;

    const handleControllerChange = async () => {
      if (!isSubscribed) return;

      try {
        const remote = await fetchLatestRelease(pkg.version, 'web');
        if (!remote?.isNewer) return;

        toast.dismiss('pwa-version-outdated');

        toast.info(
          ({ closeToast }) => (
            <div className="flex flex-col gap-1.5 text-xs">
              <span className="font-bold">App update applied</span>
              <span className="text-[11px] text-slate-300">
                A new version (v{remote.version}) has loaded in the background.
                Refresh to activate.
              </span>
              <button
                type="button"
                onClick={async () => {
                  closeToast();
                  await reloadPwaApp();
                }}
                className="mt-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[10px] uppercase tracking-wider self-start cursor-pointer shadow-xs"
              >
                Refresh Page
              </button>
            </div>
          ),
          {
            toastId: 'pwa-controller-changed',
            autoClose: false,
            closeOnClick: false,
          }
        );
      } catch (err) {
        console.debug('[PWA] Version check deferred on controller change:', err);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        handleControllerChange
      );
    }

    const checkPwaVersion = async () => {
      if (!isSubscribed) return;
      try {
        const remote = await fetchLatestRelease(pkg.version, 'web');
        if (remote?.isNewer) {
          toast.info(
            ({ closeToast }) => (
              <div className="flex flex-col gap-1.5 text-xs">
                <span className="font-bold">
                  New update available (v{remote.version})
                </span>
                <span className="text-[11px] text-slate-300">
                  Your web app is running v{pkg.version}. A newer build (v
                  {remote.version}) is ready.
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    closeToast();
                    await reloadPwaApp();
                  }}
                  className="mt-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[10px] uppercase tracking-wider self-start cursor-pointer shadow-xs"
                >
                  Refresh Page
                </button>
              </div>
            ),
            {
              toastId: 'pwa-version-outdated',
              autoClose: false,
              closeOnClick: false,
            }
          );
        }
      } catch (err) {
        console.debug('[PWA] Version check deferred:', err);
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleCheckId: number | undefined;

    const initialTimer = setTimeout(() => {
      if (typeof win.requestIdleCallback === 'function') {
        idleCheckId = win.requestIdleCallback(
          () => {
            void checkPwaVersion();
          },
          { timeout: 2500 }
        );
      } else {
        void checkPwaVersion();
      }
    }, 4000);
    const intervalTimer = setInterval(checkPwaVersion, 20 * 60 * 1000);

    return () => {
      isSubscribed = false;
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
      if (idleCheckId !== undefined && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleCheckId);
      }

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener(
          'controllerchange',
          handleControllerChange
        );
      }
    };
  }, []);

  // ─── Native Back Button Listener with Modal Dialog ───
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let activeBackButtonListener: any;

    const setupBackButtonListener = async () => {
      activeBackButtonListener = await CapApp.addListener(
        'backButton',
        ({ canGoBack }) => {
          const currentPath = window.location.pathname;
          const rootPaths = ['/', '/login', '/dashboard'];

          if (isExitModalOpenRef.current) {
            setIsExitModalOpen(false);
          } else if (!canGoBack || rootPaths.includes(currentPath)) {
            setIsExitModalOpen(true);
          } else {
            window.history.back();
          }
        }
      );
    };

    setupBackButtonListener();

    return () => {
      if (activeBackButtonListener) {
        activeBackButtonListener.remove();
      }
    };
  }, []);

  // ─── Real-Time Notifications Subscription (Re-binds when role resolves) ───
  useEffect(() => {
    if (!user?.id) return;
    const cleanup = useNotificationStore
      .getState()
      .subscribeRealtime(user.email, profileRole);
    return () => {
      cleanup();
    };
  }, [user?.id, user?.email, profileRole]);

  // ─── Web OAuth Relay Fallback for Mobile Web Browsers (Chrome Custom Tabs escape hatch) ───
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!isMobileDevice) return;

    const currentUrl = new URL(window.location.href);
    const code = currentUrl.searchParams.get('code');
    const hasHashTokens =
      window.location.hash.includes('access_token=') ||
      window.location.hash.includes('refresh_token=');

    if (code || hasHashTokens) {
      const searchAndHash = `${window.location.search}${window.location.hash}`;
      const customUrl = `com.wolfpalomar.gymmanagement://login${searchAndHash}`;
      const intentUrl = `intent://login${searchAndHash}#Intent;scheme=com.wolfpalomar.gymmanagement;package=com.wolfpalomar.gymmanagement;end`;

      setOauthRelayUrls({ customUrl, intentUrl });

      // Attempt custom scheme launch automatically first
      try {
        window.location.href = customUrl;
      } catch {}

      // Fallback intent scheme for Android Chrome Custom Tabs
      const timer = setTimeout(() => {
        try {
          window.location.href = intentUrl;
        } catch {}
      }, 300);

      return () => clearTimeout(timer);
    }
  }, []);

  // ─── Native Deep Link Listener for Google OAuth ───
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let activeListener: any;
    let browserCloseListener: any;

    // Listen for in-app browser closing to re-verify session state and release OAuth spinners
    Browser.addListener('browserFinished', async () => {
      try {
        await checkSession();
      } catch {}
      window.dispatchEvent(new CustomEvent('app:oauth-finished'));
    }).then((l) => {
      browserCloseListener = l;
    }).catch(() => {});

    const finalizeNativeOAuthSession = async (url: URL, sessionUser: any) => {
      await useAuthStore.getState().claimActiveSession(sessionUser.id);
      await swapNoemailWithGoogleIdentity(sessionUser).catch(() => {});
      await checkSession();
      window.dispatchEvent(new CustomEvent('app:oauth-finished'));

      const intent = url.searchParams.get('intent');
      const requestedNext = url.searchParams.get('next');
      const profile = useAuthStore.getState().profile;

      if (intent === 'link') {
        const nextRoute =
          requestedNext && requestedNext.startsWith('/')
            ? requestedNext
            : '/settings/personal-account';
        navigateApp(nextRoute, true);
        return;
      }

      sessionStorage.setItem('palomar_greeting_shown', 'true');
      const target =
        profile?.role === 'staff' ? '/cash-management' : '/dashboard';
      navigateApp(target, true);
    };

    const setupDeepLinkListener = async () => {
      activeListener = await CapApp.addListener('appUrlOpen', async (data) => {
        try {
          try {
            await Browser.close();
          } catch {
            // Already closed
          }

          const url = new URL(data.url);
          const code = url.searchParams.get('code');
          if (code) {
            markPendingNewLogin();
            const { data: sessionData, error } =
              await supabase.auth.exchangeCodeForSession(code);
            if (!error && sessionData?.session?.user) {
              await finalizeNativeOAuthSession(url, sessionData.session.user);
              return;
            }
          }

          const rawHash = url.hash.startsWith('#')
            ? url.hash.substring(1)
            : url.hash;
          const hashParams = new URLSearchParams(rawHash);

          const access_token =
            hashParams.get('access_token') ||
            url.searchParams.get('access_token');
          const refresh_token =
            hashParams.get('refresh_token') ||
            url.searchParams.get('refresh_token');

          if (access_token && refresh_token) {
            markPendingNewLogin();
            const { data: sessionData, error } = await supabase.auth.setSession({
              access_token,
              refresh_token,
            });

            if (!error && sessionData?.session?.user) {
              await finalizeNativeOAuthSession(url, sessionData.session.user);
              return;
            }
          }

          // Fallback: check if Supabase already persisted a session when redirected back cleanly
          await checkSession();
          window.dispatchEvent(new CustomEvent('app:oauth-finished'));
        } catch (err) {
          console.error('Failed to parse deep link URL payload:', err);
          window.dispatchEvent(new CustomEvent('app:oauth-finished'));
        }
      });
    };

    setupDeepLinkListener();

    return () => {
      if (activeListener?.remove) {
        activeListener.remove();
      }
      if (browserCloseListener?.remove) {
        browserCloseListener.remove();
      }
    };
  }, [checkSession]);

  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        {oauthRelayUrls ? (
          <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-[#0f1012] p-5 text-center">
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161920] p-7 shadow-2xl space-y-5">
              <div className="space-y-2">
                <h1 className="font-heading text-lg font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                  Google Sign-In Ready
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tap the button below to return directly to the Wolf Palomar app with your verified Google session.
                </p>
              </div>
              <div className="flex flex-col gap-2.5">
                <a
                  href={oauthRelayUrls.intentUrl}
                  onClick={() => {
                    setTimeout(() => {
                      try {
                        window.location.href = oauthRelayUrls.customUrl;
                      } catch {}
                    }, 150);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-(--color-primary) hover:bg-(--color-primary-hover) text-white font-heading font-bold text-xs uppercase tracking-widest shadow-md flex items-center justify-center"
                >
                  Open Wolf Palomar App
                </a>
                <button
                  type="button"
                  onClick={() => setOauthRelayUrls(null)}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  Continue in Web Browser Instead
                </button>
              </div>
            </div>
          </div>
        ) : (
          <AppRoutes />
        )}
        {/* Smart Toast Notification Layer (bottom-center mobile, bottom-right desktop, max 3 stacked, readable duration, deduped counts) */}
        <SmartToastHost />

        <WhatsNewModal />
        <OfflineStatus />
        <VersionUpdateManager />

        <Modal
          isOpen={isExitModalOpen}
          onClose={() => setIsExitModalOpen(false)}
          title="Exit App"
          className="max-w-xs text-center p-6"
        >
          <p className="text-sm font-body text-slate-600 dark:text-slate-400 mt-2">
            Are you sure you want to close the application?
          </p>
          <div className="flex gap-3 mt-4">
            <Button variant="secondary" onClick={() => setIsExitModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => CapApp.exitApp()}>
              Exit
            </Button>
          </div>
        </Modal>
      </AppErrorBoundary>
    </MotionConfig>
  );
};

export default App;