// src/pages/sales/Products.tsx
import React, {
  useState,
  useEffect,
  useContext,
  useRef,
  useMemo,
  useCallback,
  useDeferredValue,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase/client';
import { logAudit } from '../../lib/supabase/audit';
import { Table } from '../../components/ui/Table';
import type { Column } from '../../components/ui/Table';
import { compressImage } from '../../lib/imageCompressor';
import { useResponsiveItemsPerPage } from '../../lib/useResponsiveItemsPerPage';
import { toast } from 'react-toastify';
import { isSuperAdmin } from '../../constants/auth';
import { useNavbarStore } from '../../stores/useNavbarStore';
import { useNotificationStore } from '../../stores/useNotificationStore';
import { useModalDraftStore } from '../../stores/useModalDraftStore';
import { stagePendingTransaction } from '../../lib/offlineVault';
import {
  getCachedImageUrl,
  prefetchProductImages,
  useCachedImage,
} from '../../lib/cacheUtils';
// Component imports
import { BarcodeComponent } from './components/BarcodeComponent';
import { ProductBulkActions } from './components/ProductBulkActions';
import { ProductFormModal } from './components/ProductFormModal';

// Redesigned Spreadsheet Bulk Editor import
import { BulkEditModal } from './components/BulkEditModal';
import { RestockProductsModal } from './components/RestockProductsModal';
import { StockMovementHistoryModal } from './components/StockMovementHistoryModal';

// Barcode Printing Module imports
import { BarcodePrintModal } from './components/barcode/BarcodePrintModal';
import type { PrintableItem } from './utils/barcodePdfHelper';

// Product Restoration Recovery Bin import
import { ProductRecoveryModal } from './components/ProductRecycleBin';
import { IndicationGuideBanner } from '../../components/guide/IndicationGuideBanner';
import { MobileSwipeCard } from '../../components/ui/MobileSwipeCard';

// Shared Layout Header Context
import { HeaderActionsContext } from '../../routes';

import {
  Plus,
  Pencil,
  Trash2,
  Layers,
  Package,
  PackageX,
  Search,
  X,
  Printer,
  Loader2,
  RotateCcw,
  Sparkles,
  RefreshCw,
  Maximize2,
  Copy,
  Check,
  Barcode as BarcodeIcon,
  Boxes,
  CheckSquare,
} from 'lucide-react';

interface Product {
  id: string;
  barcode_id: string;
  product_name: string;
  image_url: string | null;
  selling_price: number;
  has_stock_limit: boolean;
  stock_quantity: number;
  low_stock_alert: number | null;
  status: 'Active' | 'Inactive';
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;

  manufacturer_barcode?: string | null;
  manufacturer_source?: string;
}

interface ProductDiff {
  type: 'added' | 'updated' | 'deleted';
  previous?: {
    product_name?: string;
    selling_price?: number;
    stock_quantity?: number;
    has_stock_limit?: boolean;
    status?: 'Active' | 'Inactive';
  };
  current?: {
    product_name?: string;
    selling_price?: number;
    stock_quantity?: number;
    has_stock_limit?: boolean;
    status?: 'Active' | 'Inactive';
  };
}

interface ProductImageProps {
  src?: string | null;
  updatedAt?: string | number | null;
  alt: string;
  className?: string;
  fallbackLetter?: string;
  fallbackClassName?: string;
}

const ProductImage: React.FC<ProductImageProps> = ({
  src,
  updatedAt,
  alt,
  className = '',
  fallbackLetter,
  fallbackClassName = '',
}) => {
  const resolvedSrc = useCachedImage(src, updatedAt);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src, updatedAt]);

  if (!resolvedSrc || hasError) {
    return (
      <div className={fallbackClassName}>
        {fallbackLetter || alt?.[0] || 'P'}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      onError={() => setHasError(true)}
      className={className}
      loading="lazy"
      decoding="async"
    />
  );
};

interface ProductsProps {
  hideHeaderActions?: boolean;
}

