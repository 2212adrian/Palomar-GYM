// src/pages/members/components/MemberProfileView.tsx

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, useTransform, animate } from 'motion/react';
import {
  X,
  ShieldAlert,
  UserCheck,
  UserX,
  Trash2,
  Lock,
  Pencil,
  Save,
  ShieldCheck,
  FileSignature,
  Receipt as ReceiptIcon,
  Eye,
  AlertOctagon,
  CreditCard,
  RefreshCw,
  User,
  Clock,
  QrCode,
  CalendarCheck,
  Camera,
  CheckCircle2,
  AlertTriangle,
  Check,
  Undo2,
  WifiOff,
  Zap,
} from 'lucide-react';
import { IntakeWizardModal } from './SubscriptionPlan';
import {
  memberService,
  subscriptionService,
  cardService,
  settingsService,
  getSynchronousInitialSettings,
  normalizeMemberFullName,
} from '../memberService';
import { sanitizeFilterValue } from '../../../lib/securityUtils';
import type {
  Member,
  Subscription,
  MemberCard,
  Receipt,
  AttendanceRecord,
  MembershipSettings,
} from '../../../types/members';
import { toast } from 'react-toastify';
import { Modal } from '../../../components/ui/Modal';
import {
  OfficialReceipt,
  type ReceiptData,
} from '../../../components/ui/OfficialReceipt';
import cardTemplateImg from '../../../assets/Member-Card-Template.webp';
import { useAuthStore } from '../../../stores/authStore';
import { isSuperAdmin } from '../../../constants/auth';
import { supabase } from '../../../lib/supabase/client';
import { Table, type Column } from '../../../components/ui/Table';
import { MemberAvatar, MemberPhotoModal } from './MemberAvatar';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { getServerNow } from '../../../lib/serverTime';

const parseFullName = (fullName: string) => {
  const clean = (fullName || '').trim();
  if (!clean) {
    return { lastName: '', firstName: '', middleInitial: '', suffix: '' };
  }

  const commonSuffixes = new Set([
    'JR',
    'JR.',
    'SR',
    'SR.',
    'II',
    'III',
    'IV',
    'V',
    'VI',
    'VII',
    'VIII',
    'IX',
    'X',
  ]);

  if (clean.includes(',')) {
    const parts = clean.split(',');
    const lastName = parts[0]?.trim() || '';
    const remainder = parts.slice(1).join(',').trim();
    const tokens = remainder.split(/\s+/).filter(Boolean);

    let suffix = '';
    if (
      tokens.length > 1 &&
      commonSuffixes.has(tokens[tokens.length - 1].toUpperCase())
    ) {
      suffix = tokens.pop() || '';
    }

    let middleInitial = '';
    if (
      tokens.length > 1 &&
      (tokens[tokens.length - 1].length <= 2 || tokens[tokens.length - 1].endsWith('.'))
    ) {
      middleInitial = tokens.pop()?.replace(/\./g, '') || '';
    }

    const firstName = tokens.join(' ');
    return { lastName, firstName, middleInitial, suffix };
  } else {
    const tokens = clean.split(/\s+/).filter(Boolean);
    let suffix = '';
    if (
      tokens.length > 1 &&
      commonSuffixes.has(tokens[tokens.length - 1].toUpperCase())
    ) {
      suffix = tokens.pop() || '';
    }

    let middleInitial = '';
    if (
      tokens.length > 2 &&
      (tokens[tokens.length - 1].length <= 2 || tokens[tokens.length - 1].endsWith('.'))
    ) {
      middleInitial = tokens.pop()?.replace(/\./g, '') || '';
    }

    let lastName = '';
    if (tokens.length > 1) {
      lastName = tokens.pop() || '';
    }

    const firstName = tokens.join(' ');
    return { lastName, firstName, middleInitial, suffix };
  }
};

const formatFullName = (
  lastName: string,
  firstName: string,
  middleInitial?: string,
  suffix?: string
): string => {
  const l = lastName.trim().toUpperCase();
  const f = firstName.trim().toUpperCase();
  const miClean = middleInitial?.trim().replace(/\./g, '').toUpperCase();
  const mi = miClean ? ` ${miClean}.` : '';
  const suff = suffix?.trim().toUpperCase() ? ` ${suffix.trim().toUpperCase()}` : '';
  if (!l && !f) return '';
  if (!l) return `${f}${mi}${suff}`;
  if (!f) return `${l}${mi}${suff}`;
  return `${l}, ${f}${mi}${suff}`;
};

interface MemberProfileViewProps {
  member: Member;
  onClose: () => void;
  onMutationSuccess: () => void;
}

