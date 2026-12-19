// src/pages/dashboard/components/RevenueAnalyticsTab.tsx
import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
} from 'recharts';
import {
  ShoppingBag,
  Clock,
  FileText,
  Download,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  FileSpreadsheet,
  TrendingUp,
  PieChart as PieChartIcon,
  BarChart2,
  Activity,
  CreditCard,
  Calendar,
  Users,
  Frown,
  Wallet,
  ExternalLink,
  Banknote,
  Coins,
  Smartphone,
  User,
  Landmark,
} from 'lucide-react';
import type {
  DashboardTab,
  TimeRangeFilter,
  RevenueTimelinePoint,
  TopProductMetric,
  AttendanceHourData,
  DashboardMetrics,
  SubscriptionPlanBreakdown,
} from '../types';
import { formatPHP, formatNumber } from '../dashboardService';
import {
  ReportsExportModal,
  type ReportCategoryType,
} from './ReportsExportModal';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { useBatterySaver } from '../../../hooks/useBatterySaver';

interface RevenueAnalyticsTabProps {
  metrics: DashboardMetrics;
  revenueTimeline: RevenueTimelinePoint[];
  topProducts: TopProductMetric[];
  attendanceHourly: AttendanceHourData[];
  subscriptionBreakdown?: SubscriptionPlanBreakdown;
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
  timeRange: TimeRangeFilter;
  onTimeRangeChange: (range: TimeRangeFilter) => void;
}

const PIE_COLORS = [
  '#2563eb',
  '#38bdf8',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
];

const THEME_BLUE = '#2563eb';
const THEME_BLUE_PEAK = '#1d4ed8';
const THEME_GREEN = '#10b981';

/**
 * Glassmorphic chart tooltip shared across all dashboard charts.
 */
const ModernChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  rows: Array<{
    label: string;
    value: string;
    color: string;
    sub?: string;
  }>;
  footerLabel?: string;
  footerValue?: string;
}> = React.memo(({ active, label, rows, footerLabel, footerValue }) => {
  if (!active || rows.length === 0) return null;
  return (
    <div className="bg-slate-900/95 dark:bg-[#0f131a]/95 backdrop-blur-md text-white border border-slate-700/80 rounded-xl px-3.5 py-2.5 shadow-2xl min-w-[168px] pointer-events-none">
      {label && (
        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 pb-1.5 mb-1.5 border-b border-slate-800">
          {label}
        </div>
      )}
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={`${row.label}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: row.color }}
              />
              <span className="truncate max-w-[130px]">{row.label}</span>
            </span>
            <span className="text-right shrink-0">
              <span className="text-xs font-black font-mono tabular-nums text-white block leading-tight">
                {row.value}
              </span>
              {row.sub && (
                <span className="text-[10px] font-mono text-slate-400 block leading-tight">
                  {row.sub}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      {footerLabel && footerValue && (
        <div className="mt-2 pt-1.5 border-t border-slate-800 flex items-center justify-between gap-3 text-[11px]">
          <span className="font-bold text-slate-400">{footerLabel}</span>
          <span className="font-black font-mono tabular-nums text-sky-300">
            {footerValue}
          </span>
        </div>
      )}
    </div>
  );
});

/**
 * Empty state placeholder when no statistics or graph datapoints are available.
 */
const EmptyChartPlaceholder: React.FC<{
  title: string;
  description: string;
  className?: string;
}> = ({ title, description, className = 'h-65 sm:h-75' }) => (
  <div
    className={`w-full flex flex-col items-center justify-center text-center p-6 sm:p-8 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#1e232d]/30 select-none ${className}`}
  >
    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-3.5 text-slate-400 dark:text-slate-500 shadow-inner">
      <Frown className="w-9 h-9 sm:w-11 sm:h-11 stroke-[1.5]" />
    </div>
    <h4 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-200">
      {title}
    </h4>
    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mt-1 leading-relaxed">
      {description}
    </p>
  </div>
);

const RevenueAnalyticsTabBase: React.FC<RevenueAnalyticsTabProps> = ({
  metrics,
  revenueTimeline,
  topProducts,
  attendanceHourly,
  subscriptionBreakdown,
  activeTab,
  onTabChange,
  timeRange,
  onTimeRangeChange,
}) => {
  const navigate = useNavigate();
  const { isBatterySaver } = useBatterySaver();
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [selectedReportType, setSelectedReportType] =
    useState<ReportCategoryType>('cash');

  // Interactive chart view toggles & series filters
  const [combinedChartType, setCombinedChartType] = useState<'area' | 'bar'>('area');
  const [visibleRevenueSeries, setVisibleRevenueSeries] = useState<{
    sales: boolean;
    logbook: boolean;
  }>({ sales: true, logbook: true });

  const [salesChartView, setSalesChartView] = useState<'pie' | 'bar'>('pie');
  const [activeProductIndex, setActiveProductIndex] = useState<number | null>(null);

  const [logbookViewMode, setLogbookViewMode] = useState<
    'traffic' | 'subscriptions'
  >('traffic');
  const [trafficChartType, setTrafficChartType] = useState<'bar' | 'area'>('bar');
  const [visibleTrafficSeries, setVisibleTrafficSeries] = useState<{
    members: boolean;
    walkIns: boolean;
  }>({ members: true, walkIns: true });

  const [subscriptionChartView, setSubscriptionChartView] = useState<
    'timeline' | 'distribution'
  >('timeline');
  const [activeSubSliceIndex, setActiveSubSliceIndex] = useState<number | null>(null);

  // Real-time Cash Session Store
  const {
    activeSession,
    isSessionOpen,
    currentDrawerCash,
    metrics: cashMetrics,
    transactions: cashTransactions,
  } = useCashSessionStore();

  const animateCharts = !isBatterySaver;

  const pieProductData = useMemo(() => {
    const soldOnly = topProducts.filter((p) => (p.total_sold || 0) > 0);
    if (soldOnly.length === 0) return [];
    return soldOnly.slice(0, 6).map((p) => ({
      id: p.id,
      name: p.product_name,
      value: p.total_sold,
      revenue: p.total_revenue,
      status: p.status,
    }));
  }, [topProducts]);

  const rankingProducts = useMemo(() => {
    return topProducts
      .filter((p) => (p.total_sold || 0) > 0)
      .slice(0, 5);
  }, [topProducts]);

  const { totalProductUnits, totalProductRevenue } = useMemo(() => {
    return pieProductData.reduce(
      (acc, p) => {
        acc.totalProductUnits += Number(p.value || 0);
        acc.totalProductRevenue += Number(p.revenue || 0);
        return acc;
      },
      { totalProductUnits: 0, totalProductRevenue: 0 }
    );
  }, [pieProductData]);

  const rangeSalesRevenue = useMemo(() => {
    return revenueTimeline.reduce((acc, curr) => acc + curr.salesRevenue, 0);
  }, [revenueTimeline]);

  const rangeLogbookRevenue = useMemo(() => {
    return revenueTimeline.reduce((acc, curr) => acc + curr.logbookRevenue, 0);
  }, [revenueTimeline]);

  const rangeTotalRevenue = useMemo(() => {
    return revenueTimeline.reduce((acc, curr) => acc + curr.totalRevenue, 0);
  }, [revenueTimeline]);

  const averageCombinedRevenue = useMemo(() => {
    if (revenueTimeline.length === 0) return 0;
    const sum = revenueTimeline.reduce((acc, pt) => {
      const val =
        (visibleRevenueSeries.sales ? pt.salesRevenue || 0 : 0) +
        (visibleRevenueSeries.logbook ? pt.logbookRevenue || 0 : 0);
      return acc + val;
    }, 0);
    return sum / revenueTimeline.length;
  }, [revenueTimeline, visibleRevenueSeries]);

  const peakTrafficHourKey = useMemo(() => {
    let maxVal = 0;
    let peakHour = '';
    for (const h of attendanceHourly) {
      const total =
        (visibleTrafficSeries.members ? h.members || 0 : 0) +
        (visibleTrafficSeries.walkIns ? h.walkIns || 0 : 0);
      if (total > maxVal) {
        maxVal = total;
        peakHour = h.hour;
      }
    }
    return peakHour;
  }, [attendanceHourly, visibleTrafficSeries]);

  const subscriptionDonutData = useMemo(() => {
    const monthly = subscriptionBreakdown?.monthlyCount || 0;
    const yearly = subscriptionBreakdown?.yearlyCount || 0;
    return [
      {
        name: 'Monthly Membership',
        shortName: 'Monthly',
        value: monthly,
        revenue: subscriptionBreakdown?.monthlyRevenue || 0,
        percentage: subscriptionBreakdown?.monthlyPercentage || 0,
        color: '#2563eb',
      },
      {
        name: 'Yearly Membership',
        shortName: 'Yearly',
        value: yearly,
        revenue: subscriptionBreakdown?.yearlyRevenue || 0,
        percentage: subscriptionBreakdown?.yearlyPercentage || 0,
        color: '#10b981',
      },
    ].filter((s) => s.value > 0);
  }, [subscriptionBreakdown]);

  const rangeLabel = useMemo(() => {
    switch (timeRange) {
      case 'today':
        return "Today's";
      case 'week':
        return 'Past 7 Days';
      case 'year':
        return 'Past 12 Months';
      case 'month':
      default:
        return 'Past 30 Days';
    }
  }, [timeRange]);

  const hasCombinedData = useMemo(() => {
    return (
      revenueTimeline.length > 0 &&
      revenueTimeline.some(
        (pt) => (pt.salesRevenue || 0) > 0 || (pt.logbookRevenue || 0) > 0
      )
    );
  }, [revenueTimeline]);

  const hasSalesData = useMemo(() => {
    return pieProductData.length > 0;
  }, [pieProductData]);

  const hasTrafficData = useMemo(() => {
    return (
      attendanceHourly.length > 0 &&
      attendanceHourly.some((h) => (h.members || 0) > 0 || (h.walkIns || 0) > 0)
    );
  }, [attendanceHourly]);

  const hasSubscriptionData = useMemo(() => {
    const totalSubs = subscriptionBreakdown?.totalSubscribers || 0;
    const timelineHasData =
      subscriptionBreakdown?.timeline &&
      subscriptionBreakdown.timeline.some(
        (t) => (t.monthly || 0) > 0 || (t.yearly || 0) > 0
      );
    return totalSubs > 0 || Boolean(timelineHasData);
  }, [subscriptionBreakdown]);

  const revenueGrowthPercent =
    metrics.lastMonthTotalRevenue > 0
      ? ((metrics.monthTotalRevenue - metrics.lastMonthTotalRevenue) /
          metrics.lastMonthTotalRevenue) *
        100
      : 0;

  const isPositiveGrowth = revenueGrowthPercent >= 0;

  const toggleRevenueSeries = (key: 'sales' | 'logbook') => {
    setVisibleRevenueSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.sales && !next.logbook) return prev;
      return next;
    });
  };

  const toggleTrafficSeries = (key: 'members' | 'walkIns') => {
    setVisibleTrafficSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.members && !next.walkIns) return prev;
      return next;
    });
  };

  const activeProduct =
    activeProductIndex !== null ? pieProductData[activeProductIndex] : null;
  const activeProductPct =
    activeProduct && totalProductUnits > 0
      ? Math.round((activeProduct.value / totalProductUnits) * 100)
      : 0;

  const activeSubSlice =
    activeSubSliceIndex !== null ? subscriptionDonutData[activeSubSliceIndex] : null;

  return (
    <div className="bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden transition-all">
      {/* ─── ADAPTIVE BROWSER-TABBED HEADER BAR ─── */}
      <div className="border-b border-slate-200 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#0c0e12]/60 px-3 sm:px-5 pt-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
        {/* MOBILE 5-ITEM SEGMENTED TAB GRID (Zero horizontal clipping) */}
        <div
          className="grid grid-cols-5 gap-1 sm:hidden"
          role="tablist"
          aria-label="Analytics sections"
        >
          {(
            [
              { id: 'combined' as DashboardTab, label: 'Revenue', icon: Layers },
              { id: 'sales' as DashboardTab, label: 'Products', icon: ShoppingBag },
              { id: 'logbook' as DashboardTab, label: 'Traffic', icon: Clock },
              { id: 'cash' as DashboardTab, label: 'Cash', icon: Wallet },
              { id: 'reports' as DashboardTab, label: 'Reports', icon: FileSpreadsheet },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[10px] font-bold transition-all cursor-pointer active:scale-95 ${
                  isActive
                    ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-extrabold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                <span className="relative">
                  <Icon className="w-4 h-4" />
                  {item.id === 'cash' && isSessionOpen && (
                    <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#161920]" />
                  )}
                </span>
                <span className="leading-none truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* DESKTOP / TABLET BROWSER TAB BUTTONS */}
        <div className="hidden sm:flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0 -mx-1 px-1">
          {/* TAB 1: COMBINED */}
          <button
            id="tab-btn-combined"
            onClick={() => onTabChange('combined')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all select-none border-t border-x shrink-0 relative cursor-pointer ${
              activeTab === 'combined'
                ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 border-slate-200 dark:border-slate-800 border-b-transparent shadow-2xs font-extrabold'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Combined Revenue</span>
            {activeTab === 'combined' && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#123c73] dark:bg-blue-400 rounded-t-sm" />
            )}
          </button>

          {/* TAB 2: SALES & PRODUCTS */}
          <button
            id="tab-btn-sales"
            onClick={() => onTabChange('sales')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all select-none border-t border-x shrink-0 relative cursor-pointer ${
              activeTab === 'sales'
                ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 border-slate-200 dark:border-slate-800 border-b-transparent shadow-2xs font-extrabold'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Sales & Top Products</span>
            {activeTab === 'sales' && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#123c73] dark:bg-blue-400 rounded-t-sm" />
            )}
          </button>

          {/* TAB 3: LOGBOOK & PEAK */}
          <button
            id="tab-btn-logbook"
            onClick={() => onTabChange('logbook')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all select-none border-t border-x shrink-0 relative cursor-pointer ${
              activeTab === 'logbook'
                ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 border-slate-200 dark:border-slate-800 border-b-transparent shadow-2xs font-extrabold'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Logbook & Peak Times</span>
            {activeTab === 'logbook' && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#123c73] dark:bg-blue-400 rounded-t-sm" />
            )}
          </button>

          {/* TAB 4: LIVE CASH MANAGEMENT */}
          <button
            id="tab-btn-cash"
            onClick={() => onTabChange('cash')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all select-none border-t border-x shrink-0 relative cursor-pointer ${
              activeTab === 'cash'
                ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 border-slate-200 dark:border-slate-800 border-b-transparent shadow-2xs font-extrabold'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Cash Flow</span>
            {isSessionOpen && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            )}
            {activeTab === 'cash' && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#123c73] dark:bg-blue-400 rounded-t-sm" />
            )}
          </button>

          {/* TAB 5: REPORTS & EXPORT */}
          <button
            id="tab-btn-reports"
            onClick={() => onTabChange('reports')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all select-none border-t border-x shrink-0 relative cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 border-slate-200 dark:border-slate-800 border-b-transparent shadow-2xs font-extrabold'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Reports & Export</span>
            <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-extrabold px-1.5 py-0.2 rounded-md">
              CSV/PDF
            </span>
            {activeTab === 'reports' && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#123c73] dark:bg-blue-400 rounded-t-sm" />
            )}
          </button>
        </div>

        {/* TIME RANGE FILTER */}
        <div className="flex items-center bg-slate-200/60 dark:bg-[#1e232d] p-1 rounded-xl shrink-0 self-stretch sm:self-auto mb-2.5">
          {(['today', 'week', 'month', 'year'] as TimeRangeFilter[]).map(
            (range) => (
              <button
                key={range}
                onClick={() => onTimeRangeChange(range)}
                className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs rounded-lg font-bold transition-all cursor-pointer ${
                  timeRange === range
                    ? 'bg-(--color-primary) text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {range.charAt(0).toUpperCase() + range.slice(1)}
              </button>
            )
          )}
        </div>
      </div>

      {/* ─── TAB CONTENT BODY ─── */}
      <div className="p-4 sm:p-6">
        {/* =========================================================
            TAB 1: COMBINED REVENUE & VELOCITY
            ========================================================= */}
        {activeTab === 'combined' && (
          <div className="space-y-5">
            {/* Summary & Reports Header with Direct Report & Print Actions */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white uppercase tracking-tight font-heading">
                  Summary &amp; Reports
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Combined gross earnings across Retail POS and Gym Logbook for{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {rangeLabel.toLowerCase()}
                  </span>
                  . Print or export financial, audit, and BIR tax reports using the report actions here.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onTabChange('reports')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-[#1e232d] dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#123c73] dark:text-blue-400 shrink-0" />
                  <span>View Reports Hub</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedReportType('combined');
                    setIsExportModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-(--color-primary) hover:bg-(--color-primary-hover) text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Print / Export Reports</span>
                </button>
              </div>
            </div>

            {(() => {
              const salesPct =
                rangeTotalRevenue > 0
                  ? Math.round((rangeSalesRevenue / rangeTotalRevenue) * 100)
                  : 0;
              const logbookPct =
                rangeTotalRevenue > 0 ? Math.max(0, 100 - salesPct) : 0;
              return (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
                  {/* Primary Hero Card: Total Combined Revenue + Stream Split Bar */}
                  <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#0f294a] to-[#123c73] dark:from-[#122645] dark:to-[#173664] text-white shadow-sm flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-200/90">
                          {rangeLabel} Total Combined Revenue
                        </span>
                        <div className="text-2xl sm:text-3xl lg:text-4xl font-black font-heading tabular-nums tracking-tight mt-1 break-words">
                          {formatPHP(rangeTotalRevenue)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 text-xs font-extrabold shrink-0">
                        {isPositiveGrowth ? (
                          <span className="text-emerald-300 flex items-center gap-0.5 tabular-nums">
                            <ArrowUpRight className="w-3.5 h-3.5" />+
                            {revenueGrowthPercent.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-rose-300 flex items-center gap-0.5 tabular-nums">
                            <ArrowDownRight className="w-3.5 h-3.5" />
                            {revenueGrowthPercent.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100/90">
                        <span>POS Sales ({salesPct}%)</span>
                        <span>Logbook ({logbookPct}%)</span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden flex">
                        <div
                          className="h-full bg-sky-400 transition-all duration-500"
                          style={{ width: `${salesPct}%` }}
                        />
                        <div
                          className="h-full bg-emerald-400 transition-all duration-500"
                          style={{ width: `${logbookPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Secondary Card 1: Retail POS Sales */}
                  <div className="lg:col-span-3 p-4 sm:p-5 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                        Retail POS Sales
                      </span>
                      <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-[#123c73] dark:text-blue-400 flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div>
                      <div className="text-xl sm:text-2xl font-black text-[#123c73] dark:text-blue-400 font-heading tabular-nums break-words">
                        {formatPHP(rangeSalesRevenue)}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                        {salesPct}% of revenue • Retail products sold
                      </p>
                    </div>
                  </div>

                  {/* Secondary Card 2: Gym Logbook & Plans */}
                  <div className="lg:col-span-3 p-4 sm:p-5 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                        Logbook & Plans
                      </span>
                      <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                    </div>
                    <div>
                      <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 font-heading tabular-nums break-words">
                        {formatPHP(rangeLogbookRevenue)}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                        {logbookPct}% of revenue • Walk-ins, plans & cards
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="space-y-3 pt-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase font-heading">
                    Revenue Velocity • {rangeLabel}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                    Dual-stream tracking of product sales vs logbook revenue
                    over time.
                  </p>
                </div>

                {hasCombinedData && (
                  <div className="flex items-center flex-wrap gap-2">
                    {/* Interactive Series Filter Chips */}
                    <button
                      type="button"
                      onClick={() => toggleRevenueSeries('sales')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                        visibleRevenueSeries.sales
                          ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300'
                          : 'bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 text-slate-400 line-through opacity-70'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#2563eb]" />
                      <span>Product - Sales</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleRevenueSeries('logbook')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                        visibleRevenueSeries.logbook
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 text-slate-400 line-through opacity-70'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#10b981]" />
                      <span>Member - Logbook</span>
                    </button>

                    {/* Chart Mode Toggle: Area vs Stacked Bar */}
                    <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => setCombinedChartType('area')}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          combinedChartType === 'area'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Activity className="w-3 h-3" />
                        <span>Trend</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCombinedChartType('bar')}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          combinedChartType === 'bar'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <BarChart2 className="w-3 h-3" />
                        <span>Bars</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!hasCombinedData ? (
                <EmptyChartPlaceholder
                  title="No Revenue Activity Recorded"
                  description={`There are no sales transactions or membership entries logged for ${rangeLabel.toLowerCase()}. Check back once activity is recorded.`}
                  className="h-56 sm:h-72 lg:h-80"
                />
              ) : (
                <div className="h-56 sm:h-72 lg:h-80 w-full pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    {combinedChartType === 'area' ? (
                      <AreaChart
                        data={revenueTimeline}
                        margin={{ top: 12, right: 12, left: -8, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id="colorSales"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="5%" stopColor={THEME_BLUE} stopOpacity={0.36} />
                            <stop offset="95%" stopColor={THEME_BLUE} stopOpacity={0.0} />
                          </linearGradient>
                          <linearGradient
                            id="colorLogbook"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="5%" stopColor={THEME_GREEN} stopOpacity={0.36} />
                            <stop offset="95%" stopColor={THEME_GREEN} stopOpacity={0.0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#94a3b8"
                          strokeOpacity={0.18}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={{ stroke: '#94a3b8', strokeOpacity: 0.2 }}
                          tickLine={false}
                          minTickGap={16}
                        />
                        <YAxis
                          width={48}
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(val) =>
                            `₱${val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : val}`
                          }
                        />
                        {averageCombinedRevenue > 0 && (
                          <ReferenceLine
                            y={averageCombinedRevenue}
                            stroke="#64748b"
                            strokeDasharray="4 4"
                            strokeOpacity={0.65}
                            label={{
                              value: `Avg ${formatPHP(averageCombinedRevenue)}`,
                              position: 'insideTopRight',
                              fill: '#94a3b8',
                              fontSize: 10,
                              fontWeight: 700,
                            }}
                          />
                        )}
                        <Tooltip
                          cursor={{ stroke: '#38bdf8', strokeWidth: 1.2, strokeDasharray: '3 3' }}
                          content={({ active, payload, label }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const pt = payload[0].payload as RevenueTimelinePoint;
                            const rows = [];
                            if (visibleRevenueSeries.sales) {
                              rows.push({
                                label: 'Product POS',
                                value: formatPHP(pt.salesRevenue || 0),
                                color: THEME_BLUE,
                              });
                            }
                            if (visibleRevenueSeries.logbook) {
                              rows.push({
                                label: 'Passes & Plans',
                                value: formatPHP(pt.logbookRevenue || 0),
                                color: THEME_GREEN,
                              });
                            }
                            const total =
                              (visibleRevenueSeries.sales ? pt.salesRevenue || 0 : 0) +
                              (visibleRevenueSeries.logbook ? pt.logbookRevenue || 0 : 0);
                            return (
                              <ModernChartTooltip
                                active={active}
                                label={String(label || '')}
                                rows={rows}
                                footerLabel={rows.length > 1 ? 'Combined' : undefined}
                                footerValue={rows.length > 1 ? formatPHP(total) : undefined}
                              />
                            );
                          }}
                        />
                        {visibleRevenueSeries.sales && (
                          <Area
                            type="monotone"
                            dataKey="salesRevenue"
                            stroke={THEME_BLUE}
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#colorSales)"
                            name="salesRevenue"
                            isAnimationActive={animateCharts}
                            animationDuration={320}
                            activeDot={{ r: 4.5, fill: THEME_BLUE, stroke: '#fff', strokeWidth: 2 }}
                          />
                        )}
                        {visibleRevenueSeries.logbook && (
                          <Area
                            type="monotone"
                            dataKey="logbookRevenue"
                            stroke={THEME_GREEN}
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#colorLogbook)"
                            name="logbookRevenue"
                            isAnimationActive={animateCharts}
                            animationDuration={320}
                            activeDot={{ r: 4.5, fill: THEME_GREEN, stroke: '#fff', strokeWidth: 2 }}
                          />
                        )}
                      </AreaChart>
                    ) : (
                      <BarChart
                        data={revenueTimeline}
                        margin={{ top: 12, right: 12, left: -8, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#94a3b8"
                          strokeOpacity={0.18}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={{ stroke: '#94a3b8', strokeOpacity: 0.2 }}
                          tickLine={false}
                          minTickGap={16}
                        />
                        <YAxis
                          width={48}
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(val) =>
                            `₱${val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : val}`
                          }
                        />
                        {averageCombinedRevenue > 0 && (
                          <ReferenceLine
                            y={averageCombinedRevenue}
                            stroke="#64748b"
                            strokeDasharray="4 4"
                            strokeOpacity={0.65}
                            label={{
                              value: `Avg ${formatPHP(averageCombinedRevenue)}`,
                              position: 'insideTopRight',
                              fill: '#94a3b8',
                              fontSize: 10,
                              fontWeight: 700,
                            }}
                          />
                        )}
                        <Tooltip
                          cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                          content={({ active, payload, label }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const pt = payload[0].payload as RevenueTimelinePoint;
                            const rows = [];
                            if (visibleRevenueSeries.sales) {
                              rows.push({
                                label: 'Product POS',
                                value: formatPHP(pt.salesRevenue || 0),
                                color: THEME_BLUE,
                              });
                            }
                            if (visibleRevenueSeries.logbook) {
                              rows.push({
                                label: 'Passes & Plans',
                                value: formatPHP(pt.logbookRevenue || 0),
                                color: THEME_GREEN,
                              });
                            }
                            const total =
                              (visibleRevenueSeries.sales ? pt.salesRevenue || 0 : 0) +
                              (visibleRevenueSeries.logbook ? pt.logbookRevenue || 0 : 0);
                            return (
                              <ModernChartTooltip
                                active={active}
                                label={String(label || '')}
                                rows={rows}
                                footerLabel={rows.length > 1 ? 'Combined' : undefined}
                                footerValue={rows.length > 1 ? formatPHP(total) : undefined}
                              />
                            );
                          }}
                        />
                        {visibleRevenueSeries.sales && (
                          <Bar
                            dataKey="salesRevenue"
                            stackId="rev"
                            fill={THEME_BLUE}
                            name="salesRevenue"
                            radius={visibleRevenueSeries.logbook ? [0, 0, 0, 0] : [5, 5, 0, 0]}
                            maxBarSize={36}
                            isAnimationActive={animateCharts}
                            animationDuration={300}
                          />
                        )}
                        {visibleRevenueSeries.logbook && (
                          <Bar
                            dataKey="logbookRevenue"
                            stackId="rev"
                            fill={THEME_GREEN}
                            name="logbookRevenue"
                            radius={[5, 5, 0, 0]}
                            maxBarSize={36}
                            isAnimationActive={animateCharts}
                            animationDuration={300}
                          />
                        )}
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 2: SALES & MOST SOLD PRODUCTS
            ========================================================= */}
        {activeTab === 'sales' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase font-heading">
                  Most Sold Products ({rangeLabel})
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  Ranking retail items by total quantity sold, revenue share,
                  and gross sales generation. Tap a slice or item to inspect.
                </p>
              </div>

              {hasSalesData && (
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shrink-0 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setSalesChartView('pie')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      salesChartView === 'pie'
                        ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <PieChartIcon className="w-3.5 h-3.5" />
                    <span>Donut</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalesChartView('bar')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      salesChartView === 'bar'
                        ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <BarChart2 className="w-3.5 h-3.5" />
                    <span>Ranking Bar</span>
                  </button>
                </div>
              )}
            </div>

            {!hasSalesData ? (
              <EmptyChartPlaceholder
                title="No Product Sales Yet"
                description={`No products have been sold or logged for ${rangeLabel.toLowerCase()}. When POS sales occur, ranking breakdowns will appear here.`}
                className="h-72 sm:h-80"
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 items-start">
                <div className="lg:col-span-2 space-y-3">
                  {salesChartView === 'pie' ? (
                    <div className="relative h-72 sm:h-84 w-full flex items-center justify-center">
                      {/* Center Live KPI Readout inside Donut cutout */}
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 max-w-[128px] truncate">
                          {activeProduct ? activeProduct.name : 'Total Sold'}
                        </span>
                        <span className="text-xl sm:text-2xl font-black font-heading tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
                          {formatNumber(
                            activeProduct ? activeProduct.value : totalProductUnits
                          )}
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                          {activeProduct
                            ? `${activeProductPct}% • ${formatPHP(activeProduct.revenue || 0)}`
                            : formatPHP(totalProductRevenue)}
                        </span>
                      </div>

                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={pieProductData}
                            cx="50%"
                            cy="50%"
                            innerRadius={64}
                            outerRadius={104}
                            paddingAngle={3.5}
                            cornerRadius={6}
                            dataKey="value"
                            nameKey="name"
                            isAnimationActive={animateCharts}
                            animationDuration={320}
                            onMouseEnter={(_, idx) => setActiveProductIndex(idx)}
                            onMouseLeave={() => setActiveProductIndex(null)}
                            onClick={(_, idx) =>
                              setActiveProductIndex((prev) => (prev === idx ? null : idx))
                            }
                          >
                            {pieProductData.map((_, index) => {
                              const isDimmed =
                                activeProductIndex !== null && activeProductIndex !== index;
                              return (
                                <Cell
                                  key={`pie-cell-${index}`}
                                  fill={PIE_COLORS[index % PIE_COLORS.length]}
                                  fillOpacity={isDimmed ? 0.3 : 1}
                                  stroke="none"
                                  className="cursor-pointer transition-opacity duration-200 outline-none"
                                />
                              );
                            })}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload;
                              const idx = pieProductData.findIndex((p) => p.name === pt.name);
                              const share =
                                totalProductUnits > 0
                                  ? Math.round((Number(pt.value) / totalProductUnits) * 100)
                                  : 0;
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={pt.name}
                                  rows={[
                                    {
                                      label: 'Units Sold',
                                      value: `${formatNumber(pt.value)} (${share}%)`,
                                      color: PIE_COLORS[Math.max(0, idx) % PIE_COLORS.length],
                                    },
                                    {
                                      label: 'Revenue',
                                      value: formatPHP(pt.revenue || 0),
                                      color: '#10b981',
                                    },
                                  ]}
                                />
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-72 sm:h-84 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={rankingProducts}
                          layout="vertical"
                          margin={{ top: 6, right: 24, left: 4, bottom: 6 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            horizontal={false}
                            stroke="#94a3b8"
                            strokeOpacity={0.18}
                          />
                          <XAxis
                            type="number"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            allowDecimals={false}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            dataKey="product_name"
                            type="category"
                            width={112}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(name) =>
                              name.length > 15 ? `${name.slice(0, 15)}…` : name
                            }
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148, 163, 184, 0.1)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload as TopProductMetric;
                              const share =
                                totalProductUnits > 0
                                  ? Math.round((Number(pt.total_sold) / totalProductUnits) * 100)
                                  : 0;
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={pt.product_name}
                                  rows={[
                                    {
                                      label: 'Volume Sold',
                                      value: `${formatNumber(pt.total_sold)} units`,
                                      sub: `${share}% share`,
                                      color: THEME_BLUE,
                                    },
                                    {
                                      label: 'Revenue',
                                      value: formatPHP(pt.total_revenue || 0),
                                      color: THEME_GREEN,
                                    },
                                  ]}
                                />
                              );
                            }}
                          />
                          <Bar
                            dataKey="total_sold"
                            radius={[0, 8, 8, 0]}
                            maxBarSize={30}
                            isAnimationActive={animateCharts}
                            animationDuration={320}
                            onMouseEnter={(_, idx) => setActiveProductIndex(idx)}
                            onMouseLeave={() => setActiveProductIndex(null)}
                            onClick={(_, idx) =>
                              setActiveProductIndex((prev) => (prev === idx ? null : idx))
                            }
                          >
                            {rankingProducts.map((_, index) => {
                              const isDimmed =
                                activeProductIndex !== null && activeProductIndex !== index;
                              return (
                                <Cell
                                  key={`bar-cell-${index}`}
                                  fill={PIE_COLORS[index % PIE_COLORS.length]}
                                  fillOpacity={isDimmed ? 0.35 : 1}
                                  className="cursor-pointer transition-opacity duration-200"
                                />
                              );
                            })}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 bg-slate-50/50 dark:bg-[#1e232d]/40">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 font-heading flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-[#123c73] dark:text-blue-400" />
                      Top Seller Leaderboard
                    </h4>
                    {activeProductIndex !== null && (
                      <button
                        type="button"
                        onClick={() => setActiveProductIndex(null)}
                        className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {rankingProducts.map((p, idx) => {
                      const isSelected = activeProductIndex === idx;
                      const sharePct =
                        totalProductUnits > 0
                          ? Math.round(((p.total_sold || 0) / totalProductUnits) * 100)
                          : 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onMouseEnter={() => setActiveProductIndex(idx)}
                          onMouseLeave={() => setActiveProductIndex(null)}
                          onClick={() =>
                            setActiveProductIndex((prev) => (prev === idx ? null : idx))
                          }
                          className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-white dark:bg-[#161920] border-blue-400/70 dark:border-blue-500/70 shadow-xs'
                              : 'bg-transparent border-transparent hover:bg-white/70 dark:hover:bg-[#161920]/70 hover:border-slate-200/80 dark:hover:border-slate-700/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black text-white shrink-0"
                                style={{
                                  backgroundColor: PIE_COLORS[idx % PIE_COLORS.length],
                                }}
                              >
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p
                                  className="text-xs font-bold text-slate-900 dark:text-white truncate"
                                  title={p.product_name}
                                >
                                  {p.product_name}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {p.total_sold} units • {formatPHP(p.total_revenue)}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md shrink-0 ${
                                p.status === 'Low Stock'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : p.status === 'Out of Stock'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              }`}
                            >
                              {p.status}
                            </span>
                          </div>
                          {/* Share Progress Micro-Bar */}
                          <div className="mt-2 h-1 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${sharePct}%`,
                                backgroundColor: PIE_COLORS[idx % PIE_COLORS.length],
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =========================================================
            TAB 3: LOGBOOK & PEAK TIMES + SUBSCRIPTIONS
            ========================================================= */}
        {activeTab === 'logbook' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase font-heading">
                  {logbookViewMode === 'traffic'
                    ? 'Hourly Attendance & Foot Traffic'
                    : 'Subscription Breakdown (Monthly vs Yearly)'}{' '}
                  ({rangeLabel})
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  {logbookViewMode === 'traffic'
                    ? 'Visitor distribution showing counter check-ins and peak gym hours.'
                    : 'Compare membership acquisition, subscriber counts, and revenue between Monthly and Yearly plans.'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  id="btn-logbook-traffic-view"
                  onClick={() => setLogbookViewMode('traffic')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    logbookViewMode === 'traffic'
                      ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Peak Times</span>
                </button>
                <button
                  type="button"
                  id="btn-logbook-subscriptions-view"
                  onClick={() => setLogbookViewMode('subscriptions')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    logbookViewMode === 'subscriptions'
                      ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Monthly vs Yearly</span>
                </button>
              </div>
            </div>

            {logbookViewMode === 'traffic' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => toggleTrafficSeries('members')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                        visibleTrafficSeries.members
                          ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300'
                          : 'bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 text-slate-400 line-through opacity-70'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#2563eb]" />
                      <span>Members</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleTrafficSeries('walkIns')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                        visibleTrafficSeries.walkIns
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 text-slate-400 line-through opacity-70'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#10b981]" />
                      <span>Walk-Ins</span>
                    </button>
                    <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => setTrafficChartType('bar')}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          trafficChartType === 'bar'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <BarChart2 className="w-3 h-3" />
                        <span>Bars</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrafficChartType('area')}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          trafficChartType === 'area'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Activity className="w-3 h-3" />
                        <span>Curve</span>
                      </button>
                    </div>
                  </div>
                  {hasTrafficData && (
                    <div className="bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 px-3 py-1 rounded-xl text-xs font-bold text-[#123c73] dark:text-blue-300 flex items-center gap-1.5 self-start sm:self-auto">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {String(metrics.peakHourLabel || '').replace(/^Peak(\s+(Day|Hour))?:\s*/i, 'Peak: ')}
                      </span>
                    </div>
                  )}
                </div>

                {!hasTrafficData ? (
                  <EmptyChartPlaceholder
                    title="No Foot Traffic Recorded"
                    description={`No member or guest check-ins recorded for ${rangeLabel.toLowerCase()}. Turnstile or counter logs will plot peak hours here.`}
                    className="h-60 sm:h-75"
                  />
                ) : (
                  <div className="h-60 sm:h-75 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {trafficChartType === 'bar' ? (
                        <BarChart
                          data={attendanceHourly}
                          margin={{ top: 10, right: 10, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke="#94a3b8"
                            strokeOpacity={0.18}
                          />
                          <XAxis
                            dataKey="hour"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            tickFormatter={(val) => String(val).replace(':00', '')}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            width={38}
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            allowDecimals={false}
                            domain={[0, 'auto']}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                            content={({ active, payload, label }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload as AttendanceHourData;
                              const rows = [];
                              if (visibleTrafficSeries.members) {
                                rows.push({
                                  label: 'Registered Members',
                                  value: `${pt.members || 0} visits`,
                                  color: THEME_BLUE,
                                });
                              }
                              if (visibleTrafficSeries.walkIns) {
                                rows.push({
                                  label: 'Walk-In Guests',
                                  value: `${pt.walkIns || 0} visits`,
                                  color: THEME_GREEN,
                                });
                              }
                              const total =
                                (visibleTrafficSeries.members ? pt.members || 0 : 0) +
                                (visibleTrafficSeries.walkIns ? pt.walkIns || 0 : 0);
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={`${label}${pt.hour === peakTrafficHourKey ? ' • Peak' : ''}`}
                                  rows={rows}
                                  footerLabel={rows.length > 1 ? 'Total Check-ins' : undefined}
                                  footerValue={rows.length > 1 ? `${total}` : undefined}
                                />
                              );
                            }}
                          />
                          {visibleTrafficSeries.members && (
                            <Bar
                              dataKey="members"
                              stackId="a"
                              name="members"
                              maxBarSize={32}
                              radius={visibleTrafficSeries.walkIns ? [0, 0, 0, 0] : [5, 5, 0, 0]}
                              isAnimationActive={animateCharts}
                              animationDuration={300}
                            >
                              {attendanceHourly.map((h, i) => (
                                <Cell
                                  key={`m-bar-${i}`}
                                  fill={h.hour === peakTrafficHourKey ? THEME_BLUE_PEAK : THEME_BLUE}
                                  fillOpacity={h.hour === peakTrafficHourKey ? 1 : 0.78}
                                />
                              ))}
                            </Bar>
                          )}
                          {visibleTrafficSeries.walkIns && (
                            <Bar
                              dataKey="walkIns"
                              stackId="a"
                              radius={[5, 5, 0, 0]}
                              name="walkIns"
                              maxBarSize={32}
                              isAnimationActive={animateCharts}
                              animationDuration={300}
                            >
                              {attendanceHourly.map((h, i) => (
                                <Cell
                                  key={`w-bar-${i}`}
                                  fill={h.hour === peakTrafficHourKey ? '#059669' : THEME_GREEN}
                                  fillOpacity={h.hour === peakTrafficHourKey ? 1 : 0.8}
                                />
                              ))}
                            </Bar>
                          )}
                        </BarChart>
                      ) : (
                        <AreaChart
                          data={attendanceHourly}
                          margin={{ top: 10, right: 10, left: -18, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="trafficMembersGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={THEME_BLUE} stopOpacity={0.35} />
                              <stop offset="95%" stopColor={THEME_BLUE} stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="trafficWalkInGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={THEME_GREEN} stopOpacity={0.35} />
                              <stop offset="95%" stopColor={THEME_GREEN} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke="#94a3b8"
                            strokeOpacity={0.18}
                          />
                          <XAxis
                            dataKey="hour"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            tickFormatter={(val) => String(val).replace(':00', '')}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            width={38}
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            allowDecimals={false}
                            domain={[0, 'auto']}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            content={({ active, payload, label }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload as AttendanceHourData;
                              const rows = [];
                              if (visibleTrafficSeries.members) {
                                rows.push({
                                  label: 'Registered Members',
                                  value: `${pt.members || 0} visits`,
                                  color: THEME_BLUE,
                                });
                              }
                              if (visibleTrafficSeries.walkIns) {
                                rows.push({
                                  label: 'Walk-In Guests',
                                  value: `${pt.walkIns || 0} visits`,
                                  color: THEME_GREEN,
                                });
                              }
                              const total =
                                (visibleTrafficSeries.members ? pt.members || 0 : 0) +
                                (visibleTrafficSeries.walkIns ? pt.walkIns || 0 : 0);
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={String(label || '')}
                                  rows={rows}
                                  footerLabel={rows.length > 1 ? 'Total Check-ins' : undefined}
                                  footerValue={rows.length > 1 ? `${total}` : undefined}
                                />
                              );
                            }}
                          />
                          {visibleTrafficSeries.members && (
                            <Area
                              type="monotone"
                              dataKey="members"
                              stroke={THEME_BLUE}
                              strokeWidth={2.5}
                              fill="url(#trafficMembersGrad)"
                              isAnimationActive={animateCharts}
                              animationDuration={320}
                            />
                          )}
                          {visibleTrafficSeries.walkIns && (
                            <Area
                              type="monotone"
                              dataKey="walkIns"
                              stroke={THEME_GREEN}
                              strokeWidth={2.5}
                              fill="url(#trafficWalkInGrad)"
                              isAnimationActive={animateCharts}
                              animationDuration={320}
                            />
                          )}
                        </AreaChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}

            {logbookViewMode === 'subscriptions' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        New Subscriptions
                      </span>
                      <Users className="w-4 h-4 text-[#123c73] dark:text-blue-400" />
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white font-heading">
                        {subscriptionBreakdown?.totalSubscribers || 0}
                      </div>
                      <div className="text-[11px] font-bold text-[#123c73] dark:text-blue-400 mt-0.5">
                        {formatPHP(subscriptionBreakdown?.totalRevenue || 0)}{' '}
                        gross
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2">
                      Total plan signups in {rangeLabel}
                    </p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
                        Monthly Plan
                      </span>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 text-[#123c73] dark:bg-blue-950 dark:text-blue-300">
                        {subscriptionBreakdown?.monthlyPercentage || 0}% share
                      </span>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl sm:text-3xl font-black text-[#123c73] dark:text-blue-400 font-heading">
                        {subscriptionBreakdown?.monthlyCount || 0}
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                        {formatPHP(subscriptionBreakdown?.monthlyRevenue || 0)}{' '}
                        revenue
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2">
                      {subscriptionBreakdown?.activeMonthlyCount || 0} active
                      contracts
                    </p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                        Yearly Plan
                      </span>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                        {subscriptionBreakdown?.yearlyPercentage || 0}% share
                      </span>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 font-heading">
                        {subscriptionBreakdown?.yearlyCount || 0}
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                        {formatPHP(subscriptionBreakdown?.yearlyRevenue || 0)}{' '}
                        revenue
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2">
                      {subscriptionBreakdown?.activeYearlyCount || 0} active
                      contracts
                    </p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-[#1e232d]/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider">
                        Active Contracts
                      </span>
                      <Calendar className="w-4 h-4 text-sky-500" />
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl sm:text-3xl font-black text-sky-600 dark:text-sky-400 font-heading">
                        {subscriptionBreakdown?.activeTotalCount ||
                          metrics.activeMembersCount ||
                          0}
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                        Active paying member pool
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2">
                      Includes ongoing valid memberships
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase font-heading">
                      Subscription Volume & Plan Ratio ({rangeLabel})
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Visual distribution of monthly renewals and annual
                      subscriptions.
                    </p>
                  </div>

                  {hasSubscriptionData && (
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shrink-0 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setSubscriptionChartView('timeline')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          subscriptionChartView === 'timeline'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <BarChart2 className="w-3.5 h-3.5" />
                        <span>Timeline Bar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubscriptionChartView('distribution')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          subscriptionChartView === 'distribution'
                            ? 'bg-white dark:bg-[#161920] text-[#123c73] dark:text-blue-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <PieChartIcon className="w-3.5 h-3.5" />
                        <span>Donut Ratio</span>
                      </button>
                    </div>
                  )}
                </div>

                {!hasSubscriptionData ? (
                  <EmptyChartPlaceholder
                    title="No Subscription Data"
                    description={`No monthly or yearly membership acquisitions were recorded for ${rangeLabel.toLowerCase()}.`}
                    className="h-65 sm:h-75"
                  />
                ) : subscriptionChartView === 'timeline' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-end gap-4 text-xs font-bold">
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-xs bg-[#2563eb]" />
                        <span className="text-slate-600 dark:text-slate-300 text-[11px]">
                          Monthly Subscriptions
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-xs bg-[#10b981]" />
                        <span className="text-slate-600 dark:text-slate-300 text-[11px]">
                          Yearly Subscriptions
                        </span>
                      </div>
                    </div>

                    <div className="h-65 sm:h-75 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={subscriptionBreakdown?.timeline || []}
                          margin={{ top: 10, right: 10, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke="#94a3b8"
                            strokeOpacity={0.18}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            width={35}
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            allowDecimals={false}
                            domain={[0, 'auto']}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                            content={({ active, payload, label }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload;
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={String(label || '')}
                                  rows={[
                                    {
                                      label: 'Monthly Plan',
                                      value: `${pt.monthly || 0} signups`,
                                      sub: formatPHP(pt.monthlyRevenue || 0),
                                      color: THEME_BLUE,
                                    },
                                    {
                                      label: 'Yearly Plan',
                                      value: `${pt.yearly || 0} signups`,
                                      sub: formatPHP(pt.yearlyRevenue || 0),
                                      color: THEME_GREEN,
                                    },
                                  ]}
                                  footerLabel="Total"
                                  footerValue={formatPHP((pt.monthlyRevenue || 0) + (pt.yearlyRevenue || 0))}
                                />
                              );
                            }}
                          />
                          <Bar
                            dataKey="monthly"
                            fill={THEME_BLUE}
                            radius={[5, 5, 0, 0]}
                            maxBarSize={28}
                            name="monthly"
                            isAnimationActive={animateCharts}
                            animationDuration={300}
                          />
                          <Bar
                            dataKey="yearly"
                            fill={THEME_GREEN}
                            radius={[5, 5, 0, 0]}
                            maxBarSize={28}
                            name="yearly"
                            isAnimationActive={animateCharts}
                            animationDuration={300}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                    <div className="relative h-65 sm:h-70 w-full flex items-center justify-center">
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          {activeSubSlice ? activeSubSlice.shortName : 'Total Plans'}
                        </span>
                        <span className="text-2xl font-black font-heading tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
                          {formatNumber(
                            activeSubSlice
                              ? activeSubSlice.value
                              : subscriptionBreakdown?.totalSubscribers || 0
                          )}
                        </span>
                        <span className="text-[11px] font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                          {activeSubSlice
                            ? `${activeSubSlice.percentage}% • ${formatPHP(activeSubSlice.revenue)}`
                            : formatPHP(subscriptionBreakdown?.totalRevenue || 0)}
                        </span>
                      </div>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={subscriptionDonutData}
                            cx="50%"
                            cy="50%"
                            innerRadius={66}
                            outerRadius={102}
                            paddingAngle={4}
                            cornerRadius={6}
                            dataKey="value"
                            nameKey="name"
                            isAnimationActive={animateCharts}
                            animationDuration={320}
                            onMouseEnter={(_, idx) => setActiveSubSliceIndex(idx)}
                            onMouseLeave={() => setActiveSubSliceIndex(null)}
                          >
                            {subscriptionDonutData.map((entry, idx) => (
                              <Cell
                                key={`sub-cell-${idx}`}
                                fill={entry.color}
                                stroke="none"
                                fillOpacity={
                                  activeSubSliceIndex !== null && activeSubSliceIndex !== idx
                                    ? 0.35
                                    : 1
                                }
                                className="cursor-pointer transition-opacity duration-200"
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const pt = payload[0].payload;
                              return (
                                <ModernChartTooltip
                                  active={active}
                                  label={pt.name}
                                  rows={[
                                    {
                                      label: 'Signups',
                                      value: `${formatNumber(pt.value)} (${pt.percentage}%)`,
                                      color: pt.color,
                                    },
                                    {
                                      label: 'Revenue',
                                      value: formatPHP(pt.revenue || 0),
                                      color: '#38bdf8',
                                    },
                                  ]}
                                />
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="space-y-3">
                      {/* Horizontal Ratio Bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="text-blue-600 dark:text-blue-400">
                            Monthly {subscriptionBreakdown?.monthlyPercentage || 0}%
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Yearly {subscriptionBreakdown?.yearlyPercentage || 0}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden flex gap-0.5">
                          <div
                            className="h-full bg-[#2563eb] transition-all duration-500"
                            style={{ width: `${subscriptionBreakdown?.monthlyPercentage || 0}%` }}
                          />
                          <div
                            className="h-full bg-[#10b981] transition-all duration-500"
                            style={{ width: `${subscriptionBreakdown?.yearlyPercentage || 0}%` }}
                          />
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-[#1e232d]/40 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-3.5 h-3.5 rounded-full bg-[#2563eb] shrink-0" />
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              Monthly Memberships
                            </div>
                            <div className="text-[10px] text-slate-500">
                              Standard flexible monthly access
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-black text-slate-900 dark:text-white font-heading tabular-nums">
                            {subscriptionBreakdown?.monthlyPercentage || 0}%
                          </div>
                          <div className="text-[10px] text-slate-500 font-medium tabular-nums">
                            {subscriptionBreakdown?.monthlyCount || 0} signups
                          </div>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-[#1e232d]/40 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-3.5 h-3.5 rounded-full bg-[#10b981] shrink-0" />
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              Yearly Memberships
                            </div>
                            <div className="text-[10px] text-slate-500">
                              High-retention 365-day pass
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-heading tabular-nums">
                            {subscriptionBreakdown?.yearlyPercentage || 0}%
                          </div>
                          <div className="text-[10px] text-slate-500 font-medium tabular-nums">
                            {subscriptionBreakdown?.yearlyCount || 0} signups
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* =========================================================
            TAB 4: LIVE CASH MANAGEMENT (EXACT REPLICA OF CASH PAGE)
            ========================================================= */}
        {activeTab === 'cash' && (
          <div className="space-y-6">
            {/* Header: EXACT banner style as Live Cash Management */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase font-heading tracking-tight">
                    CASH FLOW & SESSION STATUS
                  </h3>
                  <span
                    className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full flex items-center gap-1.5 ${
                      isSessionOpen
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSessionOpen
                          ? 'bg-emerald-500 animate-pulse'
                          : 'bg-rose-500'
                      }`}
                    />
                    {isSessionOpen ? 'DRAWER OPEN' : 'SESSION CLOSED'}
                  </span>
                </div>

                {isSessionOpen && activeSession ? (
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 break-words leading-relaxed">
                    Session{' '}
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {activeSession.session_number}
                    </span>{' '}
                    • Opened by <span className="font-semibold text-slate-700 dark:text-slate-300 break-all">{activeSession.opened_by_name}</span> at{' '}
                    {format(new Date(activeSession.opened_at), 'h:mm a')}
                  </p>
                ) : (
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    No cash session currently active. Money transactions require
                    an open session.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => navigate('/cash-management')}
                className="bg-(--color-primary) hover:bg-(--color-primary-hover) text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer self-start sm:self-auto"
              >
                <span>Go to Cash Management</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 5-Card Metrics: EXACT same cards as Live Cash Management */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3.5 font-body">
              {/* 1. PHYSICAL DRAWER CASH (Hero) */}
              <div className="col-span-2 sm:col-span-2 lg:col-span-1 p-3.5 sm:p-4 rounded-2xl bg-(--color-primary) text-white shadow-xs flex flex-col justify-between min-h-[105px]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-white/80">
                    Physical Drawer Cash
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                    <Wallet className="w-3.5 h-3.5 text-white" />
                  </div>
                </div>
                <div className="mt-2">
                  <div className="text-2xl sm:text-3xl font-heading font-black tracking-tight tabular-nums break-words">
                    ₱
                    {(
                      currentDrawerCash ??
                      cashMetrics.expectedDrawerCash ??
                      0
                    ).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <p className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
                      IN REGISTER NOW
                    </p>
                  </div>
                </div>
              </div>

              {/* 2. OPENING FLOAT */}
              <div className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between min-h-[105px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                    Opening Float
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                    <Banknote className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                  </div>
                </div>
                <div className="mt-2">
                  <div className="text-base sm:text-xl font-heading font-black text-slate-900 dark:text-white tabular-nums break-words">
                    ₱
                    {cashMetrics.openingFloat.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium leading-tight mt-0.5">
                    Starting float
                  </p>
                </div>
              </div>

              {/* 3. COLLECTIONS */}
              <div className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between min-h-[105px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                    Collections
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                    <Coins className="w-3.5 h-3.5 text-emerald-500" />
                  </div>
                </div>
                <div className="mt-2">
                  <div className="text-base sm:text-xl font-heading font-black text-emerald-600 dark:text-emerald-400 tabular-nums break-words">
                    ₱
                    {(
                      cashMetrics.cashSales + cashMetrics.cashLogbook
                    ).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium leading-tight mt-0.5">
                    POS & Logbook Cash
                  </p>
                </div>
              </div>

              {/* 4. MANUAL IN / OUT */}
              <div className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between min-h-[105px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                    Manual In / Out
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <div className="w-5 h-5 rounded bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                      <ArrowDownRight className="w-3 h-3" />
                    </div>
                    <div className="w-5 h-5 rounded bg-rose-500/10 flex items-center justify-center text-rose-500">
                      <ArrowUpRight className="w-3 h-3" />
                    </div>
                  </div>
                </div>
                <div className="mt-2">
                  <div className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 tabular-nums">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +₱{Math.round(cashMetrics.cashInTotal)}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">
                      /
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      -₱{Math.round(cashMetrics.cashOutTotal)}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium leading-tight mt-0.5 tabular-nums">
                    Net:{' '}
                    {cashMetrics.cashInTotal - cashMetrics.cashOutTotal >= 0
                      ? '+'
                      : '-'}
                    ₱
                    {Math.abs(
                      cashMetrics.cashInTotal - cashMetrics.cashOutTotal
                    ).toFixed(2)}
                  </p>
                </div>
              </div>

              {/* 5. DIGITAL NON-DRAWER */}
              <div className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between min-h-[105px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                    Digital Non-Drawer
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                    <Smartphone className="w-3.5 h-3.5 text-blue-500" />
                  </div>
                </div>
                <div className="mt-2">
                  <div className="text-base sm:text-xl font-heading font-black text-blue-600 dark:text-blue-400 tabular-nums break-words">
                    ₱
                    {cashMetrics.totalDigitalCollections.toLocaleString(
                      'en-US',
                      {
                        minimumFractionDigits: 2,
                      }
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium leading-tight mt-0.5">
                    GCash / Maya
                  </p>
                </div>
              </div>
            </div>

            {/* SESSION ACTIVITY LEDGER: EXACT replica of Cash page ledger style */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs sm:text-sm font-heading font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    SESSION ACTIVITY LEDGER
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Real-time log of physical cash inflows, outflows, and
                    digital collections.
                  </p>
                </div>

                <button
                  onClick={() => navigate('/cash-management')}
                  className="text-xs font-bold text-[#123c73] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>View All Movements</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>

              <div className="bg-white dark:bg-[#16181a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                {cashTransactions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No activity records found in this session yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-neutral-900/60 text-slate-500 dark:text-slate-400 uppercase font-black tracking-wider text-[10px] border-b border-slate-200 dark:border-white/5">
                        <tr>
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Activity Description</th>
                          <th className="py-3 px-4">Staff / Source</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {cashTransactions.slice(0, 8).map((tx) => {
                          const isOutflow = tx.type === 'cash_out';
                          return (
                            <tr
                              key={tx.id}
                              className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]"
                            >
                              <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {format(new Date(tx.created_at), 'h:mm a')}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                                    tx.source === 'pos'
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                      : tx.source === 'logbook' ||
                                          tx.source === 'receipt'
                                        ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                        : isOutflow
                                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                          : tx.type === 'digital_in'
                                            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {tx.source === 'pos' && (
                                    <ShoppingBag className="w-3 h-3" />
                                  )}
                                  {(tx.source === 'logbook' ||
                                    tx.source === 'receipt') && (
                                    <Users className="w-3 h-3" />
                                  )}
                                  {tx.source === 'manual' &&
                                    tx.type === 'cash_in' && (
                                      <ArrowDownRight className="w-3 h-3" />
                                    )}
                                  {tx.source === 'manual' &&
                                    tx.type === 'cash_out' && (
                                      <ArrowUpRight className="w-3 h-3" />
                                    )}
                                  {tx.source === 'manual' &&
                                    tx.type === 'digital_in' && (
                                      <Smartphone className="w-3 h-3" />
                                    )}
                                  {tx.displayType}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                                <span className="font-bold block">
                                  {tx.reason}
                                </span>
                                {tx.reference_number && (
                                  <span className="text-[10px] font-mono text-blue-500 font-normal">
                                    Ref: {tx.reference_number}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                <div className="flex items-center gap-1">
                                  <User className="w-3 h-3 text-slate-400" />
                                  <span>{tx.performed_by_name}</span>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <span
                                  className={`font-mono font-bold text-sm ${
                                    isOutflow
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : tx.type === 'digital_in'
                                        ? 'text-blue-600 dark:text-blue-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {isOutflow ? '-' : '+'}₱
                                  {Number(tx.amount).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 5: EXPORTABLE REPORTS & OPERATIONS EXPORT HUB
            ========================================================= */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white uppercase font-heading flex items-center gap-2">
                  Official Reports & Compliance Export Hub
                  <span className="text-[10px] bg-blue-100 text-[#123c73] dark:bg-blue-900/60 dark:text-blue-300 px-2 py-0.5 rounded-full font-extrabold">
                    6 Formats Ready
                  </span>
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Generate BIR VAT/tax journals, cash balancing logs, retail sales registers, attendance logs, and membership contract exports.
                </p>
              </div>

              <button
                id="btn-open-export-hub"
                onClick={() => {
                  setSelectedReportType('cash');
                  setIsExportModalOpen(true);
                }}
                className="bg-(--color-primary) hover:bg-(--color-primary-hover) text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Open Full Export Center</span>
              </button>
            </div>

            {/* Quick Report Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4">
              {/* 1. CASH SESSIONS REPORT */}
              <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161920] hover:border-amber-500 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950 px-2 py-0.5 rounded">
                      Cash Management
                    </span>
                    <Wallet className="w-4 h-4 text-slate-400" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Cash Sessions & Reconciliations
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Daily opening floats, actual counted cash, and variance
                    shortages or overages.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedReportType('cash');
                    setIsExportModalOpen(true);
                  }}
                  className="mt-4 w-full py-2 bg-slate-100 dark:bg-[#1e232d] hover:bg-amber-600 hover:text-white text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Generate Cash Audit</span>
                </button>
              </div>

              {/* 2. SALES REPORT */}
              <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161920] hover:border-[#123c73] dark:hover:border-blue-500 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded">
                      Inventory Sales
                    </span>
                    <ShoppingBag className="w-4 h-4 text-slate-400" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Product Movement & Retail Log
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Itemized sales receipts, quantity sold, and stock movements.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedReportType('sales');
                    setIsExportModalOpen(true);
                  }}
                  className="mt-4 w-full py-2 bg-slate-100 dark:bg-[#1e232d] hover:bg-(--color-primary) hover:text-white text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Generate Sales Log</span>
                </button>
              </div>

              {/* 3. LOGBOOK REPORT */}
              <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161920] hover:border-[#123c73] dark:hover:border-blue-500 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase font-bold text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950 px-2 py-0.5 rounded">
                      Logbook Registry
                    </span>
                    <Clock className="w-4 h-4 text-slate-400" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Attendance & Member Access
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Daily check-in logs, walk-in admission fees, and front desk
                    passes.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedReportType('attendance');
                    setIsExportModalOpen(true);
                  }}
                  className="mt-4 w-full py-2 bg-slate-100 dark:bg-[#1e232d] hover:bg-(--color-primary) hover:text-white text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Generate Access Log</span>
                </button>
              </div>

              {/* 4. MEMBERSHIP SUBSCRIPTIONS REPORT */}
              <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161920] hover:border-[#123c73] dark:hover:border-blue-500 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950 px-2 py-0.5 rounded">
                      Memberships
                    </span>
                    <FileText className="w-4 h-4 text-slate-400" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Membership Contracts & Plans
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Active subscriptions, renewals, plan rates, and payment
                    references.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedReportType('subscriptions');
                    setIsExportModalOpen(true);
                  }}
                  className="mt-4 w-full py-2 bg-slate-100 dark:bg-[#1e232d] hover:bg-(--color-primary) hover:text-white text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Generate Contracts</span>
                </button>
              </div>

              {/* 5. BIR TAX & VAT REPORT */}
              <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161920] hover:border-emerald-500 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase font-bold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded">
                      BIR & VAT
                    </span>
                    <Landmark className="w-4 h-4 text-slate-400" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    BIR Tax & VAT Sales Journal
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    VATable net sales, 12% Output VAT or 3% Non-VAT summary for Sales, Logbook, or Both.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedReportType('bir');
                    setIsExportModalOpen(true);
                  }}
                  className="mt-4 w-full py-2 bg-slate-100 dark:bg-[#1e232d] hover:bg-emerald-600 hover:text-white text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Generate BIR Tax</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Reports Export Modal */}
      <ReportsExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        initialType={selectedReportType}
        topProducts={topProducts}
        revenueTimeline={revenueTimeline}
      />
    </div>
  );
};

export const RevenueAnalyticsTab = React.memo(RevenueAnalyticsTabBase);
