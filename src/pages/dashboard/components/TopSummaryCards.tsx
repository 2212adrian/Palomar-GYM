import React from 'react';
import {
  Users,
  UserCheck,
  DollarSign,
  Clock,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
} from 'lucide-react';
import type { DashboardMetrics } from '../types';
import { formatPHP, formatNumber } from '../dashboardService';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Tooltip as RechartsTooltip,
} from 'recharts';

interface TopSummaryCardsProps {
  metrics: DashboardMetrics;
  isLoading?: boolean;
  onCardClick?: (
    target: 'members' | 'attendance' | 'sales' | 'expiring' | 'inventory'
  ) => void;
}

export const TopSummaryCards: React.FC<TopSummaryCardsProps> = ({
  metrics,
  isLoading = false,
  onCardClick,
}) => {
  if (isLoading) {
    return (
      <div
        className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-4 select-none"
        aria-label="Loading dashboard metrics"
      >
        {/* 1. Active Members Skeleton */}
        <div className="col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-w-0 animate-pulse">
          <div className="flex items-start justify-between gap-1.5 sm:gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="w-14 sm:w-16 h-4 sm:h-5 rounded-md bg-slate-200 dark:bg-slate-800 shrink-0" />
          </div>
          <div className="mt-2.5 sm:mt-3 min-w-0 space-y-1.5">
            <div className="w-16 sm:w-20 h-3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="w-20 sm:w-24 h-6 sm:h-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="w-16 h-2.5 sm:h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>

        {/* 2. Today's Attendance Skeleton */}
        <div className="col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-w-0 animate-pulse">
          <div className="flex items-start justify-between gap-1.5 sm:gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="w-14 sm:w-16 h-4 sm:h-5 rounded-md bg-slate-200 dark:bg-slate-800 shrink-0" />
          </div>
          <div className="mt-2.5 sm:mt-3 min-w-0 space-y-1.5">
            <div className="w-16 sm:w-20 h-3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="w-16 sm:w-20 h-6 sm:h-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="w-14 h-2.5 sm:h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>

        {/* 3. Today's Revenue Skeleton */}
        <div className="col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-w-0 animate-pulse">
          <div className="flex items-start justify-between gap-1.5 sm:gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="w-14 sm:w-16 h-4 sm:h-5 rounded-md bg-slate-200 dark:bg-slate-800 shrink-0" />
          </div>
          <div className="mt-2.5 sm:mt-3 min-w-0 space-y-1.5">
            <div className="w-20 sm:w-24 h-3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="w-24 sm:w-28 h-6 sm:h-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="w-full h-7 rounded bg-slate-100 dark:bg-slate-800/50" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="w-14 h-2.5 sm:h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>

        {/* 4. Expiring Memberships Skeleton */}
        <div className="col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-w-0 animate-pulse">
          <div className="flex items-start justify-between gap-1.5 sm:gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="w-14 sm:w-16 h-4 sm:h-5 rounded-md bg-slate-200 dark:bg-slate-800 shrink-0" />
          </div>
          <div className="mt-2.5 sm:mt-3 min-w-0 space-y-1.5">
            <div className="w-16 sm:w-20 h-3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="w-14 sm:w-16 h-6 sm:h-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="w-14 h-2.5 sm:h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>

        {/* 5. Stock Alerts Skeleton (spans 2 on mobile) */}
        <div className="col-span-2 sm:col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-w-0 animate-pulse">
          <div className="flex items-start justify-between gap-1.5 sm:gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="w-14 sm:w-16 h-4 sm:h-5 rounded-md bg-slate-200 dark:bg-slate-800 shrink-0" />
          </div>
          <div className="mt-2.5 sm:mt-3 min-w-0 space-y-1.5">
            <div className="w-16 sm:w-20 h-3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="w-14 sm:w-16 h-6 sm:h-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="w-16 h-2.5 sm:h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>
      </div>
    );
  }
  const attendanceDiff =
    metrics.todayAttendanceCount - metrics.yesterdayAttendanceCount;
  const isAttendanceUp = attendanceDiff >= 0;

  const revenueDiff = metrics.todayTotalRevenue - metrics.yesterdayTotalRevenue;
  const isRevenueUp = revenueDiff >= 0;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-4">
      {/* 1. ACTIVE MEMBERS */}
      <div
        onClick={() => onCardClick?.('members')}
        className="group col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 hover:border-[#123c73]/50 dark:hover:border-blue-500/50 rounded-2xl p-3 sm:p-4 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98] flex flex-col justify-between min-w-0"
      >
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#123c73] dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Users className="w-4 h-4" />
          </div>
          <span className="text-[9px] sm:text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 px-1.5 sm:px-2 py-0.5 rounded-md text-right leading-tight">
            +{metrics.newMembersThisMonth} new
          </span>
        </div>

        <div className="mt-2.5 sm:mt-3 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block leading-snug break-words">
            Active Members
          </span>
          <div className="text-lg sm:text-xl xl:text-2xl font-black text-slate-900 dark:text-white font-heading tabular-nums mt-0.5 leading-tight break-words">
            {formatNumber(metrics.activeMembersCount)}
          </div>
          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 gap-1">
            <span className="leading-snug break-words">
              {metrics.totalMembersCount} registered
            </span>
            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 shrink-0 group-hover:translate-x-1 group-hover:text-[#123c73] dark:group-hover:text-blue-400 transition-all" />
          </div>
        </div>
      </div>

      {/* 2. TODAY'S ATTENDANCE */}
      <div
        onClick={() => onCardClick?.('attendance')}
        className="group col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/50 dark:hover:border-emerald-500/50 rounded-2xl p-3 sm:p-4 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98] flex flex-col justify-between min-w-0"
      >
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <UserCheck className="w-4 h-4" />
          </div>
          <span
            className={`text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md flex items-center gap-0.5 leading-tight ${
              isAttendanceUp
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
            }`}
          >
            {isAttendanceUp ? `+${attendanceDiff}` : `${attendanceDiff}`} vs yest
          </span>
        </div>

        <div className="mt-2.5 sm:mt-3 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block leading-snug break-words">
            Today's Check-ins
          </span>
          <div className="text-lg sm:text-xl xl:text-2xl font-black text-slate-900 dark:text-white font-heading tabular-nums mt-0.5 leading-tight break-words">
            {formatNumber(metrics.todayAttendanceCount)}
          </div>
          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 gap-1">
            <span className="leading-snug break-words">
              Peak: {metrics.peakHourLabel.split(' - ')[0]}
            </span>
            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 shrink-0 group-hover:translate-x-1 group-hover:text-emerald-500 transition-all" />
          </div>
        </div>
      </div>

      {/* 3. TODAY'S REVENUE (COMBINED) */}
      <div
        onClick={() => onCardClick?.('sales')}
        className="group col-span-1 bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 hover:border-indigo-500/50 dark:hover:border-indigo-500/50 rounded-2xl p-3 sm:p-4 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98] flex flex-col justify-between min-w-0"
      >
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <DollarSign className="w-4 h-4" />
          </div>
          <span
            className={`text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md flex items-center gap-0.5 shrink-0 ${
              isRevenueUp
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <TrendingUp className="w-3 h-3" /> Live
          </span>
        </div>

        <div className="mt-2.5 sm:mt-3 min-w-0">
          <div className="flex items-center justify-between gap-1 flex-wrap">
            <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block leading-snug break-words">
              Today's Gross Sales
            </span>
            <span className="text-[9px] font-mono font-bold text-indigo-500/80 dark:text-indigo-400/80 shrink-0">
              7D Trend
            </span>
          </div>
          <div className="text-lg sm:text-xl xl:text-2xl font-black text-indigo-600 dark:text-indigo-400 font-heading tabular-nums mt-0.5 leading-tight break-words">
            {formatPHP(metrics.todayTotalRevenue)}
          </div>

          {/* 7-Day Daily Revenue Sparkline */}
          <div
            className="h-9 w-full mt-1.5 -mx-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            {metrics.last7DaysRevenue && metrics.last7DaysRevenue.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={metrics.last7DaysRevenue}
                  margin={{ top: 2, right: 2, left: 2, bottom: 2 }}
                >
                  <defs>
                    <linearGradient
                      id="summaryRevenueSparkGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <RechartsTooltip
                    cursor={{ stroke: '#6366f1', strokeWidth: 1, strokeDasharray: '2 2' }}
                    content={({ active, payload }) => {
                      if (active && payload && payload.length > 0) {
                        const pt = payload[0].payload;
                        return (
                          <div className="bg-slate-900/95 text-white border border-slate-700/80 rounded-lg px-2 py-1 shadow-lg text-[10px] font-mono whitespace-nowrap pointer-events-none">
                            <div className="text-slate-300 font-semibold">{pt.label}</div>
                            <div className="font-bold text-indigo-300">
                              {formatPHP(pt.totalRevenue)}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="totalRevenue"
                    stroke="#6366f1"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#summaryRevenueSparkGrad)"
                    isAnimationActive={false}
                    dot={false}
                    activeDot={{ r: 3, fill: '#6366f1', stroke: '#fff', strokeWidth: 1.5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-end pb-1">
                <div className="w-full h-0.5 rounded-full bg-indigo-500/20" />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 gap-1">
            <span className="leading-snug break-words">
              POS: {formatPHP(metrics.todaySalesRevenue)}
            </span>
            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 shrink-0 group-hover:translate-x-1 group-hover:text-indigo-500 transition-all" />
          </div>
        </div>
      </div>

      {/* 4. EXPIRING MEMBERSHIPS */}
      <div
        onClick={() => onCardClick?.('expiring')}
        className="group col-span-1 bg-white dark:bg-[#161920] border border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400 rounded-2xl p-3 sm:p-4 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98] flex flex-col justify-between min-w-0"
      >
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Clock className="w-4 h-4" />
          </div>
          <span className="text-[9px] sm:text-[10px] font-extrabold bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 px-1.5 sm:px-2 py-0.5 rounded-md leading-tight">
            Next 7 Days
          </span>
        </div>

        <div className="mt-2.5 sm:mt-3 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider block leading-snug break-words">
            Expiring Soon
          </span>
          <div className="text-lg sm:text-xl xl:text-2xl font-black text-amber-600 dark:text-amber-400 font-heading tabular-nums mt-0.5 leading-tight break-words">
            {formatNumber(metrics.expiringSoonCount)}
          </div>
          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 gap-1">
            <span className="leading-snug break-words">{metrics.expiredCount} expired</span>
            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-500 shrink-0 group-hover:translate-x-1 transition-all" />
          </div>
        </div>
      </div>

      {/* 5. LOW STOCK ALERTS (Spans 2 columns on mobile to fit nicely below the 2x2 grid) */}
      <div
        onClick={() => onCardClick?.('inventory')}
        className="group col-span-2 sm:col-span-1 bg-white dark:bg-[#161920] border border-rose-200/80 dark:border-rose-900/50 hover:border-rose-400 rounded-2xl p-3 sm:p-4 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98] flex flex-col justify-between min-w-0"
      >
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <span className="text-[9px] sm:text-[10px] font-extrabold bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 px-1.5 sm:px-2 py-0.5 rounded-md leading-tight">
            {metrics.outOfStockCount > 0
              ? `${metrics.outOfStockCount} Out`
              : 'Restock'}
          </span>
        </div>

        <div className="mt-2.5 sm:mt-3 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold text-rose-800 dark:text-rose-300 uppercase tracking-wider block leading-snug break-words">
            Stock Alerts
          </span>
          <div className="text-lg sm:text-xl xl:text-2xl font-black text-rose-600 dark:text-rose-400 font-heading tabular-nums mt-0.5 leading-tight break-words">
            {formatNumber(metrics.lowStockCount + metrics.outOfStockCount)}
          </div>
          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 gap-1">
            <span className="leading-snug break-words">Need restock</span>
            <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-rose-500 shrink-0 group-hover:translate-x-1 transition-all" />
          </div>
        </div>
      </div>
    </div>
  );
};