export const MemberProfileView: React.FC<MemberProfileViewProps> = ({
  member,
  onClose,
  onMutationSuccess,
}) => {
  const { user, profile } = useAuthStore() as any;
  const { isSessionOpen } = useCashSessionStore();

  // Role resolution
  const role = useMemo<'admin' | 'staff'>(() => {
    if (isSuperAdmin(user?.email)) return 'admin';
    const r = String(profile?.role || '').toLowerCase();
    return r === 'admin' || r === 'superadmin' ? 'admin' : 'staff';
  }, [user, profile]);

  const isAdmin = role === 'admin';

  // Local state to keep UI updated dynamically
  const [localMember, setLocalMember] = useState<Member>(member);

// Network Connection State
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Suspended, Session & Network Check
  const isSuspended = localMember.status === 'Suspended';
  const isEnrollDisabled = !isSessionOpen || isSuspended || isOffline;

  const handleEnrollOrRenewClick = () => {
    if (isOffline) {
      toast.error(
        'Cannot enroll or renew subscription: No internet connection. Transactions and updates are restricted.',
        { toastId: 'offline-enroll-block' }
      );
      return;
    }
    if (isSuspended) {
      toast.error(
        'Cannot enroll or renew subscription: Member account is currently suspended. Activate member first.',
        { toastId: 'member-suspended-enroll-block' }
      );
      return;
    }
    if (!isSessionOpen) {
      toast.warning(
        'Cannot enroll or renew subscription: Cash drawer session is closed. Open a cash session in Cash Management first.',
        { toastId: 'cash-session-closed-enroll-block' }
      );
      return;
    }
    setIsWizardOpen(true);
  };

  const [activeTab, setActiveTab] = useState<
    'Overview' | 'Member Plans' | 'Cards' | 'Attendance & Notes'
  >('Overview');
  const [notes, setNotes] = useState(member.notes || '');

  // Custom Modal States
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [, setIsDigitalQrModalOpen] = useState(false);
  const [selectedReceiptData, setSelectedReceiptData] =
    useState<ReceiptData | null>(null);

  const [isWizardOpen, setIsWizardOpen] = useState(false);

  // Void Subscription Modal & Verification State
  const [isVoidModalOpen, setIsVoidModalOpen] = useState(false);
  const [targetVoidSub, setTargetVoidSub] = useState<Subscription | null>(null);
  const [voidReason, setVoidReason] = useState('Wrong membership selected');
  const [voidNotes, setVoidNotes] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [voidConfirmText, setVoidConfirmText] = useState('');
  const [isVerifyingVoid, setIsVerifyingVoid] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Check if current user has an assigned password
  const isGoogleOnly = useMemo(() => {
    if (!user) return false;
    const rawProviders = user.app_metadata?.providers;
    const singleProvider = user.app_metadata?.provider;
    const providers: string[] = Array.isArray(rawProviders)
      ? rawProviders
      : singleProvider
        ? [singleProvider]
        : [];
    const identities: any[] = user.identities || [];
    const hasEmail =
      providers.includes('email') ||
      identities.some((id: any) => id.provider === 'email');
    const isGoogle =
      providers.includes('google') ||
      identities.some((id: any) => id.provider === 'google');
    return isGoogle && !hasEmail;
  }, [user]);

  const [hasPassword, setHasPassword] = useState<boolean>(!isGoogleOnly);

  useEffect(() => {
    let isMounted = true;
    const checkPassword = async () => {
      if (!user) return;
      try {
        const { data, error } = await supabase.rpc('check_user_has_password');
        if (!error && typeof data === 'boolean' && isMounted) {
          setHasPassword(data);
          return;
        }
      } catch {}

      if (isMounted) {
        setHasPassword(!isGoogleOnly);
      }
    };
    checkPassword();
    return () => {
      isMounted = false;
    };
  }, [user, isGoogleOnly]);

  // Card Reissue & Unbind Modal States
  const [isReissueModalOpen, setIsReissueModalOpen] = useState(false);
  const [isUnbindModalOpen, setIsUnbindModalOpen] = useState(false);

  // Physical Card Claim & Undo Claim States
  const [isUndoClaimModalOpen, setIsUndoClaimModalOpen] = useState(false);
  const [isClaimingInProfile, setIsClaimingInProfile] = useState(false);
  const [isUndoingClaim, setIsUndoingClaim] = useState(false);

  const [settings, setSettings] =
    useState<MembershipSettings>(getSynchronousInitialSettings);
  const [isPayCardModalOpen, setIsPayCardModalOpen] = useState(false);
  const [payCardMethod, setPayCardMethod] = useState<'Cash' | 'GCash'>('Cash');
  const [payCardGcashRef, setPayCardGcashRef] = useState('');
  const cardFeeAmount = settings.card_printing_fee || 10;
  const [payCardAmountPaid, setPayCardAmountPaid] =
    useState<number>(cardFeeAmount);
  const [isPayingCard, setIsPayingCard] = useState(false);

  useEffect(() => {
    if (settings.card_printing_fee) {
      setPayCardAmountPaid(settings.card_printing_fee);
    }
  }, [settings.card_printing_fee]);

  // Desktop screen check for responsive drawer transitions & interaction modes
  const [isDesktop, setIsDesktop] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  useEffect(() => {
    const handleResize = () => {
      setIsDesktop(window.innerWidth >= 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Zero-lag compositor-only pullable height state (Mobile touch screens only)
  const getRestingSheetY = () =>
    typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.3) : 240;

  const [isSheetExpanded, setIsSheetExpanded] = useState<boolean>(false);
  const sheetY = useMotionValue<number>(
    typeof window !== 'undefined' && window.innerWidth < 640
      ? window.innerHeight || 800
      : 0
  );
  const sheetFooterY = useTransform(sheetY, (v) => {
    const restingY = getRestingSheetY();
    return -Math.min(Math.max(0, v), restingY);
  });
  const isDraggingSheetRef = useRef<boolean>(false);
  const pointerStartYRef = useRef<number>(0);
  const startSheetYRef = useRef<number>(getRestingSheetY());
  const hasMovedRef = useRef<boolean>(false);

  // Smooth spring entry to 70% height on mobile mount, and zero offset when switching to desktop
  useEffect(() => {
    if (isDesktop) {
      sheetY.set(0);
      setIsSheetExpanded(true);
      return;
    }
    const targetY = getRestingSheetY();
    setIsSheetExpanded(false);
    const controls = animate(sheetY, targetY, {
      type: 'spring',
      damping: 30,
      stiffness: 340,
      mass: 0.85,
    });
    return () => controls.stop();
  }, [isDesktop, sheetY]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isDesktop) return;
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

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingSheetRef.current) return;
    const deltaY = e.clientY - pointerStartYRef.current; // Moving DOWN = positive deltaY

    if (Math.abs(deltaY) > 4) {
      hasMovedRef.current = true;
    }

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const maxDragY = Math.round(screenH * 0.85);
    const nextY = Math.max(0, Math.min(maxDragY, startSheetYRef.current + deltaY));
    // Pure compositor transform update: zero React re-renders or DOM height reflows
    sheetY.set(nextY);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDraggingSheetRef.current) return;
    isDraggingSheetRef.current = false;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const currentY = sheetY.get();
    const restingY = Math.round(screenH * 0.3);

    // Quick tap without dragging: toggle between 70% resting and 100% expanded
    if (!hasMovedRef.current) {
      const expanding = currentY > screenH * 0.12;
      const targetY = expanding ? 0 : restingY;
      setIsSheetExpanded(expanding);
      animate(sheetY, targetY, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    const visiblePercent = ((screenH - currentY) / screenH) * 100;

    // Pulling below 55% dismisses the sheet cleanly
    if (visiblePercent < 55) {
      animate(sheetY, screenH, {
        duration: 0.18,
        ease: 'easeIn',
      }).then(() => {
        onClose();
      });
      return;
    }

    // Pulling near the top (> 90%) snaps to full screen
    if (visiblePercent > 90) {
      setIsSheetExpanded(true);
      animate(sheetY, 0, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    // Snap cleanly back to resting detent so the footer stays aligned at the viewport bottom
    setIsSheetExpanded(false);
    animate(sheetY, restingY, {
      type: 'spring',
      damping: 30,
      stiffness: 360,
      mass: 0.85,
    });
  };

  // Inline Profile Edit State
  const parsedName = useMemo(
    () => parseFullName(localMember.full_name || ''),
    [localMember.full_name]
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editLastName, setEditLastName] = useState(parsedName.lastName);
  const [editFirstName, setEditFirstName] = useState(parsedName.firstName);
  const [editMiddleInitial, setEditMiddleInitial] = useState(parsedName.middleInitial);
  const [editSuffix, setEditSuffix] = useState(parsedName.suffix);
  const [editPhone, setEditPhone] = useState(member.phone || '');
  const [editEmail, setEditEmail] = useState(member.email || '');
  const [editGender, setEditGender] = useState(member.gender || 'Male');
  const [editBirthday, setEditBirthday] = useState(member.birthday || '');
  const [editAddress, setEditAddress] = useState(member.address || '');
  const [editEmergencyName, setEditEmergencyName] = useState(
    member.emergency_contact_name || ''
  );
  const [editRelationship, setEditRelationship] = useState(
    member.relationship || ''
  );
  const [editEmergencyPhone, setEditEmergencyPhone] = useState(
    member.emergency_contact_phone || ''
  );
  const [showSignatures, setShowSignatures] = useState(false);
  const [signaturesData, setSignaturesData] = useState<{
    applicant: string | null;
    parent: string | null;
  } | null>(null);
  const [isLoadingSignatures, setIsLoadingSignatures] = useState<boolean>(false);

  // Caching helpers for digital signatures
  const getCachedSignatures = (
    memberId: string
  ): { applicant: string | null; parent: string | null } | null => {
    if (!memberId) return null;
    try {
      const raw = localStorage.getItem('palomar_member_signatures_cache_v1');
      if (!raw) return null;
      const cache = JSON.parse(raw);
      const entry = cache[memberId] || cache[memberId.toLowerCase()];
      if (entry) {
        return {
          applicant: entry.applicant ?? null,
          parent: entry.parent ?? null,
        };
      }
    } catch {}
    return null;
  };

  const setCachedSignatures = (
    memberId: string,
    applicant: string | null,
    parent: string | null
  ) => {
    if (!memberId) return;
    try {
      const raw = localStorage.getItem('palomar_member_signatures_cache_v1');
      const cache = raw ? JSON.parse(raw) : {};
      cache[memberId] = {
        applicant,
        parent,
        cached_at: new Date().toISOString(),
      };
      localStorage.setItem(
        'palomar_member_signatures_cache_v1',
        JSON.stringify(cache)
      );
    } catch (e) {
      console.warn('Failed to cache member signatures:', e);
    }
  };

  // Supabase Async Collections State
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [cards, setCards] = useState<MemberCard[]>([]);
  const [selectedCardFormat, setSelectedCardFormat] = useState<'QR' | 'Manual'>(
    'QR'
  );

  const loadProfileCollections = async () => {
    try {
      const [subsData, cardData, { data: rcptsData }, { data: attData }] =
        await Promise.all([
          subscriptionService.getByMemberId(localMember.member_id),
          cardService.getByMemberId(localMember.member_id),
          supabase
            .from('receipts')
            .select('*')
            .eq('member_id', localMember.member_id)
            .order('created_at', { ascending: false }),
          supabase
            .from('attendance')
            .select('*')
            .eq('member_id', localMember.member_id)
            .order('check_in_time', { ascending: false }),
        ]);

      const loadedSubs = subsData || [];
      setSubscriptions(loadedSubs);
      setCards(cardData ? [cardData] : []);
      setReceipts((rcptsData || []) as Receipt[]);
      setAttendance((attData || []) as AttendanceRecord[]);

      // Ensure parent info is populated if not yet loaded
      if (!localMember.parent_name) {
        const safeId = sanitizeFilterValue(localMember.id);
        const safeMemberId = sanitizeFilterValue(localMember.member_id);
        const orFilter = [
          safeId && `id.eq.${safeId}`,
          safeMemberId && `member_id.eq.${safeMemberId}`,
        ]
          .filter(Boolean)
          .join(',');

        const { data } = orFilter
          ? await supabase
              .from('members')
              .select(
                'parent_name, parent_relationship, parent_phone, parent_email, consent_date'
              )
              .or(orFilter)
              .maybeSingle()
          : { data: null };

        if (data && (data.parent_name || data.parent_phone)) {
          setLocalMember((prev: any) => ({
            ...prev,
            parent_name: prev.parent_name || data.parent_name,
            parent_relationship:
              prev.parent_relationship || data.parent_relationship,
            parent_phone: prev.parent_phone || data.parent_phone,
            parent_email: prev.parent_email || data.parent_email,
            consent_date: prev.consent_date || data.consent_date,
          }));
        }
      }
    } catch (err) {
      console.error('Error loading member profile details:', err);
    }
  };

  useEffect(() => {
    settingsService.load().then(setSettings).catch(console.warn);
  }, []);

  useEffect(() => {
    loadProfileCollections();
  }, [localMember.member_id, refreshKey]);

  useEffect(() => {
    if (!localMember.member_id) return;

    let profileDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const debouncedReload = () => {
      if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
      profileDebounceTimer = setTimeout(() => {
        profileDebounceTimer = null;
        loadProfileCollections();
      }, 1200);
    };

    const memberFilter = `member_id=eq.${localMember.member_id}`;
    const channel = supabase
      .channel(`realtime-member-profile-${localMember.member_id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'receipts',
          filter: memberFilter,
        },
        debouncedReload
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'subscriptions',
          filter: memberFilter,
        },
        debouncedReload
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance',
          filter: memberFilter,
        },
        debouncedReload
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'cards',
          filter: memberFilter,
        },
        debouncedReload
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'member_cards',
          filter: memberFilter,
        },
        debouncedReload
      )
      .subscribe();

    return () => {
      if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
      supabase.removeChannel(channel);
    };
  }, [localMember.member_id]);

  useEffect(() => {
    setLocalMember(member);
    const parsed = parseFullName(member.full_name || '');
    setEditLastName(parsed.lastName);
    setEditFirstName(parsed.firstName);
    setEditMiddleInitial(parsed.middleInitial);
    setEditSuffix(parsed.suffix);
    setEditPhone(member.phone || '');
    setEditEmail(member.email || '');
    setEditGender(member.gender || 'Male');
    setEditBirthday(member.birthday || '');
    setEditAddress(member.address || '');
    setEditEmergencyName(member.emergency_contact_name || '');
    setEditRelationship(member.relationship || '');
    setEditEmergencyPhone(member.emergency_contact_phone || '');
    setNotes(member.notes || '');
    setIsEditing(false);
    setShowSignatures(false);
    setSignaturesData(
      member.applicant_signature || (member as any).parent_signature
        ? {
            applicant: member.applicant_signature || null,
            parent: (member as any).parent_signature || null,
          }
        : getCachedSignatures(member.member_id || member.id)
    );
  }, [member]);

  useEffect(() => {
    const handleSync = () => setRefreshKey((prev) => prev + 1);
    window.addEventListener('palomar_logbook_updated', handleSync);
    return () => {
      window.removeEventListener('palomar_logbook_updated', handleSync);
    };
  }, []);

  const activeContract = useMemo(() => {
    const now = getServerNow().getTime();
    return subscriptions.find((s: Subscription) => {
      if (s.member_id !== localMember.member_id || s.status === 'Voided')
        return false;
      const startMs = new Date(s.start_date).getTime();
      const endMs = new Date(s.end_date).getTime();
      return (s.status === 'Active' || startMs <= now) && endMs >= now;
    });
  }, [subscriptions, localMember.member_id]);

  const queuedContract = useMemo(() => {
    const now = getServerNow().getTime();
    return subscriptions.find((s: Subscription) => {
      if (s.member_id !== localMember.member_id || s.status === 'Voided')
        return false;
      const startMs = new Date(s.start_date).getTime();
      return startMs > now;
    });
  }, [subscriptions, localMember.member_id]);

  const latestContract = useMemo(() => {
    const validSubs = subscriptions
      .filter(
        (s: Subscription) =>
          s.member_id === localMember.member_id && s.status !== 'Voided'
      )
      .sort(
        (a, b) =>
          new Date(b.created_at || b.start_date).getTime() -
          new Date(a.created_at || a.start_date).getTime()
      );
    return validSubs[0];
  }, [subscriptions, localMember.member_id]);

  const targetSubForDisplay = activeContract || latestContract;

  const subscriptionStatus = useMemo<'Active' | 'Queued' | 'Expired' | 'No Subscription'>(() => {
    const now = getServerNow().getTime();
    if (activeContract) return 'Active';
    if (queuedContract) return 'Queued';
    if (targetSubForDisplay) {
      const endMs = new Date(targetSubForDisplay.end_date).getTime();
      if (!isNaN(endMs) && endMs < now) return 'Expired';
      if (targetSubForDisplay.status === 'Active') return 'Active';
    }
    return 'No Subscription';
  }, [activeContract, queuedContract, targetSubForDisplay]);

  const isRecentlyExpired = useMemo(() => {
    if (!targetSubForDisplay || activeContract) return false;
    const endMs = new Date(targetSubForDisplay.end_date).getTime();
    const now = getServerNow().getTime();
    if (isNaN(endMs) || endMs >= now) return false;

    const daysExpired = Math.floor((now - endMs) / (1000 * 60 * 60 * 24));
    return daysExpired <= 7;
  }, [targetSubForDisplay, activeContract]);

  const expiredDaysText = useMemo(() => {
    if (!isRecentlyExpired || !targetSubForDisplay) return null;
    const endMs = new Date(targetSubForDisplay.end_date).getTime();
    const now = getServerNow().getTime();
    const daysExpired = Math.floor((now - endMs) / (1000 * 60 * 60 * 24));
    return daysExpired === 0 ? '-1 day ago' : `-${daysExpired} days ago`;
  }, [isRecentlyExpired, targetSubForDisplay]);

  const remainingDays = useMemo(() => {
    if (!activeContract?.end_date) return 0;
    const endMs = new Date(activeContract.end_date).getTime();
    const now = getServerNow().getTime();
    return Math.max(0, Math.ceil((endMs - now) / (1000 * 60 * 60 * 24)));
  }, [activeContract]);

  const stats = useMemo(() => {
    return {
      totalSpent: receipts.reduce(
        (acc: number, curr: Receipt) => acc + Number(curr.amount || 0),
        0
      ),
      totalVisits: attendance.length,
      cardReplacements: cards.filter((c: MemberCard) => !!c.replaced_at).length,
      activeContract,
    };
  }, [receipts, attendance, cards, activeContract]);

  const attendanceLogs = useMemo(() => {
    return [...attendance].sort(
      (a: AttendanceRecord, b: AttendanceRecord) =>
        new Date(b.check_in_time).getTime() -
        new Date(a.check_in_time).getTime()
    );
  }, [attendance]);

  const totalAttendanceValue = useMemo(() => {
    return attendance.reduce(
      (acc, curr) => acc + (Number(curr.entry_fee) || 0),
      0
    );
  }, [attendance]);

  const currentCard = useMemo(() => {
    return cards.find((c: MemberCard) => c.status === 'Active');
  }, [cards]);

  const cardStatus = useMemo<'No Card' | 'Unpaid' | 'Pending Pickup' | 'Claimed'>(() => {
    if (!currentCard || currentCard.card_type === 'None') return 'No Card';
    if (currentCard.payment_status !== 'PAID') return 'Unpaid';
    if (currentCard.claim_status === 'CLAIMED') return 'Claimed';
    return 'Pending Pickup';
  }, [currentCard]);

  useEffect(() => {
    if (currentCard?.card_type === 'Manual') {
      setSelectedCardFormat('Manual');
    } else {
      setSelectedCardFormat('QR');
    }
  }, [currentCard]);

  const handleConfirmReissueToken = async () => {
    try {
      if (currentCard) {
        await cardService.replace(
          localMember.member_id,
          'Card Reissued / Replacement',
          'Admin Staff'
        );
        toast.success('Access card re-issued with fresh security token.');
      } else {
        await cardService.issue(localMember.member_id, 'QR', 'Admin Staff');
        toast.success('New digital QR credential token issued.');
      }
      setIsReissueModalOpen(false);
      setRefreshKey((prev) => prev + 1);
      await loadProfileCollections();
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reissue card token.');
    }
  };

  const handleConfirmUnbindCard = async () => {
    try {
      if (currentCard) {
        await cardService.unbind(
          localMember.member_id,
          profile?.username || user?.email || 'Admin Staff'
        );

        toast.success(
          `Card ${currentCard.card_number} unbinded. Member now has no registered card.`
        );
      }
      setIsUnbindModalOpen(false);
      setRefreshKey((prev) => prev + 1);
      await loadProfileCollections();
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to unbind card.');
    }
  };

  const handleConfirmMarkClaimed = async () => {
    if (!currentCard) return;
    setIsClaimingInProfile(true);
    try {
      await cardService.markClaimed(
        localMember.member_id,
        profile?.username || user?.email || 'Admin Staff'
      );
      toast.success(
        `Physical card for ${localMember.full_name} marked as CLAIMED.`
      );
      setRefreshKey((prev) => prev + 1);
      await loadProfileCollections();
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to mark card as claimed.');
    } finally {
      setIsClaimingInProfile(false);
    }
  };

  const handleConfirmUndoClaim = async () => {
    if (!currentCard) return;
    setIsUndoingClaim(true);
    try {
      await cardService.undoClaim(
        localMember.member_id,
        profile?.username || user?.email || 'Admin Staff'
      );

      toast.info(
        `Card for ${localMember.full_name} reverted to UNCLAIMED (Pending Pickup).`
      );
      setIsUndoClaimModalOpen(false);
      setRefreshKey((prev) => prev + 1);
      await loadProfileCollections();
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to revert card claim status.');
    } finally {
      setIsUndoingClaim(false);
    }
  };

  const handleConfirmPayCard = async () => {
    if (!currentCard) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error(
        'Physical card payments require an active internet connection.'
      );
      return;
    }
    if (!isSessionOpen) {
      toast.error(
        'Cannot process card fee: Cash drawer session is closed. Open a cash session in Cash Management first.'
      );
      return;
    }
    setIsPayingCard(true);
    try {
      const fee = cardFeeAmount;
      await cardService.payCard(
        localMember.member_id,
        fee,
        payCardMethod,
        user?.email || 'Admin Staff',
        undefined,
        payCardMethod === 'GCash' ? payCardGcashRef : undefined
      );
      toast.success(
        `Physical card fee (₱${fee.toFixed(2)}) recorded and marked as PAID.`
      );
      setIsPayCardModalOpen(false);
      setRefreshKey((prev) => prev + 1);
      await loadProfileCollections();
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to record card fee payment.');
    } finally {
      setIsPayingCard(false);
    }
  };

  const getSubscriptionCreationTime = (sub: Subscription): number => {
    if (sub.created_at) {
      const isoStr =
        typeof sub.created_at === 'string'
          ? sub.created_at.replace(' ', 'T')
          : sub.created_at;
      const t = new Date(isoStr).getTime();
      if (!isNaN(t)) return t;
    }
    if (sub.start_date) {
      const t = new Date(sub.start_date).getTime();
      if (!isNaN(t)) return t;
    }
    return getServerNow().getTime();
  };

  const getVoidEligibility = (sub?: Subscription | null) => {
    if (!sub) {
      return {
        eligible: false,
        reason: 'No subscription record selected for voiding.',
      };
    }

    const createdTime = getSubscriptionCreationTime(sub);
    const nowTime = getServerNow().getTime();
    const hoursDiff = (nowTime - createdTime) / (1000 * 60 * 60);

    if (hoursDiff > 24) {
      return {
        eligible: false,
        reason:
          'Subscriptions may only be voided within 24 hours of creation to preserve accounting records.',
      };
    }

    const hasFacilityVisitsAfterSub = attendanceLogs.some(
      (att: AttendanceRecord) => {
        if (
          att.customer_type === 'New Membership' ||
          att.customer_type === 'Walk-In'
        )
          return false;
        const checkInTime = new Date(att.check_in_time).getTime();
        return checkInTime > createdTime + 60000;
      }
    );

    if (hasFacilityVisitsAfterSub) {
      return {
        eligible: false,
        reason:
          'This subscription has already been used for facility visits and can no longer be voided.',
      };
    }

    return { eligible: true, reason: '' };
  };

  const hasActiveSubscription = subscriptionStatus === 'Active';
  const [isEditConfirmModalOpen, setIsEditConfirmModalOpen] = useState(false);

  const calculatedAge = useMemo(() => {
    const bday = isEditing ? editBirthday : localMember.birthday;
    if (!bday) return 0;
    const birthDate = new Date(bday);
    if (isNaN(birthDate.getTime())) return 0;
    const today = getServerNow();
    let calculated = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (
      monthDiff < 0 ||
      (monthDiff === 0 && today.getDate() < birthDate.getDate())
    ) {
      calculated--;
    }
    return calculated >= 0 ? calculated : 0;
  }, [localMember.birthday, editBirthday, isEditing]);

  const isMinor = useMemo(
    () => calculatedAge >= 12 && calculatedAge < 18,
    [calculatedAge]
  );

  const handleToggleSignatures = async () => {
    if (showSignatures) {
      setShowSignatures(false);
      return;
    }

    // 1. Check if already loaded in component state
    if (signaturesData) {
      setShowSignatures(true);
      return;
    }

    // 2. Check local storage cache
    const cached = getCachedSignatures(
      localMember.member_id || localMember.id
    );
    if (cached) {
      setSignaturesData(cached);
      setShowSignatures(true);
      return;
    }

    // 3. If offline and no local cache exists
    if (isOffline) {
      toast.warning(
        'Signatures are not cached locally and cannot be fetched while offline.',
        { toastId: 'signatures-offline' }
      );
      return;
    }

    // 4. On-demand fetch from Supabase
    setIsLoadingSignatures(true);
    try {
      const safeId = sanitizeFilterValue(localMember.id);
      const safeMemberId = sanitizeFilterValue(localMember.member_id);
      const orFilter = [
        safeId && `id.eq.${safeId}`,
        safeMemberId && `member_id.eq.${safeMemberId}`,
      ]
        .filter(Boolean)
        .join(',');

      const { data, error } = orFilter
        ? await supabase
            .from('members')
            .select(
              'applicant_signature, parent_signature, parent_name, parent_relationship, parent_phone, parent_email, consent_date'
            )
            .or(orFilter)
            .maybeSingle()
        : { data: null, error: null };

      if (error) throw error;

      let applicant = data?.applicant_signature || null;
      let parent = data?.parent_signature || null;

      // Fallback: check online_registrations if member row lacked signatures
      if (!applicant && !parent && localMember.phone) {
        const { data: regData } = await supabase
          .from('online_registrations')
          .select(
            'applicant_signature, parent_signature, parent_name, parent_relationship, parent_phone, parent_email, consent_date'
          )
          .eq('phone', localMember.phone)
          .order('submitted_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (
          regData &&
          (regData.applicant_signature || regData.parent_signature)
        ) {
          applicant = regData.applicant_signature || null;
          parent = regData.parent_signature || null;

          if (isAdmin || !hasActiveSubscription) {
            await supabase
              .from('members')
              .update({
                applicant_signature: applicant,
                parent_signature: parent,
                parent_name: localMember.parent_name || regData.parent_name,
                parent_phone: localMember.parent_phone || regData.parent_phone,
                parent_relationship:
                  localMember.parent_relationship || regData.parent_relationship,
                parent_email: localMember.parent_email || regData.parent_email,
                consent_date: localMember.consent_date || regData.consent_date,
              })
              .eq('id', localMember.id);
          }
        }
      }

      setSignaturesData({ applicant, parent });
      setCachedSignatures(
        localMember.member_id || localMember.id,
        applicant,
        parent
      );

      if (data) {
        setLocalMember((prev: any) => ({
          ...prev,
          parent_name: prev.parent_name || data.parent_name,
          parent_relationship:
            prev.parent_relationship || data.parent_relationship,
          parent_phone: prev.parent_phone || data.parent_phone,
          parent_email: prev.parent_email || data.parent_email,
          consent_date: prev.consent_date || data.consent_date,
          applicant_signature: applicant,
          parent_signature: parent,
        }));
      }

      setShowSignatures(true);
    } catch (err: any) {
      console.error('Failed to load member signatures:', err);
      toast.error('Failed to load signatures: ' + (err.message || 'Network error'));
    } finally {
      setIsLoadingSignatures(false);
    }
  };

  const handleUpdateNotes = async () => {
    try {
      const trimmedNotes = notes.trim();
      await memberService.update(
        localMember.id,
        { notes: trimmedNotes },
        'Admin Staff'
      );
      setLocalMember((prev) => ({ ...prev, notes: trimmedNotes }));
      toast.success('Internal notes saved.');
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCancelEditing = () => {
    const parsed = parseFullName(localMember.full_name || '');
    setEditLastName(parsed.lastName);
    setEditFirstName(parsed.firstName);
    setEditMiddleInitial(parsed.middleInitial);
    setEditSuffix(parsed.suffix);
    setEditPhone(localMember.phone || '');
    setEditEmail(localMember.email || '');
    setEditGender(localMember.gender || 'Male');
    setEditBirthday(localMember.birthday || '');
    setEditAddress(localMember.address || '');
    setEditEmergencyName(localMember.emergency_contact_name || '');
    setEditRelationship(localMember.relationship || '');
    setEditEmergencyPhone(localMember.emergency_contact_phone || '');
    setIsEditing(false);
  };

  const executeProfileUpdate = async () => {
    const formattedFullName = formatFullName(
      editLastName,
      editFirstName,
      editMiddleInitial,
      editSuffix
    );

    try {
      const updatedFields = {
        full_name: formattedFullName,
        phone: editPhone.trim(),
        email: editEmail.trim(),
        gender: editGender,
        birthday: editBirthday,
        address: editAddress.trim(),
        emergency_contact_name: editEmergencyName.trim(),
        relationship: editRelationship.trim(),
        emergency_contact_phone: editEmergencyPhone.trim(),
      };

      await memberService.update(localMember.id, updatedFields, 'Admin Staff');
      setLocalMember((prev) => ({ ...prev, ...updatedFields }));
      toast.success('Member profile details updated successfully.');
      setIsEditing(false);
      setIsEditConfirmModalOpen(false);
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update member profile.');
    }
  };

  const handleSaveProfileChanges = async () => {
    const cleanLast = editLastName.trim();
    const cleanFirst = editFirstName.trim();
    const phoneDigits = editPhone.replace(/\D/g, '');
    const emergencyDigits = editEmergencyPhone.replace(/\D/g, '');

    if (!cleanLast || !cleanFirst || !phoneDigits) {
      toast.warning('Last Name, First Name, and Contact Phone are required.');
      return;
    }

    if (cleanLast.length > 50 || cleanFirst.length > 50) {
      toast.warning('First and Last Name cannot exceed 50 characters each.');
      return;
    }

    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      toast.warning('Contact Phone must contain between 10 and 15 digits.');
      return;
    }

    if (
      emergencyDigits &&
      (emergencyDigits.length < 10 || emergencyDigits.length > 15)
    ) {
      toast.warning('Emergency Phone must contain between 10 and 15 digits.');
      return;
    }

    if (
      editEmail.trim() &&
      (editEmail.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim()))
    ) {
      toast.warning('Please provide a valid email address (max 254 characters).');
      return;
    }

    if (editAddress.trim().length > 150) {
      toast.warning('Home Address cannot exceed 150 characters.');
      return;
    }

    const formattedFullName = formatFullName(
      editLastName,
      editFirstName,
      editMiddleInitial,
      editSuffix
    );
    const normalizedCandidate = normalizeMemberFullName(formattedFullName);

    try {
      const { data: dupMatches } = await supabase
        .from('members')
        .select('id, member_id, full_name')
        .is('deleted_at', null)
        .ilike('full_name', normalizedCandidate);

      const conflict = (dupMatches || []).find(
        (m: any) =>
          m.id !== localMember.id &&
          m.member_id !== localMember.member_id &&
          normalizeMemberFullName(m.full_name) === normalizedCandidate
      );

      if (conflict) {
        toast.error(
          `Duplicate full name not allowed: "${conflict.full_name}" (${conflict.member_id}) already exists.`
        );
        return;
      }
    } catch {}

    if (hasActiveSubscription) {
      setIsEditConfirmModalOpen(true);
      return;
    }

    await executeProfileUpdate();
  };

  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);

  const handleAvatarSaved = async (newUrl: string) => {
    try {
      await memberService.update(
        localMember.id,
        { image_url: newUrl },
        user?.email || 'Admin Staff'
      );
      setLocalMember((prev) => ({
        ...prev,
        image_url: newUrl,
        avatar_url: newUrl,
      }));
      onMutationSuccess();
      toast.success('Member photo updated successfully.');
    } catch (err: any) {
      toast.error('Failed to update photo: ' + err.message);
    }
  };

  const handleStatusToggleConfirm = async () => {
    if (!isAdmin && hasActiveSubscription) {
      toast.error('Staff cannot change member status while an active subscription is running.');
      setIsStatusModalOpen(false);
      return;
    }
    const nextStatus = localMember.status === 'Active' ? 'Suspended' : 'Active';

    try {
      await memberService.update(
        localMember.id,
        { status: nextStatus },
        profile?.username || user?.email || 'Admin Staff'
      );
      setLocalMember((prev) => ({ ...prev, status: nextStatus }));
      toast.success(`Member status set to ${nextStatus}.`);
      onMutationSuccess();
      setIsStatusModalOpen(false);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteMemberConfirm = async () => {
    if (!isAdmin) {
      toast.error('Only Administrators can delete member profiles.');
      setIsDeleteModalOpen(false);
      return;
    }
    if (hasActiveSubscription) {
      toast.error('Cannot delete member while an active subscription exists.');
      return;
    }

    try {
      await memberService.archive(
        localMember.id,
        'Profile archived by staff',
        profile?.username || user?.email || 'Admin Staff'
      );
      toast.success(
        `Profile for ${localMember.full_name} moved to Recycle Bin.`
      );
      setIsDeleteModalOpen(false);
      onMutationSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete member profile.');
    }
  };

  const handleConfirmVoidSubscription = async () => {
    if (!targetVoidSub || !isAdmin) return;
    if (!voidReason) {
      toast.warning('Please select a reason for voiding.');
      return;
    }

    if (hasPassword && !adminPassword.trim()) {
      toast.warning('Admin password is required to verify this action.');
      return;
    }

    if (!hasPassword && voidConfirmText.trim().toUpperCase() !== 'CONFIRM VOID') {
      toast.warning('Please type "CONFIRM VOID" to authorize this action.');
      return;
    }

    setIsVerifyingVoid(true);
    try {
      if (hasPassword && user?.email) {
        const { error } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: adminPassword.trim(),
        });
        if (error) {
          toast.error(
            'Admin password verification failed. Please check your password.'
          );
          setIsVerifyingVoid(false);
          return;
        }
      }

      const hadCardInSub = Number(targetVoidSub.card_fee || 0) > 0;

      await subscriptionService.void(
        targetVoidSub.id,
        voidReason,
        voidNotes.trim(),
        user?.email || profile?.full_name || 'Administrator'
      );

      toast.success(
        hadCardInSub
          ? 'Subscription and associated member card successfully voided.'
          : 'Subscription successfully voided.'
      );
      setIsVoidModalOpen(false);
      setTargetVoidSub(null);
      setAdminPassword('');
      setVoidNotes('');

      await loadProfileCollections();

      window.dispatchEvent(new Event('palomar_logbook_updated'));
      window.dispatchEvent(new Event('palomar:cash-session-updated'));
      setRefreshKey((prev) => prev + 1);
      onMutationSuccess();
    } catch (err: any) {
      toast.error(err.message || 'Failed to void subscription.');
    } finally {
      setIsVerifyingVoid(false);
    }
  };

  const handleOpenReceipt = (receipt: Receipt) => {
    const payMethod = receipt.payment_method || 'Cash';
    const isGCash =
      typeof payMethod === 'string' &&
      payMethod.toLowerCase().includes('gcash');

    const gcashFee =
      (receipt as any).gcash_fee ??
      (receipt as any).gcashFee ??
      (isGCash ? 10 : 0);

    const rawAmount = receipt.amount || 0;

    const cardFee =
      (receipt as any).card_fee ??
      (receipt as any).cardFee ??
      (rawAmount -
        ((receipt as any).base_price ??
          (isGCash ? rawAmount - gcashFee : rawAmount)) >
      0
        ? rawAmount - ((receipt as any).base_price ?? rawAmount) - gcashFee
        : 0);

    const computedBasePrice =
      (receipt as any).base_price ??
      (receipt as any).basePrice ??
      (rawAmount - gcashFee - cardFee > 0
        ? rawAmount - gcashFee - cardFee
        : rawAmount);

    const gcashRefNo =
      (receipt as any).gcash_ref_no ??
      (receipt as any).gcashRefNo ??
      (receipt as any).reference_number ??
      (receipt as any).referenceNumber ??
      '';

    const data: ReceiptData = {
      receiptType:
        receipt.customer_type === 'Walk-In' ? 'walkin' : 'subscription',
      receiptNo: receipt.id,
      customerName: receipt.customer_name || localMember.full_name,
      customerType: receipt.customer_type,
      planType: receipt.item_description,
      basePrice: computedBasePrice,
      gcashFee: gcashFee,
      cardFee: cardFee,
      paymentMethod: payMethod,
      gcashRefNo: gcashRefNo,
      transactionDate: receipt.created_at || getServerNow().toISOString(),
      processedBy: profile?.username
        ? `${profile.username} (${profile.role || 'staff'})`
        : 'Adrian (staff)',
    };
    setSelectedReceiptData(data);
  };

  const extMember = localMember as any;

  const registrationDateText = useMemo(() => {
    if (!localMember.created_at) return 'N/A';
    const dateObj = new Date(localMember.created_at);
    return isNaN(dateObj.getTime()) ? 'N/A' : dateObj.toLocaleDateString();
  }, [localMember.created_at]);

  const receiptColumns = useMemo<Column<Receipt>[]>(
    () => [
      {
        key: 'id',
        header: 'Receipt #',
        sortable: true,
        render: (r) => (
          <span className="font-mono font-bold text-xs text-(--color-text)">
            {r.id}
          </span>
        ),
      },
      {
        key: 'item_description',
        header: 'Item / Plan',
        sortable: true,
        render: (r) => (
          <span className="font-bold text-xs text-(--color-text)">
            {r.item_description}
          </span>
        ),
      },
      {
        key: 'payment_method',
        header: 'Payment',
        sortable: true,
        render: (r) => (
          <div className="flex flex-col text-[10px]">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {r.payment_method}
            </span>
            {r.gcash_ref_no && (
              <span className="font-mono text-slate-400 text-[9px]">
                Ref: {r.gcash_ref_no}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        sortable: true,
        render: (r) => (
          <span className="font-mono font-black text-xs text-emerald-600 dark:text-emerald-400">
            ₱
            {Number(r.amount).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        ),
      },
      {
        key: 'created_at',
        header: 'Date',
        sortable: true,
        render: (r) => (
          <span className="font-mono text-[10px] text-slate-400">
            {new Date(r.created_at || getServerNow().getTime()).toLocaleDateString()}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Action',
        headerClassName: 'text-right',
        cellClassName: 'text-right',
        render: (r) => (
<button
            type="button"
            disabled={isOffline}
            onClick={(e) => {
              e.stopPropagation();
              handleOpenReceipt(r);
            }}
            className={`px-2.5 py-1 border rounded-lg text-[10px] font-heading font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors ${
              isOffline
                ? 'bg-slate-500/10 text-slate-400 border-slate-500/20 cursor-not-allowed opacity-50'
                : 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/20 cursor-pointer'
            }`}
            title={isOffline ? 'Offline - Receipt viewing restricted' : 'View Official Receipt'}
          >
            <Eye className="w-3 h-3" />
            <span>View</span>
          </button>
        ),
      },
    ],
    []
  );

  const attendanceColumns = useMemo<Column<AttendanceRecord>[]>(
    () => [
      {
        key: 'check_in_time',
        header: 'Check-In Time',
        sortable: true,
        render: (att) => (
          <span className="font-mono font-bold text-xs text-(--color-text)">
            {new Date(att.check_in_time).toLocaleString()}
          </span>
        ),
      },
      {
        key: 'plan_name',
        header: 'Pass / Plan',
        sortable: true,
        render: (att) => (
          <span className="font-bold text-xs text-(--color-text)">
            {att.plan_name || 'Standard Pass'}
          </span>
        ),
      },
      {
        key: 'payment_method',
        header: 'Payment',
        sortable: true,
        render: (att) => (
          <span className="font-semibold text-slate-600 dark:text-slate-300 text-xs">
            {att.payment_method || 'Cash'}
          </span>
        ),
      },
      {
        key: 'entry_fee',
        header: 'Entry Fee',
        sortable: true,
        render: (att) => (
          <span
            className={`font-mono font-black text-xs ${
              att.entry_fee > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400'
            }`}
          >
            {att.entry_fee > 0
              ? `₱${Number(att.entry_fee).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : 'NO CHARGE (₱0)'}
          </span>
        ),
      },
      {
        key: 'staff_name',
        header: 'Staff',
        sortable: true,
        render: (att) => (
          <span className="font-mono text-xs text-slate-400">
            {att.staff_name || 'System'}
          </span>
        ),
      },
    ],
    []
  );

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[250] flex items-end sm:items-center justify-center sm:justify-end bg-black/70 sm:backdrop-blur-xs font-body text-xs text-(--color-text)"
      onClick={onClose}
    >
      <motion.div
        initial={isDesktop ? { x: '100%' } : false}
        animate={isDesktop ? { x: 0 } : undefined}
        exit={isDesktop ? { x: '100%' } : { y: '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 300 }}
        style={
          isDesktop
            ? { height: '100%' }
            : {
                y: sheetY,
                height: '100%',
                willChange: 'transform',
              }
        }
        className={`w-full sm:max-w-2xl lg:max-w-3xl xl:max-w-4xl bg-white dark:bg-[#16181a] border-t sm:border-t-0 sm:border-l border-(--border-color) shadow-2xl flex flex-col overflow-hidden relative sm:!h-full [contain:layout_style] select-none ${
          isSheetExpanded || isDesktop
            ? 'h-[100dvh] max-h-[100dvh] rounded-none'
            : 'rounded-t-3xl sm:rounded-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* PULLABLE DRAG HANDLE (ONLY VISIBLE ON MOBILE TOUCH SCREENS) */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="sm:hidden w-full flex flex-col items-center justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing select-none shrink-0 bg-(--bg-page) touch-none"
          style={{ touchAction: 'none' }}
          title="Hold and drag up/down to adjust height freely"
        >
          <div className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700 hover:bg-slate-400 dark:hover:bg-zinc-600 transition-colors" />
        </div>

        {/* COMPACT HEADER (NO PULL TRIGGER ON PC DESKTOP) */}
        <div
          onPointerDown={isDesktop ? undefined : handlePointerDown}
          onPointerMove={isDesktop ? undefined : handlePointerMove}
          onPointerUp={isDesktop ? undefined : handlePointerUp}
          onPointerCancel={isDesktop ? undefined : handlePointerUp}
          style={isDesktop ? undefined : { touchAction: 'none' }}
          className={`px-4 pb-4 sm:p-5 border-b border-(--border-color) space-y-3 select-none bg-(--bg-page) shrink-0 ${
            isDesktop ? '' : 'touch-none cursor-grab active:cursor-grabbing'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-bold text-slate-400 uppercase tracking-widest">
              MEMBER PROFILE
            </span>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-(--color-text) hover:bg-slate-500/10 transition-colors cursor-pointer shrink-0"
              title="Close Profile (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

{isOffline && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>No internet connection. Actions and updates are restricted.</span>
            </div>
          )}

          <div className="flex items-center gap-3 text-left">
            <div className="relative group">
              <MemberAvatar
                src={localMember.image_url || localMember.avatar_url}
                updatedAt={localMember.updated_at || localMember.created_at}
                name={localMember.full_name}
                size={60}
                roundedClassName="rounded-2xl shadow-md border-2 border-white/20"
                isEditable={!isOffline && (isAdmin || !hasActiveSubscription)}
                onEditClick={() => {
                  if (!isOffline && (isAdmin || !hasActiveSubscription)) {
                    setIsPhotoModalOpen(true);
                  }
                }}
                badgeTooltip={
                  isOffline
                    ? 'Offline - Photo editing restricted'
                    : !isAdmin && hasActiveSubscription
                      ? 'Locked for Staff while subscription is running'
                      : 'Click to view and change member photo'
                }
              />
              <button
                type="button"
                disabled={isOffline || (!isAdmin && hasActiveSubscription)}
                onClick={() => setIsPhotoModalOpen(true)}
                className={`absolute -bottom-1 -right-1 w-6 h-6 flex items-center justify-center rounded-full shadow-md border border-white/20 transition-transform ${
                  isOffline || (!isAdmin && hasActiveSubscription)
                    ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 cursor-not-allowed opacity-50'
                    : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer active:scale-95'
                }`}
                title={
                  isOffline
                    ? 'Offline - Photo editing restricted'
                    : !isAdmin && hasActiveSubscription
                      ? 'Locked for Staff while subscription is running'
                      : 'Change photo'
                }
              >
                <Camera className="w-3 h-3" />
              </button>
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-base sm:text-lg font-bold text-(--color-text) leading-tight truncate uppercase">
                  {localMember.full_name}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-heading font-black uppercase tracking-wider border ${
                    localMember.status === 'Active'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                      : localMember.status === 'Suspended'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                        : 'bg-slate-500/10 text-slate-500 border-slate-500/20'
                  }`}
                >
                  {localMember.status || 'Active'}
                </span>

                {isMinor && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold font-mono bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    Minor ({calculatedAge} yrs)
                  </span>
                )}
              </div>
              <p className="font-mono text-xs text-slate-400 truncate">
                {localMember.member_id} • Registered {registrationDateText}
              </p>
            </div>
          </div>

          {/* STATS CAROUSEL */}
          <div className="flex sm:grid sm:grid-cols-4 gap-2.5 overflow-x-auto scrollbar-none pt-1">
            <div className="min-w-32.5 flex-1 p-2.5 bg-(--bg-card) border border-(--border-color) rounded-2xl text-center shadow-xs shrink-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase block">
                Total Spent
              </span>
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 font-mono block mt-1">
                ₱{stats.totalSpent.toLocaleString()}
              </span>
            </div>

            <div className="min-w-27.5 flex-1 p-2.5 bg-(--bg-card) border border-(--border-color) rounded-2xl text-center shadow-xs shrink-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase block">
                Check-ins
              </span>
              <span className="text-xs font-bold text-(--color-text) block mt-1">
                {stats.totalVisits} visits
              </span>
            </div>

            {/* Stats Carousel Plan Card */}
            <div className="min-w-35 flex-1 p-2.5 bg-(--bg-card) border border-(--border-color) rounded-2xl text-center shadow-xs shrink-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase block">
                Active Plan
              </span>
              <span
                className={`text-xs font-bold truncate block mt-1 ${
                  subscriptionStatus === 'Active'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : subscriptionStatus === 'Expired'
                      ? 'text-rose-600 dark:text-rose-400'
                      : subscriptionStatus === 'Queued'
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {subscriptionStatus}
              </span>
            </div>
          </div>
        </div>

 {/* STICKY HORIZONTAL TABS BAR */}
        <div className="sticky top-0 z-20 border-b border-(--border-color) bg-(--bg-card) px-3 sm:px-4 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap scrollbar-none py-2 select-none shrink-0">
          {[
            'Overview',
            'Member Plans',
            'Cards',
            'Attendance & Notes',
          ].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab as any)}
              className={`min-h-9.5 px-3.5 py-2 rounded-xl text-xs font-heading font-bold uppercase tracking-wider transition-all shrink-0 cursor-pointer ${
                activeTab === tab
                  ? 'bg-(--color-primary) text-white shadow-xs'
                  : 'bg-slate-500/5 border border-(--border-color) text-slate-400 hover:text-(--color-text)'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* TAB CONTENTS CONTAINER */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-[calc(32dvh+env(safe-area-inset-bottom,0px))] sm:p-6 sm:pb-6 space-y-4">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'Overview' && (
            <div className="space-y-4 text-left animate-fade-in">
              {/* COMPACT QUICK ACTIONS & MEMBERSHIP STATUS (HIDDEN DURING EDIT MODE) */}
              {!isEditing && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Zap className="w-3 h-3 text-amber-500" />
                      QUICK ACTIONS
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* QUICK ACTION 1: SUBSCRIPTION */}
                    <div
                      className={`p-3 bg-(--bg-card) border rounded-2xl shadow-xs flex items-center justify-between gap-3 transition-colors ${
                        subscriptionStatus === 'Expired'
                          ? 'border-rose-500/30'
                          : subscriptionStatus === 'Active'
                            ? 'border-emerald-500/30'
                            : subscriptionStatus === 'Queued'
                              ? 'border-blue-500/30'
                              : 'border-amber-500/30'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              subscriptionStatus === 'Active'
                                ? 'bg-emerald-500 animate-pulse'
                                : subscriptionStatus === 'Expired'
                                  ? 'bg-rose-500'
                                  : subscriptionStatus === 'Queued'
                                    ? 'bg-blue-500'
                                    : 'bg-amber-500'
                            }`}
                          />
                          <span className="font-heading font-bold text-xs text-(--color-text) uppercase truncate">
                            {subscriptionStatus === 'Active'
                              ? targetSubForDisplay?.plan_name || 'Active Plan'
                              : subscriptionStatus === 'Expired'
                                ? 'Expired Plan'
                                : subscriptionStatus === 'Queued'
                                  ? 'Renewal Queued'
                                  : 'No Subscription'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {subscriptionStatus === 'Active' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              {remainingDays} days remaining
                            </span>
                          ) : subscriptionStatus === 'Expired' ? (
                            <span className="text-rose-500 font-medium">
                              Expired {expiredDaysText || 'recently'}
                            </span>
                          ) : subscriptionStatus === 'Queued' && queuedContract ? (
                            <span className="text-blue-500 font-medium">
                              Starts {new Date(queuedContract.start_date).toLocaleDateString()}
                            </span>
                          ) : (
                            <span>Profile only • Needs enrollment</span>
                          )}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {subscriptionStatus === 'Queued' ? (
                          <span className="px-2.5 py-1 rounded-xl text-[10px] font-mono font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                            Queued
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={handleEnrollOrRenewClick}
                            disabled={isEnrollDisabled}
                            title={
                              isSuspended
                                ? 'Member account is suspended. Activate member first.'
                                : !isSessionOpen
                                  ? 'Cash drawer session is closed. Open a cash session in Cash Management.'
                                  : subscriptionStatus === 'Active'
                                    ? 'Extend Plan'
                                    : subscriptionStatus === 'Expired'
                                      ? 'Renew Subscription'
                                      : 'Subscribe Plan'
                            }
                            className={`min-h-9 px-3.5 py-1.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider border-none shadow-xs flex items-center gap-1.5 transition-colors ${
                              isEnrollDisabled
                                ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-60 cursor-not-allowed'
                                : subscriptionStatus === 'Active'
                                  ? 'bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 cursor-pointer'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95'
                            }`}
                          >
                            {isEnrollDisabled ? (
                              <Lock className="w-3.5 h-3.5" />
                            ) : subscriptionStatus === 'Active' || subscriptionStatus === 'Expired' ? (
                              <RefreshCw className="w-3.5 h-3.5" />
                            ) : (
                              <CreditCard className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {subscriptionStatus === 'Active'
                                ? 'Extend'
                                : subscriptionStatus === 'Expired'
                                  ? 'Renew'
                                  : 'Subscribe'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* QUICK ACTION 2: PHYSICAL MEMBERSHIP CARD */}
                    <div
                      className={`p-3 bg-(--bg-card) border rounded-2xl shadow-xs flex items-center justify-between gap-3 transition-colors ${
                        cardStatus === 'Claimed'
                          ? 'border-emerald-500/30'
                          : cardStatus === 'Pending Pickup'
                            ? 'border-amber-500/30'
                            : cardStatus === 'Unpaid'
                              ? 'border-amber-500/30'
                              : 'border-(--border-color)'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="font-heading font-bold text-xs text-(--color-text) uppercase truncate">
                            Physical Card
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {cardStatus === 'Claimed' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              Claimed &amp; handed over
                            </span>
                          ) : cardStatus === 'Pending Pickup' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              Paid (₱{currentCard?.card_fee_paid || cardFeeAmount}.00) • Ready
                            </span>
                          ) : cardStatus === 'Unpaid' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              ₱{cardFeeAmount}.00 card fee unpaid
                            </span>
                          ) : (
                            <span>No security card issued</span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {cardStatus === 'Pending Pickup' && (
                          <button
                            type="button"
                            disabled={isClaimingInProfile || isOffline}
                            onClick={handleConfirmMarkClaimed}
                            className={`min-h-9 px-3 py-1.5 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider flex items-center gap-1 shadow-xs transition-colors ${
                              isOffline
                                ? 'bg-slate-400 dark:bg-zinc-700 opacity-50 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer active:scale-95 disabled:opacity-50'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isClaimingInProfile ? 'Claiming...' : 'Claim'}</span>
                          </button>
                        )}

                        {cardStatus === 'Claimed' && (
                          <button
                            type="button"
                            disabled={isOffline}
                            onClick={() => setIsUndoClaimModalOpen(true)}
                            className={`min-h-9 px-2.5 py-1.5 border rounded-xl text-xs font-heading font-bold uppercase tracking-wider flex items-center gap-1 transition-colors ${
                              isOffline
                                ? 'bg-slate-500/5 text-slate-400 border-(--border-color) opacity-50 cursor-not-allowed'
                                : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30 cursor-pointer active:scale-95'
                            }`}
                            title="Revert back to Unclaimed"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>Undo</span>
                          </button>
                        )}

                        {cardStatus === 'Unpaid' && (
                          <button
                            type="button"
                            disabled={isOffline}
                            onClick={() => setIsPayCardModalOpen(true)}
                            className={`min-h-9 px-3 py-1.5 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider bg-blue-600 hover:bg-blue-500 flex items-center gap-1 shadow-xs transition-colors ${
                              isOffline
                                ? 'bg-slate-400 dark:bg-zinc-700 opacity-50 cursor-not-allowed'
                                : 'cursor-pointer active:scale-95'
                            }`}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Pay (₱{cardFeeAmount})</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => setActiveTab('Cards')}
                          className={`min-h-9 px-2.5 py-1.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider border border-(--border-color) transition-colors ${
                            isOffline
                              ? 'bg-slate-200 dark:bg-zinc-800 text-slate-400 opacity-50 cursor-not-allowed'
                              : 'bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 cursor-pointer'
                          }`}
                          title="Manage in Cards tab"
                        >
                          {cardStatus === 'No Card' ? 'Issue' : 'Manage'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* PERSONAL BIO & EMERGENCY CONTACT CARDS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {/* Personal Bio Card */}
                <div className="p-4 bg-(--bg-page) border border-(--border-color) rounded-2xl space-y-3 shadow-xs">
                  <div className="flex justify-between items-center border-b border-(--border-color) pb-2.5">
                    <h4 className="font-heading text-xs text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2 font-bold">
                      <User className="w-4 h-4 text-blue-500" /> Personal
                      Information
                    </h4>
                    {isEditing && (
                      <span className="text-[10px] font-mono font-bold bg-blue-500/10 text-blue-500 px-2 py-0.5 rounded-full uppercase">
                        Editing
                      </span>
                    )}
                  </div>

                  {!isEditing ? (
                    <div className="space-y-2.5 text-xs">
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Full Name</span>
                        <span className="text-(--color-text) font-bold uppercase">
                          {localMember.full_name || 'N/A'}
                        </span>
                      </div>

                      {/* Name Breakdown: Last Name, First Name, M.I., Suffix */}
                      <div className="grid grid-cols-12 gap-2.5 py-2.5 px-3 bg-(--bg-card) border border-(--border-color) rounded-xl">
                        <div className="col-span-5 sm:col-span-4 min-w-0">
                          <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider">
                            Last Name
                          </span>
                          <span className="text-xs font-bold text-(--color-text) uppercase break-words block">
                            {parsedName.lastName || '—'}
                          </span>
                        </div>
                        <div className="col-span-4 sm:col-span-4 min-w-0">
                          <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider">
                            First Name
                          </span>
                          <span className="text-xs font-bold text-(--color-text) uppercase break-words block">
                            {parsedName.firstName || '—'}
                          </span>
                        </div>
                        <div className="col-span-3 sm:col-span-2 min-w-0">
                          <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider">
                            M.I.
                          </span>
                          <span className="text-xs font-bold text-(--color-text) uppercase block">
                            {parsedName.middleInitial ? `${parsedName.middleInitial}.` : '—'}
                          </span>
                        </div>
                        <div className="col-span-12 sm:col-span-2 min-w-0">
                          <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider">
                            Suffix
                          </span>
                          <span className="text-xs font-bold text-(--color-text) uppercase block">
                            {parsedName.suffix || '—'}
                          </span>
                        </div>
                      </div>

                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Gender / Age</span>
                        <span className="text-(--color-text) font-medium">
                          {localMember.gender || 'N/A'} •{' '}
                          {calculatedAge
                            ? `${calculatedAge} yrs (${isMinor ? 'Minor' : 'Adult'})`
                            : 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Birthdate</span>
                        <span className="text-(--color-text) font-mono">
                          {localMember.birthday || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Contact Phone</span>
                        <span className="text-(--color-text) font-mono">
                          {localMember.phone || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Email</span>
                        <span className="text-(--color-text) truncate max-w-45">
                          {localMember.email || 'N/A'}
                        </span>
                      </div>
                      <div className="pt-1">
                        <span className="text-slate-400 block mb-0.5">
                          Home Address
                        </span>
                        <span className="text-(--color-text) font-medium leading-snug block">
                          {localMember.address || 'N/A'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            Last Name *
                          </label>
                          <input
                            type="text"
                            maxLength={50}
                            value={editLastName}
                            onChange={(e) => setEditLastName(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            autoCorrect="off"
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-bold text-xs outline-none uppercase"
                            placeholder="e.g. DELA CRUZ"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            First Name *
                          </label>
                          <input
                            type="text"
                            maxLength={50}
                            value={editFirstName}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            autoCorrect="off"
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-bold text-xs outline-none uppercase"
                            placeholder="e.g. JUAN"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            M.I. <span className="text-[10px] text-slate-400">(optional)</span>
                          </label>
                          <input
                            type="text"
                            maxLength={5}
                            value={editMiddleInitial}
                            onChange={(e) => setEditMiddleInitial(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            autoCorrect="off"
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-bold text-xs outline-none uppercase"
                            placeholder="e.g. M."
                          />
                        </div>
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            Suffix <span className="text-[10px] text-slate-400">(optional)</span>
                          </label>
                          <input
                            type="text"
                            maxLength={10}
                            value={editSuffix}
                            onChange={(e) => setEditSuffix(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            autoCorrect="off"
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-bold text-xs outline-none uppercase"
                            placeholder="e.g. JR."
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            Sex
                          </label>
                          <select
                            value={editGender}
                            onChange={(e) => setEditGender(e.target.value)}
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl text-xs outline-none"
                          >
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Non-Binary">Non-Binary</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-slate-400 text-xs font-medium block mb-1">
                            Birthday
                          </label>
                          <input
                            type="date"
                            value={editBirthday}
                            onChange={(e) => setEditBirthday(e.target.value)}
                            className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-mono text-xs outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-slate-400 text-xs font-medium block mb-1">
                          Contact Phone *
                        </label>
                        <input
                          type="tel"
                          value={editPhone}
                          onChange={(e) =>
                            setEditPhone(e.target.value.replace(/\D/g, ''))
                          }
                          maxLength={15}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-mono text-xs outline-none"
                          placeholder="09171234567"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 text-xs font-medium block mb-1">
                          Email Address
                        </label>
                        <input
                          type="email"
                          maxLength={254}
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl text-xs outline-none"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-slate-400 text-xs font-medium block">
                            Home Address
                          </label>
                          <span className="text-[10px] font-mono text-slate-400">
                            {editAddress.length}/150
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={150}
                          value={editAddress}
                          onChange={(e) => setEditAddress(e.target.value)}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl text-xs outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Emergency Contact Card */}
                <div className="p-4 bg-(--bg-page) border border-(--border-color) rounded-2xl space-y-3 shadow-xs">
                  <h4 className="font-heading text-xs text-rose-500 uppercase tracking-wider flex items-center gap-2 font-bold border-b border-(--border-color) pb-2.5">
                    <ShieldAlert className="w-4 h-4 text-rose-500" /> Emergency
                    Contact
                  </h4>

                  {!isEditing ? (
                    <div className="space-y-2.5 text-xs">
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Contact Person</span>
                        <span className="text-(--color-text) font-bold">
                          {localMember.emergency_contact_name || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Relationship</span>
                        <span className="text-(--color-text) font-medium">
                          {localMember.relationship || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-1">
                        <span className="text-slate-400">Emergency Phone</span>
                        <span className="text-(--color-text) font-mono">
                          {localMember.emergency_contact_phone || 'N/A'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="text-slate-400 text-xs font-medium block mb-1">
                          Contact Name
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={editEmergencyName}
                          onChange={(e) => setEditEmergencyName(e.target.value)}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-bold text-xs outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 text-xs font-medium block mb-1">
                          Relationship
                        </label>
                        <select
                          value={editRelationship}
                          onChange={(e) => setEditRelationship(e.target.value)}
                          className="w-full p-2.5 border border-(--border-color) bg-(--bg-card) rounded-xl text-xs text-(--color-text) outline-none cursor-pointer font-medium"
                        >
                          <option value="">Select Relationship *</option>
                          <optgroup label="Immediate Family">
                            <option value="Mother">Mother</option>
                            <option value="Father">Father</option>
                            <option value="Spouse / Partner">
                              Spouse / Partner
                            </option>
                            <option value="Husband">Husband</option>
                            <option value="Wife">Wife</option>
                            <option value="Brother">Brother</option>
                            <option value="Sister">Sister</option>
                            <option value="Son">Son</option>
                            <option value="Daughter">Daughter</option>
                          </optgroup>
                          <optgroup label="Extended Family">
                            <option value="Grandmother">Grandmother</option>
                            <option value="Grandfather">Grandfather</option>
                            <option value="Aunt">Aunt</option>
                            <option value="Uncle">Uncle</option>
                            <option value="Cousin">Cousin</option>
                            <option value="Relative">Other Relative</option>
                          </optgroup>
                          <optgroup label="Guardian & Other">
                            <option value="Legal Guardian">
                              Legal Guardian
                            </option>
                            <option value="Friend / Colleague">
                              Friend / Colleague
                            </option>
                            <option value="Other">Other</option>
                          </optgroup>
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-400 text-xs font-medium block mb-1">
                          Emergency Phone
                        </label>
                        <input
                          type="tel"
                          value={editEmergencyPhone}
                          onChange={(e) =>
                            setEditEmergencyPhone(
                              e.target.value.replace(/\D/g, '')
                            )
                          }
                          maxLength={15}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2.5 bg-(--bg-card) border border-(--border-color) rounded-xl font-mono text-xs outline-none"
                          placeholder="09181234567"
                        />
                      </div>
                </div>
                  )}
                </div>
              </div>

              {/* PARENT / GUARDIAN VERIFICATION PANEL (HIDDEN DURING EDIT MODE) */}
              {!isEditing && (isMinor || extMember.parent_name) && (
                <div className="p-4 bg-(--bg-page) border border-amber-500/30 rounded-2xl space-y-3 shadow-xs">
                  <div className="flex items-center justify-between border-b border-(--border-color) pb-2.5">
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-500" /> Parent
                      / Guardian Consent
                    </span>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20 font-bold">
                      ✓ E-Consent Verified
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                      <span className="text-slate-400">Parent Name</span>
                      <span className="text-amber-600 dark:text-amber-300 font-bold">
                        {extMember.parent_name || 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                      <span className="text-slate-400">Relationship</span>
                      <span className="text-(--color-text) font-medium">
                        {extMember.parent_relationship || 'Guardian'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                      <span className="text-slate-400">Parent Phone</span>
                      <span className="text-amber-600 dark:text-amber-300 font-mono font-bold">
                        {extMember.parent_phone || 'N/A'}
                      </span>
                    </div>
                    {extMember.parent_email && (
                      <div className="flex justify-between items-center py-1 border-b border-dashed border-(--border-color)">
                        <span className="text-slate-400">Parent Email</span>
                        <span className="text-(--color-text) truncate max-w-40">
                          {extMember.parent_email}
                        </span>
                      </div>
                    )}
                  </div>

{/* Digital Signatures Indicator & On-Demand Loader */}
                  <div className="pt-2 border-t border-(--border-color) space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-400 font-bold flex items-center gap-1.5">
                        <FileSignature className="w-3.5 h-3.5 text-blue-500" />
                        Digital Signatures
                      </span>
                      <button
                        type="button"
                        disabled={isLoadingSignatures}
                        onClick={handleToggleSignatures}
                        className={`px-3 py-1.5 border rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors ${
                          isLoadingSignatures
                            ? 'bg-slate-500/10 text-slate-400 border-(--border-color) cursor-wait'
                            : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/20 cursor-pointer'
                        }`}
                      >
                        {isLoadingSignatures ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Loading...</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>
                              {showSignatures
                                ? 'Hide Signatures'
                                : 'View Signatures'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>

                    {showSignatures && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 animate-fade-in">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block mb-1 flex items-center gap-1">
                            <FileSignature className="w-3.5 h-3.5 text-blue-500" />{' '}
                            Applicant Signature
                          </span>
                          {signaturesData?.applicant ||
                          extMember.applicant_signature ? (
                            <div className="p-2 bg-white rounded-xl border border-slate-300 h-20 flex items-center justify-center">
                              <img
                                src={
                                  signaturesData?.applicant ||
                                  extMember.applicant_signature
                                }
                                alt="Applicant Signature"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                          ) : (
                            <div className="p-3 bg-(--bg-card) rounded-xl border border-(--border-color) text-xs text-slate-400 italic text-center">
                              No e-signature attached
                            </div>
                          )}
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block mb-1 flex items-center gap-1">
                            <FileSignature className="w-3.5 h-3.5 text-amber-500" />{' '}
                            Parent Signature
                          </span>
                          {signaturesData?.parent ||
                          extMember.parent_signature ? (
                            <div className="p-2 bg-white rounded-xl border border-slate-300 h-20 flex items-center justify-center">
                              <img
                                src={
                                  signaturesData?.parent ||
                                  extMember.parent_signature
                                }
                                alt="Parent Signature"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                          ) : (
                            <div className="p-3 bg-(--bg-card) rounded-xl border border-(--border-color) text-xs text-slate-400 italic text-center">
                              No e-signature attached
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Member Plans */}
          {activeTab === 'Member Plans' && (
            <div className="space-y-6 text-left animate-fade-in">
              {/* STATUS SUBSCRIPTION */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-(--border-color) pb-2">
                  <span className="text-xs font-heading font-bold tracking-wider text-slate-600 dark:text-slate-300 uppercase flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-blue-500" />
                    STATUS SUBSCRIPTION
                  </span>
                  {targetSubForDisplay && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase border ${
                        activeContract
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          : isRecentlyExpired
                            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                            : 'bg-slate-500/10 text-slate-500 border-slate-500/20'
                      }`}
                    >
                      {activeContract
                        ? 'ACTIVE'
                        : isRecentlyExpired
                          ? `EXPIRED (${expiredDaysText})`
                          : 'NO SUBSCRIPTION'}
                    </span>
                  )}
                </div>

                {!targetSubForDisplay ? (
                  <div className="p-6 bg-(--bg-page) border border-(--border-color) rounded-2xl text-center space-y-2">
                    <p className="text-xs text-slate-400">
                      No subscription contract found for this member.
                    </p>
                    <button
                      type="button"
                      onClick={handleEnrollOrRenewClick}
                      title={
                        isSuspended
                          ? 'Member account is suspended. Activate member first.'
                          : !isSessionOpen
                            ? 'Cash drawer session is closed. Open a cash session in Cash Management.'
                            : 'Enroll Subscription'
                      }
                      className={`px-3.5 py-1.5 text-xs font-heading font-bold uppercase rounded-xl border-none transition-colors flex items-center justify-center gap-1.5 mx-auto ${
                        isEnrollDisabled
                          ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-60 cursor-not-allowed'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                      }`}
                    >
                      {isEnrollDisabled ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : null}
                      <span>Enroll Subscription</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* CURRENT SUBSCRIPTION */}
                    <div
                      className={`p-4 rounded-2xl space-y-2.5 shadow-xs relative overflow-hidden border ${
                        activeContract
                          ? 'bg-emerald-500/5 dark:bg-emerald-500/10 border-emerald-500/30'
                          : expiredDaysText
                            ? 'bg-rose-500/5 dark:bg-rose-500/10 border-rose-500/30'
                            : 'bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border-color) pb-2">
                        <div className="flex items-center gap-2">
                          {activeContract ? (
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          ) : (
                            <Clock className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                          <h5 className="font-bold text-sm text-(--color-text)">
                            {targetSubForDisplay.plan_name ||
                              (targetSubForDisplay.plan_type === 'yearly'
                                ? 'Yearly Membership'
                                : 'Monthly Membership')}
                          </h5>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider border ${
                            activeContract
                              ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {activeContract
                            ? 'Active Contract'
                            : `Expired (${expiredDaysText})`}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Contract ID
                          </span>
                          <span className="font-mono text-xs font-bold text-(--color-text) block">
                            {targetSubForDisplay.id}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Receipt #
                          </span>
                          <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                            {targetSubForDisplay.receipt_number || 'N/A'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">
                            Price Paid
                          </span>
                          <span className="font-mono text-xs font-black text-(--color-text) block">
                            ₱
                            {Number(
                              targetSubForDisplay.price || 0
                            ).toLocaleString()}
                            .00 ({targetSubForDisplay.payment_method})
                          </span>
                        </div>
                        <div className="col-span-2 sm:col-span-3 pt-1 border-t border-(--border-color) flex flex-wrap justify-between items-center text-[11px]">
                          <span className="text-slate-400 font-mono">
                            Validity:{' '}
                            <strong>
                              {new Date(
                                targetSubForDisplay.start_date
                              ).toLocaleDateString()}
                            </strong>{' '}
                            to{' '}
                            <strong>
                              {new Date(
                                targetSubForDisplay.end_date
                              ).toLocaleDateString()}
                            </strong>
                          </span>
                          {activeContract ? (
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                              {Math.max(
                                0,
                                Math.ceil(
                                  (new Date(
                                    targetSubForDisplay.end_date
                                  ).getTime() -
                                    getServerNow().getTime()) /
                                    (1000 * 60 * 60 * 24)
                                )
                              )}{' '}
                              Days Remaining
                            </span>
                          ) : (
                            <span className="font-bold text-rose-500 font-mono">
                              Expired {expiredDaysText}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Benefit Fee Note */}
                      <div className="p-2 bg-slate-500/10 rounded-xl text-[10px] font-mono flex items-center justify-between text-slate-400">
                        <span>Check-In Entry Benefit:</span>
                        <strong className="text-(--color-text) font-bold">
                          {targetSubForDisplay.plan_type === 'yearly'
                            ? `Yearly Sub Entry (₱${settings.yearly_member_checkin_fee})`
                            : `Monthly Sub Entry (₱${settings.monthly_member_checkin_fee})`}
                        </strong>
                      </div>
                    </div>

                    {/* QUEUED RENEWAL CONTRACT CARD */}
                    {queuedContract && (
                      <div className="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/30 space-y-2.5 shadow-xs relative overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-500/20 pb-2">
                          <div className="flex items-center gap-2">
                            <CalendarCheck className="w-4 h-4 text-blue-500 shrink-0" />
                            <h5 className="font-bold text-sm text-(--color-text)">
                              Upcoming Queued Renewal:{' '}
                              {queuedContract.plan_name ||
                                (queuedContract.plan_type === 'yearly'
                                  ? 'Yearly Membership'
                                  : 'Monthly Membership')}
                            </h5>
                          </div>

                          <span className="px-2.5 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                            Queued Plan
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">
                              Scheduled Start
                            </span>
                            <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 block">
                              {new Date(
                                queuedContract.start_date
                              ).toLocaleDateString()}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">
                              Receipt #
                            </span>
                            <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                              {queuedContract.receipt_number || 'N/A'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">
                              Amount Paid
                            </span>
                            <span className="font-mono text-xs font-black text-(--color-text) block">
                              ₱
                              {Number(
                                queuedContract.price || 0
                              ).toLocaleString()}
                              .00
                            </span>
                          </div>
                          <div className="col-span-2 sm:col-span-3 pt-1 border-t border-(--border-color) flex justify-between items-center text-[11px] font-mono text-slate-400">
                            <span>
                              Scheduled Validity:{' '}
                              <strong>
                                {new Date(
                                  queuedContract.start_date
                                ).toLocaleDateString()}
                              </strong>{' '}
                              to{' '}
                              <strong>
                                {new Date(
                                  queuedContract.end_date
                                ).toLocaleDateString()}
                              </strong>
                            </span>
                            <span className="font-bold text-blue-500">
                              Will activate automatically
                            </span>
                          </div>
                        </div>

                        <div className="p-2 bg-blue-500/10 rounded-xl text-[10px] font-mono flex items-center justify-between text-blue-600 dark:text-blue-400">
                          <span>Upcoming Entry Benefit:</span>
                          <strong className="font-bold">
                            {queuedContract.plan_type === 'yearly'
                              ? `Yearly Sub Entry (₱${settings.yearly_member_checkin_fee})`
                              : `Monthly Sub Entry (₱${settings.monthly_member_checkin_fee})`}
                          </strong>
                        </div>
                      </div>
                    )}

                    {/* RENEW / EXTEND PLAN BUTTON */}
                    {!queuedContract && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={handleEnrollOrRenewClick}
                          title={
                            isSuspended
                              ? 'Member account is suspended. Activate member first.'
                              : !isSessionOpen
                                ? 'Cash drawer session is closed. Open a cash session in Cash Management.'
                                : activeContract
                                  ? 'Schedule Plan Renewal / Extension'
                                  : 'Renew Subscription'
                          }
                          className={`px-4 py-2.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider border-none shadow-sm flex items-center gap-2 transition-colors ${
                            isEnrollDisabled
                              ? 'bg-slate-400 dark:bg-zinc-700 text-white/70 opacity-60 cursor-not-allowed'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                          }`}
                        >
                          {isEnrollDisabled ? (
                            <Lock className="w-4 h-4" />
                          ) : (
                            <CreditCard className="w-4 h-4" />
                          )}
                          <span>
                            {activeContract
                              ? 'Schedule Plan Renewal / Extension'
                              : 'Renew Subscription'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* DANGER ZONE: VOID SUBSCRIPTION (ADMIN ONLY) */}
              {isAdmin && (activeContract || queuedContract) && (
                <div className="pt-2 border-t border-(--border-color) space-y-3 select-none">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-heading font-bold tracking-wider text-rose-600 dark:text-rose-400 uppercase">
                      DANGER ZONE
                    </span>
                    <div className="h-px flex-1 bg-rose-500/20" />
                  </div>

                  {(() => {
                    const subToVoid = queuedContract || activeContract;
                    const eligibility = getVoidEligibility(subToVoid);

                    if (!eligibility.eligible) {
                      return (
                        <div className="p-3.5 bg-slate-100 dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 rounded-2xl text-left space-y-1">
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-bold text-xs uppercase">
                            <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                            <span>Void Subscription Unavailable</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            🔒 {eligibility.reason}
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-rose-500/5 dark:bg-rose-500/10 border border-rose-500/20 rounded-2xl gap-3">
                        <div className="text-left space-y-0.5">
                          <span className="font-bold text-xs text-rose-600 dark:text-rose-400 block">
                            Void{' '}
                            {queuedContract
                              ? 'Queued Renewal'
                              : 'Active Subscription'}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 block">
                            Cancel contract ({subToVoid?.id}) and purge its
                            specific receipt while keeping historical receipts
                            safe.
                          </span>
                        </div>
<button
                          type="button"
                          disabled={isOffline}
                          onClick={() => {
                            setTargetVoidSub(subToVoid || null);
                            setIsVoidModalOpen(true);
                          }}
                          className={`w-full sm:w-auto min-h-11 px-4 py-2.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider border-none shadow-sm transition-colors shrink-0 flex items-center justify-center gap-1.5 ${
                            isOffline
                              ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                              : 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer'
                          }`}
                        >
                          <span>Void Contract</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* INVOICES & RECEIPTS TABLE */}
              <div className="space-y-3 pt-4 border-t border-(--border-color)">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-heading font-bold tracking-wider text-slate-600 dark:text-slate-300 uppercase flex items-center gap-2">
                    <ReceiptIcon className="w-4 h-4 text-emerald-500" />
                    INVOICES & RECEIPTS
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {receipts.length}{' '}
                    {receipts.length === 1 ? 'Record' : 'Records'}
                  </span>
                </div>

                {receipts.length === 0 ? (
                  <div className="p-6 bg-(--bg-page) border border-(--border-color) rounded-2xl text-center text-slate-400 text-xs">
                    No official receipt invoices stored for this client.
                  </div>
                ) : (
                  <Table<Receipt>
                    data={receipts}
                    columns={receiptColumns}
                    itemsPerPage={5}
                    searchKeys={['id', 'item_description', 'payment_method']}
                    searchPlaceholder="Search receipt # or description..."
                  />
                )}
              </div>
            </div>
          )}

          {/* TAB 3: CARDS & DIGITAL CARD */}
          {activeTab === 'Cards' &&
            (() => {
              const cardExpIso =
                currentCard?.expires_at ||
                (currentCard?.issued_at
                  ? new Date(
                      new Date(currentCard.issued_at).setFullYear(
                        new Date(currentCard.issued_at).getFullYear() + 3
                      )
                    ).toISOString()
                  : null);

              const cardExpDateStr = cardExpIso
                ? new Date(cardExpIso).toLocaleDateString()
                : '3 YEARS FROM ISSUE';

              const isCardExpired = cardExpIso
                ? new Date(cardExpIso) < getServerNow()
                : false;

              const issueDateStr = currentCard?.issued_at
                ? new Date(currentCard.issued_at).toLocaleDateString()
                : getServerNow().toLocaleDateString();

              const qrPayload =
                currentCard?.card_number || localMember.member_id;
              const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(qrPayload)}`;

              const handleSwitchCardTypeInDb = async (
                type: 'QR' | 'Manual'
              ) => {
                try {
                  await cardService.issue(
                    localMember.member_id,
                    type,
                    'Admin Staff'
                  );
                  toast.success(`Member security card format set to ${type}.`);
                  setSelectedCardFormat(type);
                  setRefreshKey((prev) => prev + 1);
                  await loadProfileCollections();
                  onMutationSuccess();
                } catch (err: any) {
                  toast.error(err.message || 'Failed to update card format.');
                }
              };

              const isCurrentFormatInUse = currentCard?.card_type === selectedCardFormat;

              return (
                <div className="space-y-4 text-left animate-fade-in">
                  {/* CARD TYPE FORMAT SEGMENTED SWITCHER WITH IN-USE BADGES */}
                  <div className="grid grid-cols-2 gap-2 bg-(--bg-card) p-1.5 rounded-2xl border border-(--border-color) shadow-xs">
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => setSelectedCardFormat('QR')}
                      className={`relative py-2.5 px-3 rounded-xl font-heading text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                        isOffline
                          ? 'opacity-50 cursor-not-allowed text-slate-400'
                          : selectedCardFormat === 'QR'
                            ? 'bg-(--color-primary) text-white shadow-md cursor-pointer'
                            : 'text-slate-400 hover:text-(--color-text) cursor-pointer'
                      }`}
                    >
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span className="truncate">Digital QR Card</span>
                      {currentCard?.card_type === 'QR' && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold tracking-normal shrink-0 ${
                            selectedCardFormat === 'QR'
                              ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/40'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          IN USE
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => setSelectedCardFormat('Manual')}
                      className={`relative py-2.5 px-3 rounded-xl font-heading text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                        isOffline
                          ? 'opacity-50 cursor-not-allowed text-slate-400'
                          : selectedCardFormat === 'Manual'
                            ? 'bg-amber-600 text-white shadow-md cursor-pointer'
                            : 'text-slate-400 hover:text-(--color-text) cursor-pointer'
                      }`}
                    >
                      <CreditCard className="w-4 h-4 shrink-0" />
                      <span className="truncate">Manual Card</span>
                      {currentCard?.card_type === 'Manual' && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold tracking-normal shrink-0 ${
                            selectedCardFormat === 'Manual'
                              ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/40'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          IN USE
                        </span>
                      )}
                    </button>
                  </div>

                  {currentCard ? (
                    <div className="p-4 bg-(--bg-page) rounded-2xl border border-(--border-color) space-y-4 shadow-xs">
                      {/* CARD PREVIEW HEADER: CLEAN STATUS & PRINT BUTTON (NO CONFIDENTIAL TOKEN) */}
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 border-b border-(--border-color) pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-heading font-bold text-xs uppercase tracking-wider text-(--color-text)">
                            {selectedCardFormat === 'QR' ? 'Digital QR Badge' : 'Manual Card Template'}
                          </span>
                          {isCurrentFormatInUse ? (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              ✓ Active Registered Format
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-slate-500/10 text-slate-400 border border-slate-500/20">
                              Preview Mode
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          {!isCurrentFormatInUse && (
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => handleSwitchCardTypeInDb(selectedCardFormat)}
                              className={`flex-1 sm:flex-initial min-h-9 px-3.5 py-1.5 rounded-xl font-heading text-xs font-bold uppercase tracking-wider shadow-xs flex items-center justify-center gap-1.5 transition-colors border-none ${
                                isOffline
                                  ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer active:scale-95'
                              }`}
                              title="Set this format as the active card format"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Set as In Use</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isOffline}
                            onClick={() => setIsDigitalQrModalOpen(true)}
                            className={`flex-1 sm:flex-initial min-h-9 px-3.5 py-1.5 rounded-xl font-heading text-xs font-bold uppercase tracking-wider shadow-xs flex items-center justify-center gap-1.5 transition-colors border-none shrink-0 ${
                              isOffline
                                ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                                : 'bg-(--color-primary) hover:bg-(--color-primary-hover) text-white cursor-pointer active:scale-95'
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Print Card</span>
                          </button>
                        </div>
                      </div>

                      {/* DYNAMIC CARD PREVIEW */}
                      {selectedCardFormat === 'QR' ? (
                        <div className="mx-auto w-full max-w-sm sm:max-w-md bg-black text-white rounded-2xl border border-zinc-800 p-4 shadow-2xl relative overflow-hidden font-sans text-left select-none space-y-3.5">
                          <div className="text-center space-y-0.5">
                            <h4 className="font-heading font-black text-base tracking-widest text-white uppercase leading-none">
                              WOLF PALOMAR GYM
                            </h4>
                            <div className="h-0.5 bg-blue-600 my-1 mx-auto w-[92%]" />
                            <div className="font-heading font-extrabold text-xs text-blue-500 tracking-wider uppercase leading-none">
                              MUAYTHAI BOXING
                            </div>
                            <p className="text-[10px] text-zinc-400 font-medium font-mono leading-tight pt-0.5">
                              6B Judge A. Roldan St., Navotas City, Metro Manila
                            </p>
                          </div>

                          <div className="flex items-center gap-3 pt-1">
                            <div className="bg-white p-2 rounded-xl w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center relative shadow-md">
                              <img
                                src={qrImg}
                                alt="Member QR Payload"
                                className="w-full h-full object-contain"
                                style={{ opacity: isCardExpired ? 0.2 : 1 }}
                              />
                              {isCardExpired && (
                                <div className="absolute inset-0 bg-red-600/90 rounded-xl flex flex-col items-center justify-center text-white text-[9px] font-black uppercase text-center leading-tight">
                                  <span>EXPIRED</span>
                                  <span>BADGE</span>
                                </div>
                              )}
                            </div>

                            <div className="flex-1 space-y-1.5 min-w-0">
                              <div>
                                <span className="text-[9px] font-black text-zinc-400 uppercase block mb-0.5 tracking-wider">
                                  FULL NAME
                                </span>
                                <div className="bg-white text-black font-extrabold text-xs px-2.5 py-1 rounded-md truncate uppercase">
                                  {localMember.full_name}
                                </div>
                              </div>

                              <div>
                                <span className="text-[9px] font-black text-zinc-400 uppercase block mb-0.5 tracking-wider">
                                  CONTACT
                                </span>
                                <div className="bg-white text-black font-extrabold text-xs px-2.5 py-1 rounded-md truncate font-mono">
                                  {localMember.phone || 'N/A'}
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                <div>
                                  <span className="text-[8px] font-black text-zinc-400 uppercase block">
                                    ISSUED
                                  </span>
                                  <div className="bg-white text-black font-extrabold text-[10px] py-1 text-center rounded-md font-mono truncate">
                                    {issueDateStr}
                                  </div>
                                </div>

                                <div>
                                  <span className="text-[8px] font-black text-zinc-400 uppercase block">
                                    EXPIRATION
                                  </span>
                                  <div
                                    className={`bg-white font-extrabold text-[10px] py-1 text-center rounded-md font-mono truncate ${
                                      isCardExpired ? 'text-red-600' : 'text-black'
                                    }`}
                                  >
                                    {cardExpDateStr}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-3 pt-2">
                          <div className="w-full max-w-sm sm:max-w-md aspect-[1.586/1] rounded-2xl overflow-hidden border border-zinc-800 shadow-2xl bg-black p-1.5 flex items-center justify-center">
                            <img
                              src={cardTemplateImg}
                              alt="Manual Member Card Template Asset"
                              className="w-full h-full object-contain block"
                            />
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 uppercase tracking-widest">
                            Manual Card Template Asset • Official Gym Print Layout
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-6 bg-(--bg-page) border border-(--border-color) rounded-2xl text-center text-slate-400 space-y-3">
                      <p>No active security card assigned to this client yet.</p>
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleSwitchCardTypeInDb(selectedCardFormat)}
                        className={`px-4 py-2 rounded-xl text-xs font-heading font-bold uppercase ${
                          isOffline
                            ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                            : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95'
                        }`}
                      >
                        Issue {selectedCardFormat} Security Card
                      </button>
                    </div>
                  )}

                  {/* PHYSICAL MEMBERSHIP CARD PAYMENT & CLAIM TRACKING */}
                  {currentCard && (
                    <div className="p-4 bg-(--bg-card) rounded-2xl border border-(--border-color) space-y-3.5 shadow-xs">
                      <div className="flex items-center justify-between border-b border-(--border-color) pb-2.5">
                        <div className="flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-blue-500" />
                          <span className="font-heading font-bold text-xs text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                            Physical Card Status
                          </span>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase border ${
                            cardStatus === 'Claimed'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : cardStatus === 'Pending Pickup'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {cardStatus === 'Claimed'
                            ? '✓ PAID & CLAIMED'
                            : cardStatus === 'Pending Pickup'
                              ? '⚠ PAID • READY FOR PICKUP'
                              : 'UNPAID'}
                        </span>
                      </div>

                      {/* Status Details Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl flex items-center justify-between">
                          <span className="text-slate-400">Card Fee:</span>
                          <div className="text-right">
                            {currentCard.payment_status === 'PAID' ? (
                              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                PAID (₱{currentCard.card_fee_paid || cardFeeAmount}.00)
                              </span>
                            ) : (
                              <span className="font-mono font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                                UNPAID (₱{cardFeeAmount}.00)
                              </span>
                            )}
                            {currentCard.receipt_number && (
                              <span className="text-[10px] font-mono text-slate-400 block pt-0.5">
                                Ref: {currentCard.receipt_number}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl flex items-center justify-between">
                          <span className="text-slate-400">Handover:</span>
                          <div className="text-right">
                            {cardStatus === 'Claimed' ? (
                              <div>
                                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 justify-end">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                  HANDED OVER
                                </span>
                                {currentCard.claimed_at && (
                                  <span className="text-[10px] font-mono text-slate-400 block pt-0.5">
                                    {new Date(currentCard.claimed_at).toLocaleDateString()}
                                    {currentCard.claimed_by ? ` • ${currentCard.claimed_by}` : ''}
                                  </span>
                                )}
                              </div>
                            ) : cardStatus === 'Pending Pickup' ? (
                              <div>
                                <span className="font-mono font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 justify-end">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                                  AT FRONT DESK
                                </span>
                                <span className="text-[10px] text-slate-400 block pt-0.5">
                                  Ready for pickup
                                </span>
                              </div>
                            ) : (
                              <span className="font-mono text-slate-400 text-xs">
                                Pending payment
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* ACTION BUTTONS (CLEAN HORIZONTAL GROUPING) */}
                      <div className="pt-2 border-t border-(--border-color) flex flex-wrap items-center justify-between gap-2">
                        <div>
                          {cardStatus === 'Pending Pickup' && (
                            <button
                              type="button"
                              disabled={isClaimingInProfile || isOffline}
                              onClick={handleConfirmMarkClaimed}
                              className={`min-h-10 px-4 py-2 font-bold rounded-xl font-heading text-xs tracking-wider uppercase border-none flex items-center gap-1.5 shadow-md transition-all ${
                                isOffline
                                  ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95 disabled:opacity-50'
                              }`}
                            >
                              <Check className="w-4 h-4" />
                              <span>{isClaimingInProfile ? 'Claiming...' : 'Mark as Claimed'}</span>
                            </button>
                          )}

                          {cardStatus === 'Claimed' && (
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => setIsUndoClaimModalOpen(true)}
                              className={`min-h-10 px-3.5 py-2 border font-bold rounded-xl font-heading text-xs tracking-wider uppercase flex items-center gap-1.5 transition-all shadow-xs ${
                                isOffline
                                  ? 'bg-slate-500/5 text-slate-400 border-(--border-color) opacity-50 cursor-not-allowed'
                                  : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30 cursor-pointer active:scale-95'
                              }`}
                              title="Revert claim state back to Unclaimed"
                            >
                              <Undo2 className="w-3.5 h-3.5 text-amber-500" />
                              <span>Undo Claim</span>
                            </button>
                          )}

                          {cardStatus === 'Unpaid' && (
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => setIsPayCardModalOpen(true)}
                              className={`min-h-10 px-4 py-2 font-bold rounded-xl font-heading text-xs tracking-wider uppercase border-none flex items-center gap-1.5 shadow-md transition-all ${
                                isOffline
                                  ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                                  : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer active:scale-95'
                              }`}
                            >
                              <CreditCard className="w-4 h-4" />
                              <span>Pay Card Fee (₱{cardFeeAmount})</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isOffline}
                            onClick={() => setIsReissueModalOpen(true)}
                            className={`min-h-10 px-3.5 py-2 font-bold rounded-xl font-heading text-xs tracking-wider uppercase border border-(--border-color) flex items-center gap-1.5 transition-all ${
                              isOffline
                                ? 'bg-slate-200 dark:bg-zinc-800 text-slate-400 opacity-50 cursor-not-allowed'
                                : 'bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 cursor-pointer active:scale-95'
                            }`}
                            title="Generate a fresh access token for this member"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reissue Token</span>
                          </button>

                          <button
                            type="button"
                            disabled={isOffline}
                            onClick={() => setIsUnbindModalOpen(true)}
                            className={`min-h-10 px-3.5 py-2 border font-bold rounded-xl font-heading text-xs tracking-wider uppercase flex items-center gap-1.5 transition-all shadow-xs ${
                              isOffline
                                ? 'bg-slate-500/5 text-slate-400 border-(--border-color) opacity-50 cursor-not-allowed'
                                : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/20 cursor-pointer active:scale-95'
                            }`}
                            title="Deactivate and unbind this card"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Unbind</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* TAB 4: ATTENDANCE & NOTES */}
          {activeTab === 'Attendance & Notes' && (
            <div className="space-y-6 text-left animate-fade-in">
              {/* INTERNAL MEDICAL & STAFF NOTES */}
              <div className="space-y-3 p-4 bg-(--bg-page) border border-(--border-color) rounded-2xl shadow-xs">
                <div className="flex items-center justify-between border-b border-(--border-color) pb-2">
                  <span className="text-xs font-heading font-bold tracking-wider text-slate-600 dark:text-slate-300 uppercase flex items-center gap-2">
                    <FileSignature className="w-4 h-4 text-blue-500" />
                    INTERNAL MEDICAL &amp; STAFF REMARKS
                  </span>
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={4}
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  className="w-full p-3.5 border border-(--border-color) bg-(--bg-card) rounded-xl text-(--color-text) outline-none focus:border-blue-500 text-xs font-semibold leading-relaxed"
                  placeholder="Enter internal notes, medical remarks, or receptionist staff notes..."
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={handleUpdateNotes}
                    className={`min-h-[40px] px-5 py-2 font-bold rounded-xl font-heading text-xs tracking-wider uppercase border-none flex items-center justify-center gap-2 shadow-md transition-all ${
                      isOffline
                        ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                        : 'bg-(--color-primary) hover:bg-(--color-primary-hover) text-white cursor-pointer'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Remarks</span>
                  </button>
                </div>
              </div>

              {/* FACILITY CHECK-IN LOGS */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border-color) pb-2">
                  <span className="text-xs font-heading font-bold tracking-wider text-slate-600 dark:text-slate-300 uppercase flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-500" />
                    FACILITY CHECK-IN LOGS
                  </span>

                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="px-2.5 py-1 rounded-xl bg-slate-500/10 text-slate-400 border border-slate-500/20 font-bold">
                      Visits: {attendance.length}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold">
                      Total: ₱
                      {totalAttendanceValue.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>

                {attendance.length === 0 ? (
                  <div className="p-8 bg-(--bg-page) border border-(--border-color) rounded-2xl text-center text-slate-400 text-xs">
                    No check-in visits recorded for this member.
                  </div>
                ) : (
                  <Table<AttendanceRecord>
                    data={attendanceLogs}
                    columns={attendanceColumns}
                    itemsPerPage={5}
                    searchKeys={[
                      'plan_name',
                      'payment_method',
                      'staff_name',
                      'receipt_number',
                      'check_in_time',
                    ]}
                    searchPlaceholder="Search visits by plan, staff, payment..."
                  />
                )}
              </div>
            </div>
          )}
        </div>

       {/* FOOTER ACTIONS */}
        <motion.div
          style={
            !isDesktop
              ? {
                  y: sheetFooterY,
                  willChange: 'transform',
                }
              : undefined
          }
          className="relative p-3.5 sm:p-4 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-(--border-color) bg-(--bg-card) shrink-0 select-none z-30 shadow-2xl"
        >
          {isEditing ? (
            /* EDITING MODE: Hide status and suspend, show indicator and Cancel / Save Changes */
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 animate-fade-in">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-xs">
                <Pencil className="w-4 h-4 shrink-0" />
                <span className="truncate">Editing member profile details</span>
                {hasActiveSubscription && (
                  <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0 font-bold">
                    Active Subscription
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleCancelEditing}
                  className="flex-1 sm:flex-initial min-h-[44px] px-5 py-2.5 rounded-xl flex items-center justify-center gap-2 text-xs font-heading font-bold transition-all border-none bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>CANCEL EDITING</span>
                </button>

                <button
                  type="button"
                  disabled={isOffline}
                  onClick={handleSaveProfileChanges}
                  className={`flex-1 sm:flex-initial min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-heading font-bold uppercase border-none shadow-md flex items-center justify-center gap-2 transition-all ${
                    isOffline
                      ? 'bg-slate-400 dark:bg-zinc-700 text-white opacity-50 cursor-not-allowed'
                      : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer active:scale-95'
                  }`}
                >
                  <Save className="w-4 h-4" />
                  <span>SAVE CHANGES</span>
                </button>
              </div>
            </div>
          ) : (
            /* NORMAL MODE: Action Row */
            <div className={`grid ${isAdmin ? 'grid-cols-3' : 'grid-cols-2'} gap-2 w-full`}>
              {/* 1. Edit Details */}
              <button
                type="button"
                disabled={isOffline || (!isAdmin && hasActiveSubscription)}
                onClick={() => {
                  setActiveTab('Overview');
                  if (!isDesktop) {
                    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
                    if (sheetY.get() > screenH * 0.5) {
                      const restingY = getRestingSheetY();
                      setIsSheetExpanded(false);
                      animate(sheetY, restingY, {
                        type: 'spring',
                        damping: 30,
                        stiffness: 360,
                        mass: 0.85,
                      });
                    }
                  }
                  const parsed = parseFullName(localMember.full_name || '');
                  setEditLastName(parsed.lastName);
                  setEditFirstName(parsed.firstName);
                  setEditMiddleInitial(parsed.middleInitial);
                  setEditSuffix(parsed.suffix);
                  setIsEditing(true);
                }}
                className={`min-h-[44px] px-2 py-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-heading font-bold uppercase transition-all border-none ${
                  isOffline || (!isAdmin && hasActiveSubscription)
                    ? 'bg-slate-500/5 text-slate-400 border border-(--border-color) opacity-50 cursor-not-allowed'
                    : 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/20 cursor-pointer active:scale-95'
                }`}
                title={
                  !isAdmin && hasActiveSubscription
                    ? 'Locked for Staff while subscription is running'
                    : 'Edit Details'
                }
              >
                {!isAdmin && hasActiveSubscription ? (
                  <Lock className="w-4 h-4 shrink-0" />
                ) : (
                  <Pencil className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">Edit Details</span>
              </button>

              {/* 2. Suspend / Activate Member */}
              <button
                type="button"
                disabled={isOffline || (!isAdmin && hasActiveSubscription)}
                onClick={() => setIsStatusModalOpen(true)}
                className={`min-h-[44px] px-2 py-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-heading font-bold uppercase border-none transition-all shadow-md ${
                  isOffline || (!isAdmin && hasActiveSubscription)
                    ? 'bg-slate-400 dark:bg-zinc-700 text-white/50 opacity-50 cursor-not-allowed'
                    : localMember.status === 'Active'
                      ? 'bg-amber-500 hover:bg-amber-600 text-white cursor-pointer active:scale-95'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer active:scale-95'
                }`}
                title={
                  !isAdmin && hasActiveSubscription
                    ? 'Locked for Staff while subscription is running'
                    : localMember.status === 'Active'
                      ? 'Suspend Member'
                      : 'Activate Member'
                }
              >
                {localMember.status === 'Active' ? (
                  <>
                    <UserX className="w-4 h-4 shrink-0" />
                    <span className="truncate">Suspend</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">Activate</span>
                  </>
                )}
              </button>

              {/* 3. Delete Member (Admin Only) */}
              {isAdmin && (
                <button
                  type="button"
                  disabled={hasActiveSubscription || isOffline}
                  onClick={() => setIsDeleteModalOpen(true)}
                  className={`min-h-[44px] px-2 py-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-heading font-bold uppercase transition-all border-none ${
                    hasActiveSubscription || isOffline
                      ? 'bg-slate-200 dark:bg-zinc-800 text-slate-400 cursor-not-allowed opacity-50'
                      : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 cursor-pointer active:scale-95'
                  }`}
                  title={
                    hasActiveSubscription
                      ? 'Member cannot be deleted while an active subscription contract exists'
                      : 'Delete Member'
                  }
                >
                  {hasActiveSubscription || isOffline ? (
                    <Lock className="w-4 h-4 shrink-0" />
                  ) : (
                    <Trash2 className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">Delete</span>
                </button>
              )}
            </div>
          )}
        </motion.div>

        {/* PROFILE PICTURE VIEW & CHANGE MODAL */}
        {isPhotoModalOpen && (
          <MemberPhotoModal
            isOpen={isPhotoModalOpen}
            onClose={() => setIsPhotoModalOpen(false)}
            memberName={localMember.full_name}
            memberId={localMember.member_id}
            currentImageUrl={localMember.image_url || localMember.avatar_url}
            updatedAt={localMember.updated_at || localMember.created_at}
            onSaveSuccess={handleAvatarSaved}
          />
        )}

        {/* OFFICIAL RECEIPT MODAL */}
        {selectedReceiptData && (
          <OfficialReceipt
            isOpen={!!selectedReceiptData}
            onClose={() => setSelectedReceiptData(null)}
            data={selectedReceiptData}
            showPrintButton={true}
            showDownloadButton={true}
          />
        )}

        {/* CONFIRM PROFILE CHANGES WITH ACTIVE SUBSCRIPTION MODAL */}
        <Modal
          isOpen={isEditConfirmModalOpen}
          onClose={() => setIsEditConfirmModalOpen(false)}
          title="CONFIRM PROFILE UPDATE"
        >
          <div className="space-y-4 text-left font-body">
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-700 dark:text-amber-300 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
                <span>Active Subscription Warning</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                <strong>{localMember.full_name}</strong> currently holds an active subscription contract (
                <strong>{activeContract?.plan_name || 'Active Membership'}</strong>). Updating this member's details will immediately apply to their account records.
              </p>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              Are you sure you want to proceed with saving changes to this profile?
            </p>

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => setIsEditConfirmModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeProfileUpdate}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>Confirm &amp; Save Changes</span>
              </button>
            </div>
          </div>
        </Modal>

        {/* STATUS CHANGE CONFIRMATION MODAL */}
        <Modal
          isOpen={isStatusModalOpen}
          onClose={() => setIsStatusModalOpen(false)}
          title={
            localMember.status === 'Active'
              ? 'SUSPEND MEMBER'
              : 'ACTIVATE MEMBER'
          }
        >
          <div className="space-y-4 text-left font-body">
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
              Are you sure you want to{' '}
              {localMember.status === 'Active' ? 'suspend' : 'activate'}{' '}
              membership profile for{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {localMember.full_name}
              </strong>
              ?
            </p>

            <div className="flex gap-3 justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStatusToggleConfirm}
                className={`px-5 py-2.5 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md ${
                  localMember.status === 'Active'
                    ? 'bg-amber-500 hover:bg-amber-600'
                    : 'bg-emerald-500 hover:bg-emerald-600'
                }`}
              >
                Confirm{' '}
                {localMember.status === 'Active' ? 'Suspension' : 'Activation'}
              </button>
            </div>
          </div>
        </Modal>

        {/* DELETE MEMBER CONFIRMATION MODAL */}
        <Modal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          title="DELETE MEMBER PROFILE"
        >
          <div className="space-y-4 text-left font-body">
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
              Are you sure you want to delete profile for{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {localMember.full_name}
              </strong>
              ?
            </p>
            <p className="text-xs text-slate-400 font-mono">
              This record will be moved to the Member Recycle Bin.
            </p>

            <div className="flex gap-3 justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteMemberConfirm}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </Modal>

        {/* REISSUE CARD TOKEN CONFIRMATION MODAL */}
        <Modal
          isOpen={isReissueModalOpen}
          onClose={() => setIsReissueModalOpen(false)}
          title="REISSUE SECURITY CARD TOKEN"
        >
          <div className="space-y-4 text-left font-body">
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-600 dark:text-amber-400 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertOctagon className="w-4 h-4 shrink-0 text-amber-500" />
                <span>Warning: Active Card Deactivation</span>
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Generating a fresh token will immediately{' '}
                <strong>
                  deactivate {localMember.full_name}'s current card (
                  {currentCard?.card_number || 'N/A'})
                </strong>
                .
              </p>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              Are you sure you want to proceed with issuing a replacement card
              token for{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {localMember.full_name}
              </strong>
              ?
            </p>

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => setIsReissueModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReissueToken}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Confirm Reissue Token</span>
              </button>
            </div>
          </div>
        </Modal>

        {/* UNBIND CARD CONFIRMATION MODAL */}
        <Modal
          isOpen={isUnbindModalOpen}
          onClose={() => setIsUnbindModalOpen(false)}
          title="UNBIND SECURITY CARD"
        >
          <div className="space-y-4 text-left font-body">
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-600 dark:text-amber-400 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertOctagon className="w-4 h-4 shrink-0 text-amber-500" />
                <span>Deactivate Credential Card</span>
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Unbinding will immediately revoke and deactivate card{' '}
                <strong>{currentCard?.card_number}</strong>. The profile will
                return to <strong>"No Card Registered"</strong> status.
              </p>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              Are you sure you want to unbind the security card from{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {localMember.full_name}
              </strong>
              ?
            </p>

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => setIsUnbindModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUnbindCard}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Confirm Unbind</span>
              </button>
            </div>
          </div>
        </Modal>

        {/* VOID SUBSCRIPTION CONFIRMATION MODAL */}
        <Modal
          isOpen={isVoidModalOpen}
          onClose={() => {
            setIsVoidModalOpen(false);
            setTargetVoidSub(null);
            setAdminPassword('');
            setVoidConfirmText('');
          }}
          title="VOID SUBSCRIPTION CONTRACT"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const canSubmit = hasPassword
                ? Boolean(voidReason && adminPassword.trim() && !isVerifyingVoid)
                : Boolean(
                    voidReason &&
                      voidConfirmText.trim().toUpperCase() === 'CONFIRM VOID' &&
                      !isVerifyingVoid
                  );
              if (canSubmit) {
                handleConfirmVoidSubscription();
              }
            }}
            className="space-y-4 text-left font-body"
          >
            <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-700 dark:text-rose-300 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertOctagon className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>
                  This will cancel contract {targetVoidSub?.id} and purge its
                  receipt ({targetVoidSub?.receipt_number || 'N/A'}). Past
                  receipts will not be affected.
                </span>
              </p>
              {Number(targetVoidSub?.card_fee || 0) > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium pt-0.5">
                  The physical member card fee (₱
                  {Number(targetVoidSub?.card_fee).toFixed(2)}) was part of this
                  subscription and will also be voided.
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-400 block">
                Reason for Voiding *
              </label>
              <select
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl text-xs text-(--color-text) outline-none cursor-pointer font-medium"
              >
                <option value="Wrong membership selected">
                  Wrong membership selected
                </option>
                <option value="Wrong member">Wrong member</option>
                <option value="Duplicate registration">
                  Duplicate registration
                </option>
                <option value="Incorrect payment">Incorrect payment</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-400 block">
                Additional Notes (Optional)
              </label>
              <textarea
                value={voidNotes}
                onChange={(e) => setVoidNotes(e.target.value)}
                rows={2}
                placeholder="Enter internal explanation..."
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                className="w-full p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl text-xs text-(--color-text) outline-none font-medium"
              />
            </div>

            {hasPassword ? (
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-400 block">
                  Admin Password Verification *
                </label>
                <div className="relative">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Re-enter your account password"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    className="w-full p-2.5 pr-10 bg-(--bg-page) border border-(--border-color) rounded-xl text-xs text-(--color-text) outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 aspect-square p-0 flex items-center justify-center rounded-full hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer shrink-0 transition-colors"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="p-2.5 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-600 dark:text-blue-400 flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">
                    Signed in via Google ({user?.email})
                  </span>
                  <span className="text-[10px] uppercase font-mono font-bold bg-blue-500/20 px-2 py-0.5 rounded shrink-0">
                    Verified OAuth
                  </span>
                </div>
                <label className="text-xs font-bold text-slate-400 block">
                  Safety Confirmation Phrase *
                </label>
                <input
                  type="text"
                  value={voidConfirmText}
                  onChange={(e) => setVoidConfirmText(e.target.value)}
                  placeholder='Type "CONFIRM VOID" to proceed'
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  className="w-full p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl text-xs text-(--color-text) outline-none font-mono uppercase"
                />
                <p className="text-[10px] text-slate-500">
                  Because this account uses Google Sign-In with no local password, typing <strong className="text-(--color-text)">CONFIRM VOID</strong> authorizes this permanent cancellation.
                </p>
              </div>
            )}

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => {
                  setIsVoidModalOpen(false);
                  setTargetVoidSub(null);
                  setAdminPassword('');
                  setVoidConfirmText('');
                }}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  !voidReason ||
                  isVerifyingVoid ||
                  (hasPassword
                    ? !adminPassword.trim()
                    : voidConfirmText.trim().toUpperCase() !== 'CONFIRM VOID')
                }
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md transition-all flex items-center gap-1.5"
              >
                {isVerifyingVoid ? 'Verifying...' : 'Void Subscription'}
              </button>
            </div>
          </form>
        </Modal>

        {/* UNDO CLAIM CONFIRMATION MODAL */}
        <Modal
          isOpen={isUndoClaimModalOpen}
          onClose={() => setIsUndoClaimModalOpen(false)}
          title="UNDO CARD CLAIM STATUS"
        >
          <div className="space-y-4 text-left font-body">
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-700 dark:text-amber-300 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Revert Claimed Card State</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                This will revert the physical card status for{' '}
                <strong>{localMember.full_name}</strong> back to{' '}
                <strong>PAID • UNCLAIMED (Pending Pickup)</strong> and clear
                handover timestamps.
              </p>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              Was this card marked as claimed by mistake? Confirming will make
              the card available for pickup/handover again at the front desk.
            </p>

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => setIsUndoClaimModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUndoingClaim}
                onClick={handleConfirmUndoClaim}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md flex items-center gap-1.5"
              >
                <Undo2 className="w-4 h-4" />
                <span>
                  {isUndoingClaim ? 'Reverting...' : 'Confirm Undo Claim'}
                </span>
              </button>
            </div>
          </div>
        </Modal>

        {/* PAY PHYSICAL CARD FEE MODAL */}
        <Modal
          isOpen={isPayCardModalOpen}
          onClose={() => setIsPayCardModalOpen(false)}
          title="PAY PHYSICAL CARD PRINTING FEE"
        >
          <div className="space-y-4 text-left font-body">
            <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-xl text-blue-600 dark:text-blue-300 text-xs space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-blue-500 shrink-0" />
                <span>Physical Card Printing Fee</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Collect <strong>₱{cardFeeAmount}.00</strong> card fee for{' '}
                <strong>{localMember.full_name}</strong>. Upon payment, status
                will update to <strong>PAID • UNCLAIMED</strong> ready for
                handover.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 font-bold block mb-1">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayCardMethod('Cash')}
                    className={`p-2.5 rounded-xl border text-xs font-bold uppercase cursor-pointer flex items-center justify-center gap-2 ${
                      payCardMethod === 'Cash'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-(--bg-page) text-slate-400 border-(--border-color)'
                    }`}
                  >
                    <span>Cash</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayCardMethod('GCash')}
                    className={`p-2.5 rounded-xl border text-xs font-bold uppercase cursor-pointer flex items-center justify-center gap-2 ${
                      payCardMethod === 'GCash'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-(--bg-page) text-slate-400 border-(--border-color)'
                    }`}
                  >
                    <span>GCash</span>
                  </button>
                </div>
              </div>

              {payCardMethod === 'Cash' ? (
                <div className="space-y-1">
                  <label className="text-slate-400 font-bold block">
                    Amount Tendered (₱)
                  </label>
                  <input
                    type="number"
                    value={payCardAmountPaid}
                    onChange={(e) =>
                      setPayCardAmountPaid(Number(e.target.value) || 0)
                    }
                    min={cardFeeAmount}
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    className="w-full p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl font-mono text-sm text-(--color-text) outline-none"
                  />
                  {payCardAmountPaid > cardFeeAmount && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono pt-1">
                      Change: ₱{(payCardAmountPaid - cardFeeAmount).toFixed(2)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-slate-400 font-bold block">
                    GCash Reference Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={payCardGcashRef}
                    onChange={(e) => setPayCardGcashRef(e.target.value)}
                    placeholder="e.g. 100234589"
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    className="w-full p-2.5 bg-(--bg-page) border border-(--border-color) rounded-xl font-mono text-xs text-(--color-text) outline-none"
                  />
                </div>
              )}
            </div>

            <div className="flex gap-3 justify-end pt-2 border-t border-(--border-color)">
              <button
                type="button"
                onClick={() => setIsPayCardModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isPayingCard ||
                  (payCardMethod === 'Cash' &&
                    payCardAmountPaid < cardFeeAmount)
                }
                onClick={handleConfirmPayCard}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-heading font-bold uppercase tracking-wider cursor-pointer border-none shadow-md flex items-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                <span>
                  {isPayingCard
                    ? 'Processing...'
                    : `Record Payment (₱${cardFeeAmount}.00)`}
                </span>
              </button>
            </div>
          </div>
        </Modal>

        {/* INTAKE SUBSCRIPTION WIZARD MODAL */}
        {isWizardOpen && (
          <IntakeWizardModal
            isOpen={isWizardOpen}
            initialIntakeMode="Manual"
            prefillMember={localMember}
            onClose={() => setIsWizardOpen(false)}
            onComplete={() => {
              setIsWizardOpen(false);
              setRefreshKey((prev) => prev + 1);
              onMutationSuccess();
            }}
          />
        )}
      </motion.div>
    </motion.div>,
    document.body
  );
};