export const Products: React.FC<ProductsProps> = ({
  hideHeaderActions = false,
}) => {
  const { user, profile } = useAuthStore() as any;
  const location = useLocation();
  const itemsPerPage = useResponsiveItemsPerPage();
  const isMountedRef = useRef(true);
  const mobileCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeFloating = useNavbarStore((s) => s.activeFloating);
  const isNavFloatingOpen = Boolean(activeFloating);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isAdmin =
    user?.app_metadata?.role === 'Admin' ||
    user?.app_metadata?.role === 'admin' ||
    user?.user_metadata?.role === 'Admin' ||
    user?.user_metadata?.role === 'admin' ||
    isSuperAdmin(user?.email);

  // Core Listings States
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Temporary Change Highlighting Tracker (Cleared on Toast Dismiss)
  const [activeDiffs, setActiveDiffs] = useState<Record<string, ProductDiff>>(
    {}
  );

  // Helper to clear highlight for an item
  const clearDiff = (productId: string) => {
    setActiveDiffs((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('all');

  // Navigation & Modals Toggle States
  const [showFormModal, setShowFormModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [showRestockModal, setShowRestockModal] = useState(false);
  const [showStockMovementModal, setShowStockMovementModal] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    null
  );
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [hasAttemptedEmptyRefresh, setHasAttemptedEmptyRefresh] =
    useState(false);
  const [isRefreshingEmpty, setIsRefreshingEmpty] = useState(false);

  // Quick-Scan Barcode Popout Modal States
  const [barcodeModalProduct, setBarcodeModalProduct] = useState<Product | null>(
    null
  );
  const [activeBarcodeTab, setActiveBarcodeTab] = useState<'system' | 'mfg'>(
    'system'
  );
  const [hasCopiedBarcode, setHasCopiedBarcode] = useState(false);

  // Selection States for Bulk actions (persisted so navigation between sales & logbook retains selections)
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem('palomar_selected_product_ids');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [isMultiSelect, setIsMultiSelect] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        'palomar_selected_product_ids',
        JSON.stringify(selectedProductIds)
      );
    } catch {}
  }, [selectedProductIds]);

  useEffect(() => {
    if (selectedProductIds.length === 0) {
      setIsMultiSelect(false);
    }
  }, [selectedProductIds.length]);

  // Form States (Single Edit)
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formHasStockLimit, setFormHasStockLimit] = useState(false);
  const [formStockQuantity, setFormStockQuantity] = useState('0');
  const [formLowStockAlert, setFormLowStockAlert] = useState('');
  const [formStatus, setFormStatus] = useState<'Active' | 'Inactive'>('Active');
  const [formImageUrl, setFormImageUrl] = useState('');

  // Minimal background tracker states
  const [formManufacturerBarcode, setFormManufacturerBarcode] = useState('');
  const [formManufacturerSource, setFormManufacturerSource] =
    useState('manual');

  useEffect(() => {
    if (!showFormModal || isEditing) return;
    useModalDraftStore.getState().setDraft(location.pathname, 'product-form-create', {
      formName,
      formPrice,
      formHasStockLimit,
      formStockQuantity,
      formLowStockAlert,
      formStatus,
      formImageUrl,
      formManufacturerBarcode,
      formManufacturerSource,
    });
  }, [
    showFormModal,
    isEditing,
    location.pathname,
    formName,
    formPrice,
    formHasStockLimit,
    formStockQuantity,
    formLowStockAlert,
    formStatus,
    formImageUrl,
    formManufacturerBarcode,
    formManufacturerSource,
  ]);

  const { setActions } = useContext(HeaderActionsContext);

  // Silent sync enabled by default for zero skeleton flicker
  const fetchProducts = async (silent = false) => {
    const cacheKey = 'products_sanitized_list';

    if (!silent) {
      const cached =
        sessionStorage.getItem(cacheKey) || localStorage.getItem(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            setProducts(parsed);
            setLoading(false);
          }
        } catch {
          // ignore cache error
        }
      }
    }

    try {
      if (
        !silent &&
        !sessionStorage.getItem(cacheKey) &&
        !localStorage.getItem(cacheKey)
      ) {
        setLoading(true);
      }
      const { data, error } = await supabase
        .from('products')
        .select(
          'id, barcode_id, product_name, image_url, selling_price, has_stock_limit, stock_quantity, low_stock_alert, status, deleted_at, deleted_by, created_at, updated_at, manufacturer_barcode, manufacturer_source'
        )
        .is('deleted_at', null)
        .order('product_name', { ascending: true });

      if (error) throw error;
      if (isMountedRef.current && data) {
        const uniqueDbMap = new Map<string, Product>();
        data.forEach((item: Product) => {
          if (!uniqueDbMap.has(item.id)) {
            uniqueDbMap.set(item.id, {
              ...item,
              product_name: (item.product_name || '').toUpperCase(),
            });
          }
        });
        const deduplicatedDb = Array.from(uniqueDbMap.values());

        setProducts((prev) => {
          const pendingOffline = prev.filter(
            (p) =>
              (p.id.startsWith('offline-') ||
                p.id.startsWith('prod_off_') ||
                (p as any).sync_status === 'pending') &&
              !deduplicatedDb.some(
                (d) =>
                  d.product_name.trim().toLowerCase() ===
                  p.product_name.trim().toLowerCase()
              )
          );
          const combined = [...deduplicatedDb, ...pendingOffline].sort((a, b) =>
            a.product_name.localeCompare(b.product_name)
          );
          const payloadStr = JSON.stringify(combined);
          sessionStorage.setItem(cacheKey, payloadStr);
          try {
            localStorage.setItem(cacheKey, payloadStr);
          } catch {}
          return combined;
        });
      }
    } catch {
      if (isMountedRef.current) {
        const offlineCached =
          localStorage.getItem(cacheKey) || sessionStorage.getItem(cacheKey);
        if (offlineCached) {
          try {
            const parsed = JSON.parse(offlineCached);
            if (Array.isArray(parsed)) {
              setProducts(parsed);
              if (!silent) {
                toast.info(
                  'Showing cached products list while network is offline/unstable.',
                  { toastId: 'products-offline-cache-loaded' }
                );
              }
            }
          } catch {
            // ignore parse error
          }
        }
        console.warn(
          'INTERNET_ERR: Could not load your product items. Please Check your Connection.'
        );
      }
    } finally {
      if (isMountedRef.current && !silent) {
        setLoading(false);
      }
    }
  };

  const stats = useMemo(
    () => ({
      total: products.length,
      active: products.filter((p) => p.status === 'Active').length,
      inStock: products.filter(
        (p) =>
          p.status === 'Active' && (!p.has_stock_limit || p.stock_quantity > 0)
      ).length,
      outOfStock: products.filter(
        (p) =>
          p.status === 'Active' && p.has_stock_limit && p.stock_quantity === 0
      ).length,
      lowStock: products.filter(
        (p) =>
          p.status === 'Active' &&
          p.has_stock_limit &&
          p.low_stock_alert !== null &&
          p.stock_quantity <= p.low_stock_alert &&
          p.stock_quantity > 0
      ).length,
    }),
    [products]
  );

  // Broadcast Products Telemetry to Topbar & Sync Notifications
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('products-kpi-update', {
        detail: stats,
      })
    );
    useNotificationStore
      .getState()
      .fetchNotifications(user?.email, profile?.role, false);
  }, [stats, user?.email, profile?.role]);

  // Eagerly pre-cache product images for offline persistence with updated_at tracking
  useEffect(() => {
    if (products.length > 0) {
      prefetchProductImages(
        products.map((p) => ({
          url: p.image_url,
          updatedAt: p.updated_at || p.created_at,
        }))
      ).catch(() => {});
    }
  }, [products]);

  useEffect(() => {
    const handleCreate = () => handleCreateClick();
    const handlePrint = () => setShowPrintModal(true);
    const handleRecovery = () => {
      if (!isAdmin) return;
      setShowRecoveryModal(true);
    };
    const handleStockMovements = () => setShowStockMovementModal(true);

    window.addEventListener('trigger-product-create', handleCreate);
    window.addEventListener('trigger-product-print', handlePrint);
    window.addEventListener('trigger-product-recovery', handleRecovery);
    window.addEventListener('trigger-product-stock-movements', handleStockMovements);

    return () => {
      window.removeEventListener('trigger-product-create', handleCreate);
      window.removeEventListener('trigger-product-print', handlePrint);
      window.removeEventListener('trigger-product-recovery', handleRecovery);
      window.removeEventListener('trigger-product-stock-movements', handleStockMovements);
    };
  }, [products, isAdmin]);

  useEffect(() => {
    fetchProducts(false); // Initial load displays the skeleton

    const channel = supabase
      .channel('inventory_realtime_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        (payload) => {
          sessionStorage.removeItem('products_sanitized_list');
          const { eventType, new: newRecord, old: oldRecord } = payload;

          if (eventType === 'INSERT') {
            const incoming = newRecord as Product;
            setProducts((prev) => {
              const cleaned = prev.filter((p) => {
                if (p.id === incoming.id) return false;
                const isOfflinePlaceholder =
                  p.id.startsWith('offline-') ||
                  p.id.startsWith('prod_off_') ||
                  (p as any).sync_status === 'pending';
                if (
                  isOfflinePlaceholder &&
                  p.product_name.trim().toLowerCase() ===
                    incoming.product_name.trim().toLowerCase()
                ) {
                  return false;
                }
                return true;
              });
              const nextList = [...cleaned, incoming].sort((a, b) =>
                a.product_name.localeCompare(b.product_name)
              );
              try {
                localStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(nextList)
                );
                sessionStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(nextList)
                );
              } catch {}
              return nextList;
            });
          } else if (eventType === 'UPDATE') {
            const updated = newRecord as Product;

            if (updated.deleted_at) {
              setProducts((prev) => {
                const filtered = prev.filter((p) => p.id !== updated.id);
                try {
                  localStorage.setItem(
                    'products_sanitized_list',
                    JSON.stringify(filtered)
                  );
                  sessionStorage.setItem(
                    'products_sanitized_list',
                    JSON.stringify(filtered)
                  );
                } catch {}
                return filtered;
              });
              setSelectedProductIds((prev) =>
                prev.filter((id) => id !== updated.id)
              );
            } else {
              setProducts((prev) => {
                const exists = prev.some((p) => p.id === updated.id);
                const updatedList = exists
                  ? prev.map((p) => (p.id === updated.id ? updated : p))
                  : [...prev.filter((p) => p.id !== updated.id), updated];
                const sorted = updatedList.sort((a, b) =>
                  a.product_name.localeCompare(b.product_name)
                );
                try {
                  localStorage.setItem(
                    'products_sanitized_list',
                    JSON.stringify(sorted)
                  );
                  sessionStorage.setItem(
                    'products_sanitized_list',
                    JSON.stringify(sorted)
                  );
                } catch {}
                return sorted;
              });
            }
          } else if (eventType === 'DELETE') {
            const targetId = oldRecord.id;
            setProducts((prev) => {
              const filtered = prev.filter((p) => p.id !== targetId);
              try {
                localStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(filtered)
                );
                sessionStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(filtered)
                );
              } catch {}
              return filtered;
            });
            setSelectedProductIds((prev) =>
              prev.filter((id) => id !== targetId)
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Dispatch selection changes to custom window event
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('product-selection-change', {
        detail: selectedProductIds.length,
      })
    );
  }, [selectedProductIds]);

  // Clear active product selections and hide print, edit, and remove action toolbars on explicit user request
  const resetActionState = useCallback(() => {
    setSelectedProductIds([]);
    setIsMultiSelect(false);
    setSelectedProductId(null);
    setDeleteConfirmId(null);
    setShowPrintModal(false);
    setShowBulkEditModal(false);
    setShowRestockModal(false);
    setShowBulkDeleteModal(false);
    try {
      sessionStorage.removeItem('palomar_selected_product_ids');
    } catch {}
  }, []);

  // When clicking navbar sales or logbook, do NOT clear selections from the product list!
  // Only close any open modals.
  useEffect(() => {
    const handleNavClick = () => {
      setShowPrintModal(false);
      setShowBulkEditModal(false);
      setShowRestockModal(false);
      setShowBulkDeleteModal(false);
      setDeleteConfirmId(null);
    };
    window.addEventListener('navbar-navigation-click', handleNavClick);
    return () => {
      window.removeEventListener('navbar-navigation-click', handleNavClick);
    };
  }, []);

  useEffect(() => {
    if (hideHeaderActions) return;

    const updateHeaderActions = () => {
      if (isAdmin && selectedProductIds.length === 0) {
        setActions(
          <>
            <button
              onClick={() => setShowRecoveryModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-[#1e232d] text-(--color-text) border border-(--border-color) text-[10px] font-heading tracking-widest uppercase rounded-lg transition-all cursor-pointer"
              title="View and restore soft-deleted products"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
              <span>Recycle Bin</span>
            </button>
            <button
              onClick={() => setShowStockMovementModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-[#161920] hover:bg-slate-200 dark:hover:bg-[#1e232d] text-(--color-text) border border-(--border-color) text-[10px] font-heading tracking-widest uppercase rounded-lg transition-all cursor-pointer"
              title="View restocking and stock movement audit log"
            >
              <Boxes className="w-3.5 h-3.5 text-emerald-500" />
              <span>Stock Movements</span>
            </button>
            <button
              onClick={() => setShowPrintModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#1e232d] hover:bg-slate-800 text-white border border-white/5 text-[10px] font-heading tracking-widest uppercase rounded-lg transition-all cursor-pointer animate-fade-in"
              title="Quickly generate printable sheet labels"
            >
              <Printer className="w-3.5 h-3.5 text-blue-500" />
              <span>Print Sheet Labels</span>
            </button>

            <button
              onClick={handleCreateClick}
              className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 text-white hover:bg-emerald-600 text-[10px] font-heading tracking-widest uppercase rounded-lg transition-all cursor-pointer shadow-lg shadow-emerald-500/10 animate-fade-in"
            >
              <Plus className="w-3.5 h-3.5" />
              Add New Item
            </button>
          </>
        );
      } else {
        setActions(null);
      }
    };

    const timer = setTimeout(updateHeaderActions, 0);

    return () => {
      clearTimeout(timer);
      setActions(null);
    };
  }, [
    isAdmin,
    selectedProductIds.length,
    location.pathname,
    setActions,
    hideHeaderActions,
  ]);

  // Auto-highlight product from notification redirection
  useEffect(() => {
    if (location.state?.highlightProductId && products.length > 0) {
      const targetId = location.state.highlightProductId;
      const target = products.find((p) => p.id === targetId);
      if (target) {
        setSelectedProductIds([targetId]);
        setSearchQuery(target.product_name);
        window.history.replaceState({}, document.title);
      }
    }
  }, [location.state, products]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      toast.error('Selected file exceeds maximum limit of 8MB.');
      return;
    }

    try {
      setUploading(true);
      const compressedFile = await compressImage(file, 10 * 1024);
      const fileExt = 'jpg';
      const fileName = `products/${Math.random().toString(36).substring(2)}.${fileExt}`;

      const { error } = await supabase.storage
        .from('avatars')
        .upload(fileName, compressedFile, {
          contentType: 'image/jpeg',
          cacheControl: '3600',
          upsert: true,
        });

      if (error) throw error;

      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(fileName);

      setFormImageUrl(urlData.publicUrl);
      getCachedImageUrl(urlData.publicUrl, new Date().toISOString()).catch(() => {});
      toast.success(`Image processed successfully.`);
    } catch {
      toast.error('Image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const clearCreateDraft = useCallback(() => {
    useModalDraftStore.getState().clearDraft(location.pathname, 'product-form-create');
    useModalDraftStore.getState().clearDraft(location.pathname, 'product-form-multi');
    setFormName('');
    setFormPrice('');
    setFormHasStockLimit(false);
    setFormStockQuantity('0');
    setFormLowStockAlert('');
    setFormStatus('Active');
    setFormImageUrl('');
    setShowAdvanced(false);
    setFormManufacturerBarcode('');
    setFormManufacturerSource('manual');
  }, [location.pathname]);

  const handleCreateClick = () => {
    setIsEditing(false);
    setSelectedProductId(null);
    const saved = useModalDraftStore.getState().getDraft<{
      formName?: string;
      formPrice?: string;
      formHasStockLimit?: boolean;
      formStockQuantity?: string;
      formLowStockAlert?: string;
      formStatus?: 'Active' | 'Inactive';
      formImageUrl?: string;
      formManufacturerBarcode?: string;
      formManufacturerSource?: string;
    }>(location.pathname, 'product-form-create');

    if (saved) {
      setFormName(saved.formName || '');
      setFormPrice(saved.formPrice || '');
      setFormHasStockLimit(Boolean(saved.formHasStockLimit));
      setFormStockQuantity(saved.formStockQuantity ?? '0');
      setFormLowStockAlert(saved.formLowStockAlert || '');
      setFormStatus(saved.formStatus || 'Active');
      setFormImageUrl(saved.formImageUrl || '');
      setFormManufacturerBarcode(saved.formManufacturerBarcode || '');
      setFormManufacturerSource(saved.formManufacturerSource || 'manual');
    } else {
      setFormName('');
      setFormPrice('');
      setFormHasStockLimit(false);
      setFormStockQuantity('0');
      setFormLowStockAlert('');
      setFormStatus('Active');
      setFormImageUrl('');
      setFormManufacturerBarcode('');
      setFormManufacturerSource('manual');
    }
    setShowAdvanced(false);
    setShowFormModal(true);
  };

  const handleEditClick = (product: Product) => {
    setIsEditing(true);
    setSelectedProductId(product.id);
    setFormName((product.product_name || '').toUpperCase());
    setFormPrice(product.selling_price.toString());
    setFormHasStockLimit(product.has_stock_limit);
    setFormStockQuantity(product.stock_quantity.toString());
    setFormLowStockAlert(product.low_stock_alert?.toString() || '');
    setFormStatus(product.status);
    setFormImageUrl(product.image_url || '');
    setShowAdvanced(false);
    setFormManufacturerBarcode(product.manufacturer_barcode || '');
    setFormManufacturerSource(product.manufacturer_source || 'manual');
    setShowFormModal(true);
  };

const handleSaveProduct = async (e: React.FormEvent, bulkItems?: any[]) => {
    e.preventDefault();

    try {
      setSaving(true);

      if (bulkItems && bulkItems.length > 0) {
        const normalizedBulkItems = bulkItems.map((item) => ({
          ...item,
          product_name: String(item.product_name || '').trim().toUpperCase(),
        }));
        const { data, error } = await supabase
          .from('products')
          .insert(normalizedBulkItems)
          .select();

        if (error) {
          if (
            error.code === '23505' ||
            error.message?.toLowerCase().includes('duplicate key') ||
            error.message?.toLowerCase().includes('unique')
          ) {
            toast.error(
              error.message?.includes('manufacturer_barcode') ||
              error.message?.includes('products_manufacturer_barcode')
                ? 'One or more items contain an external barcode already registered to another active product.'
                : 'One or more items contain a duplicate product name or barcode.'
            );
            setSaving(false);
            return false;
          }
          throw error;
        }

        if (data) {
          const newProducts = data as Product[];
          setProducts((prev) =>
            [...prev, ...newProducts].sort((a, b) =>
              a.product_name.localeCompare(b.product_name)
            )
          );

          setActiveDiffs((prev) => {
            const next = { ...prev };
            newProducts.forEach((p) => {
              next[p.id] = { type: 'added' };
            });
            return next;
          });

          toast.success(
            `Successfully saved ${bulkItems.length} products to inventory.`,
            {
              autoClose: 4000,
              onClose: () => {
                newProducts.forEach((p) => clearDiff(p.id));
              },
            }
          );
        }

        const itemsList = bulkItems
          .map(
            (item) =>
              `\t- ${item.product_name} (₱${item.selling_price.toFixed(2)})`
          )
          .join('\n');
        const auditDetails = `Successfully listed ${bulkItems.length} new products to your store catalog:\n\n${itemsList}`;

        await logAudit('BULK_PRODUCTS_CREATED', auditDetails);
        clearCreateDraft();
        setShowFormModal(false);
      } else {
        const nameClean = formName.trim().toUpperCase();
        const priceNum = parseFloat(formPrice);

        if (!nameClean || nameClean.length > 100) {
          toast.error('Product name is required.');
          setSaving(false);
          return false;
        }
        if (isNaN(priceNum) || priceNum < 0) {
          toast.error('Please enter a valid price.');
          setSaving(false);
          return false;
        }

        const cleanMfgBarcode = formManufacturerBarcode.trim() || null;

        // 1. In-memory check for external barcode duplicate
        if (cleanMfgBarcode) {
          const duplicateMfg = products.find(
            (p) =>
              p.id !== selectedProductId &&
              p.manufacturer_barcode &&
              p.manufacturer_barcode.trim().toLowerCase() === cleanMfgBarcode.toLowerCase()
          );

          if (duplicateMfg) {
            toast.error(
              `External barcode "${cleanMfgBarcode}" is already assigned to "${duplicateMfg.product_name}".`
            );
            setSaving(false);
            return false;
          }
        }

        // 2. In-memory check for product name duplicate
        const duplicateName = products.find(
          (p) =>
            p.id !== selectedProductId &&
            p.product_name.trim().toLowerCase() === nameClean.toLowerCase()
        );

        if (duplicateName) {
          toast.error(
            `A product named "${nameClean}" already exists in inventory.`
          );
          setSaving(false);
          return false;
        }

        const isOffline =
          typeof navigator !== 'undefined' && !navigator.onLine;

        // 3. Database uniqueness check before attempting insert/update
        if (!isOffline && cleanMfgBarcode) {
          try {
            let mfgQuery = supabase
              .from('products')
              .select('id, product_name')
              .eq('manufacturer_barcode', cleanMfgBarcode)
              .is('deleted_at', null);

            if (selectedProductId) {
              mfgQuery = mfgQuery.neq('id', selectedProductId);
            }

            const { data: dbMfgMatch } = await mfgQuery.maybeSingle();
            if (dbMfgMatch) {
              toast.error(
                `External barcode "${cleanMfgBarcode}" is already registered to "${dbMfgMatch.product_name}".`
              );
              setSaving(false);
              return false;
            }
          } catch (chkErr) {
            console.warn('Pre-save barcode uniqueness check skipped:', chkErr);
          }
        }

        const stockQty = formHasStockLimit ? parseInt(formStockQuantity) : 0;
        const alertQty =
          formHasStockLimit && formLowStockAlert.trim() !== ''
            ? parseInt(formLowStockAlert)
            : null;

        const productPayload = {
          product_name: nameClean,
          selling_price: priceNum,
          has_stock_limit: formHasStockLimit,
          stock_quantity: stockQty,
          low_stock_alert: alertQty,
          status: formStatus,
          image_url: formImageUrl.trim() || null,
          manufacturer_barcode: cleanMfgBarcode,
          manufacturer_source: formManufacturerSource,
          updated_at: new Date().toISOString(),
        };

        if (isEditing && selectedProductId) {
          const targetProduct = products.find(
            (p) => p.id === selectedProductId
          );
          const changes: string[] = [];

          const previousState = targetProduct
            ? {
                product_name: targetProduct.product_name,
                selling_price: targetProduct.selling_price,
                stock_quantity: targetProduct.stock_quantity,
                has_stock_limit: targetProduct.has_stock_limit,
                status: targetProduct.status,
              }
            : undefined;

          if (targetProduct) {
            if (targetProduct.product_name !== nameClean) {
              changes.push(
                `Name: "${targetProduct.product_name}" -> "${nameClean}"`
              );
            }
            const oldPrice = Number(targetProduct.selling_price || 0);
            if (oldPrice !== priceNum) {
              changes.push(
                `Price: ₱${oldPrice.toFixed(2)} -> ₱${priceNum.toFixed(2)}`
              );
            }
            const oldStock = Number(targetProduct.stock_quantity ?? 0);
            if (targetProduct.has_stock_limit !== formHasStockLimit) {
              changes.push(
                `Stock Type: ${targetProduct.has_stock_limit ? 'Limited' : 'Unlimited'} -> ${formHasStockLimit ? 'Limited' : 'Unlimited'}`
              );
            } else if (formHasStockLimit && oldStock !== stockQty) {
              changes.push(`Stock Count: ${oldStock} -> ${stockQty}`);
            }
            const oldAlert = targetProduct.low_stock_alert ?? null;
            if (oldAlert !== alertQty) {
              changes.push(
                `Low Stock Alert: ${oldAlert ?? 'None'} -> ${alertQty ?? 'None'}`
              );
            }
            if (targetProduct.status !== formStatus) {
              changes.push(`Status: ${targetProduct.status} -> ${formStatus}`);
            }
          }

          let updateSuccess = false;
          let updatedOffline = false;

          if (isOffline) {
            try {
              await stagePendingTransaction({
                type: 'product_create',
                cashSessionId: '',
                userId: user?.id || 'admin',
                userName: profile?.username || user?.email || 'Admin',
                payload: { ...productPayload, id: selectedProductId },
              });
              updatedOffline = true;
            } catch (stageErr) {
              console.warn('Failed to stage offline update:', stageErr);
              updatedOffline = true;
            }
          } else {
            const { error } = await supabase
              .from('products')
              .update(productPayload)
              .eq('id', selectedProductId);

            if (error) {
              if (
                error.code === '23505' ||
                error.message?.toLowerCase().includes('duplicate key') ||
                error.message?.toLowerCase().includes('unique')
              ) {
                if (
                  error.message?.includes('manufacturer_barcode') ||
                  error.message?.includes('products_manufacturer_barcode')
                ) {
                  toast.error(
                    'This external barcode is already registered to another active product.'
                  );
                } else if (error.message?.includes('product_name')) {
                  toast.error(
                    'A product with this name already exists in inventory.'
                  );
                } else {
                  toast.error(`Duplicate entry rejected: ${error.message}`);
                }
                setSaving(false);
                return false;
              }

              const isNetworkError =
                error.message?.toLowerCase().includes('failed to fetch') ||
                error.message?.toLowerCase().includes('network');

              if (isNetworkError) {
                console.warn(
                  'Network error updating product, staging offline:',
                  error
                );
                try {
                  await stagePendingTransaction({
                    type: 'product_create',
                    cashSessionId: '',
                    userId: user?.id || 'admin',
                    userName: profile?.username || user?.email || 'Admin',
                    payload: { ...productPayload, id: selectedProductId },
                  });
                  updatedOffline = true;
                } catch {
                  updatedOffline = true;
                }
              } else {
                toast.error(error.message || 'Failed to update product.');
                setSaving(false);
                return false;
              }
            } else {
              updateSuccess = true;
            }
          }

          if (updateSuccess || updatedOffline) {
            setProducts((prev) =>
              prev
                .map((p) =>
                  p.id === selectedProductId
                    ? ({ ...p, ...productPayload } as Product)
                    : p
                )
                .sort((a, b) => a.product_name.localeCompare(b.product_name))
            );

            const editedId = selectedProductId;
            setActiveDiffs((prev) => ({
              ...prev,
              [editedId]: {
                type: 'updated',
                previous: previousState,
                current: {
                  product_name: nameClean,
                  selling_price: priceNum,
                  stock_quantity: stockQty,
                  has_stock_limit: formHasStockLimit,
                  status: formStatus,
                },
              },
            }));

            toast.success(
              updatedOffline
                ? `Updated "${nameClean}" offline (will sync when online).`
                : `Updated "${nameClean}".`,
              {
                autoClose: 4000,
                onClose: () => clearDiff(editedId),
              }
            );

            const auditDetails =
              changes.length > 0
                ? `Updated product "${nameClean}": ${changes.join(', ')}`
                : `Updated product details for "${nameClean}".`;

            try {
              await logAudit('PRODUCT_UPDATED', auditDetails, selectedProductId);
            } catch (auditError) {
              console.warn(
                'Background audit logging failed silently:',
                auditError
              );
            }

            setSelectedProductIds((prev) =>
              prev.filter((id) => id !== selectedProductId)
            );

            setShowFormModal(false);
          }
        } else {
          let createdProduct: Product | null = null;

          if (isOffline) {
            try {
              const vaultId = await stagePendingTransaction({
                type: 'product_create',
                cashSessionId: '',
                userId: user?.id || 'admin',
                userName: profile?.username || user?.email || 'Admin',
                payload: productPayload,
              });

              createdProduct = {
                ...productPayload,
                id: vaultId,
                barcode_id: `PR-OFFLINE-${Date.now().toString().slice(-4)}`,
                sync_status: 'pending',
              } as any;
            } catch (err: any) {
              console.warn(
                'Failed to stage offline product, using local fallback:',
                err
              );
              createdProduct = {
                ...productPayload,
                id: `offline-prod-${Date.now()}`,
                barcode_id: `PR-OFFLINE-${Date.now().toString().slice(-4)}`,
                sync_status: 'pending',
              } as any;
            }
          } else {
            const { data, error } = await supabase
              .from('products')
              .insert(productPayload)
              .select()
              .single();

            if (error) {
              if (
                error.code === '23505' ||
                error.message?.toLowerCase().includes('duplicate key') ||
                error.message?.toLowerCase().includes('unique')
              ) {
                if (
                  error.message?.includes('manufacturer_barcode') ||
                  error.message?.includes('products_manufacturer_barcode')
                ) {
                  toast.error(
                    'This external barcode is already registered to another active product.'
                  );
                } else if (error.message?.includes('product_name')) {
                  toast.error(
                    'A product with this name already exists in inventory.'
                  );
                } else {
                  toast.error(`Duplicate entry rejected: ${error.message}`);
                }
                setSaving(false);
                return false;
              }

              const isNetworkError =
                error.message?.toLowerCase().includes('failed to fetch') ||
                error.message?.toLowerCase().includes('network');

              if (isNetworkError) {
                try {
                  const vaultId = await stagePendingTransaction({
                    type: 'product_create',
                    cashSessionId: '',
                    userId: user?.id || 'admin',
                    userName: profile?.username || user?.email || 'Admin',
                    payload: productPayload,
                  });

                  createdProduct = {
                    ...productPayload,
                    id: vaultId,
                    barcode_id: `PR-OFFLINE-${Date.now().toString().slice(-4)}`,
                    sync_status: 'pending',
                  } as any;
                } catch {
                  createdProduct = {
                    ...productPayload,
                    id: `offline-prod-${Date.now()}`,
                    barcode_id: `PR-OFFLINE-${Date.now().toString().slice(-4)}`,
                    sync_status: 'pending',
                  } as any;
                }
              } else {
                toast.error(error.message || 'Failed to register product.');
                setSaving(false);
                return false;
              }
            } else if (data) {
              createdProduct = data as Product;
            }
          }

          if (createdProduct) {
            const newProduct = createdProduct;
            setProducts((prev) => [
              newProduct,
              ...prev.filter((p) => p.id !== newProduct.id),
            ]);

            try {
              const cached = localStorage.getItem('products_sanitized_list');
              const parsed = cached ? JSON.parse(cached) : [];
              if (Array.isArray(parsed)) {
                parsed.unshift(newProduct);
                localStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(parsed)
                );
                sessionStorage.setItem(
                  'products_sanitized_list',
                  JSON.stringify(parsed)
                );
              }
            } catch {}

            setActiveDiffs((prev) => ({
              ...prev,
              [newProduct.id]: {
                type: 'added',
                current: {
                  product_name: newProduct.product_name,
                  selling_price: newProduct.selling_price,
                },
              },
            }));

            toast.success(
              isOffline || (newProduct as any).sync_status === 'pending'
                ? `Product "${nameClean}" saved offline (will sync when online).`
                : `New product "${nameClean}" listed.`,
              {
                autoClose: 4000,
                onClose: () => clearDiff(newProduct.id),
              }
            );

            await logAudit(
              'PRODUCT_CREATED',
              `Created new product catalog entry "${nameClean}" priced at ₱${priceNum.toFixed(2)}.`,
              newProduct.id
            ).catch(() => {});

            clearCreateDraft();
            setShowFormModal(false);
          }
        }
      }

      fetchProducts(true).catch(() => {});
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save parameters.');
      fetchProducts(true).catch(() => {});
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const targetProduct = products.find((p) => p.id === id);
    if (!targetProduct) return;

    setDeleteConfirmId(null);

    const isOfflineItem =
      id.startsWith('offline-') ||
      id.startsWith('prod_off_') ||
      (targetProduct as any).sync_status === 'pending';

    const purgeProductLocally = () => {
      setProducts((prev) => prev.filter((p) => p.id !== id));
      setSelectedProductIds((prev) => prev.filter((pId) => pId !== id));
      clearDiff(id);
      try {
        const cached = localStorage.getItem('products_sanitized_list');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((p: any) => p.id !== id);
            localStorage.setItem(
              'products_sanitized_list',
              JSON.stringify(filtered)
            );
            sessionStorage.setItem(
              'products_sanitized_list',
              JSON.stringify(filtered)
            );
          }
        }
      } catch {}
    };

    if (isOfflineItem) {
      purgeProductLocally();
      toast.success(
        `Removed offline product "${targetProduct.product_name}".`
      );
      return;
    }

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

    if (isOffline) {
      purgeProductLocally();
      try {
        await stagePendingTransaction({
          type: 'product_create',
          cashSessionId: '',
          userId: user?.id || 'admin',
          userName: profile?.username || user?.email || 'Admin',
          payload: { id, deleted_at: new Date().toISOString() },
        });
      } catch {}
      toast.success(
        `Product "${targetProduct.product_name}" moved to Recycle Bin offline.`
      );
      return;
    }

    try {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;

      purgeProductLocally();

      await logAudit(
        'PRODUCT_DELETED',
        `Moved product "${targetProduct?.product_name || 'Unknown Item'}" to Recycle Bin.`,
        id
      ).catch(() => {});

      toast.success(`Moved "${targetProduct.product_name}" to Recycle Bin.`);
      fetchProducts(true).catch(() => {});
    } catch {
      clearDiff(id);
      toast.error('Action denied.');
    }
  };

  const handleBulkEditClick = () => {
    if (selectedProductIds.length === 1) {
      const singleProduct = products.find(
        (p) => p.id === selectedProductIds[0]
      );
      if (singleProduct) {
        handleEditClick(singleProduct);
        return;
      }
    }
    setShowBulkEditModal(true);
  };

  const handleSaveBulkDelete = async () => {
    if (selectedProductIds.length === 0) return;

    const idsToDelete = [...selectedProductIds];
    const targetTitles = products
      .filter((p) => idsToDelete.includes(p.id))
      .map((p) => p.product_name)
      .join(', ');

    setShowBulkDeleteModal(false);
    setSelectedProductIds([]);

    setProducts((prev) => prev.filter((p) => !idsToDelete.includes(p.id)));
    idsToDelete.forEach((id) => clearDiff(id));

    try {
      const cached = localStorage.getItem('products_sanitized_list');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((p: any) => !idsToDelete.includes(p.id));
          localStorage.setItem(
            'products_sanitized_list',
            JSON.stringify(filtered)
          );
          sessionStorage.setItem(
            'products_sanitized_list',
            JSON.stringify(filtered)
          );
        }
      }
    } catch {}

    const onlineIds = idsToDelete.filter(
      (id) => !id.startsWith('offline-') && !id.startsWith('prod_off_')
    );

    if (onlineIds.length === 0) {
      toast.success(`Moved ${idsToDelete.length} items to Recycle Bin.`);
      return;
    }

    try {
      setSaving(true);
      const { error } = await supabase
        .from('products')
        .delete()
        .in('id', onlineIds);

      if (error) throw error;

      await logAudit(
        'BULK_PRODUCTS_DELETED',
        `Moved ${onlineIds.length} products to Recycle Bin: "${targetTitles}".`
      );

      toast.success(`Moved ${idsToDelete.length} items to Recycle Bin.`);
      fetchProducts(true).catch(() => {});
    } catch {
      toast.error('Failed to perform bulk deletion on server.');
    } finally {
      setSaving(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const query = deferredSearchQuery.toLowerCase().trim();
    return products.filter((p) => {
      const matchesSearch =
        query === '' ||
        p.product_name.toLowerCase().includes(query) ||
        p.barcode_id.toLowerCase().includes(query) ||
        (p.manufacturer_barcode &&
          p.manufacturer_barcode.toLowerCase().includes(query));

      if (!matchesSearch) return false;

      if (selectedStatusFilter === 'all') return true;
      if (selectedStatusFilter === 'active') return p.status === 'Active';
      if (selectedStatusFilter === 'inactive') return p.status === 'Inactive';
      if (selectedStatusFilter === 'limited') return p.has_stock_limit;
      if (selectedStatusFilter === 'low_stock') {
        return (
          p.has_stock_limit &&
          p.low_stock_alert !== null &&
          p.stock_quantity <= p.low_stock_alert
        );
      }
      if (selectedStatusFilter === 'unlimited') return !p.has_stock_limit;
      return true;
    });
  }, [products, deferredSearchQuery, selectedStatusFilter]);

  const isAllSelected =
    filteredProducts.length > 0 &&
    filteredProducts.every((p) => selectedProductIds.includes(p.id));
  const isSomeSelected = selectedProductIds.length > 0 && !isAllSelected;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedProductIds([]);
    } else {
      setSelectedProductIds(filteredProducts.map((p) => p.id));
    }
  };

  // Row Styling with Active Change Highlights
  const getRowStyle = (product: Product) => {
    const isSelected = selectedProductIds.includes(product.id);
    const diff = activeDiffs[product.id];
    const isHidden = product.status === 'Inactive';
    const rowClass = `product-row-${product.id}`;

    if (diff?.type === 'deleted') {
      return `${rowClass} !bg-rose-500/15 dark:!bg-rose-950/40 border-l-4 !border-rose-500 text-rose-950 dark:text-rose-200 opacity-75 pointer-events-none transition-all duration-300`;
    }
    if (diff?.type === 'added') {
      return `${rowClass} !bg-emerald-500/15 dark:!bg-emerald-950/40 border-l-4 !border-emerald-500 shadow-sm transition-all duration-300`;
    }
    if (diff?.type === 'updated') {
      return `${rowClass} !bg-blue-500/15 dark:!bg-blue-950/40 border-l-4 !border-blue-500 shadow-sm transition-all duration-300`;
    }

    if (isSelected) {
      return `${rowClass} group !bg-blue-500/10 dark:!bg-blue-600/20 border-l-4 border-blue-600 dark:border-blue-500 transition-colors duration-150`;
    }
    if (isHidden) {
      return `${rowClass} group bg-slate-100/50 dark:bg-[#161920]/40 hover:!bg-slate-200/50 dark:hover:!bg-[#1e232d]/50 opacity-60 text-slate-400 dark:text-slate-500 transition-colors duration-150`;
    }
    return `${rowClass} group hover:!bg-slate-100/70 dark:hover:!bg-[#1e232d]/60 transition-colors duration-150`;
  };

  const handleRowClick = (product: Product) => {
    if (activeDiffs[product.id]?.type === 'deleted') return;

    if (!isMultiSelect) {
      const isCurrentlySelected = selectedProductIds.includes(product.id);
      const next = isCurrentlySelected ? [] : [product.id];
      setSelectedProductIds(next);

      if (!isCurrentlySelected) {
        // Center auto-scroll focus on PC desktop table
        setTimeout(() => {
          const rowEl = document.querySelector(`.product-row-${product.id}`);
          if (rowEl) {
            rowEl.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
          }
        }, 80);
      }
    } else {
      setSelectedProductIds((prev) => {
        const next = prev.includes(product.id)
          ? prev.filter((id) => id !== product.id)
          : [...prev, product.id];
        if (next.length === 0) {
          setIsMultiSelect(false);
        }
        return next;
      });
    }
  };

  const isSelectionActive = selectedProductIds.length > 0;

  const columns: Column<Product>[] = [
    ...(isSelectionActive && isMultiSelect
      ? [
          {
            key: 'select',
            header: (
              <div className="flex items-center justify-center h-full w-full py-1">
                <input
                  type="checkbox"
                  ref={(el) => {
                    if (el) el.indeterminate = isSomeSelected;
                  }}
                  checked={isAllSelected}
                  onChange={handleToggleSelectAll}
                  className="w-5 h-5 rounded border-slate-300 dark:border-white/10 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600 transition-transform duration-150 hover:scale-105"
                  title="Toggle Select All"
                />
              </div>
            ),
            headerClassName: 'w-12 text-center',
            cellClassName: 'text-center p-0',
            render: (item: Product) => {
              const isDeleted = activeDiffs[item.id]?.type === 'deleted';
              if (isDeleted) return null;

              return (
                <label
                  className="flex items-center justify-center w-full h-11 py-2 cursor-pointer transition-colors hover:bg-slate-500/5 select-none"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selectedProductIds.includes(item.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedProductIds((prev) => [...prev, item.id]);
                      } else {
                        setSelectedProductIds((prev) => {
                          const next = prev.filter((id) => id !== item.id);
                          if (next.length === 0) setIsMultiSelect(false);
                          return next;
                        });
                      }
                    }}
                    className="w-5 h-5 rounded border-slate-300 dark:border-white/10 text-blue-600 cursor-pointer accent-blue-600 transition-transform duration-150 hover:scale-110"
                  />
                </label>
              );
            },
          } as Column<Product>,
        ]
      : []),
    {
      key: 'barcode_id',
      header: 'Scan / Barcode',
      sortable: true,
      render: (item) => (
        <div className="inline-flex flex-col items-start gap-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setBarcodeModalProduct(item);
              setActiveBarcodeTab('system');
            }}
            className="px-2.5 py-1 rounded-lg bg-(--bg-page) text-xs font-mono font-bold border border-(--border-color) text-(--color-text) opacity-90 flex items-center gap-1.5 cursor-pointer hover:border-cyan-500 hover:text-cyan-400 tracking-wider active:scale-95 transition-all select-none group/btn shadow-xs"
            title="Click to view full-size barcode for phone scanning"
          >
            <span>{item.barcode_id}</span>
            <Maximize2 className="w-3 h-3 text-slate-400 group-hover/btn:text-cyan-400 transition-colors shrink-0" />
          </button>

          {item.manufacturer_barcode && (
            <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono block pl-0.5">
              EXT: {item.manufacturer_barcode}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'product_name',
      header: 'Product Name',
      sortable: true,
      render: (item) => {
        const diff = activeDiffs[item.id];
        const isAdded = diff?.type === 'added';
        const isUpdated = diff?.type === 'updated';
        const isDeleted = diff?.type === 'deleted';
        const oldName = diff?.previous?.product_name;
        const nameChanged = oldName && oldName !== item.product_name;

        return (
          <div className="flex items-center gap-3 py-1">
            <ProductImage
              src={item.image_url}
              updatedAt={item.updated_at || item.created_at}
              alt={item.product_name}
              className={`w-12 h-12 rounded-xl object-cover border border-(--border-color) shrink-0 ${
                item.status === 'Inactive' || isDeleted
                  ? 'grayscale opacity-60'
                  : ''
              }`}
              fallbackLetter={item.product_name[0]}
              fallbackClassName="w-12 h-12 rounded-xl bg-(--bg-page) border border-(--border-color) flex items-center justify-center text-slate-400 font-bold text-lg shadow-inner shrink-0"
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`font-semibold tracking-wide block text-sm uppercase ${
                    isDeleted
                      ? 'line-through text-rose-600 dark:text-rose-400'
                      : ''
                  }`}
                >
                  {item.product_name.toUpperCase()}
                </span>

                {/* Sync status indicator badge */}
                {(item as any).sync_status === 'pending' ||
                String(item.id).startsWith('offline-') ||
                String(item.id).startsWith('prod_off_') ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 font-mono text-[9px] font-extrabold uppercase tracking-wider shadow-xs">
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" /> PENDING SYNC
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-mono text-[9px] font-bold uppercase tracking-wider shadow-xs">
                    <Check className="w-2.5 h-2.5" /> SYNCED
                  </span>
                )}

                {/* Badges for active state changes */}
                {isAdded && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500 text-white font-mono text-[9px] font-extrabold uppercase tracking-wider shadow-xs animate-bounce">
                    <Sparkles className="w-2.5 h-2.5" /> NEW
                  </span>
                )}
                {isUpdated && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-blue-600 text-white font-mono text-[9px] font-extrabold uppercase tracking-wider shadow-xs">
                    UPDATED
                  </span>
                )}
                {isDeleted && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-mono text-[9px] font-extrabold uppercase tracking-wider shadow-xs">
                    REMOVED
                  </span>
                )}
              </div>

              {/* Before/After Name Difference */}
              {isUpdated && nameChanged && (
                <span className="text-[10px] text-slate-400 line-through font-mono block mt-0.5">
                  was: "{oldName}"
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'selling_price',
      header: 'Price',
      sortable: true,
      headerClassName: 'text-right justify-end pr-6',
      cellClassName: 'text-right pr-6',
      render: (item) => {
        const diff = activeDiffs[item.id];
        const oldPrice = diff?.previous?.selling_price;
        const priceChanged =
          oldPrice !== undefined && oldPrice !== item.selling_price;
        const isDeleted = diff?.type === 'deleted';

        return (
          <div className="inline-flex flex-col items-end justify-center font-mono text-[13px]">
            {priceChanged && (
              <div className="text-[10px] font-mono text-slate-400 line-through leading-none mb-0.5">
                ₱{Number(oldPrice).toFixed(2)}
              </div>
            )}
            <div
              className={`inline-flex items-center gap-1 font-bold ${
                priceChanged
                  ? 'text-blue-600 dark:text-blue-400'
                  : isDeleted
                    ? 'line-through text-rose-500 opacity-60'
                    : 'opacity-95'
              }`}
            >
              <span className="text-slate-400 font-medium select-none">₱</span>
              <span>
                {Number(item.selling_price).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'stock_quantity',
      header: 'Inventory Stock',
      sortable: true,
      headerClassName: 'text-center justify-center',
      cellClassName: 'text-center',
      sortValue: (item) =>
        item.has_stock_limit ? item.stock_quantity : 999999,
      render: (item) => {
        const diff = activeDiffs[item.id];
        const oldStock = diff?.previous?.stock_quantity;
        const stockChanged =
          oldStock !== undefined && oldStock !== item.stock_quantity;

        if (stockChanged) {
          return (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/10 text-[10px] font-mono font-bold rounded-full border border-blue-500/30 text-blue-600 dark:text-blue-400">
              <span className="text-slate-400 line-through">{oldStock}</span>
              <span>→</span>
              <span className="font-extrabold">
                {item.stock_quantity} UNITS
              </span>
            </div>
          );
        }

        if (!item.has_stock_limit) {
          return (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/10 text-[11px] text-blue-400 border border-blue-500/20 rounded-full font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
              UNLIMITED
            </span>
          );
        }
        const isOut = item.stock_quantity === 0;
        const isLow =
          item.low_stock_alert !== null &&
          item.stock_quantity <= item.low_stock_alert;

        if (isOut) {
          return (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-[11px] text-red-500 border border-red-500/20 rounded-full font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
              NO STOCK
            </span>
          );
        }
        if (isLow) {
          return (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-[11px] text-amber-500 border border-amber-500/20 rounded-full font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              LOW ({item.stock_quantity})
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-[11px] text-emerald-500 border border-emerald-500/20 rounded-full font-bold tracking-wider uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            {item.stock_quantity} UNITS
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (item) => {
        const diff = activeDiffs[item.id];
        if (diff?.type === 'deleted') {
          return (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-500/15 text-[10px] text-rose-600 dark:text-rose-400 border border-rose-500/30 rounded-full font-bold tracking-wider uppercase">
              <Trash2 className="w-3 h-3" /> DELETING
            </span>
          );
        }

        if (item.status === 'Active') {
          return (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-[10px] text-emerald-400 border border-emerald-500/20 rounded-full font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              VISIBLE
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-500/10 text-[10px] text-slate-400 border border-slate-500/20 rounded-full font-bold tracking-wider uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
            HIDDEN
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'ACTIONS',
      headerClassName: 'text-right justify-end',
      cellClassName: 'text-right py-1',
      render: (item) => {
        const diff = activeDiffs[item.id];
        if (diff?.type === 'deleted') {
          return (
            <span className="text-[10px] font-mono font-bold text-rose-500 italic pr-2">
              Pending toast...
            </span>
          );
        }

        if (!isAdmin)
          return (
            <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">
              View Only
            </span>
          );

        const isSelected = selectedProductIds.includes(item.id);
        if (isSelected) return null;

        return (
          <div
            className="flex items-center gap-2 justify-end opacity-0 group-hover:opacity-100 transition-opacity duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Quick Restock Button (Limited items only) */}
            {item.has_stock_limit && (
              <button
                onClick={() => {
                  setSelectedProductIds([item.id]);
                  setShowRestockModal(true);
                }}
                className="flex items-center justify-center h-8 w-8 aspect-square p-0 rounded-full border transition-all duration-200 cursor-pointer shadow-xs active:scale-95 shrink-0 bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-600 hover:text-white dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20 dark:hover:bg-emerald-600 dark:hover:text-white"
                title="Restock Product"
              >
                <Boxes className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Edit Button */}
            <button
              onClick={() => handleEditClick(item)}
              className="flex items-center justify-center h-8 w-8 aspect-square p-0 rounded-full border transition-all duration-200 cursor-pointer shadow-xs active:scale-95 shrink-0
    bg-slate-100 text-slate-700 border-slate-200 hover:bg-(--color-primary) hover:text-white hover:border-(--color-primary)
    dark:bg-[#1e232d] dark:text-slate-200 dark:border-white/10 dark:hover:bg-(--color-primary) dark:hover:text-white dark:hover:border-(--color-primary)"
              title="Edit Product"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>

            {/* Delete Button */}
            <button
              onClick={() => setDeleteConfirmId(item.id)}
              className="flex items-center justify-center h-8 w-8 aspect-square p-0 rounded-full border transition-all duration-200 cursor-pointer shadow-xs active:scale-95 shrink-0
    bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-600 hover:text-white hover:border-rose-600
    dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20 dark:hover:bg-rose-600 dark:hover:text-white dark:hover:border-rose-600"
              title="Delete Product"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      },
    },
  ];

  const printableItems: PrintableItem[] = products.map((p) => ({
    id: p.id,
    barcode_id: p.barcode_id,
    product_name: p.product_name,
    selling_price: p.selling_price,
  }));

  const selectedProductsForBulkEdit = (
    selectedProductIds.length > 0
      ? products.filter((p) => selectedProductIds.includes(p.id))
      : products
  ).map((p) => ({
    id: p.id,
    barcode_id: p.barcode_id,
    product_name: p.product_name,
    selling_price: p.selling_price,
    has_stock_limit: p.has_stock_limit,
    stock_quantity: p.stock_quantity,
    low_stock_alert: p.low_stock_alert,
    status: p.status,
    image_url: p.image_url,
  }));

  return (
    <div
      className={`space-y-6 ${
        selectedProductIds.length > 0 ? 'pb-28 md:pb-16 lg:pb-16' : 'pb-1'
      }`}
    >
      {/* ADMIN EXCLUSIVE INDICATION GUIDE */}
      {isAdmin && <IndicationGuideBanner topicId="products" className="mb-2" />}

      {/* Search and Status Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-(--bg-card) p-3 rounded-xl border border-(--border-color) shadow-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items by name, internal barcode (PR-XXXX), or external barcode..."
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            className="w-full pl-10 pr-10 py-2 border border-(--border-color) rounded-lg bg-(--bg-input) text-xs text-(--color-text) placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-blue-500 transition-all font-medium"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-(--color-text) cursor-pointer rounded-full hover:bg-slate-200 dark:hover:bg-[#161920] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            Filter:
          </span>
          <select
            value={selectedStatusFilter}
            onChange={(e) => setSelectedStatusFilter(e.target.value)}
            className="px-3 py-1.5 bg-(--bg-input) border border-(--border-color) rounded-lg text-xs text-(--color-text) font-semibold outline-none focus:border-blue-500 transition-all cursor-pointer"
          >
            <option value="all">ALL ITEMS</option>
            <option value="active">VISIBLE</option>
            <option value="inactive">HIDDEN</option>
            <option value="limited">LIMITED STOCK</option>
            <option value="low_stock">LOW STOCK</option>
            <option value="unlimited">UNLIMITED STOCK</option>
          </select>
        </div>
      </div>

{/* Product actions sticky pin bar - shown when one or more items are selected */}
      {location.pathname.startsWith('/sales/products') &&
        !isNavFloatingOpen &&
        selectedProductIds.length >= 1 &&
        createPortal(
          (() => {
            const singleSelected =
              selectedProductIds.length === 1
                ? products.find((p) => p.id === selectedProductIds[0])
                : null;
            return (
              <ProductBulkActions
                selectedCount={selectedProductIds.length}
                selectedSummary={
                  singleSelected
                    ? {
                        name: singleSelected.product_name,
                        barcode: singleSelected.barcode_id || singleSelected.manufacturer_barcode,
                        price: Number(singleSelected.selling_price || 0),
                        stockText: singleSelected.has_stock_limit
                          ? `${singleSelected.stock_quantity} in stock`
                          : 'Unlimited stock',
                      }
                    : null
                }
                onOpenBarcode={
                  singleSelected
                    ? () => {
                        setBarcodeModalProduct(singleSelected);
                        setActiveBarcodeTab('system');
                      }
                    : undefined
                }
                onClear={resetActionState}
                onPrint={() => setShowPrintModal(true)}
                onBulkEdit={handleBulkEditClick}
                onRestock={() => setShowRestockModal(true)}
                onBulkDelete={() => setShowBulkDeleteModal(true)}
                isHidden={isNavFloatingOpen}
                isMultiSelect={isMultiSelect}
                onToggleMultiSelect={() => {
                  setIsMultiSelect((prev) => {
                    const next = !prev;
                    if (!next && selectedProductIds.length > 1) {
                      setSelectedProductIds([selectedProductIds[0]]);
                    }
                    return next;
                  });
                }}
                barcodeSlot={
                  singleSelected && singleSelected.barcode_id ? (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setBarcodeModalProduct(singleSelected);
                        setActiveBarcodeTab('system');
                      }}
                      className="w-full bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-2xl border border-slate-300 dark:border-white/15 shadow-2xl flex flex-col items-center justify-center cursor-pointer hover:ring-2 hover:ring-cyan-500 transition-all select-none group"
                      title="Click to view full screen barcode"
                    >
                      <div className="w-full flex items-center justify-between gap-3">
                        <div className="w-12 h-12 sm:w-14 sm:h-14 aspect-square rounded-xl overflow-hidden shrink-0 border border-slate-200 dark:border-white/10 bg-slate-100 flex items-center justify-center shadow-xs">
                          <ProductImage
                            src={singleSelected.image_url}
                            updatedAt={singleSelected.updated_at || singleSelected.created_at}
                            alt={singleSelected.product_name}
                            className="w-full h-full object-cover"
                            fallbackLetter={singleSelected.product_name[0]}
                            fallbackClassName="w-full h-full flex items-center justify-center bg-slate-900 text-white font-black text-base"
                          />
                        </div>

                        <div className="flex-1 min-w-0 bg-white rounded-lg p-1.5 flex flex-col items-center justify-center overflow-x-auto border border-slate-200 dark:border-slate-700 shadow-inner">
                          <BarcodeComponent
                            value={singleSelected.barcode_id}
                            width={1.8}
                            height={42}
                            margin={4}
                            displayValue={true}
                          />
                        </div>
                      </div>

                      <span className="text-[9px] font-bold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider mt-1.5 text-center block group-hover:underline">
                        Tap to enlarge barcode for phone camera
                      </span>
                    </div>
                  ) : null
                }
              />
            );
          })(),
          document.body
        )}

      {/* SELECTION CONTROL TOOLBAR (VISIBLE ON BOTH PC & MOBILE DURING SELECT MODE) */}
      {isSelectionActive && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-blue-500/10 dark:bg-blue-600/15 border-2 border-blue-500/30 rounded-2xl animate-fade-in shadow-xs select-none">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-mono font-bold text-xs flex items-center justify-center shadow-xs">
              {selectedProductIds.length}
            </span>
            <div className="flex flex-col">
              <span className="text-xs font-heading font-black uppercase tracking-wider text-(--color-text)">
                {isMultiSelect ? 'Multi-Select Mode' : 'Single-Select Mode'}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                {isMultiSelect
                  ? 'Click products or use checkboxes to select multiple items'
                  : 'Click any product to switch focus. Enable Multi-Select to select more'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Multi-Select Toggle Button */}
            <button
              type="button"
              onClick={() => {
                setIsMultiSelect((prev) => {
                  const next = !prev;
                  if (!next && selectedProductIds.length > 1) {
                    setSelectedProductIds([selectedProductIds[0]]);
                  }
                  return next;
                });
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer border active:scale-95 ${
                isMultiSelect
                  ? 'bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-400/40'
                  : 'bg-(--bg-card) text-slate-700 dark:text-slate-200 border-(--border-color) hover:border-blue-500'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span>Multi-Select</span>
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded font-extrabold uppercase ${
                  isMultiSelect
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {isMultiSelect ? 'ON' : 'OFF'}
              </span>
            </button>

            {/* Select All Button (Only available when Multi-Select is ON) */}
            {isMultiSelect && (
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="px-3 py-1.5 rounded-xl text-xs font-heading font-bold uppercase tracking-wider bg-(--bg-card) hover:bg-slate-200 dark:hover:bg-zinc-800 border border-(--border-color) text-(--color-text) transition-colors cursor-pointer active:scale-95"
              >
                {isAllSelected ? 'Unselect All' : `Select All (${filteredProducts.length})`}
              </button>
            )}

            {/* Deselect All / Clear Selection */}
            <button
              type="button"
              onClick={resetActionState}
              className="text-xs font-heading font-bold text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 uppercase tracking-wider px-3 py-1.5 hover:bg-rose-500/10 rounded-xl transition-all cursor-pointer active:scale-95"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Products Table & Mobile Cards */}
      {loading ? (
        <div className="p-1 rounded-2xl border border-(--border-color) bg-(--bg-card) overflow-x-auto w-full">
          <Table<Product>
            data={[]}
            columns={columns}
            itemsPerPage={itemsPerPage}
            loading={true}
          />
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="p-6 sm:p-8 text-center bg-(--bg-card) border border-(--border-color) rounded-2xl space-y-3">
          <div className="w-12 h-12 bg-slate-100 dark:bg-neutral-800 rounded-full flex items-center justify-center mx-auto text-slate-400">
            <PackageX className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-heading text-sm uppercase tracking-widest text-(--color-text)">
              No products found
            </h3>
            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
              No items match your active search configurations.
            </p>
          </div>
          {!hasAttemptedEmptyRefresh && (
            <div className="pt-1">
              <button
                type="button"
                disabled={isRefreshingEmpty}
                onClick={async () => {
                  setIsRefreshingEmpty(true);
                  try {
                    sessionStorage.removeItem('products_sanitized_list');
                    await fetchProducts(false);
                  } finally {
                    setHasAttemptedEmptyRefresh(true);
                    setIsRefreshingEmpty(false);
                  }
                }}
                className="px-4 py-2 bg-(--bg-input) hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-(--color-text) rounded-xl font-heading text-[10px] font-bold uppercase tracking-wider cursor-pointer border border-(--border-color) transition-all inline-flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingEmpty ? 'animate-spin' : ''}`}
                />
                <span>{isRefreshingEmpty ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* MOBILE VIEW */}
          <div className="space-y-3 md:hidden">
            {/* Mobile Product Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {filteredProducts.map((product) => {
                const isSelected = selectedProductIds.includes(product.id);
                const isHidden = product.status === 'Inactive';
                const diff = activeDiffs[product.id];
                const isAdded = diff?.type === 'added';
                const isUpdated = diff?.type === 'updated';
                const isDeleted = diff?.type === 'deleted';
                const oldPrice = diff?.previous?.selling_price;
                const oldStock = diff?.previous?.stock_quantity;

                const canSwipeProduct = isAdmin && !isDeleted;

                return (
                  <MobileSwipeCard
                    key={product.id}
                    enabled={canSwipeProduct}
                    cardRef={(el) => {
                      if (el) mobileCardRefs.current.set(product.id, el);
                      else mobileCardRefs.current.delete(product.id);
                    }}
                    swipeRightAction={{
                      label: 'EDIT',
                      icon: <Pencil className="w-4 h-4" />,
                      bgClassName: 'bg-blue-600',
                      disabled: !canSwipeProduct,
                      onTrigger: () => handleEditClick(product),
                    }}
                    swipeLeftAction={{
                      label: 'DELETE',
                      icon: <Trash2 className="w-4 h-4" />,
                      bgClassName: 'bg-rose-600',
                      disabled: !canSwipeProduct,
                      onTrigger: () => setDeleteConfirmId(product.id),
                    }}
                    onCardClick={() => {
                      if (isDeleted) return;
                      setSelectedProductIds((prev) => {
                        if (!isMultiSelect) {
                          const isCurrentlySelected = prev.includes(product.id);
                          const next = isCurrentlySelected ? [] : [product.id];
                          if (!isCurrentlySelected) {
                            setTimeout(() => {
                              const el = mobileCardRefs.current.get(product.id);
                              if (el) {
                                el.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center',
                                });
                              }
                            }, 100);
                          }
                          return next;
                        }

                        const isCurrentlySelected = prev.includes(product.id);
                        const next = isCurrentlySelected
                          ? prev.filter((id) => id !== product.id)
                          : [...prev, product.id];

                        if (next.length === 0) {
                          setIsMultiSelect(false);
                        }

                        // Auto-scroll and center card to middle of screen when selected
                        if (!isCurrentlySelected && next.length === 1) {
                          setTimeout(() => {
                            const el = mobileCardRefs.current.get(product.id);
                            if (el) {
                              el.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              });
                            }
                          }, 100);
                        }
                        return next;
                      });
                    }}
                    className={`capacitor-list-card p-4 border rounded-2xl relative flex flex-col gap-3 transition-[background-color,border-color,box-shadow] duration-200 cursor-pointer ${
                      isDeleted
                        ? '!bg-rose-500/15 border-rose-500 opacity-75 pointer-events-none'
                        : isAdded
                          ? '!bg-emerald-500/15 border-emerald-500 shadow-md ring-1 ring-emerald-500/40'
                          : isUpdated
                            ? '!bg-blue-500/15 border-blue-500 shadow-md ring-1 ring-blue-500/40'
                            : isSelected
                              ? 'bg-blue-500/10 border-blue-500 ring-1 ring-blue-500 shadow-sm'
                              : isHidden
                                ? 'bg-slate-200/50 dark:bg-neutral-900/40 opacity-60 text-slate-500 border-(--border-color)'
                                : 'bg-(--bg-card) border-(--border-color) hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {/* TOP SECTION: AVATAR BOX (SEE-THROUGH BLUE CHECKBOX LAYER) + PRODUCT NAME & PRICE + STACKED BADGES */}
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Clean Picture Box (No checkmark overlay) */}
                        <div className="relative shrink-0 w-14 h-14 rounded-2xl overflow-hidden select-none border border-(--border-color)">
                          <ProductImage
                            src={product.image_url}
                            updatedAt={product.updated_at || product.created_at}
                            alt={product.product_name}
                            className={`w-full h-full object-cover shrink-0 ${
                              isHidden || isDeleted ? 'grayscale opacity-65' : ''
                            }`}
                            fallbackLetter={product.product_name[0]}
                            fallbackClassName="w-full h-full bg-(--bg-page) flex items-center justify-center text-slate-400 dark:text-slate-300 font-black text-xl shadow-inner uppercase"
                          />

                          {/* Subtle indicator in multi-selection mode */}
                          {isSelectionActive && isMultiSelect && (
                            <div className="absolute top-1 left-1 pointer-events-none">
                              <div
                                className={`w-4 h-4 rounded-md flex items-center justify-center transition-all ${
                                  isSelected
                                    ? 'bg-blue-600 text-white shadow-xs'
                                    : 'border border-white/60 bg-black/40'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <h4
                            className={`font-bold text-sm sm:text-base text-(--color-text) break-words leading-snug uppercase ${
                              isDeleted ? 'line-through text-rose-500' : ''
                            }`}
                          >
                            {product.product_name.toUpperCase()}
                          </h4>

                          <div className="flex items-center gap-1.5 font-mono">
                            {oldPrice !== undefined &&
                              oldPrice !== product.selling_price && (
                                <span className="text-xs text-slate-400 line-through">
                                  ₱{oldPrice.toFixed(2)}
                                </span>
                              )}
                            <p className="font-extrabold text-emerald-500 dark:text-emerald-400 text-base leading-none tracking-tight">
                              ₱{Number(product.selling_price).toFixed(2)}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Stacked Status Badges on Top Right */}
                      <div className="flex flex-col items-end gap-1.5 shrink-0 pt-0.5">
                        {isAdded && (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-500 text-white shadow-xs">
                            NEW
                          </span>
                        )}
                        {isUpdated && (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-blue-600 text-white shadow-xs">
                            UPDATED
                          </span>
                        )}
                        {isDeleted && (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-rose-600 text-white shadow-xs">
                            REMOVED
                          </span>
                        )}

                        {/* Sync status badge */}
                        {(product as any).sync_status === 'pending' ||
                        String(product.id).startsWith('offline-') ||
                        String(product.id).startsWith('prod_off_') ? (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-amber-500/20 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center gap-1">
                            <RefreshCw className="w-2.5 h-2.5 animate-spin" /> PENDING
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Check className="w-2.5 h-2.5" /> SYNCED
                          </span>
                        )}

                        <span
                          className={`px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider ${
                            product.status === 'Active'
                              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 dark:text-emerald-400'
                              : 'bg-slate-500/10 border border-slate-500/20 text-slate-400'
                          }`}
                        >
                          {product.status === 'Active' ? 'VISIBLE' : 'HIDDEN'}
                        </span>
                      </div>
                    </div>

                    {/* BOTTOM SECTION: QUANTITY | BARCODES | EXTERNAL | INTERNAL */}
                    <div className="border-t border-(--border-color) pt-2.5 flex items-center justify-between gap-2 text-xs select-none">
                      {/* Left: QUANTITY */}
                      <div className="space-y-0.5 min-w-0">
                        <span className="text-slate-400 dark:text-slate-500 font-bold uppercase text-[9px] tracking-wider block leading-none">
                          QUANTITY
                        </span>
                        <span className="font-extrabold text-xs block leading-tight">
                          {oldStock !== undefined &&
                          oldStock !== product.stock_quantity ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                              <span className="line-through text-slate-400">
                                {oldStock}
                              </span>
                              <span>→</span>
                              <span className="text-blue-500">
                                {product.stock_quantity} UNITS
                              </span>
                            </span>
                          ) : !product.has_stock_limit ? (
                            <span className="text-blue-400 font-bold">UNLIMITED</span>
                          ) : product.stock_quantity === 0 ? (
                            <span className="text-rose-500 font-bold">OUT OF STOCK</span>
                          ) : product.low_stock_alert !== null &&
                            product.stock_quantity <= product.low_stock_alert ? (
                            <span className="text-amber-500 font-bold">
                              LOW ({product.stock_quantity})
                            </span>
                          ) : (
                            <span className="text-(--color-text) font-bold">
                              {product.stock_quantity} UNITS
                            </span>
                          )}
                        </span>
                      </div>

                      {/* Middle: BARCODES Header */}
                      <div className="text-[9px] font-bold tracking-widest uppercase text-slate-400 dark:text-slate-500 px-1 hidden xs:block">
                        BARCODES
                      </div>

                      {/* Right: EXTERNAL & INTERNAL Codes */}
                      <div className="flex items-center gap-3 sm:gap-4 text-right shrink-0">
                        <div className="space-y-0.5">
                          <span className="text-slate-400 dark:text-slate-500 font-bold uppercase text-[9px] tracking-wider block leading-none">
                            EXTERNAL
                          </span>
                          <span className="font-mono text-xs text-slate-400 dark:text-slate-300 font-medium block leading-tight">
                            {product.manufacturer_barcode || '—'}
                          </span>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-slate-400 dark:text-slate-500 font-bold uppercase text-[9px] tracking-wider block leading-none">
                            INTERNAL
                          </span>
                          <span className="font-mono font-bold text-xs text-(--color-text) block leading-tight">
                            {product.barcode_id || '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </MobileSwipeCard>
                );
              })}
            </div>
          </div>

          {/* DESKTOP VIEW */}
          <div className="hidden md:block p-1 rounded-2xl border border-(--border-color) bg-(--bg-card) overflow-x-auto lg:overflow-x-visible w-full">
            <Table<Product>
              data={filteredProducts}
              columns={columns}
              itemsPerPage={itemsPerPage}
              loading={false}
              getRowClassName={getRowStyle}
              onRowClick={handleRowClick}
            />
          </div>

          {/* QUICK ACTION: ADD NEW PRODUCT BUTTON (DESKTOP & TABLET ONLY) */}
          {isAdmin && (
            <motion.button
              whileHover={{ scale: 1.008 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              onClick={handleCreateClick}
              className="hidden sm:flex w-full py-3.5 px-4 rounded-2xl bg-(--color-primary) hover:bg-(--color-primary-hover) text-white font-heading font-black text-xs sm:text-sm tracking-wider uppercase items-center justify-center gap-2.5 shadow-md hover:shadow-lg transition-all duration-200 cursor-pointer border border-white/10 group mt-4 select-none"
            >
              <div className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center group-hover:rotate-90 transition-transform duration-300 shrink-0">
                <Plus className="w-4 h-4 text-white" />
              </div>
              <span>ADD NEW PRODUCT</span>
            </motion.button>
          )}
        </>
      )}

      {/* Create / Edit Form Modal */}
      {showFormModal && (
        <ProductFormModal
          isEditing={isEditing}
          formName={formName}
          setFormName={setFormName}
          formPrice={formPrice}
          setFormPrice={setFormPrice}
          formHasStockLimit={formHasStockLimit}
          setFormHasStockLimit={setFormHasStockLimit}
          formStockQuantity={formStockQuantity}
          setFormStockQuantity={setFormStockQuantity}
          formLowStockAlert={formLowStockAlert}
          setFormLowStockAlert={setFormLowStockAlert}
          formStatus={formStatus}
          setFormStatus={setFormStatus}
          formImageUrl={formImageUrl}
          setFormImageUrl={setFormImageUrl}
          formManufacturerBarcode={formManufacturerBarcode}
          setFormManufacturerBarcode={setFormManufacturerBarcode}
          formManufacturerSource={formManufacturerSource}
          setFormManufacturerSource={setFormManufacturerSource}
          showAdvanced={showAdvanced}
          setShowAdvanced={setShowAdvanced}
          saving={saving}
          uploading={uploading}
          onFileUpload={handleFileUpload}
          onSave={handleSaveProduct}
          onClose={() => setShowFormModal(false)}
          onExplicitCancel={clearCreateDraft}
          existingProducts={products}
          editingProductId={selectedProductId}
        />
      )}

      {/* Destructive Delete Confirm Dialog */}
      {deleteConfirmId &&
        createPortal(
          (() => {
            const productToDelete = products.find(
              (p) => p.id === deleteConfirmId
            );
            if (!productToDelete) return null;
            return (
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) setDeleteConfirmId(null);
                }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-fade-in text-xs text-(--color-text)"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="modal-readable-surface bg-(--bg-card) border border-slate-300/90 dark:border-slate-700/80 rounded-3xl w-full max-w-md shadow-2xl p-6 text-center space-y-5 animate-scale-up"
                >
                  <div className="w-14 h-14 bg-red-500/10 border border-red-500/20 text-red-500 rounded-full flex items-center justify-center mx-auto shadow-inner">
                    <Trash2 className="w-6 h-6 animate-bounce" />
                  </div>

                  <div className="space-y-1">
                    <h4 className="font-heading text-sm tracking-wider uppercase text-red-600 dark:text-red-400">
                      Confirm Deletion
                    </h4>
                    <p className="text-slate-600 dark:text-slate-300 text-xs font-medium leading-relaxed font-sans">
                      You are about to move this item to your products recycle
                      bin. You can recover it from the Recycle Bin within 30
                      days.
                    </p>
                  </div>

                  <div className="p-4 bg-slate-100 dark:bg-[#1e232d] border border-(--border-color) rounded-2xl flex items-center gap-4 text-left shadow-inner">
                    <ProductImage
                      src={productToDelete.image_url}
                      updatedAt={productToDelete.updated_at || productToDelete.created_at}
                      alt={productToDelete.product_name}
                      className="w-16 h-16 rounded-xl object-cover border border-(--border-color) shadow-sm shrink-0"
                      fallbackLetter={productToDelete.product_name[0]}
                      fallbackClassName="w-16 h-16 rounded-xl bg-(--bg-page) border border-(--border-color) flex items-center justify-center text-slate-400 font-heading text-lg uppercase shadow-inner shrink-0"
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="text-[10px] font-bold text-red-500 uppercase tracking-widest block leading-none">
                        Catalog Item
                      </span>
                      <h5 className="font-extrabold text-sm leading-snug break-words text-(--color-text)">
                        {productToDelete.product_name}
                      </h5>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[10px]">
                        <span className="font-mono font-bold text-slate-600 dark:text-slate-300">
                          {productToDelete.barcode_id}
                        </span>
                        <span className="text-slate-500">•</span>
                        <span className="font-semibold text-emerald-500">
                          ₱{productToDelete.selling_price.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2.5 pt-2">
                    <button
                      onClick={() => setDeleteConfirmId(null)}
                      className="px-4 py-2.5 border border-(--border-color) bg-(--bg-card) text-slate-500 hover:text-slate-200 rounded-xl text-[10px] font-heading tracking-wider uppercase cursor-pointer"
                    >
                      No, Cancel
                    </button>
                    <button
                      onClick={() => handleDeleteProduct(productToDelete.id)}
                      className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-[10px] font-heading tracking-wider uppercase cursor-pointer transition-all flex items-center justify-center gap-1.5 font-bold shadow-lg shadow-red-600/20"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* Barcode Print Workspace Modal */}
      {showPrintModal && (
        <BarcodePrintModal
          products={printableItems}
          initialSelectedIds={selectedProductIds}
          onClose={() => setShowPrintModal(false)}
        />
      )}

      {/* Spreadsheet Bulk Editor Modal */}
      {showBulkEditModal && (
        <BulkEditModal
          isOpen={showBulkEditModal}
          onClose={() => setShowBulkEditModal(false)}
          selectedProducts={selectedProductsForBulkEdit}
          onSaveSuccess={() => {
            setSelectedProductIds([]);
            fetchProducts(true);
          }}
        />
      )}

      {/* Restock Products Editor Modal */}
      {showRestockModal && (
        <RestockProductsModal
          isOpen={showRestockModal}
          onClose={() => setShowRestockModal(false)}
          products={products.filter((p) => p.has_stock_limit)}
          allCatalogProducts={products}
          onOpenStockMovements={() => setShowStockMovementModal(true)}
          onRestockSuccess={() => {
            setSelectedProductIds([]);
            fetchProducts(true);
          }}
        />
      )}

      {/* Stock Movement History Modal */}
      {showStockMovementModal && (
        <StockMovementHistoryModal
          isOpen={showStockMovementModal}
          onClose={() => setShowStockMovementModal(false)}
          onOpenRestockModal={() => setShowRestockModal(true)}
        />
      )}

      {/* Bulk Deletion Confirmation Modal */}
      {showBulkDeleteModal &&
        createPortal(
          <div className="fixed inset-0 z-10000 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-fade-in">
            <div className="bg-(--bg-card) border border-(--border-color) rounded-3xl w-full max-w-md shadow-2xl p-6 text-center space-y-5 animate-scale-up text-xs text-(--color-text)">
              <div className="w-14 h-14 bg-red-500/10 border border-red-500/20 text-red-500 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <Trash2 className="w-6 h-6 animate-bounce" />
              </div>

              <div className="space-y-1">
                <h4 className="font-heading text-sm tracking-wider uppercase text-red-500">
                  Confirm Deletion
                </h4>
                <p className="text-slate-500 dark:text-slate-400 text-[11px] font-medium leading-relaxed font-sans">
                  You are about to move these{' '}
                  <strong>{selectedProductIds.length}</strong> selected products
                  to your products recycle bin. You can restore them from the
                  Recycle Bin within 30 days.
                </p>
              </div>

              <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1 my-4">
                {products
                  .filter((p) => selectedProductIds.includes(p.id))
                  .map((productToDelete) => (
                    <div
                      key={productToDelete.id}
                      className="p-3 bg-slate-100 dark:bg-[#1e232d] border border-(--border-color) rounded-2xl flex items-center gap-4 text-left shadow-inner"
                    >
                      <ProductImage
                        src={productToDelete.image_url}
                        updatedAt={productToDelete.updated_at || productToDelete.created_at}
                        alt={productToDelete.product_name}
                        className="w-12 h-12 rounded-xl object-cover border border-(--border-color) shadow-sm shrink-0"
                        fallbackLetter={productToDelete.product_name[0]}
                        fallbackClassName="w-12 h-12 rounded-xl bg-(--bg-page) border border-(--border-color) flex items-center justify-center text-slate-400 font-heading text-lg uppercase shadow-inner shrink-0"
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        <span className="text-[9px] font-heading font-black tracking-widest text-rose-500 uppercase block leading-none">
                          Catalog Item
                        </span>
                        <h5 className="font-bold text-xs break-words leading-snug text-(--color-text)">
                          {productToDelete.product_name}
                        </h5>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[10px]">
                          <span className="font-mono font-bold text-slate-500 dark:text-slate-400">
                            {productToDelete.barcode_id}
                          </span>
                          <span className="text-slate-500">•</span>
                          <span className="font-semibold text-emerald-500">
                            ₱{productToDelete.selling_price.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>

              <div className="flex items-center justify-center gap-2.5 pt-2">
                <button
                  onClick={() => setShowBulkDeleteModal(false)}
                  className="px-4 py-2.5 border border-(--border-color) bg-(--bg-card) text-slate-500 hover:text-slate-200 rounded-xl text-[10px] font-heading tracking-wider uppercase cursor-pointer"
                >
                  No, Cancel
                </button>
                <button
                  onClick={handleSaveBulkDelete}
                  disabled={saving}
                  className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-[10px] font-heading tracking-wider uppercase cursor-pointer transition-all flex items-center justify-center gap-1.5 font-bold shadow-lg shadow-red-600/20"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Product Recovery Bin Modal */}
      {isAdmin && (
        <ProductRecoveryModal
          isOpen={showRecoveryModal}
          onClose={() => setShowRecoveryModal(false)}
          onRestoreSuccess={() => {
            fetchProducts(true);
          }}
        />
      )}

      {/* QUICK-SCAN FULL SCREEN BARCODE MODAL */}
      {barcodeModalProduct &&
        createPortal(
          <div className="fixed inset-0 z-[12000] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in text-(--color-text) select-none">
            <div className="bg-slate-900 border border-white/15 rounded-3xl w-full max-w-md shadow-2xl p-5 text-center space-y-4 animate-scale-up relative">
              <button
                type="button"
                onClick={() => setBarcodeModalProduct(null)}
                className="absolute top-4 right-4 w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2.5 text-left pr-8">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                  <BarcodeIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-heading font-black text-sm text-white uppercase break-words leading-snug">
                    {barcodeModalProduct.product_name}
                  </h3>
                  <p className="text-xs font-mono font-bold text-emerald-400">
                    ₱{barcodeModalProduct.selling_price.toFixed(2)}
                  </p>
                </div>
              </div>

              {barcodeModalProduct.manufacturer_barcode && (
                <div className="flex items-center p-1 bg-zinc-950 border border-zinc-800 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveBarcodeTab('system')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                      activeBarcodeTab === 'system'
                        ? 'bg-cyan-500 text-black shadow-md'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Internal Barcode ({barcodeModalProduct.barcode_id})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBarcodeTab('mfg')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                      activeBarcodeTab === 'mfg'
                        ? 'bg-amber-400 text-black shadow-md'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    External Barcode
                  </button>
                </div>
              )}

              {/* HIGH-CONTRAST SCANNING TARGET WITH REQUIRED QUIET ZONES */}
              <div className="bg-white p-5 rounded-2xl border-4 border-cyan-500/40 shadow-2xl flex flex-col items-center justify-center">
                <div className="w-full flex items-center justify-center overflow-x-auto py-1">
                  <BarcodeComponent
                    value={
                      activeBarcodeTab === 'mfg' &&
                      barcodeModalProduct.manufacturer_barcode
                        ? barcodeModalProduct.manufacturer_barcode
                        : barcodeModalProduct.barcode_id
                    }
                    width={2.2}
                    height={85}
                    margin={16}
                    displayValue={true}
                  />
                </div>
                <span className="text-[10px] font-mono font-black text-slate-700 uppercase tracking-widest mt-1">
                  {activeBarcodeTab === 'mfg' &&
                  barcodeModalProduct.manufacturer_barcode
                    ? `EXT: ${barcodeModalProduct.manufacturer_barcode}`
                    : `INT: ${barcodeModalProduct.barcode_id}`}
                </span>
              </div>

              <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-[10px] font-bold text-cyan-300 space-y-0.5">
                <p>⚡ Point your phone camera directly at the white card above.</p>
                <p className="text-slate-400">Hold phone 15–25cm away for instant autofocus recognition.</p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const code =
                      activeBarcodeTab === 'mfg' &&
                      barcodeModalProduct.manufacturer_barcode
                        ? barcodeModalProduct.manufacturer_barcode
                        : barcodeModalProduct.barcode_id;
                    navigator.clipboard.writeText(code);
                    setHasCopiedBarcode(true);
                    setTimeout(() => setHasCopiedBarcode(false), 2000);
                  }}
                  className="flex-1 py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {hasCopiedBarcode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setBarcodeModalProduct(null)}
                  className="flex-1 py-2.5 px-3 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer shadow-md"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MOBILE DIRECT ACTION BOTTOM BAR FOR PRODUCTS */}
      {location.pathname.startsWith('/sales/products') &&
        selectedProductIds.length === 0 &&
        createPortal(
          <div
            style={{ position: 'fixed' }}
            className={`md:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] left-3 right-3 h-14 bg-(--bg-card)/95 backdrop-blur-xl border border-(--border-color) rounded-2xl flex items-center justify-between px-3.5 z-[195] shadow-2xl transition-all duration-300 ease-in-out ${
              isNavFloatingOpen
                ? 'translate-y-24 opacity-0 pointer-events-none'
                : 'translate-y-0 opacity-100 pointer-events-auto'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-heading font-bold text-(--color-text) select-none min-w-0 pr-2">
              <div className="flex items-center gap-1 text-blue-700 dark:text-blue-400 shrink-0">
                <Package className="w-3.5 h-3.5" />
                <span className="text-[11px]">{products.length} Products</span>
              </div>
              <span className="text-slate-300 dark:text-zinc-700">•</span>
              <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 shrink-0">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] whitespace-nowrap">
                  {stats.active} Active
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowRecoveryModal(true)}
                  className="w-9 h-9 aspect-square p-0 shrink-0 rounded-full bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 border border-amber-500/20 flex items-center justify-center cursor-pointer transition-colors active:scale-95"
                  title="Recycle Bin"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowStockMovementModal(true)}
                  className="w-9 h-9 aspect-square p-0 shrink-0 rounded-full bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 border border-emerald-500/20 flex items-center justify-center cursor-pointer transition-colors active:scale-95"
                  title="Stock Movements"
                >
                  <Boxes className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPrintModal(true)}
                className="w-9 h-9 aspect-square p-0 shrink-0 rounded-full bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 border border-blue-500/20 flex items-center justify-center cursor-pointer transition-colors active:scale-95"
                title="Print Sheet Labels"
              >
                <Printer className="w-4 h-4" />
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={handleCreateClick}
                  className="w-9 h-9 xs:w-auto xs:px-3 rounded-full xs:rounded-xl bg-(--color-primary) hover:bg-(--color-primary-hover) text-white flex items-center justify-center gap-1 text-xs font-heading font-bold uppercase tracking-wider shadow-md border border-white/10 cursor-pointer active:scale-95 transition-transform shrink-0"
                  title="Add New Item"
                >
                  <Plus className="w-4 h-4" />
                  <span className="text-[10px] hidden xs:inline">Add</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
