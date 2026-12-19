// src/components/layouts/SystemLayout.tsx
import React, {
  useState,
  useEffect,
  createContext,
  useContext,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useCashSessionStore } from '../../stores/useCashSessionStore';
import { supabase } from '../../lib/supabase/client';
import { OfflinePopup } from '../ui/OfflinePopup';
import { Topbar } from './Topbar';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { AppFooter } from './AppFooter';
import { TabLoader } from '../ui/TabLoader';
import { CashFloatModal } from '../../pages/cash/components/CashFloatModal';
import { ScannerPage } from '../../pages/scanner/ScannerPage';
import { BackupSafetyBanner } from '../ui/BackupSafetyBanner';
import { CashSessionClosedBanner } from '../ui/CashSessionClosedBanner';
import { EnvironmentNoticeBanner } from '../ui/EnvironmentNoticeBanner';
import { SystemGuideModal } from '../guide/SystemGuideModal';
import { getRouteVerticalIndex } from '../../constants/navigation';
import { useBatterySaver } from '../../hooks/useBatterySaver';
import { useModalDraftStore } from '../../stores/useModalDraftStore';
import { setNotificationNavigateHandler } from '../../lib/notificationScheduler';

interface TabLoadingContextType {
  startLoading: (id: string) => void;
  stopLoading: (id: string) => void;
  isOnline: boolean;
}

export const TabLoadingContext = createContext<TabLoadingContextType>({
  startLoading: () => {},
  stopLoading: () => {},
  isOnline: true,
});

export const useTabLoading = () => useContext(TabLoadingContext);

