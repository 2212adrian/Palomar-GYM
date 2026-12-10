// src/pages/sales/components/SalesRecycleBin.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  RotateCcw,
  Search,
  AlertCircle,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'react-toastify';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../../../lib/supabase/client';
import { logAudit } from '../../../lib/supabase/audit';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { useAuthStore } from '../../../stores/authStore';
import { isSuperAdmin } from '../../../constants/auth';
import {
  stagePendingTransaction,
  getDecryptedPendingTransactions,
} from '../../../lib/offlineVault';

interface SalesRecycleBinProps {
  isOpen: boolean;
  onClose: () => void;
  products: any[];
  onRestoreSuccess: () => void;
}

// 1-minute gap threshold defines consecutive actions
const CONSECUTIVE_GAP_LIMIT_MS = 1 * 60 * 1000;

// Helper to determine if a record is older than 24 hours
const isOlderThan24Hours = (dateString: string | null) => {
  if (!dateString) return false;
  const date = new Date(dateString);
  const now = new Date();
  return now.getTime() - date.getTime() > 24 * 60 * 60 * 1000;
};

// Formats timestamp cleanly into "01:07 PM"
const formatFriendlyTime = (dateString?: string | null) => {
  if (!dateString) return '';
  try {
    return format(new Date(dateString), 'hh:mm a');
  } catch {
    return '';
  }
};

// Clean non-technical reference badge
const formatReceiptTag = (receiptNo?: string | null) => {
  if (!receiptNo) return null;
  const cleanId = receiptNo.replace(/^TS-/, '');
  const shortTag = cleanId.length > 6 ? `#${cleanId.slice(-6)}` : `#${cleanId}`;

  return (
    <span
      title={`Full Receipt: ${receiptNo}`}
      className="text-[9px] font-mono text-slate-400 dark:text-zinc-500 bg-slate-200/60 dark:bg-zinc-800 px-1.5 py-0.5 rounded border border-slate-300/40 dark:border-white/5 select-none"
    >
      {shortTag}
    </span>
  );
};

