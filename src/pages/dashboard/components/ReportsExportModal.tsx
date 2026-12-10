// src/pages/dashboard/components/ReportsExportModal.tsx
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  format,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subMonths,
  startOfYear,
  endOfYear,
} from 'date-fns';
import {
  FileSpreadsheet,
  FileText,
  Loader2,
  CheckCircle,
  Calendar,
  Award,
  TrendingUp,
  Wallet,
  X,
  ChevronDown,
  ChevronUp,
  Banknote,
  Coins,
  Landmark,
} from 'lucide-react';
import { downloadExportFile } from '../../../utils/fileDownloader';
import { toast } from 'react-toastify';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { supabase } from '../../../lib/supabase/client';
import { logAudit } from '../../../lib/supabase/audit';
import { getEffectiveRates } from '../../../lib/ratesService';
import type {
  TopProductMetric,
  RevenueTimelinePoint,
} from '../types';
import { formatPHP } from '../dashboardService';
import { sanitizeCsvCell } from '../../../lib/securityUtils';

// Helper to format payment method and GCash reference
const formatPaymentWithRef = (
  paymentMethod: string | null | undefined,
  refNo: string | null | undefined
): string => {
  const cleanRef = refNo ? String(refNo).trim() : '';
  const method = (paymentMethod || '').trim();
  const isGcash =
    method.toLowerCase().includes('gcash') ||
    Boolean(cleanRef && /^\d{10,15}$/.test(cleanRef));
  if (cleanRef) {
    return `GCash (Ref: ${cleanRef})`;
  }
  if (isGcash) {
    return 'GCash';
  }
  return method || 'Cash';
};

// Helper to format denomination counts into a clean readable string
const formatDenominations = (breakdown: any): string => {
  if (!breakdown) return '-';
  let data = breakdown;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return String(data).trim() || '-';
    }
  }
  if (!data || typeof data !== 'object') return '-';

  if (Array.isArray(data)) {
    const parts = data
      .map((item: any) => {
        const denom = item.denomination ?? item.denom ?? item.value ?? item.bill;
        const count = item.count ?? item.qty ?? item.quantity;
        if (denom !== undefined && count !== undefined && Number(count) > 0) {
          return `₱${denom}x${count}`;
        }
        return null;
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '-';
  }

  const entries = Object.entries(data)
    .map(([key, val]) => {
      const numericKey = parseFloat(key.replace(/[^0-9.]/g, ''));
      const count = Number(val);
      return {
        key,
        denom: isNaN(numericKey) ? key : numericKey,
        count: isNaN(count) ? 0 : count,
      };
    })
    .filter((e) => e.count > 0)
    .sort((a, b) =>
      typeof b.denom === 'number' && typeof a.denom === 'number'
        ? b.denom - a.denom
        : 0
    );

  if (entries.length === 0) return '-';

  return entries.map((e) => `₱${e.denom}x${e.count}`).join(', ');
};

// Extract closing or opening denomination breakdown from session record
const getSessionDenominations = (s: any): string => {
  const closing =
    s.closing_breakdown ??
    s.closing_denominations ??
    s.counted_breakdown ??
    s.denominations_breakdown ??
    s.denominations ??
    s.cash_breakdown;
  if (closing) {
    const formatted = formatDenominations(closing);
    if (formatted !== '-') return formatted;
  }
  const opening =
    s.opening_breakdown ??
    s.opening_denominations ??
    s.float_breakdown;
  if (opening) {
    const formatted = formatDenominations(opening);
    if (formatted !== '-') return `Float: ${formatted}`;
  }
  return '-';
};

interface DenomItem {
  label: string;
  count: number;
  subtotal: number;
  isCoin: boolean;
}

const parseDenominationItems = (breakdown: any): DenomItem[] => {
  if (!breakdown) return [];
  let data = breakdown;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }
  if (!data || typeof data !== 'object') return [];

  const items: DenomItem[] = [];

  if (Array.isArray(data)) {
    data.forEach((it: any) => {
      const denom = Number(it.denomination ?? it.denom ?? it.value ?? it.bill);
      const count = Number((it.count ?? it.qty ?? it.quantity) || 0);
      if (!isNaN(denom) && count > 0) {
        items.push({
          label: `₱${denom.toLocaleString('en-US')}`,
          count,
          subtotal: denom * count,
          isCoin: denom < 20 || Boolean(it.isCoin),
        });
      }
    });
  } else {
    Object.entries(data).forEach(([key, val]) => {
      const numericVal = parseFloat(key.replace(/[^0-9.]/g, ''));
      const count = Number(val || 0);
      if (!isNaN(numericVal) && count > 0) {
        items.push({
          label: `₱${numericVal.toLocaleString('en-US')}`,
          count,
          subtotal: numericVal * count,
          isCoin: numericVal < 20 || key.toLowerCase().includes('coin'),
        });
      }
    });
  }

  return items.sort((a, b) => {
    const numA = parseFloat(a.label.replace(/[^0-9.]/g, ''));
    const numB = parseFloat(b.label.replace(/[^0-9.]/g, ''));
    return numB - numA;
  });
};

export type ReportCategoryType =
  | 'cash'
  | 'sales'
  | 'attendance'
  | 'subscriptions'
  | 'combined'
  | 'bir'
  | 'inventory';

export type BirSourceFilter = 'both' | 'sales' | 'logbook';

interface BirTaxRow {
  id: string;
  timestamp: string;
  orNumber: string;
  stream: 'POS Sales' | 'Logbook Walk-In' | 'Membership Plan' | 'ID Card Fee';
  description: string;
  customer: string;
  paymentMethod: string;
  status: 'Valid' | 'Voided';
  grossAmount: number;
  vatableSales: number;
  outputVat: number;
  vatExemptSales: number;
}

interface ReportsExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialType?: ReportCategoryType;
  topProducts?: TopProductMetric[];
  revenueTimeline?: RevenueTimelinePoint[];
}

interface ReportCategoryMeta {
  id: ReportCategoryType;
  title: string;
  shortLabel: string;
  badge: string;
  description: string;
  legalPurpose: string;
  explanation: {
    what: string;
    when: string;
    includes: string;
  };
  columns: string[];
  filePrefix: string;
  icon: React.ElementType;
}

