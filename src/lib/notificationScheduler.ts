// src/lib/notificationScheduler.ts
import { LocalNotifications } from '@capacitor/local-notifications';
import { isCapacitorApp } from './platform';

export const SCHEDULE_PREFS_STORAGE_KEY = 'palomar_scheduled_notifications_v1';
export const SCHEDULE_CHANNEL_ID = 'wolf_scheduled_reminders';

// Dedicated 31-bit integer IDs reserved strictly for scheduled digest alerts
const ID_MEMBER_EXPIRY_DAILY = 910001;
const ID_INCIDENTS_DAILY = 910002;
const ID_APPROVALS_STOCK_DAILY = 910003;
const ID_SOONEST_EXPIRY_EXACT = 910004;
const ID_TEST_NOTIFICATION = 910099;

const ALL_SCHEDULED_IDS = [
  ID_MEMBER_EXPIRY_DAILY,
  ID_INCIDENTS_DAILY,
  ID_APPROVALS_STOCK_DAILY,
  ID_SOONEST_EXPIRY_EXACT,
];

let navigateHandler: ((route: string) => void) | null = null;
let pendingTapRoute: string | null = null;
let tapListenerBound = false;

export const setNotificationNavigateHandler = (
  handler: ((route: string) => void) | null
): void => {
  navigateHandler = handler;
  if (handler && pendingTapRoute) {
    const route = pendingTapRoute;
    pendingTapRoute = null;
    handler(route);
  }
  if (handler) {
    void ensureNotificationTapListener();
  }
};

export const ensureNotificationTapListener = async (): Promise<void> => {
  if (!isCapacitorApp() || tapListenerBound) return;
  tapListenerBound = true;
  try {
    await LocalNotifications.addListener(
      'localNotificationActionPerformed',
      (action) => {
        const route = (action.notification?.extra as { route?: string } | undefined)
          ?.route;
        if (!route || typeof route !== 'string') return;
        if (navigateHandler) {
          navigateHandler(route);
        } else {
          pendingTapRoute = route;
        }
      }
    );
  } catch {
    tapListenerBound = false;
  }
};

export interface NotificationSchedulePrefs {
  enabled: boolean;
  hour: number; // 0-23
  minute: number; // 0-59
  memberExpiry: boolean;
  incidents: boolean;
  approvalsAndStock: boolean;
}

export interface ScheduledAlertSummary {
  expiringMembers: Array<{
    id: string;
    member_id: string;
    full_name: string;
    plan_type: string;
    end_date: string;
    daysRemaining: number;
  }>;
  unreadIncidentsCount: number;
  highPriorityIncidentsCount: number;
  pendingCashApprovalsCount: number;
  stockAlertsCount: number;
  outOfStockCount: number;
}

export const DEFAULT_SCHEDULE_PREFS: NotificationSchedulePrefs = {
  enabled: true,
  hour: 8,
  minute: 0,
  memberExpiry: true,
  incidents: true,
  approvalsAndStock: true,
};

export const readNotificationSchedulePrefs = (): NotificationSchedulePrefs => {
  if (typeof window === 'undefined') return { ...DEFAULT_SCHEDULE_PREFS };
  try {
    const raw = localStorage.getItem(SCHEDULE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SCHEDULE_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationSchedulePrefs>;
    const hour = Number.isInteger(parsed.hour)
      ? Math.max(0, Math.min(23, Number(parsed.hour)))
      : DEFAULT_SCHEDULE_PREFS.hour;
    const minute = Number.isInteger(parsed.minute)
      ? Math.max(0, Math.min(59, Number(parsed.minute)))
      : DEFAULT_SCHEDULE_PREFS.minute;

    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_SCHEDULE_PREFS.enabled,
      hour,
      minute,
      memberExpiry:
        typeof parsed.memberExpiry === 'boolean'
          ? parsed.memberExpiry
          : DEFAULT_SCHEDULE_PREFS.memberExpiry,
      incidents:
        typeof parsed.incidents === 'boolean'
          ? parsed.incidents
          : DEFAULT_SCHEDULE_PREFS.incidents,
      approvalsAndStock:
        typeof parsed.approvalsAndStock === 'boolean'
          ? parsed.approvalsAndStock
          : DEFAULT_SCHEDULE_PREFS.approvalsAndStock,
    };
  } catch {
    return { ...DEFAULT_SCHEDULE_PREFS };
  }
};

