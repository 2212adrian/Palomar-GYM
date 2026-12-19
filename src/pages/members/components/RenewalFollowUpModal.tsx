import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MessageSquare,
  Phone,
  Copy,
  Check,
  CheckCircle2,
  Clock,
  WifiOff,
  RefreshCw,
  Calendar,
  Send,
} from 'lucide-react';
import { toast } from 'react-toastify';
import {
  buildRenewalReminderMessage,
  buildSmsHref,
  buildTelHref,
  categorizeRetentionUrgency,
  countPendingFollowUps,
  getLocalDateKey,
  getUrgencyLabel,
  isRemindedToday,
  markFollowUpInStore,
  normalizePhilippinePhone,
  readFollowUpStore,
  removeFollowUpInStore,
  sortRetentionCandidates,
  writeFollowUpStore,
  type FollowUpRecord,
  type FollowUpStore,
  type ReminderTone,
  type RetentionMemberCandidate,
} from '../../../lib/retentionUtils';
import { showUndoToast } from '../../../lib/smartToast';
import { logAudit } from '../../../lib/supabase/audit';

interface RenewalFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: RetentionMemberCandidate[];
  gymName?: string;
  isOffline?: boolean;
  initialFocusMemberId?: string | null;
  onRenewMember: (member: RetentionMemberCandidate) => void;
}

type FollowUpFilter = 'all' | 'today' | 'pending' | 'reminded';

export const FOLLOW_UP_UPDATED_EVENT = 'palomar:followups-updated';

function emitFollowUpUpdate(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FOLLOW_UP_UPDATED_EVENT));
  }
}

