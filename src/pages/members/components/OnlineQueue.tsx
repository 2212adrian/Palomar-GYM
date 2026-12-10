// src/pages/members/components/OnlineQueue.tsx
import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Clock,
  CheckSquare,
  XSquare,
  Eye,
  RefreshCw,
  X,
  Printer,
  ExternalLink,
  ShieldCheck,
  FileSignature,
  User,
  HeartHandshake,
  UserCheck,
  CheckCircle,
  Archive,
  RotateCcw,
  ShieldAlert,
  Copy,
  Check,
  Lock,
  Search,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'react-toastify';

// Import Shared UI Components & Hooks
import { Table } from '../../../components/ui/Table';
import type { Column } from '../../../components/ui/Table';
import { UndoToast, type UndoItem } from '../../../components/ui/UndoToast';
import { useResponsiveItemsPerPage } from '../../../lib/useResponsiveItemsPerPage';

// Import Types & Services
import { registrationService, settingsService } from '../memberService';
import { supabase } from '../../../lib/supabase/client';
import type { OnlineRegistration } from '../../../types/members';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { useAuthStore } from '../../../stores/authStore';
import { isSuperAdmin } from '../../../constants/auth';
import { useBatterySaver } from '../../../hooks/useBatterySaver';
import { buildPublicPortalUrl } from '../../../lib/appUrl';
import { escapeHtml, printHtmlInHiddenFrame } from '../../../lib/securityUtils';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

interface OnlineQueueProps {
  onApproveLaunchWizard: (reg: OnlineRegistration) => void;
}

// Helper Function: Calculate Age from Birthday
const calculateAge = (birthdayStr: string): number => {
  if (!birthdayStr) return 0;
  const birthDate = new Date(birthdayStr);
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && today.getDate() < birthDate.getDate())
  ) {
    age--;
  }
  return age >= 0 ? age : 0;
};

