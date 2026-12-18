// src/pages/scanner/ScannerPage.tsx
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  X,
  QrCode,
  Search,
  RefreshCw,
  CheckCircle2,
  SwitchCamera,
  ArrowRight,
  ShoppingBag,
  ShieldCheck,
  RotateCcw,
  Calendar,
  Clock,
  CircleDollarSign,
  CreditCard,
  Smartphone,
  Plus,
  Minus,
  Trash2,
  ChevronUp,
  Maximize2,
  Package,
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  Barcode as BarcodeIcon,
} from 'lucide-react';
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useTransform,
  animate,
} from 'motion/react';
import { toast } from 'react-toastify';
import { Capacitor } from '@capacitor/core';
import {
  CameraBarcodeScanner,
  getFriendlyCameraError,
  stopMediaStreamTracks,
  type CameraDeviceInfo,
} from '../../lib/cameraScanner';
import { useAuthStore } from '../../stores/authStore';
import { useScannerStore } from '../../stores/useScannerStore';
import {
  scannerService,
  parseScannedMemberCode,
  type HybridScanResult,
  type HybridProductResult,
} from './scannerService';
import { Button } from '../../components/ui/Button';
import { supabase } from '../../lib/supabase/client';
import { logAudit } from '../../lib/supabase/audit';
import { ImageZoomModal } from './ImageZoomModal';
import { useSessionLock } from '../../hooks/useSessionLock';
import { useBatterySaver } from '../../hooks/useBatterySaver';
import { sanitizeFilterValue } from '../../lib/securityUtils';
import { CachedImg } from '../../components/common/CachedImg';
import {
  calculateCartTotals,
  calculateCashSettlement,
  calculateMemberEntryFee,
  evaluateCartStockDelta,
  isValidGcashReference,
  sanitizeGcashReferenceInput,
  shouldShowQuickRenew,
} from '../../utils/posCalculations';
import type { Member } from '../../types/members';
import beepSoundUrl from '../../assets/beep-scanner.mp3';

let sharedScannerBeepAudio: HTMLAudioElement | null = null;
const playBeepSound = () => {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(60);
      } catch {
        // Ignore vibration errors
      }
    }
    if (!sharedScannerBeepAudio) {
      sharedScannerBeepAudio = new Audio(beepSoundUrl);
    }
    sharedScannerBeepAudio.currentTime = 0;
    sharedScannerBeepAudio.play().catch((err) => {
      console.warn('Audio playback prevented or failed:', err);
    });
  } catch (err) {
    console.warn('Audio creation error:', err);
  }
};

const getCameraErrorMessage = getFriendlyCameraError;