export const RenewalFollowUpModal: React.FC<RenewalFollowUpModalProps> = ({
  isOpen,
  onClose,
  members,
  gymName = 'Palomar Gym',
  isOffline = false,
  initialFocusMemberId = null,
  onRenewMember,
}) => {
  const [followUpStore, setFollowUpStore] = useState<FollowUpStore>(() =>
    readFollowUpStore()
  );
  const [filter, setFilter] = useState<FollowUpFilter>('all');
  const [selectedTone, setSelectedTone] = useState<ReminderTone>('friendly');
  const [previewMemberId, setPreviewMemberId] = useState<string | null>(
    initialFocusMemberId
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const todayKey = getLocalDateKey();

  // Keep follow-up store synced when modal opens or another view updates it
  useEffect(() => {
    if (!isOpen) return;
    setFollowUpStore(readFollowUpStore());
    setPreviewMemberId(initialFocusMemberId);
    if (initialFocusMemberId) {
      const target = members.find((m) => m.member_id === initialFocusMemberId);
      if (target) {
        setSelectedTone(
          target.daysRemaining < 0
            ? 'winback'
            : target.daysRemaining <= 1
              ? 'urgent'
              : 'friendly'
        );
      }
    }
  }, [isOpen, initialFocusMemberId, members]);

  useEffect(() => {
    const sync = () => setFollowUpStore(readFollowUpStore());
    window.addEventListener(FOLLOW_UP_UPDATED_EVENT, sync);
    return () => window.removeEventListener(FOLLOW_UP_UPDATED_EVENT, sync);
  }, []);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const sortedMembers = useMemo(
    () => sortRetentionCandidates(members, followUpStore, todayKey),
    [members, followUpStore, todayKey]
  );

  const pendingCount = useMemo(
    () => countPendingFollowUps(members, followUpStore, todayKey),
    [members, followUpStore, todayKey]
  );

  const remindedCount = Math.max(0, members.length - pendingCount);

  const dueTodayCount = useMemo(
    () => members.filter((m) => m.daysRemaining <= 0).length,
    [members]
  );

  const filteredMembers = useMemo(() => {
    return sortedMembers.filter((m) => {
      const done = isRemindedToday(followUpStore[m.member_id], todayKey);
      if (filter === 'pending') return !done;
      if (filter === 'reminded') return done;
      if (filter === 'today') return m.daysRemaining <= 0;
      return true;
    });
  }, [sortedMembers, followUpStore, todayKey, filter]);

  const previewMember = useMemo(() => {
    if (previewMemberId) {
      const found = sortedMembers.find((m) => m.member_id === previewMemberId);
      if (found) return found;
    }
    return filteredMembers[0] || sortedMembers[0] || null;
  }, [previewMemberId, sortedMembers, filteredMembers]);

  const previewMessage = useMemo(() => {
    if (!previewMember) return '';
    return buildRenewalReminderMessage(previewMember, {
      gymName,
      tone: selectedTone,
    });
  }, [previewMember, gymName, selectedTone]);

  const commitStore = useCallback((next: FollowUpStore) => {
    setFollowUpStore(next);
    writeFollowUpStore(next);
    emitFollowUpUpdate();
  }, []);

  const handleMarkReminded = useCallback(
    (
      member: RetentionMemberCandidate,
      channel: FollowUpRecord['channel'],
      actionLabel: string
    ) => {
      const currentStore = readFollowUpStore();
      const prevRecord = currentStore[member.member_id];
      const nextStore = markFollowUpInStore(currentStore, member.member_id, channel, {
        tone: selectedTone,
      });
      commitStore(nextStore);

      const channelName =
        channel === 'sms'
          ? 'SMS app'
          : channel === 'copy'
            ? 'Copied message'
            : channel === 'call'
              ? 'Phone call'
              : 'Manual check';

      if (!isOffline) {
        logAudit(
          'RENEWAL_REMINDER_SENT',
          `${member.full_name} (${member.member_id}) • ${channelName} • ${prevRecord ? 'Reminded → Reminded Again' : 'Pending → Reminded'}`,
          member.member_id
        ).catch(() => {});
      }

      showUndoToast({
        message: `${actionLabel}: ${member.full_name}`,
        undoneMessage: `Reverted follow-up for ${member.full_name}`,
        duration: 6500,
        onUndo: () => {
          const latest = readFollowUpStore();
          const reverted = prevRecord
            ? { ...latest, [member.member_id]: prevRecord }
            : removeFollowUpInStore(latest, member.member_id);
          commitStore(reverted);
        },
      });
    },
    [commitStore, isOffline, selectedTone]
  );

  const handleToggleDone = useCallback(
    (member: RetentionMemberCandidate) => {
      const currentStore = readFollowUpStore();
      const alreadyDone = isRemindedToday(currentStore[member.member_id], todayKey);

      if (alreadyDone) {
        const prevRecord = currentStore[member.member_id];
        const nextStore = removeFollowUpInStore(currentStore, member.member_id);
        commitStore(nextStore);

        if (!isOffline) {
          logAudit(
            'FOLLOW_UP_UPDATED',
            `${member.full_name} (${member.member_id}) • Status: Reminded → Needs Reminder`,
            member.member_id
          ).catch(() => {});
        }

        showUndoToast({
          message: `Marked ${member.full_name} as needing reminder`,
          undoneMessage: `Restored reminder mark for ${member.full_name}`,
          duration: 6000,
          onUndo: () => {
            const latest = readFollowUpStore();
            if (prevRecord) {
              commitStore({ ...latest, [member.member_id]: prevRecord });
            }
          },
        });
      } else {
        handleMarkReminded(member, 'manual', 'Marked reminded');
      }
    },
    [commitStore, handleMarkReminded, isOffline, todayKey]
  );

  const handleCopyMessage = useCallback(
    async (member: RetentionMemberCandidate) => {
      const text = buildRenewalReminderMessage(member, {
        gymName,
        tone: selectedTone,
      });

      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const textarea = document.createElement('textarea');
          textarea.value = text;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);
        }
        setCopiedId(member.member_id);
        setTimeout(() => setCopiedId((prev) => (prev === member.member_id ? null : prev)), 2000);
        handleMarkReminded(member, 'copy', 'Reminder copied');
      } catch {
        toast.error('Could not copy message. Please select and copy it manually.');
      }
    },
    [gymName, handleMarkReminded, selectedTone]
  );

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="renewal-followup-title"
    >
      <div
        className="w-full sm:max-w-2xl bg-white dark:bg-[#161920] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3
              id="renewal-followup-title"
              className="text-sm sm:text-base font-black font-heading uppercase tracking-tight text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Send className="w-4 h-4 text-[#123c73] dark:text-blue-400 shrink-0" />
              <span>Renewal Follow-Up Queue</span>
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {pendingCount} needing reminder • {remindedCount} reminded today
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close renewal follow-up queue"
            className="w-9 h-9 rounded-full aspect-square p-0 shrink-0 flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Offline Clarity Banner */}
        {isOffline && (
          <div className="mx-4 sm:mx-6 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex items-center gap-2.5 text-[11px] text-amber-800 dark:text-amber-300 font-semibold shrink-0">
            <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              You are offline. You can still call, text, or mark reminders saved on this device, but renewing plans requires an internet connection.
            </span>
          </div>
        )}

        {/* Filter Pills & Tone Selector */}
        <div className="px-4 sm:px-6 pt-3.5 pb-3 space-y-3 border-b border-slate-100 dark:border-slate-800/70 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: 'All', count: members.length },
                { id: 'today', label: 'Due / Expired', count: dueTodayCount },
                { id: 'pending', label: 'Needs Reminder', count: pendingCount },
                { id: 'reminded', label: 'Reminded', count: remindedCount },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 ${
                  filter === pill.id
                    ? 'bg-(--color-primary) text-white border-transparent shadow-xs'
                    : 'bg-slate-50 dark:bg-[#1e232d] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold tabular-nums ${
                    filter === pill.id
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            ))}
          </div>

          {/* Template Preview Strip */}
          {previewMember && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1e232d]/70 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Message Preview • {previewMember.full_name}
                </span>
                <div className="flex items-center gap-1 bg-slate-200/60 dark:bg-slate-800 p-0.5 rounded-lg">
                  {(
                    [
                      { id: 'friendly', label: 'Friendly' },
                      { id: 'urgent', label: 'Urgent' },
                      { id: 'winback', label: 'Win-Back' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTone(t.id)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                        selectedTone === t.id
                          ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-200 leading-relaxed select-text">
                {previewMessage}
              </p>
            </div>
          )}
        </div>

        {/* Scrollable Member List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-2.5 overscroll-contain">
          {filteredMembers.length === 0 ? (
            <div className="py-12 text-center space-y-1.5 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto opacity-80" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {filter === 'pending'
                  ? 'All expiring members have been reminded today!'
                  : 'No members match this follow-up filter.'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Switch filter tabs above to review other expiring or reminded accounts.
              </p>
            </div>
          ) : (
            filteredMembers.map((member) => {
              const record = followUpStore[member.member_id];
              const done = isRemindedToday(record, todayKey);
              const urgency = categorizeRetentionUrgency(member.daysRemaining);
              const validPhone = normalizePhilippinePhone(member.phone);
              const reminderText = buildRenewalReminderMessage(member, {
                gymName,
                tone: selectedTone,
              });
              const smsHref = buildSmsHref(member.phone, reminderText);
              const telHref = buildTelHref(member.phone);
              const isCopied = copiedId === member.member_id;

              return (
                <div
                  key={`${member.member_id}-${member.id}`}
                  onClick={() => setPreviewMemberId(member.member_id)}
                  className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                    done
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/70 dark:border-emerald-900/40 opacity-90'
                      : previewMember?.member_id === member.member_id
                        ? 'bg-blue-50/40 dark:bg-blue-950/20 border-blue-300/80 dark:border-blue-800/70 shadow-2xs'
                        : 'bg-slate-50/70 dark:bg-[#1e232d]/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-[#1e232d]/70'
                  }`}
                >
                  {/* Member Info */}
                  <div className="min-w-0 flex items-start gap-2.5 flex-1">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center font-black text-xs shrink-0 ${
                        done
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : 'bg-[#123c73]/10 dark:bg-blue-500/20 text-[#123c73] dark:text-blue-400'
                      }`}
                    >
                      {done ? <Check className="w-4 h-4" /> : member.full_name.charAt(0)}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white break-words leading-snug">
                          {member.full_name}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md tabular-nums ${
                            urgency === 'expired_recent' || urgency === 'today'
                              ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                              : urgency === 'critical'
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {getUrgencyLabel(member.daysRemaining)}
                        </span>
                        {done && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                            Reminded today
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-x-2 gap-y-0.5">
                        <span>{member.plan_type}</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 shrink-0" />
                          {member.end_date}
                        </span>
                        <span className="font-mono text-[10px]">
                          {validPhone || 'No phone on file'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* One-Tap Action Controls */}
                  <div
                    className="flex items-center flex-wrap gap-1.5 shrink-0 justify-end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Copy SMS Button (Rounded Rectangle) */}
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(member)}
                      className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161920] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
                      title="Copy reminder message"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>

                    {/* Native SMS Link (1:1 Circle) */}
                    {smsHref && (
                      <a
                        href={smsHref}
                        onClick={() =>
                          handleMarkReminded(member, 'sms', 'Opened SMS reminder')
                        }
                        aria-label={`Text ${member.full_name}`}
                        title={`Send SMS to ${validPhone}`}
                        className="w-8 h-8 rounded-full aspect-square p-0 shrink-0 inline-flex items-center justify-center border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/70 transition-all active:scale-95"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {/* Native Call Link (1:1 Circle) */}
                    {telHref && (
                      <a
                        href={telHref}
                        onClick={() =>
                          handleMarkReminded(member, 'call', 'Started call follow-up')
                        }
                        aria-label={`Call ${member.full_name}`}
                        title={`Call ${validPhone}`}
                        className="w-8 h-8 rounded-full aspect-square p-0 shrink-0 inline-flex items-center justify-center border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 transition-all active:scale-95"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {/* Toggle Reminded Status (1:1 Circle) */}
                    <button
                      type="button"
                      onClick={() => handleToggleDone(member)}
                      aria-label={
                        done
                          ? `Undo reminded status for ${member.full_name}`
                          : `Mark ${member.full_name} reminded`
                      }
                      title={done ? 'Marked reminded — click to reset' : 'Mark reminded'}
                      className={`w-8 h-8 rounded-full aspect-square p-0 shrink-0 inline-flex items-center justify-center border transition-all active:scale-95 cursor-pointer ${
                        done
                          ? 'bg-emerald-500 border-emerald-500 text-white hover:bg-emerald-600'
                          : 'bg-white dark:bg-[#161920] border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-emerald-500 hover:text-emerald-600'
                      }`}
                    >
                      {done ? <Check className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                    </button>

                    {/* Renew Button */}
                    <button
                      type="button"
                      disabled={
                        isOffline ||
                        Boolean(
                          member.activeSubscriptionsCount &&
                            member.activeSubscriptionsCount > 1
                        )
                      }
                      title={
                        isOffline
                          ? 'Internet required to renew plans'
                          : member.activeSubscriptionsCount &&
                              member.activeSubscriptionsCount > 1
                            ? 'Member has multiple active plans'
                            : 'Open renewal wizard'
                      }
                      onClick={() => {
                        onClose();
                        onRenewMember(member);
                      }}
                      className="inline-flex items-center gap-1 px-3 h-8 rounded-xl bg-(--color-primary) hover:bg-(--color-primary-hover) disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Renew</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0c0e12]/50 flex items-center justify-between gap-2 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Reminder marks reset automatically each day.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
