export type ReminderTone = 'friendly' | 'urgent' | 'winback';

export type RetentionUrgency =
  | 'expired_recent'
  | 'today'
  | 'critical'
  | 'upcoming';

export interface RetentionMemberCandidate {
  id: string;
  member_id: string;
  full_name: string;
  phone?: string;
  plan_type: string;
  end_date: string;
  daysRemaining: number; // Negative values represent recently expired days ago
  status: 'Active' | 'Expiring' | 'Expired';
  activeSubscriptionsCount?: number;
}

export interface FollowUpRecord {
  memberId: string;
  remindedAt: string; // ISO string
  remindedDate: string; // YYYY-MM-DD local date
  channel: 'sms' | 'copy' | 'call' | 'manual';
  tone?: ReminderTone;
  snoozedUntil?: string; // ISO string
  note?: string;
}

export type FollowUpStore = Record<string, FollowUpRecord>;

export const FOLLOW_UP_STORAGE_KEY = 'palomar_renewal_followups_v1';

/**
 * Formats a local YYYY-MM-DD date string for consistent same-day reminder tracking.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes Philippine phone numbers (09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX)
 * into clean dialable digits. Returns empty string if invalid/placeholder.
 */
export function normalizePhilippinePhone(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || /^n\/?a$/i.test(trimmed) || trimmed === '-') return '';

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return '';

  if (digits.startsWith('63') && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('9') && digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.startsWith('09') && digits.length === 11) {
    return digits;
  }
  return digits;
}

/**
 * Builds a safe sms: URI with encoded body text when a valid phone exists.
 */
export function buildSmsHref(rawPhone?: string | null, message = ''): string | null {
  const phone = normalizePhilippinePhone(rawPhone);
  if (!phone) return null;
  const encodedBody = encodeURIComponent(message);
  return encodedBody ? `sms:${phone}?body=${encodedBody}` : `sms:${phone}`;
}

/**
 * Builds a safe tel: URI when a valid phone exists.
 */
export function buildTelHref(rawPhone?: string | null): string | null {
  const phone = normalizePhilippinePhone(rawPhone);
  if (!phone) return null;
  return `tel:${phone}`;
}

/**
 * Returns a polite first name from a stored full name like "DELA CRUZ, JUAN M." or "JUAN DELA CRUZ".
 */
export function extractMemberFirstName(fullName?: string): string {
  if (!fullName || !fullName.trim()) return 'Member';
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  const parts = cleaned.includes(',')
    ? cleaned.split(',')[1]?.trim().split(' ') || []
    : cleaned.split(' ');
  const rawFirst = parts[0] || cleaned.split(' ')[0] || 'Member';
  return rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1).toLowerCase();
}

/**
 * Generates concise, ready-to-send renewal reminder copy tailored to tone and expiry window.
 */
export function buildRenewalReminderMessage(
  member: Pick<RetentionMemberCandidate, 'full_name' | 'plan_type' | 'end_date' | 'daysRemaining'>,
  options: {
    gymName?: string;
    tone?: ReminderTone;
  } = {}
): string {
  const firstName = extractMemberFirstName(member.full_name);
  const gymName = (options.gymName || 'Palomar Gym').trim();
  const plan = (member.plan_type || 'membership plan').trim();
  const days = member.daysRemaining;
  const tone: ReminderTone =
    options.tone || (days < 0 ? 'winback' : days <= 1 ? 'urgent' : 'friendly');

  if (tone === 'winback' || days < 0) {
    const expiredAgo = Math.abs(days);
    const agoText =
      expiredAgo <= 0
        ? 'recently'
        : expiredAgo === 1
          ? 'yesterday'
          : `${expiredAgo} days ago`;
    return `Hi ${firstName}! Your ${plan} at ${gymName} expired ${agoText} (${member.end_date}). Drop by the front desk anytime to renew and keep your fitness streak going!`;
  }

  if (tone === 'urgent' || days <= 1) {
    const timing = days === 0 ? 'today' : 'tomorrow';
    return `Hi ${firstName}, friendly reminder: your ${plan} at ${gymName} expires ${timing} (${member.end_date}). Visit the front desk or reply to renew without interrupting your workouts.`;
  }

  return `Hi ${firstName}! Your ${plan} at ${gymName} is expiring in ${days} days on ${member.end_date}. Let us know at the front desk if you'd like to renew early!`;
}

/**
 * Categorizes urgency for clean visual badges and prioritized sorting.
 */
export function categorizeRetentionUrgency(daysRemaining: number): RetentionUrgency {
  if (daysRemaining < 0) return 'expired_recent';
  if (daysRemaining === 0) return 'today';
  if (daysRemaining <= 2) return 'critical';
  return 'upcoming';
}

export function getUrgencyLabel(daysRemaining: number): string {
  if (daysRemaining < 0) {
    const ago = Math.abs(daysRemaining);
    return ago === 1 ? 'Expired 1d ago' : `Expired ${ago}d ago`;
  }
  if (daysRemaining === 0) return 'Expires Today';
  return `${daysRemaining}d left`;
}

/**
 * Returns whether a member has already been reminded today (local calendar day).
 */
export function isRemindedToday(
  record?: FollowUpRecord | null,
  todayKey: string = getLocalDateKey()
): boolean {
  if (!record) return false;
  return record.remindedDate === todayKey;
}

/**
 * Sorts retention candidates so unreminded urgent members appear first,
 * while members already reminded today sink cleanly to the bottom.
 */
export function sortRetentionCandidates(
  members: RetentionMemberCandidate[],
  store: FollowUpStore,
  todayKey: string = getLocalDateKey()
): RetentionMemberCandidate[] {
  const urgencyRank: Record<RetentionUrgency, number> = {
    today: 0,
    critical: 1,
    expired_recent: 2,
    upcoming: 3,
  };

  return [...members].sort((a, b) => {
    const aDone = isRemindedToday(store[a.member_id], todayKey) ? 1 : 0;
    const bDone = isRemindedToday(store[b.member_id], todayKey) ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const rankA = urgencyRank[categorizeRetentionUrgency(a.daysRemaining)];
    const rankB = urgencyRank[categorizeRetentionUrgency(b.daysRemaining)];
    if (rankA !== rankB) return rankA - rankB;

    if (a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }

    return a.full_name.localeCompare(b.full_name);
  });
}

/**
 * Safe storage read/write helpers (tolerant of private browsing / SSR / tests).
 */
export function readFollowUpStore(): FollowUpStore {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(FOLLOW_UP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as FollowUpStore) : {};
  } catch {
    return {};
  }
}

export function writeFollowUpStore(store: FollowUpStore): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FOLLOW_UP_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function markFollowUpInStore(
  store: FollowUpStore,
  memberId: string,
  channel: FollowUpRecord['channel'],
  options: { tone?: ReminderTone; note?: string; now?: Date } = {}
): FollowUpStore {
  const now = options.now || new Date();
  return {
    ...store,
    [memberId]: {
      memberId,
      remindedAt: now.toISOString(),
      remindedDate: getLocalDateKey(now),
      channel,
      tone: options.tone,
      note: options.note,
    },
  };
}

export function removeFollowUpInStore(
  store: FollowUpStore,
  memberId: string
): FollowUpStore {
  if (!(memberId in store)) return store;
  const next = { ...store };
  delete next[memberId];
  return next;
}

export function countPendingFollowUps(
  members: RetentionMemberCandidate[],
  store: FollowUpStore,
  todayKey: string = getLocalDateKey()
): number {
  return members.filter((m) => !isRemindedToday(store[m.member_id], todayKey)).length;
}
