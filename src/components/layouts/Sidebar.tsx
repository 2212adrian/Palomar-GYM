// src/components/layouts/Sidebar.tsx
import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  startTransition,
  memo,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  X,
  ChevronDown,
  LogOut,
  LayoutDashboard,
  Users,
  ShoppingBag,
  ClipboardList,
  Settings,
  Loader2,
  Wallet,
  Bell,
  HelpCircle,
  CheckCircle2,
  CloudDownload,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase/client';
import { logAudit } from '../../lib/supabase/audit';
import { isSuperAdmin } from '../../constants/auth';
import {
  useNotificationStore,
  formatBadgeCount,
} from '../../stores/useNotificationStore';
import { useGuideStore } from '../../stores/useGuideStore';
import { SIDEBAR_NAV_STRUCTURE } from '../../constants/navigation';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  getInstalledAppVersion,
  fetchLatestRelease,
  isNewerVersion,
} from '../../lib/appUpdateService';

// Package version retrieval matching Login.tsx reference
import pkg from '../../../package.json';

// Texture imports for background accent layers
import axiomTexture from '../../assets/textures/hexagons.svg';

import { SidebarProfileFlipper } from './SidebarProfileFlipper';
import { useCachedImage } from '../../lib/cacheUtils';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (c: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (o: boolean) => void;
  onLogout: () => void;
}

interface ChildItem {
  name: string;
  path: string;
  roles?: ('admin' | 'staff')[];
  badge?: string;
  notificationCount?: number;
  notificationColor?: 'red' | 'amber';
  description?: string;
}

interface MenuItem {
  name: string;
  section?: string;
  icon: React.ReactNode;
  roles?: ('admin' | 'staff')[];
  path?: string;
  notificationCount?: number;
  children?: ChildItem[];
}

// Memoized Avatar Sub-Component
const SidebarAvatar: React.FC<{
  path: string | null | undefined;
  updatedAt?: string | number | null;
  fallbackChar: string;
  isMini?: boolean;
}> = memo(({ path, updatedAt, fallbackChar, isMini }) => {
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const cleanStorageKey =
    path &&
    !path.startsWith('http://') &&
    !path.startsWith('https://') &&
    !path.startsWith('blob:') &&
    !path.startsWith('data:')
      ? `storage:avatars:${path.startsWith('/') ? path.slice(1) : path}`
      : undefined;

  useEffect(() => {
    let isMounted = true;
    const fetchSignedUrl = async () => {
      if (!path) {
        if (isMounted) setSrcUrl(null);
        return;
      }
      if (
        path.startsWith('http://') ||
        path.startsWith('https://') ||
        path.startsWith('blob:') ||
        path.startsWith('data:')
      ) {
        if (isMounted) setSrcUrl(path);
        return;
      }
      const cleanPath = path.startsWith('/') ? path.slice(1) : path;
      try {
        const { data, error } = await supabase.storage
          .from('avatars')
          .createSignedUrl(cleanPath, 86400);

        if (error || !data?.signedUrl) {
          const { data: pubData } = supabase.storage
            .from('avatars')
            .getPublicUrl(cleanPath);
          if (isMounted) setSrcUrl(pubData?.publicUrl || null);
        } else {
          if (isMounted) setSrcUrl(data.signedUrl);
        }
      } catch {
        const { data: pubData } = supabase.storage
          .from('avatars')
          .getPublicUrl(cleanPath);
        if (isMounted) setSrcUrl(pubData?.publicUrl || null);
      }
    };
    fetchSignedUrl();
    return () => {
      isMounted = false;
    };
  }, [path]);

  const cachedSrcUrl = useCachedImage(srcUrl, updatedAt, cleanStorageKey);

  if (cachedSrcUrl) {
    return (
      <img
        src={cachedSrcUrl}
        alt="Profile"
        loading="lazy"
        decoding="async"
        className="w-full h-full rounded-full object-cover relative z-10"
      />
    );
  }

  return (
    <div
      className={`w-full h-full rounded-full bg-(--color-primary) text-white flex items-center justify-center font-heading relative z-10 ${
        isMini ? 'text-[10px] font-black' : 'text-sm font-bold'
      }`}
    >
      {fallbackChar}
    </div>
  );
});