export const saveNotificationSchedulePrefs = (
  prefs: NotificationSchedulePrefs
): NotificationSchedulePrefs => {
  const sanitized: NotificationSchedulePrefs = {
    enabled: Boolean(prefs.enabled),
    hour: Math.max(0, Math.min(23, Math.floor(Number(prefs.hour) || 0))),
    minute: Math.max(0, Math.min(59, Math.floor(Number(prefs.minute) || 0))),
    memberExpiry: Boolean(prefs.memberExpiry),
    incidents: Boolean(prefs.incidents),
    approvalsAndStock: Boolean(prefs.approvalsAndStock),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        SCHEDULE_PREFS_STORAGE_KEY,
        JSON.stringify(sanitized)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return sanitized;
};

export const formatScheduleTime = (hour: number, minute = 0): string => {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  const period = h >= 12 ? 'PM' : 'AM';
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}:${String(m).padStart(2, '0')} ${period}`;
};

export const getNextScheduledTime = (
  hour: number,
  minute = 0,
  now = new Date()
): Date => {
  const next = new Date(now);
  next.setHours(
    Math.max(0, Math.min(23, Math.floor(hour))),
    Math.max(0, Math.min(59, Math.floor(minute))),
    0,
    0
  );
  if (next.getTime() <= now.getTime() + 5_000) {
    next.setDate(next.getDate() + 1);
  }
  return next;
};

const ensureScheduledChannel = async () => {
  if (!isCapacitorApp()) return;
  try {
    await LocalNotifications.createChannel({
      id: SCHEDULE_CHANNEL_ID,
      name: 'Scheduled Gym Reminders',
      description:
        'Daily phone alerts for expiring memberships, unread incidents, pending approvals, and low stock.',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // Channel may already exist or not be supported on iOS
  }
};

export const cancelScheduledPhoneNotifications = async (): Promise<void> => {
  if (!isCapacitorApp()) return;
  try {
    await LocalNotifications.cancel({
      notifications: ALL_SCHEDULED_IDS.map((id) => ({ id })),
    });
  } catch {
    // Ignore if none exist
  }
};

/**
 * Syncs scheduled local phone alerts (Capacitor Android/iOS) so staff and admins
 * still receive timely reminders even when the app is closed or idle.
 */
export const syncScheduledPhoneNotifications = async (
  summary: ScheduledAlertSummary,
  prefsOverride?: NotificationSchedulePrefs
): Promise<{ scheduledCount: number; nextAt: string | null }> => {
  const prefs = prefsOverride ?? readNotificationSchedulePrefs();
  const nextTrigger = getNextScheduledTime(prefs.hour, prefs.minute);

  if (!isCapacitorApp()) {
    return {
      scheduledCount: 0,
      nextAt: prefs.enabled ? nextTrigger.toISOString() : null,
    };
  }

  try {
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== 'granted' || !prefs.enabled) {
      await cancelScheduledPhoneNotifications();
      return { scheduledCount: 0, nextAt: null };
    }

    await ensureScheduledChannel();
    await ensureNotificationTapListener();
    await cancelScheduledPhoneNotifications();

    const notificationsToSchedule: Parameters<
      typeof LocalNotifications.schedule
    >[0]['notifications'] = [];

    // 1. Expiring Memberships Daily Digest
    if (prefs.memberExpiry && summary.expiringMembers.length > 0) {
      const expiringToday = summary.expiringMembers.filter(
        (m) => m.daysRemaining <= 0
      ).length;
      const count = summary.expiringMembers.length;
      const previewNames = summary.expiringMembers
        .slice(0, 2)
        .map((m) => m.full_name)
        .join(', ');
      const extra = count > 2 ? ` +${count - 2} more` : '';

      notificationsToSchedule.push({
        id: ID_MEMBER_EXPIRY_DAILY,
        title:
          expiringToday > 0
            ? `${expiringToday} Membership${expiringToday > 1 ? 's' : ''} Expiring Today`
            : `${count} Membership${count > 1 ? 's' : ''} Expiring Soon`,
        body: `${previewNames}${extra}. Tap to review renewals and contact members.`,
        channelId: SCHEDULE_CHANNEL_ID,
        schedule: {
          at: nextTrigger,
          every: 'day',
          allowWhileIdle: true,
        },
        extra: { route: '/members/list' },
      });

      // Exact day-of-expiry reminder for the soonest upcoming member (> 0 days away)
      const soonestUpcoming = [...summary.expiringMembers]
        .filter((m) => m.daysRemaining >= 1)
        .sort(
          (a, b) =>
            new Date(a.end_date).getTime() - new Date(b.end_date).getTime()
        )[0];

      if (soonestUpcoming) {
        const expDate = new Date(soonestUpcoming.end_date);
        expDate.setHours(prefs.hour, prefs.minute, 0, 0);
        if (expDate.getTime() > Date.now() + 60_000) {
          notificationsToSchedule.push({
            id: ID_SOONEST_EXPIRY_EXACT,
            title: `Membership Ends Today: ${soonestUpcoming.full_name}`,
            body: `${soonestUpcoming.plan_type} expires today. Send a renewal reminder or update their plan.`,
            channelId: SCHEDULE_CHANNEL_ID,
            schedule: {
              at: expDate,
              allowWhileIdle: true,
            },
            extra: { route: '/members/list' },
          });
        }
      }
    }

    // 2. Unread Incident Reports Daily Reminder
    if (prefs.incidents && summary.unreadIncidentsCount > 0) {
      const highCount = summary.highPriorityIncidentsCount;
      const body =
        highCount > 0
          ? `${summary.unreadIncidentsCount} unread report(s), including ${highCount} high-priority incident(s).`
          : `${summary.unreadIncidentsCount} unread incident report(s) waiting for review.`;

      notificationsToSchedule.push({
        id: ID_INCIDENTS_DAILY,
        title: 'Unread Incident Reports',
        body,
        channelId: SCHEDULE_CHANNEL_ID,
        schedule: {
          at: nextTrigger,
          every: 'day',
          allowWhileIdle: true,
        },
        extra: { route: '/reports' },
      });
    }

    // 3. Pending Cash Approvals & Low Stock Daily Reminder
    if (
      prefs.approvalsAndStock &&
      (summary.pendingCashApprovalsCount > 0 || summary.stockAlertsCount > 0)
    ) {
      const parts: string[] = [];
      if (summary.pendingCashApprovalsCount > 0) {
        parts.push(
          `${summary.pendingCashApprovalsCount} pending cash approval${summary.pendingCashApprovalsCount > 1 ? 's' : ''}`
        );
      }
      if (summary.stockAlertsCount > 0) {
        parts.push(
          summary.outOfStockCount > 0
            ? `${summary.stockAlertsCount} stock alert(s) (${summary.outOfStockCount} out of stock)`
            : `${summary.stockAlertsCount} low stock item(s)`
        );
      }

      notificationsToSchedule.push({
        id: ID_APPROVALS_STOCK_DAILY,
        title: 'Daily Gym Action Check',
        body: `${parts.join(' • ')}. Open the app to review.`,
        channelId: SCHEDULE_CHANNEL_ID,
        schedule: {
          at: nextTrigger,
          every: 'day',
          allowWhileIdle: true,
        },
        extra: {
          route:
            summary.pendingCashApprovalsCount > 0
              ? '/cash-management'
              : '/sales/products',
        },
      });
    }

    if (notificationsToSchedule.length > 0) {
      await LocalNotifications.schedule({
        notifications: notificationsToSchedule,
      });
    }

    return {
      scheduledCount: notificationsToSchedule.length,
      nextAt: nextTrigger.toISOString(),
    };
  } catch (err) {
    console.warn('Failed to sync scheduled phone notifications:', err);
    return { scheduledCount: 0, nextAt: null };
  }
};

/**
 * Triggers a test notification so the user can confirm alerts work on their device.
 * On Capacitor, fires 2 seconds later with allowWhileIdle so locking/switching apps works.
 */
export const sendTestScheduledNotification = async (): Promise<{
  ok: boolean;
  message: string;
}> => {
  if (isCapacitorApp()) {
    try {
      let { display } = await LocalNotifications.checkPermissions();
      if (display !== 'granted') {
        const req = await LocalNotifications.requestPermissions();
        display = req.display;
      }
      if (display !== 'granted') {
        return {
          ok: false,
          message:
            'Notification permission is blocked. Enable it in Android App Settings.',
        };
      }

      await ensureScheduledChannel();
      await LocalNotifications.cancel({
        notifications: [{ id: ID_TEST_NOTIFICATION }],
      }).catch(() => {});

      await LocalNotifications.schedule({
        notifications: [
          {
            id: ID_TEST_NOTIFICATION,
            title: 'Gym Reminder Test Alert',
            body: 'Scheduled phone alerts are active and working even when the app is closed.',
            channelId: SCHEDULE_CHANNEL_ID,
            schedule: {
              at: new Date(Date.now() + 2000),
              allowWhileIdle: true,
            },
          },
        ],
      });

      return {
        ok: true,
        message: 'Test alert scheduled! It will pop up in 2 seconds.',
      };
    } catch (err: any) {
      return {
        ok: false,
        message: err?.message || 'Unable to schedule test phone alert.',
      };
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      ok: false,
      message: 'This browser does not support desktop/phone notifications.',
    };
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      return {
        ok: false,
        message: 'Notifications are blocked in your browser settings.',
      };
    }

    new Notification('Gym Reminder Test Alert', {
      body: 'Browser alerts are enabled. Use the Android app for background scheduled reminders when closed.',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: 'wolf-scheduled-test',
    });

    return { ok: true, message: 'Test browser alert sent.' };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || 'Unable to display browser test notification.',
    };
  }
};