export const OnlineQueue: React.FC<OnlineQueueProps> = ({
  onApproveLaunchWizard,
}) => {
  const [queue, setQueue] = useState<OnlineRegistration[]>([]);
  const [archivedQueue, setArchivedQueue] = useState<OnlineRegistration[]>([]);
  const [selectedReg, setSelectedReg] = useState<OnlineRegistration | null>(
    null
  );
  const [showModalSignatures, setShowModalSignatures] =
    useState<boolean>(false);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [hasAttemptedArchivedRefresh, setHasAttemptedArchivedRefresh] =
    useState<boolean>(false);
  const [isRefreshingArchived, setIsRefreshingArchived] =
    useState<boolean>(false);
  const [mobileSearchQuery, setMobileSearchQuery] = useState<string>('');
  const [mobilePage, setMobilePage] = useState<number>(1);
  const [countdown, setCountdown] = useState<string>('');

  // Real-time calculation of countdown remaining until 12:00 AM Manila Time (GMT+8)
  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const manilaOffsetMs = 8 * 60 * 60 * 1000;
      const utcTime = now.getTime() + now.getTimezoneOffset() * 60 * 1000;
      const manilaLocalTime = new Date(utcTime + manilaOffsetMs);

      const manilaMidnightLocal = new Date(manilaLocalTime);
      manilaMidnightLocal.setHours(24, 0, 0, 0);

      const diffMs = manilaMidnightLocal.getTime() - manilaLocalTime.getTime();

      if (diffMs <= 0) {
        setCountdown('00h 00m 00s');
        return;
      }

      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

      const pad = (num: number) => String(num).padStart(2, '0');
      setCountdown(`${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  // Consolidated Multi-Stacked Rejection State
  const [stagedRejections, setStagedRejections] = useState<
    OnlineRegistration[]
  >([]);
  const stagedRejectionsRef = useRef<OnlineRegistration[]>([]);
  stagedRejectionsRef.current = stagedRejections;

  const itemsPerPage = useResponsiveItemsPerPage();
  const { isSessionOpen } = useCashSessionStore();
  const { profile, user } = useAuthStore();
  const isAdmin =
    isSuperAdmin(user?.email) ||
    (profile?.role || '').toLowerCase() === 'admin' ||
    (profile?.role || '').toLowerCase() === 'superadmin';
  const currentActor = profile?.username || user?.email || 'System';
  const { isBatterySaver } = useBatterySaver();

  // Online Registration Portal Enable/Disable Switch State
  const [isOnlineRegEnabled, setIsOnlineRegEnabled] = useState<boolean>(false);
  const [isLoadingRegStatus, setIsLoadingRegStatus] = useState<boolean>(true);
  const [isTogglingReg, setIsTogglingReg] = useState<boolean>(false);

  const effectiveOnlineRegOpen = isSessionOpen && isOnlineRegEnabled;

  const fetchRegStatus = useCallback(async () => {
    try {
      const status = await registrationService.getRegistrationGateStatus();
      setIsOnlineRegEnabled(status.session_open && status.enabled);
    } catch {
      // Preserve last known or closed default
    } finally {
      setIsLoadingRegStatus(false);
    }
  }, []);

  useEffect(() => {
    if (!isSessionOpen) {
      setIsOnlineRegEnabled(false);
    }
    fetchRegStatus();
  }, [isSessionOpen, fetchRegStatus]);

  useEffect(() => {
    const channel = supabase
      .channel(`online_reg_switch_sync_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_config' },
        () => {
          fetchRegStatus();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cash_sessions' },
        () => {
          fetchRegStatus();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchRegStatus]);

  const handleToggleOnlineRegistration = async () => {
    if (!isAdmin) {
      toast.error('Only Administrators can toggle Online Registration.');
      return;
    }

    if (!isSessionOpen) {
      setIsOnlineRegEnabled(false);
      toast.warning(
        'Cash drawer session is closed. Open a cash session before turning ON Online Registration.',
        { toastId: 'online-reg-session-closed' }
      );
      return;
    }

    const nextEnabled = !effectiveOnlineRegOpen;
    setIsTogglingReg(true);
    setIsOnlineRegEnabled(nextEnabled);

    try {
      const result = await registrationService.setRegistrationEnabled(nextEnabled);
      setIsOnlineRegEnabled(result.session_open && result.enabled);
      toast.success(
        result.enabled
          ? 'Online registration portal is now ON.'
          : 'Online registration portal is now OFF.',
        { toastId: 'online-reg-toggle-status' }
      );
    } catch (err: any) {
      setIsOnlineRegEnabled(!nextEnabled && isSessionOpen);
      await fetchRegStatus();
      toast.error(err?.message || 'Failed to update online registration status.');
    } finally {
      setIsTogglingReg(false);
    }
  };

  const fetchQueue = useCallback(async () => {
    setIsSyncing(true);
    try {
      const q = await registrationService.getQueue();
      setQueue(q);
    } catch (err: any) {
      console.error('Failed to fetch online queue:', err);
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const fetchArchived = useCallback(async () => {
    try {
      const arch = await registrationService.getArchived();
      setArchivedQueue(arch);
    } catch (err: any) {
      console.error('Failed to fetch archived queue:', err);
    }
  }, []);

  useEffect(() => {
    if (!selectedReg) {
      setShowModalSignatures(false);
    }
  }, [selectedReg]);

  useEffect(() => {
    fetchQueue();
    const interval = setInterval(
      () => {
        if (!document.hidden) {
          fetchQueue();
        }
      },
      isBatterySaver ? 120000 : 30000
    );
    return () => clearInterval(interval);
  }, [fetchQueue, isBatterySaver]);

  // Filter pending tickets excluding those currently staged in the Undo countdown
  const pendingRejectIds = useMemo(() => {
    return stagedRejections.map((r) => r.id);
  }, [stagedRejections]);

  const pendingQueue = useMemo(() => {
    return queue.filter(
      (q: OnlineRegistration) =>
        q.status === 'Pending' && !pendingRejectIds.includes(q.id)
    );
  }, [queue, pendingRejectIds]);

  const filteredMobileQueue = useMemo(() => {
    if (!mobileSearchQuery.trim()) return pendingQueue;
    const q = mobileSearchQuery.toLowerCase().trim();
    return pendingQueue.filter(
      (item) =>
        item.full_name?.toLowerCase().includes(q) ||
        item.id?.toLowerCase().includes(q) ||
        item.phone?.toLowerCase().includes(q) ||
        item.email?.toLowerCase().includes(q) ||
        item.parent_name?.toLowerCase().includes(q) ||
        item.emergency_contact_name?.toLowerCase().includes(q)
    );
  }, [pendingQueue, mobileSearchQuery]);

  const mobileItemsPerPage = 6;
  const totalMobilePages = Math.max(
    1,
    Math.ceil(filteredMobileQueue.length / mobileItemsPerPage)
  );

  const paginatedMobileQueue = useMemo(() => {
    const startIndex = (mobilePage - 1) * mobileItemsPerPage;
    return filteredMobileQueue.slice(startIndex, startIndex + mobileItemsPerPage);
  }, [filteredMobileQueue, mobilePage, mobileItemsPerPage]);

  // Handle Archive Action (Exempts ticket from daily midnight purge)
  const handleArchiveRegistration = async (reg: OnlineRegistration) => {
    if (!isAdmin) {
      toast.error('Only Administrators can archive registration tickets.');
      return;
    }
    try {
      await registrationService.archive(
        reg.id,
        'Archived by admin to prevent daily purge',
        currentActor
      );
      toast.success(
        `Archived ${reg.full_name} (${reg.id}). Exempt from daily purges.`
      );
      if (selectedReg?.id === reg.id) {
        setSelectedReg(null);
      }
      await fetchQueue();
    } catch (err: any) {
      toast.error(err.message || 'Failed to archive ticket.');
    }
  };

  // Handle Restore Action from Archived Tickets Modal
  const handleRestoreRegistration = async (reg: OnlineRegistration) => {
    if (!isAdmin) {
      toast.error('Only Administrators can restore registration tickets.');
      return;
    }
    try {
      await registrationService.restore(reg.id, currentActor);
      toast.success(`Restored ${reg.full_name} (${reg.id}) to active queue.`);
      await Promise.all([fetchQueue(), fetchArchived()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to restore ticket.');
    }
  };

  // ─── STACKABLE MULTI-UNDO REJECTION CONTROLLERS ───
  const handleInitiateReject = (reg: OnlineRegistration) => {
    if (!isAdmin) {
      toast.error('Only Administrators can reject online registration tickets.');
      return;
    }
    setStagedRejections((prev) => [...prev, reg]);
    if (selectedReg?.id === reg.id) {
      setSelectedReg(null);
    }
  };

  const handleConfirmReject = useCallback(
    async (id: string) => {
      const targetReg = stagedRejectionsRef.current.find((r) => r.id === id);
      if (!targetReg) return;

      try {
        await registrationService.reject(
          targetReg.id,
          'Staff Rejected via Queue',
          currentActor
        );
        toast.info(`Registration ticket for ${targetReg.full_name} rejected.`);
        await fetchQueue();
        if (selectedReg?.id === targetReg.id) {
          setSelectedReg(null);
        }
      } catch (err: any) {
        toast.error(err.message || 'Failed to reject registration.');
      } finally {
        setStagedRejections((prev) => prev.filter((r) => r.id !== id));
      }
    },
    [fetchQueue, selectedReg?.id, currentActor]
  );

  const handleUndoReject = (id: string) => {
    const targetReg = stagedRejectionsRef.current.find((r) => r.id === id);
    if (!targetReg) return;

    setStagedRejections((prev) => prev.filter((r) => r.id !== id));
    toast.success(`Restored ticket for ${targetReg.full_name} to queue.`);
  };

  const handleConfirmAll = () => {
    if (stagedRejectionsRef.current.length === 0) return;
    const itemsToCommit = [...stagedRejectionsRef.current];
    itemsToCommit.forEach((reg) => handleConfirmReject(reg.id));
  };

  const handleUndoAll = () => {
    if (stagedRejectionsRef.current.length === 0) return;
    const count = stagedRejectionsRef.current.length;
    setStagedRejections([]);
    toast.success(`Restored all ${count} pre-registration tickets to queue.`);
  };

  // Commit any pending rejections on unmount
  useEffect(() => {
    return () => {
      if (stagedRejectionsRef.current.length > 0) {
        stagedRejectionsRef.current.forEach((reg) => {
          registrationService
            .reject(reg.id, 'Staff Rejected via Queue', currentActor)
            .catch(console.error);
        });
      }
    };
  }, [currentActor]);

  const registrationPortalUrl = useMemo(() => buildPublicPortalUrl('/register'), []);

  const [copiedLink, setCopiedLink] = useState(false);

  const handleOpenRegistrationPortal = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: registrationPortalUrl });
        return;
      }
      const link = document.createElement('a');
      link.href = registrationPortalUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      toast.error('Unable to open registration portal link.');
    }
  };

  const handleCopyRegistrationLink = async () => {
    try {
      await navigator.clipboard.writeText(registrationPortalUrl);
      setCopiedLink(true);
      toast.success(`Copied: ${registrationPortalUrl}`);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      toast.error('Failed to copy link');
    }
  };

  const handlePrintPoster = async () => {
    const settings = await settingsService.load();
    const portalUrl = registrationPortalUrl;
    const qrImageSrc = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(portalUrl)}`;
    const monthlyPrice = Number(settings.monthly_plan_price || 0).toLocaleString();
    const yearlyPrice = Number(settings.yearly_plan_price || 0).toLocaleString();
    const yearlyCheckin = Number(settings.yearly_member_checkin_fee || 0).toLocaleString();

    await printHtmlInHiddenFrame(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Lobby Pre-Registration Poster - Wolf Palomar Gym</title>
          <style>
            @media print {
              body { margin: 0; padding: 0; background-color: #ffffff !important; }
              @page { size: portrait; margin: 0; }
            }
            body {
              margin: 0;
              padding: 40px;
              background-color: #ffffff;
              font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              min-height: calc(100vh - 80px);
              color: #0b1a30;
              text-align: center;
            }
            .border-wrap {
              border: 12px double #123c73;
              border-radius: 24px;
              padding: 45px 30px;
              max-width: 600px;
              width: 100%;
              display: flex;
              flex-direction: column;
              align-items: center;
              box-shadow: 0 10px 30px rgba(0,0,0,0.05);
            }
            .logo-header {
              font-size: 14px;
              font-weight: 900;
              letter-spacing: 5px;
              color: #1d4ed8;
              margin-bottom: 5px;
              text-transform: uppercase;
            }
            .headline {
              font-size: 30px;
              font-weight: 900;
              color: #123c73;
              margin: 0 0 10px 0;
              text-transform: uppercase;
              letter-spacing: 1px;
            }
            .sub-headline {
              font-size: 12px;
              color: #64748b;
              margin: 0 0 25px 0;
              font-weight: 500;
              line-height: 1.5;
            }
            .qr-frame {
              border: 2px solid #e2e8f0;
              border-radius: 20px;
              padding: 15px;
              background: #f8fafc;
              margin-bottom: 25px;
              box-shadow: inset 0 2px 8px rgba(0,0,0,0.02);
            }
            .qr-frame img {
              width: 220px;
              height: 220px;
              display: block;
            }
            .pricing-grid {
              display: grid;
              grid-template-columns: 1fr 1fr;
              gap: 15px;
              width: 100%;
              max-width: 500px;
              margin-bottom: 30px;
            }
            .plan-card {
              border: 1.5px solid rgba(18, 60, 115, 0.15);
              border-radius: 16px;
              padding: 15px;
              background-color: #fafbfc;
              text-align: center;
            }
            .plan-title {
              font-size: 10px;
              font-weight: 900;
              letter-spacing: 1px;
              color: #123c73;
              margin-bottom: 5px;
              text-transform: uppercase;
            }
            .plan-price {
              font-size: 24px;
              font-weight: 900;
              color: #1d4ed8;
              font-family: monospace;
            }
            .plan-benefits {
              font-size: 10px;
              color: #475569;
              margin-top: 5px;
              line-height: 1.4;
              font-weight: 500;
            }
            .instructions {
              text-align: left;
              max-width: 420px;
              width: 100%;
              margin: 0 auto;
              font-size: 11px;
              font-weight: 600;
              color: #334155;
            }
            .step {
              display: flex;
              align-items: center;
              gap: 12px;
              margin-bottom: 8px;
            }
            .step-number {
              width: 20px;
              height: 20px;
              background-color: #123c73;
              color: #ffffff;
              border-radius: 50%;
              display: flex;
              align-items: center;
              justify-content: center;
              font-size: 10px;
              font-weight: bold;
              flex-shrink: 0;
            }
            .footer-tag {
              font-size: 9px;
              color: #94a3b8;
              margin-top: 30px;
              text-transform: uppercase;
              letter-spacing: 2px;
              font-weight: 700;
            }
          </style>
        </head>
        <body>
          <div class="border-wrap">
            <div class="logo-header">WOLF PALOMAR FITNESS</div>
            <h1 class="headline">JOIN THE MEMBERSHIP!</h1>
            <p class="sub-headline">Pre-register using your own smartphone and proceed directly to payment checkout upon arrival.</p>
            
            <div class="qr-frame">
              <img src="${escapeHtml(qrImageSrc)}" alt="Registration QR Code" />
            </div>

            <div class="pricing-grid">
              <div class="plan-card">
                <div class="plan-title">Monthly Plan</div>
                <div class="plan-price">&#8369;${escapeHtml(monthlyPrice)}</div>
                <div class="plan-benefits">Unlimited gym entry<br>Valid for 30 consecutive days<br>&#8369;0 Check-In fee</div>
              </div>
              <div class="plan-card">
                <div class="plan-title">Yearly Plan</div>
                <div class="plan-price">&#8369;${escapeHtml(yearlyPrice)}</div>
                <div class="plan-benefits">Access key valid for 365 days<br>Reduced entry fee: &#8369;${escapeHtml(yearlyCheckin)} per visit<br>Ideal for casual lifters</div>
              </div>
            </div>

            <div class="instructions">
              <div class="step">
                <div class="step-number">1</div>
                <div>Scan this QR code using your smartphone camera.</div>
              </div>
              <div class="step">
                <div class="step-number">2</div>
                <div>Fill out and submit your membership details.</div>
              </div>
              <div class="step">
                <div class="step-number">3</div>
                <div>Approach the desk to confirm payment and activate your subscription.</div>
              </div>
            </div>

            <div class="footer-tag">WOLF PALOMAR FITNESS • EST. 2026</div>
            <div style="margin-top: 14px; font-size: 11px; font-family: monospace; color: #123c73; font-weight: bold; letter-spacing: 0.5px;">
              Portal Link: ${escapeHtml(portalUrl)}
            </div>
          </div>
        </body>
      </html>
    `);
  };

  const undoToastItems: UndoItem[] = useMemo(() => {
    return stagedRejections.map((reg) => ({
      id: reg.id,
      title: `${reg.full_name} (${reg.preferred_plan})`,
      type: 'general',
      customerName: reg.full_name,
      categoryOrPlan: reg.preferred_plan,
      extraInfo: `Ticket: ${reg.id} • ${reg.phone} • Age ${calculateAge(reg.birthday)}`,
      timestamp: reg.submitted_at,
    }));
  }, [stagedRejections]);

  // Table Columns Definition
  const columns: Column<OnlineRegistration>[] = [
    {
      key: 'full_name',
      header: 'Applicant / Ticket ID',
      sortable: true,
      render: (item) => {
        const age = calculateAge(item.birthday);
        const isMinor = age >= 12 && age < 18;
        const isRestricted = age < 12;

        return (
          <div className="flex items-center gap-3 py-1 text-left">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 flex items-center justify-center font-heading text-xs font-bold border border-slate-200 dark:border-white/5">
              {item.full_name[0]}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs block text-slate-900 dark:text-white">
                  {item.full_name}
                </span>
                {isRestricted ? (
                  <span className="text-[8px] font-mono bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 px-1.5 py-0.2 rounded font-bold">
                    RESTRICTED (&lt;12 YRS)
                  </span>
                ) : isMinor ? (
                  <span className="text-[8px] font-mono bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.2 rounded font-bold">
                    MINOR ({age} YRS)
                  </span>
                ) : (
                  <span className="text-[8px] font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-1.5 py-0.2 rounded font-bold">
                    ADULT ({age} YRS)
                  </span>
                )}
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block mt-0.5 leading-none">
                {item.id} • {item.gender}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'phone',
      header: 'Contact Details',
      render: (item) => (
        <div className="text-left leading-tight">
          <span className="font-mono text-xs font-bold block text-slate-800 dark:text-slate-200">
            {item.phone}
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate max-w-44 mt-0.5">
            {item.email || 'No Email'}
          </span>
        </div>
      ),
    },
    {
      key: 'preferred_plan',
      header: 'Preferred Plan',
      sortable: true,
      render: (item) => (
        <span className="font-sans font-bold text-xs text-emerald-600 dark:text-emerald-400 block">
          {item.preferred_plan}
        </span>
      ),
    },
    {
      key: 'parent_consent',
      header: 'Legal Verification',
      render: (item) => {
        if (item.parent_consent_required) {
          return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              <ShieldCheck className="w-3 h-3 text-amber-500 dark:text-amber-400" />{' '}
              Parent E-Consent
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-white/5">
            Self-Certified
          </span>
        );
      },
    },
    {
      key: 'submitted_at',
      header: 'Submitted',
      sortable: true,
      render: (item) => (
        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
          {new Date(item.submitted_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cellClassName: 'text-right min-w-[200px]',
      render: (item) => (
        <div className="flex items-center justify-end gap-1.5 select-none">
          <button
            onClick={() => setSelectedReg(item)}
            className="w-8 h-8 aspect-square p-0 flex items-center justify-center bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-full cursor-pointer transition-colors border border-slate-200 dark:border-white/5 shrink-0"
            title="Preview full ticket metadata"
          >
            <Eye className="w-4 h-4" />
          </button>

          {isAdmin && (
            <>
              <button
                onClick={() => handleArchiveRegistration(item)}
                className="w-8 h-8 aspect-square p-0 flex items-center justify-center bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-full border border-amber-500/20 cursor-pointer transition-colors shrink-0"
                title="Archive ticket (Exempts from daily 12:00 AM purge)"
              >
                <Archive className="w-4 h-4" />
              </button>

              <button
                onClick={() => handleInitiateReject(item)}
                className="w-8 h-8 aspect-square p-0 flex items-center justify-center bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-500 rounded-full border border-red-500/20 cursor-pointer transition-colors shrink-0"
                title="Reject submission"
              >
                <XSquare className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            onClick={() => {
              if (!isSessionOpen) {
                toast.warning(
                  'Cannot approve registration: Cash drawer session is closed. Open a cash session in Cash Management first.',
                  { toastId: 'queue-session-closed' }
                );
                return;
              }
              onApproveLaunchWizard(item);
            }}
            disabled={!isSessionOpen}
            title={
              !isSessionOpen
                ? 'Locked: Cash session is closed. Open a cash session to enroll members.'
                : 'Approve & Launch Enrollment Wizard'
            }
            className={`py-1.5 px-3 font-bold rounded-lg font-heading text-[9px] tracking-wider uppercase flex items-center gap-1 border-none transition-all shadow-xs ${
              !isSessionOpen
                ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-50 cursor-not-allowed'
                : 'bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer'
            }`}
          >
            {!isSessionOpen ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <CheckSquare className="w-3.5 h-3.5" />
            )}
            <span>Approve</span>
          </button>
        </div>
      ),
    },
  ];

  // Archived Tickets Columns Definition
  const archivedColumns: Column<OnlineRegistration>[] = [
    {
      key: 'full_name',
      header: 'Archived Applicant / ID',
      render: (item) => (
        <div className="text-left font-bold text-xs text-slate-900 dark:text-white">
          <span>{item.full_name}</span>
          <span className="text-[10px] text-slate-400 font-mono block font-normal">
            {item.id} • {item.phone}
          </span>
        </div>
      ),
    },
    {
      key: 'preferred_plan',
      header: 'Plan',
      render: (item) => (
        <span className="font-bold text-xs text-emerald-600">
          {item.preferred_plan}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: () => (
        <span className="text-[9px] font-mono font-bold bg-amber-500/10 text-amber-600 px-2 py-0.5 rounded border border-amber-500/20">
          ARCHIVED (Exempt from Purge)
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cellClassName: 'text-right',
      render: (item) => (
        <button
          onClick={() => handleRestoreRegistration(item)}
          className="px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/20 rounded-lg font-heading text-[9px] font-bold uppercase tracking-wider cursor-pointer flex items-center gap-1 justify-end ml-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Restore to Queue
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3.5 pb-4">
      {/* Unified Responsive Workspace Header, Portal Toggle & Action Toolbar */}
      <div className="bg-(--bg-card) border border-(--border-color) rounded-2xl p-3.5 sm:p-4 lg:p-5 space-y-3.5 select-none">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 pb-3.5 border-b border-(--border-color)">
          {/* Queue Title & Tabular Counter */}
          <div className="min-w-0 space-y-1 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-heading text-sm sm:text-base tracking-wider text-(--color-text) uppercase font-extrabold">
                Pre-Registration Queue
              </h3>
              <span className="font-mono text-[11px] font-bold tabular-nums text-blue-700 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-md">
                {pendingQueue.length} Pending
              </span>
            </div>
            <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
              Review incoming member applications and control public portal availability.
            </p>
          </div>

          {/* Public Portal Status & Switch Control */}
          <div
            className={`flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-xl border transition-colors w-full md:w-auto md:min-w-[300px] lg:min-w-[330px] shrink-0 ${
              effectiveOnlineRegOpen
                ? 'bg-emerald-500/8 border-emerald-500/30'
                : !isSessionOpen
                  ? 'bg-(--bg-page) border-(--border-color)'
                  : 'bg-amber-500/8 border-amber-500/25'
            }`}
          >
            <div className="min-w-0 text-left">
              <div className="flex items-center gap-1.5">
                <span className="font-heading text-[11px] font-bold uppercase tracking-wider text-(--color-text)">
                  Online Registration
                </span>
                {!isAdmin && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400">
                    <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Admin only</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-medium">
                {!isSessionOpen ? (
                  <>
                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      Locked · Session closed
                    </span>
                  </>
                ) : isLoadingRegStatus ? (
                  <span className="text-slate-400">Syncing portal state...</span>
                ) : effectiveOnlineRegOpen ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="text-emerald-600 dark:text-emerald-400 truncate">
                      Active · Accepting submissions
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    <span className="text-amber-600 dark:text-amber-400 truncate">
                      Paused · Submissions disabled
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`font-mono text-[11px] font-bold uppercase w-7 text-right tabular-nums ${
                  effectiveOnlineRegOpen
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {effectiveOnlineRegOpen ? 'ON' : 'OFF'}
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={effectiveOnlineRegOpen}
                aria-label="Toggle Online Registration"
                disabled={
                  !isAdmin || !isSessionOpen || isTogglingReg || isLoadingRegStatus
                }
                onClick={handleToggleOnlineRegistration}
                title={
                  !isAdmin
                    ? 'Only Administrators can turn Online Registration on or off'
                    : !isSessionOpen
                      ? 'Closed Cash Session: Open a cash session first to enable Online Registration'
                      : effectiveOnlineRegOpen
                        ? 'Turn OFF public Online Registration'
                        : 'Turn ON public Online Registration'
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  effectiveOnlineRegOpen
                    ? 'bg-emerald-500 border-emerald-600/30'
                    : 'bg-slate-300 dark:bg-zinc-700 border-slate-400/30 dark:border-white/10'
                } ${
                  !isAdmin || !isSessionOpen || isTogglingReg || isLoadingRegStatus
                    ? 'opacity-50 cursor-not-allowed'
                    : 'cursor-pointer'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    effectiveOnlineRegOpen ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Responsive Action Toolbar */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                fetchArchived();
                setIsArchiveModalOpen(true);
              }}
              className="h-10 px-3 border border-(--border-color) bg-(--bg-page) hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-1.5 text-[10px] font-heading tracking-wider uppercase font-bold transition-colors whitespace-nowrap shrink-0"
              title="View Archived Pre-Registration Tickets (Exempt from Daily Midnight Purges)"
            >
              <Archive className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Archived</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyRegistrationLink}
            className="h-10 px-3 border border-(--border-color) bg-(--bg-page) hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-1.5 text-[10px] font-heading tracking-wider uppercase font-bold transition-colors whitespace-nowrap shrink-0"
            title="Copy Public Pre-Registration Portal Link"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            )}
            <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenRegistrationPortal}
            className="h-10 px-3 border border-(--border-color) bg-(--bg-page) hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-1.5 text-[10px] font-heading tracking-wider uppercase font-bold transition-colors whitespace-nowrap shrink-0"
            title="Open Public Pre-Registration Form in new tab"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Open Form</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPoster}
            className="h-10 px-3 border border-(--border-color) bg-(--bg-page) hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-1.5 text-[10px] font-heading tracking-wider uppercase font-bold transition-colors whitespace-nowrap shrink-0"
            title="Print Lobby QR Registration Poster"
          >
            <Printer className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span>Print Poster</span>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchQueue();
              fetchRegStatus();
            }}
            disabled={isSyncing}
            className={`h-10 px-3.5 border border-(--border-color) bg-(--bg-page) hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-1.5 text-[10px] font-heading tracking-wider uppercase font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              isAdmin ? 'col-span-2 sm:col-span-1 sm:ml-auto' : 'sm:ml-auto'
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
            />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* 12:00 AM Manila Time Daily Retention Notice */}
      <div className="px-3.5 py-2.5 bg-amber-500/8 border border-amber-500/20 text-amber-800 dark:text-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs select-none">
        <div className="flex items-start sm:items-center gap-2 min-w-0 text-left">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-amber-500" />
          <span className="leading-snug font-medium">
            Unarchived pending tickets auto-clear daily at{' '}
            <strong>12:00 AM Manila Time</strong>.
          </span>
        </div>
        {countdown && (
          <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0 bg-amber-500/12 border border-amber-500/25 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Purge in: {countdown}</span>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {pendingQueue.length === 0 ? (
        <div className="py-10 px-6 text-center bg-(--bg-card) border border-(--border-color) rounded-2xl space-y-2">
          <Clock className="w-7 h-7 text-slate-400 mx-auto" />
          <h4 className="font-heading text-xs uppercase tracking-wider text-slate-700 dark:text-slate-200 font-bold">
            No Pending Registrations
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {!isSessionOpen
              ? 'Open a cash drawer session to enable the public portal and approve new applications.'
              : !effectiveOnlineRegOpen
                ? 'The public registration portal is currently paused. Turn the switch ON above to accept submissions.'
                : 'New self-service member registrations will appear here automatically.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile & Small Tablet Cards View (<768px) */}
          <div className="block md:hidden space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={mobileSearchQuery}
                onChange={(e) => {
                  setMobileSearchQuery(e.target.value);
                  setMobilePage(1);
                }}
                placeholder="Search pre-registrations..."
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                className="w-full min-h-[44px] pl-10 pr-10 py-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-(--color-text)"
              />
              {mobileSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSearchQuery('');
                    setMobilePage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 aspect-square p-0 flex items-center justify-center rounded-full hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0 transition-colors"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {paginatedMobileQueue.length === 0 ? (
              <div className="p-8 text-center bg-(--bg-card) border border-(--border-color) rounded-2xl text-xs text-slate-400">
                No tickets match your search.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paginatedMobileQueue.map((item) => {
                  const age = calculateAge(item.birthday);
                  const isMinor = age >= 12 && age < 18;
                  const isRestricted = age < 12;

                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-2xl bg-(--bg-card) border border-(--border-color) flex flex-col justify-between gap-3 text-left"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 flex items-center justify-center font-heading text-xs font-bold border border-slate-200 dark:border-white/5 shrink-0">
                              {item.full_name[0]}
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {item.full_name}
                              </h4>
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5 tabular-nums">
                                {item.id} · {item.gender}
                              </span>
                            </div>
                          </div>

                          <span className="font-semibold text-[11px] text-emerald-600 dark:text-emerald-400 shrink-0 text-right">
                            {item.preferred_plan}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[10px]">
                          {isRestricted ? (
                            <span className="font-mono bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 px-1.5 py-0.5 rounded-md font-bold tabular-nums">
                              RESTRICTED (&lt;12 YRS)
                            </span>
                          ) : isMinor ? (
                            <span className="font-mono bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded-md font-bold tabular-nums">
                              MINOR ({age} YRS)
                            </span>
                          ) : (
                            <span className="font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-1.5 py-0.5 rounded-md font-bold tabular-nums">
                              ADULT ({age} YRS)
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
                            {item.parent_consent_required ? (
                              <>
                                <ShieldCheck className="w-3 h-3 text-amber-500 shrink-0" />
                                <span>Parent Consent</span>
                              </>
                            ) : (
                              <span>Self-Certified</span>
                            )}
                          </span>

                          <span className="font-mono text-slate-400 ml-auto tabular-nums">
                            {new Date(item.submitted_at).toLocaleDateString(
                              'en-US',
                              {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              }
                            )}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-(--bg-page) border border-(--border-color) grid grid-cols-2 gap-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-semibold">
                              Phone
                            </span>
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-200 block truncate tabular-nums">
                              {item.phone}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-semibold">
                              Emergency
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block">
                              {item.emergency_contact_name ||
                                item.parent_name ||
                                'N/A'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-2 border-t border-(--border-color)">
                        <button
                          type="button"
                          onClick={() => setSelectedReg(item)}
                          className="h-10 px-2.5 flex-1 bg-(--bg-page) hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-700 dark:text-slate-200 rounded-xl cursor-pointer transition-colors border border-(--border-color) flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider"
                          title="Preview details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>

                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleArchiveRegistration(item)}
                              className="h-10 w-10 aspect-square p-0 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-full border border-amber-500/20 cursor-pointer transition-colors flex items-center justify-center shrink-0"
                              title="Archive ticket"
                            >
                              <Archive className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleInitiateReject(item)}
                              className="h-10 w-10 aspect-square p-0 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-500 rounded-full border border-red-500/20 cursor-pointer transition-colors flex items-center justify-center shrink-0"
                              title="Reject submission"
                            >
                              <XSquare className="w-4 h-4" />
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (!isSessionOpen) {
                              toast.warning(
                                'Cannot approve registration: Cash drawer session is closed. Open a cash session in Cash Management first.',
                                { toastId: 'queue-session-closed' }
                              );
                              return;
                            }
                            onApproveLaunchWizard(item);
                          }}
                          disabled={!isSessionOpen}
                          className={`h-10 px-3 font-bold rounded-xl font-heading text-[10px] tracking-wider uppercase flex items-center justify-center gap-1.5 border-none transition-colors shrink-0 ${
                            !isSessionOpen
                              ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-50 cursor-not-allowed'
                              : 'bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          {!isSessionOpen ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <CheckSquare className="w-3.5 h-3.5" />
                          )}
                          <span>Approve</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {totalMobilePages > 1 && (
              <div className="flex items-center justify-between pt-1 px-1">
                <button
                  type="button"
                  onClick={() => setMobilePage((p) => Math.max(1, p - 1))}
                  disabled={mobilePage === 1}
                  className="h-10 px-3.5 rounded-xl border border-(--border-color) bg-(--bg-card) text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  Page {mobilePage} of {totalMobilePages}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMobilePage((p) => Math.min(totalMobilePages, p + 1))
                  }
                  disabled={mobilePage === totalMobilePages}
                  className="h-10 px-3.5 rounded-xl border border-(--border-color) bg-(--bg-card) text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Tablet (768px+) & Desktop Table View */}
          <div className="hidden md:block p-3 bg-(--bg-card) border border-(--border-color) rounded-2xl overflow-hidden">
            <Table<OnlineRegistration>
              data={pendingQueue}
              columns={columns}
              searchKeys={[
                'full_name',
                'id',
                'phone',
                'email',
                'parent_name',
                'emergency_contact_name',
              ]}
              searchPlaceholder="Search pre-registrations by name, ID, phone, email..."
              itemsPerPage={itemsPerPage}
              loading={false}
            />
          </div>
        </>
      )}

      {/* Consolidated Multi-Stacked Undo Toast Notification */}
      <UndoToast
        items={undoToastItems}
        duration={5}
        onUndoItem={handleUndoReject}
        onConfirmItem={handleConfirmReject}
        onUndoAll={handleUndoAll}
        onConfirmAll={handleConfirmAll}
      />

      {/* ARCHIVED TICKETS RECYCLE BIN MODAL */}
      {isArchiveModalOpen &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsArchiveModalOpen(false);
            }}
            className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-fade-in font-body text-xs text-(--color-text)"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative modal-readable-surface bg-white dark:bg-[#17191c] border border-slate-300/90 dark:border-slate-700/80 rounded-3xl w-full max-w-2xl sm:max-w-3xl shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto text-left"
            >
              {/* Modal Header */}
              <div className="flex justify-between items-center border-b border-(--border-color) pb-3 select-none">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
                    <Archive className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-heading text-sm font-bold tracking-wider uppercase text-(--color-text)">
                      Archived Pre-Registration Tickets
                    </h3>
                    <span className="text-[10px] text-slate-400 font-mono block">
                      Permanent Ticket Storage • Exempt from Daily Purges
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsArchiveModalOpen(false)}
                  className="w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full bg-(--bg-page) border border-(--border-color) text-slate-400 hover:text-(--color-text) transition-colors cursor-pointer shrink-0"
                  title="Close modal"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Caution Banner */}
              <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex items-center gap-2.5 text-xs text-blue-600 dark:text-blue-400 font-medium">
                <ShieldAlert className="w-4 h-4 text-blue-500 shrink-0" />
                <span>
                  Archived tickets are permanently exempt from the daily 12:00
                  AM Manila Time automated purges.
                </span>
              </div>

              {/* Tickets Table / Empty State */}
              {archivedQueue.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400 border border-dashed border-(--border-color) rounded-2xl space-y-2">
                  <Archive className="w-8 h-8 text-slate-400 mx-auto opacity-50" />
                  <p className="font-semibold text-(--color-text)">
                    No archived pre-registration tickets found.
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Tickets manually archived by staff will appear here.
                  </p>
                  {!hasAttemptedArchivedRefresh && (
                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={isRefreshingArchived}
                        onClick={async () => {
                          setIsRefreshingArchived(true);
                          try {
                            await fetchArchived();
                          } finally {
                            setHasAttemptedArchivedRefresh(true);
                            setIsRefreshingArchived(false);
                          }
                        }}
                        className="px-4 py-1.5 bg-(--bg-input) hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-(--color-text) rounded-xl font-heading text-[10px] font-bold uppercase tracking-wider cursor-pointer border border-(--border-color) transition-all inline-flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            isRefreshingArchived ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {isRefreshingArchived ? 'Refreshing...' : 'Refresh'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-1 bg-(--bg-card) border border-(--border-color) rounded-2xl overflow-hidden shadow-xs">
                  <Table<OnlineRegistration>
                    data={archivedQueue}
                    columns={archivedColumns}
                    itemsPerPage={5}
                    loading={false}
                    searchKeys={['full_name', 'id', 'phone', 'email']}
                    searchPlaceholder="Search archived tickets by name, ID, phone..."
                  />
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* DETAILED PREVIEW MODAL */}
      {selectedReg &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedReg(null);
            }}
            className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-readable-surface bg-white dark:bg-[#17191c] border border-slate-300/90 dark:border-slate-700/80 p-6 rounded-3xl w-full max-w-xl shadow-2xl space-y-4 text-left max-h-[85vh] overflow-y-auto font-body"
            >
              {/* Modal Header */}
              <div className="flex justify-between items-center border-b border-(--border-color) pb-3 select-none">
                <div className="space-y-0.5">
                  <span className="text-[9px] font-mono text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full font-bold">
                    {selectedReg.id}
                  </span>
                  <h4 className="font-heading text-sm tracking-wider uppercase font-bold text-slate-900 dark:text-white">
                    Submission Registry Ticket
                  </h4>
                </div>
                <button
                  onClick={() => setSelectedReg(null)}
                  className="w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Applicant Details */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-(--border-color) pb-1">
                  <User className="w-3.5 h-3.5 text-blue-500" />
                  <span className="font-heading text-[10px] tracking-widest uppercase font-bold text-slate-500">
                    Applicant Personal Information
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-semibold">
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Full Name
                    </span>
                    <span className="text-slate-900 dark:text-white font-bold">
                      {selectedReg.full_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Phone Number
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedReg.phone}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Gender / Age
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {selectedReg.gender} •{' '}
                      {calculateAge(selectedReg.birthday)} Yrs Old
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Birthday
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedReg.birthday}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Email Address
                    </span>
                    <span className="text-slate-800 dark:text-slate-200 truncate block">
                      {selectedReg.email || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Preferred Plan
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-500 font-bold">
                      {selectedReg.preferred_plan}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Home Address
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {selectedReg.address}
                    </span>
                  </div>
                </div>
              </div>

              {/* Emergency Contact */}
              <div className="space-y-2 pt-2 border-t border-(--border-color)">
                <div className="flex items-center gap-2 pb-1">
                  <HeartHandshake className="w-3.5 h-3.5 text-rose-500" />
                  <span className="font-heading text-[10px] tracking-widest uppercase font-bold text-slate-500">
                    Emergency Contact
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs font-semibold">
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Contact Name
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {selectedReg.emergency_contact_name} (
                      {selectedReg.relationship || 'Contact'})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 uppercase text-[9px] block">
                      Emergency Phone
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedReg.emergency_contact_phone}
                    </span>
                  </div>
                </div>
              </div>

              {(selectedReg.parent_consent_required ||
                selectedReg.applicant_signature ||
                selectedReg.parent_signature) && (
                <div className="pt-2 border-t border-(--border-color)">
                  <div className="w-full p-4 rounded-2xl bg-slate-100/60 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-white/10 space-y-3.5 shadow-xs select-none">
                    <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-200/60 dark:border-white/10">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-4 h-4 text-emerald-500" />
                        </div>
                        <div className="min-w-0">
                          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white leading-tight truncate">
                            Parent / Legal Guardian Verification
                          </h5>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-normal leading-none mt-0.5">
                            E-Consent digitally verified and linked
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] font-bold font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 shrink-0">
                        <CheckCircle className="w-3 h-3 text-emerald-500" />
                        Verified
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-xl bg-white/80 dark:bg-zinc-800/40 border border-slate-200/60 dark:border-white/5">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                          Parent / Guardian
                        </span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block truncate mt-0.5">
                          {selectedReg.parent_name || 'N/A'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-white/80 dark:bg-zinc-800/40 border border-slate-200/60 dark:border-white/5">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                          Relationship
                        </span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block truncate mt-0.5">
                          {selectedReg.parent_relationship || 'N/A'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-white/80 dark:bg-zinc-800/40 border border-slate-200/60 dark:border-white/5">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                          Contact Phone
                        </span>
                        <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 block truncate mt-0.5">
                          {selectedReg.parent_phone || 'N/A'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                      <span className="flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                        <span>
                          Verified on{' '}
                          {selectedReg.consent_date
                            ? new Date(
                                selectedReg.consent_date
                              ).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })
                            : new Date().toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                        </span>
                      </span>
                      {selectedReg.parent_email && (
                        <span className="truncate max-w-45 text-[9px] text-slate-400">
                          {selectedReg.parent_email}
                        </span>
                      )}
                    </div>

                    {/* Render Digital Signatures ONLY if at least one signature exists */}
                    {Boolean(
                      selectedReg.applicant_signature ||
                      selectedReg.parent_signature
                    ) && (
                      <div className="pt-3 border-t border-(--border-color) space-y-2 select-none">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                            <FileSignature className="w-3.5 h-3.5 text-blue-500" />
                            <span>Digital Signatures</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setShowModalSignatures(!showModalSignatures)
                            }
                            className="px-2.5 py-1 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-lg text-[9px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors border border-slate-200 dark:border-white/5"
                          >
                            <Eye className="w-3.5 h-3.5 text-blue-500" />
                            <span>
                              {showModalSignatures
                                ? 'Hide Signatures'
                                : 'Show Signatures'}
                            </span>
                          </button>
                        </div>

                        {showModalSignatures && (
                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <div>
                              <span className="text-[9px] text-slate-500 dark:text-slate-400 font-bold uppercase mb-1 flex items-center gap-1">
                                <FileSignature className="w-3 h-3 text-blue-500" />{' '}
                                Applicant Signature
                              </span>
                              {selectedReg.applicant_signature ? (
                                <div className="p-1.5 bg-white dark:bg-zinc-950 rounded-xl border border-slate-300 dark:border-zinc-700 h-16 flex items-center justify-center">
                                  <img
                                    src={selectedReg.applicant_signature}
                                    alt="Applicant Signature"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                </div>
                              ) : (
                                <span className="text-[9px] text-slate-400 italic">
                                  No signature on file
                                </span>
                              )}
                            </div>

                            <div>
                              <span className="text-[9px] text-slate-500 dark:text-slate-400 font-bold uppercase mb-1 flex items-center gap-1">
                                <FileSignature className="w-3 h-3 text-emerald-500" />{' '}
                                Parent / Guardian Signature
                              </span>
                              {selectedReg.parent_signature ? (
                                <div className="p-1.5 bg-white dark:bg-zinc-950 rounded-xl border border-slate-300 dark:border-zinc-700 h-16 flex items-center justify-center">
                                  <img
                                    src={selectedReg.parent_signature}
                                    alt="Parent Signature"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                </div>
                              ) : (
                                <span className="text-[9px] text-slate-400 italic">
                                  No signature on file
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Submission Footer Metadata & Direct Action Buttons */}
              <div className="pt-2 border-t border-(--border-color) flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                <div>
                  <span>
                    Submitted:{' '}
                    {new Date(selectedReg.submitted_at).toLocaleString('en-US')}
                  </span>
                  {selectedReg.notes && (
                    <span className="italic block text-slate-400 mt-0.5">
                      Notes: {selectedReg.notes}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!isSessionOpen) {
                      toast.warning(
                        'Cannot approve registration: Cash drawer session is closed. Open a cash session in Cash Management first.',
                        { toastId: 'queue-preview-session-closed' }
                      );
                      return;
                    }
                    const regToApprove = selectedReg;
                    setSelectedReg(null);
                    onApproveLaunchWizard(regToApprove);
                  }}
                  disabled={!isSessionOpen}
                  title={
                    !isSessionOpen
                      ? 'Locked: Cash session is closed'
                      : 'Approve & Launch Enrollment Wizard'
                  }
                  className={`py-2 px-4 font-bold rounded-xl font-heading text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 border-none transition-all shadow-md shrink-0 ${
                    !isSessionOpen
                      ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-50 cursor-not-allowed'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer active:scale-95'
                  }`}
                >
                  {!isSessionOpen ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <CheckSquare className="w-3.5 h-3.5" />
                  )}
                  <span>Approve &amp; Enroll</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default OnlineQueue;