export const SystemLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const mainScrollRef = useRef<HTMLElement>(null);
  const logout = useAuthStore((state) => state.logout);
  const { isBatterySaver } = useBatterySaver();

  useEffect(() => {
    setNotificationNavigateHandler((route) => {
      navigate(route);
    });
    return () => {
      setNotificationNavigateHandler(null);
    };
  }, [navigate]);

  // ─── Intro Curtain Detection Helper ───
  const checkShouldPlayIntro = (): boolean => {
    if (typeof window === 'undefined') return false;

    // Do not replay if already marked completed in the active session
    if (sessionStorage.getItem('loginIntroDone') === '1') {
      return false;
    }

    const locState = location.state as {
      playIntro?: boolean;
      fromLogin?: boolean;
      loggedIn?: boolean;
    } | null;

    return Boolean(
      locState?.playIntro ||
      locState?.fromLogin ||
      locState?.loggedIn ||
      sessionStorage.getItem('playDashboardIntro') === 'true' ||
      sessionStorage.getItem('loginIntroDone') === '0' ||
      sessionStorage.getItem('loginIntroPlayed') === '1' ||
      sessionStorage.getItem('loginIntroPlayed') === 'true' ||
      sessionStorage.getItem('loginIntroPlayed') === 'pending'
    );
  };

  // ─── Direction-Aware Navigation Transition ───
  const prevNavPathRef = useRef(location.pathname);
  const [navTransition, setNavTransition] = useState<{
    direction: 'down' | 'up' | null;
    animKey: number;
  }>({
    direction: null,
    animKey: 0,
  });

  useEffect(() => {
    if (prevNavPathRef.current !== location.pathname) {
      const prevIdx = getRouteVerticalIndex(prevNavPathRef.current);
      const currIdx = getRouteVerticalIndex(location.pathname);

      let dir: 'down' | 'up' | null = null;
      if (prevIdx !== -1 && currIdx !== -1 && prevIdx !== currIdx) {
        dir = currIdx > prevIdx ? 'down' : 'up';
      }

      prevNavPathRef.current = location.pathname;
      setNavTransition((prev) => ({
        direction: dir,
        animKey: prev.animKey + 1,
      }));
    }
    useModalDraftStore.getState().clearRouteDraftsExcept(location.pathname);
  }, [location.pathname]);

  // ─── Global Live Cash Drawer Sync ───
  const loadActiveSession = useCashSessionStore(
    (state) => state.loadActiveSession
  );
  const loadHistory = useCashSessionStore((state) => state.loadHistory);
  const subscribeRealtime = useCashSessionStore(
    (state) => state.subscribeRealtime
  );

  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const isAdmin = Boolean(
    user?.email &&
    (user.email.toLowerCase() === 'wolfpalomargym@gmail.com' ||
      profile?.role === 'admin')
  );

  const profileActivationAttemptedRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (user?.id && profile?.status === 'pending') {
      if (profileActivationAttemptedRef.current === user.id) return;
      profileActivationAttemptedRef.current = user.id;

      const activateAccount = async () => {
        try {
          const { error: rpcError } = await supabase.rpc('activate_own_profile');
          if (!rpcError) {
            useAuthStore.setState((state) => ({
              profile: state.profile
                ? { ...state.profile, status: 'active' }
                : null,
            }));
          }
        } catch (err) {
          console.warn('Could not activate pending profile via RPC:', err);
        }
      };

      activateAccount();
    }
  }, [user?.id, profile?.status]);

  useEffect(() => {
    loadActiveSession();
    if (isAdmin) {
      loadHistory();
    }
    const unsubscribe = subscribeRealtime();
    return () => {
      unsubscribe();
    };
  }, [loadActiveSession, loadHistory, subscribeRealtime, isAdmin]);

  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutStarted, setLogoutStarted] = useState(false);
  const [logoutResting, setLogoutResting] = useState(false);

  // Initialize state based on whether the intro curtain should play
  const [slideOut, setSlideOut] = useState(() => !checkShouldPlayIntro());
  const [curtainHidden, setCurtainHidden] = useState(
    () => !checkShouldPlayIntro()
  );

  const [activeTasks, setActiveTasks] = useState<string[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const isTabLoading = activeTasks.length > 0;
  const hasMobileBottomActionBar =
    location.pathname.startsWith('/sales') ||
    location.pathname.startsWith('/logbook') ||
    location.pathname.startsWith('/members/list') ||
    location.pathname.startsWith('/reports') ||
    location.pathname.startsWith('/settings/database-backup') ||
    location.pathname.startsWith('/settings/user-management') ||
    location.pathname.startsWith('/settings/rates-and-payments') ||
    location.pathname.startsWith('/settings/gym-profile');

  // Scroll reset
  useEffect(() => {
    const forceScrollToTop = () => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = 0;
      }
      window.scrollTo(0, 0);
    };

    forceScrollToTop();
    const rafId = requestAnimationFrame(forceScrollToTop);
    return () => cancelAnimationFrame(rafId);
  }, [location.pathname]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Front-desk keyboard shortcuts: / or Ctrl+K focuses active search bar; Esc closes menu drawer or blurs active field
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.tagName === 'SELECT' ||
          target!.isContentEditable);

      if (e.key === 'Escape') {
        if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
          return;
        }
        if (isEditable && target) {
          target.blur();
        }
        return;
      }

      const isQuickSearchCombo =
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
        (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/');

      if (isQuickSearchCombo) {
        const searchEl = document.querySelector<HTMLInputElement>(
          'main input[type="search"], main input[placeholder*="Search" i], main input[placeholder*="Filter" i], main input[aria-label*="Search" i]'
        );
        if (searchEl && searchEl.offsetParent !== null) {
          e.preventDefault();
          searchEl.focus();
          searchEl.select?.();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileDrawerOpen]);

  const startLoading = useCallback((id: string) => {
    setActiveTasks((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const stopLoading = useCallback((id: string) => {
    setActiveTasks((prev) => prev.filter((t) => t !== id));
  }, []);

  const tabLoadingValue = useMemo(
    () => ({ startLoading, stopLoading, isOnline }),
    [startLoading, stopLoading, isOnline]
  );

  useEffect(() => {
    const playIntro = checkShouldPlayIntro();
    let hideTimer: ReturnType<typeof setTimeout>;

    if (playIntro) {
      setCurtainHidden(false);
      setSlideOut(false);

      // Give the browser time to paint frame 0 at translate-x-0 before transitioning
      const timer = setTimeout(() => {
        requestAnimationFrame(() => {
          setSlideOut(true);
        });

        // Mark intro completed so refreshes don't replay it
        sessionStorage.removeItem('playDashboardIntro');
        sessionStorage.setItem('loginIntroDone', '1');
        sessionStorage.removeItem('loginIntroPlayed');

        if (window.history.state) {
          window.history.replaceState({}, document.title);
        }
      }, 80);

      hideTimer = setTimeout(() => {
        setCurtainHidden(true);
      }, 1700);

      return () => {
        clearTimeout(timer);
        clearTimeout(hideTimer);
      };
    } else {
      setSlideOut(true);
      setCurtainHidden(true);
    }
  }, []);

  const handleLogout = async () => {
    sessionStorage.removeItem('loginIntroPlayed');
    sessionStorage.setItem('loginIntroDone', '0');
    sessionStorage.setItem('playDashboardIntro', 'true');
    sessionStorage.removeItem('cash_session_closed_banner_dismissed');

    if (isBatterySaver) {
      await logout();
      navigate('/login', { replace: true, state: { loggedOut: true } });
      return;
    }

    setIsLoggingOut(true);
    setLogoutStarted(false);
    setLogoutResting(false);
    setCurtainHidden(false);

    setTimeout(() => {
      setLogoutStarted(true);
    }, 20);

    setTimeout(() => {
      setLogoutResting(true);
    }, 1100);

    setTimeout(async () => {
      await logout();
      navigate('/login', { replace: true, state: { loggedOut: true } });
    }, 1800);
  };

  return (
    <TabLoadingContext.Provider value={tabLoadingValue}>
      <div className="relative h-[100dvh] overflow-hidden bg-slate-100/90 dark:bg-[#0b0e14] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-500 font-sans">

        {/* DEVELOPMENT-ONLY ENVIRONMENT NOTICE BANNER */}
        <EnvironmentNoticeBanner />
        {/* GLOBAL RESTORATION BANNER */}
        <BackupSafetyBanner />
        {/* CASH SESSION CLOSED NOTICE BANNER */}
        <CashSessionClosedBanner />

        {/* WORKSPACE & APPLICATION BODY */}
        <div className="relative flex-1 flex flex-row min-h-0 overflow-hidden">
          {/* TAB LOADING OVERLAY */}
          <TabLoader isVisible={isTabLoading} />

          {/* CASH FLOAT MODAL */}
          <CashFloatModal />

          {/* GLOBAL SMART SCANNER MODAL OVERLAY */}
          <ScannerPage />

          <OfflinePopup />

          {/* SIDEBAR */}
          <aside className="lg:relative lg:z-30 shrink-0 lg:shadow-[4px_0_24px_-4px_rgba(15,23,42,0.06)] dark:shadow-none lg:border-r border-slate-200/80 dark:border-slate-800/80">
            <Sidebar
              collapsed={desktopCollapsed}
              setCollapsed={setDesktopCollapsed}
              mobileOpen={mobileDrawerOpen}
              setMobileOpen={setMobileDrawerOpen}
              onLogout={handleLogout}
            />
          </aside>

          {/* RIGHT CONTAINER VIEWPORT */}
          <div
            className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative bg-[var(--bg-page,#f8fafc)] dark:bg-[#0d1117]"
            style={{ transform: 'translate3d(0, 0, 0)' }}
          >
            {/* Topbar */}
            <div className="relative z-20 shrink-0">
              <Topbar
                onMenuClick={() => setMobileDrawerOpen((prev) => !prev)}
              />
            </div>

            {/* Scrollable Main Content Pane */}
            <div className="flex-1 relative min-w-0 h-full flex flex-col min-h-0">
              <div className="pointer-events-none absolute top-0 left-0 right-0 h-3 bg-gradient-to-b from-slate-200/30 dark:from-black/20 to-transparent z-10" />

              <main
                ref={mainScrollRef}
                className={`flex-1 flex flex-col pt-1.5 sm:pt-2 md:pt-2 pb-2 lg:pb-2.5 px-2.5 sm:px-4 md:px-6 xl:px-8 2xl:px-10 overflow-y-auto overflow-x-hidden min-w-0 [touch-action:pan-y] [contain:layout_style] ${
                  isTabLoading
                    ? 'opacity-0 pointer-events-none'
                    : 'opacity-100 transition-opacity duration-300'
                }`}
              >
                <div
                  key={navTransition.animKey}
                  className={`max-w-[1600px] w-full mx-auto shrink-0 min-h-full lg:shrink lg:flex-1 flex flex-col min-w-0 lg:min-h-0 ${
                    isBatterySaver
                      ? ''
                      : navTransition.direction === 'down'
                        ? 'page-slide-down'
                        : navTransition.direction === 'up'
                          ? 'page-slide-up'
                          : ''
                  }`}
                >
                  <div className="flex-1 flex flex-col min-w-0 lg:min-h-0">
                    <Outlet />
                  </div>
                  {location.pathname.startsWith('/settings') && (
                    <AppFooter variant="system" />
                  )}
                  <div
                    aria-hidden="true"
                    className={`shrink-0 w-full pointer-events-none lg:hidden ${
                      hasMobileBottomActionBar
                        ? 'h-[calc(10rem+env(safe-area-inset-bottom,0px))] md:h-[calc(7.5rem+env(safe-area-inset-bottom,0px))]'
                        : 'h-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:h-[calc(6.75rem+env(safe-area-inset-bottom,0px))]'
                    }`}
                  />
                </div>
              </main>
            </div>
          </div>

          {/* MOBILE BOTTOM NAVIGATION */}
          <Navbar isMobileDrawerOpen={mobileDrawerOpen} />

          {/* GLOBAL SYSTEM GUIDE MODAL */}
          <SystemGuideModal />

          {/* SEAMLESS INTRO / OUTRO FLUIDISM CURTAIN */}
          {!curtainHidden && (
            <div
              className={`fixed inset-0 z-[16000] pointer-events-none will-change-transform transition-transform duration-[1500ms] ease-[cubic-bezier(0.77,0,0.175,1)] ${
                isLoggingOut
                  ? logoutStarted
                    ? 'translate-x-0 scale-x-[-1]'
                    : '-translate-x-[250%] scale-x-[-1]'
                  : slideOut
                    ? 'translate-x-[250%] scale-x-100'
                    : 'translate-x-0 scale-x-100'
              }`}
            >
              <div className="relative w-full h-full bg-[var(--bg-page,#f0f4f8)] bg-slate-100 dark:bg-[#0c0e12]">
                <div
                  className={`absolute top-0 right-full -translate-x-4 sm:-translate-x-10 h-full origin-right transition-transform duration-[1300ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    (isLoggingOut ? logoutResting : !slideOut)
                      ? 'scale-x-100'
                      : 'scale-x-[2.5] sm:scale-x-[8]'
                  }`}
                >
                  <div className="absolute top-0 right-8 sm:right-16 h-full w-8 sm:w-16 blur-xl sm:blur-2xl opacity-80 bg-gradient-to-l from-transparent to-blue-600 dark:to-blue-500" />
                  <div className="absolute top-0 right-5 sm:right-10 h-full w-4 sm:w-8 bg-[#123c73] dark:bg-[#1e3a8a] opacity-90" />
                  <div className="absolute top-0 right-2.5 sm:right-5 h-full w-3 sm:w-6 bg-[#2563eb] dark:bg-[#2563eb]" />
                  <div className="absolute top-0 right-1 sm:right-2 h-full w-2 sm:w-4 bg-[#60a5fa] dark:bg-[#3b82f6] shadow-[0_0_10px_rgba(59,130,246,0.8)] sm:shadow-[0_0_20px_rgba(59,130,246,0.8)]" />
                  <div className="absolute top-0 right-0 h-full w-0.5 sm:w-0.75 bg-white dark:bg-blue-100 shadow-[0_0_15px_rgba(255,255,255,1)] sm:shadow-[0_0_25px_rgba(255,255,255,1)] dark:shadow-[0_0_15px_rgba(147,197,253,1)] dark:sm:shadow-[0_0_25px_rgba(147,197,253,1)]" />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </TabLoadingContext.Provider>
  );
};

export default SystemLayout;
