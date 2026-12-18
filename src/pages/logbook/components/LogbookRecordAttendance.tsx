// src/pages/logbook/components/LogbookRecordAttendance.tsx
import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  X,
  AlertTriangle,
  Check,
  UserCheck,
  QrCode,
  Coins,
  CreditCard,
  ChevronRight,
  User,
  GraduationCap,
  Ticket,
  Users,
  Eye,
  SwitchCamera,
  UserPlus,
  ArrowRight,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { toast } from 'react-toastify';
import {
  CameraBarcodeScanner,
  getFriendlyCameraError,
  listVideoCameras,
  stopMediaStreamTracks,
  type CameraDeviceInfo,
} from '../../../lib/cameraScanner';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useAuthStore } from '../../../stores/authStore';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { useModalDraftStore } from '../../../stores/useModalDraftStore';
import { useSessionLock } from '../../../hooks/useSessionLock';
import { sanitizeFilterValue } from '../../../lib/securityUtils';
import { useBatterySaver } from '../../../hooks/useBatterySaver';
import { supabase } from '../../../lib/supabase/client';
import { logAudit } from '../../../lib/supabase/audit';
import { getServerNow } from '../../../lib/serverTime';
import { createPortal } from 'react-dom';
import beepSoundUrl from '../../../assets/beep-scanner.mp3';
import {
  stagePendingTransaction,
  getCachedMembersFromIndexedDB,
  getDecryptedPendingTransactions,
} from '../../../lib/offlineVault';
import { triggerHapticFormSuccess } from '../../../lib/hapticsService';
import { CachedImg } from '../../../components/common/CachedImg';

// Dynamic Members Engine Integration
import {
  memberService,
  subscriptionService,
  cardService,
  settingsService,
} from '../../members/memberService';
import { getEffectiveRates } from '../../../lib/ratesService';
import type { Member, Subscription, MemberCard } from '../../../types/members';

interface LogbookRecordAttendanceProps {
  isOpen: boolean;
  initialSearch?: string;
  onClose: () => void;
  onCheckInSuccess: (newRecord: any) => void;
}

interface MemberProfile {
  id: string;
  name: string;
  memberId: string;
  membership: string;
  status: 'Active' | 'Expires Soon' | 'Expired' | 'Suspended';
  phone: string;
  email: string;
  address: string;
  regDate: string;
  expDate: string;
  lastVisit: string;
  todayVisits: number;
  cardNumbers: string[];
  avatarUrl?: string | null;
  updatedAt?: string | null;
}

interface SelectedClient {
  id?: string;
  name: string;
  memberId?: string | null;
  phone?: string;
  regDate?: string;
  membership?: string;
  status?: 'Active' | 'Expires Soon' | 'Expired' | 'Suspended';
  isWalkIn: boolean;
  avatarUrl?: string | null;
  updatedAt?: string | null;
}

const resolveAvatarUrl = (rawUrl?: string | null): string | null => {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  try {
    const cleanPath = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
    const { data } = supabase.storage
      .from('member-avatars')
      .getPublicUrl(cleanPath);
    return data?.publicUrl || trimmed;
  } catch {
    return trimmed;
  }
};

const playBeepSound = () => {
  try {
    const audio = new Audio(beepSoundUrl);
    audio.currentTime = 0;
    audio.play().catch((err) => {
      console.warn('Audio playback prevented or failed:', err);
    });
  } catch (err) {
    console.warn('Audio creation error:', err);
  }
};

const getCameraErrorMessage = getFriendlyCameraError;

const extractCleanMemberId = (rawCode: string): string => {
  let cleaned = (rawCode || '').trim();

  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed = JSON.parse(cleaned);
      cleaned =
        parsed.memberId ||
        parsed.member_id ||
        parsed.id ||
        parsed.code ||
        parsed.cardNumber ||
        cleaned;
    } catch (_) {}
  }

  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    try {
      const url = new URL(cleaned);
      const queryId =
        url.searchParams.get('id') ||
        url.searchParams.get('memberId') ||
        url.searchParams.get('token');
      if (queryId) return queryId.trim();
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length > 0) return segments[segments.length - 1].trim();
    } catch (_) {}
  }

  if (cleaned.includes(':')) {
    const parts = cleaned.split(':');
    const memPart = parts.find(
      (p) =>
        p.toUpperCase().startsWith('MEM-') ||
        p.toUpperCase().startsWith('MEM') ||
        p.toUpperCase().startsWith('REG-') ||
        p.toUpperCase().startsWith('REC-')
    );
    if (memPart) return memPart.trim();
    return parts[0].trim();
  }

  return cleaned;
};

const generateUniqueWalkInName = (
  baseName: string,
  existingLogs: any[]
): string => {
  const cleanBase = (baseName || '')
    .replace(/\s*\(\d+\)$/, '')
    .trim()
    .toUpperCase();

  if (!cleanBase) return 'WALK-IN GUEST';

  const matchingWalkIns = existingLogs.filter((log: any) => {
    const isWalkIn = (log.customer_type || '').toLowerCase() === 'walk-in';
    if (!isWalkIn) return false;
    const name = (log.customer_name || '').toUpperCase().trim();
    const logCleanBase = name.replace(/\s*\(\d+\)$/, '').trim();
    return logCleanBase === cleanBase;
  });

  if (matchingWalkIns.length === 0) {
    return cleanBase;
  }

  const existingNumbers = new Set<number>();
  let hasBaseWithoutNumber = false;

  for (const log of matchingWalkIns) {
    const name = (log.customer_name || '').toUpperCase().trim();
    const match = name.match(/\((\d+)\)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num)) {
        existingNumbers.add(num);
      }
    } else {
      hasBaseWithoutNumber = true;
    }
  }

  if (!hasBaseWithoutNumber) {
    return cleanBase;
  }

  let nextNumber = 1;
  while (existingNumbers.has(nextNumber)) {
    nextNumber++;
  }

  return `${cleanBase} (${nextNumber})`;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuidLike = (val?: string | null): boolean =>
  Boolean(val && UUID_REGEX.test(val.trim()));

const readCachedSubscriptionsAndCards = (): {
  subscriptions: Subscription[];
  cards: MemberCard[];
  members: Member[];
} => {
  let subscriptions: Subscription[] = [];
  let cards: MemberCard[] = [];
  let members: Member[] = [];
  try {
    const cachedRaw =
      (typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem('members_sanitized_cache')
        : null) ||
      (typeof localStorage !== 'undefined'
        ? localStorage.getItem('members_sanitized_cache')
        : null);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw);
      if (Array.isArray(parsed)) {
        members = parsed;
      } else {
        if (Array.isArray(parsed?.members)) members = parsed.members;
        if (Array.isArray(parsed?.subscriptions)) subscriptions = parsed.subscriptions;
        if (Array.isArray(parsed?.cards)) cards = parsed.cards;
      }
    }

    if (cards.length === 0) {
      const cardsRaw =
        (typeof localStorage !== 'undefined'
          ? localStorage.getItem('palomar_cards_cache_v1')
          : null) ||
        (typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem('palomar_cards_cache_v1')
          : null);
      if (cardsRaw) {
        const parsedCards = JSON.parse(cardsRaw);
        if (Array.isArray(parsedCards)) cards = parsedCards;
      }
    }
  } catch {
    // ignore storage read error
  }
  return { subscriptions, cards, members };
};