interface ScannerPageProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export const ScannerPage: React.FC<ScannerPageProps> = ({
  isOpen: propIsOpen,
  onClose: propOnClose,
}) => {
  const navigate = useNavigate();
  const { user } = useAuthStore() as any;
  const { isLocked, getLockReason } = useSessionLock();
  const { isBatterySaver } = useBatterySaver();

  // Connect to store if props not passed directly
  const storeIsOpen = useScannerStore((s) => s.isOpen);
  const storeCloseScanner = useScannerStore((s) => s.closeScanner);

  const isOpen = propIsOpen !== undefined ? propIsOpen : storeIsOpen;
  const handleClose = useCallback(() => {
    if (propOnClose) {
      propOnClose();
    } else {
      storeCloseScanner();
    }
  }, [propOnClose, storeCloseScanner]);

  const qrRegionId = 'hybrid-qr-reader';

  // Active Scanner References
  const scannerRef = useRef<CameraBarcodeScanner | null>(null);
  const stopPromiseRef = useRef<Promise<void> | null>(null);
  const isExitingRef = useRef<boolean>(false);
  const isProcessingRef = useRef<boolean>(false);

  // Scan Debounce / Cooldown Ref
  const lastScannedRef = useRef<{ code: string; timestamp: number }>({
    code: '',
    timestamp: 0,
  });

  // Manual Input Ref
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  // Scan Mode: 'qr' (square reticle) vs 'barcode' (rectangle reticle)
  const [scanMode, setScanMode] = useState<'qr' | 'barcode'>('qr');
  const scanModeRef = useRef<'qr' | 'barcode'>('qr');
  scanModeRef.current = scanMode;

  // Scanner State & Scan FX Animation State ('idle' | 'scanning' | 'success')
  const [manualCode, setManualCode] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<
    'idle' | 'scanning' | 'success'
  >('idle');
  const [scanResult, setScanResult] = useState<HybridScanResult | null>(null);

  // Flashlight / Torch State
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [hasTorchCapability, setHasTorchCapability] = useState(false);

  // Camera Switching Lock State
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);

  // Photo Zoom Modal State
  const [zoomImage, setZoomImage] = useState<{
    url: string;
    title: string;
  } | null>(null);

  // Product Cart & Recently Scanned State
  const [productCart, setProductCart] = useState<
    Array<{ product: HybridProductResult; quantity: number }>
  >([]);
  const [lastScannedProduct, setLastScannedProduct] = useState<{
    product: HybridProductResult;
    quantity: number;
  } | null>(null);
  const [isCartModalOpen, setIsCartModalOpen] = useState(false);
  const [isMobileCartViewport, setIsMobileCartViewport] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth < 640 : true
  );
  const [isCartSheetExpanded, setIsCartSheetExpanded] = useState<boolean>(false);
  const getRestingCartY = () =>
    typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.24) : 192;
  const cartSheetY = useMotionValue<number>(getRestingCartY());
  const cartFooterY = useTransform(cartSheetY, (v) => {
    const restingY = getRestingCartY();
    return -Math.min(Math.max(0, v), restingY);
  });
  const isDraggingCartRef = useRef<boolean>(false);
  const cartPointerStartYRef = useRef<number>(0);
  const cartStartYRef = useRef<number>(getRestingCartY());
  const cartHasMovedRef = useRef<boolean>(false);
  const [salePaymentMethod, setSalePaymentMethod] = useState<'Cash' | 'GCash'>(
    'Cash'
  );
  const [saleAmountReceived, setSaleAmountReceived] = useState('');
  const [saleReferenceNumber, setSaleReferenceNumber] = useState('');
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);

  const productCartRef = useRef(productCart);
  productCartRef.current = productCart;

  // Administrative Override Toggle & Attendance Payment Settlement
  const [adminOverride, setAdminOverride] = useState(false);
  const [isPaymentConfirmed, setIsPaymentConfirmed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'GCash'>('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');

  // Dynamic Rates Configuration State
  const [yearlyMemberFee, setYearlyMemberFee] = useState(50);
  const [gcashFeeRate, setGcashFeeRate] = useState(10);

  // Camera Facing Mode & Device State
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
  const [activeCameraId, setActiveCameraId] = useState<string>('');

  const [isSubmittingCheckIn, setIsSubmittingCheckIn] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileCartViewport(window.innerWidth < 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Reset states when opened/closed
  useEffect(() => {
    if (!isOpen) {
      setProductCart([]);
      setLastScannedProduct(null);
      setIsCartModalOpen(false);
      setIsCartSheetExpanded(false);
      setScanResult(null);
      setScanFeedback('idle');
      setIsSwitchingCamera(false);
      isExitingRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isCartModalOpen) return;
    isDraggingCartRef.current = false;
    if (!isMobileCartViewport) {
      cartSheetY.set(0);
      setIsCartSheetExpanded(false);
      return;
    }
    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const restingY = Math.round(screenH * 0.24);
    setIsCartSheetExpanded(false);
    cartSheetY.set(screenH);
    const controls = animate(cartSheetY, restingY, {
      type: 'spring',
      damping: 30,
      stiffness: 340,
      mass: 0.85,
    });
    return () => controls.stop();
  }, [isCartModalOpen, isMobileCartViewport, cartSheetY]);

  const handleCartPointerDown = (e: React.PointerEvent) => {
    if (!isMobileCartViewport) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('textarea')
    ) {
      return;
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    cartSheetY.stop();
    isDraggingCartRef.current = true;
    cartHasMovedRef.current = false;
    cartPointerStartYRef.current = e.clientY;
    cartStartYRef.current = cartSheetY.get();
  };

  const handleCartPointerMove = (e: React.PointerEvent) => {
    if (!isDraggingCartRef.current) return;
    const deltaY = e.clientY - cartPointerStartYRef.current;

    if (Math.abs(deltaY) > 4) {
      cartHasMovedRef.current = true;
    }

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const maxDragY = Math.round(screenH * 0.85);
    const nextY = Math.max(0, Math.min(maxDragY, cartStartYRef.current + deltaY));
    cartSheetY.set(nextY);
  };

  const handleCartPointerUp = (e: React.PointerEvent) => {
    if (!isDraggingCartRef.current) return;
    isDraggingCartRef.current = false;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const currentY = cartSheetY.get();
    const restingY = Math.round(screenH * 0.24);

    if (!cartHasMovedRef.current) {
      const expanding = currentY > screenH * 0.12;
      const targetY = expanding ? 0 : restingY;
      setIsCartSheetExpanded(expanding);
      animate(cartSheetY, targetY, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    const visiblePercent = ((screenH - currentY) / screenH) * 100;

    if (visiblePercent < 48) {
      animate(cartSheetY, screenH, {
        duration: 0.18,
        ease: 'easeIn',
      }).then(() => {
        setIsCartModalOpen(false);
      });
      return;
    }

    if (visiblePercent > 88) {
      setIsCartSheetExpanded(true);
      animate(cartSheetY, 0, {
        type: 'spring',
        damping: 30,
        stiffness: 360,
        mass: 0.85,
      });
      return;
    }

    setIsCartSheetExpanded(false);
    animate(cartSheetY, restingY, {
      type: 'spring',
      damping: 30,
      stiffness: 360,
      mass: 0.85,
    });
  };

  // Fetch rates
  useEffect(() => {
    const fetchRates = async () => {
      try {
        const { data } = await supabase
          .from('rates_config')
          .select('yearly_walk_in, gcash_fee')
          .eq('id', 1)
          .maybeSingle();

        if (data) {
          setYearlyMemberFee(Number(data.yearly_walk_in) || 50);
          setGcashFeeRate(Number(data.gcash_fee) ?? 10);
        }
      } catch (err) {
        console.warn('Failed to load rates_config:', err);
      }
    };
    fetchRates();
  }, []);

  const { baseFee: entryFee, totalEntryFee } = useMemo(() => {
    if (!scanResult?.member) {
      return { baseFee: 0, gcashFee: 0, totalEntryFee: 0 };
    }
    return calculateMemberEntryFee(
      scanResult.member.membershipPlan,
      yearlyMemberFee,
      paymentMethod,
      gcashFeeRate
    );
  }, [scanResult, yearlyMemberFee, paymentMethod, gcashFeeRate]);

  const {
    subtotal: cartSubtotal,
    gcashFee: cartGcashFee,
    totalPayable: cartTotalPayable,
  } = useMemo(
    () =>
      calculateCartTotals(
        productCart.map((item) => ({
          unitPrice: item.product.sellingPrice,
          quantity: item.quantity,
        })),
        salePaymentMethod,
        gcashFeeRate
      ),
    [productCart, salePaymentMethod, gcashFeeRate]
  );

  useEffect(() => {
    if (salePaymentMethod === 'Cash') {
      setSaleAmountReceived(
        cartTotalPayable > 0 ? cartTotalPayable.toString() : ''
      );
    } else {
      setSaleAmountReceived('');
    }
  }, [salePaymentMethod, cartTotalPayable]);

  useEffect(() => {
    setAdminOverride(false);
    setIsPaymentConfirmed(false);
    setPaymentMethod('Cash');
    setReferenceNumber('');
  }, [scanResult]);

  const forceStopCamera = useCallback(async () => {
    if (stopPromiseRef.current) {
      await stopPromiseRef.current;
      return;
    }

    const stopTask = (async () => {
      try {
        if (scannerRef.current) {
          const instance = scannerRef.current;
          scannerRef.current = null;
          await instance.stop();
        }
      } catch (err) {
        console.warn('Camera stop warning:', err);
      } finally {
        stopMediaStreamTracks(qrRegionId);
        setTorchEnabled(false);
        setHasTorchCapability(false);
      }
    })();

    stopPromiseRef.current = stopTask;
    await stopTask;
    stopPromiseRef.current = null;
  }, []);

  const triggerSuccessAnimation = () => {
    setScanFeedback('success');
    setTimeout(() => {
      setScanFeedback('idle');
    }, 1200);
  };

  const toggleTorch = async () => {
    try {
      const nextTorch = !torchEnabled;
      if (scannerRef.current) {
        await scannerRef.current.toggleTorch(nextTorch);
        setTorchEnabled(nextTorch);
        return;
      }
      const videoElement = document.querySelector(
        `#${qrRegionId} video`
      ) as HTMLVideoElement | null;
      if (videoElement && videoElement.srcObject) {
        const stream = videoElement.srcObject as MediaStream;
        const track = stream.getVideoTracks()[0];
        if (track) {
          await track.applyConstraints({
            advanced: [{ torch: nextTorch } as any],
          });
          setTorchEnabled(nextTorch);
        }
      }
    } catch (err) {
      toast.warn('Flashlight not supported on this device/camera.');
    }
  };

  const handleProcessScan = async (
    rawCode: string,
    source: 'camera' | 'manual' = 'camera'
  ) => {
    let cleanCode = rawCode.replace(/[\x00-\x1F\x7F-\x9F\uFFFD]/g, '').trim();
    if (!cleanCode) return;

    if (cleanCode.startsWith('{') && cleanCode.endsWith('}')) {
      try {
        const parsed = JSON.parse(cleanCode);
        const extracted =
          parsed.registrationId ||
          parsed.registration_id ||
          parsed.regId ||
          parsed.reg_id ||
          parsed.memberId ||
          parsed.member_id ||
          parsed.id;
        if (extracted && typeof extracted === 'string') {
          cleanCode = extracted.trim();
        }
      } catch {}
    }

    const now = Date.now();
    const SCAN_COOLDOWN_MS = 1400;

    if (
      lastScannedRef.current.code.toUpperCase() === cleanCode.toUpperCase() &&
      now - lastScannedRef.current.timestamp < SCAN_COOLDOWN_MS
    ) {
      return;
    }
    lastScannedRef.current = { code: cleanCode, timestamp: now };

    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    setScanFeedback('scanning');

    try {
      const currentCart = productCartRef.current;
      const isCartMode = currentCart.length > 0;
      const currentHint = scanModeRef.current;
      let result = await scannerService.processHybridScan(
        cleanCode,
        currentHint
      );

      if (
        result.type === 'unknown' ||
        (result.type !== 'product' &&
          result.type !== 'member' &&
          result.type !== 'registration')
      ) {
        try {
          const safeCleanCode = sanitizeFilterValue(cleanCode);
          const { data: regData } = safeCleanCode
            ? await supabase
                .from('online_registrations')
                .select('*')
                .or(`id.ilike.${safeCleanCode},phone.eq.${safeCleanCode}`)
                .limit(1)
                .maybeSingle()
            : { data: null };

          if (regData) {
            result = {
              type: 'registration',
              registration: regData,
              rawCode: cleanCode,
            };
          }
        } catch {}
      }

      if (isCartMode && (result.type !== 'product' || !result.product)) {
        toast.error(
          'Cart mode active: only product barcodes (PR-XXXX / External Barcode) are allowed.',
          { toastId: 'cart-only-products' }
        );
        return;
      }

      if (result.type === 'product' && result.product) {
        const scannedProduct = result.product;
        const availableStock = Number(scannedProduct.stockQuantity) || 0;

        if (scannedProduct.status === 'Inactive' || scannedProduct.isHidden) {
          toast.error(
            `❌ "${scannedProduct.productName}" is INACTIVE/HIDDEN.`,
            {
              toastId: `hidden-${scannedProduct.id}`,
            }
          );
          return;
        }

        if (scannedProduct.hasStockLimit && availableStock <= 0) {
          toast.error(`❌ "${scannedProduct.productName}" is OUT OF STOCK.`, {
            toastId: `out-of-stock-${scannedProduct.id}`,
          });
          return;
        }

        const existingItem = currentCart.find(
          (item) => item.product.id === scannedProduct.id
        );

        // Camera barcode scan should scan each product only once while already selected in cart
        if (existingItem && source === 'camera') {
          toast.info(
            `"${scannedProduct.productName}" is already selected in cart. Adjust quantity using + / - buttons.`,
            { toastId: `already-selected-${scannedProduct.id}` }
          );
          return;
        }

        const currentQty = existingItem ? existingItem.quantity : 0;
        const targetQty = currentQty + 1;

        if (scannedProduct.hasStockLimit && targetQty > availableStock) {
          toast.error(
            `⚠️ Max stock reached! Only ${availableStock} unit(s) available for "${scannedProduct.productName}".`,
            { toastId: `stock-limit-${scannedProduct.id}` }
          );
          return;
        }

        playBeepSound();
        triggerSuccessAnimation();

        const nextCart = (() => {
          const existingIdx = currentCart.findIndex(
            (item) => item.product.id === scannedProduct.id
          );
          if (existingIdx > -1) {
            const updated = [...currentCart];
            updated[existingIdx] = {
              ...updated[existingIdx],
              quantity: targetQty,
              product: scannedProduct,
            };
            return updated;
          }
          return [...currentCart, { product: scannedProduct, quantity: 1 }];
        })();
        productCartRef.current = nextCart;

        setProductCart((prev) => {
          const existingIdx = prev.findIndex(
            (item) => item.product.id === scannedProduct.id
          );
          if (existingIdx > -1) {
            const updated = [...prev];
            updated[existingIdx] = {
              ...updated[existingIdx],
              quantity: targetQty,
              product: scannedProduct,
            };
            return updated;
          }
          return [...prev, { product: scannedProduct, quantity: 1 }];
        });

        setLastScannedProduct({ product: scannedProduct, quantity: targetQty });
        toast.success(
          `Scanned: ${scannedProduct.productName} (${targetQty}x)`,
          { toastId: `cart-scan-${scannedProduct.id}` }
        );
      } else if (result.type === 'registration' && result.registration) {
        if (result.registration.status !== 'Pending') {
          toast.warning(
            `Registration ticket ${result.registration.id} has already been ${result.registration.status.toLowerCase()}.`,
            { toastId: `reg-${result.registration.id}` }
          );
          return;
        }

        playBeepSound();
        triggerSuccessAnimation();
        toast.success(
          `Validated Pre-Registration: ${result.registration.full_name}`
        );
        isExitingRef.current = true;
        forceStopCamera();
        handleClose();
        navigate('/members/plans', {
          state: {
            openWizard: true,
            initialStep: 2,
            initialIntakeMode: 'Manual',
            prefillData: result.registration,
          },
        });
        return;
      } else if (result.type === 'member' && result.member) {
        const todayDateStr = new Date().toISOString().split('T')[0];
        const { data: todayAtt } = await supabase
          .from('attendance')
          .select('id')
          .is('deleted_at', null)
          .eq('member_id', result.member.memberId)
          .gte('check_in_time', `${todayDateStr}T00:00:00.000Z`)
          .lte('check_in_time', `${todayDateStr}T23:59:59.999Z`)
          .limit(1);

        result.member.alreadyCheckedInToday = Boolean(
          todayAtt && todayAtt.length > 0
        );

        playBeepSound();
        triggerSuccessAnimation();
        forceStopCamera();
        setScanResult(result);
      } else {
        toast.error(
          `Unrecognized code: "${cleanCode.length > 25 ? cleanCode.substring(0, 25) + '...' : cleanCode}"`,
          { toastId: 'unrecognized-code-toast' }
        );
      }
    } catch (err) {
      toast.error('Failed to process scanned code.');
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
      setScanFeedback('idle');
    }
  };

  // Update scan mode dynamically without tearing down active camera stream
  useEffect(() => {
    scannerRef.current?.setMode(scanMode);
  }, [scanMode]);

  // Camera Lifecycle
  useEffect(() => {
    if (!isOpen) {
      forceStopCamera();
      return;
    }

    if (
      scanResult &&
      (scanResult.type === 'member' || scanResult.type === 'registration')
    ) {
      return;
    }

    let isCancelled = false;

    const initScanner = async () => {
      await forceStopCamera();
      // Allow camera driver 150ms to cleanly release sensor lock
      await new Promise((r) => setTimeout(r, 150));
      if (isCancelled || isExitingRef.current) return;

      const element = document.getElementById(qrRegionId);
      if (!element || isCancelled || isExitingRef.current) return;

      try {
        const scanner = new CameraBarcodeScanner();
        scannerRef.current = scanner;

        const isCapacitorNative = Capacitor.isNativePlatform();
        const isMobileWeb =
          typeof window !== 'undefined' && window.innerWidth < 1024;

        const targetFps = isBatterySaver
          ? 7
          : isCapacitorNative
            ? 8
            : isMobileWeb
              ? 10
              : 12;

        try {
          await scanner.start({
            containerId: qrRegionId,
            mode: scanModeRef.current,
            deviceId: selectedCameraId || undefined,
            facingMode,
            fps: targetFps,
            onStreamReady: ({
              hasTorch,
              activeDeviceId,
              cameras: detectedCameras,
            }) => {
              if (isCancelled || isExitingRef.current) return;
              setHasTorchCapability(hasTorch);
              if (detectedCameras.length > 0) {
                setCameras(detectedCameras);
              }
              if (activeDeviceId) {
                setActiveCameraId(activeDeviceId);
              }
            },
            onDecode: async (decodedText) => {
              if (!isCancelled && !isExitingRef.current) {
                await handleProcessScan(decodedText.trim(), 'camera');
              }
            },
          });
        } catch (startErr) {
          if (selectedCameraId) {
            setSelectedCameraId('');
            localStorage.removeItem('preferred_camera_id');
            return;
          }
          throw startErr;
        }

        if (isCancelled || isExitingRef.current) {
          await forceStopCamera();
          return;
        }
      } catch (err) {
        if (!isCancelled) {
          if (selectedCameraId) {
            setSelectedCameraId('');
            localStorage.removeItem('preferred_camera_id');
            return;
          }
          const reason = getCameraErrorMessage(err);
          toast.error(`Camera Error: ${reason}`);
        }
      } finally {
        setIsSwitchingCamera(false);
      }
    };

    initScanner();

    return () => {
      isCancelled = true;
      forceStopCamera();
    };
  }, [
    isOpen,
    selectedCameraId,
    facingMode,
    scanResult?.type,
    isBatterySaver,
    forceStopCamera,
  ]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim() || isProcessing) return;
    await handleProcessScan(manualCode, 'manual');
    setManualCode('');
  };

  const handleCameraChange = (cameraId: string) => {
    setSelectedCameraId(cameraId);
    try {
      if (cameraId) {
        localStorage.setItem('preferred_camera_id', cameraId);
      } else {
        localStorage.removeItem('preferred_camera_id');
      }
    } catch {}
  };

  const handleCycleCamera = () => {
    if (isSwitchingCamera) return;
    setIsSwitchingCamera(true);
    if (cameras.length > 1) {
      const currentId = activeCameraId || selectedCameraId;
      const idx = cameras.findIndex((c) => c.id === currentId);
      const nextCam = cameras[(idx + 1) % cameras.length];
      handleCameraChange(nextCam.id);
      return;
    }
    setSelectedCameraId('');
    localStorage.removeItem('preferred_camera_id');
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleUpdateCartQty = (idx: number, delta: number) => {
    const item = productCart[idx];
    if (!item) return;
    const evaluation = evaluateCartStockDelta(
      item.product.hasStockLimit,
      item.product.stockQuantity,
      item.quantity,
      delta
    );

    if (evaluation.shouldRemove) {
      const updated = productCart.filter((_, i) => i !== idx);
      productCartRef.current = updated;
      setProductCart(updated);
      if (lastScannedProduct?.product.id === item.product.id) {
        setLastScannedProduct(
          updated.length > 0 ? updated[updated.length - 1] : null
        );
      }
      if (updated.length === 0) {
        setIsCartModalOpen(false);
        setLastScannedProduct(null);
      }
      return;
    }

    if (!evaluation.allowed) {
      toast.error(
        `⚠️ Cannot exceed available stock (${evaluation.maxAvailable}) for "${item.product.productName}".`,
        { toastId: `cart-qty-limit-${item.product.id}` }
      );
      return;
    }

    const updated = [...productCart];
    updated[idx] = { ...item, quantity: evaluation.nextQty };
    productCartRef.current = updated;
    setProductCart(updated);
    if (lastScannedProduct?.product.id === item.product.id) {
      setLastScannedProduct({ ...item, quantity: evaluation.nextQty });
    }
  };

  const handleClearCart = () => {
    setProductCart([]);
    setLastScannedProduct(null);
    setIsCartModalOpen(false);
    toast.info('Product cart cleared. Scanner mode restored.');
  };

  const handlePlaceOrder = async () => {
    if (productCart.length === 0 || isSubmittingSale) return;

    if (isLocked) {
      toast.error(
        'Cannot process sale: Cash drawer session is closed. Please open a cash session in Cash Management.'
      );
      return;
    }

    if (salePaymentMethod === 'Cash') {
      const received = Number(saleAmountReceived);
      if (isNaN(received) || received < cartTotalPayable) {
        toast.error('Insufficient cash received.');
        return;
      }
    } else {
      const cleanRef = saleReferenceNumber.trim();
      if (!cleanRef || !/^\d{13}$/.test(cleanRef)) {
        toast.error('Please enter a valid 13-digit GCash reference number.');
        return;
      }
    }

    setIsSubmittingSale(true);
    try {
      const itemsArray = productCart.map((item) => ({
        productId: item.product.id,
        productName: item.product.productName,
        quantity: item.quantity,
        price: item.product.sellingPrice,
      }));

      const productNameSummary = productCart
        .map((item) => `${item.quantity}x ${item.product.productName}`)
        .join(', ');

      const { data: insertedSale, error } = await supabase
        .from('sales')
        .insert([
          {
            items: itemsArray,
            product_name: productNameSummary,
            payment_method: salePaymentMethod,
            amount_received:
              salePaymentMethod === 'Cash' ? Number(saleAmountReceived) : null,
            change_calculated:
              salePaymentMethod === 'Cash'
                ? Math.max(0, Number(saleAmountReceived) - cartTotalPayable)
                : null,
            total_amount: cartTotalPayable,
            gcash_fee_applied: salePaymentMethod === 'GCash' ? gcashFeeRate : 0,
            reference_number:
              salePaymentMethod === 'GCash' ? saleReferenceNumber.trim() : null,
          },
        ])
        .select()
        .single();

      if (error) throw error;

      for (const item of productCart) {
        if (item.product.hasStockLimit) {
          const newStock = Math.max(
            0,
            item.product.stockQuantity - item.quantity
          );
          await supabase
            .from('products')
            .update({ stock_quantity: newStock })
            .eq('id', item.product.id);
        }
      }

      const itemsList = productCart
        .map((i) => `\t- ${i.product.productName} (${i.quantity}x)`)
        .join('\n');
      await supabase.from('audit_logs').insert([
        {
          action: 'SALE_RECORDED',
          details: `Recorded scanner sale transaction: ${insertedSale?.receipt_no || insertedSale?.id}\nPayment Method: ${salePaymentMethod}\nTotal Amount: ₱${cartTotalPayable.toFixed(2)}\n\nItems Purchased:\n${itemsList}`,
          actor_username: user?.email || 'System',
        },
      ]);

      toast.success('Sale successfully placed and recorded!');

      isExitingRef.current = true;
      forceStopCamera();
      setProductCart([]);
      setLastScannedProduct(null);
      setIsCartModalOpen(false);
      handleClose();
      navigate('/sales');
    } catch (err: any) {
      console.error('Error placing order:', err);
      toast.error(err.message || 'Failed to place order.');
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const handleConfirmCheckIn = async (stayInScanner = false) => {
    if (!scanResult?.member || isSubmittingCheckIn) return;

    if (isLocked) {
      toast.error(
        'Cannot record check-in: Cash drawer session is closed. Please open a cash session in Cash Management.'
      );
      return;
    }

    if (scanResult.member.alreadyCheckedInToday && !adminOverride) {
      toast.error('Duplicate attendance requires override confirmation.');
      return;
    }

    if (entryFee > 0) {
      if (!isPaymentConfirmed) {
        toast.error(
          `Please confirm that payment of ₱${totalEntryFee.toFixed(2)} was received.`
        );
        return;
      }
      if (paymentMethod === 'GCash' && !isValidGcashReference(referenceNumber)) {
        toast.error(
          'Please enter a valid 13-digit GCash reference number.'
        );
        return;
      }
    }

    setIsSubmittingCheckIn(true);
    try {
      const todayDateStr = new Date().toISOString().split('T')[0];
      const { data: existingActive } = await supabase
        .from('attendance')
        .select('id')
        .is('deleted_at', null)
        .eq('member_id', scanResult.member.memberId)
        .gte('check_in_time', `${todayDateStr}T00:00:00.000Z`)
        .lte('check_in_time', `${todayDateStr}T23:59:59.999Z`)
        .limit(1);

      if (existingActive && existingActive.length > 0 && !adminOverride) {
        toast.error(
          'Member already has an active check-in today. Toggle Override to proceed.'
        );
        setIsSubmittingCheckIn(false);
        return;
      }

      const memberCheckedIn = scanResult.member;
      const { error: insertErr } = await supabase.from('attendance').insert([
        {
          member_id: memberCheckedIn.memberId,
          customer_name: memberCheckedIn.fullName.toUpperCase(),
          customer_type: 'Existing Member',
          plan_name: memberCheckedIn.membershipPlan,
          entry_fee: totalEntryFee,
          base_price: entryFee,
          gcash_fee: paymentMethod === 'GCash' ? gcashFeeRate : 0,
          card_fee: 0,
          gcash_ref_no:
            paymentMethod === 'GCash' ? referenceNumber.trim() : null,
          payment_method: paymentMethod,
          staff_name: user?.email || 'Scanner Station',
        },
      ]);

      if (insertErr) throw insertErr;

      await logAudit(
        'ATTENDANCE_CHECKIN',
        `Recorded attendance check-in for member "${memberCheckedIn.fullName}" (${memberCheckedIn.memberId}) - Plan: ${memberCheckedIn.membershipPlan}, Fee: ₱${totalEntryFee} via ${paymentMethod}.`,
        memberCheckedIn.memberId
      ).catch((e) => console.warn('Attendance checkin audit log error:', e));

      Object.keys(sessionStorage).forEach((key) => {
        if (key.startsWith('logbook_sanitized_')) {
          sessionStorage.removeItem(key);
        }
      });

      if (stayInScanner) {
        toast.success(
          `Checked in ${memberCheckedIn.fullName} — Ready for next scan!`
        );
        lastScannedRef.current = { code: '', timestamp: 0 };
        setScanResult(null);
        setScanFeedback('idle');
        return;
      }

      toast.success(
        `Attendance check-in logged for ${memberCheckedIn.fullName}!`
      );

      isExitingRef.current = true;
      forceStopCamera();
      setScanResult(null);
      handleClose();
      navigate('/logbook', { state: { refreshed: Date.now() } });
    } catch (err: any) {
      console.error('Check-in failed:', err);
      toast.error(err.message || 'Check-in failed.');
    } finally {
      setIsSubmittingCheckIn(false);
    }
  };

  const handleScanAgain = () => {
    lastScannedRef.current = { code: '', timestamp: 0 };
    setScanResult(null);
    setScanFeedback('idle');
  };

  const handleRedirectToAttendance = () => {
    isExitingRef.current = true;
    forceStopCamera();
    const rawName =
      scanResult?.member?.fullName ||
      parseScannedMemberCode(scanResult?.rawCode || '').memberIdPart;
    setScanResult(null);
    handleClose();
    navigate('/logbook', {
      state: { openAttendanceModal: true, initialSearch: rawName },
    });
  };

  const handleRenewMemberPlan = () => {
    const member = scanResult?.member;
    if (!member) return;

    const preferredPlan = member.membershipPlan.toLowerCase().includes('year')
      ? 'Yearly Membership'
      : 'Monthly Membership';

    const prefillMemberPayload: Partial<Member> = {
      id: member.id,
      member_id: member.memberId,
      full_name: member.fullName,
      phone: member.phone || '',
      email: member.email || '',
      avatar_url: member.avatarUrl || undefined,
      status: member.status as Member['status'],
    };

    isExitingRef.current = true;
    forceStopCamera();
    setScanResult(null);
    handleClose();
    navigate('/members/plans', {
      state: {
        openWizard: true,
        initialStep: 2,
        initialIntakeMode: 'Manual',
        initialPlan: preferredPlan,
        prefillMember: prefillMemberPayload,
      },
    });
  };

  const handleCloseScanner = () => {
    isExitingRef.current = true;
    forceStopCamera();
    handleClose();
  };

  const isLockedByDuplicate = Boolean(
    scanResult?.member?.alreadyCheckedInToday && !adminOverride
  );

  const isLockedByPayment = Boolean(
    entryFee > 0 &&
    (!isPaymentConfirmed ||
      (paymentMethod === 'GCash' && !isValidGcashReference(referenceNumber)))
  );

  const isCartMode = productCart.length > 0;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <AnimatePresence mode="wait">
        {isOpen && (
          <motion.div
            key="scanner-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="fixed inset-0 z-[15000] bg-slate-950/[0.97] dark:bg-black/[0.97] flex flex-col items-center justify-between p-3 sm:p-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))] overflow-y-auto font-sans select-none"
          >
            <div
              id="scanner-hidden-file-reader"
              className="hidden"
              aria-hidden="true"
            />

            <style>{`
              #${qrRegionId} {
                width: 100% !important;
                height: 100% !important;
                border: none !important;
                background: transparent !important;
                position: relative !important;
                padding: 0 !important;
                margin: 0 !important;
                overflow: hidden !important;
              }
              #${qrRegionId}__scan_region {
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
              #${qrRegionId} video {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover !important;
                position: absolute !important;
                inset: 0 !important;
                border-radius: 1.5rem !important;
              }
              #qr-shaded-region,
              #${qrRegionId}__scan_region svg,
              #${qrRegionId}__scan_region img,
              #${qrRegionId}__dashboard,
              #${qrRegionId}__dashboard_section,
              #${qrRegionId}__header_message {
                display: none !important;
              }
            `}</style>

            {scanResult &&
            (scanResult.type === 'member' ||
              scanResult.type === 'registration') ? (
              <div className="w-full max-w-md md:max-w-lg mx-auto my-auto p-4 sm:p-6 bg-slate-900/98 dark:bg-zinc-900/98 rounded-3xl border border-white/10 shadow-2xl text-left relative z-20 animate-fade-in">
                <button
                  type="button"
                  onClick={handleCloseScanner}
                  className="absolute top-4 right-4 w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>

                <h2 className="font-heading text-xs sm:text-sm font-black text-cyan-400 uppercase tracking-wider mb-3">
                  {scanResult.type === 'registration'
                    ? 'PRE-REGISTRATION TICKET'
                    : 'MEMBER PHOTO VERIFICATION'}
                </h2>

                {/* PRE-REGISTRATION TICKET VIEW */}
                {scanResult.type === 'registration' &&
                  scanResult.registration && (
                    <div className="space-y-3 pt-1">
                      <div className="p-3.5 bg-blue-500/10 border border-blue-500/30 rounded-2xl space-y-2.5 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5 shrink-0" /> LOBBY TICKET
                          </span>
                          <span className="font-mono text-xs font-bold text-slate-300 bg-zinc-800 px-2 py-0.5 rounded-lg border border-zinc-700">
                            {scanResult.registration.id}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-heading font-black text-base sm:text-lg text-white uppercase tracking-wide leading-tight">
                            {scanResult.registration.full_name}
                          </h3>
                          <p className="text-xs text-slate-400 font-mono mt-0.5">
                            Phone: {scanResult.registration.phone}{' '}
                            {scanResult.registration.email
                              ? `• ${scanResult.registration.email}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-zinc-800 text-xs">
                          <div>
                            <span className="text-[9px] text-slate-400 font-bold uppercase block">
                              Status
                            </span>
                            <span className="font-extrabold text-amber-400 uppercase text-xs">
                              {scanResult.registration.status}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[9px] text-slate-400 font-bold uppercase block">
                              Preferred Plan
                            </span>
                            <span className="font-extrabold text-blue-400 uppercase text-xs">
                              {scanResult.registration.preferred_plan}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-2 pt-1">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={handleScanAgain}
                          className="flex-1 py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                          <span>Scan Again</span>
                        </Button>

                        <Button
                          type="button"
                          variant="primary"
                          onClick={() => {
                            isExitingRef.current = true;
                            forceStopCamera();
                            handleClose();
                            navigate('/members/plans', {
                              state: {
                                openWizard: true,
                                initialStep: 2,
                                initialIntakeMode: 'Manual',
                                prefillData: scanResult.registration,
                              },
                            });
                          }}
                          className="flex-1 py-2.5 text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Enroll Member</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </Button>
                      </div>
                    </div>
                  )}

                {/* MEMBER PHOTO VERIFICATION VIEW */}
                {scanResult.type === 'member' && scanResult.member && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex justify-center">
                      <div
                        onClick={() => {
                          const photoUrl = scanResult.member?.avatarUrl;
                          if (photoUrl) {
                            setZoomImage({
                              url: photoUrl,
                              title: `${scanResult.member?.fullName || 'Member'} (${scanResult.member?.memberId || 'ID'})`,
                            });
                          }
                        }}
                        className={`group relative w-36 h-36 sm:w-44 sm:h-44 aspect-square rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/15 shadow-xl flex items-center justify-center shrink-0 transition-all ${
                          scanResult.member?.avatarUrl
                            ? 'cursor-pointer hover:border-cyan-500/80 active:scale-95'
                            : ''
                        }`}
                        title={
                          scanResult.member?.avatarUrl
                            ? 'Click to Zoom Photo'
                            : undefined
                        }
                      >
                        {scanResult.member?.avatarUrl ? (
                          <>
                            <CachedImg
                              src={scanResult.member.avatarUrl}
                              updatedAt={scanResult.member.updatedAt}
                              alt={scanResult.member.fullName}
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-[10px] font-bold uppercase tracking-wider backdrop-blur-[2px]">
                              <Maximize2 className="w-4 h-4 text-cyan-400" />
                              <span>Zoom</span>
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-red-700 to-red-950 flex flex-col items-center justify-center p-3 text-center select-none">
                            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-2xl font-black text-white shadow-inner mb-1.5">
                              {scanResult.member.fullName
                                .charAt(0)
                                .toUpperCase()}
                            </div>
                            <span className="text-[9px] font-mono font-black text-white/80 uppercase tracking-wider">
                              NO PHOTO
                            </span>
                          </div>
                        )}

                        <div className="absolute top-2 right-2 bg-black/80 backdrop-blur-md px-1.5 py-0.5 rounded-md border border-white/15 flex items-center gap-1 text-[8px] sm:text-[9px] font-bold text-emerald-400 uppercase tracking-wider shadow-sm z-10 pointer-events-none">
                          <ShieldCheck className="w-2.5 h-2.5" /> Identity Check
                        </div>
                      </div>
                    </div>

                    <div className="text-center space-y-1">
                      <h3 className="font-heading text-base sm:text-lg font-black text-white uppercase tracking-wide leading-snug break-words px-2">
                        {scanResult.member.fullName}
                      </h3>
                      <p className="text-xs font-mono font-bold text-cyan-400">
                        {scanResult.member.memberId}{' '}
                        {scanResult.member.phone
                          ? `• ${scanResult.member.phone}`
                          : ''}
                      </p>

                      <div className="flex items-center justify-center gap-1.5 flex-wrap pt-0.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[9px] sm:text-[10px] font-black uppercase tracking-wider border ${
                            scanResult.member.status === 'Active'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : scanResult.member.status === 'Expires Soon'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                : scanResult.member.status === 'Scheduled'
                                  ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          }`}
                        >
                          {scanResult.member.status === 'Scheduled'
                            ? 'Scheduled (Future)'
                            : scanResult.member.status}
                        </span>

                        <span className="text-[9px] sm:text-[10px] font-bold text-slate-300 bg-zinc-800 px-2 py-0.5 rounded-md border border-zinc-700 uppercase">
                          {scanResult.member.membershipPlan}
                        </span>
                      </div>
                    </div>

                    {scanResult.member.isSpecificReceiptScan && (
                      <div
                        className={`p-2 rounded-xl border text-[11px] space-y-0.5 text-center ${
                          scanResult.member.status === 'Active' ||
                          scanResult.member.status === 'Expires Soon'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : scanResult.member.status === 'Scheduled'
                              ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        <div className="flex items-center justify-between font-bold text-[9px] uppercase">
                          <span>🧾 {scanResult.member.receiptNumber}</span>
                          <span className="font-mono">
                            {scanResult.member.startDate} – {scanResult.member.expDate}
                          </span>
                        </div>
                        <p className="text-[10px] font-bold truncate">
                          {scanResult.member.receiptValidityNote}
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2 bg-zinc-900/60 rounded-xl border border-zinc-800 space-y-0.5 text-center">
                        <span className="text-[9px] text-slate-400 font-bold uppercase flex items-center justify-center gap-1">
                          <Calendar className="w-3 h-3 text-cyan-500 shrink-0" />
                          {scanResult.member.status === 'Scheduled'
                            ? 'Starts On'
                            : 'Valid Until'}
                        </span>
                        <span className="font-mono font-bold text-slate-200 text-xs block">
                          {scanResult.member.status === 'Scheduled'
                            ? scanResult.member.startDate || 'N/A'
                            : scanResult.member.expDate || 'N/A'}
                        </span>
                      </div>

                      <div className="p-2 bg-zinc-900/60 rounded-xl border border-zinc-800 space-y-0.5 text-center">
                        <span className="text-[9px] text-slate-400 font-bold uppercase flex items-center justify-center gap-1">
                          <Clock className="w-3 h-3 text-emerald-500 shrink-0" />
                          {scanResult.member.status === 'Scheduled'
                            ? 'Activation'
                            : 'Remaining'}
                        </span>
                        <span
                          className={`font-mono font-bold text-xs block ${
                            scanResult.member.status === 'Scheduled'
                              ? 'text-blue-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {scanResult.member.status === 'Scheduled'
                            ? 'Upcoming'
                            : `${scanResult.member.remainingDays} Days Left`}
                        </span>
                      </div>
                    </div>

                    {scanResult.member.status !== 'Scheduled' &&
                      entryFee > 0 && (
                        <div className="p-2.5 bg-zinc-900/80 border border-zinc-800 rounded-xl space-y-2 text-left">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase text-slate-300">
                              Entry Fee Settlement
                            </span>
                            <span className="font-mono text-xs font-black text-emerald-400">
                              Total: ₱{totalEntryFee.toFixed(2)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 p-1 bg-zinc-950 rounded-xl">
                            <button
                              type="button"
                              onClick={() => setPaymentMethod('Cash')}
                              className={`min-h-[38px] py-1.5 text-[11px] font-bold uppercase rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                paymentMethod === 'Cash'
                                  ? 'bg-cyan-600 text-white shadow-xs'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <CircleDollarSign className="w-3.5 h-3.5" /> Cash
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaymentMethod('GCash')}
                              className={`min-h-[38px] py-1.5 text-[11px] font-bold uppercase rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                paymentMethod === 'GCash'
                                  ? 'bg-cyan-600 text-white shadow-xs'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <CreditCard className="w-3.5 h-3.5" /> GCash
                            </button>
                          </div>

                          {paymentMethod === 'GCash' && (
                            <div className="space-y-1">
                              <input
                                type="text"
                                autoComplete="off"
                                spellCheck={false}
                                autoCorrect="off"
                                maxLength={13}
                                value={referenceNumber}
                                onChange={(e) =>
                                  setReferenceNumber(
                                    sanitizeGcashReferenceInput(e.target.value)
                                  )
                                }
                                placeholder="ENTER 13-DIGIT GCASH REF NO..."
                                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl font-mono text-xs font-bold outline-none focus:border-cyan-500 text-white"
                              />
                              {isValidGcashReference(referenceNumber) ? (
                                <span className="text-[10px] text-emerald-400 font-bold block">
                                  ✓ 13-digit GCash validated
                                </span>
                              ) : referenceNumber.trim().length > 0 ? (
                                <span className="text-[10px] text-amber-400 block">
                                  {13 - referenceNumber.trim().length} more digits needed
                                </span>
                              ) : null}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setIsPaymentConfirmed((prev) => !prev)}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-bold uppercase tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer ${
                              isPaymentConfirmed
                                ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 shadow-sm'
                                : 'bg-zinc-950 border-zinc-700 text-slate-300 hover:border-emerald-500/40'
                            }`}
                          >
                            <CheckCircle2
                              className={`w-4 h-4 shrink-0 ${
                                isPaymentConfirmed
                                  ? 'text-emerald-400'
                                  : 'text-slate-500'
                              }`}
                            />
                            <span>
                              {isPaymentConfirmed
                                ? `Confirmed ₱${totalEntryFee.toFixed(2)} Paid (${paymentMethod})`
                                : `Tap to Confirm ₱${totalEntryFee.toFixed(2)} Received`}
                            </span>
                          </button>
                        </div>
                      )}

                    {scanResult.member.alreadyCheckedInToday && (
                      <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded-xl flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase">
                          ⚠️ Checked in today
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdminOverride((prev) => !prev)}
                          className={`min-h-[34px] px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer shrink-0 ${
                            adminOverride
                              ? 'bg-amber-500 text-black border-amber-400'
                              : 'bg-zinc-950 text-amber-300 border-amber-500/40 hover:bg-amber-500/15'
                          }`}
                        >
                          {adminOverride ? '✓ Override On' : 'Allow Override'}
                        </button>
                      </div>
                    )}

                    {scanResult.member.status === 'Active' ||
                    scanResult.member.status === 'Expires Soon' ? (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={handleScanAgain}
                            className="min-h-[44px] py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                            <span>Scan Again</span>
                          </Button>

                          <Button
                            type="button"
                            variant="primary"
                            onClick={() => handleConfirmCheckIn(true)}
                            disabled={
                              isSubmittingCheckIn ||
                              isLockedByDuplicate ||
                              isLockedByPayment ||
                              isLocked
                            }
                            title={
                              isLocked
                                ? getLockReason(
                                    'record check-ins or collect entry fees'
                                  )
                                : undefined
                            }
                            className="min-h-[44px] py-2.5 text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>
                              {isSubmittingCheckIn
                                ? 'Logging...'
                                : isLocked
                                  ? 'Session Closed'
                                  : isLockedByDuplicate
                                    ? 'Override Req.'
                                    : isLockedByPayment
                                      ? 'Payment Req.'
                                      : 'Check In & Next'}
                            </span>
                          </Button>
                        </div>

                        <div
                          className={`grid gap-2 ${
                            shouldShowQuickRenew(scanResult.member.status)
                              ? 'grid-cols-2'
                              : 'grid-cols-1'
                          }`}
                        >
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => handleConfirmCheckIn(false)}
                            disabled={
                              isSubmittingCheckIn ||
                              isLockedByDuplicate ||
                              isLockedByPayment ||
                              isLocked
                            }
                            className="min-h-[40px] py-2 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>Check In &amp; Logbook</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </Button>

                          {shouldShowQuickRenew(scanResult.member.status) && (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={handleRenewMemberPlan}
                              className="min-h-[40px] py-2 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer border-amber-500/40 text-amber-300"
                            >
                              <RefreshCw className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                              <span>Renew Plan</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={handleScanAgain}
                            className="min-h-[44px] py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                            <span>Scan Again</span>
                          </Button>

                          {shouldShowQuickRenew(scanResult.member.status) ? (
                            <Button
                              type="button"
                              variant="primary"
                              onClick={handleRenewMemberPlan}
                              className="min-h-[44px] py-2.5 text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                              <span>Renew Plan</span>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="primary"
                              onClick={handleRedirectToAttendance}
                              className="min-h-[44px] py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer bg-blue-600 hover:bg-blue-500"
                            >
                              <span>
                                {scanResult.member.status === 'Scheduled'
                                  ? 'Daily Walk-In'
                                  : 'Walk-In Pass'}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                            </Button>
                          )}
                        </div>

                        {shouldShowQuickRenew(scanResult.member.status) && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={handleRedirectToAttendance}
                            className="w-full min-h-[40px] py-2 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <span>Daily Walk-In Pass</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* TOP HEADER BAR */}
                <motion.div
                  initial={{ opacity: 0, y: -16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3 }}
                  className="w-full max-w-lg md:max-w-2xl flex items-center justify-between px-3.5 py-2 bg-slate-900/95 dark:bg-zinc-900/95 rounded-2xl border border-white/10 shadow-2xl shrink-0 z-10"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                        isCartMode
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                          : scanMode === 'barcode'
                            ? 'bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                            : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
                      }`}
                    >
                      {isCartMode ? (
                        <ShoppingBag className="w-5 h-5" />
                      ) : scanMode === 'barcode' ? (
                        <BarcodeIcon className="w-5 h-5" />
                      ) : (
                        <QrCode className="w-5 h-5" />
                      )}
                    </div>
                    <div>
                      <h2 className="font-heading text-xs sm:text-sm text-white uppercase tracking-wider flex items-center gap-1.5 font-bold">
                        {isCartMode
                          ? 'PRODUCT CART SCANNER'
                          : scanMode === 'barcode'
                            ? 'BARCODE LASER SCANNER'
                            : 'QR CODE SCANNER'}
                      </h2>
                      <p className="text-[10px] text-slate-400 font-medium truncate max-w-50 sm:max-w-96">
                        {isCartMode
                          ? `Cart Active (${productCart.reduce((s, i) => s + i.quantity, 0)} Items) • PR-XXXX & External Barcode`
                          : scanMode === 'barcode'
                            ? 'Target 1D product barcodes in rectangular box'
                            : 'Target Member QR or Pre-Reg in square box'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasTorchCapability && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full border transition-all cursor-pointer shrink-0 ${
                          torchEnabled
                            ? 'bg-amber-500 text-black border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.5)]'
                            : 'bg-white/10 hover:bg-white/20 border-white/15 text-slate-300'
                        }`}
                        title="Toggle Flashlight"
                      >
                        {torchEnabled ? (
                          <Flashlight className="w-4 h-4" />
                        ) : (
                          <FlashlightOff className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCloseScanner}
                      className="w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-slate-300 hover:text-white transition-all cursor-pointer active:scale-95 shrink-0"
                      title="Close Scanner"
                    >
                      <X className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  </div>
                </motion.div>

                {/* SCAN MODE TOGGLE BAR */}
                <div className="w-full max-w-xs sm:max-w-sm mt-2 mb-1 flex items-center p-1 bg-zinc-900/95 border border-white/10 rounded-2xl shadow-lg z-10">
                  <button
                    type="button"
                    onClick={() => setScanMode('qr')}
                    className={`flex-1 min-h-[36px] py-1.5 px-3 rounded-xl text-[11px] font-extrabold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      scanMode === 'qr'
                        ? 'bg-cyan-500 text-black shadow-md shadow-cyan-500/30'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR CODE</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScanMode('barcode')}
                    className={`flex-1 min-h-[36px] py-1.5 px-3 rounded-xl text-[11px] font-extrabold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      scanMode === 'barcode'
                        ? 'bg-amber-400 text-black shadow-md shadow-amber-400/30'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <BarcodeIcon className="w-3.5 h-3.5" />
                    <span>BARCODE</span>
                  </button>
                </div>

                {/* CENTER VIEWPORT */}
                <div className="flex-1 flex flex-col items-center justify-center w-full max-w-lg md:max-w-2xl my-auto py-1 gap-2.5 min-h-0">
                  <div
                    style={{
                      contain: 'layout paint style',
                      boxShadow:
                        scanFeedback === 'success'
                          ? '0 0 40px rgba(16, 185, 129, 0.45)'
                          : scanMode === 'barcode'
                            ? '0 0 28px rgba(245, 158, 11, 0.2)'
                            : '0 0 28px rgba(6, 182, 212, 0.2)',
                    }}
                    className={`relative rounded-3xl overflow-hidden bg-slate-950 border-2 transition-colors duration-200 w-full flex-1 min-h-[350px] max-h-[64vh] sm:max-h-[70vh] ${
                      scanFeedback === 'success'
                        ? 'border-emerald-400 ring-4 ring-emerald-500/30'
                        : scanMode === 'barcode'
                          ? 'border-amber-500/60'
                          : 'border-cyan-500/60'
                    }`}
                  >
                    <div
                      id={qrRegionId}
                      className="w-full h-full"
                      style={{ transform: 'translateZ(0)' }}
                    />

                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-4">
                      <div
                        style={{
                          width:
                            scanMode === 'qr'
                              ? 'min(280px, 75vw)'
                              : 'min(360px, 92vw)',
                          height:
                            scanMode === 'qr'
                              ? 'min(280px, 75vw)'
                              : 'min(150px, 24vh)',
                          borderRadius: scanMode === 'qr' ? '28px' : '18px',
                        }}
                        className="relative flex items-center justify-center border border-white/20 transition-[width,height,border-radius] duration-200 ease-out"
                      >
                        <div
                          className={`absolute -top-1.5 -left-1.5 w-7 h-7 border-t-[4px] border-l-[4px] rounded-tl-xl transition-colors duration-200 ${
                            scanFeedback === 'success'
                              ? 'border-emerald-400'
                              : scanMode === 'barcode'
                                ? 'border-amber-400'
                                : 'border-cyan-400'
                          }`}
                        />
                        <div
                          className={`absolute -top-1.5 -right-1.5 w-7 h-7 border-t-[4px] border-r-[4px] rounded-tr-xl transition-colors duration-200 ${
                            scanFeedback === 'success'
                              ? 'border-emerald-400'
                              : scanMode === 'barcode'
                                ? 'border-amber-400'
                                : 'border-cyan-400'
                          }`}
                        />
                        <div
                          className={`absolute -bottom-1.5 -left-1.5 w-7 h-7 border-b-[4px] border-l-[4px] rounded-bl-xl transition-colors duration-200 ${
                            scanFeedback === 'success'
                              ? 'border-emerald-400'
                              : scanMode === 'barcode'
                                ? 'border-amber-400'
                                : 'border-cyan-400'
                          }`}
                        />
                        <div
                          className={`absolute -bottom-1.5 -right-1.5 w-7 h-7 border-b-[4px] border-r-[4px] rounded-br-xl transition-colors duration-200 ${
                            scanFeedback === 'success'
                              ? 'border-emerald-400'
                              : scanMode === 'barcode'
                                ? 'border-amber-400'
                                : 'border-cyan-400'
                          }`}
                        />

                        {scanMode === 'qr' ? (
                          <div className="w-10 h-10 relative opacity-40 flex items-center justify-center">
                            <div className="w-full h-[2px] bg-cyan-300 absolute" />
                            <div className="h-full w-[2px] bg-cyan-300 absolute" />
                          </div>
                        ) : (
                          <div className="w-full h-px bg-amber-400/40 absolute" />
                        )}

                        {scanFeedback !== 'success' && !isCartModalOpen && !scanResult && !isBatterySaver && (
                          <motion.div
                            animate={{ y: ['-110%', '110%'] }}
                            transition={{
                              repeat: Infinity,
                              repeatType: 'reverse',
                              duration: scanMode === 'barcode' ? 1.0 : 1.5,
                              ease: 'easeInOut',
                            }}
                            className={`absolute left-2 right-2 h-0.5 rounded-full will-change-transform ${
                              scanMode === 'barcode'
                                ? 'bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_12px_#f59e0b]'
                                : 'bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_#22d3ee]'
                            }`}
                          />
                        )}
                      </div>
                    </div>

                    <div className="absolute top-3 inset-x-3 flex items-center justify-between pointer-events-none z-10 gap-2">
                      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/80 border border-white/10 text-[10px] font-bold uppercase text-slate-200 tracking-wider shrink-0 shadow-lg">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isProcessing
                                ? 'bg-amber-400 animate-ping'
                                : scanMode === 'barcode'
                                  ? 'bg-amber-400 animate-pulse'
                                  : 'bg-cyan-400 animate-pulse'
                            }`}
                          />
                          <span>
                            {isProcessing
                              ? 'Processing...'
                              : `${scanMode.toUpperCase()} Active`}
                          </span>
                        </div>

                        <div className="pointer-events-auto flex items-center gap-1.5 min-w-0">
                          {cameras.length > 1 && (
                            <div className="flex items-center bg-black/80 border border-white/15 rounded-full px-2.5 py-1 shadow-md max-w-36 sm:max-w-44">
                              <Camera className="w-3 h-3 text-cyan-400 mr-1.5 shrink-0" />
                              <select
                                value={selectedCameraId || activeCameraId || cameras[0]?.id || ''}
                                onChange={(e) =>
                                  handleCameraChange(e.target.value)
                                }
                                className="bg-transparent text-white text-[10px] font-bold uppercase tracking-wider outline-none cursor-pointer w-full truncate"
                                title="Select Camera Device"
                              >
                                {cameras.map((cam, idx) => (
                                  <option
                                    key={cam.id}
                                    value={cam.id}
                                    className="bg-zinc-900 text-white"
                                  >
                                    {cam.label || `Camera ${idx + 1}`}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={isSwitchingCamera}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCycleCamera();
                            }}
                            className={`px-3 py-1 rounded-lg bg-black/80 hover:bg-black/95 text-white border border-white/15 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-md shrink-0 ${
                              isSwitchingCamera ? 'opacity-50 cursor-wait' : ''
                            }`}
                            title="Flip / Switch Camera"
                          >
                            <SwitchCamera
                              className={`w-3.5 h-3.5 text-cyan-400 ${
                                isSwitchingCamera ? 'animate-spin' : ''
                              }`}
                            />
                            <span>
                              {isSwitchingCamera
                                ? 'Switching...'
                                : cameras.length > 1
                                  ? 'Switch'
                                  : facingMode === 'user'
                                    ? 'Front'
                                    : 'Back'}
                            </span>
                          </button>
                        </div>
                      </div>

                    <AnimatePresence>
                      {scanFeedback === 'success' && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 1.2 }}
                          transition={{ duration: 0.2 }}
                          className="absolute inset-0 bg-emerald-500/35 flex items-center justify-center pointer-events-none z-20"
                        >
                          <div className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_0_30px_#10b981] animate-bounce">
                            <Check className="w-9 h-9 stroke-3" />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* RECENTLY SCANNED PRODUCT BANNER */}
                  <AnimatePresence mode="wait">
                    {lastScannedProduct && (
                      <motion.div
                        key={
                          lastScannedProduct.product.id +
                          '-' +
                          lastScannedProduct.quantity
                        }
                        initial={{ opacity: 0, y: 10, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.96 }}
                        transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                        className="w-full max-w-lg bg-zinc-900 border-2 border-emerald-500/50 rounded-2xl p-2.5 shadow-xl flex items-center justify-between gap-3 shrink-0 z-20"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            onClick={() => {
                              if (lastScannedProduct.product.imageUrl) {
                                setZoomImage({
                                  url: lastScannedProduct.product.imageUrl,
                                  title: `${lastScannedProduct.product.productName} (${lastScannedProduct.product.barcodeId})`,
                                });
                              }
                            }}
                            className={`w-12 h-12 rounded-xl bg-zinc-950 border border-zinc-700/80 overflow-hidden flex items-center justify-center shrink-0 relative ${
                              lastScannedProduct.product.imageUrl
                                ? 'cursor-pointer group'
                                : ''
                            }`}
                          >
                            {lastScannedProduct.product.imageUrl ? (
                              <>
                                <CachedImg
                                  src={lastScannedProduct.product.imageUrl}
                                  updatedAt={lastScannedProduct.product.updatedAt}
                                  alt={lastScannedProduct.product.productName}
                                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-110"
                                />
                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                  <Maximize2 className="w-4 h-4 text-white" />
                                </div>
                              </>
                            ) : (
                              <Package className="w-6 h-6 text-emerald-400" />
                            )}
                          </div>

                          <div className="min-w-0 text-left">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                Recently Scanned
                              </span>
                              <span className="text-[9px] font-mono text-zinc-400 truncate">
                                {lastScannedProduct.product.barcodeId}
                              </span>
                            </div>
                            <h4 className="text-xs sm:text-sm font-bold text-white uppercase truncate mt-0.5">
                              {lastScannedProduct.product.productName}
                            </h4>
                            <div className="text-xs font-mono font-bold text-emerald-400">
                              ₱{lastScannedProduct.product.sellingPrice.toFixed(2)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end shrink-0 pl-1">
                          <span className="text-[9px] uppercase font-bold text-zinc-400">
                            In Cart
                          </span>
                          <span className="text-xs sm:text-sm font-mono font-black text-white bg-emerald-600 px-3 py-1 rounded-xl shadow-md border border-emerald-400/40">
                            {lastScannedProduct.quantity}x
                          </span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* BOTTOM SEARCH & CART MODAL TRIGGER BAR */}
                <div className="w-full max-w-lg md:max-w-2xl space-y-2 shrink-0 z-20">
                  <form
                    onSubmit={handleManualSubmit}
                    className="relative group w-full"
                  >
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400 group-focus-within:text-cyan-400 pointer-events-none z-10 transition-colors" />
                    <input
                      ref={manualInputRef}
                      type="text"
                      autoFocus={false}
                      autoComplete="off"
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder={
                        isCartMode
                          ? 'ENTER PRODUCT BARCODE (PR-XXXX / EXTERNAL)...'
                          : scanMode === 'barcode'
                            ? 'ENTER PRODUCT BARCODE / EXTERNAL ID...'
                            : 'ENTER REG-ID, MEMBER ID, OR PHONE...'
                      }
                      className="w-full pl-10 pr-24 py-3 bg-zinc-900 border border-zinc-700/80 rounded-2xl text-[11px] sm:text-xs font-bold uppercase transition-colors outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 text-white placeholder-zinc-400 shadow-xl"
                    />
                    <button
                      type="submit"
                      disabled={!manualCode.trim() || isProcessing}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] px-3.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-heading text-xs uppercase tracking-wider rounded-xl transition-colors cursor-pointer active:scale-95 z-10 shadow-sm"
                    >
                      {isProcessing ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        'SEARCH'
                      )}
                    </button>
                  </form>

                  {productCart.length > 0 && (
                    <div
                      onClick={() => setIsCartModalOpen(true)}
                      className="w-full p-3 bg-zinc-900 border-2 border-emerald-500/50 rounded-3xl shadow-xl flex items-center justify-between cursor-pointer select-none hover:bg-zinc-850 active:scale-[0.99] transition-transform gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 text-left">
                          <h4 className="text-xs font-bold uppercase text-white tracking-wider truncate">
                            Cart ({productCart.reduce((s, i) => s + i.quantity, 0)}{' '}
                            Items)
                          </h4>
                          <span className="text-[10px] font-mono font-extrabold text-emerald-400 block">
                            ₱{cartSubtotal.toFixed(2)} • Tap to View & Checkout
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearCart();
                          }}
                          className="w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                          title="Clear Cart"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                        <span className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1 shadow-sm">
                          <span>Checkout</span>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* DRAGGABLE / TAPPABLE PRODUCT CART BOTTOM-SHEET MODAL (DOES NOT RESIZE CAMERA) */}
      <AnimatePresence>
        {isOpen && isCartModalOpen && productCart.length > 0 && (
          <motion.div
            key="scanner-cart-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setIsCartModalOpen(false)}
            className="fixed inset-0 z-[15020] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 font-sans text-xs select-none"
          >
            <motion.div
              key="scanner-cart-sheet"
              initial={isMobileCartViewport ? false : { y: 24, opacity: 0 }}
              animate={isMobileCartViewport ? undefined : { y: 0, opacity: 1 }}
              exit={isMobileCartViewport ? { y: '100%' } : { y: 24, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              style={
                isMobileCartViewport
                  ? {
                      y: cartSheetY,
                      height: '100%',
                      willChange: 'transform',
                    }
                  : undefined
              }
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-lg md:max-w-xl sm:!h-auto sm:max-h-[85vh] bg-zinc-900 border-t sm:border border-emerald-500/40 shadow-2xl flex flex-col overflow-hidden relative text-left [contain:layout_style] ${
                isCartSheetExpanded
                  ? 'rounded-none sm:rounded-3xl'
                  : 'rounded-t-3xl sm:rounded-3xl'
              }`}
            >
              {/* PULLABLE / TAPPABLE DRAG HANDLE (MOBILE & TABLET) */}
              <div
                onPointerDown={handleCartPointerDown}
                onPointerMove={handleCartPointerMove}
                onPointerUp={handleCartPointerUp}
                onPointerCancel={handleCartPointerUp}
                className="sm:hidden w-full flex flex-col items-center justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing select-none shrink-0 bg-zinc-900 touch-none"
                style={{ touchAction: 'none' }}
                title="Tap to expand/collapse or drag up/down"
              >
                <div className="w-12 h-1.5 rounded-full bg-zinc-600 hover:bg-zinc-500 transition-colors" />
              </div>

              {/* MODAL HEADER */}
              <div
                onPointerDown={handleCartPointerDown}
                onPointerMove={handleCartPointerMove}
                onPointerUp={handleCartPointerUp}
                onPointerCancel={handleCartPointerUp}
                className="px-4 pb-3 sm:p-4 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0 bg-zinc-900 touch-none sm:touch-auto cursor-grab sm:cursor-default active:cursor-grabbing sm:active:cursor-default"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs sm:text-sm font-bold uppercase text-white tracking-wider truncate">
                      Product Cart ({productCart.reduce((s, i) => s + i.quantity, 0)} Items)
                    </h4>
                    <span className="text-[10px] font-mono font-extrabold text-emerald-400 block">
                      Subtotal: ₱{cartSubtotal.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearCart}
                    className="w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                    title="Clear Cart"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCartModalOpen(false)}
                    className="w-9 h-9 aspect-square p-0 flex items-center justify-center rounded-full bg-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-700 transition-colors cursor-pointer shrink-0"
                    title="Close Cart"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* SCROLLABLE CART ITEMS & PAYMENT DETAILS */}
              <div
                className={`flex-1 overflow-y-auto p-4 space-y-3 min-h-0 ${
                  isCartSheetExpanded
                    ? 'pb-4'
                    : 'pb-[calc(26dvh+1.5rem+env(safe-area-inset-bottom,0px))] sm:pb-4'
                }`}
              >
                <div className="space-y-2">
                  {productCart.map((item, idx) => (
                    <div
                      key={item.product.id}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2.5 text-xs transition-colors ${
                        lastScannedProduct?.product.id === item.product.id
                          ? 'bg-emerald-950/40 border-emerald-500/50 shadow-inner'
                          : 'bg-zinc-950/80 border-zinc-800'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-700/80 overflow-hidden flex items-center justify-center shrink-0">
                        {item.product.imageUrl ? (
                          <CachedImg
                            src={item.product.imageUrl}
                            updatedAt={item.product.updatedAt}
                            alt={item.product.productName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h5 className="font-bold text-white uppercase line-clamp-2 leading-snug text-xs">
                          {item.product.productName}
                        </h5>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-emerald-400 font-mono font-bold">
                            ₱{item.product.sellingPrice.toFixed(2)}
                          </span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            {item.product.barcodeId}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUpdateCartQty(idx, -1)}
                          className="w-9 h-9 aspect-square p-0 shrink-0 rounded-full bg-zinc-800 text-white flex items-center justify-center font-bold hover:bg-zinc-700 active:scale-95 transition-all cursor-pointer"
                          title="Decrease quantity"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono font-bold w-6 text-center text-xs text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateCartQty(idx, 1)}
                          className="w-9 h-9 aspect-square p-0 shrink-0 rounded-full bg-zinc-800 text-white flex items-center justify-center font-bold hover:bg-zinc-700 active:scale-95 transition-all cursor-pointer"
                          title="Increase quantity"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                  <span className="text-[10px] font-bold text-zinc-400 uppercase block">
                    Payment Settlement Method
                  </span>

                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-zinc-950 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setSalePaymentMethod('Cash')}
                      className={`min-h-[38px] py-2 text-[11px] font-bold uppercase rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        salePaymentMethod === 'Cash'
                          ? 'bg-cyan-600 text-white shadow-xs'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <CircleDollarSign className="w-3.5 h-3.5" /> Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => setSalePaymentMethod('GCash')}
                      className={`min-h-[38px] py-2 text-[11px] font-bold uppercase rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        salePaymentMethod === 'GCash'
                          ? 'bg-cyan-600 text-white shadow-xs'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" /> GCash
                    </button>
                  </div>

                  {salePaymentMethod === 'Cash' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[10px] font-bold uppercase text-zinc-400 block">
                          Amount Received (PHP)
                        </label>
                        {cartTotalPayable > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSaleAmountReceived(cartTotalPayable.toFixed(2))
                            }
                            className="text-[10px] font-mono font-bold uppercase text-emerald-400 hover:underline cursor-pointer"
                          >
                            Exact ₱{cartTotalPayable.toFixed(2)}
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 font-bold font-mono text-xs">
                          ₱
                        </span>
                        <input
                          type="number"
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          value={saleAmountReceived}
                          onChange={(e) => setSaleAmountReceived(e.target.value)}
                          placeholder="0.00"
                          className="w-full pl-7 pr-3 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl font-mono text-xs font-bold outline-none focus:border-cyan-500 text-white"
                        />
                      </div>

                      {saleAmountReceived && (() => {
                        const settlement = calculateCashSettlement(
                          saleAmountReceived,
                          cartTotalPayable
                        );
                        return settlement.isSufficient ? (
                          <div className="text-[11px] font-bold text-emerald-400 flex justify-between pt-0.5">
                            <span>Change Due:</span>
                            <span className="font-mono">
                              ₱{settlement.changeDue.toFixed(2)}
                            </span>
                          </div>
                        ) : (
                          <div className="text-[11px] font-bold text-rose-400 flex justify-between pt-0.5">
                            <span>Short by:</span>
                            <span className="font-mono">
                              ₱{settlement.shortfall.toFixed(2)}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-zinc-400 block">
                        GCash Reference Number (13 Digits)
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        autoCorrect="off"
                        maxLength={13}
                        value={saleReferenceNumber}
                        onChange={(e) =>
                          setSaleReferenceNumber(
                            sanitizeGcashReferenceInput(e.target.value)
                          )
                        }
                        placeholder="ENTER 13-DIGIT REF NO..."
                        className="w-full px-3 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl font-mono text-xs font-bold outline-none focus:border-cyan-500 text-white"
                      />
                      {isValidGcashReference(saleReferenceNumber) ? (
                        <span className="text-[10px] text-emerald-400 font-bold block">
                          ✓ 13-digit GCash validated
                        </span>
                      ) : saleReferenceNumber.trim().length > 0 ? (
                        <span className="text-[10px] text-amber-400 block">
                          {13 - saleReferenceNumber.trim().length} more digits needed
                        </span>
                      ) : null}
                    </div>
                  )}

                  <div className="p-2.5 bg-zinc-950/90 rounded-xl border border-zinc-800 space-y-1 text-[11px] font-mono">
                    <div className="flex justify-between text-zinc-400">
                      <span>Subtotal:</span>
                      <span className="font-bold text-white">
                        ₱{cartSubtotal.toFixed(2)}
                      </span>
                    </div>
                    {salePaymentMethod === 'GCash' && (
                      <div className="flex justify-between text-zinc-400">
                        <span>GCash Fee:</span>
                        <span className="text-amber-400 font-bold">
                          +₱{cartGcashFee.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-white pt-1.5 border-t border-zinc-800 text-xs">
                      <span>TOTAL PAYABLE:</span>
                      <span className="text-emerald-400 font-extrabold">
                        ₱{cartTotalPayable.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* PINNED CHECKOUT FOOTER */}
              <motion.div
                style={
                  isMobileCartViewport
                    ? {
                        y: cartFooterY,
                        willChange: 'transform',
                      }
                    : undefined
                }
                className="relative z-30 p-4 pt-3 border-t border-zinc-800 bg-zinc-900 shrink-0 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
              >
                <Button
                  type="button"
                  variant="primary"
                  onClick={handlePlaceOrder}
                  disabled={
                    isSubmittingSale || productCart.length === 0 || isLocked
                  }
                  title={
                    isLocked ? getLockReason('place product orders') : undefined
                  }
                  className={`w-full py-3 text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white ${
                    isLocked
                      ? 'opacity-40 cursor-not-allowed pointer-events-none'
                      : 'cursor-pointer disabled:opacity-40'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap">
                    {isSubmittingSale
                      ? 'Placing Order...'
                      : `Place Order (₱${cartTotalPayable.toFixed(2)})`}
                  </span>
                </Button>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {zoomImage && (
        <ImageZoomModal
          isOpen={!!zoomImage}
          imageUrl={zoomImage.url}
          title={zoomImage.title}
          onClose={() => setZoomImage(null)}
        />
      )}
    </>,
    document.body
  );
};

export default ScannerPage;