export const SalesRecycleBin: React.FC<SalesRecycleBinProps> = ({
  isOpen,
  onClose,
  products: parentProducts,
  onRestoreSuccess,
}) => {
  const { user, profile } = useAuthStore() as any;
  const isAdmin = useMemo(() => {
    if (isSuperAdmin(user?.email)) return true;
    const roleStr = (
      profile?.role ||
      user?.user_metadata?.role ||
      user?.app_metadata?.role ||
      ''
    ).toLowerCase();
    return roleStr === 'admin' || roleStr === 'superadmin';
  }, [user, profile]);

  const [deletedTransactions, setDeletedTransactions] = useState<any[]>([]);
  const [dbProducts, setDbProducts] = useState<any[]>(parentProducts);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState('');
  const [expandedStackKeys, setExpandedStackKeys] = useState<Set<string>>(
    new Set()
  );

  // Local pagination parameters (5 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  useEffect(() => {
    setDbProducts(parentProducts);
  }, [parentProducts]);

  // Fetch soft-deleted records with resilient offline caching & sync awareness
  const fetchDeletedTransactions = async () => {
    if (!isAdmin) return;
    setLoading(true);
    const recycleCacheKey = 'sales_recycle_bin_cache';
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;

    try {
      let rawData: any[] | null = null;

      if (isOnline) {
        try {
          const { data, error } = await supabase
            .from('sales')
            .select('*')
            .not('deleted_at', 'is', null)
            .order('deleted_at', { ascending: false });

          if (!error && data) {
            rawData = data;
            try {
              localStorage.setItem(recycleCacheKey, JSON.stringify(data));
            } catch {}
          }
        } catch {
          // Fall through to offline cache
        }

        try {
          const { data: latestProducts, error: prodError } = await supabase
            .from('products')
            .select('*')
            .is('deleted_at', null);

          if (!prodError && latestProducts) {
            setDbProducts(latestProducts);
          }
        } catch {}
      }

      if (!rawData) {
        const cachedRaw = localStorage.getItem(recycleCacheKey);
        if (cachedRaw) {
          try {
            rawData = JSON.parse(cachedRaw);
          } catch {}
        }
      }

      if (!rawData) {
        rawData = [];
      }

      const cachedProds =
        localStorage.getItem('products_sanitized_list') ||
        sessionStorage.getItem('products_sanitized_list');
      if (cachedProds && (!isOnline || dbProducts.length === 0)) {
        try {
          const parsedProds = JSON.parse(cachedProds);
          if (Array.isArray(parsedProds) && parsedProds.length > 0) {
            setDbProducts(parsedProds);
          }
        } catch {}
      }

      let pendingRestoredIds = new Set<string>();
      try {
        const pendingItems = await getDecryptedPendingTransactions();
        pendingItems
          .filter((i) => i.type === 'sale_restore' && i.status === 'pending')
          .forEach((i) => {
            const sid = i.payload?.saleId || i.payload?.id;
            if (sid) pendingRestoredIds.add(String(sid));
          });
      } catch {}

      const mapped = (rawData || [])
        .filter((t: any) => !pendingRestoredIds.has(String(t.id)))
        .map((t: any) => ({
          ...t,
          id: String(t.id),
          productName: t.product_name,
          totalAmount: Number(t.total_amount || 0),
          archivedAt: t.deleted_at,
          items: t.items || [],
          paymentMethod: t.payment_method,
        }));

      setDeletedTransactions(mapped);
    } catch (err) {
      console.error('Error fetching soft-deleted transactions:', err);
      toast.error('Failed to load transaction data from Recycle Bin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && isAdmin) {
      fetchDeletedTransactions();
      setSelectedIds([]);
      setCurrentPage(1);
      setSearchQuery('');
    }
  }, [isOpen, isAdmin]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  // Real-time calculation of countdown remaining until 12:00 AM Manila Time (GMT+8)
  useEffect(() => {
    if (!isOpen) return;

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

    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      updateCountdown();
    };

    updateCountdown();
    const interval = setInterval(tick, 1000);
    const onVisibility = () => {
      if (!document.hidden) updateCountdown();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isOpen]);

  const getRestorationStatus = (tx: any) => {
    const isExpired = isOlderThan24Hours(tx.archivedAt);

    let hasOutOfStock = false;
    let hasInsufficientStock = false;
    let productNotFound = false;

    if (tx.items && Array.isArray(tx.items) && tx.items.length > 0) {
      for (const item of tx.items) {
        const pId = item.productId || item.product_id || item.id;
        if (!pId) continue;
        const product = dbProducts.find(
          (p: any) => String(p.id) === String(pId)
        );

        if (!product) {
          if (dbProducts.length > 0) {
            productNotFound = true;
          }
        } else if (product.has_stock_limit) {
          const availableStock = Number(product.stock_quantity ?? 0);
          const reqQty = Number(item.quantity || 1);
          if (availableStock === 0) {
            hasOutOfStock = true;
          } else if (availableStock < reqQty) {
            hasInsufficientStock = true;
          }
        }
      }
    }

    const cannotRestore =
      isExpired || hasOutOfStock || hasInsufficientStock || productNotFound;

    return {
      isExpired,
      hasOutOfStock,
      hasInsufficientStock,
      productNotFound,
      cannotRestore,
    };
  };

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return deletedTransactions.filter((t: any) => {
      return (
        String(t.id || '')
          .toLowerCase()
          .includes(q) ||
        String(t.productName || '')
          .toLowerCase()
          .includes(q) ||
        String(t.paymentMethod || '')
          .toLowerCase()
          .includes(q) ||
        String(t.receipt_no || '')
          .toLowerCase()
          .includes(q) ||
        (t.reference_number &&
          String(t.reference_number).toLowerCase().includes(q))
      );
    });
  }, [deletedTransactions, searchQuery]);

  const groupedTransactions = useMemo(() => {
    let currentGroupId = 0;
    let prevTime: number | null = null;

    return filteredTransactions.map((tx, idx) => {
      const timeSource = tx.archivedAt;
      const currentTime = timeSource ? new Date(timeSource).getTime() : 0;

      if (idx > 0 && prevTime !== null && currentTime !== 0) {
        const diffMs = prevTime - currentTime;
        if (diffMs > CONSECUTIVE_GAP_LIMIT_MS) {
          currentGroupId++;
        }
      }

      prevTime = currentTime !== 0 ? currentTime : prevTime;
      return { ...tx, groupId: `group-${currentGroupId}` };
    });
  }, [filteredTransactions]);

  const groupMeta = useMemo(() => {
    const meta: { [groupId: string]: { ids: string[]; label: string } } = {};

    groupedTransactions.forEach((tx) => {
      if (!meta[tx.groupId]) {
        meta[tx.groupId] = { ids: [], label: '' };
      }
      meta[tx.groupId].ids.push(tx.id);
    });

    Object.keys(meta).forEach((groupId) => {
      const groupTxs = groupedTransactions.filter((t) => t.groupId === groupId);
      const times = groupTxs
        .map((t) => t.archivedAt)
        .filter(Boolean)
        .map((t) => new Date(t).getTime());

      if (times.length > 0) {
        const maxTime = Math.max(...times);
        const minTime = Math.min(...times);
        const formatTime = (ms: number) => format(new Date(ms), 'hh:mm a');

        if (formatTime(maxTime) === formatTime(minTime)) {
          meta[groupId].label = `Batch at ${formatTime(maxTime)}`;
        } else {
          meta[groupId].label =
            `Batch: ${formatTime(minTime)} - ${formatTime(maxTime)}`;
        }
      } else {
        meta[groupId].label = 'Consecutive Batch';
      }
    });

    return meta;
  }, [groupedTransactions]);

  // Group identical deleted items together within batches so repeated sales form clean expandable stacks
  const stackedTransactions = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        groupId: string;
        productName: string;
        isGroup: boolean;
        totalAmount: number;
        latestArchivedAt: string;
        items: any[];
      }
    >();

    groupedTransactions.forEach((tx) => {
      const pName = (tx.productName || 'Sale Transaction').trim();
      const key = `${tx.groupId}_${pName.toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          groupId: tx.groupId,
          productName: pName,
          isGroup: false,
          totalAmount: 0,
          latestArchivedAt: tx.archivedAt,
          items: [],
        });
      }
      const stack = map.get(key)!;
      stack.items.push(tx);
      stack.totalAmount += Number(tx.totalAmount || 0);
      stack.isGroup = stack.items.length > 1;
      if (
        new Date(tx.archivedAt).getTime() >
        new Date(stack.latestArchivedAt).getTime()
      ) {
        stack.latestArchivedAt = tx.archivedAt;
      }
    });

    return Array.from(map.values());
  }, [groupedTransactions]);

  const totalItems = stackedTransactions.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const clampedPage = Math.min(Math.max(currentPage, 1), totalPages);

  const paginatedStacks = useMemo(() => {
    const startIdx = (clampedPage - 1) * itemsPerPage;
    return stackedTransactions.slice(startIdx, startIdx + itemsPerPage);
  }, [stackedTransactions, clampedPage]);

  const toggleStackExpansion = (key: string) => {
    setExpandedStackKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const isStackFullySelected = (stack: any) => {
    const restorable = stack.items.filter(
      (i: any) => !getRestorationStatus(i).cannotRestore
    );
    if (restorable.length === 0) return false;
    return restorable.every((i: any) => selectedIds.includes(i.id));
  };

  const handleStackSelect = (stack: any) => {
    const restorable = stack.items.filter(
      (i: any) => !getRestorationStatus(i).cannotRestore
    );
    const allSelected = isStackFullySelected(stack);
    const ids = restorable.map((i: any) => i.id);

    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const startIndex = (clampedPage - 1) * itemsPerPage;

  const handleBulkRestore = async (selectedList: any[]) => {
    if (!isAdmin) {
      toast.error('Restricted: Only Administrators can restore deleted sales.');
      return;
    }
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    let latestProds = dbProducts;

    if (isOnline) {
      try {
        const { data: refreshedProds } = await supabase
          .from('products')
          .select('*')
          .is('deleted_at', null);
        if (refreshedProds) {
          latestProds = refreshedProds;
          setDbProducts(refreshedProds);
        }
      } catch {
        // continue with existing dbProducts
      }
    }

    const restorableList = selectedList.filter((t: any) => {
      const isExpired = isOlderThan24Hours(t.archivedAt);
      if (isExpired) return false;

      if (t.items && Array.isArray(t.items) && t.items.length > 0) {
        for (const item of t.items) {
          const pId = item.productId || item.product_id || item.id;
          if (!pId) continue;
          const prod = latestProds.find(
            (p: any) => String(p.id) === String(pId)
          );
          if (
            prod &&
            prod.has_stock_limit &&
            Number(prod.stock_quantity ?? 0) < Number(item.quantity || 1)
          ) {
            return false;
          }
        }
      }
      return true;
    });

    if (restorableList.length === 0) {
      toast.error(
        'Cannot restore: Selected item(s) exceed available product stock. Please restock before restoring.'
      );
      return;
    }

    setLoading(true);

    const selectedTxIds = restorableList.map((t: any) => String(t.id));
    const sessionStore = useCashSessionStore.getState();
    const authStore = useAuthStore.getState();
    const currentSessionId = sessionStore.activeSession?.id || sessionStore.getLastKnownSessionId();
    const currentProcessor = authStore.profile?.username || authStore.user?.email?.split('@')[0] || 'Staff';

    if (!isOnline) {
      if (!sessionStore.canProcessOfflineTransactions() && !sessionStore.isSessionOpen) {
        toast.error('Cannot restore while offline: Cash drawer session is closed.');
        setLoading(false);
        return;
      }

      try {
        for (const tx of restorableList) {
          await stagePendingTransaction({
            type: 'sale_restore',
            cashSessionId: currentSessionId || '',
            userId: authStore.user?.id || 'offline_cashier',
            userName: currentProcessor,
            payload: {
              saleId: tx.id,
              productName: tx.productName || tx.product_name,
              totalAmount: Number(tx.totalAmount || tx.total_amount || 0),
              items: tx.items || [],
              paymentMethod: tx.paymentMethod || tx.payment_method,
              receipt_no: tx.receipt_no,
              restoredAt: new Date().toISOString(),
            },
          });
        }

        // Deduct inventory stock locally so other offline sales/restores reflect accurate availability
       setDbProducts((prev) => {
        const updated = prev.map((p) => {
          let deduction = 0;
          restorableList.forEach((tx) => {
            (tx.items || []).forEach((item: any) => {
              const pId = item.productId || item.product_id || item.id;
              if (String(pId) === String(p.id) && p.has_stock_limit) {
                deduction += Number(item.quantity || 1);
              }
            });
          });
          if (deduction > 0) {
            return { ...p, stock_quantity: Math.max(0, (p.stock_quantity ?? 0) - deduction) };
          }
          return p;
        });
        try {
          localStorage.setItem('products_sanitized_list', JSON.stringify(updated));
          sessionStorage.setItem('products_sanitized_list', JSON.stringify(updated));
        } catch {}
        return updated;
      });

        // Update recycle bin cache
        try {
          const cachedRecycleRaw = localStorage.getItem('sales_recycle_bin_cache');
          if (cachedRecycleRaw) {
            const cachedList = JSON.parse(cachedRecycleRaw);
            const remainingCached = cachedList.filter((item: any) => !selectedTxIds.includes(String(item.id)));
            localStorage.setItem('sales_recycle_bin_cache', JSON.stringify(remainingCached));
          }
        } catch {}

        // Add restored sales back into active sales session cache
        try {
          const todayDateStr = format(new Date(), 'yyyy-MM-dd');
          const salesCacheKey = `sales_sanitized_${todayDateStr}_v3`;
          const activeSalesRaw = sessionStorage.getItem(salesCacheKey) || localStorage.getItem(salesCacheKey);
          const activeList = activeSalesRaw ? JSON.parse(activeSalesRaw) : [];
          const restoredEntries = restorableList.map((tx) => ({
            ...tx,
            deleted_at: null,
            deleted_by: null,
            sync_status: 'pending',
          }));
          const merged = [...restoredEntries, ...activeList];
          sessionStorage.setItem(salesCacheKey, JSON.stringify(merged));
          localStorage.setItem(salesCacheKey, JSON.stringify(merged));
        } catch {}

        setSelectedIds((prev) => prev.filter((id) => !selectedTxIds.includes(id)));
        setDeletedTransactions((prev) => prev.filter((t) => !selectedTxIds.includes(String(t.id))));

        toast.info(
          `Restored ${restorableList.length} transaction(s) offline. Secured in vault and queued for cloud sync.`,
          { toastId: 'offline-restore-success' }
        );

        onRestoreSuccess();
        window.dispatchEvent(new CustomEvent('palomar:sync-updated'));
        setLoading(false);
        return;
      } catch (vaultErr: any) {
        console.error('Failed to stage offline restore:', vaultErr);
        toast.error(`Offline restoration failed: ${vaultErr.message}`);
        setLoading(false);
        return;
      }
    }

    try {
      const { error: restoreError } = await supabase
        .from('sales')
        .update({
          deleted_at: null,
          deleted_by: null,
        })
        .in('id', selectedTxIds);

      if (restoreError) throw restoreError;

      for (const tx of restorableList) {
        const itemsList =
          tx.items
            ?.map(
              (i: any) => `${i.productName || i.product_name} (${i.quantity}x)`
            )
            .join(', ') ||
          tx.productName ||
          tx.product_name;
        const auditDetails = `Restored sale transaction (₱${Number(tx.totalAmount || tx.total_amount || 0).toFixed(2)} via ${tx.paymentMethod || tx.payment_method || 'Cash'}) from Recycle Bin back to ledger — Items: ${itemsList}`;

        await logAudit('SALE_RESTORED', auditDetails, tx.id);
      }

      // Update cached recycle bin
      try {
        const cachedRecycleRaw = localStorage.getItem('sales_recycle_bin_cache');
        if (cachedRecycleRaw) {
          const cachedList = JSON.parse(cachedRecycleRaw);
          const remainingCached = cachedList.filter((item: any) => !selectedTxIds.includes(String(item.id)));
          localStorage.setItem('sales_recycle_bin_cache', JSON.stringify(remainingCached));
        }
      } catch {}

      setSelectedIds((prev) =>
        prev.filter((id) => !selectedTxIds.includes(id))
      );
      onRestoreSuccess();
      toast.success(
        `Successfully restored ${restorableList.length} transaction(s) back to the sales ledger.`
      );
      await fetchDeletedTransactions();
    } catch (err: any) {
      console.error('Error executing database restoration:', err);
      toast.error(err?.message || 'Failed to complete transaction database restoration.');
      await fetchDeletedTransactions();
    } finally {
      setLoading(false);
    }
  };

  const handleRowSelect = (id: string, canBeRestored: boolean) => {
    if (!canBeRestored) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const isGroupFullySelected = (groupId: string) => {
    const groupItemIds = (groupMeta[groupId]?.ids || []).filter((id) => {
      const tx = deletedTransactions.find((t) => t.id === id);
      return tx && !getRestorationStatus(tx).cannotRestore;
    });
    if (groupItemIds.length === 0) return false;
    return groupItemIds.every((id) => selectedIds.includes(id));
  };

  const handleGroupSelect = (groupId: string) => {
    const groupItemIds = (groupMeta[groupId]?.ids || []).filter((id) => {
      const tx = deletedTransactions.find((t) => t.id === id);
      return tx && !getRestorationStatus(tx).cannotRestore;
    });
    const allSelected =
      groupItemIds.length > 0 &&
      groupItemIds.every((id) => selectedIds.includes(id));

    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !groupItemIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...groupItemIds])));
    }
  };

  const handleToggleSelectAll = () => {
    const currentPageIds = paginatedStacks
      .flatMap((s) => s.items)
      .filter((t: any) => !getRestorationStatus(t).cannotRestore)
      .map((t: any) => t.id);
    const allSelectedOnPage =
      currentPageIds.length > 0 &&
      currentPageIds.every((id) => selectedIds.includes(id));

    if (allSelectedOnPage) {
      setSelectedIds((prev) =>
        prev.filter((id) => !currentPageIds.includes(id))
      );
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...currentPageIds]))
      );
    }
  };

  const isSelectionActive = selectedIds.length > 0;
  let lastGroupTracker: string | null = null;

  const currentPageTransactions = paginatedStacks.flatMap((s) => s.items);
  const restorableTransactionsOnPage = currentPageTransactions.filter(
    (t: any) => !getRestorationStatus(t).cannotRestore
  );
  const isAllOnPageSelected =
    restorableTransactionsOnPage.length > 0 &&
    restorableTransactionsOnPage.every((t: any) => selectedIds.includes(t.id));

  if (!isOpen || !isAdmin) return null;

  return createPortal(
    <div className="fixed inset-0 z-9999 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-fade-in font-body text-xs text-left">
      <div onClick={onClose} className="absolute inset-0" />
      <div className="relative bg-slate-50 dark:bg-[#17191c] border border-slate-200 dark:border-white/10 rounded-3xl w-full max-w-md shadow-2xl z-10 flex flex-col max-h-[85vh] sm:max-h-[90vh] overflow-hidden">
        {/* Pinned Header */}
        <div className="p-5 pb-3 border-b border-(--border-color) flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2 pr-2 min-w-0">
            <h3 className="font-heading tracking-widest uppercase text-base text-slate-900 dark:text-white truncate">
              Daily Recycle Bin
            </h3>
            {countdown && (
              <span className="text-[10px] font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                Shift Active
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-(--bg-page) border border-(--border-color) text-slate-400 hover:text-(--color-text) cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-5 pt-3 space-y-3 min-h-0">
          <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-start gap-2.5 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span>
              <strong className="font-bold">Notice:</strong> Items in the Recycle Bin are only retained during the active cash session. After this period, they will be permanently deleted and cannot be restored.
            </span>
          </div>

          <div className="field-wrap">
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              placeholder=" "
              disabled={loading}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="field-input pr-10"
            />
            <label className="field-label flex items-center gap-1.5 text-slate-500 dark:text-slate-400 uppercase tracking-widest text-[9px]">
              <Search className="w-3.5 h-3.5" />
              <span>Search Deletions...</span>
            </label>
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
              >
                CLEAR
              </button>
            )}
          </div>

          {totalItems > 0 && (
            <div className="flex justify-between items-center bg-slate-100 dark:bg-zinc-900 border border-(--border-color) rounded-xl px-3 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider select-none">
              <button
                onClick={handleToggleSelectAll}
                disabled={loading || restorableTransactionsOnPage.length === 0}
                className="flex items-center gap-2 cursor-pointer hover:opacity-85 text-left disabled:opacity-50"
              >
                {isAllOnPageSelected ? (
                  <CheckSquare className="w-4 h-4 text-[var(--color-primary-light)] shrink-0" />
                ) : (
                  <Square className="w-4 h-4 shrink-0" />
                )}
                <span>Select All on Page</span>
              </button>
              <span>{selectedIds.length} Selected</span>
            </div>
          )}

          <div className="space-y-3">
            {loading ? (
              <div className="space-y-3">
                {[...Array(3)].map((_, i) => (
                  <div
                    key={i}
                    className="p-3 bg-slate-100/50 dark:bg-zinc-900/50 border border-(--border-color) rounded-xl animate-pulse flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-4.5 h-4.5 bg-slate-200 dark:bg-zinc-800 rounded shrink-0" />
                      <div className="min-w-0 flex-1 space-y-2 text-left">
                        <div className="h-3.5 bg-slate-200 dark:bg-zinc-800 rounded w-1/2" />
                        <div className="h-2.5 bg-slate-200 dark:bg-zinc-800 rounded w-1/3" />
                      </div>
                    </div>
                    <div className="h-6 bg-slate-200 dark:bg-zinc-800 rounded w-12 shrink-0" />
                  </div>
                ))}
              </div>
            ) : paginatedStacks.length > 0 ? (
              paginatedStacks.map((stack) => {
                const showGroupHeading = stack.groupId !== lastGroupTracker;
                lastGroupTracker = stack.groupId;
                const isExpanded = expandedStackKeys.has(stack.key);
                const stackSelected = isStackFullySelected(stack);
                const restorableItems = stack.items.filter(
                  (i: any) => !getRestorationStatus(i).cannotRestore
                );

                return (
                  <div key={stack.key} className="space-y-1.5 animate-fade-in">
                    {showGroupHeading && (
                      <div className="flex items-center justify-between border-b border-(--border-color) pt-4 pb-1.5 select-none">
                        <button
                          type="button"
                          disabled={
                            loading ||
                            (groupMeta[stack.groupId]?.ids || []).every(
                              (id) => {
                                const item = deletedTransactions.find(
                                  (t) => t.id === id
                                );
                                return (
                                  item &&
                                  getRestorationStatus(item).cannotRestore
                                );
                              }
                            )
                          }
                          onClick={() => handleGroupSelect(stack.groupId)}
                          className="flex items-center gap-2 cursor-pointer hover:opacity-80 text-left disabled:opacity-50"
                        >
                          {isGroupFullySelected(stack.groupId) ? (
                            <CheckSquare className="w-4 h-4 text-[var(--color-primary-light)] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 dark:text-zinc-600 shrink-0" />
                          )}
                          <span className="text-[9px] font-heading tracking-widest text-[var(--color-primary-light)] uppercase font-bold">
                            {groupMeta[stack.groupId]?.label}
                          </span>
                        </button>
                        <span className="text-[9px] text-slate-400 font-medium font-mono">
                          ({groupMeta[stack.groupId]?.ids.length} item
                          {groupMeta[stack.groupId]?.ids.length !== 1 && 's'})
                        </span>
                      </div>
                    )}

                    {stack.isGroup ? (
                      /* Stacked Group Card for multiple identical deleted sales */
                      <div className="border border-(--border-color) bg-slate-50 dark:bg-zinc-900/90 rounded-2xl overflow-hidden transition-all shadow-xs">
                        <div
                          onClick={() => handleStackSelect(stack)}
                          className={`p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            stackSelected
                              ? 'bg-blue-500/10'
                              : 'hover:bg-slate-100 dark:hover:bg-zinc-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={stackSelected}
                              onChange={() => {}}
                              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-(--color-primary)"
                            />
                            <div className="min-w-0 flex-1 text-left">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[11px] text-(--color-text) truncate">
                                  {stack.productName}
                                </span>
                                <span className="px-2 py-0.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/30 rounded-full text-[9px] font-bold uppercase flex items-center gap-1">
                                  <Layers className="w-2.5 h-2.5" />
                                  <span>×{stack.items.length} items</span>
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-1 flex items-center gap-2 flex-wrap">
                                <span>{stack.items.length} records</span>
                                {stack.totalAmount > 0 && (
                                  <span className="font-bold text-slate-600 dark:text-slate-300">
                                    Total: ₱{stack.totalAmount.toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={loading || restorableItems.length === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleBulkRestore(restorableItems);
                              }}
                              className="py-1.5 px-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-heading text-[8px] tracking-wider uppercase font-bold cursor-pointer disabled:opacity-50 transition-all shadow-xs"
                            >
                              Restore All ({restorableItems.length})
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStackExpansion(stack.key);
                              }}
                              className="w-7 h-7 aspect-square p-0 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full hover:bg-slate-200/60 dark:hover:bg-zinc-800 cursor-pointer shrink-0 transition-colors"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Accordion Sub-Items List */}
                        {isExpanded && (
                          <div className="border-t border-(--border-color) bg-white/50 dark:bg-zinc-950/40 divide-y divide-(--border-color)">
                            {stack.items.map((subTx: any) => {
                              const isSubSelected = selectedIds.includes(
                                subTx.id
                              );
                              const {
                                isExpired,
                                hasOutOfStock,
                                hasInsufficientStock,
                                cannotRestore,
                              } = getRestorationStatus(subTx);

                              const timeStr = formatFriendlyTime(
                                subTx.archivedAt || subTx.created_at
                              );

                              return (
                                <div
                                  key={subTx.id}
                                  onClick={() =>
                                    !loading &&
                                    !cannotRestore &&
                                    handleRowSelect(subTx.id, !cannotRestore)
                                  }
                                  className={`p-2.5 pl-8 flex items-center justify-between gap-3 cursor-pointer text-[10px] transition-colors ${
                                    isSubSelected
                                      ? 'bg-blue-500/10'
                                      : cannotRestore
                                        ? 'opacity-60 cursor-not-allowed'
                                        : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      disabled={loading || cannotRestore}
                                      checked={isSubSelected && !cannotRestore}
                                      onChange={() =>
                                        handleRowSelect(
                                          subTx.id,
                                          !cannotRestore
                                        )
                                      }
                                      className="w-3.5 h-3.5 rounded text-blue-600 cursor-pointer accent-(--color-primary)"
                                    />
                                    <div className="min-w-0 text-left">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                                          ₱{subTx.totalAmount.toFixed(2)}
                                        </span>
                                        <span className="text-slate-300 dark:text-zinc-700">
                                          •
                                        </span>
                                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                          {subTx.paymentMethod || 'Cash'}
                                        </span>
                                        {timeStr && (
                                          <>
                                            <span className="text-slate-300 dark:text-zinc-700">
                                              •
                                            </span>
                                            <span className="text-slate-400">
                                              {timeStr}
                                            </span>
                                          </>
                                        )}
                                        {formatReceiptTag(subTx.receipt_no)}
                                        {cannotRestore && (
                                          <span className="text-[9px] text-rose-500 font-bold ml-1">
                                            {isExpired
                                              ? '(Expired > 24h)'
                                              : hasOutOfStock
                                                ? '(Out of Stock)'
                                                : hasInsufficientStock
                                                  ? '(Low Stock)'
                                                  : '(Missing Catalog Item)'}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  {!cannotRestore && (
                                    <button
                                      type="button"
                                      disabled={loading}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleBulkRestore([subTx]);
                                      }}
                                      className="py-1 px-2 bg-emerald-500/80 hover:bg-emerald-600 text-white rounded font-heading text-[8px] tracking-wider uppercase font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      Restore
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Single Record (Clean Non-Technical Info) */
                      (() => {
                        const tx = stack.items[0];
                        const isSelected = selectedIds.includes(tx.id);
                        const {
                          isExpired,
                          hasOutOfStock,
                          hasInsufficientStock,
                          productNotFound,
                          cannotRestore,
                        } = getRestorationStatus(tx);

                        const timeStr = formatFriendlyTime(
                          tx.archivedAt || tx.created_at
                        );

                        return (
                          <div
                            onClick={() =>
                              !loading &&
                              !cannotRestore &&
                              handleRowSelect(tx.id, !cannotRestore)
                            }
                            className={`p-3 border rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-all ${
                              isSelected
                                ? 'bg-blue-500/10 border-blue-500'
                                : cannotRestore
                                  ? 'bg-slate-200/50 dark:bg-zinc-950/50 border-dashed border-slate-300 dark:border-zinc-800 opacity-60 cursor-not-allowed'
                                  : 'bg-slate-50 hover:bg-slate-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 border-(--border-color)'
                            } ${loading ? 'opacity-60 cursor-not-allowed' : ''}`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  disabled={loading || cannotRestore}
                                  checked={isSelected && !cannotRestore}
                                  onChange={() =>
                                    handleRowSelect(tx.id, !cannotRestore)
                                  }
                                  className="w-4.5 h-4.5 rounded border-slate-300 dark:border-white/10 text-blue-600 cursor-pointer accent-(--color-primary) disabled:opacity-40 disabled:cursor-not-allowed"
                                />
                              </div>
                              <div className="min-w-0 text-left">
                                <span className="font-bold block text-[11px] text-(--color-text) truncate">
                                  {tx.productName}
                                </span>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                                  <span className="font-bold text-slate-700 dark:text-slate-200 font-mono">
                                    ₱{tx.totalAmount.toFixed(2)}
                                  </span>
                                  <span className="text-slate-300 dark:text-zinc-700">
                                    •
                                  </span>
                                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                    {tx.paymentMethod || 'Cash'}
                                  </span>
                                  {timeStr && (
                                    <>
                                      <span className="text-slate-300 dark:text-zinc-700">
                                        •
                                      </span>
                                      <span>{timeStr}</span>
                                    </>
                                  )}
                                  {formatReceiptTag(tx.receipt_no)}
                                  {isExpired && (
                                    <span className="text-rose-500 dark:text-rose-400 font-bold">
                                      (Locked - Older than 24h)
                                    </span>
                                  )}
                                  {!isExpired && hasOutOfStock && (
                                    <span className="text-rose-500 dark:text-rose-400 font-bold">
                                      (Out of Stock)
                                    </span>
                                  )}
                                  {!isExpired &&
                                    !hasOutOfStock &&
                                    hasInsufficientStock && (
                                      <span className="text-amber-500 dark:text-amber-400 font-bold">
                                        (Low Stock)
                                      </span>
                                    )}
                                  {!isExpired && productNotFound && (
                                    <span className="text-stone-500 dark:text-stone-400 font-bold">
                                      (Missing Catalog Item)
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            {cannotRestore ? (
                              <span
                                className={`py-1.5 px-3 rounded-lg font-heading text-[8px] tracking-wider uppercase font-bold shrink-0 border ${
                                  isExpired
                                    ? 'bg-slate-300 dark:bg-zinc-800 text-slate-600 dark:text-slate-400 border-slate-400/20'
                                    : hasOutOfStock
                                      ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                                      : hasInsufficientStock
                                        ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                        : 'bg-stone-500/10 text-stone-500 border-stone-500/20'
                                }`}
                              >
                                {isExpired
                                  ? 'Expired'
                                  : hasOutOfStock
                                    ? 'Out of Stock'
                                    : hasInsufficientStock
                                      ? 'Low Stock'
                                      : 'Missing Prod'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleBulkRestore([tx]);
                                }}
                                className="py-1.5 px-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg font-heading text-[8px] tracking-wider uppercase cursor-pointer font-bold shrink-0 shadow-sm"
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                );
              })
            ) : (
              <div className="text-center py-12 text-slate-400 border border-dashed border-(--border-color) rounded-2xl flex flex-col items-center justify-center space-y-3">
                <ShoppingBag className="w-8 h-8 animate-pulse text-slate-500" />
                <div>
                  <h4 className="font-heading text-sm uppercase tracking-widest text-(--color-text)">
                    No deletions found
                  </h4>
                  <p className="text-[10px] font-sans mt-0.5 text-slate-500">
                    Recycle Bin is completely clear.
                  </p>
                </div>
              </div>
            )}
          </div>

          {totalItems > 0 && totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-2 text-[10px] font-body">
              <span className="text-slate-500">
                Showing{' '}
                <span className="font-semibold text-(--color-text)">
                  {startIndex + 1}
                </span>{' '}
                to{' '}
                <span className="font-semibold text-(--color-text)">
                  {Math.min(startIndex + itemsPerPage, totalItems)}
                </span>{' '}
                of{' '}
                <span className="font-semibold text-(--color-text)">
                  {totalItems}
                </span>{' '}
                entries
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((prev) => Math.max(prev - 1, 1))
                  }
                  disabled={clampedPage === 1 || loading}
                  className="border border-(--border-color) rounded-full hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer inline-flex items-center justify-center h-7 w-7"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                  (page) => (
                    <button
                      key={page}
                      type="button"
                      disabled={loading}
                      onClick={() => setCurrentPage(page)}
                      className={`h-7 w-7 rounded-lg font-mono font-bold transition-all cursor-pointer text-[10px] disabled:opacity-50 ${
                        clampedPage === page
                          ? 'bg-(--color-primary) text-white'
                          : 'border border-(--border-color) text-slate-700 dark:text-slate-355 hover:bg-slate-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {page}
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((prev) => Math.min(prev + 1, totalPages))
                  }
                  disabled={clampedPage === totalPages || loading}
                  className="border border-(--border-color) rounded-full hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer inline-flex items-center justify-center h-7 w-7"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Pinned Selection Action Bar - Stays firmly in spot without being affected by scroll */}
        <AnimatePresence>
          {isSelectionActive && (
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 15 }}
              className="p-4 border-t border-(--border-color) bg-white/95 dark:bg-[#17191c]/95 backdrop-blur-md flex gap-2 w-full shrink-0 shadow-lg z-10"
            >
              <button
                type="button"
                disabled={loading}
                onClick={() => setSelectedIds([])}
                className="flex-1 py-2.5 border border-(--border-color) bg-(--bg-card) text-slate-500 rounded-xl text-[10px] font-heading tracking-widest uppercase cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors font-black disabled:opacity-50"
              >
                Deselect All
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  handleBulkRestore(
                    deletedTransactions.filter((t) =>
                      selectedIds.includes(t.id)
                    )
                  )
                }
                className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-heading tracking-widest uppercase cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-md font-black disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Restore Selected ({selectedIds.length})</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>,
    document.body
  );
};