SidebarAvatar.displayName = 'SidebarAvatar';

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  onLogout,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile } = useAuthStore() as any;

  const isAdmin = isSuperAdmin(user?.email) || profile?.role === 'admin';
  const { openGuide } = useGuideStore();
  const [appVersion, setAppVersion] = useState<string>(pkg.version || '0.25.3');
  const [hasUpdate, setHasUpdate] = useState<boolean>(false);
  const [latestRemoteVersion, setLatestRemoteVersion] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const resolveVersionAndCheckUpdates = async () => {
      try {
        const info = await getInstalledAppVersion(pkg.version || '0.25.3');
        const currentVersion = info?.version || pkg.version || '0.25.3';
        if (isMounted) {
          setAppVersion(currentVersion);
        }

        const release = await fetchLatestRelease(currentVersion, 'android');
        if (isMounted && release) {
          setLatestRemoteVersion(release.version);
          if (isNewerVersion(release.version, currentVersion)) {
            setHasUpdate(true);
          } else {
            setHasUpdate(false);
          }
        }
      } catch {
        if (isMounted) {
          setHasUpdate(false);
        }
      }
    };

    if (!isAdmin) {
      return () => {
        isMounted = false;
      };
    }

    resolveVersionAndCheckUpdates();

    // Subscribe to realtime app release changes (Admins only)
    const releasesChannel = supabase
      .channel('sidebar_app_releases_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_releases' },
        () => {
          resolveVersionAndCheckUpdates();
        }
      )
      .subscribe();

    let stateListener: any;
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appStateChange', (state) => {
        if (state.isActive) {
          resolveVersionAndCheckUpdates();
        }
      }).then((handle) => {
        stateListener = handle;
      });
    }

    return () => {
      isMounted = false;
      supabase.removeChannel(releasesChannel);
      if (stateListener) {
        stateListener.remove();
      }
    };
  }, []);

   // Real-time Notification Store
  const {
    unreadBadgeCount,
    incidentUnreadCount,
    stockAlertsCount,
    expiringSubsCount,
    pendingCashApprovalsCount,
    toggleNotificationOpen,
    markBadgeSeen,
  } = useNotificationStore();

  // Accordion Expand States
  const [expandedMenu, setExpandedMenu] = useState<string | null>(null);
  const [mobileExpandedMenu, setMobileExpandedMenu] = useState<string | null>(
    null
  );
  const [collapsedFlyout, setCollapsedFlyout] = useState<{
    name: string;
    top: number;
    left: number;
  } | null>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);

  // Logout Confirmation States
  const [showLogoutConfirm, setShowLogoutConfirm] = useState<boolean>(false);
  const [showMobileLogoutConfirm, setShowMobileLogoutConfirm] =
    useState<boolean>(false);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);

  const logoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mobileLogoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // Close collapsed rail flyout when sidebar expands or route changes
  useEffect(() => {
    setCollapsedFlyout(null);
  }, [collapsed, location.pathname]);

  useEffect(() => {
    if (!collapsedFlyout) return;

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-mini-rail-trigger]')) return;
      if (flyoutRef.current && !flyoutRef.current.contains(target as Node)) {
        setCollapsedFlyout(null);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCollapsedFlyout(null);
    };

    const handleViewportChange = () => setCollapsedFlyout(null);

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [collapsedFlyout]);

  const isSettingsActive = useMemo(() => {
    const currentPath = location.pathname.toLowerCase();
    return (
      currentPath.startsWith('/settings') ||
      currentPath.startsWith('/system/account')
    );
  }, [location.pathname]);

  // Dynamically map navigation items from the canonical structure
  const navigationMenu: MenuItem[] = useMemo(() => {
    const isMemberSection = location.pathname.startsWith('/members');

    const getIcon = (type: string) => {
      switch (type) {
        case 'wallet':
          return (
            <Wallet className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
        case 'shoppingBag':
          return (
            <ShoppingBag className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
        case 'usersLogbook':
          return isMemberSection ? (
            <Users className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          ) : (
            <ClipboardList className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
        case 'dashboard':
          return (
            <LayoutDashboard className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
        case 'reports':
          return (
            <ClipboardList className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
        default:
          return (
            <ClipboardList className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          );
      }
    };

    const getNotificationCount = (key?: string) => {
      if (!isAdmin) return undefined;
      if (key === 'stockAlerts') return stockAlertsCount;
      if (key === 'expiringSubs') return expiringSubsCount;
      if (key === 'incidentUnread') return incidentUnreadCount;
      if (key === 'pendingCashApprovals') return pendingCashApprovalsCount;
      return undefined;
    };

    return SIDEBAR_NAV_STRUCTURE.map((item) => ({
      name: item.name,
      section: item.section,
      icon: getIcon(item.iconType),
      roles: item.roles,
      path: item.path,
      notificationCount: getNotificationCount(item.notificationKey),
      children: item.children?.map((child) => ({
        ...child,
        notificationCount: getNotificationCount(child.notificationKey),
      })),
    }));
   }, [
    location.pathname,
    isAdmin,
    incidentUnreadCount,
    stockAlertsCount,
    expiringSubsCount,
    pendingCashApprovalsCount,
  ]);

  const allowedMenu = useMemo(() => {
    const effectiveRole = isAdmin ? 'admin' : (profile?.role || 'staff');
    return navigationMenu
      .filter(
        (item) => !item.roles || item.roles.includes(effectiveRole)
      )
      .map((item) => {
        if (item.children) {
          return {
            ...item,
            children: item.children.filter(
              (child) =>
                !child.roles || child.roles.includes(effectiveRole)
            ),
          };
        }
        return item;
      })
      .filter(
        (item) => item.path || (item.children && item.children.length > 0)
      );
  }, [navigationMenu, profile, isAdmin]);

  const isPathActive = (childPath: string) => {
    const current = location.pathname.toLowerCase().replace(/\/$/, '');
    const target = childPath.toLowerCase().replace(/\/$/, '');
    return current === target;
  };

  useEffect(() => {
    const activeParent = allowedMenu.find((item) =>
      item.children?.some((child) => isPathActive(child.path))
    );
    if (activeParent) {
      setExpandedMenu(activeParent.name);
      setMobileExpandedMenu(activeParent.name);
    } else {
      setExpandedMenu(null);
      setMobileExpandedMenu(null);
    }
  }, [location.pathname, allowedMenu]);

  const lastNavTimeRef = useRef<number>(0);
  const pendingNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNavPathRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (pendingNavTimerRef.current) {
        clearTimeout(pendingNavTimerRef.current);
      }
    };
  }, []);

  const safeNavigate = useCallback(
    (targetPath: string, closeMobile = false) => {
      if (closeMobile) {
        setMobileOpen(false);
      }
      setCollapsedFlyout(null);

      const normalizedCurrent = location.pathname.toLowerCase().replace(/\/$/, '');
      const normalizedTarget = targetPath.toLowerCase().replace(/\/$/, '');
      if (normalizedCurrent === normalizedTarget) {
        return;
      }

      const now = Date.now();
      const elapsed = now - lastNavTimeRef.current;

      if (elapsed >= 110) {
        if (pendingNavTimerRef.current) {
          clearTimeout(pendingNavTimerRef.current);
          pendingNavTimerRef.current = null;
        }
        lastNavTimeRef.current = now;
        startTransition(() => {
          navigate(targetPath);
        });
      } else {
        // Coalesce rapid multi-button taps into the latest intended destination
        pendingNavPathRef.current = targetPath;
        if (pendingNavTimerRef.current) {
          clearTimeout(pendingNavTimerRef.current);
        }
        pendingNavTimerRef.current = setTimeout(() => {
          const finalPath = pendingNavPathRef.current;
          pendingNavPathRef.current = null;
          pendingNavTimerRef.current = null;
          if (finalPath) {
            lastNavTimeRef.current = Date.now();
            startTransition(() => {
              navigate(finalPath);
            });
          }
        }, 110 - elapsed);
      }
    },
    [location.pathname, navigate, setMobileOpen]
  );

  const handleLinkNavigation = useCallback(
    (
      e: React.MouseEvent<HTMLAnchorElement>,
      targetPath: string,
      closeMobile = false
    ) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      safeNavigate(targetPath, closeMobile);
    },
    [safeNavigate]
  );

  const handleParentMenuClick = (
    item: MenuItem,
    isMobile = false,
    e?: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (item.path && (!item.children || item.children.length === 0)) {
      safeNavigate(item.path, isMobile);
      return;
    }

    const visibleChildren = item.children || [];
    const activeChild = visibleChildren.find((child) =>
      isPathActive(child.path)
    );

    if (!isMobile && collapsed) {
      if (collapsedFlyout?.name === item.name) {
        setCollapsedFlyout(null);
        return;
      }

      if (e) {
        const rect = e.currentTarget.getBoundingClientRect();
        const estimatedHeight = 64 + visibleChildren.length * 64;
        const maxTop = Math.max(12, window.innerHeight - estimatedHeight - 16);
        const clampedTop = Math.min(Math.max(12, rect.top), maxTop);
        setCollapsedFlyout({
          name: item.name,
          top: clampedTop,
          left: rect.right + 12,
        });
      }
      return;
    }

    const currentExpanded = isMobile ? mobileExpandedMenu : expandedMenu;
    const setExpanded = isMobile ? setMobileExpandedMenu : setExpandedMenu;

    if (currentExpanded === item.name) {
      setExpanded(null);
    } else {
      setExpanded(item.name);
      if (!activeChild && visibleChildren[0]?.path) {
        safeNavigate(visibleChildren[0].path, false);
      }
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    try {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      if (currentUser) {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('username')
          .eq('id', currentUser.id)
          .maybeSingle();

        const goalName =
          profileData?.username || currentUser.email || 'Unknown User';

        await logAudit(
          'USER_LOGOUT',
          `User "${goalName}" logged out successfully.`,
          currentUser.id
        );
      }
    } catch (err) {
      console.warn('Could not register logout audit record:', err);
    } finally {
      onLogout();
    }
  };

  const triggerDesktopConfirm = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (showLogoutConfirm || isLoggingOut) return;

    setShowLogoutConfirm(true);
    if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
    logoutTimerRef.current = setTimeout(
      () => setShowLogoutConfirm(false),
      5000
    );
  };

  const cancelDesktopConfirm = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isLoggingOut) return;
    setShowLogoutConfirm(false);
    if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
  };

  const triggerMobileConfirm = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (showMobileLogoutConfirm || isLoggingOut) return;

    setShowMobileLogoutConfirm(true);
    if (mobileLogoutTimerRef.current)
      clearTimeout(mobileLogoutTimerRef.current);
    mobileLogoutTimerRef.current = setTimeout(
      () => setShowMobileLogoutConfirm(false),
      5000
    );
  };

  const cancelMobileConfirm = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isLoggingOut) return;
    setShowMobileLogoutConfirm(false);
    if (mobileLogoutTimerRef.current)
      clearTimeout(mobileLogoutTimerRef.current);
  };

  const handleOpenMobileNotifications = () => {
    setMobileOpen(false);
    markBadgeSeen();
    toggleNotificationOpen();
  };

  useEffect(() => {
    return () => {
      if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
      if (mobileLogoutTimerRef.current)
        clearTimeout(mobileLogoutTimerRef.current);
    };
  }, []);

  const fallbackCharacter =
    profile?.username?.[0]?.toUpperCase() ||
    user?.email?.[0]?.toUpperCase() ||
    'W';

  const guideTitle = isAdmin ? 'Admin Guide' : 'Staff Guide';

  return (
    <>
      {/* ─── DESKTOP SIDEBAR ─── */}
      <aside
        className="hidden lg:flex flex-col border-r border-slate-200/80 dark:border-white/5 bg-slate-100/70 dark:bg-[#0c0e12] h-full relative z-20 select-none shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.2,0,0,1)] transform-gpu will-change-[width]"
        style={{ width: collapsed ? '5.25rem' : '20rem' }}
      >
        <div
          className="absolute inset-0 opacity-[0.02] dark:opacity-[0.03] pointer-events-none rounded-r-2xl overflow-hidden"
          style={{
            backgroundImage: `url(${axiomTexture})`,
            backgroundSize: '180px',
          }}
        />

        {/* DESKTOP HEADER */}
        <div
          className={`transition-all duration-300 ease-in-out relative z-10 shrink-0 ${
            collapsed
              ? 'max-h-0 opacity-0 pointer-events-none overflow-hidden'
              : 'opacity-100'
          }`}
        >
          <div className="relative bg-white/80 dark:bg-[#12151c]/90 border-b border-slate-200/80 dark:border-white/10 p-3.5 shadow-xs backdrop-blur-md">
            {/* Signature Fluid Wave */}
            <div className="absolute top-0 right-0 md:right-auto md:left-0 w-36 h-20 pointer-events-none overflow-hidden select-none z-0 md:-scale-x-100">
              <svg
                viewBox="0 0 160 80"
                className="w-full h-full"
                preserveAspectRatio="none"
              >
                <path
                  d="M 25 0 C 65 0, 95 15, 110 38 C 125 60, 142 75, 160 80 L 160 0 Z"
                  className="fill-(--color-primary) opacity-85 dark:opacity-90 transition-colors duration-300"
                />
              </svg>
            </div>

            <div className="relative z-10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-black p-1 flex items-center justify-center border border-slate-700/60 shadow-xs shrink-0">
                    <img
                      src="/favicon.svg"
                      alt="Wolf Palomar Logo"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-heading text-xs font-black tracking-wider uppercase text-slate-900 dark:text-white leading-tight truncate">
                      WOLF PALOMAR GYM
                    </span>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[10px] leading-none font-mono font-bold text-slate-500 dark:text-slate-400 tracking-wider shrink-0">
                        v{appVersion}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          safeNavigate('/settings/system-updates', false);
                        }}
                        title={
                          hasUpdate
                            ? `New update available: v${latestRemoteVersion || ''} (Installed: v${appVersion}). Click to open System Information.`
                            : `System is up to date (v${appVersion}). Click to view system info.`
                        }
                        aria-label={
                          hasUpdate
                            ? 'New update available. Click to open System Information.'
                            : 'System is up to date. Click to open System Information.'
                        }
                        className={`inline-flex items-center justify-center gap-1 h-5 px-2 rounded-md text-[10px] leading-none font-heading font-black tracking-wider uppercase whitespace-nowrap transition-all cursor-pointer shadow-xs active:scale-95 border shrink-0 ${
                          hasUpdate
                            ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/40 hover:bg-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                        }`}
                      >
                        {hasUpdate ? (
                          <>
                            <CloudDownload className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>Update</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                            <span>Latest</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setCollapsed(true)}
                  aria-label="Collapse Sidebar"
                  title="Collapse Sidebar"
                  className="w-7 h-7 aspect-square p-0 rounded-full flex items-center justify-center bg-white/90 dark:bg-neutral-800 text-slate-600 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 shadow-xs hover:bg-slate-100 dark:hover:bg-neutral-700 hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>

              <SidebarProfileFlipper
                profile={profile}
                user={user}
                fallbackCharacter={fallbackCharacter}
                avatarElement={
                  <SidebarAvatar
                    path={
                      profile?.avatar_url || user?.user_metadata?.avatar_url
                    }
                    updatedAt={profile?.updated_at}
                    fallbackChar={fallbackCharacter}
                  />
                }
              />
            </div>
          </div>
        </div>

        {/* DESKTOP HEADER (COLLAPSED STATE) */}
        <div
          className={`flex flex-col items-center gap-3 border-b border-slate-200/80 dark:border-white/5 relative z-10 shrink-0 transition-all duration-300 ease-in-out ${
            collapsed
              ? 'p-3 max-h-44 opacity-100'
              : 'max-h-0 opacity-0 p-0 border-none pointer-events-none overflow-hidden'
          }`}
        >
          <button
            onClick={() => setCollapsed(false)}
            className="w-10 h-10 rounded-full flex items-center justify-center bg-white dark:bg-[#161920] hover:bg-slate-100 dark:hover:bg-[#1e232d] border border-slate-200/80 dark:border-white/10 text-slate-600 dark:text-slate-300 transition-all shadow-xs cursor-pointer shrink-0"
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="w-10 h-10 rounded-full border border-slate-200 dark:border-white/10 p-0.5 shrink-0 shadow-xs relative bg-slate-100 dark:bg-neutral-900 overflow-hidden">
            <SidebarAvatar
              path={profile?.avatar_url || user?.user_metadata?.avatar_url}
              updatedAt={profile?.updated_at}
              fallbackChar={fallbackCharacter}
              isMini={true}
            />
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              safeNavigate('/settings/system-updates', false);
            }}
            title={
              hasUpdate
                ? `New update available: v${latestRemoteVersion || ''} (Installed: v${appVersion}). Click to open System Information.`
                : `System is up to date (v${appVersion}). Click to check releases.`
            }
            aria-label={
              hasUpdate
                ? 'New update available. Click to open System Information.'
                : 'System is up to date. Click to open System Information.'
            }
            className={`w-7 h-7 aspect-square p-0 shrink-0 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 border ${
              hasUpdate
                ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-500 border-amber-500/40 hover:bg-amber-500/30'
                : 'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-500 border-emerald-500/25 hover:bg-emerald-500/20'
            }`}
          >
            {hasUpdate ? (
              <CloudDownload className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* ACCORDION NAVIGATION BUTTONS */}
        <nav className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5 relative z-10 font-heading">
          {allowedMenu.map((item, index) => {
            const visibleChildren = item.children || [];
            const isSingleItem = Boolean(
              item.path && visibleChildren.length === 0
            );
            const isSingleActive =
              isSingleItem && item.path ? isPathActive(item.path) : false;
            const isChildActive = visibleChildren.some((child) =>
              isPathActive(child.path)
            );
            const isExpanded = !collapsed && expandedMenu === item.name;

            return (
              <div key={index} className="space-y-1">
                {/* Subtle Section Header */}
                {!collapsed && item.section && (
                  <div className="pt-2.5 pb-1 px-1 flex items-center justify-between">
                    <span className="text-[9.5px] font-heading font-black tracking-widest text-slate-400 dark:text-slate-500 uppercase">
                      {item.section}
                    </span>
                    <span className="h-px flex-1 ml-3 bg-slate-200/70 dark:bg-white/5" />
                  </div>
                )}

                {isSingleItem && item.path ? (
                  <Link
                    to={item.path}
                    onClick={(e) => handleLinkNavigation(e, item.path!)}
                    className={`flex items-center text-xs tracking-wider uppercase transition-all duration-200 relative cursor-pointer group ${
                      collapsed
                        ? `w-11 h-11 mx-auto rounded-full justify-center p-0 shrink-0 border ${
                            isSingleActive
                              ? 'bg-(--color-primary) text-white border-transparent shadow-md font-black'
                              : 'bg-white text-slate-800 dark:bg-[#161920] dark:text-slate-300 border-slate-200/80 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-[#1e232d] shadow-xs'
                          }`
                        : `w-full h-[52px] px-4 rounded-[16px] justify-between border ${
                            isSingleActive
                              ? 'bg-[#123c73]/10 text-[#123c73] dark:bg-white/10 dark:text-white border-[#123c73]/30 dark:border-white/20 font-black shadow-xs'
                              : 'bg-white text-slate-800 hover:bg-slate-50 dark:bg-[#141720] dark:text-slate-200 dark:hover:bg-[#1c202c] border-slate-200/90 dark:border-white/5 shadow-xs'
                          }`
                    }`}
                    title={collapsed ? item.name : undefined}
                  >
                    <div className="flex items-center gap-3 shrink-0 min-w-0">
                      <span
                        className={
                          collapsed
                            ? isSingleActive
                              ? 'text-white'
                              : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
                            : isSingleActive
                              ? 'text-[#123c73] dark:text-white'
                              : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
                        }
                      >
                        {item.icon}
                      </span>
                      {!collapsed && (
                        <span className="whitespace-nowrap font-bold truncate">
                          {item.name}
                        </span>
                      )}
                    </div>

                    {!collapsed &&
                      item.notificationCount !== undefined &&
                      item.notificationCount > 0 && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-red-600 text-white text-[9.5px] font-heading font-black tracking-tight flex items-center justify-center shadow-xs shrink-0 border border-white/20">
                            {formatBadgeCount(item.notificationCount)}
                          </span>
                        </div>
                      )}

                    {collapsed &&
                      item.notificationCount !== undefined &&
                      item.notificationCount > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[8px] font-heading font-black flex items-center justify-center shadow-md border-2 border-white dark:border-[#161920]">
                          {formatBadgeCount(item.notificationCount)}
                        </span>
                      )}
                  </Link>
                ) : (
                  <div
                    className={`transition-all duration-200 rounded-[16px] overflow-hidden ${
                      isExpanded
                        ? 'bg-slate-200/60 dark:bg-[#10131b] shadow-sm border border-slate-300/80 dark:border-white/10'
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      data-mini-rail-trigger={collapsed ? item.name : undefined}
                      onClick={(e) => handleParentMenuClick(item, false, e)}
                      aria-expanded={
                        collapsed ? collapsedFlyout?.name === item.name : isExpanded
                      }
                      className={`flex items-center text-xs tracking-wider uppercase transition-all duration-200 relative cursor-pointer group outline-none focus:outline-none ${
                        collapsed
                          ? `w-11 h-11 mx-auto rounded-full justify-center p-0 shrink-0 border ${
                              isChildActive
                                ? 'bg-(--color-primary) text-white border-transparent shadow-md font-black'
                                : collapsedFlyout?.name === item.name
                                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/50 shadow-md ring-2 ring-blue-500/25'
                                  : 'bg-white text-slate-800 dark:bg-[#161920] dark:text-slate-300 border-slate-200/80 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-[#1e232d] shadow-xs'
                            }`
                          : `w-full h-[52px] px-4 justify-between border ${
                              isExpanded
                                ? 'rounded-t-[16px] rounded-b-none border-transparent bg-transparent text-slate-900 dark:text-white font-black'
                                : 'rounded-[16px] ' +
                                  (isChildActive
                                    ? 'bg-[#123c73]/10 text-[#123c73] dark:bg-white/10 dark:text-white border-[#123c73]/30 dark:border-white/20 font-black shadow-xs'
                                    : 'bg-white text-slate-800 hover:bg-slate-50 dark:bg-[#141720] dark:text-slate-200 dark:hover:bg-[#1c202c] border-slate-200/90 dark:border-white/5 shadow-xs')
                            }`
                      }`}
                      title={collapsed ? item.name : undefined}
                    >
                      <div className="flex items-center gap-3 shrink-0 min-w-0">
                        <span
                          className={
                            collapsed
                              ? isChildActive
                                ? 'text-white'
                                : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
                              : isExpanded || isChildActive
                                ? 'text-[#123c73] dark:text-white'
                                : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
                          }
                        >
                          {item.icon}
                        </span>
                        {!collapsed && (
                          <span className="whitespace-nowrap font-bold truncate">
                            {item.name}
                          </span>
                        )}
                      </div>

                      {!collapsed && (
                        <div className="flex items-center gap-2 shrink-0">
                          {item.notificationCount !== undefined &&
                            item.notificationCount > 0 && (
                              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-red-600 text-white text-[9.5px] font-heading font-black flex items-center justify-center shadow-xs">
                                {formatBadgeCount(item.notificationCount)}
                              </span>
                            )}

                          <ChevronDown
                            className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
                              isExpanded
                                ? 'rotate-180 text-slate-900 dark:text-white'
                                : 'text-slate-400'
                            }`}
                          />
                        </div>
                      )}

                      {collapsed &&
                        item.notificationCount !== undefined &&
                        item.notificationCount > 0 && (
                          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[8px] font-heading font-black flex items-center justify-center shadow-md border-2 border-white dark:border-[#161920]">
                            {formatBadgeCount(item.notificationCount)}
                          </span>
                        )}
                    </button>

                    {/* Submenu Accordion Container */}
                    {!collapsed && (
                      <div
                        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                          isExpanded
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <div className="p-2 space-y-1 border-t border-slate-200 dark:border-white/5 bg-slate-100/80 dark:bg-transparent rounded-b-[16px]">
                            {visibleChildren.map((child, cIdx) => {
                              const isActive = isPathActive(child.path);
                              return (
                                <Link
                                  key={cIdx}
                                  to={child.path}
                                  onClick={(e) =>
                                    handleLinkNavigation(e, child.path)
                                  }
                                  className={`block p-2.5 rounded-xl transition-all duration-200 border ${
                                    isActive
                                      ? 'bg-white dark:bg-white/10 border-slate-300/80 dark:border-white/20 shadow-xs'
                                      : 'hover:bg-slate-200/60 dark:hover:bg-neutral-800/60 border-transparent'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span
                                        className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                                          isActive
                                            ? 'bg-[#123c73] dark:bg-white shadow-[0_0_8px_rgba(18,60,115,0.4)] dark:shadow-[0_0_8px_rgba(255,255,255,0.8)] scale-125'
                                            : 'bg-slate-400 dark:bg-slate-600'
                                        }`}
                                      />
                                      <span
                                        className={`text-[11px] font-heading tracking-wider uppercase transition-colors truncate ${
                                          isActive
                                            ? 'text-[#123c73] dark:text-white font-black'
                                            : 'text-slate-700 dark:text-slate-300 font-bold'
                                        }`}
                                      >
                                        {child.name}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {child.notificationCount !== undefined &&
                                        child.notificationCount > 0 && (
                                          <span
                                            className={`min-w-[19px] h-[19px] px-1.5 rounded-full text-[9px] font-heading font-black tracking-tight flex items-center justify-center shadow-xs shrink-0 ${
                                              child.notificationColor ===
                                              'amber'
                                                ? 'bg-amber-500 text-white border border-amber-400/40'
                                                : 'bg-red-600 text-white border border-red-500/40 animate-pulse'
                                            }`}
                                          >
                                            {formatBadgeCount(
                                              child.notificationCount
                                            )}
                                          </span>
                                        )}

                                      {child.badge && (
                                        <span className="text-[7px] font-heading font-black tracking-widest px-1.5 py-0.5 bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/25 rounded-md shrink-0">
                                          {child.badge}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {child.description && (
                                    <p
                                      className={`font-sans normal-case text-[10.5px] font-normal mt-0.5 pl-4 leading-snug ${
                                        isActive
                                          ? 'text-slate-600 dark:text-slate-300'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {child.description}
                                    </p>
                                  )}
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* FOOTER ACTION CONTROLS */}
        <div
          className={`border-t border-slate-200/80 dark:border-white/5 mt-auto relative z-20 shrink-0 transition-all duration-300 ${
            collapsed ? 'p-3' : 'p-4'
          }`}
        >
          {collapsed ? (
            <div className="space-y-2.5 relative">
              <Link
                to="/settings"
                onClick={(e) => handleLinkNavigation(e, '/settings')}
                className={`w-11 h-11 mx-auto flex items-center justify-center rounded-full border transition-all cursor-pointer shadow-xs ${
                  isSettingsActive
                    ? 'bg-(--color-primary) text-white border-transparent shadow-md font-black'
                    : 'bg-white dark:bg-[#161920] border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1e232d]'
                }`}
                title="System Settings"
              >
                <Settings
                  className={`w-4 h-4 shrink-0 ${
                    isSettingsActive
                      ? 'text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
              </Link>

              <button
                type="button"
                onClick={() => openGuide()}
                title={guideTitle}
                aria-label={guideTitle}
                className="w-11 h-11 mx-auto flex items-center justify-center rounded-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/25 transition-all cursor-pointer shadow-xs active:scale-95"
              >
                <HelpCircle className="w-4 h-4 shrink-0" />
              </button>

              <div className="relative">
                <button
                  onClick={triggerDesktopConfirm}
                  aria-label="Logout"
                  title="Logout"
                  className="w-11 h-11 mx-auto flex items-center justify-center rounded-full bg-red-500/10 border border-red-500/20 text-red-500 hover:bg-red-500/20 dark:hover:bg-red-500/30 transition-all cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                </button>

                {showLogoutConfirm && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={cancelDesktopConfirm}
                    />
                    <div className="absolute left-full bottom-0 ml-3 z-50 flex items-center justify-between gap-3 rounded-[16px] bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-white/10 p-3 shadow-2xl font-heading text-xs tracking-wider whitespace-nowrap animate-in fade-in slide-in-from-left-2 duration-150">
                      <span className="text-[10px] font-black text-slate-900 dark:text-white mr-1">
                        {isLoggingOut ? 'PROCESSING...' : 'ARE YOU SURE?'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          disabled={isLoggingOut}
                          onClick={cancelDesktopConfirm}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-neutral-700 font-bold transition-all cursor-pointer text-[10px]"
                        >
                          NO
                        </button>
                        <button
                          disabled={isLoggingOut}
                          onClick={handleLogout}
                          className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold transition-all cursor-pointer text-[10px] flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          {isLoggingOut ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            'YES'
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div>
              {showLogoutConfirm ? (
                <div className="flex items-center justify-between rounded-[16px] bg-red-500/15 border border-red-500/35 text-red-500 w-full p-2.5 font-heading text-[10px] tracking-widest font-black transition-all">
                  <span className="text-[9px] mr-1 shrink-0">
                    {isLoggingOut ? 'PROCESSING...' : 'ARE YOU SURE?'}
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={isLoggingOut}
                      onClick={cancelDesktopConfirm}
                      className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-neutral-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 font-bold transition-all cursor-pointer text-[10px]"
                    >
                      NO
                    </button>
                    <button
                      disabled={isLoggingOut}
                      onClick={handleLogout}
                      className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold transition-all cursor-pointer text-[10px] flex items-center justify-center gap-1.5"
                    >
                      {isLoggingOut ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        'YES'
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Link
                    to="/settings"
                    onClick={(e) => handleLinkNavigation(e, '/settings')}
                    className={`flex-1 h-[50px] rounded-[16px] border transition-all flex items-center justify-center gap-1.5 font-heading text-[11px] tracking-widest font-black shadow-xs cursor-pointer ${
                      isSettingsActive
                        ? 'bg-(--color-primary) text-white border-transparent shadow-md'
                        : 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-slate-200 border-slate-200/90 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-[#1e232d]'
                    }`}
                  >
                    <Settings
                      className={`w-4 h-4 shrink-0 ${
                        isSettingsActive ? 'text-white' : 'text-slate-400'
                      }`}
                    />
                    <span>SETTINGS</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => openGuide()}
                    aria-label={guideTitle}
                    title={guideTitle}
                    className="w-12 h-12 shrink-0 rounded-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/25 flex items-center justify-center shadow-xs cursor-pointer active:scale-95 transition-all"
                  >
                    <HelpCircle className="w-4 h-4 shrink-0" />
                  </button>

                  <button
                    onClick={triggerDesktopConfirm}
                    className="flex-1 h-[50px] rounded-[16px] bg-red-500/10 dark:bg-[#161a22] text-red-600 dark:text-white border border-red-500/20 dark:border-red-600/80 hover:bg-red-500/20 dark:hover:bg-[#1f2430] dark:hover:border-red-500 transition-all flex items-center justify-center gap-1.5 font-heading text-[11px] tracking-widest font-black shadow-xs cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0 text-red-500 dark:text-red-400" />
                    <span>LOGOUT</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* DESKTOP SIDEBAR NAV PORTAL ANCHOR */}
        <div
          id="desktop-sidebar-nav-portal"
          className="absolute left-full top-0 bottom-0 pointer-events-none z-50 flex items-center"
        />
      </aside>

      {/* COLLAPSED MINI-RAIL FLYOUT SUBMENU */}
      {collapsed &&
        collapsedFlyout &&
        typeof document !== 'undefined' &&
        (() => {
          const flyoutMenu = allowedMenu.find(
            (m) => m.name === collapsedFlyout.name
          );
          if (!flyoutMenu?.children || flyoutMenu.children.length === 0) {
            return null;
          }

          return createPortal(
            <div
              ref={flyoutRef}
              style={{
                top: collapsedFlyout.top,
                left: collapsedFlyout.left,
              }}
              className="fixed z-[600] w-64 rounded-2xl bg-white dark:bg-[#141720] border border-slate-200/90 dark:border-white/15 shadow-2xl p-2 space-y-1.5 animate-fade-in hidden lg:block select-none"
              role="menu"
              aria-label={`${flyoutMenu.name} submenu`}
            >
              <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-slate-200/80 dark:border-white/10">
                <span className="text-[10px] font-heading font-black uppercase tracking-widest text-slate-900 dark:text-white">
                  {flyoutMenu.name}
                </span>
                <button
                  type="button"
                  onClick={() => setCollapsedFlyout(null)}
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Close submenu"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1">
                {flyoutMenu.children.map((child, cIdx) => {
                  const isActive = isPathActive(child.path);
                  return (
                    <Link
                      key={cIdx}
                      to={child.path}
                      onClick={(e) => handleLinkNavigation(e, child.path)}
                      role="menuitem"
                      className={`block p-2.5 rounded-xl transition-all border ${
                        isActive
                          ? 'bg-blue-600/10 dark:bg-white/10 border-blue-500/30 dark:border-white/20 shadow-xs'
                          : 'hover:bg-slate-100 dark:hover:bg-white/5 border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isActive
                                ? 'bg-blue-600 dark:bg-white scale-125'
                                : 'bg-slate-400 dark:bg-slate-600'
                            }`}
                          />
                          <span
                            className={`text-[11px] font-heading tracking-wider uppercase truncate ${
                              isActive
                                ? 'text-blue-700 dark:text-white font-black'
                                : 'text-slate-800 dark:text-slate-200 font-bold'
                            }`}
                          >
                            {child.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {child.notificationCount !== undefined &&
                            child.notificationCount > 0 && (
                              <span
                                className={`min-w-[19px] h-[19px] px-1.5 rounded-full text-[9px] font-heading font-black flex items-center justify-center shadow-xs ${
                                  child.notificationColor === 'amber'
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-red-600 text-white'
                                }`}
                              >
                                {formatBadgeCount(child.notificationCount)}
                              </span>
                            )}
                          {child.badge && (
                            <span className="text-[7px] font-heading font-black tracking-widest px-1.5 py-0.5 bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/25 rounded-md">
                              {child.badge}
                            </span>
                          )}
                        </div>
                      </div>

                      {child.description && (
                        <p className="font-sans text-[10.5px] mt-0.5 pl-4 leading-snug text-slate-500 dark:text-slate-400">
                          {child.description}
                        </p>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* ─── MOBILE DRAWER ─── */}
      <div
        className={`fixed inset-0 z-[500] lg:hidden ${
          mobileOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div
          onClick={() => setMobileOpen(false)}
          className={`absolute inset-0 bg-black/65 transition-opacity duration-200 ${
            mobileOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <aside
          className={`fixed top-0 right-0 bottom-0 w-[84vw] max-w-[300px] sm:max-w-[320px] bg-slate-100 dark:bg-[#0c0e12] border-l border-slate-200/80 dark:border-white/5 flex flex-col transition-transform duration-200 ease-out will-change-transform [contain:layout_style] shadow-2xl overflow-hidden ${
            mobileOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div
            className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05] pointer-events-none"
            style={{
              backgroundImage: `url(${axiomTexture})`,
              backgroundSize: '180px',
            }}
          />

          <div className="flex flex-col h-full relative z-10 min-h-0">
            {/* MOBILE HEADER */}
            <div className="relative bg-white/95 dark:bg-neutral-900/95 border-b border-slate-200/80 dark:border-white/10 p-4 shadow-xs">
              <div className="absolute top-0 left-0 -scale-x-100 w-28 h-16 pointer-events-none overflow-hidden select-none z-0">
                <svg
                  viewBox="0 0 160 80"
                  className="w-full h-full"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M 25 0 C 65 0, 95 15, 110 38 C 125 60, 142 75, 160 80 L 160 0 Z"
                    className="fill-(--color-primary) opacity-85 dark:opacity-90 transition-colors duration-300"
                  />
                </svg>
              </div>

              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-black p-1 flex items-center justify-center border border-slate-700/60 shadow-xs shrink-0">
                      <img
                        src="/favicon.svg"
                        alt="Wolf Palomar Logo"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex flex-col">
                      <span className="font-heading text-xs font-black tracking-wider uppercase text-slate-900 dark:text-white leading-tight">
                        WOLF PALOMAR GYM
                      </span>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-[10px] leading-none font-mono font-bold text-slate-500 dark:text-slate-400 tracking-wider shrink-0">
                          v{appVersion}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            safeNavigate('/settings/system-updates', true);
                          }}
                          title={
                            hasUpdate
                              ? `New update available: v${latestRemoteVersion || ''} (Installed: v${appVersion}). Tap to open System Information.`
                              : `System is up to date (v${appVersion}). Tap to check releases.`
                          }
                          aria-label={
                            hasUpdate
                              ? 'New update available. Tap to open System Information.'
                              : 'System is up to date. Tap to open System Information.'
                          }
                          className={`inline-flex items-center justify-center gap-1 h-5 px-2 rounded-md text-[10px] leading-none font-heading font-black tracking-wider uppercase whitespace-nowrap transition-all cursor-pointer shadow-xs active:scale-95 border shrink-0 ${
                            hasUpdate
                              ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/40 hover:bg-amber-500/30'
                              : 'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25 hover:bg-emerald-500/20'
                          }`}
                        >
                          {hasUpdate ? (
                            <>
                              <CloudDownload className="w-3 h-3 text-amber-500 shrink-0" />
                              <span>Update</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                              <span>Latest</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={handleOpenMobileNotifications}
                        aria-label="Notifications"
                        title="Notifications"
                        className="relative w-8 h-8 aspect-square p-0 rounded-full flex items-center justify-center bg-white/90 dark:bg-neutral-800 text-slate-700 dark:text-slate-100 border border-slate-200/80 dark:border-white/10 shadow-xs hover:bg-slate-100 dark:hover:bg-neutral-700 transition-all cursor-pointer shrink-0"
                      >
                        <Bell className="w-4 h-4" />
                        {unreadBadgeCount > 0 && (
                          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[8px] font-heading font-black flex items-center justify-center shadow-md border-2 border-white dark:border-[#161920]">
                            {formatBadgeCount(unreadBadgeCount)}
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      onClick={() => setMobileOpen(false)}
                      aria-label="Close Drawer"
                      title="Close Drawer"
                      className="w-8 h-8 aspect-square p-0 rounded-full flex items-center justify-center bg-white/90 dark:bg-neutral-800 text-slate-700 dark:text-slate-100 border border-slate-200/80 dark:border-white/10 shadow-xs hover:bg-slate-100 dark:hover:bg-neutral-700 transition-all cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </div>
                </div>

                <div className="h-px bg-gradient-to-r from-slate-200 via-slate-200/50 to-transparent dark:from-white/10 dark:via-white/5" />

                <SidebarProfileFlipper
                  profile={profile}
                  user={user}
                  fallbackCharacter={fallbackCharacter}
                  avatarElement={
                    <SidebarAvatar
                      path={
                        profile?.avatar_url || user?.user_metadata?.avatar_url
                      }
                      updatedAt={profile?.updated_at}
                      fallbackChar={fallbackCharacter}
                    />
                  }
                />
              </div>
            </div>

            {/* MOBILE NAV ITEMS */}
            <nav className="flex-1 min-h-0 overflow-y-auto space-y-2 p-3.5 pt-3 pb-6 font-heading">
              {allowedMenu.map((item, idx) => {
                const visibleChildren = item.children || [];
                const isSingleItem = Boolean(
                  item.path && visibleChildren.length === 0
                );
                const isSingleActive =
                  isSingleItem && item.path ? isPathActive(item.path) : false;
                const isChildActive = visibleChildren.some((child) =>
                  isPathActive(child.path)
                );
                const isMobileExpanded = mobileExpandedMenu === item.name;

                return (
                  <div key={idx} className="space-y-1">
                    {item.section && (
                      <div className="pt-2.5 pb-1 px-1 flex items-center justify-between">
                        <span className="text-[9.5px] font-heading font-black tracking-widest text-slate-400 dark:text-slate-500 uppercase">
                          {item.section}
                        </span>
                        <span className="h-px flex-1 ml-3 bg-slate-200/70 dark:bg-white/5" />
                      </div>
                    )}

                    {isSingleItem && item.path ? (
                      <Link
                        to={item.path}
                        onClick={(e) =>
                          handleLinkNavigation(e, item.path!, true)
                        }
                        className={`w-full min-h-[44px] py-2.5 px-3.5 rounded-xl flex items-center justify-between text-xs tracking-wider uppercase transition-all duration-200 border cursor-pointer ${
                          isSingleActive
                            ? 'bg-[#123c73]/10 text-[#123c73] dark:bg-white/10 dark:text-white border-[#123c73]/30 dark:border-white/20 font-black shadow-xs'
                            : 'bg-white text-slate-800 dark:bg-[#161920] dark:text-slate-200 border-slate-200/90 dark:border-white/5 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={
                              isSingleActive
                                ? 'text-[#123c73] dark:text-white'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {item.icon}
                          </span>
                          <span className="font-bold">{item.name}</span>
                        </div>

                        {item.notificationCount !== undefined &&
                          item.notificationCount > 0 && (
                            <div className="flex items-center gap-2">
                              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-red-600 text-white text-[9.5px] font-black tracking-tight flex items-center justify-center shadow-xs border border-white/20">
                                {formatBadgeCount(item.notificationCount)}
                              </span>
                            </div>
                          )}
                      </Link>
                    ) : (
                      <div
                        className={`transition-all duration-200 rounded-[16px] overflow-hidden ${
                          isMobileExpanded
                            ? 'bg-slate-200/60 dark:bg-[#10131b] shadow-sm border border-slate-300/80 dark:border-white/10'
                            : ''
                        }`}
                      >
                        <button
                          onClick={() => handleParentMenuClick(item, true)}
                          className={`w-full min-h-[44px] py-2.5 px-3.5 flex items-center justify-between text-xs tracking-wider uppercase transition-all duration-200 border cursor-pointer outline-none focus:outline-none ${
                            isMobileExpanded
                              ? 'rounded-t-xl rounded-b-none border-transparent bg-transparent text-slate-900 dark:text-white font-black'
                              : 'rounded-xl ' +
                                (isChildActive
                                  ? 'bg-[#123c73]/10 text-[#123c73] dark:bg-white/10 dark:text-white border-[#123c73]/30 dark:border-white/20 font-black shadow-xs'
                                  : 'bg-white text-slate-800 dark:bg-[#161920] dark:text-slate-200 border-slate-200/90 dark:border-white/5 shadow-xs')
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className={
                                isMobileExpanded || isChildActive
                                  ? 'text-[#123c73] dark:text-white'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              {item.icon}
                            </span>
                            <span className="font-bold">{item.name}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {item.notificationCount !== undefined &&
                              item.notificationCount > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center shadow-xs">
                                  {formatBadgeCount(item.notificationCount)}
                                </span>
                              )}
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-300 ${
                                isMobileExpanded
                                  ? 'rotate-180 text-slate-900 dark:text-white'
                                  : 'text-slate-400'
                              }`}
                            />
                          </div>
                        </button>

                        {/* Submenu Accordion Container */}
                        <div
                          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                            isMobileExpanded
                              ? 'grid-rows-[1fr] opacity-100'
                              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div className="p-2 space-y-1 border-t border-slate-200 dark:border-white/5 bg-slate-100/80 dark:bg-transparent rounded-b-[16px]">
                              {visibleChildren.map((child, cIdx) => {
                                const isActive = isPathActive(child.path);
                                return (
                                  <Link
                                    key={cIdx}
                                    to={child.path}
                                    onClick={(e) =>
                                      handleLinkNavigation(e, child.path, true)
                                    }
                                    className={`block p-2.5 rounded-xl transition-all duration-200 border ${
                                      isActive
                                        ? 'bg-white dark:bg-white/10 border-slate-300/80 dark:border-white/20 shadow-xs'
                                        : 'hover:bg-slate-200/60 dark:hover:bg-neutral-800/60 border-transparent'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <span
                                          className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                                            isActive
                                              ? 'bg-[#123c73] dark:bg-white shadow-[0_0_8px_rgba(18,60,115,0.4)] dark:shadow-[0_0_8px_rgba(255,255,255,0.8)] scale-125'
                                              : 'bg-slate-400 dark:bg-slate-600'
                                          }`}
                                        />
                                        <span
                                          className={`text-[11px] tracking-wider uppercase transition-colors truncate ${
                                            isActive
                                              ? 'text-[#123c73] dark:text-white font-black'
                                              : 'text-slate-700 dark:text-slate-300 font-bold'
                                          }`}
                                        >
                                          {child.name}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {child.notificationCount !==
                                          undefined &&
                                          child.notificationCount > 0 && (
                                            <span
                                              className={`min-w-[19px] h-[19px] px-1.5 rounded-full text-[9px] font-black tracking-tight flex items-center justify-center shadow-xs shrink-0 ${
                                                child.notificationColor ===
                                                'amber'
                                                  ? 'bg-amber-500 text-white border border-amber-400/40'
                                                  : 'bg-red-600 text-white border border-red-500/40'
                                              }`}
                                            >
                                              {formatBadgeCount(
                                                child.notificationCount
                                              )}
                                            </span>
                                          )}

                                        {child.badge && (
                                          <span className="text-[7px] font-black tracking-widest px-1.5 py-0.5 bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/25 rounded-md shrink-0">
                                            {child.badge}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {child.description && (
                                      <p
                                        className={`font-sans normal-case text-[10.5px] font-normal mt-0.5 pl-4 leading-snug ${
                                          isActive
                                            ? 'text-slate-600 dark:text-slate-300'
                                            : 'text-slate-500 dark:text-slate-400'
                                        }`}
                                      >
                                        {child.description}
                                      </p>
                                    )}
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* MOBILE FOOTER ACTIONS */}
            <div className="border-t border-slate-200/80 dark:border-white/5 p-3.5 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] mt-auto shrink-0 bg-slate-100 dark:bg-[#0c0e12]">
              {showMobileLogoutConfirm ? (
                <div className="w-full flex items-center justify-between p-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-500 font-heading text-[10px] tracking-widest font-black transition-all">
                  <span className="text-[9px]">
                    {isLoggingOut ? 'PROCESSING...' : 'ARE YOU SURE?'}
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={isLoggingOut}
                      onClick={cancelMobileConfirm}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-neutral-800 text-slate-700 dark:text-slate-300 font-bold text-[10px]"
                    >
                      NO
                    </button>
                    <button
                      disabled={isLoggingOut}
                      onClick={handleLogout}
                      className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[10px] flex items-center gap-1.5"
                    >
                      {isLoggingOut ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        'YES'
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Link
                    to="/settings"
                    onClick={(e) =>
                      handleLinkNavigation(e, '/settings', true)
                    }
                    className={`flex-1 h-11 rounded-xl border transition-all flex items-center justify-center gap-1.5 font-heading text-[11px] tracking-widest font-black shadow-xs cursor-pointer ${
                      isSettingsActive
                        ? 'bg-(--color-primary) text-white border-transparent shadow-md'
                        : 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-slate-200 border-slate-200/90 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-[#1e232d]'
                    }`}
                  >
                    <Settings
                      className={`w-4 h-4 ${
                        isSettingsActive ? 'text-white' : 'text-slate-400'
                      }`}
                    />
                    <span>SETTINGS</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      openGuide();
                    }}
                    aria-label={guideTitle}
                    title={guideTitle}
                    className="w-11 h-11 shrink-0 rounded-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/25 flex items-center justify-center shadow-xs cursor-pointer active:scale-95 transition-all"
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>

                  <button
                    onClick={triggerMobileConfirm}
                    className="flex-1 h-11 rounded-xl bg-red-500/10 dark:bg-[#161a22] text-red-600 dark:text-white border border-red-500/20 dark:border-red-600/80 hover:bg-red-500/20 dark:hover:bg-[#1f2430] dark:hover:border-red-500 transition-all flex items-center justify-center gap-1.5 font-heading text-[11px] tracking-widest font-black shadow-xs cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-red-500 dark:text-red-400" />
                    <span>LOGOUT</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
};

export default Sidebar;