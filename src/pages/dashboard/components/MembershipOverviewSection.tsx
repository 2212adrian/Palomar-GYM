import React, { useMemo, useState, useEffect } from 'react';
import {
  Clock,
  ArrowRight,
  Calendar,
  UserCheck,
  MessageSquare,
  Check,
  Send,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { ExpiringMemberItem, DashboardMetrics } from '../types';
import { formatNumber } from '../dashboardService';
import {
  countPendingFollowUps,
  getLocalDateKey,
  isRemindedToday,
  readFollowUpStore,
  type FollowUpStore,
  type RetentionMemberCandidate,
} from '../../../lib/retentionUtils';
import {
  FOLLOW_UP_UPDATED_EVENT,
  RenewalFollowUpModal,
} from '../../members/components/RenewalFollowUpModal';

interface MembershipOverviewSectionProps {
  metrics: DashboardMetrics;
  expiringMembers: ExpiringMemberItem[];
  isOffline?: boolean;
  onRenewMember?: (member: ExpiringMemberItem) => void;
}

const MembershipOverviewSectionBase: React.FC<
  MembershipOverviewSectionProps
> = ({ metrics, expiringMembers, isOffline = false, onRenewMember }) => {
  const navigate = useNavigate();
  const [followUpStore, setFollowUpStore] = useState<FollowUpStore>(() =>
    readFollowUpStore()
  );
  const [isFollowUpOpen, setIsFollowUpOpen] = useState(false);
  const [focusMemberId, setFocusMemberId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setFollowUpStore(readFollowUpStore());
    window.addEventListener(FOLLOW_UP_UPDATED_EVENT, sync);
    return () => window.removeEventListener(FOLLOW_UP_UPDATED_EVENT, sync);
  }, []);

  const todayKey = getLocalDateKey();

  const retentionCandidates: RetentionMemberCandidate[] = useMemo(() => {
    return expiringMembers.map((m) => ({
      id: m.id,
      member_id: m.member_id,
      full_name: m.full_name,
      phone: m.phone,
      plan_type: m.plan_type,
      end_date: m.end_date,
      daysRemaining: m.daysRemaining,
      status: m.status,
      activeSubscriptionsCount: m.activeSubscriptionsCount,
    }));
  }, [expiringMembers]);

  const pendingFollowUpCount = useMemo(
    () => countPendingFollowUps(retentionCandidates, followUpStore, todayKey),
    [retentionCandidates, followUpStore, todayKey]
  );

  const { activePct, expiringPct, expiredPct, poolTotal } = useMemo(() => {
    const active = Math.max(0, metrics.activeMembersCount || 0);
    const expiring = Math.max(0, metrics.expiringSoonCount || 0);
    const expired = Math.max(0, metrics.expiredCount || 0);
    const healthyActive = Math.max(0, active - expiring);
    const total = healthyActive + expiring + expired;
    if (total === 0) {
      return { activePct: 0, expiringPct: 0, expiredPct: 0, poolTotal: 0 };
    }
    const aPct = Math.round((healthyActive / total) * 100);
    const ePct = Math.round((expiring / total) * 100);
    const xPct = Math.max(0, 100 - aPct - ePct);
    return { activePct: aPct, expiringPct: ePct, expiredPct: xPct, poolTotal: total };
  }, [metrics.activeMembersCount, metrics.expiringSoonCount, metrics.expiredCount]);

  const openFollowUp = (memberId: string | null = null) => {
    setFocusMemberId(memberId);
    setIsFollowUpOpen(true);
  };

  return (
    <>
      <div className="bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4 sm:space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider font-heading flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-[#123c73] dark:text-blue-400" />
              Membership Status Overview
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Subscription and membership statistics at a glance.
            </p>
          </div>
          <button
            onClick={() => navigate('/members/list')}
            className="text-xs font-bold text-[#123c73] dark:text-blue-400 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <span>View All</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {/* Segmented Statistics Cards (2x2 on Mobile, 4x1 on Tablet/Desktop) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 flex flex-col justify-between">
            <span className="text-[10px] sm:text-[11px] font-bold text-emerald-800 dark:text-emerald-300 uppercase">
              Active
            </span>
            <div className="text-lg sm:text-xl font-black text-emerald-900 dark:text-emerald-100 font-heading tabular-nums mt-0.5">
              {formatNumber(metrics.activeMembersCount)}
            </div>
            <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400 mt-1">
              Valid passes
            </span>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 flex flex-col justify-between">
            <span className="text-[10px] sm:text-[11px] font-bold text-amber-800 dark:text-amber-300 uppercase">
              Expiring (7d)
            </span>
            <div className="text-lg sm:text-xl font-black text-amber-900 dark:text-amber-100 font-heading tabular-nums mt-0.5">
              {formatNumber(metrics.expiringSoonCount)}
            </div>
            <span className="text-[10px] text-amber-700/80 dark:text-amber-400 mt-1">
              Needs follow-up
            </span>
          </div>

          <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 flex flex-col justify-between">
            <span className="text-[10px] sm:text-[11px] font-bold text-rose-800 dark:text-rose-300 uppercase">
              Expired
            </span>
            <div className="text-lg sm:text-xl font-black text-rose-900 dark:text-rose-100 font-heading tabular-nums mt-0.5">
              {formatNumber(metrics.expiredCount)}
            </div>
            <span className="text-[10px] text-rose-700/80 dark:text-rose-400 mt-1">
              Lapsed plans
            </span>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 flex flex-col justify-between">
            <span className="text-[10px] sm:text-[11px] font-bold text-[#123c73] dark:text-blue-300 uppercase">
              New Signups
            </span>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-heading tabular-nums mt-0.5">
              {formatNumber(metrics.newMembersThisMonth)}
            </div>
            <span className="text-[10px] text-blue-600/80 dark:text-blue-400 mt-1">
              This month
            </span>
          </div>
        </div>

        {/* Segmented Membership Health Ratio Bar */}
        {poolTotal > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
              <span className="uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Pool Health Distribution
              </span>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Active {activePct}%
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Expiring {expiringPct}%
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  Expired {expiredPct}%
                </span>
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-0.5">
              {activePct > 0 && (
                <div
                  className="h-full bg-emerald-500 rounded-l-full transition-all duration-500"
                  style={{ width: `${activePct}%` }}
                  title={`Healthy Active: ${activePct}%`}
                />
              )}
              {expiringPct > 0 && (
                <div
                  className="h-full bg-amber-500 transition-all duration-500"
                  style={{ width: `${expiringPct}%` }}
                  title={`Expiring in 7 days: ${expiringPct}%`}
                />
              )}
              {expiredPct > 0 && (
                <div
                  className="h-full bg-rose-500 rounded-r-full transition-all duration-500"
                  style={{ width: `${expiredPct}%` }}
                  title={`Expired: ${expiredPct}%`}
                />
              )}
            </div>
          </div>
        )}

        {/* Expiring Subscriptions List */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              <span>Expiring Memberships ({expiringMembers.length})</span>
            </h4>

            {expiringMembers.length > 0 && (
              <button
                type="button"
                id="btn-open-followup-queue"
                onClick={() => openFollowUp(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
              >
                <Send className="w-3 h-3 shrink-0" />
                <span>Follow-Up Queue</span>
                {pendingFollowUpCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-mono font-black tabular-nums">
                    {pendingFollowUpCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {expiringMembers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No memberships expiring in the next 7 days.
            </div>
          ) : (
            <div className="space-y-2">
              {expiringMembers.slice(0, 4).map((member) => {
                const reminded = isRemindedToday(
                  followUpStore[member.member_id],
                  todayKey
                );
                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-[#1e232d]/40 hover:bg-slate-100/80 dark:hover:bg-[#1e232d]/80 transition-colors gap-2 sm:gap-3"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-xs shrink-0 ${
                          reminded
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#123c73]/10 dark:bg-blue-500/20 text-[#123c73] dark:text-blue-400'
                        }`}
                      >
                        {reminded ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          member.full_name.charAt(0)
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-slate-900 dark:text-white break-words leading-snug">
                            {member.full_name}
                          </span>
                          {reminded && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                              Reminded
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5">
                          <span>{member.plan_type}</span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3 h-3 shrink-0" /> {member.end_date}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md tabular-nums ${
                          member.daysRemaining <= 1
                            ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/60'
                            : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {member.daysRemaining === 0
                          ? 'Today'
                          : `${member.daysRemaining}d left`}
                      </span>

                      <button
                        type="button"
                        onClick={() => openFollowUp(member.member_id)}
                        title={
                          reminded
                            ? 'Reminded today — send another reminder'
                            : 'Send quick renewal reminder'
                        }
                        aria-label={`Remind ${member.full_name}`}
                        className={`w-8 h-8 rounded-full aspect-square p-0 shrink-0 inline-flex items-center justify-center border transition-all active:scale-95 cursor-pointer ${
                          reminded
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400'
                            : 'bg-white dark:bg-[#161920] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-[#123c73] dark:hover:text-blue-400'
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </button>

                      {member.activeSubscriptionsCount &&
                      member.activeSubscriptionsCount > 1 ? (
                        <button
                          type="button"
                          disabled
                          title="Cannot auto-renew: Member has multiple active subscriptions"
                          className="px-2.5 py-1.5 text-[11px] font-bold bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 rounded-xl cursor-not-allowed opacity-70"
                        >
                          Multiple Plans
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`btn-renew-member-${member.id}`}
                          disabled={isOffline}
                          title={
                            isOffline
                              ? 'Internet required to renew plans'
                              : 'Renew membership'
                          }
                          onClick={() => {
                            if (onRenewMember) {
                              onRenewMember(member);
                            } else {
                              navigate(
                                `/members/list?renewMemberId=${encodeURIComponent(member.member_id)}&memberName=${encodeURIComponent(member.full_name)}`,
                                {
                                  state: {
                                    renewMemberId: member.member_id,
                                    memberName: member.full_name,
                                    triggerRenew: true,
                                  },
                                }
                              );
                            }
                          }}
                          className="px-3 py-1.5 text-[11px] font-bold bg-(--color-primary) hover:bg-(--color-primary-hover) disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white rounded-xl transition-all active:scale-95 cursor-pointer"
                        >
                          Renew
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <RenewalFollowUpModal
        isOpen={isFollowUpOpen}
        onClose={() => setIsFollowUpOpen(false)}
        members={retentionCandidates}
        isOffline={isOffline}
        initialFocusMemberId={focusMemberId}
        onRenewMember={(candidate) => {
          const original = expiringMembers.find(
            (m) => m.member_id === candidate.member_id
          );
          if (original && onRenewMember) {
            onRenewMember(original);
          } else {
            navigate(
              `/members/list?renewMemberId=${encodeURIComponent(candidate.member_id)}&memberName=${encodeURIComponent(candidate.full_name)}`,
              {
                state: {
                  renewMemberId: candidate.member_id,
                  memberName: candidate.full_name,
                  triggerRenew: true,
                },
              }
            );
          }
        }}
      />
    </>
  );
};

export const MembershipOverviewSection = React.memo(MembershipOverviewSectionBase);