export const ReportsExportModal: React.FC<ReportsExportModalProps> = ({
  isOpen,
  onClose,
  initialType = 'cash',
  topProducts: _topProducts = [],
  revenueTimeline: _revenueTimeline = [],
}) => {
  const normalizedInitial = (
    initialType === 'inventory' ? 'sales' : initialType
  ) as ReportCategoryType;
  const [reportType, setReportType] =
    useState<ReportCategoryType>(normalizedInitial);
  const [startDate, setStartDate] = useState(
    format(startOfMonth(new Date()), 'yyyy-MM-dd')
  );
  const [endDate, setEndDate] = useState(
    format(endOfMonth(new Date()), 'yyyy-MM-dd')
  );
  const [isExporting, setIsExporting] = useState(false);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  // BIR Tax & VAT Filters and Live Business Tax Config
  const [birSourceFilter, setBirSourceFilter] = useState<BirSourceFilter>('both');
  const [birTaxMode, setBirTaxMode] = useState<'vat' | 'non_vat'>('vat');
  const [birTin, setBirTin] = useState<string>(() => {
    try {
      return localStorage.getItem('palomar_bir_tin') || '000-000-000-000';
    } catch {
      return '000-000-000-000';
    }
  });
  const [birConfig, setBirConfig] = useState<{
    ratesVatEnabled: boolean;
    vatPercentage: number;
    gymName: string;
    gymAddress: string;
  }>({
    ratesVatEnabled: true,
    vatPercentage: 12,
    gymName: 'WOLF PALOMAR FITNESS GYM',
    gymAddress: 'Registered Fitness Facility',
  });

  // Live category datasets loaded from Supabase
  const [liveSalesData, setLiveSalesData] = useState<any[]>([]);
  const [liveAttendanceData, setLiveAttendanceData] = useState<any[]>([]);
  const [liveSubsData, setLiveSubsData] = useState<any[]>([]);
  const [liveCombinedData, setLiveCombinedData] = useState<any[]>([]);
  const [liveCashData, setLiveCashData] = useState<any[]>([]);
  const [liveBirData, setLiveBirData] = useState<BirTaxRow[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem('palomar_bir_tin', birTin);
    } catch {}
  }, [birTin]);

  // Sync initialType whenever the modal opens or selected type changes
  useEffect(() => {
    if (isOpen && initialType) {
      const norm = (
        initialType === 'inventory' ? 'sales' : initialType
      ) as ReportCategoryType;
      setReportType(norm);
    }
  }, [isOpen, initialType]);

  const reportCategories: ReportCategoryMeta[] = useMemo(
    () => [
      {
        id: 'cash',
        title: 'Cash Drawer Sessions & End-of-Day Balancing',
        shortLabel: 'Cash Sessions',
        badge: 'Cash Register Audit',
        description:
          'Official front-desk cashier reconciliation register capturing shift opening floats, actual counted drawer cash, expected closing totals, and variance discrepancy shortages or overages.',
        legalPurpose:
          'End-of-day register balancing, internal cash audit inspection, and shift handover compliance.',
        explanation: {
          what: 'Cash drawer shift ledger tracking opening floats, daily physical collections, payouts, and register balances.',
          when: 'Use at the end of each shift or business day to verify cashier balancing and investigate cash variances.',
          includes: 'Session numbers, cashier names, opening float, actual counted cash, overage/shortage discrepancies, and closure timestamps.',
        },
        columns: [
          'Session #',
          'Opened At',
          'Closed At',
          'Opened By',
          'Closed By',
          'Opening Float (₱)',
          'Expected Cash (₱)',
          'Counted Cash (₱)',
          'Discrepancy (₱)',
          'Denomination Breakdown',
        ],
        filePrefix: 'Cash_Drawer_Reconciliations',
        icon: Wallet,
      },
      {
        id: 'sales',
        title: 'Product Inventory & POS Sales Register',
        shortLabel: 'POS & Inventory',
        badge: 'Stock Velocity & POS',
        description:
          'Itemized retail sales ledger capturing unit prices, barcode identities, quantity velocities, gross sales per item, and current shelf stock levels.',
        legalPurpose:
          'Point-of-sale inventory audit, shrinkage monitoring, merchandise margin analysis, and reorder planning.',
        explanation: {
          what: 'Itemized retail product sales and shelf inventory velocity log.',
          when: 'Use for restocking orders, best-selling product analysis, and retail inventory audits.',
          includes: 'Barcode IDs, product names, unit selling prices, total units sold, gross retail revenue, and remaining shelf stock.',
        },
        columns: [
          'Barcode ID',
          'Product Name',
          'Unit Price (₱)',
          'Units Sold',
          'Gross Sales (₱)',
          'Stock Remaining',
        ],
        filePrefix: 'Product_Sales_Inventory',
        icon: FileSpreadsheet,
      },
      {
        id: 'attendance',
        title: 'Gym Attendance & Facility Pass Log',
        shortLabel: 'Attendance Passes',
        badge: 'Logbook & Foot Traffic',
        description:
          'Comprehensive check-in logbook aggregating member and walk-in visits into a unified customer pass summary with visit counts and total fees.',
        legalPurpose:
          'Facility utilization verification, front-desk collection reconciliation, and physical safety occupancy tracking.',
        explanation: {
          what: 'Daily gym check-in logbook recording member visits, walk-in day passes, and entrance fees.',
          when: 'Use to monitor gym foot traffic, popular workout hours, and entrance fee collections.',
          includes: 'Customer names, pass types (Walk-in, Student, Member), total visits, entry fees collected, check-in timestamps, and payment channels.',
        },
        columns: [
          'Customer Name',
          'Access Category',
          'Total Visits (Qty)',
          'Total Fees Paid (₱)',
          'Latest Check-In',
          'Payment Method',
        ],
        filePrefix: 'Gym_Attendance_Log',
        icon: Calendar,
      },
      {
        id: 'subscriptions',
        title: 'Membership Subscriptions & Contracts',
        shortLabel: 'Memberships',
        badge: 'Contract & Membership',
        description:
          'Gym membership contracts, subscription intakes, recurring renewal revenue, plan packages, and active client terms.',
        legalPurpose:
          'Membership recurring revenue reporting, contract expiration audit, and customer account validation.',
        explanation: {
          what: 'Membership contract ledger capturing monthly/yearly plans, new signups, and renewals.',
          when: 'Use to audit active gym memberships, forecast recurring monthly revenue, and verify subscription fees.',
          includes: 'Contract/Receipt IDs, member names, plan types (Monthly, Yearly), contract fees, start and expiration dates, and payment modes.',
        },
        columns: [
          'Contract ID',
          'Member Name',
          'Plan Name',
          'Contract Price (₱)',
          'Start Date',
          'End Date',
          'Payment Method',
        ],
        filePrefix: 'Membership_Contracts',
        icon: Award,
      },
      {
        id: 'combined',
        title: 'Consolidated Operations & Financial Summary',
        shortLabel: 'Combined Financial',
        badge: 'Executive Summary',
        description:
          'Unified financial timeline combining retail point-of-sale proceeds, logbook day passes, and membership subscriptions into an executive financial statement.',
        legalPurpose:
          'Executive management review, daily cash-up reconciliation, and multi-stream revenue growth analytics.',
        explanation: {
          what: 'Consolidated all-in-one financial summary bringing together POS sales, walk-in logbook passes, and subscriptions.',
          when: 'Use for end-of-month executive revenue summaries and comprehensive financial performance reviews.',
          includes: 'Daily totals broken down by Retail Sales, Logbook Day Passes, Subscriptions, Grand Total Revenue, and transaction counts.',
        },
        columns: [
          'Date',
          'Sales (₱)',
          'Logbook (₱)',
          'Subscription (₱)',
          'Total Revenue (₱)',
          'Transaction Count',
        ],
        filePrefix: 'Consolidated_Financial_Summary',
        icon: TrendingUp,
      },
      {
        id: 'bir',
        title: 'BIR Tax & VAT Sales Journal (RR 9-2009 / VAT Summary)',
        shortLabel: 'BIR Tax & VAT',
        badge: 'VAT / Tax Compliance',
        description:
          'Philippine BIR-aligned Sales & Tax Journal with selectable stream scope (Sales, Logbook, or Both), separating Gross Sales, Less Voided transactions, VATable Sales, 12% Output VAT (or Non-VAT 3% Percentage Tax Sec. 116), and OR sequence.',
        legalPurpose:
          'BIR Form 2550M/2550Q VAT filing or Form 2551Q Percentage Tax preparation, Z-reading gross-to-net audit, and external tax inspection.',
        explanation: {
          what: 'Itemized tax compliance journal separating VATable net sales, Output VAT (12% or configured rate), VAT-exempt/Non-VAT totals, and voided entries.',
          when: 'Use for monthly/quarterly BIR tax filing preparation, Z-reading tax reconciliation, or capstone audit defense.',
          includes: 'Official Receipt #, transaction stream (Sales / Logbook / Both), taxpayer TIN, Gross vs Voided reconciliation, VATable Sales, Output VAT, and Cash/GCash breakdown.',
        },
        columns: [
          'OR / Receipt #',
          'Date & Time',
          'Stream',
          'Description / Customer',
          'Status',
          'Gross (₱)',
          'VATable Sales (₱)',
          'Output VAT (₱)',
          'Payment',
        ],
        filePrefix: 'BIR_Sales_VAT_Journal',
        icon: Landmark,
      },
    ],
    []
  );

  const selectedCategoryMeta = useMemo(() => {
    return (
      reportCategories.find((c) => c.id === reportType) || reportCategories[0]
    );
  }, [reportType, reportCategories]);

  const loadCategoryData = useCallback(async () => {
    if (!isOpen) return;
    try {
      setIsLoadingLive(true);
      const startIso = `${startDate}T00:00:00`;
      const endIso = `${endDate}T23:59:59.999`;

      // ─── 1. CASH SESSIONS REGISTER ───
      if (reportType === 'cash') {
        const { data } = await supabase
          .from('cash_sessions')
          .select('*')
          .gte('opened_at', startIso)
          .lte('opened_at', endIso)
          .order('opened_at', { ascending: false });

        setLiveCashData(data || []);

        // ─── 3. POS & INVENTORY SALES REGISTER ───
      } else if (reportType === 'sales') {
        const [salesRes, prodRes] = await Promise.all([
          supabase
            .from('sales')
            .select('*')
            .is('deleted_at', null)
            .gte('created_at', startIso)
            .lte('created_at', endIso),
          supabase.from('products').select('*').is('deleted_at', null),
        ]);

        const allSales = salesRes.data || [];
        const allProds = prodRes.data || [];

        const prodMap: Record<
          string,
          {
            barcode: string;
            name: string;
            price: number;
            stock: number;
            sold: number;
            revenue: number;
          }
        > = {};

        allProds.forEach((p) => {
          prodMap[p.id] = {
            barcode:
              p.barcode_id ||
              p.manufacturer_barcode ||
              `BC-${String(p.id).slice(0, 6)}`,
            name: p.product_name,
            price: Number(p.selling_price || 0),
            stock: Number(p.stock_quantity ?? p.stock ?? 0),
            sold: 0,
            revenue: 0,
          };
        });

        allSales.forEach((s) => {
          const itemsParsed: {
            id?: string;
            name: string;
            barcode?: string;
            qty: number;
            unitPrice: number;
            subtotal: number;
          }[] = [];

          if (s.items) {
            let rawItems = s.items;
            if (typeof rawItems === 'string') {
              try {
                rawItems = JSON.parse(rawItems);
              } catch {
                rawItems = [];
              }
            }
            if (Array.isArray(rawItems) && rawItems.length > 0) {
              rawItems.forEach((i: any) => {
                const pid = i.productId || i.product_id || i.id;
                const pname = (
                  i.productName ||
                  i.product_name ||
                  i.name ||
                  i.title ||
                  ''
                ).trim();
                const qty = Number(i.quantity || i.qty || 1) || 1;
                const price = Number(
                  i.price || i.selling_price || i.unit_price || 0
                );
                const sub = Number(i.subtotal || price * qty || 0);
                itemsParsed.push({
                  id: pid,
                  name: pname,
                  barcode: i.barcode_id || i.barcode,
                  qty,
                  unitPrice: price,
                  subtotal: sub,
                });
              });
            }
          }

          if (itemsParsed.length === 0 && s.product_name) {
            const rawStr = String(s.product_name).trim();
            const parts = rawStr
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean);
            const totalAmount = Number(s.total_amount || 0);
            const fallbackQty = Number(s.quantity || 1) || 1;

            parts.forEach((part) => {
              const match = part.match(/^(.*?)\s*\(([0-9]+)x\)$/i);
              if (match) {
                const name = match[1].trim();
                const qty = parseInt(match[2], 10) || 1;
                itemsParsed.push({ name, qty, unitPrice: 0, subtotal: 0 });
              } else {
                itemsParsed.push({
                  name: part,
                  qty: fallbackQty,
                  unitPrice: 0,
                  subtotal: totalAmount,
                });
              }
            });

            if (itemsParsed.length > 0 && totalAmount > 0) {
              const totalUnits =
                itemsParsed.reduce((sum, it) => sum + it.qty, 0) || 1;
              itemsParsed.forEach((it) => {
                if (it.subtotal === 0) {
                  it.subtotal = (totalAmount / totalUnits) * it.qty;
                  it.unitPrice = it.subtotal / it.qty;
                }
              });
            }
          }

          itemsParsed.forEach((item) => {
            let target:
              | {
                  barcode: string;
                  name: string;
                  price: number;
                  stock: number;
                  sold: number;
                  revenue: number;
                }
              | undefined = undefined;

            if (item.id && prodMap[item.id]) {
              target = prodMap[item.id];
            } else if (item.name) {
              const cleanItemName = item.name.toLowerCase().trim();
              const foundKey = Object.keys(prodMap).find((k) => {
                const pName = prodMap[k].name.toLowerCase().trim();
                return (
                  pName === cleanItemName ||
                  cleanItemName.includes(pName) ||
                  pName.includes(cleanItemName)
                );
              });
              if (foundKey) {
                target = prodMap[foundKey];
              }
            }

            if (target) {
              target.sold += item.qty;
              target.revenue +=
                item.subtotal > 0 ? item.subtotal : target.price * item.qty;
            } else if (item.name) {
              const fallbackKey = `c-${item.name.toLowerCase().trim()}`;
              if (!prodMap[fallbackKey]) {
                prodMap[fallbackKey] = {
                  barcode: item.barcode || 'PR-0000',
                  name: item.name,
                  price:
                    item.unitPrice ||
                    (item.qty > 0 ? item.subtotal / item.qty : 0),
                  stock: 0,
                  sold: 0,
                  revenue: 0,
                };
              }
              prodMap[fallbackKey].sold += item.qty;
              prodMap[fallbackKey].revenue +=
                item.subtotal > 0
                  ? item.subtotal
                  : prodMap[fallbackKey].price * item.qty;
            }
          });
        });

        const list = Object.values(prodMap).sort(
          (a, b) => b.revenue - a.revenue || b.sold - a.sold
        );
        setLiveSalesData(list);

        // ─── 4. ATTENDANCE PASSES ───
      } else if (reportType === 'attendance') {
        const { data } = await supabase
          .from('attendance')
          .select('*')
          .is('deleted_at', null)
          .gte('check_in_time', startIso)
          .lte('check_in_time', endIso)
          .order('check_in_time', { ascending: false });

        const rawList = data || [];
        const aggregatedMap = new Map<
          string,
          {
            customer_name: string;
            customer_type: string;
            visits_count: number;
            total_fees: number;
            latest_checkin: string;
            payment_method: string;
            gcash_ref_no: string;
          }
        >();

        rawList.forEach((a: any) => {
          const rawName = (a.customer_name || 'Walk-In Guest').trim();
          const key = rawName.toLowerCase();
          const ref =
            a.gcash_ref_no ||
            a.payment_ref ||
            a.reference_number ||
            a.reference_no ||
            '';

          if (!aggregatedMap.has(key)) {
            aggregatedMap.set(key, {
              customer_name: rawName,
              customer_type: a.customer_type || 'Walk-In',
              visits_count: 0,
              total_fees: 0,
              latest_checkin: a.check_in_time,
              payment_method: a.payment_method || 'Cash',
              gcash_ref_no: ref,
            });
          }

          const entry = aggregatedMap.get(key)!;
          entry.visits_count += 1;
          entry.total_fees += Number(a.entry_fee || 0);

          if (
            new Date(a.check_in_time).getTime() >
            new Date(entry.latest_checkin).getTime()
          ) {
            entry.latest_checkin = a.check_in_time;
            entry.payment_method = a.payment_method || entry.payment_method;
            if (ref) {
              entry.gcash_ref_no = ref;
            }
          } else if (ref && !entry.gcash_ref_no) {
            entry.gcash_ref_no = ref;
            if (a.payment_method) entry.payment_method = a.payment_method;
          }
          if (
            a.customer_type === 'Existing Member' ||
            a.customer_type === 'Member' ||
            a.customer_type === 'New Membership'
          ) {
            entry.customer_type = 'Member';
          }
        });

        const aggregatedList = Array.from(aggregatedMap.values()).sort(
          (a, b) =>
            b.visits_count - a.visits_count || b.total_fees - a.total_fees
        );
        setLiveAttendanceData(aggregatedList);

        // ─── 5. MEMBERSHIP SUBSCRIPTIONS ───
      } else if (reportType === 'subscriptions') {
        const { data } = await supabase
          .from('subscriptions')
          .select('*, members(full_name, phone)')
          .is('voided_at', null)
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .order('created_at', { ascending: false });

        setLiveSubsData(data || []);

        // ─── 6. CONSOLIDATED SUMMARY ───
      } else if (reportType === 'combined') {
        const [salesRes, attRes, subsRes] = await Promise.all([
          supabase
            .from('sales')
            .select('created_at, total_amount')
            .is('deleted_at', null)
            .gte('created_at', startIso)
            .lte('created_at', endIso),
          supabase
            .from('attendance')
            .select('check_in_time, entry_fee')
            .is('deleted_at', null)
            .gte('check_in_time', startIso)
            .lte('check_in_time', endIso),
          supabase
            .from('subscriptions')
            .select('created_at, price')
            .is('voided_at', null)
            .gte('created_at', startIso)
            .lte('created_at', endIso),
        ]);

        const salesList = salesRes.data || [];
        const attList = attRes.data || [];
        const subsList = subsRes.data || [];

        const dayMap = new Map<
          string,
          {
            date: string;
            sales: number;
            logbook: number;
            subscription: number;
            totalRevenue: number;
            transactionCount: number;
          }
        >();

        salesList.forEach((s: any) => {
          const dKey = format(new Date(s.created_at), 'yyyy-MM-dd');
          if (!dayMap.has(dKey)) {
            dayMap.set(dKey, {
              date: dKey,
              sales: 0,
              logbook: 0,
              subscription: 0,
              totalRevenue: 0,
              transactionCount: 0,
            });
          }
          const row = dayMap.get(dKey)!;
          const amt = Number(s.total_amount || 0);
          row.sales += amt;
          row.totalRevenue += amt;
          row.transactionCount += 1;
        });

        attList.forEach((a: any) => {
          const dKey = format(new Date(a.check_in_time), 'yyyy-MM-dd');
          if (!dayMap.has(dKey)) {
            dayMap.set(dKey, {
              date: dKey,
              sales: 0,
              logbook: 0,
              subscription: 0,
              totalRevenue: 0,
              transactionCount: 0,
            });
          }
          const row = dayMap.get(dKey)!;
          const amt = Number(a.entry_fee || 0);
          row.logbook += amt;
          row.totalRevenue += amt;
          row.transactionCount += 1;
        });

        subsList.forEach((sub: any) => {
          const dKey = format(new Date(sub.created_at), 'yyyy-MM-dd');
          if (!dayMap.has(dKey)) {
            dayMap.set(dKey, {
              date: dKey,
              sales: 0,
              logbook: 0,
              subscription: 0,
              totalRevenue: 0,
              transactionCount: 0,
            });
          }
          const row = dayMap.get(dKey)!;
          const amt = Number(sub.price || 0);
          row.subscription += amt;
          row.totalRevenue += amt;
          row.transactionCount += 1;
        });

        const combinedList = Array.from(dayMap.values()).sort((a, b) =>
          b.date.localeCompare(a.date)
        );
        setLiveCombinedData(combinedList);

        // ─── 7. BIR TAX & VAT JOURNAL (SALES, LOGBOOK, OR BOTH) ───
      } else if (reportType === 'bir') {
        const [ratesRes, effectiveRates, gymRes] = await Promise.all([
          supabase
            .from('rates_config')
            .select('vat_enabled, vat_percentage')
            .eq('id', 1)
            .maybeSingle(),
          getEffectiveRates().catch(() => null),
          supabase
            .from('gym_profile')
            .select('gym_name, gym_address')
            .eq('id', 1)
            .maybeSingle(),
        ]);

        let cachedRates: any = null;
        try {
          const rawCache = localStorage.getItem('palomar_rates_config_cache');
          if (rawCache) cachedRates = JSON.parse(rawCache);
        } catch {}

        const rawPct =
          ratesRes.data?.vat_percentage ??
          effectiveRates?.vat_percentage ??
          cachedRates?.vat_percentage;
        const parsedPct = Number(rawPct);
        const vatPct =
          Number.isFinite(parsedPct) && parsedPct > 0 ? parsedPct : 12;

        const ratesVatEnabled = Boolean(
          ratesRes.data?.vat_enabled ??
            effectiveRates?.vat_enabled ??
            cachedRates?.vat_enabled ??
            true
        );

        setBirConfig({
          ratesVatEnabled,
          vatPercentage: vatPct,
          gymName:
            gymRes.data?.gym_name?.trim() || 'WOLF PALOMAR FITNESS GYM',
          gymAddress:
            gymRes.data?.gym_address?.trim() || 'Registered Fitness Facility',
        });

        const includeSales =
          birSourceFilter === 'both' || birSourceFilter === 'sales';
        const includeLogbook =
          birSourceFilter === 'both' || birSourceFilter === 'logbook';

        const [salesRes, attRes, subsRes, rcptRes] = await Promise.all([
          includeSales
            ? supabase
                .from('sales')
                .select(
                  'id, receipt_no, product_name, total_amount, payment_method, reference_number, created_at, deleted_at'
                )
                .gte('created_at', startIso)
                .lte('created_at', endIso)
            : Promise.resolve({ data: [] as any[] }),
          includeLogbook
            ? supabase
                .from('attendance')
                .select(
                  'id, check_in_time, entry_fee, receipt_number, customer_type, customer_name, plan_name, payment_method, gcash_ref_no, deleted_at'
                )
                .gte('check_in_time', startIso)
                .lte('check_in_time', endIso)
            : Promise.resolve({ data: [] as any[] }),
          includeLogbook
            ? supabase
                .from('subscriptions')
                .select(
                  'id, created_at, price, receipt_number, plan_type, payment_method, gcash_ref_no, voided_at, members(full_name)'
                )
                .gte('created_at', startIso)
                .lte('created_at', endIso)
            : Promise.resolve({ data: [] as any[] }),
          includeLogbook
            ? supabase
                .from('receipts')
                .select(
                  'id, customer_name, customer_type, amount, gcash_ref_no, payment_method, payment_status, item_description, created_at'
                )
                .gte('created_at', startIso)
                .lte('created_at', endIso)
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const divisor = 1 + vatPct / 100;
        const computeTaxSplit = (gross: number, isVoided: boolean) => {
          if (isVoided || gross <= 0) {
            return { vatableSales: 0, outputVat: 0, vatExemptSales: 0 };
          }
          const vatable = gross / divisor;
          return {
            vatableSales: vatable,
            outputVat: gross - vatable,
            vatExemptSales: 0,
          };
        };

        const rows: BirTaxRow[] = [];
        const attReceiptSet = new Set<string>();
        const subReceiptSet = new Set<string>();

        (salesRes.data || []).forEach((s: any) => {
          const gross = Number(s.total_amount || 0);
          if (gross <= 0) return;
          const isVoided = Boolean(s.deleted_at);
          const tax = computeTaxSplit(gross, isVoided);
          rows.push({
            id: `sale-${s.id}`,
            timestamp: s.created_at,
            orNumber:
              s.receipt_no || `POS-${String(s.id).slice(0, 8).toUpperCase()}`,
            stream: 'POS Sales',
            description: String(s.product_name || 'Retail POS Sale').trim(),
            customer: 'Walk-In / Retail Customer',
            paymentMethod: formatPaymentWithRef(
              s.payment_method,
              s.reference_number
            ),
            status: isVoided ? 'Voided' : 'Valid',
            grossAmount: gross,
            ...tax,
          });
        });

        (attRes.data || []).forEach((a: any) => {
          if (a.receipt_number) attReceiptSet.add(String(a.receipt_number));
          if (a.id) attReceiptSet.add(String(a.id));
          const gross = Number(a.entry_fee || 0);
          if (gross <= 0) return;
          const isVoided = Boolean(a.deleted_at);
          const tax = computeTaxSplit(gross, isVoided);
          rows.push({
            id: `att-${a.id}`,
            timestamp: a.check_in_time,
            orNumber:
              a.receipt_number || `LOG-${String(a.id).slice(0, 8).toUpperCase()}`,
            stream: 'Logbook Walk-In',
            description: a.plan_name || a.customer_type || 'Gym Entry Pass',
            customer: (a.customer_name || 'Walk-In Guest').trim(),
            paymentMethod: formatPaymentWithRef(
              a.payment_method,
              a.gcash_ref_no
            ),
            status: isVoided ? 'Voided' : 'Valid',
            grossAmount: gross,
            ...tax,
          });
        });

        (subsRes.data || []).forEach((sub: any) => {
          if (sub.receipt_number) subReceiptSet.add(String(sub.receipt_number));
          if (sub.id) subReceiptSet.add(String(sub.id));
          const gross = Number(sub.price || 0);
          if (gross <= 0) return;
          const isVoided = Boolean(sub.voided_at);
          const tax = computeTaxSplit(gross, isVoided);
          rows.push({
            id: `sub-${sub.id}`,
            timestamp: sub.created_at,
            orNumber:
              sub.receipt_number ||
              `SUB-${String(sub.id).slice(0, 8).toUpperCase()}`,
            stream: 'Membership Plan',
            description: sub.plan_type
              ? `${String(sub.plan_type).toUpperCase()} Membership`
              : 'Membership Subscription',
            customer: sub.members?.full_name || 'Member',
            paymentMethod: formatPaymentWithRef(
              sub.payment_method,
              sub.gcash_ref_no
            ),
            status: isVoided ? 'Voided' : 'Valid',
            grossAmount: gross,
            ...tax,
          });
        });

        (rcptRes.data || []).forEach((r: any) => {
          if (r.payment_status && r.payment_status !== 'Paid') return;
          const rId = String(r.id || '');
          if (attReceiptSet.has(rId) || subReceiptSet.has(rId)) return;
          const descLower = String(r.item_description || '').toLowerCase();
          const isCard =
            r.customer_type === 'Card' ||
            descLower.includes('card') ||
            descLower.includes('id');
          if (!isCard) return;
          const gross = Number(r.amount || 0);
          if (gross <= 0) return;
          const tax = computeTaxSplit(gross, false);
          rows.push({
            id: `rcpt-${r.id}`,
            timestamp: r.created_at,
            orNumber: `CRD-${String(r.id).slice(0, 8).toUpperCase()}`,
            stream: 'ID Card Fee',
            description: r.item_description || 'Member Physical ID Card',
            customer: r.customer_name || 'Member',
            paymentMethod: formatPaymentWithRef(
              r.payment_method,
              r.gcash_ref_no
            ),
            status: 'Valid',
            grossAmount: gross,
            ...tax,
          });
        });

        rows.sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
        setLiveBirData(rows);
      }
    } catch (err) {
      console.warn('Error loading live export dataset:', err);
    } finally {
      setIsLoadingLive(false);
    }
  }, [isOpen, reportType, startDate, endDate, birSourceFilter]);

  useEffect(() => {
    loadCategoryData();
  }, [loadCategoryData]);

  // Quick Preset Filters
  const handleQuickPreset = (
    preset: 'today' | 'week' | 'month' | 'last_month' | 'year'
  ) => {
    const now = new Date();
    let s = now;
    let e = now;

    switch (preset) {
      case 'today':
        s = startOfDay(now);
        e = endOfDay(now);
        break;
      case 'week':
        s = startOfWeek(now, { weekStartsOn: 0 });
        e = endOfWeek(now, { weekStartsOn: 0 });
        break;
      case 'month':
        s = startOfMonth(now);
        e = endOfMonth(now);
        break;
      case 'last_month':
        const prev = subMonths(now, 1);
        s = startOfMonth(prev);
        e = endOfMonth(prev);
        break;
      case 'year':
        s = startOfYear(now);
        e = endOfYear(now);
        break;
    }

    setStartDate(format(s, 'yyyy-MM-dd'));
    setEndDate(format(e, 'yyyy-MM-dd'));
  };

  // Reactive BIR tax split driven by Rates & Payments vat_percentage and selected Tax Regime
  const computedBirRows = useMemo<BirTaxRow[]>(() => {
    const isVatMode = birTaxMode === 'vat';
    const pct = birConfig.vatPercentage > 0 ? birConfig.vatPercentage : 12;
    const divisor = 1 + pct / 100;

    return liveBirData.map((row) => {
      if (row.status === 'Voided' || row.grossAmount <= 0) {
        return {
          ...row,
          vatableSales: 0,
          outputVat: 0,
          vatExemptSales: 0,
        };
      }
      if (isVatMode) {
        const vatable = row.grossAmount / divisor;
        return {
          ...row,
          vatableSales: vatable,
          outputVat: row.grossAmount - vatable,
          vatExemptSales: 0,
        };
      }
      return {
        ...row,
        vatableSales: 0,
        outputVat: 0,
        vatExemptSales: row.grossAmount,
      };
    });
  }, [liveBirData, birTaxMode, birConfig.vatPercentage]);

  // Philippine BIR Tax & Z-Reading Summary
  const birSummary = useMemo(() => {
    const isVatMode = birTaxMode === 'vat';
    let grossAll = 0;
    let voidedTotal = 0;
    let voidedCount = 0;
    let validCount = 0;
    let totalVatableSales = 0;
    let totalOutputVat = 0;
    let totalVatExemptSales = 0;
    let cashTotal = 0;
    let gcashTotal = 0;

    computedBirRows.forEach((r) => {
      grossAll += r.grossAmount;
      if (r.status === 'Voided') {
        voidedTotal += r.grossAmount;
        voidedCount += 1;
      } else {
        validCount += 1;
        totalVatableSales += r.vatableSales;
        totalOutputVat += r.outputVat;
        totalVatExemptSales += r.vatExemptSales;
        if (r.paymentMethod.toLowerCase().includes('gcash')) {
          gcashTotal += r.grossAmount;
        } else {
          cashTotal += r.grossAmount;
        }
      }
    });

    const netValidGross = grossAll - voidedTotal;
    const percentageTax3Pct = !isVatMode ? netValidGross * 0.03 : 0;
    const chronological = [...computedBirRows].sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    const beginningOr = chronological[0]?.orNumber || '-';
    const endingOr = chronological[chronological.length - 1]?.orNumber || '-';

    return {
      grossAll,
      voidedTotal,
      voidedCount,
      validCount,
      netValidGross,
      totalVatableSales,
      totalOutputVat,
      totalVatExemptSales,
      percentageTax3Pct,
      cashTotal,
      gcashTotal,
      beginningOr,
      endingOr,
    };
  }, [computedBirRows, birTaxMode]);

  // Metrics for Current Category
  const categoryStats = useMemo(() => {
    if (reportType === 'cash') {
      const totalCounted = liveCashData.reduce(
        (acc, s) =>
          acc +
          Number(
            s.closing_actual_cash !== null
              ? s.closing_actual_cash
              : s.opening_float || 0
          ),
        0
      );
      const balancedCount = liveCashData.filter(
        (s) => Number(s.discrepancy || 0) === 0 && s.status === 'closed'
      ).length;
      return {
        count: liveCashData.length,
        totalValue: totalCounted,
        label: 'Drawer Cash Counted',
        secondary: `${balancedCount} Balanced / ${liveCashData.length - balancedCount} Variances`,
      };
    } else if (reportType === 'sales') {
      const gross = liveSalesData.reduce((acc, p) => acc + p.revenue, 0);
      const units = liveSalesData.reduce((acc, p) => acc + p.sold, 0);
      return {
        count: liveSalesData.length,
        totalValue: gross,
        label: 'POS Sales Volume',
        secondary: `${units} Units Sold`,
      };
    } else if (reportType === 'attendance') {
      const gross = liveAttendanceData.reduce(
        (acc, a) => acc + Number(a.total_fees || 0),
        0
      );
      const totalVisits = liveAttendanceData.reduce(
        (acc, a) => acc + Number(a.visits_count || 1),
        0
      );
      return {
        count: liveAttendanceData.length,
        totalValue: gross,
        label: 'Pass Collections',
        secondary: `${totalVisits} Total Check-Ins (${liveAttendanceData.length} Unique Guests)`,
      };
    } else if (reportType === 'subscriptions') {
      const gross = liveSubsData.reduce(
        (acc, s) => acc + Number(s.price || 0),
        0
      );
      return {
        count: liveSubsData.length,
        totalValue: gross,
        label: 'Subscription Revenue',
        secondary: `${liveSubsData.length} Membership Contracts`,
      };
    } else if (reportType === 'bir') {
      const isVatMode = birTaxMode === 'vat';
      const taxText = isVatMode
        ? `${birConfig.vatPercentage}% Output VAT: ₱${birSummary.totalOutputVat.toFixed(2)}`
        : `3% Sec. 116 Tax: ₱${birSummary.percentageTax3Pct.toFixed(2)}`;
      return {
        count: computedBirRows.length,
        totalValue: birSummary.netValidGross,
        label: 'Net Taxable Gross Sales',
        secondary: `${taxText} • ${birSummary.validCount} Valid / ${birSummary.voidedCount} Void`,
      };
    } else {
      const gross = liveCombinedData.reduce(
        (acc, r) => acc + r.totalRevenue,
        0
      );
      const totalTx = liveCombinedData.reduce(
        (acc, r) => acc + r.transactionCount,
        0
      );
      return {
        count: liveCombinedData.length,
        totalValue: gross,
        label: 'Consolidated Revenue',
        secondary: `${totalTx} Total Transactions Across Streams`,
      };
    }
  }, [
    reportType,
    liveCashData,
    liveSalesData,
    liveAttendanceData,
    liveSubsData,
    liveCombinedData,
    computedBirRows,
    birSummary,
    birTaxMode,
    birConfig,
  ]);

  // ─── 1. EXPORT TO CSV (EXCEL COMPATIBLE) ───
  const handleExportCSV = async () => {
    try {
      setIsExporting(true);
      let csvContent = '\uFEFF'; // UTF-8 BOM for Microsoft Excel
      const nowStr = format(new Date(), 'yyyy-MM-dd HH:mm:ss');

      const csvRow = (cells: unknown[]) => cells.map(sanitizeCsvCell).join(',') + '\n';

      csvContent += csvRow([`WOLF PALOMAR FITNESS GYM - ${selectedCategoryMeta.title.toUpperCase()}`]);
      csvContent += csvRow([`Generated On: ${nowStr}`]);
      csvContent += csvRow([`Reporting Period: ${startDate} to ${endDate}`]);
      csvContent += csvRow([`Total Records: ${categoryStats.count} | Summary Value: PHP ${categoryStats.totalValue.toFixed(2)}`]);
      csvContent += csvRow([`Report Category: ${selectedCategoryMeta.badge}`]) + '\n';

      if (reportType === 'cash') {
        csvContent += csvRow([
          'Session #',
          'Opened At',
          'Closed At',
          'Opened By',
          'Closed By',
          'Opening Float (PHP)',
          'Expected Cash (PHP)',
          'Counted Cash (PHP)',
          'Discrepancy (PHP)',
          'Denomination Breakdown',
        ]);
        liveCashData.forEach((s) => {
          const isClosed = s.status === 'closed' || Boolean(s.closed_at);
          const disc = s.discrepancy !== null && s.discrepancy !== undefined ? Number(s.discrepancy) : null;
          const discStr = !isClosed
            ? 'In Progress'
            : disc === 0
              ? 'Balanced'
              : disc !== null && disc > 0
                ? `+${disc.toFixed(2)}`
                : disc !== null
                  ? `${disc.toFixed(2)}`
                  : '-';
          const expectedStr =
            s.closing_expected_cash !== null && s.closing_expected_cash !== undefined
              ? Number(s.closing_expected_cash).toFixed(2)
              : Number(s.opening_float || 0).toFixed(2);
          const countedStr = !isClosed
            ? 'In Progress'
            : s.closing_actual_cash !== null && s.closing_actual_cash !== undefined
              ? Number(s.closing_actual_cash).toFixed(2)
              : '-';
          const denoms = getSessionDenominations(s);
          csvContent += csvRow([
            s.session_number,
            s.opened_at || '',
            s.closed_at || 'In Progress',
            s.opened_by_name || '-',
            s.closed_by_name || '-',
            Number(s.opening_float || 0).toFixed(2),
            expectedStr,
            countedStr,
            discStr,
            denoms,
          ]);
        });
      } else if (reportType === 'sales') {
        csvContent += csvRow([
          'Barcode ID',
          'Product Name',
          'Unit Selling Price (PHP)',
          'Units Sold',
          'Gross Sales (PHP)',
          'Current Stock',
        ]);
        liveSalesData.forEach((p) => {
          csvContent += csvRow([
            p.barcode,
            p.name,
            p.price.toFixed(2),
            p.sold,
            p.revenue.toFixed(2),
            p.stock,
          ]);
        });
      } else if (reportType === 'attendance') {
        csvContent += csvRow([
          'Customer Name',
          'Access Category',
          'Total Visits (Qty)',
          'Total Fees Paid (PHP)',
          'Latest Check-In',
          'Payment Method',
        ]);
        liveAttendanceData.forEach((a: any) => {
          const payment = formatPaymentWithRef(
            a.payment_method,
            a.gcash_ref_no
          );
          csvContent += csvRow([
            a.customer_name,
            a.customer_type,
            a.visits_count,
            Number(a.total_fees || 0).toFixed(2),
            a.latest_checkin,
            payment,
          ]);
        });
      } else if (reportType === 'subscriptions') {
        csvContent += csvRow([
          'Contract ID',
          'Member Name',
          'Plan Name',
          'Contract Price (PHP)',
          'Start Date',
          'End Date',
          'Payment Method',
        ]);
        liveSubsData.forEach((s: any) => {
          const cid =
            s.receipt_number ||
            (s.id ? `SUB-${String(s.id).slice(0, 6)}` : 'N/A');
          const subRef =
            s.reference_number ||
            s.gcash_ref_no ||
            s.payment_ref ||
            s.payment_reference ||
            s.reference_no ||
            '';
          const payment = formatPaymentWithRef(s.payment_method, subRef);
          csvContent += csvRow([
            cid,
            s.members?.full_name || 'Member',
            s.plan_type ? s.plan_type.toUpperCase() : 'Standard Plan',
            Number(s.price || 0).toFixed(2),
            s.start_date || s.created_at,
            s.end_date || 'Ongoing',
            payment,
          ]);
        });
      } else if (reportType === 'bir') {
        const isVatMode = birTaxMode === 'vat';
        const streamLabel =
          birSourceFilter === 'both'
            ? 'Both (Sales & Logbook)'
            : birSourceFilter === 'sales'
              ? 'POS Sales Only'
              : 'Logbook & Memberships Only';
        const taxRegimeLabel = isVatMode
          ? `VAT-Registered (${birConfig.vatPercentage}% Output VAT - Rates & Payments)`
          : 'Non-VAT (3% Percentage Tax Sec. 116 / Form 2551Q)';
        csvContent += csvRow([`Registered Business: ${birConfig.gymName} (${birConfig.gymAddress})`]);
        csvContent += csvRow([`TIN: ${birTin || '000-000-000-000'} | Tax Regime: ${taxRegimeLabel} | Revenue Stream: ${streamLabel}`]);
        csvContent += csvRow([`OR Sequence: ${birSummary.beginningOr} to ${birSummary.endingOr}`]);
        csvContent += csvRow([`Gross Sales: PHP ${birSummary.grossAll.toFixed(2)} | Less Voided: PHP ${birSummary.voidedTotal.toFixed(2)} | Net Valid Sales: PHP ${birSummary.netValidGross.toFixed(2)}`]);
        if (isVatMode) {
          csvContent += csvRow([`VATable Sales (Net of VAT): PHP ${birSummary.totalVatableSales.toFixed(2)} | ${birConfig.vatPercentage}% Output VAT: PHP ${birSummary.totalOutputVat.toFixed(2)} | VAT-Exempt: PHP ${birSummary.totalVatExemptSales.toFixed(2)}`]);
        } else {
          csvContent += csvRow([`Non-VAT Exempt Sales: PHP ${birSummary.totalVatExemptSales.toFixed(2)} | Estimated 3% Percentage Tax (Sec. 116): PHP ${birSummary.percentageTax3Pct.toFixed(2)}`]);
        }
        csvContent += csvRow([`Tender Reconciliation -> Cash: PHP ${birSummary.cashTotal.toFixed(2)} | GCash: PHP ${birSummary.gcashTotal.toFixed(2)}`]) + '\n';
        csvContent += csvRow([
          'OR / Receipt #',
          'Date & Time',
          'Stream',
          'Description',
          'Customer',
          'Status',
          'Gross Amount (PHP)',
          'VATable Sales (PHP)',
          'Output VAT (PHP)',
          'VAT-Exempt / Non-VAT (PHP)',
          'Payment Method',
        ]);
        computedBirRows.forEach((r) => {
          csvContent += csvRow([
            r.orNumber,
            format(new Date(r.timestamp), 'yyyy-MM-dd HH:mm:ss'),
            r.stream,
            r.description,
            r.customer,
            r.status,
            r.grossAmount.toFixed(2),
            r.vatableSales.toFixed(2),
            r.outputVat.toFixed(2),
            r.vatExemptSales.toFixed(2),
            r.paymentMethod,
          ]);
        });
      } else {
        csvContent += csvRow([
          'Date',
          'Sales (PHP)',
          'Logbook (PHP)',
          'Subscription (PHP)',
          'Total Revenue (PHP)',
          'Transaction Count',
        ]);
        liveCombinedData.forEach((r) => {
          csvContent += csvRow([
            r.date,
            r.sales.toFixed(2),
            r.logbook.toFixed(2),
            r.subscription.toFixed(2),
            r.totalRevenue.toFixed(2),
            r.transactionCount,
          ]);
        });
      }

      const filename = `PalomarGym_${selectedCategoryMeta.filePrefix}_${reportType === 'bir' ? `${birSourceFilter}_` : ''}${startDate}_to_${endDate}.csv`;
      await downloadExportFile(csvContent, filename, 'text/csv;charset=utf-8;');
      toast.success(`Exported ${filename} successfully!`);

      await logAudit(
        'REPORT_GENERATED',
        `Exported ${selectedCategoryMeta.title} (CSV) from ${startDate} to ${endDate} (${categoryStats.count} records, Total: PHP ${categoryStats.totalValue.toFixed(2)}).`
      );
    } catch (err: any) {
      toast.error(`Export failed: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  // Safe string sanitizer for PDF StandardFonts (WinAnsi encoding)
  // Replaces Philippine Peso symbol ₱ (\u20B1) with PHP and strips non-WinAnsi characters
  const safePdfText = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/[\u20B1₱]/g, 'PHP ')
      .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
      .trim();
  };

  // ─── 2. EXPORT TO OFFICIAL PDF REPORT ───
  const handleExportPDF = async () => {
    try {
      setIsExporting(true);
      const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
      const pdfDoc = await PDFDocument.create();
      let page = pdfDoc.addPage([841.89, 595.28]); // Landscape A4
      const { width, height } = page.getSize();
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

      let y = height - 35;

      // Header Banner
      page.drawRectangle({
        x: 25,
        y: y - 45,
        width: width - 50,
        height: 50,
        color: rgb(0.07, 0.23, 0.45),
      });

      page.drawText('WOLF PALOMAR FITNESS GYM', {
        x: 40,
        y: y - 18,
        size: 13,
        font: fontBold,
        color: rgb(1, 1, 1),
      });

      page.drawText(safePdfText(selectedCategoryMeta.title.toUpperCase()), {
        x: 40,
        y: y - 32,
        size: 9,
        font: fontBold,
        color: rgb(0.85, 0.9, 1),
      });

      page.drawText(
        safePdfText(
          `Report Category: ${selectedCategoryMeta.badge} • Date Generated: ${format(new Date(), 'yyyy-MM-dd HH:mm')}`
        ),
        {
          x: 40,
          y: y - 42,
          size: 7,
          font,
          color: rgb(0.75, 0.85, 0.95),
        }
      );

      y -= 60;

      // KPI Metric Ribbon
      page.drawRectangle({
        x: 25,
        y: y - 28,
        width: width - 50,
        height: 30,
        color: rgb(0.95, 0.96, 0.98),
        borderColor: rgb(0.85, 0.88, 0.92),
        borderWidth: 1,
      });

      page.drawText(safePdfText(`Reporting Period: ${startDate} to ${endDate}`), {
        x: 35,
        y: y - 13,
        size: 8,
        font: fontBold,
        color: rgb(0.1, 0.1, 0.1),
      });
      page.drawText(safePdfText(`Total Records: ${categoryStats.count}`), {
        x: 35,
        y: y - 23,
        size: 7.5,
        font,
        color: rgb(0.3, 0.3, 0.3),
      });

      page.drawText(
        safePdfText(
          `Total Value: PHP ${categoryStats.totalValue.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
        ),
        {
          x: width - 260,
          y: y - 13,
          size: 8.5,
          font: fontBold,
          color: rgb(0.07, 0.23, 0.45),
        }
      );
      page.drawText(safePdfText(`Scope: ${categoryStats.secondary}`), {
        x: width - 260,
        y: y - 23,
        size: 7.5,
        font,
        color: rgb(0.3, 0.3, 0.3),
      });

      y -= 40;

      const drawTableHeaders = (headers: { label: string; x: number }[]) => {
        page.drawRectangle({
          x: 25,
          y: y - 4,
          width: width - 50,
          height: 16,
          color: rgb(0.07, 0.23, 0.45),
        });
        headers.forEach((h) => {
          page.drawText(safePdfText(h.label), {
            x: h.x,
            y,
            size: 7,
            font: fontBold,
            color: rgb(1, 1, 1),
          });
        });
        y -= 15;
      };

      const checkPageBreak = () => {
        if (y < 35) {
          page = pdfDoc.addPage([841.89, 595.28]);
          y = height - 35;
          return true;
        }
        return false;
      };

      // CASH REGISTER RECONCILIATION PDF
      if (reportType === 'cash') {
        const headers = [
          { label: 'SESSION #', x: 30 },
          { label: 'OPENED AT', x: 115 },
          { label: 'CLOSED AT', x: 195 },
          { label: 'OPENED BY', x: 275 },
          { label: 'CLOSED BY', x: 345 },
          { label: 'FLOAT (PHP)', x: 415 },
          { label: 'EXPECTED (PHP)', x: 480 },
          { label: 'COUNTED (PHP)', x: 555 },
          { label: 'DISCREPANCY', x: 630 },
          { label: 'DENOMINATIONS', x: 705 },
        ];
        drawTableHeaders(headers);

        liveCashData.forEach((row, idx) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          const isClosed = row.status === 'closed' || Boolean(row.closed_at);
          const disc =
            row.discrepancy !== null && row.discrepancy !== undefined
              ? Number(row.discrepancy)
              : null;
          const discText = !isClosed
            ? 'In Progress'
            : disc === 0
              ? 'Balanced'
              : disc !== null && disc > 0
                ? `+PHP ${disc.toFixed(2)}`
                : disc !== null
                  ? `-PHP ${Math.abs(disc).toFixed(2)}`
                  : '-';

          const expectedText =
            row.closing_expected_cash !== null &&
            row.closing_expected_cash !== undefined
              ? Number(row.closing_expected_cash).toFixed(2)
              : Number(row.opening_float || 0).toFixed(2);

          const countedText = !isClosed
            ? 'In Progress'
            : row.closing_actual_cash !== null &&
                row.closing_actual_cash !== undefined
              ? Number(row.closing_actual_cash).toFixed(2)
              : '-';

          page.drawText(safePdfText(row.session_number || '').slice(0, 15), {
            x: 30,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(row.opened_at || '').slice(0, 16), {
            x: 115,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          page.drawText(
            safePdfText(
              row.closed_at ? String(row.closed_at).slice(0, 16) : 'In Progress'
            ),
            {
              x: 195,
              y,
              size: 6.5,
              font,
              color: rgb(0.3, 0.3, 0.3),
            }
          );
          page.drawText(safePdfText(row.opened_by_name || '-').slice(0, 11), {
            x: 275,
            y,
            size: 6.5,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(row.closed_by_name || '-').slice(0, 11), {
            x: 345,
            y,
            size: 6.5,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(Number(row.opening_float || 0).toFixed(2)), {
            x: 415,
            y,
            size: 6.5,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          page.drawText(safePdfText(expectedText), {
            x: 480,
            y,
            size: 6.5,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          page.drawText(safePdfText(countedText), {
            x: 555,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(discText), {
            x: 630,
            y,
            size: 6.5,
            font,
            color:
              !isClosed
                ? rgb(0.3, 0.3, 0.3)
                : disc === 0
                  ? rgb(0.06, 0.6, 0.35)
                  : rgb(0.85, 0.2, 0.2),
          });
          page.drawText(safePdfText(getSessionDenominations(row)).slice(0, 30), {
            x: 705,
            y,
            size: 6,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          y -= 13;
        });

        // POS SALES PDF
      } else if (reportType === 'sales') {
        const headers = [
          { label: 'BARCODE ID', x: 30 },
          { label: 'PRODUCT NAME', x: 150 },
          { label: 'UNIT PRICE (PHP)', x: 400 },
          { label: 'UNITS SOLD', x: 520 },
          { label: 'GROSS SALES (PHP)', x: 630 },
          { label: 'STOCK REMAINING', x: 740 },
        ];
        drawTableHeaders(headers);

        liveSalesData.forEach((row, idx) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          page.drawText(safePdfText(row.barcode).slice(0, 18), {
            x: 30,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(row.name).slice(0, 42), {
            x: 150,
            y,
            size: 6.5,
            font: fontBold,
            color: rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(row.price.toFixed(2)), {
            x: 400,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          page.drawText(safePdfText(`${row.sold} units`), {
            x: 520,
            y,
            size: 6.5,
            font: fontBold,
            color: rgb(0.06, 0.6, 0.35),
          });
          page.drawText(safePdfText(row.revenue.toFixed(2)), {
            x: 630,
            y,
            size: 6.5,
            font: fontBold,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(`${row.stock} in stock`), {
            x: 740,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          y -= 13;
        });

  // ATTENDANCE PASSES PDF
      } else if (reportType === 'attendance') {
        const headers = [
          { label: 'CUSTOMER / MEMBER NAME', x: 30 },
          { label: 'ACCESS CATEGORY', x: 215 },
          { label: 'TOTAL VISITS (QTY)', x: 345 },
          { label: 'TOTAL FEES PAID (PHP)', x: 460 },
          { label: 'LATEST CHECK-IN', x: 575 },
          { label: 'PAYMENT METHOD', x: 660 },
        ];
        drawTableHeaders(headers);

        liveAttendanceData.forEach((row: any, idx: number) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          const payment = formatPaymentWithRef(
            row.payment_method,
            row.gcash_ref_no
          );
          page.drawText(safePdfText(row.customer_name).slice(0, 26), {
            x: 30,
            y,
            size: 6.5,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(row.customer_type || 'Walk-In'), {
            x: 215,
            y,
            size: 6.5,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          page.drawText(safePdfText(`${row.visits_count} visits`), {
            x: 345,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(Number(row.total_fees || 0).toFixed(2)), {
            x: 460,
            y,
            size: 6.5,
            font,
            color: rgb(0.06, 0.6, 0.35),
          });
          page.drawText(safePdfText(row.latest_checkin).slice(0, 16), {
            x: 575,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          page.drawText(safePdfText(payment), {
            x: 660,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          y -= 13;
        });

        // MEMBERSHIPS PDF
      } else if (reportType === 'subscriptions') {
        const headers = [
          { label: 'CONTRACT ID', x: 30 },
          { label: 'MEMBER NAME', x: 135 },
          { label: 'PLAN NAME', x: 275 },
          { label: 'PRICE (PHP)', x: 395 },
          { label: 'START DATE', x: 480 },
          { label: 'END DATE', x: 565 },
          { label: 'PAYMENT METHOD', x: 650 },
        ];
        drawTableHeaders(headers);

        liveSubsData.forEach((row: any, idx: number) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          const cid = row.receipt_number || `SUB-${String(row.id).slice(0, 6)}`;
          const subRef =
            row.reference_number ||
            row.gcash_ref_no ||
            row.payment_ref ||
            row.payment_reference ||
            row.reference_no ||
            '';
          const payment = formatPaymentWithRef(row.payment_method, subRef);

          page.drawText(safePdfText(cid).slice(0, 16), {
            x: 30,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(
            safePdfText(row.members?.full_name || 'Member').slice(0, 20),
            { x: 135, y, size: 6.5, font, color: rgb(0.1, 0.1, 0.1) }
          );
          page.drawText(
            safePdfText(
              row.plan_type ? row.plan_type.toUpperCase() : 'Monthly Pass'
            ).slice(0, 18),
            { x: 275, y, size: 6.5, font, color: rgb(0.2, 0.2, 0.2) }
          );
          page.drawText(safePdfText(Number(row.price || 0).toFixed(2)), {
            x: 395,
            y,
            size: 6.5,
            font,
            color: rgb(0.06, 0.6, 0.35),
          });
          page.drawText(safePdfText(row.start_date || row.created_at).slice(0, 10), {
            x: 480,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          page.drawText(safePdfText(row.end_date || 'Ongoing').slice(0, 10), {
            x: 565,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          page.drawText(safePdfText(payment), {
            x: 650,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          y -= 13;
        });

        // BIR TAX & VAT JOURNAL PDF
      } else if (reportType === 'bir') {
        const isVatMode = birTaxMode === 'vat';
        const streamLabel =
          birSourceFilter === 'both'
            ? 'Both (POS Sales + Logbook & Memberships)'
            : birSourceFilter === 'sales'
              ? 'POS Sales Only'
              : 'Logbook & Memberships Only';
        const taxRegimeLabel = isVatMode
          ? `VAT-Registered (${birConfig.vatPercentage}% Output VAT)`
          : 'Non-VAT (3% Percentage Tax Sec. 116 / BIR Form 2551Q)';

        // BIR Taxpayer Compliance & Z-Reading Reconciliation Box
        page.drawRectangle({
          x: 25,
          y: y - 48,
          width: width - 50,
          height: 50,
          color: rgb(0.95, 0.97, 1),
          borderColor: rgb(0.07, 0.23, 0.45),
          borderWidth: 0.75,
        });
        page.drawText(
          safePdfText(
            `TAXPAYER: ${birConfig.gymName}  |  TIN: ${birTin || '000-000-000-000'}  |  TAX REGIME: ${taxRegimeLabel}`
          ),
          { x: 35, y: y - 12, size: 7.5, font: fontBold, color: rgb(0.07, 0.23, 0.45) }
        );
        page.drawText(
          safePdfText(
            `STREAM SCOPE: ${streamLabel}  |  OR SEQUENCE: ${birSummary.beginningOr} TO ${birSummary.endingOr}  |  ADDRESS: ${birConfig.gymAddress}`
          ).slice(0, 128),
          { x: 35, y: y - 24, size: 6.8, font, color: rgb(0.25, 0.25, 0.25) }
        );
        page.drawText(
          safePdfText(
            isVatMode
              ? `GROSS: PHP ${birSummary.grossAll.toFixed(2)}  |  LESS VOID: PHP ${birSummary.voidedTotal.toFixed(2)}  |  NET VALID: PHP ${birSummary.netValidGross.toFixed(2)}  |  VATABLE: PHP ${birSummary.totalVatableSales.toFixed(2)}  |  ${birConfig.vatPercentage}% VAT: PHP ${birSummary.totalOutputVat.toFixed(2)}  |  CASH: PHP ${birSummary.cashTotal.toFixed(2)}  |  GCASH: PHP ${birSummary.gcashTotal.toFixed(2)}`
              : `GROSS: PHP ${birSummary.grossAll.toFixed(2)}  |  LESS VOID: PHP ${birSummary.voidedTotal.toFixed(2)}  |  NET VALID: PHP ${birSummary.netValidGross.toFixed(2)}  |  NON-VAT EXEMPT: PHP ${birSummary.totalVatExemptSales.toFixed(2)}  |  3% TAX DUE: PHP ${birSummary.percentageTax3Pct.toFixed(2)}  |  CASH: PHP ${birSummary.cashTotal.toFixed(2)}  |  GCASH: PHP ${birSummary.gcashTotal.toFixed(2)}`
          ),
          { x: 35, y: y - 38, size: 6.8, font: fontBold, color: rgb(0.06, 0.48, 0.28) }
        );
        y -= 58;

        const headers = [
          { label: 'OR / RECEIPT #', x: 30 },
          { label: 'DATE / TIME', x: 120 },
          { label: 'STREAM', x: 205 },
          { label: 'DESCRIPTION / CUSTOMER', x: 295 },
          { label: 'STATUS', x: 465 },
          { label: 'GROSS (PHP)', x: 515 },
          { label: 'VATABLE (PHP)', x: 585 },
          { label: 'OUTPUT VAT', x: 660 },
          { label: 'PAYMENT', x: 730 },
        ];
        drawTableHeaders(headers);

        computedBirRows.forEach((row, idx) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          const isVoided = row.status === 'Voided';
          page.drawText(safePdfText(row.orNumber).slice(0, 16), {
            x: 30,
            y,
            size: 6.3,
            font: fontBold,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(
            safePdfText(format(new Date(row.timestamp), 'yyyy-MM-dd HH:mm')),
            { x: 120, y, size: 6.3, font, color: rgb(0.3, 0.3, 0.3) }
          );
          page.drawText(safePdfText(row.stream).slice(0, 15), {
            x: 205,
            y,
            size: 6.3,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          page.drawText(
            safePdfText(`${row.description} - ${row.customer}`).slice(0, 32),
            { x: 295, y, size: 6.3, font, color: rgb(0.1, 0.1, 0.1) }
          );
          page.drawText(safePdfText(row.status), {
            x: 465,
            y,
            size: 6.3,
            font: fontBold,
            color: isVoided ? rgb(0.85, 0.2, 0.2) : rgb(0.06, 0.6, 0.35),
          });
          page.drawText(safePdfText(row.grossAmount.toFixed(2)), {
            x: 515,
            y,
            size: 6.3,
            font,
            color: isVoided ? rgb(0.55, 0.55, 0.55) : rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(row.vatableSales.toFixed(2)), {
            x: 585,
            y,
            size: 6.3,
            font,
            color: rgb(0.2, 0.2, 0.2),
          });
          page.drawText(safePdfText(row.outputVat.toFixed(2)), {
            x: 660,
            y,
            size: 6.3,
            font: fontBold,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(row.paymentMethod).slice(0, 20), {
            x: 730,
            y,
            size: 6.3,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          y -= 13;
        });

        // Signatory block on final page for BIR / Capstone Audit Defense
        if (y < 65) {
          page = pdfDoc.addPage([841.89, 595.28]);
          y = height - 45;
        } else {
          y -= 18;
        }
        page.drawText(
          safePdfText('Prepared By (Cashier / Staff): __________________________'),
          { x: 40, y, size: 7.5, font: fontBold, color: rgb(0.2, 0.2, 0.2) }
        );
        page.drawText(
          safePdfText('Verified By (Authorized Proprietor / CPA): __________________________'),
          { x: 420, y, size: 7.5, font: fontBold, color: rgb(0.2, 0.2, 0.2) }
        );

        // CONSOLIDATED SUMMARY PDF
      } else {
        const headers = [
          { label: 'DATE', x: 30 },
          { label: 'SALES (PHP)', x: 160 },
          { label: 'LOGBOOK (PHP)', x: 300 },
          { label: 'SUBSCRIPTION (PHP)', x: 440 },
          { label: 'TOTAL REVENUE (PHP)', x: 590 },
          { label: 'TRANSACTION COUNT', x: 725 },
        ];
        drawTableHeaders(headers);

        liveCombinedData.forEach((row, idx) => {
          if (checkPageBreak()) drawTableHeaders(headers);
          if (idx % 2 === 1) {
            page.drawRectangle({
              x: 25,
              y: y - 3,
              width: width - 50,
              height: 13,
              color: rgb(0.97, 0.98, 0.99),
            });
          }
          page.drawText(safePdfText(row.date), {
            x: 30,
            y,
            size: 6.5,
            font: fontBold,
            color: rgb(0.1, 0.1, 0.1),
          });
          page.drawText(safePdfText(row.sales.toFixed(2)), {
            x: 160,
            y,
            size: 6.5,
            font,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(row.logbook.toFixed(2)), {
            x: 300,
            y,
            size: 6.5,
            font,
            color: rgb(0.06, 0.6, 0.35),
          });
          page.drawText(safePdfText(row.subscription.toFixed(2)), {
            x: 440,
            y,
            size: 6.5,
            font,
            color: rgb(0.15, 0.39, 0.92),
          });
          page.drawText(safePdfText(row.totalRevenue.toFixed(2)), {
            x: 590,
            y,
            size: 6.5,
            font: fontBold,
            color: rgb(0.07, 0.23, 0.45),
          });
          page.drawText(safePdfText(`${row.transactionCount} transactions`), {
            x: 725,
            y,
            size: 6.5,
            font,
            color: rgb(0.3, 0.3, 0.3),
          });
          y -= 13;
        });
      }

      // Footer
      page.drawText(
        safePdfText('Palomar Gym System 2.0 - Official Operations & Audit Export'),
        {
          x: 300,
          y: 15,
          size: 7,
          font,
          color: rgb(0.5, 0.5, 0.5),
        }
      );

      const pdfBytes = await pdfDoc.save();
      const filename = `PalomarGym_${selectedCategoryMeta.filePrefix}_${startDate}.pdf`;
      await downloadExportFile(pdfBytes, filename, 'application/pdf');
      toast.success(`Generated ${filename} successfully!`);

      await logAudit(
        'REPORT_GENERATED',
        `Generated and downloaded ${selectedCategoryMeta.title} (PDF) for ${startDate} (${categoryStats.count} records, Total: PHP ${categoryStats.totalValue.toFixed(2)}).`
      );
    } catch (err: any) {
      toast.error(`PDF generation failed: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Official Reports & Operations Export Hub"
      className="max-w-4xl w-full text-left p-6 max-h-[90vh] overflow-y-auto"
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-[var(--color-text)] hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer z-50 animate-fade-in"
      >
        <X className="w-4.5 h-4.5" />
      </button>

      <div className="space-y-6 pt-1">
        {/* ─── 1. REPORT CATEGORY SELECTOR CARDS ─── */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-heading font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Select Report Category
            </label>
            <span className="text-[10px] text-slate-500 font-mono">
              6 Formats Available
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 select-none">
            {reportCategories.map((cat) => {
              const Icon = cat.icon;
              const isSelected = reportType === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setReportType(cat.id)}
                  className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2.5 cursor-pointer relative ${
                    isSelected
                      ? 'border-[#123c73] dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/50 text-[#123c73] dark:text-blue-200 shadow-xs ring-1 ring-[#123c73] dark:ring-blue-500'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-zinc-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon
                      className={`w-4 h-4 ${isSelected ? 'text-[#123c73] dark:text-blue-400' : 'text-slate-400'}`}
                    />
                    {isSelected && (
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
                    )}
                  </div>
                  <div>
                    <span className="text-xs font-bold font-heading block leading-snug">
                      {cat.shortLabel}
                    </span>
                    <span className="text-[9px] text-slate-500 dark:text-slate-400 block truncate mt-0.5 font-medium">
                      {cat.badge}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* ─── 2. SHOWCASE & CATEGORY DETAILS SHOWCASE CARD ─── */}
        <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/60 p-3.5 sm:p-4 space-y-3.5 animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-zinc-800">
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 shadow-xs shrink-0">
                <selectedCategoryMeta.icon className="w-5 h-5 text-[#123c73] dark:text-blue-400" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-heading text-sm font-bold text-slate-900 dark:text-white uppercase tracking-tight">
                    {selectedCategoryMeta.title}
                  </h3>
                  <span className="text-[9.5px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono font-bold border border-emerald-500/20">
                    {selectedCategoryMeta.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {selectedCategoryMeta.description}
                </p>
              </div>
            </div>
          </div>

          {/* Clean 3-Column Explanation Cards (What / When / Includes) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-zinc-800/90 border border-slate-200/90 dark:border-zinc-700/80 shadow-2xs">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 block mb-0.5">
                📌 What This Report Is
              </span>
              <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                {selectedCategoryMeta.explanation.what}
              </p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-zinc-800/90 border border-slate-200/90 dark:border-zinc-700/80 shadow-2xs">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block mb-0.5">
                ⏱️ When To Use It
              </span>
              <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                {selectedCategoryMeta.explanation.when}
              </p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-zinc-800/90 border border-slate-200/90 dark:border-zinc-700/80 shadow-2xs">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 block mb-0.5">
                📋 Key Data Included
              </span>
              <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                {selectedCategoryMeta.explanation.includes}
              </p>
            </div>
          </div>

          {/* BIR TAX & VAT CONTROLS (SOURCE STREAM, TAXPAYER TIN & TAX SUMMARY) */}
          {reportType === 'bir' && (
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-blue-200 dark:border-blue-900/60 space-y-3 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-heading font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 block">
                    Revenue Stream Included in BIR Journal:
                  </span>
                  <div className="inline-flex flex-wrap gap-1.5 select-none">
                    {(
                      [
                        { id: 'both', label: 'Both (Sales & Logbook)' },
                        { id: 'sales', label: 'Sales Only' },
                        { id: 'logbook', label: 'Logbook Only' },
                      ] as { id: BirSourceFilter; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBirSourceFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                          birSourceFilter === opt.id
                            ? 'bg-[#123c73] text-white border-[#123c73] shadow-xs'
                            : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Registered TIN (BIR)
                    </label>
                    <input
                      type="text"
                      value={birTin}
                      onChange={(e) => setBirTin(e.target.value)}
                      placeholder="000-000-000-000"
                      className="w-40 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-[#123c73]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Tax Regime (Rates &amp; Payments: {birConfig.vatPercentage}% VAT)
                    </span>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 select-none">
                      <button
                        type="button"
                        onClick={() => setBirTaxMode('vat')}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                          birTaxMode === 'vat'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        VAT ({birConfig.vatPercentage}%)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBirTaxMode('non_vat')}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                          birTaxMode === 'non_vat'
                            ? 'bg-[#123c73] text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Non-VAT (3% Sec. 116)
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {!birConfig.ratesVatEnabled && birTaxMode === 'vat' && (
                <p className="text-[10.5px] text-amber-600 dark:text-amber-400 font-medium">
                  Note: Thermal receipt VAT breakdown is currently OFF in Rates &amp; Payments, so BIR reporting is using your configured {birConfig.vatPercentage}% VAT Percentage directly.
                </p>
              )}

              {/* Tax Reconciliation KPI Mini-Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-zinc-900/80 border border-slate-200/70 dark:border-zinc-800">
                  <span className="text-[9px] font-bold uppercase text-slate-400 block">
                    Gross (Incl. Void)
                  </span>
                  <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-100">
                    ₱{birSummary.grossAll.toFixed(2)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-rose-500/5 border border-rose-500/20">
                  <span className="text-[9px] font-bold uppercase text-rose-500 block">
                    Less: Voided ({birSummary.voidedCount})
                  </span>
                  <span className="text-xs font-mono font-black text-rose-600 dark:text-rose-400">
                    -₱{birSummary.voidedTotal.toFixed(2)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-blue-500/5 border border-blue-500/20">
                  <span className="text-[9px] font-bold uppercase text-blue-600 dark:text-blue-400 block">
                    {birTaxMode === 'vat' ? 'VATable Sales (Net)' : 'Non-VAT Exempt Sales'}
                  </span>
                  <span className="text-xs font-mono font-black text-[#123c73] dark:text-blue-300">
                    ₱
                    {(birTaxMode === 'vat'
                      ? birSummary.totalVatableSales
                      : birSummary.totalVatExemptSales
                    ).toFixed(2)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                  <span className="text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                    {birTaxMode === 'vat'
                      ? `${birConfig.vatPercentage}% Output VAT`
                      : '3% Sec. 116 Tax Due'}
                  </span>
                  <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-300">
                    ₱
                    {(birTaxMode === 'vat'
                      ? birSummary.totalOutputVat
                      : birSummary.percentageTax3Pct
                    ).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 uppercase text-[10px] tracking-wider">
                    Live Record Sample ({categoryStats.count} Matches)
                  </span>
                  {isLoadingLive && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                  )}
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Target File:{' '}
                  <strong className="text-slate-700 dark:text-slate-300 font-mono">
                    {selectedCategoryMeta.filePrefix}.csv
                  </strong>
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xs max-h-48 overflow-y-auto">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-slate-300 font-heading font-bold border-b border-slate-200 dark:border-zinc-800 sticky top-0 z-10">
                      {selectedCategoryMeta.columns.map((col, idx) => (
                        <th key={idx} className="p-2.5 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-900 text-slate-700 dark:text-slate-300 font-body">
                    {/* CASH REGISTER SESSIONS PREVIEW */}
                    {reportType === 'cash' &&
                      liveCashData.slice(0, 5).map((row, idx) => {
                        const rowKey = row.session_number || row.id || `cash-${idx}`;
                        const isExpanded = expandedSessionId === rowKey;
                        const isClosed = row.status === 'closed' || Boolean(row.closed_at);
                        const disc =
                          row.discrepancy !== null && row.discrepancy !== undefined
                            ? Number(row.discrepancy)
                            : null;
                        const discLabel = !isClosed
                          ? 'In Progress'
                          : disc === 0
                            ? 'Balanced'
                            : disc !== null && disc > 0
                              ? `+₱${disc.toFixed(2)}`
                              : disc !== null
                                ? `-₱${Math.abs(disc).toFixed(2)}`
                                : '-';

                        const expectedVal =
                          row.closing_expected_cash !== null &&
                          row.closing_expected_cash !== undefined
                            ? Number(row.closing_expected_cash).toFixed(2)
                            : Number(row.opening_float || 0).toFixed(2);

                        const countedVal = !isClosed
                          ? 'In Progress'
                          : row.closing_actual_cash !== null &&
                              row.closing_actual_cash !== undefined
                            ? `₱${Number(row.closing_actual_cash).toFixed(2)}`
                            : '-';

                        const closingBreakdown =
                          row.closing_breakdown ??
                          row.closing_denominations ??
                          row.counted_breakdown ??
                          row.denominations_breakdown ??
                          row.denominations ??
                          row.cash_breakdown;
                        const openingBreakdown =
                          row.opening_breakdown ??
                          row.opening_denominations ??
                          row.float_breakdown;

                        const denomItems = parseDenominationItems(closingBreakdown);
                        const floatItems = parseDenominationItems(openingBreakdown);

                        return (
                          <React.Fragment key={rowKey}>
                            <tr
                              className={`hover:bg-slate-50 dark:hover:bg-zinc-900/50 transition-colors ${
                                isExpanded ? 'bg-slate-50/80 dark:bg-zinc-900/80' : ''
                              }`}
                            >
                              <td className="p-2.5 font-mono text-xs font-bold text-[#123c73] dark:text-blue-400">
                                {row.session_number}
                              </td>
                              <td className="p-2.5 whitespace-nowrap text-slate-500">
                                {String(row.opened_at || '').slice(0, 16)}
                              </td>
                              <td className="p-2.5 whitespace-nowrap text-slate-500">
                                {row.closed_at
                                  ? String(row.closed_at).slice(0, 16)
                                  : 'In Progress'}
                              </td>
                              <td className="p-2.5 font-medium">
                                {row.opened_by_name || '-'}
                              </td>
                              <td className="p-2.5 font-medium">
                                {row.closed_by_name || '-'}
                              </td>
                              <td className="p-2.5 font-mono">
                                ₱{Number(row.opening_float || 0).toFixed(2)}
                              </td>
                              <td className="p-2.5 font-mono text-slate-600 dark:text-slate-300">
                                ₱{expectedVal}
                              </td>
                              <td className="p-2.5 font-bold">
                                {countedVal}
                              </td>
                              <td
                                className={`p-2.5 font-bold ${
                                  !isClosed
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : disc === 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : disc !== null && disc > 0
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {discLabel}
                              </td>
                              <td className="p-2.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSessionId(isExpanded ? null : rowKey)
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-heading font-bold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-zinc-700 transition-all cursor-pointer shadow-2xs active:scale-95"
                                  title="Toggle physical denomination breakdown drawer"
                                >
                                  <Banknote className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span>{denomItems.length > 0 ? `${denomItems.length} Denoms` : 'Details'}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3 text-slate-400" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3 text-slate-400" />
                                  )}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-slate-50/95 dark:bg-zinc-900/95 border-b border-slate-200 dark:border-zinc-800 animate-fadeIn">
                                <td colSpan={10} className="p-3 text-left">
                                  <div className="bg-white dark:bg-zinc-950 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 space-y-2.5 shadow-xs">
                                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2 flex-wrap gap-2">
                                      <div className="flex items-center gap-2">
                                        <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                                        <span className="font-heading font-bold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-100">
                                          Drawer Denomination Breakdown • Session {row.session_number}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                                        Counted: {countedVal}
                                      </span>
                                    </div>

                                    {denomItems.length > 0 ? (
                                      <div>
                                        <span className="text-[9px] uppercase font-heading font-bold text-slate-400 dark:text-slate-500 tracking-wider block mb-1.5">
                                          Counted Banknotes & Coins:
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                          {denomItems.map((item, dIdx) => (
                                            <div
                                              key={dIdx}
                                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-[10px] font-mono shadow-2xs"
                                            >
                                              <span className="font-bold text-slate-800 dark:text-slate-200">
                                                {item.label}
                                              </span>
                                              <span className="text-slate-400">×</span>
                                              <span className="font-extrabold text-blue-600 dark:text-blue-400">
                                                {item.count}
                                              </span>
                                              <span className="text-slate-400 text-[9px]">
                                                (₱{item.subtotal.toFixed(2)})
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="text-[10px] text-slate-500 italic py-1">
                                        No itemized physical cash denomination breakdown recorded for this session.
                                      </p>
                                    )}

                                    {floatItems.length > 0 && (
                                      <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
                                        <span className="text-[9px] uppercase font-heading font-bold text-slate-400 dark:text-slate-500 tracking-wider block mb-1">
                                          Opening Float Breakdown:
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                          {floatItems.map((item, fIdx) => (
                                            <div
                                              key={fIdx}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[9.5px] font-mono text-slate-600 dark:text-slate-300"
                                            >
                                              <span>{item.label} × {item.count}</span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}

                    {/* POS & INVENTORY TABLE PREVIEW */}
                    {reportType === 'sales' &&
                      liveSalesData.slice(0, 5).map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50 dark:hover:bg-zinc-900/50"
                        >
                          <td className="p-2.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                            {row.barcode}
                          </td>
                          <td className="p-2.5 font-bold">{row.name}</td>
                          <td className="p-2.5 font-mono">
                            ₱{row.price.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-extrabold text-emerald-600 dark:text-emerald-400">
                            {row.sold} units
                          </td>
                          <td className="p-2.5 font-bold">
                            ₱{row.revenue.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-mono">
                            {row.stock} in stock
                          </td>
                        </tr>
                      ))}

                    {/* ATTENDANCE PASSES TABLE PREVIEW */}
                    {reportType === 'attendance' &&
                      liveAttendanceData.slice(0, 5).map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50 dark:hover:bg-zinc-900/50"
                        >
                          <td className="p-2.5 font-bold">
                            {row.customer_name}
                          </td>
                          <td className="p-2.5">
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-[10px] font-bold">
                              {row.customer_type}
                            </span>
                          </td>
                          <td className="p-2.5 font-extrabold text-[#123c73] dark:text-blue-400">
                            {row.visits_count} visits
                          </td>
                          <td className="p-2.5 font-bold text-emerald-600 dark:text-emerald-400">
                            ₱{Number(row.total_fees || 0).toFixed(2)}
                          </td>
                          <td className="p-2.5 text-slate-500 whitespace-nowrap">
                            {String(row.latest_checkin).slice(0, 16)}
                          </td>
                          <td className="p-2.5 font-medium">
                            {formatPaymentWithRef(
                              row.payment_method,
                              row.gcash_ref_no
                            )}
                          </td>
                        </tr>
                      ))}

                    {/* SUBSCRIPTIONS TABLE PREVIEW */}
                    {reportType === 'subscriptions' &&
                      liveSubsData.slice(0, 5).map((row, idx) => {
                        const subRef =
                          row.reference_number ||
                          row.gcash_ref_no ||
                          row.payment_ref ||
                          row.payment_reference ||
                          row.reference_no ||
                          '';
                        return (
                          <tr
                            key={idx}
                            className="hover:bg-slate-50 dark:hover:bg-zinc-900/50"
                          >
                            <td className="p-2.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                              {row.receipt_number ||
                                `SUB-${String(row.id).slice(0, 6)}`}
                            </td>
                            <td className="p-2.5 font-bold">
                              {row.members?.full_name || 'Member'}
                            </td>
                            <td className="p-2.5 font-medium">
                              {row.plan_type
                                ? row.plan_type.toUpperCase()
                                : 'Monthly Pass'}
                            </td>
                            <td className="p-2.5 font-bold text-emerald-600 dark:text-emerald-400">
                              ₱{Number(row.price || 0).toFixed(2)}
                            </td>
                            <td className="p-2.5 text-slate-500">
                              {String(row.start_date || row.created_at).slice(
                                0,
                                10
                              )}
                            </td>
                            <td className="p-2.5 text-slate-500">
                              {String(row.end_date || 'Ongoing').slice(0, 10)}
                            </td>
                            <td className="p-2.5 font-medium">
                              {formatPaymentWithRef(
                                row.payment_method,
                                subRef
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {/* CONSOLIDATED FINANCIAL SUMMARY */}
                    {reportType === 'combined' &&
                      liveCombinedData.slice(0, 5).map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50 dark:hover:bg-zinc-900/50"
                        >
                          <td className="p-2.5 font-bold">{row.date}</td>
                          <td className="p-2.5 font-mono">
                            ₱{row.sales.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-mono">
                            ₱{row.logbook.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-mono">
                            ₱{row.subscription.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-bold text-emerald-600 dark:text-emerald-400">
                            ₱{row.totalRevenue.toFixed(2)}
                          </td>
                          <td className="p-2.5">
                            {row.transactionCount} transactions
                          </td>
                        </tr>
                      ))}

                    {/* BIR TAX & VAT JOURNAL PREVIEW */}
                    {reportType === 'bir' &&
                      computedBirRows.slice(0, 10).map((row) => (
                        <tr
                          key={row.id}
                          className={`hover:bg-slate-50 dark:hover:bg-zinc-900/50 ${
                            row.status === 'Voided' ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="p-2.5 font-mono text-xs font-bold text-[#123c73] dark:text-blue-400 whitespace-nowrap">
                            {row.orNumber}
                          </td>
                          <td className="p-2.5 text-slate-500 whitespace-nowrap">
                            {format(new Date(row.timestamp), 'yyyy-MM-dd HH:mm')}
                          </td>
                          <td className="p-2.5 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-bold">
                              {row.stream}
                            </span>
                          </td>
                          <td className="p-2.5 max-w-[200px] truncate">
                            <span className="font-bold">{row.description}</span>
                            <span className="text-slate-400 block text-[10px] truncate">
                              {row.customer}
                            </span>
                          </td>
                          <td className="p-2.5 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                row.status === 'Voided'
                                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="p-2.5 font-mono font-bold">
                            ₱{row.grossAmount.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-mono">
                            ₱{row.vatableSales.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-mono font-bold text-[#123c73] dark:text-blue-400">
                            ₱{row.outputVat.toFixed(2)}
                          </td>
                          <td className="p-2.5 font-medium whitespace-nowrap">
                            {row.paymentMethod}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
            </div>
          </div>
        </div>

        {/* ─── 3. DATE FILTERS & PRESETS ─── */}
        <div className="bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-200 dark:border-zinc-800 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-heading font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider">
              Date Filter Presets:
            </span>
            <div className="flex flex-wrap items-center gap-1.5 select-none">
              {[
                { id: 'today', label: 'Today' },
                { id: 'week', label: 'This Week' },
                { id: 'month', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
                { id: 'year', label: 'This Year' },
              ].map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => handleQuickPreset(preset.id as any)}
                  className="px-2.5 py-1 text-xs rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-white font-semibold outline-none focus:ring-1 focus:ring-[#123c73]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                End Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full text-xs p-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-white font-semibold outline-none focus:ring-1 focus:ring-[#123c73]"
              />
            </div>
          </div>
        </div>

        {/* ─── 4. SUMMARY METRIC ACCUMULATOR ─── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Matching Records
            </span>
            <div className="text-lg font-heading font-black text-slate-900 dark:text-white mt-0.5">
              {categoryStats.count} items
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50">
            <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">
              {categoryStats.label}
            </span>
            <div className="text-lg font-heading font-black text-[#123c73] dark:text-blue-300 mt-0.5">
              {formatPHP(categoryStats.totalValue)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50">
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
              Audit Scope
            </span>
            <div className="text-xs font-heading font-bold text-emerald-800 dark:text-emerald-300 mt-1 flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{categoryStats.secondary}</span>
            </div>
          </div>
        </div>

        {/* ─── 5. ACTION BUTTONS ─── */}
        <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <Button
            variant="secondary"
            onClick={onClose}
            className="w-full sm:w-auto text-xs py-3 px-4 cursor-pointer"
          >
            Close
          </Button>

          <button
            onClick={handleExportCSV}
            disabled={isExporting}
            className="w-full sm:w-auto text-xs py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs select-none disabled:opacity-50"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            <span>Export CSV (Excel Format)</span>
          </button>

          <button
            onClick={handleExportPDF}
            disabled={isExporting}
            className="w-full sm:w-auto text-xs py-3 px-4 rounded-xl bg-[#123c73] hover:bg-[#0d2e5a] text-white font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs select-none disabled:opacity-50"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>Download Official PDF</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