const mapRawMembersWithCache = (
  mList: Member[],
  sListOverride?: Subscription[],
  cListOverride?: MemberCard[]
): MemberProfile[] => {
  if (!Array.isArray(mList) || mList.length === 0) return [];
  const cachedMeta = readCachedSubscriptionsAndCards();
  const sList =
    sListOverride && sListOverride.length > 0
      ? sListOverride
      : cachedMeta.subscriptions;
  const cList =
    cListOverride && cListOverride.length > 0 ? cListOverride : cachedMeta.cards;

  const now = getServerNow();
  return mList.map((m) => {
    const activeSub = sList.find(
      (s) =>
        (s.member_id === m.member_id || s.member_id === m.id) &&
        s.status === 'Active'
    );
    const membershipName = activeSub ? activeSub.plan_name : 'No Active Plan';
    const expDateStr = activeSub
      ? new Date(activeSub.end_date).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : 'N/A';
    let calculatedStatus: MemberProfile['status'] = 'Expired';
    if (m.status === 'Suspended') {
      calculatedStatus = 'Suspended';
    } else if (activeSub) {
      const diffDays = Math.ceil(
        (new Date(activeSub.end_date).getTime() - now.getTime()) /
          (1000 * 60 * 60 * 24)
      );
      if (diffDays <= 0) calculatedStatus = 'Expired';
      else if (diffDays <= 7) calculatedStatus = 'Expires Soon';
      else calculatedStatus = 'Active';
    }
    const memberCards = cList
      .filter((c) => c.member_id === m.member_id || c.member_id === m.id)
      .map((c) => c.card_number);

    return {
      id: m.id,
      name:
        m.full_name && !isUuidLike(m.full_name)
          ? m.full_name
          : m.member_id || 'Unknown Member',
      memberId: m.member_id,
      membership: membershipName,
      status: calculatedStatus,
      phone: m.phone || '',
      email: m.email || '',
      address: m.address || '',
      regDate: m.created_at
        ? new Date(m.created_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : 'N/A',
      expDate: expDateStr,
      lastVisit: 'Recent',
      todayVisits: 0,
      cardNumbers: memberCards,
      avatarUrl: resolveAvatarUrl(m.image_url || m.avatar_url),
      updatedAt: m.updated_at || m.created_at || null,
    };
  });
};

const getInitialCachedMemberProfiles = (): MemberProfile[] => {
  try {
    const { members, subscriptions, cards } = readCachedSubscriptionsAndCards();
    return mapRawMembersWithCache(members, subscriptions, cards);
  } catch {
    return [];
  }
};

export const LogbookRecordAttendance: React.FC<
  LogbookRecordAttendanceProps
> = ({ isOpen, initialSearch = '', onClose, onCheckInSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile } = useAuthStore() as any;
  const { activeSession, isSessionOpen } = useCashSessionStore();
  const { isLocked, getLockReason } = useSessionLock();
  const { isBatterySaver } = useBatterySaver();
  const isSubmittingRef = useRef(false);
  const lastLoadedDynamicMsRef = useRef<number>(0);
  const hasHydratedDraftRef = useRef(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const [dynamicMembers, setDynamicMembers] = useState<MemberProfile[]>(
    getInitialCachedMemberProfiles
  );
  const [todayLogs, setTodayLogs] = useState<any[]>([]);

  const dynamicMembersRef = useRef<MemberProfile[]>(
    getInitialCachedMemberProfiles()
  );
  const walkinRegularFeeRef = useRef<number | null>(null);

  const [memberSearch, setMemberSearch] = useState('');
  const [suggestions, setSuggestions] = useState<MemberProfile[]>([]);
  const [selectedClient, setSelectedClient] = useState<SelectedClient | null>(
    null
  );

  const [filterMode, setFilterMode] = useState<'non-member' | 'member'>(
    'non-member'
  );
  const [walkInPassType, setWalkInPassType] = useState<
    'walkin_regular' | 'walkin_student'
  >('walkin_regular');

  const [photoModal, setPhotoModal] = useState<{
    name: string;
    memberId?: string;
    url: string | null;
  } | null>(null);
  const [showLiveScanner, setShowLiveScanner] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [cameras, setCameras] = useState<CameraDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(() => {
    try {
      return localStorage.getItem('preferred_camera_id') || '';
    } catch {
      return '';
    }
  });
  const scannerRef = useRef<CameraBarcodeScanner | null>(null);
  const isProcessingScanRef = useRef(false);
  const lastScannedTimeRef = useRef(0);

  const [selectedEntry, setSelectedEntry] = useState<
    'walkin_regular' | 'walkin_student' | 'member_entry' | null
  >(null);

  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'GCash'>('Cash');
  const [amountReceived, setAmountReceived] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');

  const [adminOverride, setAdminOverride] = useState(false);

  // Dynamic rates state
  const [walkinRegularFee, setWalkinRegularFee] = useState<number | null>(null);
  const [walkinStudentFee, setWalkinStudentFee] = useState<number | null>(null);
  const [yearlyMemberFee, setYearlyMemberFee] = useState<number | null>(null);
  const [gcashFeeRate, setGcashFeeRate] = useState<number | null>(null);

  const [isRatesLoading, setIsRatesLoading] = useState(true);
  const [ratesError, setRatesError] = useState<string | null>(null);

  const stopAllCameraTracks = useCallback(() => {
    if (scannerRef.current) {
      void scannerRef.current.stop().catch(() => {});
      scannerRef.current = null;
    }
    stopMediaStreamTracks('live-qr-reader');
  }, []);

  useEffect(() => {
    if (selectedClient) {
      if (selectedClient.isWalkIn) {
        setAdminOverride(true);
      } else {
        setAdminOverride(false);
      }
    }
  }, [selectedClient]);

  const loadRates = useCallback(async () => {
    setIsRatesLoading(true);
    setRatesError(null);

    try {
      const ratesData = await getEffectiveRates();

      if (
        ratesData &&
        ratesData.regular_walk_in !== null &&
        ratesData.regular_walk_in !== undefined &&
        ratesData.student_walk_in !== null &&
        ratesData.student_walk_in !== undefined
      ) {
        const regFee = Number(ratesData.regular_walk_in);
        walkinRegularFeeRef.current = regFee;
        setWalkinRegularFee(regFee);
        setWalkinStudentFee(Number(ratesData.student_walk_in));

        const resolvedYearly =
          ratesData.yearly_walk_in ??
          ratesData.yearly_walkin ??
          ratesData.yearly_member_checkin_fee ??
          ratesData.yearly_checkin_fee;

        setYearlyMemberFee(resolvedYearly !== null && resolvedYearly !== undefined ? Number(resolvedYearly) : 70.0);
        setGcashFeeRate(Number(ratesData.gcash_fee ?? 10));
      } else {
        const activeSettings = await settingsService.load().catch(() => null);
        if (
          activeSettings?.regular_walkin_fee == null ||
          activeSettings?.student_walkin_fee == null
        ) {
          throw new Error('Pricing data is missing or incomplete in Supabase.');
        }

        const regFee = Number(activeSettings.regular_walkin_fee);
        walkinRegularFeeRef.current = regFee;
        setWalkinRegularFee(regFee);
        setWalkinStudentFee(Number(activeSettings.student_walkin_fee));
        const resolvedSettingYearly =
          activeSettings.yearly_member_checkin_fee ??
          (activeSettings as any)?.yearly_walk_in ??
          (activeSettings as any)?.yearly_walkin_fee;

        setYearlyMemberFee(
          resolvedSettingYearly !== null && resolvedSettingYearly !== undefined
            ? Number(resolvedSettingYearly)
            : 70.0
        );
        setGcashFeeRate(Number(activeSettings.gcash_fee ?? 10));
      }
    } catch (err: any) {
      walkinRegularFeeRef.current = null;
      setWalkinRegularFee(null);
      setWalkinStudentFee(null);
      setYearlyMemberFee(null);
      setGcashFeeRate(null);
      setRatesError('Unable to Retrieve Rates');
    } finally {
      setIsRatesLoading(false);
    }
  }, []);

  const loadDynamicMembers = useCallback(async () => {
    try {
      const [members, subscriptions, cards, attendanceList] =
        await Promise.all([
          memberService.getAll().catch(() => []),
          subscriptionService.getAll().catch(() => []),
          cardService.getAll().catch(() => []),
          (async () => {
            const isOff = typeof navigator !== 'undefined' && !navigator.onLine;
            if (isOff) return [];
            try {
              const timeoutPromise = new Promise<any[]>((resolve) =>
                setTimeout(() => resolve([]), 1500)
              );
              const queryPromise = supabase
                .from('attendance')
                .select('id, member_id, check_in_time')
                .is('deleted_at', null)
                .order('check_in_time', { ascending: false })
                .limit(2000)
                .then((res) => res.data || []);
              return await Promise.race([queryPromise, timeoutPromise]);
            } catch {
              return [];
            }
          })(),
        ]);

      const now = getServerNow();

      const mappedProfiles: MemberProfile[] = members.map((m: Member) => {
        const activeSub = subscriptions.find(
          (s: Subscription) =>
            s.member_id === m.member_id && s.status === 'Active'
        );

        let membershipName = activeSub ? activeSub.plan_name : 'No Active Plan';
        let expDateStr = activeSub
          ? new Date(activeSub.end_date).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : 'N/A';

        let calculatedStatus: MemberProfile['status'] = 'Expired';
        if (m.status === 'Suspended') {
          calculatedStatus = 'Suspended';
        } else if (activeSub) {
          const endDate = new Date(activeSub.end_date);
          const diffDays = Math.ceil(
            (endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
          );
          if (diffDays <= 0) {
            calculatedStatus = 'Expired';
          } else if (diffDays <= 7) {
            calculatedStatus = 'Expires Soon';
          } else {
            calculatedStatus = 'Active';
          }
        }

        const memberCards = cards
          .filter((c: MemberCard) => c.member_id === m.member_id)
          .map((c: MemberCard) => c.card_number);

        const memberVisits = attendanceList.filter(
          (a: any) => a.member_id === m.member_id
        );
        const lastVisitRecord = memberVisits[0];
        const lastVisitStr = lastVisitRecord
          ? new Date(lastVisitRecord.check_in_time).toLocaleDateString(
              'en-US',
              { month: 'short', day: 'numeric', year: 'numeric' }
            )
          : 'First Visit';

        const todayVisits = memberVisits.filter((a: any) => {
          const d = new Date(a.check_in_time);
          return (
            d.getDate() === now.getDate() &&
            d.getMonth() === now.getMonth() &&
            d.getFullYear() === now.getFullYear()
          );
        }).length;

        const resolvedPhoto = resolveAvatarUrl(m.image_url || m.avatar_url);

        return {
          id: m.id,
          name: m.full_name,
          memberId: m.member_id,
          membership: membershipName,
          status: calculatedStatus,
          phone: m.phone || '',
          email: m.email || '',
          address: m.address || '',
          regDate: m.created_at
            ? new Date(m.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })
            : 'N/A',
          expDate: expDateStr,
          lastVisit: lastVisitStr,
          todayVisits,
          cardNumbers: memberCards,
          avatarUrl: resolvedPhoto,
          updatedAt: m.updated_at || m.created_at || null,
        };
      });

      dynamicMembersRef.current = mappedProfiles;
      setDynamicMembers(mappedProfiles);
    } catch (e) {
      console.error('Failed to load dynamic member records:', e);
    }
  }, []);

  const loadTodayLogs = useCallback(async () => {
    try {
      const todayDateStr = getServerNow().toLocaleDateString('en-CA');
      const startOfDayIso = new Date(`${todayDateStr}T00:00:00+08:00`).toISOString();
      const endOfDayIso = new Date(`${todayDateStr}T23:59:59.999+08:00`).toISOString();

      let remoteLogs: any[] = [];
      try {
        const { data } = await supabase
          .from('attendance')
          .select('*')
          .is('deleted_at', null)
          .gte('check_in_time', startOfDayIso)
          .lte('check_in_time', endOfDayIso);

        if (data) remoteLogs = data;
      } catch (e) {
        console.warn('Failed to load today logs:', e);
      }

      let pendingAttendance: any[] = [];
      try {
        const vaultItems = await getDecryptedPendingTransactions();
        pendingAttendance = vaultItems
          .filter(
            (v: any) =>
              v.type === 'attendance' &&
              v.payload?.action !== 'CASH_SESSION_OPEN_OFFLINE'
          )
          .map((v: any) => ({
            id: v.id,
            ...v.payload,
            check_in_time: v.payload.check_in_time || v.createdAt,
          }));
      } catch {}

      setTodayLogs([...pendingAttendance, ...remoteLogs]);
    } catch (e) {
      console.warn('Failed to load today logs:', e);
    }
  }, []);

  const duplicateLog = useMemo(() => {
    if (!selectedClient || selectedClient.isWalkIn) return null;

    const sMemId = (selectedClient.memberId || '').trim().toLowerCase();
    const sId = (selectedClient.id || '').trim().toLowerCase();
    const sName = (selectedClient.name || '').trim().toLowerCase();

    return todayLogs.find((log: any) => {
      const lMemId = (log.member_id || '').trim().toLowerCase();
      const lName = (log.customer_name || '').trim().toLowerCase();

      const matchesMemberId = Boolean(
        (sMemId && lMemId && sMemId === lMemId) ||
        (sId && lMemId && sId === lMemId)
      );

      const matchesName = Boolean(sName && lName && sName === lName);

      return matchesMemberId || matchesName;
    });
  }, [selectedClient, todayLogs]);

  const isLockedByDuplicate = Boolean(
    duplicateLog && !adminOverride && !selectedClient?.isWalkIn
  );

  const walkInPreviewName = useMemo(() => {
    if (!memberSearch.trim()) return '';
    return generateUniqueWalkInName(memberSearch.trim(), todayLogs);
  }, [memberSearch, todayLogs]);

  const handleSelectMember = useCallback((member: MemberProfile) => {
    let safeName = (member.name || '').trim();
    if (!safeName || isUuidLike(safeName)) {
      const fromRef = dynamicMembersRef.current.find(
        (m) =>
          (member.id && m.id === member.id) ||
          (member.memberId && m.memberId === member.memberId)
      );
      if (fromRef?.name && !isUuidLike(fromRef.name)) {
        safeName = fromRef.name;
      } else {
        const { members: cachedM } = readCachedSubscriptionsAndCards();
        const foundCached = cachedM.find(
          (m) =>
            (member.id && m.id === member.id) ||
            (member.memberId && m.member_id === member.memberId)
        );
        if (foundCached?.full_name && !isUuidLike(foundCached.full_name)) {
          safeName = foundCached.full_name;
        }
      }
    }

    const client: SelectedClient = {
      id: member.id,
      name: (safeName || member.memberId || 'MEMBER').toUpperCase(),
      memberId: member.memberId,
      phone: member.phone,
      regDate: member.regDate,
      membership: member.membership,
      status: member.status,
      isWalkIn: false,
      avatarUrl: member.avatarUrl || null,
      updatedAt: member.updatedAt || null,
    };
    setSelectedClient(client);
    setMemberSearch('');
    setSuggestions([]);
    setAdminOverride(false);

    if (member.status === 'Active' || member.status === 'Expires Soon') {
      setSelectedEntry('member_entry');
    } else if (member.status === 'Expired') {
      setSelectedEntry('walkin_regular');
    } else {
      setSelectedEntry(null);
    }
  }, []);

  const handleBarcodeOrQrScanned = useCallback(
    async (scannedText: string) => {
      const raw = scannedText.trim();
      if (!raw) return;

      const now = Date.now();
      if (isProcessingScanRef.current || now - lastScannedTimeRef.current < 1200) {
        return;
      }
      isProcessingScanRef.current = true;
      lastScannedTimeRef.current = now;

      const cleanId = extractCleanMemberId(raw);
      const cleanIdUpper = sanitizeFilterValue(cleanId.toUpperCase());
      const rawUpper = sanitizeFilterValue(raw.toUpperCase());

      if (cleanIdUpper.startsWith('REG-') || rawUpper.startsWith('REG-')) {
        try {
          const regOr = [
            cleanIdUpper && `id.ilike.${cleanIdUpper}`,
            rawUpper && `id.ilike.${rawUpper}`,
          ]
            .filter(Boolean)
            .join(',');

          const { data: regData } = regOr
            ? await supabase
                .from('online_registrations')
                .select('*')
                .is('deleted_at', null)
                .or(regOr)
                .maybeSingle()
            : { data: null };

          if (regData) {
            playBeepSound();
            stopAllCameraTracks();
            setShowLiveScanner(false);
            onClose();
            navigate('/members/plans', {
              state: {
                openWizard: true,
                initialStep: 1,
                initialIntakeMode: 'Manual',
                prefillData: regData,
              },
            });
            return;
          }
        } catch (err) {
          console.warn('Registration lookup error:', err);
        }
      }

      const matchedMember = dynamicMembers.find((m) => {
        const mid = (m.memberId || '').toUpperCase();
        const dbId = (m.id || '').toUpperCase();
        const mName = (m.name || '').toUpperCase();
        const mPhone = (m.phone || '').trim();

        return (
          mid === cleanIdUpper ||
          mid === rawUpper ||
          dbId === cleanIdUpper ||
          dbId === rawUpper ||
          mName === cleanIdUpper ||
          (mPhone && mPhone === cleanId) ||
          m.cardNumbers.some(
            (c) =>
              c.toUpperCase() === cleanIdUpper || c.toUpperCase() === rawUpper
          )
        );
      });

      if (matchedMember) {
        playBeepSound();
        stopAllCameraTracks();
        setShowLiveScanner(false);
        setFilterMode('member');
        handleSelectMember(matchedMember);
        toast.success(
          `Verified: ${matchedMember.name} (${matchedMember.memberId})`,
          { toastId: 'verified-member-toast' }
        );
        setTimeout(() => {
          isProcessingScanRef.current = false;
        }, 800);
        return;
      }

      try {
        const [members, subscriptions] = await Promise.all([
          memberService.getAll(),
          subscriptionService.getAll(),
        ]);

        const freshMatch = members.find(
          (m: Member) =>
            (m.member_id || '').toUpperCase() === cleanIdUpper ||
            (m.member_id || '').toUpperCase() === rawUpper ||
            (m.id || '').toUpperCase() === cleanIdUpper ||
            (m.id || '').toUpperCase() === rawUpper ||
            (m.full_name || '').toUpperCase() === cleanIdUpper ||
            (m.phone && m.phone.trim() === cleanId)
        );

        if (freshMatch) {
          playBeepSound();
          stopAllCameraTracks();
          setShowLiveScanner(false);
          setFilterMode('member');

          const enriched = mapRawMembersWithCache(
            [freshMatch],
            subscriptions
          )[0];

          handleSelectMember(enriched);

          toast.success(`Verified: ${enriched.name}`, {
            toastId: 'verified-member-toast',
          });
          setTimeout(() => {
            isProcessingScanRef.current = false;
          }, 800);
          return;
        }
      } catch (err) {
        console.warn('Fallback member lookup error:', err);
      }

      stopAllCameraTracks();
      setShowLiveScanner(false);
      if (isUuidLike(cleanId) || isUuidLike(raw)) {
        toast.error(
          'Member QR ID was recognized, but the profile was not found in offline cache. Search by name instead.',
          { toastId: 'uuid-not-found-toast' }
        );
        setFilterMode('member');
        setMemberSearch('');
      } else {
        setFilterMode('non-member');
        setMemberSearch(cleanId);
        toast.info(`Scanned: "${cleanId}". Select pass type to proceed.`, {
          toastId: 'scanned-guest-toast',
        });
      }
      setTimeout(() => {
        isProcessingScanRef.current = false;
      }, 800);
    },
    [dynamicMembers, handleSelectMember, navigate, onClose]
  );

  const resetForm = useCallback(() => {
    isProcessingScanRef.current = false;
    lastScannedTimeRef.current = 0;
    useModalDraftStore.getState().clearDraft(location.pathname, 'logbook-attendance');
    setMemberSearch('');
    setSuggestions([]);
    setSelectedClient(null);
    setSelectedEntry(null);
    setWalkInPassType('walkin_regular');
    setPaymentMethod('Cash');
    setAmountReceived('');
    setReferenceNumber('');
    setAdminOverride(false);
    setShowLiveScanner(false);
    setPhotoModal(null);
    setFilterMode('non-member');
    stopAllCameraTracks();
  }, [location.pathname, stopAllCameraTracks]);

  useEffect(() => {
    if (isOpen) {
      // Fast synchronous cache hydration
      const cached = getInitialCachedMemberProfiles();
      if (cached.length > 0 && dynamicMembersRef.current.length === 0) {
        setDynamicMembers(cached);
        dynamicMembersRef.current = cached;
      }

      // Also query IndexedDB immediately to ensure offline access with cached subscriptions & cards
      getCachedMembersFromIndexedDB().then((idbList) => {
        if (Array.isArray(idbList) && idbList.length > 0 && dynamicMembersRef.current.length === 0) {
          const mapped = mapRawMembersWithCache(idbList as Member[]);
          setDynamicMembers(mapped);
          dynamicMembersRef.current = mapped;
        }
      }).catch(() => {});

      const nowMs = Date.now();
      const shouldSkipHeavyPoll =
        isBatterySaver &&
        dynamicMembersRef.current.length > 0 &&
        walkinRegularFeeRef.current !== null &&
        nowMs - lastLoadedDynamicMsRef.current < 120000;

      if (!shouldSkipHeavyPoll) {
        loadRates();
        loadDynamicMembers();
        lastLoadedDynamicMsRef.current = nowMs;
      }
      loadTodayLogs();
      isSubmittingRef.current = false;
      setIsSubmitting(false);

      // Restore draft if present and no explicit initialSearch override
      hasHydratedDraftRef.current = false;
      const savedDraft = !initialSearch?.trim()
        ? useModalDraftStore.getState().getDraft<{
            memberSearch?: string;
            selectedClient?: SelectedClient | null;
            filterMode?: 'non-member' | 'member';
            walkInPassType?: 'walkin_regular' | 'walkin_student';
            selectedEntry?: 'walkin_regular' | 'walkin_student' | 'member_entry' | null;
            paymentMethod?: 'Cash' | 'GCash';
            amountReceived?: string;
            referenceNumber?: string;
            adminOverride?: boolean;
          }>(location.pathname, 'logbook-attendance')
        : undefined;

      if (savedDraft) {
        setMemberSearch(savedDraft.memberSearch || '');
        setSelectedClient(savedDraft.selectedClient ?? null);
        setFilterMode(savedDraft.filterMode || 'non-member');
        setWalkInPassType(savedDraft.walkInPassType || 'walkin_regular');
        setSelectedEntry(savedDraft.selectedEntry ?? null);
        setPaymentMethod(savedDraft.paymentMethod || 'Cash');
        setAmountReceived(savedDraft.amountReceived || '');
        setReferenceNumber(savedDraft.referenceNumber || '');
        setAdminOverride(Boolean(savedDraft.adminOverride));
        setShowLiveScanner(false);
        setPhotoModal(null);
      } else if (!initialSearch?.trim()) {
        resetForm();
      }
      hasHydratedDraftRef.current = true;
    } else {
      hasHydratedDraftRef.current = false;
      setShowLiveScanner(false);
      stopAllCameraTracks();
    }
  }, [isOpen, isBatterySaver, initialSearch, location.pathname, loadRates, loadDynamicMembers, loadTodayLogs, resetForm, stopAllCameraTracks]);

  useEffect(() => {
    if (!isOpen || !hasHydratedDraftRef.current || isSuccess) return;
    useModalDraftStore.getState().setDraft(location.pathname, 'logbook-attendance', {
      memberSearch,
      selectedClient,
      filterMode,
      walkInPassType,
      selectedEntry,
      paymentMethod,
      amountReceived,
      referenceNumber,
      adminOverride,
    });
  }, [
    isOpen,
    isSuccess,
    location.pathname,
    memberSearch,
    selectedClient,
    filterMode,
    walkInPassType,
    selectedEntry,
    paymentMethod,
    amountReceived,
    referenceNumber,
    adminOverride,
  ]);

  useEffect(() => {
    if (!isOpen || !initialSearch || !initialSearch.trim()) return;

    const query = initialSearch.trim().toLowerCase();
    const cleanQuery = extractCleanMemberId(query).toLowerCase();

    const tryMatchMembers = (list: MemberProfile[]): boolean => {
      if (list.length === 0) return false;
      const matchedMember = list.find(
        (m) =>
          (m.memberId || '').toLowerCase() === cleanQuery ||
          (m.memberId || '').toLowerCase() === query ||
          (m.id || '').toLowerCase() === cleanQuery ||
          (m.id || '').toLowerCase() === query ||
          (m.name || '').toLowerCase() === query ||
          (m.name || '').toLowerCase().includes(query) ||
          m.phone === query ||
          m.cardNumbers.some(
            (c) => c.toLowerCase() === query || c.toLowerCase() === cleanQuery
          )
      );

      if (matchedMember) {
        setFilterMode('member');
        handleSelectMember(matchedMember);
        return true;
      }
      return false;
    };

    const activeList =
      dynamicMembers.length > 0
        ? dynamicMembers
        : getInitialCachedMemberProfiles();

    if (activeList.length > 0) {
      if (!tryMatchMembers(activeList)) {
        if (isUuidLike(initialSearch.trim())) {
          setFilterMode('member');
          setMemberSearch('');
        } else {
          setFilterMode('non-member');
          setMemberSearch(initialSearch.trim().toUpperCase());
        }
      }
    } else {
      getCachedMembersFromIndexedDB()
        .then((idbList) => {
          const enriched = mapRawMembersWithCache(idbList as Member[]);
          if (enriched.length > 0) {
            setDynamicMembers(enriched);
            dynamicMembersRef.current = enriched;
            if (!tryMatchMembers(enriched)) {
              if (isUuidLike(initialSearch.trim())) {
                setFilterMode('member');
                setMemberSearch('');
              } else {
                setFilterMode('non-member');
                setMemberSearch(initialSearch.trim().toUpperCase());
              }
            }
          }
        })
        .catch(() => {});
    }
  }, [isOpen, initialSearch, dynamicMembers, handleSelectMember]);

  useEffect(() => {
    if (!isOpen || !showLiveScanner) {
      stopAllCameraTracks();
      return;
    }

    listVideoCameras()
      .then((devices) => {
        if (devices && devices.length > 0) {
          setCameras(devices);

          setSelectedCameraId((prev) => {
            if (prev && devices.some((d) => d.id === prev)) {
              return prev;
            }
            const backCam = devices.find((d) => {
              const label = d.label.toLowerCase();
              return (
                label.includes('back') ||
                label.includes('rear') ||
                label.includes('environment') ||
                label.includes('facing back')
              );
            });
            return backCam ? backCam.id : devices[0].id;
          });
        }
      })
      .catch((err) => console.warn('Camera list error:', err));
  }, [isOpen, showLiveScanner, stopAllCameraTracks]);

  const handleCycleCamera = () => {
    isProcessingScanRef.current = false;
    stopAllCameraTracks();

    if (cameras.length > 1) {
      const idx = cameras.findIndex((c) => c.id === selectedCameraId);
      const next = cameras[(idx + 1) % cameras.length];
      setSelectedCameraId(next.id);
      try {
        localStorage.setItem('preferred_camera_id', next.id);
      } catch {
        // ignore storage error
      }
      toast.info(`Switched to ${next.label}`, { autoClose: 1400 });
    } else {
      setSelectedCameraId('');
      setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
    }
  };

  useEffect(() => {
    let scanner: CameraBarcodeScanner | null = null;
    let isCancelled = false;

    if (!isOpen || !showLiveScanner) {
      stopAllCameraTracks();
      return;
    }

    isProcessingScanRef.current = false;

    const timer = setTimeout(() => {
      const element = document.getElementById('live-qr-reader');
      if (!element || isCancelled) return;

      scanner = new CameraBarcodeScanner();
      scannerRef.current = scanner;

      scanner
        .start({
          containerId: 'live-qr-reader',
          mode: 'hybrid',
          deviceId: selectedCameraId || undefined,
          facingMode,
          fps: isBatterySaver ? 10 : 18,
          onStreamReady: ({ cameras: listedCameras, activeDeviceId }) => {
            if (isCancelled) return;
            if (listedCameras.length > 0) {
              setCameras(listedCameras);
            }
            if (activeDeviceId) {
              setSelectedCameraId((prev) => prev || activeDeviceId);
            }
          },
          onDecode: (decodedText) => {
            if (!isCancelled) {
              handleBarcodeOrQrScanned(decodedText);
            }
          },
        })
        .catch((err) => {
          if (!isCancelled) {
            const reason = getCameraErrorMessage(err);
            toast.error(`Camera Error: ${reason}`);
            setShowLiveScanner(false);
            stopAllCameraTracks();
          }
        });
    }, 150);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
      if (scanner) {
        void scanner.stop().catch(() => {});
      }
      if (scannerRef.current === scanner) {
        scannerRef.current = null;
      }
    };
  }, [
    isOpen,
    showLiveScanner,
    selectedCameraId,
    facingMode,
    handleBarcodeOrQrScanned,
    isBatterySaver,
    stopAllCameraTracks,
  ]);

  const handleMemberSearchChange = (val: string) => {
    setMemberSearch(val);
    if (!val.trim()) {
      setSuggestions([]);
      return;
    }
    const query = val.toLowerCase().trim();
    let currentList = dynamicMembers;

    if (currentList.length === 0) {
      currentList = getInitialCachedMemberProfiles();
      if (currentList.length > 0) {
        setDynamicMembers(currentList);
        dynamicMembersRef.current = currentList;
      }
    }

    const filtered = currentList.filter(
      (m) =>
        m.name.toLowerCase().includes(query) ||
        m.memberId.toLowerCase().includes(query) ||
        m.phone.includes(query) ||
        m.cardNumbers.some((card) => card.toLowerCase().includes(query))
    );
    setSuggestions(filtered);

    // If still empty, search IndexedDB directly as fallback
    if (filtered.length === 0) {
      getCachedMembersFromIndexedDB().then((idbList) => {
        if (Array.isArray(idbList) && idbList.length > 0) {
          const idbRawMatched = idbList.filter((m: any) => {
            const name = (m.full_name || '').toLowerCase();
            const memId = (m.member_id || '').toLowerCase();
            const rowId = (m.id || '').toLowerCase();
            const phone = (m.phone || '').toLowerCase();
            return (
              name.includes(query) ||
              memId.includes(query) ||
              rowId === query ||
              phone.includes(query)
            );
          });

          if (idbRawMatched.length > 0) {
            setSuggestions(mapRawMembersWithCache(idbRawMatched as Member[]));
          }
        }
      }).catch(() => {});
    }

    const exactMatch = currentList.find(
      (m) =>
        m.memberId.toLowerCase() === query ||
        m.phone === query ||
        m.cardNumbers.some((c) => c.toLowerCase() === query)
    );
    if (exactMatch && filterMode === 'member') {
      handleSelectMember(exactMatch);
    }
  };

  const handleContinueAsWalkIn = () => {
    const query = memberSearch.trim();
    if (!query) {
      toast.warning('Please enter a guest name.');
      return;
    }

    const uniqueName = generateUniqueWalkInName(query, todayLogs);
    const client: SelectedClient = {
      name: uniqueName,
      isWalkIn: true,
    };
    setSelectedClient(client);
    setMemberSearch('');
    setSuggestions([]);
    setAdminOverride(true);
    setSelectedEntry(walkInPassType);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!memberSearch.trim()) return;

      if (filterMode === 'member') {
        if (suggestions.length > 0) {
          handleSelectMember(suggestions[0]);
        }
      } else {
        handleContinueAsWalkIn();
      }
    }
  };

  const handleRedirectToSubscription = () => {
    setShowLiveScanner(false);
    stopAllCameraTracks();
    onClose();
    navigate('/members/plans');
  };

  const handleStartScan = () => {
    isProcessingScanRef.current = false;
    lastScannedTimeRef.current = 0;
    setMemberSearch('');
    setSuggestions([]);
    setShowLiveScanner((prev) => !prev);
  };

  const derivedBilling = useMemo(() => {
    if (
      walkinRegularFee === null ||
      walkinStudentFee === null ||
      yearlyMemberFee === null ||
      gcashFeeRate === null
    ) {
      return {
        subtotal: 0,
        title: 'Pricing Unavailable',
        convenienceFee: 0,
        totalDue: 0,
        calculatedChange: 0,
      };
    }

    let subtotal = 0;
    let title = 'None Selected';

    if (selectedEntry === 'walkin_regular') {
      subtotal = walkinRegularFee;
      title = 'Walk-In Regular Pass';
    } else if (selectedEntry === 'walkin_student') {
      subtotal = walkinStudentFee;
      title = 'Walk-In Student Pass';
    } else if (
      selectedEntry === 'member_entry' &&
      selectedClient &&
      !selectedClient.isWalkIn
    ) {
      const isYearly = selectedClient.membership
        ?.toLowerCase()
        .includes('year');
      if (isYearly) {
        subtotal = yearlyMemberFee;
        title = 'Yearly Member Entry';
      } else {
        subtotal = 0;
        title = 'Monthly Member Entry';
      }
    }

    const convenienceFee =
      paymentMethod === 'GCash' && subtotal > 0 ? gcashFeeRate : 0;
    const totalDue = Math.max(0, subtotal + convenienceFee);
    const calculatedChange = Math.max(
      0,
      (Number(amountReceived) || 0) - totalDue
    );

    return {
      subtotal,
      title,
      convenienceFee,
      totalDue,
      calculatedChange,
    };
  }, [
    selectedEntry,
    selectedClient,
    paymentMethod,
    amountReceived,
    walkinRegularFee,
    walkinStudentFee,
    yearlyMemberFee,
    gcashFeeRate,
  ]);

  // Comparison figures between standard walk-in and member plan rate
  const regularWalkInPrice = walkinRegularFee ?? 0;
  const isMemberPlanEntry =
    selectedEntry === 'member_entry' &&
    Boolean(selectedClient && !selectedClient.isWalkIn);
  const memberSavings = isMemberPlanEntry
    ? Math.max(0, regularWalkInPrice - derivedBilling.subtotal)
    : 0;

  useEffect(() => {
    if (paymentMethod === 'Cash') {
      setAmountReceived(
        derivedBilling.totalDue > 0 ? derivedBilling.totalDue.toString() : ''
      );
    } else {
      setAmountReceived('');
    }
  }, [paymentMethod, derivedBilling.totalDue]);

  const handleCompleteCheckIn = async () => {
    if (
      isSubmittingRef.current ||
      isSuccess ||
      !selectedClient ||
      ratesError ||
      walkinRegularFee === null ||
      walkinStudentFee === null
    ) {
      return;
    }

    const canOperateSession = isSessionOpen || useCashSessionStore.getState().canProcessOfflineTransactions();
    const sessionId = activeSession?.id || useCashSessionStore.getState().getLastKnownSessionId();
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;

    if (isLocked || !canOperateSession) {
      toast.error(
        'Cannot record check-in: Cash drawer session is closed. Please open a cash session first in Cash Management.'
      );
      return;
    }

    if (duplicateLog && !adminOverride && !selectedClient.isWalkIn) {
      toast.error('Duplicate attendance requires override confirmation.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    if (paymentMethod === 'GCash' && derivedBilling.totalDue > 0) {
      if (!/^\d{13}$/.test(referenceNumber.trim())) {
        toast.error('GCash reference number must be exactly 13 digits.');
        return;
      }
    }
    const gcashFeeVal =
      paymentMethod === 'GCash' && derivedBilling.totalDue > 0
        ? derivedBilling.convenienceFee
        : 0;
    const gcashRefVal =
      paymentMethod === 'GCash' && derivedBilling.totalDue > 0
        ? referenceNumber.trim()
        : undefined;

    let finalCustomerName = selectedClient.name;
    if (selectedClient.isWalkIn) {
      finalCustomerName = generateUniqueWalkInName(
        selectedClient.name,
        todayLogs
      );
    } else if (!finalCustomerName || isUuidLike(finalCustomerName)) {
      const resolvedMember = dynamicMembersRef.current.find(
        (m) =>
          (selectedClient.id && m.id === selectedClient.id) ||
          (selectedClient.memberId && m.memberId === selectedClient.memberId)
      );
      if (resolvedMember?.name && !isUuidLike(resolvedMember.name)) {
        finalCustomerName = resolvedMember.name.toUpperCase();
      } else {
        const { members: cachedM } = readCachedSubscriptionsAndCards();
        const foundM = cachedM.find(
          (m) =>
            (selectedClient.id && m.id === selectedClient.id) ||
            (selectedClient.memberId && m.member_id === selectedClient.memberId)
        );
        if (foundM?.full_name && !isUuidLike(foundM.full_name)) {
          finalCustomerName = foundM.full_name.toUpperCase();
        }
      }
    }

    const currentProcessor =
      profile?.username ||
      (user?.email
        ? user.email.toLowerCase().includes('wolf.palomar')
          ? 'SUPERADMIN'
          : user.email.split('@')[0]
        : 'Staff');

    const insertPayload = {
      member_id: selectedClient.isWalkIn
        ? null
        : selectedClient.memberId || null,
      customer_name: finalCustomerName,
      customer_type: selectedClient.isWalkIn ? 'Walk-In' : 'Existing Member',
      plan_name: derivedBilling.title,
      entry_fee: derivedBilling.totalDue,
      base_price: derivedBilling.subtotal,
      gcash_fee: gcashFeeVal,
      card_fee: 0,
      gcash_ref_no: gcashRefVal || null,
      payment_method: derivedBilling.totalDue > 0 ? paymentMethod : 'Cash',
      staff_name: currentProcessor,
      processed_by: currentProcessor,
      cash_session_id: sessionId || null,
    };

    const auditDescription = `Recorded check-in for "${finalCustomerName}" (${selectedClient.isWalkIn ? 'Walk-In' : 'Member'} - ${derivedBilling.title}): Entry Fee ₱${derivedBilling.totalDue.toFixed(2)} via ${derivedBilling.totalDue > 0 ? paymentMethod : 'Cash'}.`;

    if (!isOnline) {
      try {
        const vaultId = await stagePendingTransaction({
          type: 'attendance',
          cashSessionId: sessionId || '',
          userId: user?.id || 'staff',
          userName: currentProcessor,
          payload: insertPayload,
        });

        const checkInRecord = {
          id: vaultId,
          timestamp: new Date().toISOString(),
          memberId: selectedClient.isWalkIn ? null : selectedClient.memberId,
          customerName: finalCustomerName,
          customerType: selectedClient.isWalkIn ? 'Walk-In' : 'Existing Member',
          categoryOrPlan: derivedBilling.title,
          paymentMethod: derivedBilling.totalDue > 0 ? paymentMethod : 'Cash',
          amountPaid: derivedBilling.totalDue,
          basePrice: derivedBilling.subtotal,
          gcashFee: gcashFeeVal,
          cardFee: 0,
          gcashRefNo: gcashRefVal,
          referenceNumber: gcashRefVal,
          paymentRef: gcashRefVal,
          paymentStatus: 'Paid',
          status: selectedClient.isWalkIn
            ? 'Active'
            : selectedClient.status || 'Active',
          cash_session_id: sessionId || null,
          processed_by: currentProcessor,
          staff_name: currentProcessor,
          sync_status: 'pending',
        };

        setIsSuccess(true);
        triggerHapticFormSuccess();
        stopAllCameraTracks();

        setTimeout(
          () => {
            onCheckInSuccess(checkInRecord);
            setIsSuccess(false);
            isSubmittingRef.current = false;
            setIsSubmitting(false);
            onClose();
          },
          isBatterySaver ? 600 : 1500
        );
        return;
      } catch (vaultErr: any) {
        toast.error(`Offline vault storage failed: ${vaultErr.message}`);
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
    }

    try {
      const { data: inserted, error } = await supabase
        .from('attendance')
        .insert([insertPayload])
        .select()
        .single();

      if (error) throw error;

      try {
        await logAudit('ATTENDANCE_CHECKIN', auditDescription, inserted.id);
      } catch (auditErr) {
        console.warn('Background logbook audit failed:', auditErr);
      }

      const checkInRecord = {
        id: String(inserted.id),
        timestamp: inserted.check_in_time,
        memberId: selectedClient.isWalkIn ? null : selectedClient.memberId,
        customerName: finalCustomerName,
        customerType: selectedClient.isWalkIn ? 'Walk-In' : 'Existing Member',
        categoryOrPlan: derivedBilling.title,
        paymentMethod: derivedBilling.totalDue > 0 ? paymentMethod : 'Cash',
        amountPaid: derivedBilling.totalDue,
        basePrice: derivedBilling.subtotal,
        gcashFee: gcashFeeVal,
        cardFee: 0,
        gcashRefNo: gcashRefVal,
        referenceNumber: gcashRefVal,
        paymentRef: gcashRefVal,
        paymentStatus: 'Paid',
        status: selectedClient.isWalkIn
          ? 'Active'
          : selectedClient.status || 'Active',
        cash_session_id: inserted.cash_session_id || sessionId || null,
        processed_by: currentProcessor,
        staff_name: currentProcessor,
        sync_status: 'synced',
      };

      useCashSessionStore.getState().recalculateMetrics();

      setIsSuccess(true);
      triggerHapticFormSuccess();
      stopAllCameraTracks();

      setTimeout(
        () => {
          onCheckInSuccess(checkInRecord);
          resetForm();
          setIsSuccess(false);
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          onClose();
        },
        isBatterySaver ? 600 : 1500
      );
    } catch (err: any) {
      if (canOperateSession && sessionId) {
        try {
          const vaultId = await stagePendingTransaction({
            type: 'attendance',
            cashSessionId: sessionId || '',
            userId: user?.id || 'staff',
            userName: user?.email || 'Reception',
            payload: insertPayload,
          });

          const checkInRecord = {
            id: vaultId,
            timestamp: new Date().toISOString(),
            memberId: selectedClient.isWalkIn ? null : selectedClient.memberId,
            customerName: finalCustomerName,
            customerType: selectedClient.isWalkIn ? 'Walk-In' : 'Existing Member',
            categoryOrPlan: derivedBilling.title,
            paymentMethod: derivedBilling.totalDue > 0 ? paymentMethod : 'Cash',
            amountPaid: derivedBilling.totalDue,
            basePrice: derivedBilling.subtotal,
            gcashFee: gcashFeeVal,
            cardFee: 0,
            gcashRefNo: gcashRefVal,
            referenceNumber: gcashRefVal,
            paymentRef: gcashRefVal,
            paymentStatus: 'Paid',
            status: selectedClient.isWalkIn
              ? 'Active'
              : selectedClient.status || 'Active',
            cash_session_id: sessionId || null,
            sync_status: 'pending',
          };

          setIsSuccess(true);
          triggerHapticFormSuccess();
          stopAllCameraTracks();
          setTimeout(
            () => {
              onCheckInSuccess(checkInRecord);
              resetForm();
              setIsSuccess(false);
              isSubmittingRef.current = false;
              setIsSubmitting(false);
              onClose();
            },
            isBatterySaver ? 600 : 1500
          );
          toast.info('Connection interrupted. Check-in held in encrypted offline vault.');
          return;
        } catch {
          // fallback to error
        }
      }

      console.error('Check-in error:', err);
      toast.error(err.message || 'Failed to complete check-in.');
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const isFormValid = useMemo(() => {
    const canOperate = isSessionOpen || useCashSessionStore.getState().canProcessOfflineTransactions();
    if (!canOperate || isLocked) return false;
    if (ratesError || walkinRegularFee === null || walkinStudentFee === null) {
      return false;
    }
    if (!selectedClient || !selectedEntry) return false;
    if (duplicateLog && !adminOverride && !selectedClient.isWalkIn)
      return false;

    if (selectedEntry === 'member_entry' && selectedClient.status) {
      if (
        selectedClient.status === 'Expired' ||
        selectedClient.status === 'Suspended'
      ) {
        return false;
      }
    }

    if (derivedBilling.totalDue === 0) return true;

    if (paymentMethod === 'Cash') {
      return (Number(amountReceived) || 0) >= derivedBilling.totalDue;
    } else {
      return /^\d{13}$/.test(referenceNumber.trim());
    }
  }, [
    isSessionOpen,
    isLocked,
    ratesError,
    walkinRegularFee,
    walkinStudentFee,
    selectedClient,
    selectedEntry,
    duplicateLog,
    adminOverride,
    paymentMethod,
    amountReceived,
    referenceNumber,
    derivedBilling.totalDue,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && selectedClient && selectedEntry) {
        e.preventDefault();
        if (isFormValid && !isSubmitting) {
          handleCompleteCheckIn();
        }
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, selectedClient, selectedEntry, isFormValid, isSubmitting]);

  if (!isOpen) return null;

  return createPortal(
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setShowLiveScanner(false);
        stopAllCameraTracks();
        onClose();
      }}
      title={isSuccess ? 'CHECK-IN CONFIRMED' : 'Reception Check-In'}
      className={`w-full mx-auto my-auto ${
        isSuccess ? 'max-w-md p-6 sm:p-8' : 'max-w-lg p-4 sm:p-5'
      } bg-(--bg-card) text-(--color-text) border border-(--border-color) overflow-visible transition-all duration-300 relative text-left`}
    >
      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 z-50">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => {
            setShowLiveScanner(false);
            stopAllCameraTracks();
            onClose();
          }}
          className="w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full text-(--color-text)/50 hover:text-(--color-text) hover:bg-(--bg-input) transition-colors cursor-pointer shrink-0"
          aria-label="Close Dialog"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <AnimatePresence mode="wait">
        {/* CASE 1: FETCHING ERROR */}
        {ratesError ? (
          <motion.div
            key="attendance-rates-error"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="py-6 px-4 text-center space-y-4"
          >
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border-2 border-rose-500/30 text-rose-500 flex items-center justify-center mx-auto shadow-sm">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div className="space-y-1.5 max-w-sm mx-auto">
              <h3 className="text-base font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">
                Unable to Retrieve Rates
              </h3>
              <p className="text-xs text-(--color-text)/70 leading-relaxed">
                {ratesError}
              </p>
            </div>

            <div className="pt-3 space-y-2">
              <Button
                type="button"
                variant="primary"
                onClick={loadRates}
                className="w-full py-3 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry Rate Connection</span>
              </Button>

              <button
                type="button"
                onClick={() => {
                  setShowLiveScanner(false);
                  stopAllCameraTracks();
                  onClose();
                }}
                className="w-full py-2.5 bg-(--bg-input) hover:bg-(--bg-card) border border-(--border-color) rounded-xl text-xs font-bold text-(--color-text)/80 hover:text-(--color-text) uppercase tracking-wider cursor-pointer transition-colors"
              >
                Close Window
              </button>
            </div>
          </motion.div>
        ) : isRatesLoading ? (
          /* CASE 2: LOADING SPINNER */
          <motion.div
            key="attendance-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="py-16 flex flex-col items-center justify-center space-y-2"
          >
            <Loader2 className="w-8 h-8 text-(--color-primary) animate-spin" />
          </motion.div>
        ) : !isSuccess ? (
          /* CASE 3: STANDARD ATTENDANCE FORM */
          <motion.div
            key="attendance-form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.2 } }}
            className="max-h-[80vh] overflow-y-auto pr-1 pb-12 space-y-3 font-sans"
          >
            {/* FILTER MODE TOGGLE SWITCH */}
            {!selectedClient && (
              <div className="flex bg-(--bg-input) p-1 rounded-xl border border-(--border-color)">
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('non-member');
                    setMemberSearch('');
                    setSuggestions([]);
                  }}
                  className={`flex-1 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    filterMode === 'non-member'
                      ? 'bg-(--color-primary) text-white shadow-md'
                      : 'text-(--color-text)/60 hover:text-(--color-text)'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Non-Members</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('member');
                    setMemberSearch('');
                    setSuggestions([]);
                  }}
                  className={`flex-1 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    filterMode === 'member'
                      ? 'bg-(--color-primary) text-white shadow-md'
                      : 'text-(--color-text)/60 hover:text-(--color-text)'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Members Only</span>
                </button>
              </div>
            )}

            {/* SEARCH INPUT & CAMERA TRIGGER */}
            {!selectedClient && (
              <div className="space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold text-(--color-text) block uppercase tracking-wider">
                  {filterMode === 'non-member'
                    ? 'ENTER WALK-IN GUEST NAME'
                    : 'SEARCH MEMBER OR SCAN BADGE'}
                </label>

                <div className="relative group">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-(--color-text)/40 group-focus-within:text-(--color-primary)" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => handleMemberSearchChange(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    disabled={showLiveScanner}
                    placeholder={
                      showLiveScanner
                        ? 'CAMERA SCANNER ACTIVE...'
                        : filterMode === 'non-member'
                          ? 'TYPE GUEST NAME...'
                          : 'TYPE NAME, PHONE, CARD CODE OR ID...'
                    }
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    className={`w-full pl-10 pr-20 py-2.5 sm:py-3 bg-(--bg-input) border border-(--border-color) rounded-xl text-xs sm:text-sm font-bold uppercase transition-all ${
                      showLiveScanner
                        ? 'opacity-50 cursor-not-allowed text-(--color-text)/40'
                        : 'text-(--color-text) placeholder:text-(--color-text)/30 focus:border-(--color-primary) focus:ring-2 focus:ring-[var(--color-primary)]/20'
                    }`}
                    autoFocus
                  />

                  {memberSearch && !showLiveScanner && (
                    <button
                      type="button"
                      onClick={() => setMemberSearch('')}
                      className="absolute right-11 top-1/2 -translate-y-1/2 w-6 h-6 aspect-square p-0 flex items-center justify-center hover:bg-(--bg-card) rounded-full text-(--color-text)/40 hover:text-(--color-text) transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleStartScan}
                    className={`absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 aspect-square p-0 shrink-0 rounded-full transition-all cursor-pointer flex items-center justify-center ${
                      showLiveScanner
                        ? 'bg-(--color-primary) text-white shadow-lg ring-2 ring-[var(--color-primary)]/50'
                        : 'text-(--color-text)/60 hover:text-(--color-primary) hover:bg-(--bg-card)'
                    }`}
                  >
                    <QrCode className="w-4.5 h-4.5" />
                  </button>
                </div>

                {/* LIVE CAMERA VIEWFINDER */}
                {showLiveScanner && (
                  <div className="mt-2 p-3 bg-(--bg-page) border border-(--border-color) rounded-2xl relative text-center animate-fade-in z-30 shadow-2xl space-y-2">
                    <style>{`
                      #live-qr-reader {
                        width: 100% !important;
                        height: 100% !important;
                        border: none !important;
                        background: transparent !important;
                        position: relative !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        overflow: hidden !important;
                      }
                      #live-qr-reader__scan_region {
                        width: 100% !important;
                        height: 100% !important;
                        position: absolute !important;
                        inset: 0 !important;
                        display: flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                        overflow: hidden !important;
                        background: transparent !important;
                      }
                      #live-qr-reader video {
                        width: 100% !important;
                        height: 100% !important;
                        object-fit: cover !important;
                        position: absolute !important;
                        inset: 0 !important;
                        border-radius: 1rem !important;
                      }
                      #qr-shaded-region,
                      #live-qr-reader__scan_region svg,
                      #live-qr-reader__scan_region img,
                      #live-qr-reader__dashboard,
                      #live-qr-reader__dashboard_section,
                      #live-qr-reader__header_message {
                        display: none !important;
                      }
                    `}</style>

                    <div className="flex items-center justify-between border-b border-(--border-color) pb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full bg-emerald-500 ${
                            isBatterySaver ? '' : 'animate-ping'
                          }`}
                        />
                        {isBatterySaver
                          ? 'LIVE CAMERA (ECO 10 FPS)'
                          : 'LIVE CAMERA ACTIVE'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowLiveScanner(false);
                          stopAllCameraTracks();
                        }}
                        className="w-7 h-7 flex items-center justify-center text-xs text-(--color-text)/60 hover:text-(--color-text) hover:bg-(--bg-card) rounded-full cursor-pointer transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="relative w-full h-64 sm:h-72 rounded-2xl overflow-hidden bg-(--bg-page) border border-(--border-color) flex items-center justify-center shadow-inner">
                      <div id="live-qr-reader" className="w-full h-full" />
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-4">
                        <div className="w-52 h-52 sm:w-56 sm:h-56 border border-(--color-primary)/40 rounded-2xl relative flex items-center justify-center">
                          <div className="absolute -top-1.5 -left-1.5 w-6 h-6 border-t-[3.5px] border-l-[3.5px] border-(--color-primary) rounded-tl-xl" />
                          <div className="absolute -top-1.5 -right-1.5 w-6 h-6 border-t-[3.5px] border-r-[3.5px] border-(--color-primary) rounded-tr-xl" />
                          <div className="absolute -bottom-1.5 -left-1.5 w-6 h-6 border-b-[3.5px] border-l-[3.5px] border-(--color-primary) rounded-bl-xl" />
                          <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 border-b-[3.5px] border-r-[3.5px] border-(--color-primary) rounded-br-xl" />

                          <motion.div
                            animate={{ y: ['-100%', '100%'] }}
                            transition={{
                              repeat: Infinity,
                              repeatType: 'reverse',
                              duration: 1.5,
                              ease: 'easeInOut',
                            }}
                            className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_15px_#10b981]"
                          />
                        </div>
                      </div>
                    </div>

                    {cameras.length > 1 && (
                      <div className="flex items-center justify-center pt-2">
                        <button
                          type="button"
                          onClick={handleCycleCamera}
                          className="px-4 py-1.5 bg-(--bg-input) hover:bg-(--bg-card) text-(--color-primary-light) border border-(--border-color) rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-md transition-all"
                        >
                          <SwitchCamera className="w-4 h-4" />
                          <span>Switch Camera</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* DEFAULT EMPTY STATE BANNER */}
                {!memberSearch.trim() && !showLiveScanner && (
                  <div className="py-7 px-4 border-2 border-dashed border-(--border-color) rounded-2xl bg-slate-50/50 dark:bg-zinc-900/40 text-center flex flex-col items-center justify-center space-y-2.5 animate-fade-in select-none">
                    <div className="w-12 h-12 rounded-2xl bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-xs">
                      {filterMode === 'non-member' ? (
                        <User className="w-6 h-6 stroke-[2.2]" />
                      ) : (
                        <Users className="w-6 h-6 stroke-[2.2]" />
                      )}
                    </div>

                    <div className="space-y-0.5">
                      <h4 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                        {filterMode === 'non-member'
                          ? 'Process Non-Member Walk-In'
                          : 'Search Member Record'}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium max-w-xs leading-relaxed">
                        {filterMode === 'non-member'
                          ? 'Type the guest name above to choose a regular or student daily pass.'
                          : 'Type a member name, phone number, card code, or scan a badge to verify.'}
                      </p>
                    </div>

                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-zinc-800 text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                      <QrCode className="w-3 h-3 text-blue-500" />
                      Barcode / QR Ready
                    </span>
                  </div>
                )}

                {/* MEMBERS ONLY TAB SEARCH RESULTS */}
                {filterMode === 'member' && memberSearch.trim().length > 0 && (
                  <div className="mt-3 space-y-3 animate-fade-in">
                    {suggestions.length > 0 ? (
                      <div className="space-y-1.5">
                        <span className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-white block uppercase tracking-wider px-0.5">
                          REGISTERED MEMBERS FOUND ({suggestions.length})
                        </span>

                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {suggestions.map((m) => {
                            const isSuspended = m.status === 'Suspended';
                            const isLocked = isSuspended;
                            const isNonActive = m.status !== 'Active';

                            return (
                              <div
                                key={m.id}
                                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all ${
                                  isLocked
                                    ? 'bg-slate-50/50 dark:bg-zinc-900/40 border-(--border-color) opacity-60'
                                    : 'bg-(--bg-card) border-(--border-color) hover:border-slate-300 dark:hover:border-zinc-700 shadow-xs'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPhotoModal({
                                        name: m.name,
                                        memberId: m.memberId,
                                        url: m.avatarUrl || null,
                                      })
                                    }
                                    className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-zinc-800 border border-(--border-color) overflow-hidden flex items-center justify-center font-black text-slate-900 dark:text-white text-xs shrink-0 cursor-pointer hover:ring-2 hover:ring-blue-500 transition-all group relative"
                                    title="Click to verify member photo"
                                  >
                                    {m.avatarUrl ? (
                                      <CachedImg
                                        src={m.avatarUrl}
                                        updatedAt={m.updatedAt}
                                        alt={m.name}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <span>{m.name[0]?.toUpperCase()}</span>
                                    )}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                      <Eye className="w-3.5 h-3.5 text-white" />
                                    </div>
                                  </button>

                                  <div className="min-w-0 flex-1 text-left">
                                    <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate uppercase leading-snug">
                                      {m.name}
                                    </div>
                                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {m.membership} •{' '}
                                      <span className="font-mono text-[10px]">
                                        {m.memberId}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {isNonActive && (
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                        isSuspended
                                          ? 'bg-red-500/20 text-red-500 dark:text-red-400 border border-red-500/30'
                                          : m.status === 'Expired'
                                            ? 'bg-rose-500/20 text-rose-500 dark:text-rose-400 border border-rose-500/30'
                                            : 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                      }`}
                                    >
                                      {m.status}
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() => handleSelectMember(m)}
                                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-slate-500 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    Select
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="py-7 px-4 border-2 border-dashed border-(--border-color) rounded-2xl bg-slate-50/50 dark:bg-zinc-900/40 text-center flex flex-col items-center justify-center space-y-3 animate-fade-in select-none">
                        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-xs">
                          <UserPlus className="w-6 h-6 stroke-[2.2]" />
                        </div>

                        <div className="space-y-0.5">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                            No Registered Members Found
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium max-w-xs leading-relaxed">
                            No registered members match &ldquo;
                            <strong className="text-slate-800 dark:text-slate-200">
                              {memberSearch.toUpperCase()}
                            </strong>
                            &rdquo;. You can enroll them into a plan below.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={handleRedirectToSubscription}
                          className="w-full max-w-xs py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                        >
                          <span>ENROLL IN SUBSCRIPTION PLANS</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* NON-MEMBERS TAB WALK-IN PROCESSOR CARD */}
                {filterMode === 'non-member' &&
                  memberSearch.trim().length > 0 && (
                    <div className="mt-3 p-4 bg-slate-50 dark:bg-zinc-900/80 border-2 border-dashed border-(--border-color) rounded-2xl flex flex-col items-center justify-center text-center space-y-3 shadow-sm animate-fade-in">
                      <div className="flex items-center justify-center gap-2 text-slate-800 dark:text-slate-200 font-black text-sm uppercase tracking-wide">
                        <User className="w-4 h-4 text-blue-500" />
                        <span>
                          NAME:{' '}
                          <span className="text-blue-600 dark:text-blue-400 font-mono underline underline-offset-4">
                            {walkInPreviewName}
                          </span>
                        </span>
                      </div>

                      <div className="w-full space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                          SELECT WALK-IN PASS TYPE
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setWalkInPassType('walkin_regular')}
                            className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                              walkInPassType === 'walkin_regular'
                                ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 ring-2 ring-blue-500/50'
                                : 'border-(--border-color) bg-(--bg-card) hover:border-slate-400 dark:hover:border-zinc-600'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                  walkInPassType === 'walkin_regular'
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                <Ticket className="w-3.5 h-3.5" />
                              </div>
                              <div className="min-w-0 text-left">
                                <div className="text-[11px] font-bold text-slate-900 dark:text-white uppercase truncate">
                                  Regular
                                </div>
                                <div className="text-[9px] text-slate-500 truncate">
                                  Standard
                                </div>
                              </div>
                            </div>
                            <div className="text-right font-mono text-xs font-extrabold text-slate-900 dark:text-white shrink-0 ml-1">
                              {walkinRegularFee !== null
                                ? `₱${walkinRegularFee.toFixed(2)}`
                                : '...'}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setWalkInPassType('walkin_student')}
                            className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                              walkInPassType === 'walkin_student'
                                ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 ring-2 ring-blue-500/50'
                                : 'border-(--border-color) bg-(--bg-card) hover:border-slate-400 dark:hover:border-zinc-600'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                  walkInPassType === 'walkin_student'
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                <GraduationCap className="w-3.5 h-3.5" />
                              </div>
                              <div className="min-w-0 text-left">
                                <div className="text-[11px] font-bold text-slate-900 dark:text-white uppercase truncate">
                                  Student
                                </div>
                                <div className="text-[9px] text-amber-500 font-bold truncate">
                                  ID Req.
                                </div>
                              </div>
                            </div>
                            <div className="text-right font-mono text-xs font-extrabold text-slate-900 dark:text-white shrink-0 ml-1">
                              {walkinStudentFee !== null
                                ? `₱${walkinStudentFee.toFixed(2)}`
                                : '...'}
                            </div>
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={
                          !memberSearch.trim() ||
                          walkinRegularFee === null ||
                          walkinStudentFee === null
                        }
                        onClick={handleContinueAsWalkIn}
                        className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-slate-500 disabled:opacity-40 text-white font-black text-sm uppercase tracking-widest rounded-xl transition-all shadow-lg hover:shadow-blue-500/20 active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <span>PROCESS WALK-IN</span>
                        <ChevronRight className="w-5 h-5" />
                      </button>

                      {memberSearch.trim() && (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                          Press{' '}
                          <kbd className="px-1.5 py-0.5 bg-slate-200 dark:bg-zinc-800 rounded font-mono text-[9px]">
                            Enter
                          </kbd>{' '}
                          or click button to proceed
                        </p>
                      )}
                    </div>
                  )}
              </div>
            )}

            {/* DUPLICATE CHECK-IN ALERT */}
            {duplicateLog && !selectedClient?.isWalkIn && (
              <div className="p-3.5 bg-amber-500/10 border-2 border-amber-500/40 text-amber-700 dark:text-amber-400 rounded-2xl flex flex-col items-center text-center space-y-2 animate-fade-in shadow-md">
                <div className="flex items-center justify-center gap-2 font-black text-xs sm:text-sm">
                  <AlertTriangle className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                  <span>Member already checked in today.</span>
                </div>

                <label className="inline-flex items-center justify-center gap-2 px-3.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 rounded-xl cursor-pointer transition-all shadow-xs">
                  <input
                    type="checkbox"
                    checked={adminOverride}
                    onChange={(e) => setAdminOverride(e.target.checked)}
                    className="w-4 h-4 rounded border-amber-500 text-blue-600 focus:ring-amber-500 accent-blue-600"
                  />
                  <span className="text-xs font-black text-amber-800 dark:text-amber-300 uppercase tracking-wider">
                    PROCEED ANYWAY (OVERRIDE)
                  </span>
                </label>
              </div>
            )}

            {/* VERIFIED CUSTOMER CARD */}
            {selectedClient && (
              <div className="p-3 bg-(--bg-input) border border-(--border-color) rounded-xl flex items-center justify-between gap-3 animate-fade-in">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoModal({
                        name: selectedClient.name,
                        memberId: selectedClient.memberId || undefined,
                        url: selectedClient.avatarUrl || null,
                      })
                    }
                    className="w-11 h-11 rounded-xl bg-(--color-primary) text-white overflow-hidden flex items-center justify-center font-black text-base shrink-0 cursor-pointer hover:ring-2 hover:ring-(--color-primary)/50 transition-all shadow-md"
                  >
                    {selectedClient.avatarUrl ? (
                      <CachedImg
                        src={selectedClient.avatarUrl}
                        updatedAt={selectedClient.updatedAt}
                        alt={selectedClient.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{selectedClient.name[0]?.toUpperCase()}</span>
                    )}
                  </button>

                  <div className="min-w-0 text-left space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-xs sm:text-sm text-(--color-text) truncate uppercase">
                        {selectedClient.name}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/20 text-amber-500 border border-amber-500/30">
                        {selectedClient.isWalkIn
                          ? 'WALK-IN GUEST'
                          : 'REGISTERED MEMBER'}
                      </span>
                    </div>
                    <p className="text-[11px] text-(--color-text)/60 truncate">
                      {selectedClient.isWalkIn
                        ? 'Non-Member Visitor'
                        : `${selectedClient.membership} • ID: ${selectedClient.memberId}`}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={resetForm}
                  className="px-2.5 py-1.5 rounded-lg bg-(--bg-card) hover:bg-(--bg-input) text-xs font-bold uppercase tracking-wider text-(--color-text) border border-(--border-color) transition-colors shrink-0 cursor-pointer"
                >
                  Change
                </button>
              </div>
            )}

            {/* PASS SELECTION, BILLING & CHECKOUT */}
            {selectedClient && (
              <div
                className={`space-y-3 transition-all duration-300 ${
                  isLockedByDuplicate
                    ? 'opacity-25 pointer-events-none grayscale select-none'
                    : 'opacity-100'
                }`}
              >
                {/* CHOOSE TODAY'S ENTRY PASS */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-900 dark:text-slate-100 block uppercase tracking-wider">
                    SELECT ENTRY PASS
                  </label>

                  {!selectedClient.isWalkIn &&
                    (selectedClient.status === 'Expired' ||
                      selectedClient.membership === 'No Active Plan') && (
                      <div className="p-2 bg-amber-500/10 border border-amber-500/30 rounded-xl text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase text-center mb-1">
                        ⚠️ MEMBERSHIP PLAN EXPIRED — DAILY ENTRY REQUIRED
                      </div>
                    )}

                  {selectedClient.isWalkIn ||
                  selectedClient.status === 'Expired' ||
                  selectedClient.membership === 'No Active Plan' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry('walkin_regular')}
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          selectedEntry === 'walkin_regular'
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 ring-2 ring-blue-500/50'
                            : 'border-(--border-color) bg-(--bg-card) hover:border-slate-400 dark:hover:border-zinc-600'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              selectedEntry === 'walkin_regular'
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Ticket className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white uppercase truncate">
                              Regular Pass
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              Daily pass
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono text-xs font-extrabold text-slate-900 dark:text-white shrink-0 ml-1">
                          {walkinRegularFee !== null
                            ? `₱${walkinRegularFee.toFixed(2)}`
                            : '...'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedEntry('walkin_student')}
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          selectedEntry === 'walkin_student'
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 ring-2 ring-blue-500/50'
                            : 'border-(--border-color) bg-(--bg-card) hover:border-slate-400 dark:hover:border-zinc-600'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              selectedEntry === 'walkin_student'
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <GraduationCap className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white uppercase truncate">
                              Student Pass
                            </div>
                            <div className="text-[10px] text-amber-500 font-bold truncate">
                              ID required
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono text-xs font-extrabold text-slate-900 dark:text-white shrink-0 ml-1">
                          {walkinStudentFee !== null
                            ? `₱${walkinStudentFee.toFixed(2)}`
                            : '...'}
                        </div>
                      </button>
                    </div>
                  ) : (
                    /* MEMBER PLAN ENTRY - HIGHLIGHTS BEFORE VS AFTER MEMBERSHIP SAVINGS */
                    <button
                      type="button"
                      onClick={() => setSelectedEntry('member_entry')}
                      className="w-full p-2.5 sm:p-3 rounded-xl border text-left flex items-center justify-between transition-all border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-2 ring-blue-500/50 cursor-pointer shadow-xs hover:bg-blue-50 dark:hover:bg-blue-950/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <UserCheck className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wide">
                              Member Plan Entry
                            </span>
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5">
                              <Sparkles className="w-2.5 h-2.5 text-emerald-500" />
                              <span>COVERED BY PLAN</span>
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                            {selectedClient.membership}
                          </div>
                        </div>
                      </div>

                      <div className="text-right font-mono shrink-0 ml-2">
                        {/* Before vs After Strike-Through Comparison */}
                        {regularWalkInPrice > 0 && (
                          <div className="text-[11px] text-slate-400 dark:text-zinc-500 font-semibold line-through">
                            ₱{regularWalkInPrice.toFixed(2)}
                          </div>
                        )}
                        <div className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400">
                          {selectedClient.membership
                            ?.toLowerCase()
                            .includes('year')
                            ? yearlyMemberFee !== null
                              ? `₱${yearlyMemberFee.toFixed(2)}`
                              : '...'
                            : '₱0.00'}
                        </div>
                      </div>
                    </button>
                  )}
                </div>

                {/* BILLING & PAYMENT SUMMARY */}
                {selectedEntry && (
                  <div className="p-3.5 bg-(--bg-input) border border-(--border-color) rounded-2xl space-y-3 shadow-xs text-xs">
                    <span className="text-xs font-bold uppercase tracking-wider text-(--color-text) block">
                      BILLING & SETTLEMENT
                    </span>

                    {derivedBilling.totalDue === 0 ? (
                      <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 rounded-xl space-y-1.5">
                        <div className="flex items-center gap-2 font-black text-xs leading-tight uppercase">
                          <UserCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>
                            NO PAYMENT REQUIRED. ACTIVE SUBSCRIPTION COVERS TODAY'S ENTRY.
                          </span>
                        </div>

                        {regularWalkInPrice > 0 && (
                          <div className="flex items-center gap-2 pl-6 text-[11px] font-mono flex-wrap">
                            <span className="text-slate-500 dark:text-slate-400">Standard Walk-In:</span>
                            <span className="line-through text-slate-400 dark:text-zinc-500 font-semibold">
                              ₱{regularWalkInPrice.toFixed(2)}
                            </span>
                            <span className="font-heading font-black text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-500/20 px-1.5 py-0.2 rounded border border-emerald-500/30">
                              You Saved ₱{regularWalkInPrice.toFixed(2)} (100% OFF)
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {/* PAYMENT METHOD SWITCHER */}
                        <div className="grid grid-cols-2 bg-(--bg-card) p-1 rounded-xl border border-(--border-color)">
                          {(['Cash', 'GCash'] as const).map((method) => {
                            const isActive = paymentMethod === method;
                            return (
                              <button
                                key={method}
                                type="button"
                                onClick={() => setPaymentMethod(method)}
                                className={`py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                  isActive
                                    ? 'bg-(--color-primary) text-white shadow-sm'
                                    : 'text-(--color-text)/60 hover:text-(--color-text)'
                                }`}
                              >
                                {method === 'Cash' ? (
                                  <>
                                    <Coins className="w-3.5 h-3.5" /> Cash
                                  </>
                                ) : (
                                  <>
                                    <CreditCard className="w-3.5 h-3.5" /> GCash
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* INPUTS: CASH AMOUNT OR GCASH REFERENCE NUMBER */}
                        {paymentMethod === 'Cash' ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-bold text-(--color-text)/80 uppercase">
                                Amount Received
                              </label>
                              {derivedBilling.totalDue > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAmountReceived(
                                      derivedBilling.totalDue.toFixed(2)
                                    )
                                  }
                                  className="text-[10px] font-mono font-bold uppercase text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                >
                                  Exact ₱{derivedBilling.totalDue.toFixed(2)}
                                </button>
                              )}
                            </div>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-(--color-text)/40 font-bold font-mono text-sm">
                                ₱
                              </span>
                              <input
                                type="number"
                                value={amountReceived}
                                onChange={(e) =>
                                  setAmountReceived(e.target.value)
                                }
                                placeholder="0.00"
                                autoComplete="off"
                                spellCheck={false}
                                autoCorrect="off"
                                className="w-full pl-8 pr-3 py-2 bg-(--bg-card) border border-(--border-color) rounded-xl outline-none text-(--color-text) font-mono font-bold text-sm focus:border-(--color-primary)"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-(--color-text)/80 uppercase">
                              GCash Reference Number (13 Digits) *
                            </label>
                            <input
                              type="text"
                              maxLength={13}
                              value={referenceNumber}
                              onChange={(e) =>
                                setReferenceNumber(
                                  e.target.value.replace(/\D/g, '').slice(0, 13)
                                )
                              }
                              placeholder="ENTER 13-DIGIT REFERENCE CODE..."
                              autoComplete="off"
                              spellCheck={false}
                              autoCorrect="off"
                              className="w-full px-3 py-2 bg-(--bg-card) border border-(--border-color) rounded-xl outline-none text-(--color-text) placeholder:text-(--color-text)/30 font-mono font-bold text-xs focus:border-(--color-primary)"
                            />
                            {/^\d{13}$/.test(referenceNumber.trim()) ? (
                              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-sans mt-0.5 flex items-center gap-1 font-bold">
                                <Check className="w-3 h-3" /> 13-digit GCash reference code validated.
                              </div>
                            ) : referenceNumber.trim().length > 0 ? (
                              <div className="text-[10px] text-amber-500 font-sans mt-0.5">
                                {13 - referenceNumber.trim().length} more digits needed (13 digits required).
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                    )}

                    {/* RECEIPT BREAKDOWN WITH STRIKE-THROUGH SAVINGS */}
                    <div className="p-2.5 rounded-xl bg-(--bg-card) border border-(--border-color) space-y-1.5 text-xs text-(--color-text)/80 font-medium">
                      <div className="flex justify-between gap-2">
                        <span>Pass Type:</span>
                        <span className="font-bold text-(--color-text) text-right uppercase break-words">
                          {derivedBilling.title}
                        </span>
                      </div>

                      {/* Display Before vs After comparison if client is utilizing member perk */}
                      {isMemberPlanEntry && regularWalkInPrice > 0 && (
                        <div className="flex justify-between text-slate-500 dark:text-slate-400">
                          <span>Standard Walk-In Rate:</span>
                          <span className="line-through font-mono">
                            ₱{regularWalkInPrice.toFixed(2)}
                          </span>
                        </div>
                      )}

                      {isMemberPlanEntry && memberSavings > 0 && (
                        <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                          <span>Member Plan Discount:</span>
                          <span className="font-mono">
                            -₱{memberSavings.toFixed(2)}{' '}
                            {derivedBilling.subtotal === 0 ? '(100% OFF)' : ''}
                          </span>
                        </div>
                      )}

                      <div className="flex justify-between items-center">
                        <span>Entry Fee:</span>
                        <div className="flex items-center gap-2">
                          {isMemberPlanEntry && regularWalkInPrice > derivedBilling.subtotal && (
                            <span className="line-through text-slate-400 dark:text-zinc-500 font-mono text-[11px]">
                              ₱{regularWalkInPrice.toFixed(2)}
                            </span>
                          )}
                          <span
                            className={`font-mono font-black ${
                              isMemberPlanEntry && derivedBilling.subtotal === 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-(--color-text)'
                            }`}
                          >
                            ₱{derivedBilling.subtotal.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {paymentMethod === 'GCash' &&
                        derivedBilling.convenienceFee > 0 && (
                          <div className="flex justify-between">
                            <span>GCash Fee:</span>
                            <span className="text-rose-500 font-bold font-mono">
                              +₱{derivedBilling.convenienceFee.toFixed(2)}
                            </span>
                          </div>
                        )}
                      {amountReceived &&
                        paymentMethod === 'Cash' &&
                        derivedBilling.totalDue > 0 && (
                          <div className="flex justify-between text-emerald-500 font-bold">
                            <span>Calculated Change:</span>
                            <span className="font-mono">
                              ₱{derivedBilling.calculatedChange.toFixed(2)}
                            </span>
                          </div>
                        )}
                    </div>

                    {/* TOTAL COST BANNER WITH BEFORE & AFTER BENEFIT */}
                    <div className="p-3 bg-(--bg-card) border-2 border-(--color-primary) rounded-2xl space-y-1 text-center shadow-lg">
                      <span className="text-[10px] font-black uppercase tracking-widest text-(--color-text)/60 block">
                        TOTAL AMOUNT TO PAY
                      </span>

                      {isMemberPlanEntry && memberSavings > 0 && (
                        <div className="flex items-center justify-center gap-2 pt-0.5">
                          <span className="line-through font-mono text-xs text-slate-400 dark:text-zinc-500">
                            ₱{regularWalkInPrice.toFixed(2)} Standard Rate
                          </span>
                          <span className="px-1.5 py-0.2 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9px] font-mono font-black uppercase tracking-wider border border-emerald-500/30">
                            SAVED ₱{memberSavings.toFixed(2)}
                          </span>
                        </div>
                      )}

                      <div className="text-2xl sm:text-3xl font-black font-mono tracking-tight text-emerald-500">
                        ₱{derivedBilling.totalDue.toFixed(2)}
                      </div>
                    </div>

                    {/* SUBMIT BUTTON */}
                    <div className="pt-1">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={handleCompleteCheckIn}
                        disabled={
                          !isFormValid ||
                          isSubmitting ||
                          isLockedByDuplicate ||
                          isLocked ||
                          (!isSessionOpen && !useCashSessionStore.getState().canProcessOfflineTransactions())
                        }
                        title={
                          isLocked || (!isSessionOpen && !useCashSessionStore.getState().canProcessOfflineTransactions())
                            ? getLockReason('record check-ins')
                            : undefined
                        }
                        className={`w-full py-3.5 bg-(--color-primary) hover:bg-(--color-primary-hover) text-white text-xs sm:text-sm font-black uppercase tracking-wider shadow-lg transition-all duration-200 disabled:opacity-50 ${
                          isLocked || (!isSessionOpen && !useCashSessionStore.getState().canProcessOfflineTransactions())
                            ? 'cursor-not-allowed opacity-50'
                            : 'cursor-pointer'
                        }`}
                      >
                        {isSubmitting
                          ? 'RECORDING CHECK-IN...'
                          : isLocked || (!isSessionOpen && !useCashSessionStore.getState().canProcessOfflineTransactions())
                            ? 'SESSION CLOSED (LOCKED)'
                            : 'COMPLETE CHECK-IN'}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        ) : (
          /* CASE 4: ATTENDANCE CONFIRMED BANNER */
          <motion.div
            key="attendance-success"
            initial={{ opacity: 0, scale: 0.85, y: 16 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: {
                type: 'spring',
                damping: 24,
                stiffness: 280,
                duration: 0.4,
              },
            }}
            exit={{
              opacity: 0,
              scale: 0.9,
              y: -16,
              transition: { duration: 0.25, ease: 'easeInOut' },
            }}
            className="py-12 flex flex-col items-center justify-center space-y-4"
          >
            <motion.div
              initial={{ scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{
                type: 'spring',
                damping: 18,
                stiffness: 300,
                delay: 0.08,
              }}
              className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xl shadow-emerald-500/25 ring-4 ring-emerald-500/20"
            >
              <Check className="w-8 h-8 stroke-[3]" />
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15, duration: 0.3 }}
              className="font-black text-xl text-(--color-text) uppercase tracking-wider font-heading text-center"
            >
              CHECK-IN AUTHORIZED
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.3 }}
              className="text-xs font-semibold text-slate-500 dark:text-slate-400 max-w-xs text-center uppercase tracking-wide"
            >
              Attendance record filed in the gym logbook.
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MEMBER PHOTO VERIFICATION LIGHTBOX MODAL */}
      {photoModal && (
        <Modal
          isOpen={!!photoModal}
          onClose={() => setPhotoModal(null)}
          title="MEMBER PHOTO VERIFICATION"
          className="w-full max-w-xs mx-auto p-5 text-center relative bg-(--bg-card) border border-(--border-color) text-(--color-text) z-120"
        >
          <button
            type="button"
            onClick={() => setPhotoModal(null)}
            className="absolute top-3 right-3 w-7 h-7 aspect-square p-0 flex items-center justify-center rounded-full text-(--color-text)/60 hover:text-(--color-text) bg-(--bg-input) hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="space-y-3 pt-2">
            <div className="w-48 h-48 mx-auto rounded-2xl overflow-hidden bg-(--bg-input) border-2 border-(--color-primary)/40 shadow-xl flex items-center justify-center relative">
              {photoModal.url ? (
                <CachedImg
                  src={photoModal.url}
                  alt={photoModal.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-16 h-16 text-(--color-text)/30" />
              )}
            </div>

            <div className="space-y-0.5">
              <h3 className="font-black text-sm text-(--color-text) uppercase">
                {photoModal.name}
              </h3>
              {photoModal.memberId && (
                <p className="text-xs font-mono font-bold text-(--color-primary-light)">
                  {photoModal.memberId}
                </p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </Modal>,
    document.body
  );
};