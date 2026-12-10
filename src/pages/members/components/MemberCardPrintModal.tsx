// src/pages/members/components/MemberCardPrintModal.tsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Printer,
  Search,
  CheckSquare,
  Square,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronDown,
  ChevronUp,
  Calendar,
  RefreshCw,
  CreditCard,
  QrCode,
  Download,
  Loader2,
  Lock,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Image as ImageIcon,
  FileArchive,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Member, Subscription, MemberCard } from '../../../types/members';
import {
  subscriptionService,
  cardService,
  generateCardTokenUuid,
} from '../memberService';
import { toast } from 'react-toastify';
import { saveAs } from 'file-saver';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { logAudit } from '../../../lib/supabase/audit';
import cardTemplateImg from '../../../assets/Member-Card-Template.webp';
import { generateOfflineQrDataUrl } from '../../../components/ui/OfficialReceipt';
import {
  canvasToJpegBytes,
  exportJpegBundle,
  sanitizeArchiveEntryName,
} from '../../../lib/zipArchive';

export type CardFormatType = 'qr_digital' | 'manual_template';

const CARD_TEMPLATE_8_PER_SHEET = {
  id: '8_per_sheet',
  name: '8 Cards / Letter Sheet (2 x 4 Grid)',
  cardsPerPage: 8,
  cols: 2,
  rows: 4,
  cardWidthMm: 85.6,
  cardHeightMm: 53.98,
  marginTopMm: 10,
  marginLeftMm: 12,
  gapHorizontalMm: 8,
  gapVerticalMm: 8,
};

const LETTER_PAPER = {
  width: 215.9,
  height: 279.4,
  name: 'Letter (8.5" x 11")',
};

interface MemberCardPrintModalProps {
  members: Member[];
  initialSelectedIds?: string[];
  onClose: () => void;
  onSuccess?: () => void;
}

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
};

export const MemberCardPrintModal: React.FC<MemberCardPrintModalProps> = ({
  members,
  initialSelectedIds = [],
  onClose,
  onSuccess,
}) => {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [cards, setCards] = useState<MemberCard[]>([]);

  // Persistent map of generated UUID tokens for members without an existing card in Supabase
  const sessionTokensRef = useRef<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    const loadData = async () => {
      try {
        const [subsData, cardsData] = await Promise.all([
          subscriptionService.getAll(),
          cardService.getAll(),
        ]);
        if (isMounted) {
          setSubscriptions(subsData);
          setCards(cardsData);
        }
      } catch (err) {
        console.error('Error loading cards or subscriptions:', err);
      }
    };
    loadData();
    return () => {
      isMounted = false;
    };
  }, []);

  const getMemberCard = (memberId: string) => {
    return cards.find(
      (c: MemberCard) =>
        c.member_id === memberId &&
        c.status === 'Active' &&
        c.card_type !== 'None'
    );
  };

  const getMemberSub = (memberId: string) => {
    return subscriptions.find(
      (s: Subscription) => s.member_id === memberId && s.status === 'Active'
    );
  };

  const isCardIssued = (memberId: string) => {
    return Boolean(getMemberCard(memberId));
  };

  const isCardPaid = (memberId: string) => {
    const card = getMemberCard(memberId);
    return card?.payment_status === 'PAID';
  };

  /**
   * GUARANTEED UUID RESOLUTION:
   * 1. If member has an active card in database, returns existing UUID token.
   * 2. If member is unpaid/new, retrieves or creates a stable session UUID so the QR is NEVER a fallback string.
   */
  const getMemberQrUuid = (memberId: string): string => {
    const existingCard = getMemberCard(memberId);
    if (existingCard?.card_number && existingCard.card_number.length > 10) {
      return existingCard.card_number;
    }
    if (!sessionTokensRef.current[memberId]) {
      sessionTokensRef.current[memberId] = generateCardTokenUuid();
    }
    return sessionTokensRef.current[memberId];
  };

  const [cardFormat, setCardFormat] = useState<CardFormatType>('qr_digital');

  // UNPAID MEMBERS OVERRIDE: Disabled by default
  const [allowUnpaidPrinting, setAllowUnpaidPrinting] =
    useState<boolean>(false);
  // CARD REPLACEMENT OVERRIDE
  const [allowReplacements] = useState<boolean>(true);

  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);

  // Unpaid Confirmation Modal State
  const [showUnpaidConfirmModal, setShowUnpaidConfirmModal] =
    useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<
    'print' | 'download' | 'jpeg_single' | 'jpeg_zip' | null
  >(null);

  // Unpaid members are locked unless allowUnpaidPrinting is checked
  const isMemberEligible = (memberId: string) => {
    const isPaid = isCardPaid(memberId);
    const hasCard = isCardIssued(memberId);

    if (!isPaid && !allowUnpaidPrinting) {
      return false;
    }

    if (hasCard && !allowReplacements) {
      return false;
    }

    return true;
  };

  // Default selection: Prioritize PAID members without an active card
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (initialSelectedIds.length > 0) {
      return initialSelectedIds.filter((id) => {
        const m = members.find((mem) => mem.id === id);
        return m ? isCardPaid(m.member_id) : true;
      });
    }
    return members
      .filter((m) => isCardPaid(m.member_id) && !isCardIssued(m.member_id))
      .map((m) => m.id);
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [zoom, setZoom] = useState<number>(100);
  const [copiesPerMember] = useState<number>(1);
  const [manualCardCount, setManualCardCount] = useState<number>(8);
  const [activeMobileTab, setActiveMobileTab] = useState<
    'configure' | 'preview'
  >('configure');
  const [jpegScope, setJpegScope] = useState<'cards' | 'sheets'>('cards');
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const [previewFitScale, setPreviewFitScale] = useState<number>(1);

  const [isExpiryConfigOpen, setIsExpiryConfigOpen] = useState(false);
  const issueDate = useMemo(() => new Date().toISOString().split('T')[0], []);

  const [customExpireDate, setCustomExpireDate] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 3);
    return d.toISOString().split('T')[0];
  });

  const [overrideDates, setOverrideDates] = useState<boolean>(true);
  const isInvalidDate = customExpireDate < issueDate;

  const handleCloseModal = () => {
    setSelectedIds([]);
    onClose();
  };

  const getActivePresetDays = () => {
    if (!overrideDates) return null;
    const start = new Date(issueDate).getTime();
    const end = new Date(customExpireDate).getTime();
    const diffDays = Math.round((end - start) / (1000 * 3600 * 24));

    if (diffDays >= 28 && diffDays <= 31) return 30;
    if (diffDays >= 360 && diffDays <= 366) return 365;
    if (diffDays >= 1090 && diffDays <= 1100) return 1095;
    return null;
  };

  const activePresetDays = getActivePresetDays();

  const handleToggleUnpaidOverride = (checked: boolean) => {
    setAllowUnpaidPrinting(checked);
    if (!checked) {
      setSelectedIds((prev) =>
        prev.filter((id) => {
          const m = members.find((mem) => mem.id === id);
          return m ? isCardPaid(m.member_id) : false;
        })
      );
      toast.info('Unpaid members locked. Only paid members can be selected.');
    } else {
      toast.warn(
        'Unpaid printing unlocked: You can now select members who have not paid yet.'
      );
    }
  };

  const filteredMembers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return members.filter(
      (m) =>
        q === '' ||
        m.full_name.toLowerCase().includes(q) ||
        m.member_id.toLowerCase().includes(q) ||
        (m.phone && m.phone.toLowerCase().includes(q))
    );
  }, [members, searchQuery]);

  const selectedMembersList = useMemo(() => {
    return members.filter((m) => selectedIds.includes(m.id));
  }, [members, selectedIds]);

  const unpaidSelectedMembers = useMemo(() => {
    if (cardFormat !== 'qr_digital') return [];
    return selectedMembersList.filter((m) => !isCardPaid(m.member_id));
  }, [cardFormat, selectedMembersList, cards]);

  const expandedCardsList = useMemo(() => {
    const list: Member[] = [];
    selectedMembersList.forEach((m) => {
      for (let i = 0; i < copiesPerMember; i++) {
        list.push(m);
      }
    });
    return list;
  }, [selectedMembersList, copiesPerMember]);

  const effectiveCardsList = useMemo(() => {
    if (cardFormat === 'manual_template') {
      return Array.from({ length: manualCardCount }).map((_, idx) => ({
        id: `manual-card-${idx}`,
        member_id: `TEMPLATE-${idx + 1}`,
        full_name: 'MANUAL TEMPLATE CARD',
        phone: '',
        email: '',
        gender: 'Male',
        birthday: '2000-01-01',
        emergency_contact_name: 'Gym Staff',
        relationship: 'Counter',
        emergency_contact_phone: '09762607481',
        address: 'Navotas City',
        status: 'Active' as const,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }));
    }
    return expandedCardsList;
  }, [cardFormat, manualCardCount, expandedCardsList]);

  const template = CARD_TEMPLATE_8_PER_SHEET;
  const totalPagesRequired =
    Math.ceil(effectiveCardsList.length / template.cardsPerPage) || 1;

  const MM_TO_CSS_PX = 96 / 25.4;
  const paperWidthMm = LETTER_PAPER.width;
  const paperHeightMm = LETTER_PAPER.height;
  const paperWidthPx = paperWidthMm * MM_TO_CSS_PX;
  const paperHeightPx = paperHeightMm * MM_TO_CSS_PX;

  useEffect(() => {
    const el = previewViewportRef.current;
    if (!el) return;

    const updateFitScale = () => {
      const availableW = el.clientWidth - 16;
      if (availableW > 40) {
        setPreviewFitScale(Math.min(1, availableW / paperWidthPx));
      }
    };

    updateFitScale();
    const ro = new ResizeObserver(updateFitScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeMobileTab, paperWidthPx]);

  const zoomFactor = zoom / 100;
  const effectiveScale = previewFitScale * zoomFactor;
  const scaledWidthPx = paperWidthPx * effectiveScale;
  const scaledHeightPx =
    (paperHeightPx * totalPagesRequired + 24 * totalPagesRequired) *
    effectiveScale;

  const applyPresetDays = (days: number) => {
    setOverrideDates(true);
    const d = new Date(issueDate);
    if (days === 1095 || days === 3) {
      d.setFullYear(d.getFullYear() + 3);
    } else if (days === 365 || days === 1) {
      d.setFullYear(d.getFullYear() + 1);
    } else {
      d.setDate(d.getDate() + days);
    }
    const newExpDate = d.toISOString().split('T')[0];
    if (newExpDate < issueDate) {
      toast.error('Expiration date cannot be earlier than the issue date.');
      setCustomExpireDate(issueDate);
    } else {
      setCustomExpireDate(newExpDate);
    }
  };

  const handleToggleMember = (member: Member) => {
    const isPaid = isCardPaid(member.member_id);
    if (!isPaid && !allowUnpaidPrinting) {
      toast.info(
        `${member.full_name} has not paid for their card. Enable "Allow Printing for Unpaid Members" below to select.`
      );
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(member.id)
        ? prev.filter((id) => id !== member.id)
        : [...prev, member.id]
    );
  };

  const handleSelectPaidAndReadyOnly = () => {
    const paidIds = members
      .filter((m) => isCardPaid(m.member_id))
      .map((m) => m.id);
    setSelectedIds(paidIds);
    if (paidIds.length === 0) {
      toast.info('No members found with paid card status.');
    } else {
      toast.success(`Selected ${paidIds.length} paid member(s).`);
    }
  };

  const handleSelectNoCardsOnly = () => {
    const noCardIds = members
      .filter(
        (m) =>
          !isCardIssued(m.member_id) &&
          (isCardPaid(m.member_id) || allowUnpaidPrinting)
      )
      .map((m) => m.id);
    setSelectedIds(noCardIds);
    if (noCardIds.length === 0) {
      toast.info('No eligible unissued members found.');
    } else {
      toast.success(`Selected ${noCardIds.length} member(s) with no card.`);
    }
  };

  const handleSelectAllEligible = () => {
    const eligibleIds = members
      .filter((m) => isMemberEligible(m.member_id))
      .map((m) => m.id);
    setSelectedIds(eligibleIds);
  };

  /**
   * Persists cards to database using the EXACT printed UUID tokens
   */
  const persistCardIssuance = async () => {
    if (cardFormat !== 'qr_digital') return;
    try {
      const expIso = new Date(customExpireDate).toISOString();
      for (const m of selectedMembersList) {
        const token = getMemberQrUuid(m.member_id);
        const existing = getMemberCard(m.member_id);
        const fee = existing?.card_fee_paid || 10;

        await cardService.issue(
          m.member_id,
          'QR',
          'Counter Staff',
          expIso,
          'PAID', // <-- Sets payment to PAID so it shows PAID • UNCLAIMED
          existing?.claim_status === 'CLAIMED' ? 'CLAIMED' : 'UNCLAIMED',
          fee,
          undefined,
          token
        );
      }
    } catch (e) {
      console.error('Failed to persist card issuance in Supabase:', e);
    }
  };

  const loadBase64Image = async (url: string): Promise<HTMLImageElement> => {
    if (url.startsWith('data:')) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    }
    const response = await fetch(url);
    const blob = await response.blob();
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(blob);
    });
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = dataUrl;
    });
  };

  const drawMemberCardOnCanvas = async (
    ctx: CanvasRenderingContext2D,
    m: Member,
    cardX: number,
    cardY: number,
    cardW: number,
    cardH: number,
    scale: number,
    cardTemplateImgObj: HTMLImageElement
  ) => {
    if (cardFormat === 'manual_template') {
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cardX, cardY, cardW, cardH, 3.5 * scale);
      else ctx.rect(cardX, cardY, cardW, cardH);
      ctx.clip();
      ctx.drawImage(cardTemplateImgObj, cardX, cardY, cardW, cardH);
      ctx.restore();
      return;
    }

    const sub = getMemberSub(m.member_id);
    const activeSubExp = sub?.end_date
      ? new Date(sub.end_date).toISOString().split('T')[0]
      : 'NO ACTIVE PLAN';
    const finalExpDate = overrideDates
      ? customExpireDate
      : sub?.end_date
        ? activeSubExp
        : customExpireDate;
    const isExp = new Date(finalExpDate) < new Date();

    const qrPayload = getMemberQrUuid(m.member_id);
    const qrDataUrl = generateOfflineQrDataUrl(qrPayload, 260);
    const qrImgObj = await loadBase64Image(qrDataUrl);

    ctx.save();

    // Black Card Background
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cardX, cardY, cardW, cardH, 3.5 * scale);
    else ctx.rect(cardX, cardY, cardW, cardH);
    ctx.fill();
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 1 * scale;
    ctx.stroke();

    // Header Title
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(3.3 * scale)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('WOLF PALOMAR GYM', cardX + cardW / 2, cardY + 5.2 * scale);

    // Header Blue Accent Line
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(
      cardX + cardW * 0.04,
      cardY + 6.8 * scale,
      cardW * 0.92,
      0.35 * scale
    );

    // Subtitle (MUAYTHAI BOXING)
    ctx.fillStyle = '#3b82f6';
    ctx.font = `900 ${Math.round(2.7 * scale)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('MUAYTHAI BOXING', cardX + cardW / 2, cardY + 10.2 * scale);

    // Address & Contact
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(1.5 * scale)}px Arial, sans-serif`;
    ctx.fillText(
      '6B Judge A. Roldan St., Navotas City, Metro Manila',
      cardX + cardW / 2,
      cardY + 12.3 * scale
    );
    ctx.fillText(
      '09098893819 / 09054380792',
      cardX + cardW / 2,
      cardY + 14.1 * scale
    );

    // QR Code Box
    const qrSize = 22 * scale;
    const qrX = cardX + 3.5 * scale;
    const qrY = cardY + 16.5 * scale;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(qrX, qrY, qrSize, qrSize, 2 * scale);
    else ctx.rect(qrX, qrY, qrSize, qrSize);
    ctx.fill();

    if (isExp) ctx.globalAlpha = 0.25;
    ctx.drawImage(
      qrImgObj,
      qrX + 1.5 * scale,
      qrY + 1.5 * scale,
      qrSize - 3 * scale,
      qrSize - 3 * scale
    );
    ctx.globalAlpha = 1.0;

    if (isExp) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(qrX, qrY, qrSize, qrSize, 2 * scale);
      else ctx.rect(qrX, qrY, qrSize, qrSize);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(1.8 * scale)}px Arial, sans-serif`;
      ctx.fillText(
        'EXPIRED',
        qrX + qrSize / 2,
        qrY + qrSize / 2 - 0.5 * scale
      );
      ctx.fillText('BADGE', qrX + qrSize / 2, qrY + qrSize / 2 + 2 * scale);
    }

    // Details Section
    const detailsX = qrX + qrSize + 3 * scale;
    const detailsY = cardY + 16.5 * scale;
    const detailsW = cardX + cardW - detailsX - 3.5 * scale;

    ctx.textAlign = 'left';

    // FULL NAME
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(1.6 * scale)}px Arial, sans-serif`;
    ctx.fillText('FULL NAME', detailsX, detailsY + 1.8 * scale);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (ctx.roundRect)
      ctx.roundRect(
        detailsX,
        detailsY + 2.5 * scale,
        detailsW,
        5.2 * scale,
        1 * scale
      );
    else ctx.rect(detailsX, detailsY + 2.5 * scale, detailsW, 5.2 * scale);
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.font = `800 ${Math.round(2.1 * scale)}px Arial, sans-serif`;
    ctx.fillText(
      m.full_name.toUpperCase().substring(0, 22),
      detailsX + 1.5 * scale,
      detailsY + 6 * scale
    );

    // CONTACT NUMBER
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(1.6 * scale)}px Arial, sans-serif`;
    ctx.fillText('CONTACT NUMBER', detailsX, detailsY + 9.8 * scale);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (ctx.roundRect)
      ctx.roundRect(
        detailsX,
        detailsY + 10.5 * scale,
        detailsW,
        5.2 * scale,
        1 * scale
      );
    else ctx.rect(detailsX, detailsY + 10.5 * scale, detailsW, 5.2 * scale);
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.font = `800 ${Math.round(2.1 * scale)}px Arial, sans-serif`;
    ctx.fillText(
      m.phone || 'N/A',
      detailsX + 1.5 * scale,
      detailsY + 14 * scale
    );

    // DATES ROW
    const boxHalfW = (detailsW - 1.2 * scale) / 2;

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(1.5 * scale)}px Arial, sans-serif`;
    ctx.fillText('ISSUE DATE', detailsX, detailsY + 17.8 * scale);
    ctx.fillText(
      'EXPIRATION',
      detailsX + boxHalfW + 1.2 * scale,
      detailsY + 17.8 * scale
    );

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (ctx.roundRect)
      ctx.roundRect(
        detailsX,
        detailsY + 18.5 * scale,
        boxHalfW,
        4.8 * scale,
        1 * scale
      );
    else ctx.rect(detailsX, detailsY + 18.5 * scale, boxHalfW, 4.8 * scale);
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.font = `800 ${Math.round(1.8 * scale)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(
      new Date(issueDate).toLocaleDateString(),
      detailsX + boxHalfW / 2,
      detailsY + 21.8 * scale
    );

    // Vertical Blue Divider Line
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(
      detailsX + boxHalfW + 0.45 * scale,
      detailsY + 17.5 * scale,
      0.3 * scale,
      6 * scale
    );

    const expX = detailsX + boxHalfW + 1.2 * scale;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (ctx.roundRect)
      ctx.roundRect(
        expX,
        detailsY + 18.5 * scale,
        boxHalfW,
        4.8 * scale,
        1 * scale
      );
    else ctx.rect(expX, detailsY + 18.5 * scale, boxHalfW, 4.8 * scale);
    ctx.fill();

    ctx.fillStyle = isExp ? '#dc2626' : '#000000';
    ctx.font = `800 ${Math.round(1.8 * scale)}px Arial, sans-serif`;
    ctx.fillText(
      new Date(finalExpDate).toLocaleDateString(),
      expX + boxHalfW / 2,
      detailsY + 21.8 * scale
    );

    const footerY = cardY + cardH - 5 * scale;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(cardX, footerY, cardW, 0.35 * scale);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(1.35 * scale)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(
      'NON-REFUNDABLE  •  NON-TRANSFERRABLE  •  BE RESPONSIBLE WITH EQUIPMENT',
      cardX + cardW / 2,
      footerY + 3.2 * scale
    );

    ctx.restore();
  };

  // Build High-Res 300 DPI PDF document
  const buildPdfDocument = async (): Promise<{
    pdfBytes: Uint8Array;
    fileName: string;
  }> => {
    const cardTemplateImgObj = await loadBase64Image(cardTemplateImg);
    const { PDFDocument } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.create();

    const scale = 300 / 25.4; // 11.811 px per mm
    const sheetWidthPx = Math.round(LETTER_PAPER.width * scale);
    const sheetHeightPx = Math.round(LETTER_PAPER.height * scale);

    for (let pageIdx = 0; pageIdx < totalPagesRequired; pageIdx++) {
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = sheetWidthPx;
      pageCanvas.height = sheetHeightPx;
      const ctx = pageCanvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sheetWidthPx, sheetHeightPx);

      const pageStartIndex = pageIdx * template.cardsPerPage;
      const pageItems = effectiveCardsList.slice(
        pageStartIndex,
        pageStartIndex + template.cardsPerPage
      );

      for (let idx = 0; idx < pageItems.length; idx++) {
        const m = pageItems[idx];
        const col = idx % template.cols;
        const row = Math.floor(idx / template.cols);

        const cardX =
          (template.marginLeftMm +
            col * (template.cardWidthMm + template.gapHorizontalMm)) *
          scale;
        const cardY =
          (template.marginTopMm +
            row * (template.cardHeightMm + template.gapVerticalMm)) *
          scale;
        const cardW = template.cardWidthMm * scale;
        const cardH = template.cardHeightMm * scale;

        await drawMemberCardOnCanvas(
          ctx,
          m,
          cardX,
          cardY,
          cardW,
          cardH,
          scale,
          cardTemplateImgObj
        );
      }

      const pngDataUrl = pageCanvas.toDataURL('image/png', 1.0);
      const embeddedPng = await pdfDoc.embedPng(pngDataUrl);

      const pdfPage = pdfDoc.addPage([612, 792]);
      pdfPage.drawImage(embeddedPng, {
        x: 0,
        y: 0,
        width: 612,
        height: 792,
      });
    }

    const pdfBytes = await pdfDoc.save();
    const fileName = `Wolf_Palomar_Gym_Member_Cards_${new Date().toISOString().split('T')[0]}.pdf`;

    return { pdfBytes, fileName };
  };

  const handleExportJpeg = async (mode: 'individual' | 'zip') => {
    setIsGeneratingPdf(true);
    const dateStr = new Date().toISOString().split('T')[0];
    toast.info(
      mode === 'zip'
        ? 'Packaging member card .jpeg files into .zip archive...'
        : 'Rendering member card .jpeg image(s)...'
    );

    try {
      await persistCardIssuance();
      onSuccess?.();

      const cardTemplateImgObj = await loadBase64Image(cardTemplateImg);
      const scale = 300 / 25.4;
      const files: Array<{ name: string; bytes: Uint8Array }> = [];

      if (jpegScope === 'cards') {
        const cardW = Math.round(template.cardWidthMm * scale);
        const cardH = Math.round(template.cardHeightMm * scale);
        const padPx = Math.round(3 * scale);

        for (let idx = 0; idx < effectiveCardsList.length; idx++) {
          const m = effectiveCardsList[idx];
          const canvas = document.createElement('canvas');
          canvas.width = cardW + padPx * 2;
          canvas.height = cardH + padPx * 2;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await drawMemberCardOnCanvas(
            ctx,
            m,
            padPx,
            padPx,
            cardW,
            cardH,
            scale,
            cardTemplateImgObj
          );

          const bytes = await canvasToJpegBytes(canvas, 0.94);
          const safeName = sanitizeArchiveEntryName(m.full_name, `member_${idx + 1}`);
          const safeId = sanitizeArchiveEntryName(m.member_id, String(idx + 1));
          files.push({
            name: `Card_${safeName}_${safeId}.jpeg`,
            bytes,
          });
        }
      } else {
        const sheetWidthPx = Math.round(LETTER_PAPER.width * scale);
        const sheetHeightPx = Math.round(LETTER_PAPER.height * scale);

        for (let pageIdx = 0; pageIdx < totalPagesRequired; pageIdx++) {
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = sheetWidthPx;
          pageCanvas.height = sheetHeightPx;
          const ctx = pageCanvas.getContext('2d');
          if (!ctx) continue;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sheetWidthPx, sheetHeightPx);

          const pageStartIndex = pageIdx * template.cardsPerPage;
          const pageItems = effectiveCardsList.slice(
            pageStartIndex,
            pageStartIndex + template.cardsPerPage
          );

          for (let idx = 0; idx < pageItems.length; idx++) {
            const m = pageItems[idx];
            const col = idx % template.cols;
            const row = Math.floor(idx / template.cols);
            const cardX =
              (template.marginLeftMm +
                col * (template.cardWidthMm + template.gapHorizontalMm)) *
              scale;
            const cardY =
              (template.marginTopMm +
                row * (template.cardHeightMm + template.gapVerticalMm)) *
              scale;
            const cardW = template.cardWidthMm * scale;
            const cardH = template.cardHeightMm * scale;

            await drawMemberCardOnCanvas(
              ctx,
              m,
              cardX,
              cardY,
              cardW,
              cardH,
              scale,
              cardTemplateImgObj
            );
          }

          const bytes = await canvasToJpegBytes(pageCanvas, 0.94);
          files.push({
            name: `MemberCards_Sheet_${pageIdx + 1}_${dateStr}.jpeg`,
            bytes,
          });
        }
      }

      await exportJpegBundle({
        files,
        mode,
        zipFileName: `PalomarGym_MemberCards_${dateStr}.zip`,
        shareTitle:
          mode === 'zip'
            ? 'Member Cards ZIP Archive'
            : 'Member Credential Card JPEG(s)',
      });

      const targetLabel = effectiveCardsList
        .slice(0, 3)
        .map((m) => m.full_name)
        .join(', ');
      const extraCount =
        effectiveCardsList.length > 3
          ? ` (+${effectiveCardsList.length - 3} more)`
          : '';
      logAudit(
        'MEMBER_CARDS_PRINTED',
        `Exported ${effectiveCardsList.length} member card(s) as ${mode === 'zip' ? '.ZIP archive of .JPEG files' : '.JPEG image(s)'} (${jpegScope === 'cards' ? 'Individual' : 'Sheet Layout'}): ${targetLabel}${extraCount}.`
      ).catch(() => {});

      toast.success(
        mode === 'zip'
          ? `Exported ${files.length} card .jpeg file(s) inside ZIP archive!`
          : `Exported ${files.length} card .jpeg file(s) successfully!`
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Failed to export JPEG cards:', err);
        toast.error('Failed to export JPEG image(s). Please try again.');
      }
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrint = async () => {
    await persistCardIssuance();
    onSuccess?.();
    const targetLabel = effectiveCardsList
      .slice(0, 3)
      .map((m) => m.full_name)
      .join(', ');
    const extraCount =
      effectiveCardsList.length > 3
        ? ` (+${effectiveCardsList.length - 3} more)`
        : '';
    logAudit(
      'MEMBER_CARDS_PRINTED',
      `Printed ${effectiveCardsList.length} member ID card(s) (${cardFormat}): ${targetLabel}${extraCount}.`
    ).catch(() => {});
    if (Capacitor.isNativePlatform()) {
      setIsGeneratingPdf(true);
      try {
        const { pdfBytes, fileName } = await buildPdfDocument();
        const base64Data = arrayBufferToBase64(pdfBytes.buffer as ArrayBuffer);

        const file = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
          recursive: true,
        });

        toast.success('Print PDF ready! Opening printer selection...');

        await Share.share({
          title: `Print Member Credential Cards`,
          text: `Choose your printer or print service to print member cards layout sheet.`,
          files: [file.uri],
          dialogTitle: 'Print Member Cards',
        });
      } catch (err: any) {
        const errMsg = String(err?.message || err || '').toLowerCase();
        const isUserCancel =
          err?.name === 'AbortError' ||
          errMsg.includes('cancel') ||
          errMsg.includes('dismiss') ||
          errMsg.includes('user canceled');

        if (!isUserCancel) {
          console.error('Native print share error:', err);
          toast.error('Could not open print options.');
        }
      } finally {
        setIsGeneratingPdf(false);
      }
      return;
    }

    // Web Browser Printing Fallback
    let pagesHtml = '';

    for (let pageIdx = 0; pageIdx < totalPagesRequired; pageIdx++) {
      const pageStartIndex = pageIdx * template.cardsPerPage;
      const pageItems = effectiveCardsList.slice(
        pageStartIndex,
        pageStartIndex + template.cardsPerPage
      );

      let cardsGridHtml = '';
      pageItems.forEach((m) => {
        if (cardFormat === 'manual_template') {
          cardsGridHtml += `
            <div class="card manual-card">
              <img src="${cardTemplateImg}" alt="Manual Member Card Template" class="template-img" />
            </div>
          `;
        } else {
          const sub = getMemberSub(m.member_id);
          const activeSubExp = sub?.end_date
            ? new Date(sub.end_date).toISOString().split('T')[0]
            : 'NO ACTIVE PLAN';
          const finalExpDate = overrideDates
            ? customExpireDate
            : sub?.end_date
              ? activeSubExp
              : customExpireDate;

          const isExp = new Date(finalExpDate) < new Date();
          const qrPayload = getMemberQrUuid(m.member_id);
          const qrImg = generateOfflineQrDataUrl(qrPayload, 260);

          cardsGridHtml += `
            <div class="card">
              <div class="header">
                <div class="gym-title">WOLF PALOMAR GYM</div>
                <div class="header-red-line"></div>
                <div class="gym-subtitle">MUAYTHAI BOXING</div>
                <div class="gym-address">6B Judge A. Roldan St., Navotas City, Metro Manila</div>
                <div class="gym-contact">09098893819 / 09054380792</div>
              </div>

              <div class="main-content">
                <div class="qr-wrapper">
                  <img src="${qrImg}" alt="QR" style="opacity: ${isExp ? '0.25' : '1'};" />
                  ${isExp ? '<div class="expired-overlay"><span>EXPIRED</span><span>BADGE</span></div>' : ''}
                </div>

                <div class="details">
                  <div class="field-group">
                    <span class="field-label">FULL NAME</span>
                    <div class="field-box">${m.full_name.toUpperCase()}</div>
                  </div>

                  <div class="field-group">
                    <span class="field-label">CONTACT NUMBER</span>
                    <div class="field-box">${m.phone || 'N/A'}</div>
                  </div>

                  <div class="dates-row">
                    <div class="field-group">
                      <span class="field-label">ISSUE DATE</span>
                      <div class="field-box">${new Date(issueDate).toLocaleDateString()}</div>
                    </div>
                    <div class="vertical-red-divider"></div>
                    <div class="field-group">
                      <span class="field-label">EXPIRATION</span>
                      <div class="field-box" style="color: ${isExp ? '#dc2626' : '#000000'}">${new Date(finalExpDate).toLocaleDateString()}</div>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div class="red-line"></div>
                <div class="footer-text">
                  NON-REFUNDABLE &nbsp;•&nbsp; NON-TRANSFERRABLE &nbsp;•&nbsp; BE RESPONSIBLE WITH EQUIPMENT
                </div>
              </div>
            </div>
          `;
        }
      });

      pagesHtml += `
        <div class="page-sheet">
          <div class="cards-grid" style="
            padding-top: ${template.marginTopMm}mm;
            padding-left: ${template.marginLeftMm}mm;
            grid-template-columns: repeat(${template.cols}, ${template.cardWidthMm}mm);
            gap: ${template.gapVerticalMm}mm ${template.gapHorizontalMm}mm;
          ">
            ${cardsGridHtml}
          </div>
        </div>
      `;
    }

    const iframe = document.createElement('iframe');
    Object.assign(iframe.style, {
      position: 'fixed',
      right: '0',
      bottom: '0',
      width: '0',
      height: '0',
      border: '0',
    });
    document.body.appendChild(iframe);

    const printDoc = iframe.contentWindow?.document;
    if (!printDoc) return;

    printDoc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Member Credential Cards Batch Print</title>
          <style>
            @media print {
              body { margin: 0; padding: 0; background: #fff; }
              @page { size: ${paperWidthMm}mm ${paperHeightMm}mm; margin: 0; }
              .page-sheet { page-break-after: always; }
            }
            body {
              font-family: Arial, sans-serif;
              margin: 0;
              background: #ffffff;
              color: #ffffff;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
              -webkit-text-size-adjust: none;
            }
            .page-sheet {
              width: ${paperWidthMm}mm;
              height: ${paperHeightMm}mm;
              background: #ffffff;
              box-sizing: border-box;
              overflow: hidden;
              position: relative;
            }
            .cards-grid {
              display: grid;
              align-content: start;
              align-items: start;
            }
            .card {
              width: ${template.cardWidthMm}mm;
              height: ${template.cardHeightMm}mm;
              background-color: #000000;
              border-radius: 3.5mm;
              padding: 2mm 3mm;
              box-sizing: border-box;
              display: flex;
              flex-direction: column;
              justify-content: space-between;
              border: 1px solid #1a1a1a;
              position: relative;
              overflow: hidden;
              color: #ffffff;
              font-family: Arial, sans-serif;
              line-height: 1;
            }
            .card.manual-card {
              padding: 0;
              background: #000000;
              border-radius: 3.5mm;
              overflow: hidden;
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .template-img {
              width: 100%;
              height: 100%;
              object-fit: contain;
              display: block;
            }
            .header { text-align: center; }
            .gym-title { font-family: 'Freshman', 'Arial Black', Impact, sans-serif; font-size: 9.5pt; font-weight: 900; letter-spacing: 0.5px; color: #ffffff; text-transform: uppercase; line-height: 1; margin: 0; }
            .header-red-line { height: 0.35mm; background-color: #2563eb; margin: 0.6mm auto 0.5mm auto; width: 92%; }
            .gym-subtitle { font-family: 'Freshman', 'Arial Black', Impact, sans-serif; font-size: 7pt; font-weight: 900; color: #3b82f6; text-transform: uppercase; line-height: 1; margin: 0; }
            .gym-address, .gym-contact { font-family: Arial, sans-serif; font-size: 4pt; color: #ffffff; line-height: 1.1; font-weight: 600; margin: 0; }
            .red-line { height: 0.35mm; background-color: #2563eb; margin: 0.6mm 0; width: 100%; }

            .main-content { display: flex; gap: 2.5mm; align-items: center; flex: 1; min-height: 0; margin: 0.5mm 0; }
            .qr-wrapper {
              background: #ffffff; padding: 1.2mm; border-radius: 2mm; display: flex; align-items: center; justify-content: center;
              width: 22mm; height: 22mm; box-sizing: border-box; flex-shrink: 0; position: relative;
            }
            .qr-wrapper img { width: 100%; height: 100%; object-fit: contain; }
            .expired-overlay {
              position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
              background: rgba(220, 38, 38, 0.85); color: #ffffff; font-size: 5pt; font-weight: 900; text-transform: uppercase; text-align: center; border-radius: 2mm; line-height: 1.1;
            }

            .field-group { 
              position: relative !important;
              display: flex !important; 
              flex-direction: column !important; 
              align-items: flex-start !important;
              width: 100% !important;
              margin: 0 !important; 
              padding: 0 !important; 
              flex-shrink: 0 !important; 
            }

            .field-label { 
              position: static !important;
              display: block !important; 
              font-size: 4.5pt !important; 
              color: #ffffff !important; 
              font-weight: 800 !important; 
              letter-spacing: 0.3px !important; 
              text-transform: uppercase !important; 
              margin-bottom: 0.4mm !important; 
              line-height: 1 !important; 
              flex-shrink: 0 !important; 
            }

            .field-box {
              position: relative !important;
              width: 100% !important;
              background: #ffffff !important; 
              color: #000000 !important; 
              border-radius: 1mm !important; 
              padding: 0.6mm 1.2mm !important;
              font-family: Arial, sans-serif !important; 
              font-size: 6pt !important; 
              font-weight: 800 !important; 
              white-space: nowrap !important; 
              overflow: hidden !important; 
              text-overflow: ellipsis !important; 
              line-height: 1.1 !important; 
              box-sizing: border-box !important; 
            }

            .details {
              position: relative !important;
              flex: 1 !important;
              display: flex !important;
              flex-direction: column !important;
              justify-content: space-between !important;
              min-width: 0 !important;
              height: 100% !important;
              max-height: 23mm !important;
              text-align: left !important;
              box-sizing: border-box !important;
            }
            .dates-row { display: flex; gap: 1mm; align-items: flex-end; }
            .dates-row .field-group { flex: 1; min-width: 0; }
            .dates-row .field-box { font-size: 5pt; text-align: center; padding: 0.5mm 0.4mm; }
            .vertical-red-divider { width: 0.3mm; height: 6mm; background-color: #2563eb; flex-shrink: 0; margin-bottom: 0.2mm; }

            .footer-text {
              font-family: Arial, sans-serif; font-size: 3.6pt; color: #ffffff; font-weight: 800; text-align: center; letter-spacing: 0.2px; text-transform: uppercase; margin-top: 0.2mm; line-height: 1;
            }
          </style>
        </head>
        <body>
          ${pagesHtml}
          <script>
            window.onload = function() {
              setTimeout(function() {
                try {
                  window.print();
                } catch(e) {
                  console.warn('Print error:', e);
                }
                setTimeout(function() {
                  if (window.frameElement) {
                    window.frameElement.remove();
                  }
                }, 500);
              }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printDoc.close();
  };

  const handleDownloadPdf = async () => {
    setIsGeneratingPdf(true);
    toast.info('Generating PDF file...');

    try {
      await persistCardIssuance();
      onSuccess?.();
      const { pdfBytes, fileName } = await buildPdfDocument();
      const targetLabel = effectiveCardsList
        .slice(0, 3)
        .map((m) => m.full_name)
        .join(', ');
      const extraCount =
        effectiveCardsList.length > 3
          ? ` (+${effectiveCardsList.length - 3} more)`
          : '';
      logAudit(
        'MEMBER_CARDS_PRINTED',
        `Generated PDF for ${effectiveCardsList.length} member ID card(s): ${targetLabel}${extraCount}.`
      ).catch(() => {});

      if (Capacitor.isNativePlatform()) {
        const base64Data = arrayBufferToBase64(pdfBytes.buffer as ArrayBuffer);
        const file = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
          recursive: true,
        });

        await Share.share({
          title: `Member Cards PDF - ${fileName}`,
          text: `Official Member Cards PDF from Wolf Palomar Gym`,
          files: [file.uri],
          dialogTitle: 'Save / Share PDF',
        });

        toast.success('Member Cards PDF ready!');
        return;
      }

      const pdfBlob = new Blob([pdfBytes.buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      try {
        saveAs(pdfBlob, fileName);
        toast.success('PDF downloaded successfully!');
      } catch (saveErr) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(pdfBlob);
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
        toast.success('PDF downloaded successfully!');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Failed to generate PDF file:', err);
        toast.error('Failed to generate PDF document. Please try again.');
      }
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrintClick = () => {
    if (isInvalidDate) {
      toast.error('Expiration date cannot be earlier than the issue date.');
      return;
    }

    if (cardFormat === 'qr_digital') {
      if (selectedMembersList.length === 0) {
        toast.error('Please select at least one member card to print.');
        return;
      }
    }

    if (cardFormat === 'manual_template' && manualCardCount < 1) {
      toast.error('Please specify at least 1 template card copy.');
      return;
    }

    setPendingAction('print');

    // UNPAID VALIDATION PROMPT
    if (unpaidSelectedMembers.length > 0) {
      setShowUnpaidConfirmModal(true);
      return;
    }

    handlePrint();
  };

  const handleDownloadClick = () => {
    if (isInvalidDate) {
      toast.error('Expiration date cannot be earlier than the issue date.');
      return;
    }

    if (cardFormat === 'qr_digital') {
      if (selectedMembersList.length === 0) {
        toast.error('Please select at least one member card.');
        return;
      }
    }

    if (cardFormat === 'manual_template' && manualCardCount < 1) {
      toast.error('Please specify at least 1 template card copy.');
      return;
    }

    setPendingAction('download');

    // UNPAID VALIDATION PROMPT
    if (unpaidSelectedMembers.length > 0) {
      setShowUnpaidConfirmModal(true);
      return;
    }

    handleDownloadPdf();
  };

  const handleExportJpegClick = (mode: 'individual' | 'zip') => {
    if (isInvalidDate) {
      toast.error('Expiration date cannot be earlier than the issue date.');
      return;
    }

    if (cardFormat === 'qr_digital' && selectedMembersList.length === 0) {
      toast.error('Please select at least one member card.');
      return;
    }

    if (cardFormat === 'manual_template' && manualCardCount < 1) {
      toast.error('Please specify at least 1 template card copy.');
      return;
    }

    setPendingAction(mode === 'zip' ? 'jpeg_zip' : 'jpeg_single');

    if (unpaidSelectedMembers.length > 0) {
      setShowUnpaidConfirmModal(true);
      return;
    }

    handleExportJpeg(mode);
  };

  const handleConfirmUnpaidPrompt = () => {
    setShowUnpaidConfirmModal(false);
    if (pendingAction === 'print') {
      handlePrint();
    } else if (pendingAction === 'download') {
      handleDownloadPdf();
    } else if (pendingAction === 'jpeg_single') {
      handleExportJpeg('individual');
    } else if (pendingAction === 'jpeg_zip') {
      handleExportJpeg('zip');
    }
    setPendingAction(null);
  };

  const handleRefuseUnpaidPrompt = () => {
    setShowUnpaidConfirmModal(false);
    setPendingAction(null);
    toast.info('Print cancelled. Please collect member payment first.');
  };

  const isActionDisabled =
    isGeneratingPdf ||
    isInvalidDate ||
    (cardFormat === 'qr_digital'
      ? selectedMembersList.length === 0
      : manualCardCount < 1);

  return createPortal(
    <div className="fixed inset-0 z-[16000] bg-[var(--bg-page)] flex flex-col font-body text-[var(--color-text)] select-none animate-fade-in">
      {/* 1:1 EXACT SCOPED STYLES FOR LIVE PREVIEW */}
      <style>{`
        .card-sheet-container .page-sheet {
          width: ${paperWidthMm}mm;
          height: ${paperHeightMm}mm;
          background: #ffffff;
          box-sizing: border-box;
          overflow: hidden;
          position: relative;
        }
        .card-sheet-container .cards-grid {
          display: grid;
          align-content: start;
          align-items: start;
        }
        .card-sheet-container .card {
          width: ${template.cardWidthMm}mm;
          height: ${template.cardHeightMm}mm;
          background-color: #000000 !important;
          border-radius: 3.5mm;
          padding: 2mm 3mm;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          border: 1px solid #1a1a1a;
          position: relative;
          overflow: hidden;
          color: #ffffff !important;
          font-family: Arial, sans-serif;
          text-align: left;
          line-height: 1;
          -webkit-text-size-adjust: none;
        }
        .card-sheet-container .card.manual-card {
          padding: 0;
          background: #000000;
          border-radius: 3.5mm;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .card-sheet-container .template-img {
          width: 100%;
          height: 100%;
          object-fit: contain;
          display: block;
        }
        .card-sheet-container .header { text-align: center; }
        .card-sheet-container .gym-title { font-family: 'Freshman', 'Arial Black', Impact, sans-serif; font-size: 9.5pt; font-weight: 900; letter-spacing: 0.5px; color: #ffffff; text-transform: uppercase; line-height: 1; margin: 0; }
        .card-sheet-container .header-red-line { height: 0.35mm; background-color: #2563eb; margin: 0.6mm auto 0.5mm auto; width: 92%; }
        .card-sheet-container .gym-subtitle { font-family: 'Freshman', 'Arial Black', Impact, sans-serif; font-size: 7pt; font-weight: 900; color: #3b82f6; text-transform: uppercase; line-height: 1; margin: 0; }
        .card-sheet-container .gym-address, .card-sheet-container .gym-contact { font-family: Arial, sans-serif; font-size: 4pt; color: #ffffff; line-height: 1.1; font-weight: 600; margin: 0; }
        .card-sheet-container .red-line { height: 0.35mm; background-color: #2563eb; margin: 0.6mm 0; width: 100%; }

        .card-sheet-container .main-content { display: flex; gap: 2.5mm; align-items: center; flex: 1; min-height: 0; margin: 0.5mm 0; }
        .card-sheet-container .qr-wrapper {
          background: #ffffff; padding: 1.2mm; border-radius: 2mm; display: flex; align-items: center; justify-content: center;
          width: 22mm; height: 22mm; box-sizing: border-box; flex-shrink: 0; position: relative;
        }
        .card-sheet-container .qr-wrapper img { width: 100%; height: 100%; object-fit: contain; }
        .card-sheet-container .expired-overlay {
          position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
          background: rgba(220, 38, 38, 0.85); color: #ffffff; font-size: 5pt; font-weight: 900; text-transform: uppercase; text-align: center; border-radius: 2mm; line-height: 1.1;
        }

        .card-sheet-container .details { flex: 1; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; height: 100%; max-height: 23mm; text-align: left; box-sizing: border-box; }
        .card-sheet-container .field-group { text-align: left; display: flex; flex-direction: column; flex-shrink: 0; margin: 0; padding: 0; }
        .card-sheet-container .field-label {
          font-size: 4.5pt !important; color: #ffffff !important; font-weight: 800 !important; letter-spacing: 0.3px; text-transform: uppercase; margin-bottom: 0.3mm !important; line-height: 1 !important; display: block !important; flex-shrink: 0 !important; opacity: 1 !important; visibility: visible !important;
        }
        .card-sheet-container .field-box {
          background: #ffffff !important; color: #000000 !important; border-radius: 1mm; padding: 0.6mm 1.2mm;
          font-family: Arial, sans-serif; font-size: 6pt; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.1; box-sizing: border-box;
        }
        .card-sheet-container .dates-row { display: flex; gap: 1mm; align-items: flex-end; }
        .card-sheet-container .dates-row .field-group { flex: 1; min-width: 0; }
        .card-sheet-container .dates-row .field-box { font-size: 5pt; text-align: center; padding: 0.5mm 0.4mm; }
        .card-sheet-container .vertical-red-divider { width: 0.3mm; height: 6mm; background-color: #2563eb; flex-shrink: 0; margin-bottom: 0.2mm; }

        .card-sheet-container .footer-text {
          font-family: Arial, sans-serif; font-size: 3.6pt; color: #ffffff !important; font-weight: 800; text-align: center; letter-spacing: 0.2px; text-transform: uppercase; margin-top: 0.2mm; line-height: 1;
        }
      `}</style>

      {/* Top Header Bar */}
      <div className="px-6 py-4 border-b border-(--border-color) bg-[var(--bg-card)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-blue-500/10 rounded-xl text-blue-500 border border-blue-500/20">
            <Printer className="w-5 h-5" />
          </div>
          <div className="text-left">
            <h2 className="text-sm font-heading tracking-widest uppercase text-[var(--color-text)]">
              PRINT MEMBER CREDENTIAL CARDS
            </h2>
            <p className="text-[10px] text-slate-400 font-bold block mt-0.5">
              Select members, set validity dates, print physical sheets or
              download official PDF files.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCloseModal}
          className="w-9 h-9 flex items-center justify-center bg-slate-100/5 hover:bg-slate-100/10 text-slate-400 hover:text-white rounded-full transition-all cursor-pointer border border-(--border-color) shrink-0"
          title="Close print portal"
          aria-label="Close print portal"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Tab Switchers */}
      <div className="flex md:hidden bg-slate-900/50 p-1 rounded-xl border border-white/5 mx-6 mt-4 shrink-0">
        <button
          type="button"
          onClick={() => setActiveMobileTab('configure')}
          className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider text-center rounded-lg cursor-pointer ${
            activeMobileTab === 'configure'
              ? 'bg-blue-600 text-white shadow-md'
              : 'text-slate-400'
          }`}
        >
          Configure
        </button>
        <button
          type="button"
          onClick={() => setActiveMobileTab('preview')}
          className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider text-center rounded-lg cursor-pointer ${
            activeMobileTab === 'preview'
              ? 'bg-blue-600 text-white shadow-md'
              : 'text-slate-400'
          }`}
        >
          Layout Preview
        </button>
      </div>

      {/* Main Grid Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden mt-2 md:mt-0">
        {/* LEFT CONTROL SIDEBAR PANEL */}
        <div
          className={`lg:col-span-4 border-r border-(--border-color) bg-[var(--bg-card)] p-5 flex flex-col justify-between overflow-hidden h-full ${
            activeMobileTab === 'configure' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
            {/* Card Format Choice */}
            <div className="p-3 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl space-y-2 text-left shrink-0">
              <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                Card Type Format
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCardFormat('qr_digital')}
                  className={`p-2.5 rounded-xl border text-[10px] font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    cardFormat === 'qr_digital'
                      ? 'bg-blue-600 text-white border-transparent shadow-md'
                      : 'bg-[var(--bg-page)] border-(--border-color) text-slate-400 hover:text-[var(--color-text)]'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Digital QR</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCardFormat('manual_template')}
                  className={`p-2.5 rounded-xl border text-[10px] font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    cardFormat === 'manual_template'
                      ? 'bg-amber-600 text-white border-transparent shadow-md'
                      : 'bg-[var(--bg-page)] border-(--border-color) text-slate-400 hover:text-[var(--color-text)]'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Manual Template</span>
                </button>
              </div>
            </div>

            {/* Selection Drawer vs Manual Copies Count */}
            {cardFormat === 'manual_template' ? (
              <div className="p-3.5 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Manual Template Copies
                  </h4>
                  <span className="text-[10px] font-mono font-bold text-amber-500">
                    Blank Card Asset
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 font-medium leading-relaxed">
                  Manual templates use pre-printed physical design assets.
                  Specify how many blank cards you need on your print sheet
                  layout.
                </p>
                <div>
                  <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">
                    Number of Cards to Print
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={manualCardCount}
                      onChange={(e) =>
                        setManualCardCount(
                          Math.max(1, parseInt(e.target.value) || 1)
                        )
                      }
                      autoComplete="off"
                      spellCheck={false}
                      autoCorrect="off"
                      className="w-24 p-2 bg-[var(--bg-page)] border border-(--border-color) rounded-xl text-xs font-mono font-bold text-[var(--color-text)] outline-none focus:border-amber-500"
                    />
                    <div className="flex gap-1.5 flex-1 overflow-x-auto">
                      {[1, 4, 8, 16].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setManualCardCount(num)}
                          className={`px-2.5 py-1.5 rounded-lg text-[9px] font-mono font-bold border transition-all cursor-pointer ${
                            manualCardCount === num
                              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                              : 'bg-[var(--bg-page)] border-(--border-color) text-slate-400 hover:text-[var(--color-text)]'
                          }`}
                        >
                          {num} {num === 1 ? 'Card' : 'Cards'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3.5 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden gap-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Select Members
                    </h4>
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-slate-300">
                      {selectedIds.length}/{members.length}
                    </span>
                  </div>

                  {/* ACTION FILTER BUTTONS */}
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={handleSelectPaidAndReadyOnly}
                      className="px-2 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[9px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                      title="Select only members with paid card fee"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Paid</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSelectNoCardsOnly}
                      className="px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/20 text-[9px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                      title="Select members who do not have an active card issued yet"
                    >
                      <CreditCard className="w-3 h-3" />
                      <span>No Cards</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSelectAllEligible}
                      className="px-2 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-500 border border-blue-500/20 text-[9px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                      title="Select all eligible members"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>Select All</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-zinc-700 text-[9px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                      title="Clear all selections"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>

                <div className="relative shrink-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by Name or Member ID..."
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    className="w-full pl-9 pr-3 py-1.5 border border-(--border-color) rounded-xl bg-[var(--bg-page)] text-xs text-[var(--color-text)] outline-none focus:border-blue-500 transition-all font-medium"
                  />
                </div>

                {/* MEMBER SELECTION LIST */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1 select-none">
                  {filteredMembers.map((m) => {
                    const hasActiveCard = isCardIssued(m.member_id);
                    const isPaid = isCardPaid(m.member_id);
                    const eligible = isMemberEligible(m.member_id);
                    const isSelected = selectedIds.includes(m.id);

                    return (
                      <div
                        key={m.id}
                        onClick={() => handleToggleMember(m)}
                        className={`w-full py-2 px-2.5 rounded-xl flex items-center justify-between gap-2 transition-all box-border ${
                          !eligible
                            ? 'opacity-40 cursor-not-allowed bg-slate-200/40 dark:bg-zinc-900/20 border border-transparent'
                            : isSelected
                              ? 'bg-blue-500/10 border border-blue-500 text-[var(--color-text)] cursor-pointer shadow-xs'
                              : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900/40 border border-transparent text-slate-700 dark:text-slate-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {!eligible ? (
                            <Lock className="w-4 h-4 shrink-0 text-slate-400" />
                          ) : isSelected ? (
                            <CheckSquare className="w-4 h-4 shrink-0 text-blue-500" />
                          ) : (
                            <Square className="w-4 h-4 shrink-0 text-slate-500" />
                          )}
                          <div className="min-w-0 text-left">
                            <span className="font-semibold block truncate text-xs">
                              {m.full_name}
                            </span>
                            <span className="font-mono text-[9px] text-slate-400">
                              {m.member_id}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center">
                          {isPaid ? (
                            <span className="text-[8px] font-mono font-bold px-2 py-0.5 rounded-md border uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5" /> PAID
                            </span>
                          ) : hasActiveCard ? (
                            <span className="text-[8px] font-mono font-bold px-2 py-0.5 rounded-md border uppercase bg-blue-500/10 text-blue-500 border-blue-500/20">
                              HAS CARD
                            </span>
                          ) : (
                            <span className="text-[8px] font-mono font-bold px-2 py-0.5 rounded-md border uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
                              UNPAID
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Accordion: Validity Date & Card Settings */}
            {cardFormat === 'qr_digital' && (
              <div className="flex flex-col gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExpiryConfigOpen(!isExpiryConfigOpen)}
                  className="w-full flex items-center justify-between p-3.5 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <Calendar className="w-3.5 h-3.5 text-blue-500" />
                    <span>Card Validity & Permissions</span>
                  </div>
                  {isExpiryConfigOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {isExpiryConfigOpen && (
                  <div className="p-4 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl space-y-3 shrink-0 animate-slide-up text-left">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">
                          Issue Date
                        </label>
                        <input
                          type="text"
                          value={new Date(issueDate).toLocaleDateString()}
                          readOnly
                          disabled
                          tabIndex={-1}
                          autoComplete="off"
                          spellCheck={false}
                          autoCorrect="off"
                          className="w-full p-2 bg-[var(--bg-page)]/50 border border-(--border-color) rounded-xl text-xs font-mono font-bold text-slate-500 cursor-not-allowed outline-none select-none pointer-events-none"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">
                          Expiration Date
                        </label>
                        <input
                          type="date"
                          min={issueDate}
                          value={customExpireDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOverrideDates(true);
                            if (val && val < issueDate) {
                              toast.error(
                                'Expiration date cannot be earlier than Issue Date!'
                              );
                              setCustomExpireDate(issueDate);
                            } else {
                              setCustomExpireDate(val);
                            }
                          }}
                          className={`w-full p-2 bg-[var(--bg-page)] border rounded-xl text-xs font-mono font-bold outline-none transition-all ${
                            isInvalidDate
                              ? 'border-red-500 bg-red-500/10 text-red-500'
                              : 'border-(--border-color) text-[var(--color-text)]'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Presets */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[8px] font-bold text-slate-400 uppercase mr-1">
                        Quick Add:
                      </span>

                      <button
                        type="button"
                        onClick={() => applyPresetDays(30)}
                        className={`px-2.5 py-1 rounded-lg text-[9px] font-mono font-bold uppercase transition-all cursor-pointer ${
                          activePresetDays === 30
                            ? 'bg-blue-600 text-white shadow-md'
                            : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                        }`}
                      >
                        +30D
                      </button>

                      <button
                        type="button"
                        onClick={() => applyPresetDays(365)}
                        className={`px-2.5 py-1 rounded-lg text-[9px] font-mono font-bold uppercase transition-all cursor-pointer ${
                          activePresetDays === 365
                            ? 'bg-blue-600 text-white shadow-md'
                            : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                        }`}
                      >
                        +1 Year
                      </button>

                      <button
                        type="button"
                        onClick={() => applyPresetDays(1095)}
                        className={`px-2.5 py-1 rounded-lg text-[9px] font-mono font-bold uppercase transition-all cursor-pointer flex items-center gap-1 ${
                          activePresetDays === 1095
                            ? 'bg-blue-600 text-white shadow-md font-extrabold border border-white/20'
                            : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                        }`}
                      >
                        <Sparkles className="w-2.5 h-2.5" /> +3 Years (Default)
                      </button>

                      <button
                        type="button"
                        onClick={() => setOverrideDates(false)}
                        className={`px-2 py-1 rounded-lg text-[9px] font-heading font-bold uppercase cursor-pointer flex items-center gap-1 border ${
                          !overrideDates
                            ? 'bg-blue-600 text-white border-transparent'
                            : 'bg-blue-500/10 text-blue-500 border-blue-500/20'
                        }`}
                      >
                        <RefreshCw className="w-2.5 h-2.5" /> Sync Sub
                      </button>
                    </div>

                    {/* UNPAID MEMBERS OVERRIDE CHECKBOX */}
                    <div className="pt-2 border-t border-(--border-color) space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={allowUnpaidPrinting}
                          onChange={(e) =>
                            handleToggleUnpaidOverride(e.target.checked)
                          }
                          className="w-4 h-4 mt-0.5 rounded text-amber-600 focus:ring-amber-500 accent-amber-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 text-left">
                          <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 block leading-tight">
                            Allow Printing for Unpaid Members (Override)
                          </span>
                          <span className="text-[8px] text-slate-400 block mt-0.5 leading-relaxed">
                            Disabled by default. When enabled, unlocks members
                            who have not paid their card fee yet.
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Row Panel for DESKTOP */}
          <div className="hidden md:block pt-4 mt-auto border-t border-(--border-color) shrink-0 space-y-2.5">
            <div className="flex items-center justify-between gap-2 bg-[var(--bg-input)] border border-(--border-color) rounded-xl p-1.5">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 pl-1.5">
                Image Output
              </span>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setJpegScope('cards')}
                  className={`px-2 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    jpegScope === 'cards'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-400 hover:text-(--color-text)'
                  }`}
                >
                  Per Card
                </button>
                <button
                  type="button"
                  onClick={() => setJpegScope('sheets')}
                  className={`px-2 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    jpegScope === 'sheets'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-400 hover:text-(--color-text)'
                  }`}
                >
                  Full Sheet
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handlePrintClick}
                disabled={isActionDisabled}
                className={`py-2.5 px-3 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[11px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md font-extrabold border-none ${
                  isInvalidDate
                    ? 'bg-slate-600 cursor-not-allowed opacity-40'
                    : cardFormat === 'manual_template'
                      ? 'bg-amber-600 hover:bg-amber-700 cursor-pointer'
                      : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>Print ({effectiveCardsList.length})</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadClick}
                disabled={isActionDisabled}
                className={`py-2.5 px-3 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[11px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md font-extrabold border border-slate-700 ${
                  isInvalidDate
                    ? 'bg-slate-800 cursor-not-allowed opacity-40'
                    : 'bg-slate-800 hover:bg-slate-700 cursor-pointer'
                }`}
              >
                {isGeneratingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 text-emerald-400" />
                    <span>Download PDF</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleExportJpegClick('individual')}
                disabled={isActionDisabled}
                className="py-2 px-3 bg-[var(--bg-input)] hover:bg-slate-200 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-[var(--color-text)] text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 font-extrabold border border-(--border-color) cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-sky-500" />
                <span>
                  {effectiveCardsList.length > 1 && jpegScope === 'cards'
                    ? 'JPEGs (Single)'
                    : 'Export .JPEG'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleExportJpegClick('zip')}
                disabled={isActionDisabled}
                className="py-2 px-3 bg-[var(--bg-input)] hover:bg-slate-200 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-[var(--color-text)] text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 font-extrabold border border-(--border-color) cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 text-amber-500" />
                <span>Archive .ZIP</span>
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT PREVIEW PANEL (1:1 PIXEL MATCHING) */}
        <div
          className={`lg:col-span-8 bg-[var(--bg-page)] p-3 sm:p-6 flex flex-col justify-between overflow-hidden relative pb-36 md:pb-6 ${
            activeMobileTab === 'preview' ? 'flex' : 'hidden md:flex'
          }`}
        >
          {/* Zoom floating toolbar */}
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-10 animate-fade-in">
            <div className="bg-[var(--bg-input)] border border-(--border-color) px-2 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs w-fit shadow-lg">
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.max(50, prev - 25))}
                className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-white rounded-full transition-colors cursor-pointer shrink-0"
                title="Zoom layout preview out"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono font-bold text-[10px] tracking-wider text-[var(--color-text)] min-w-[3.2rem] text-center select-none">
                {zoom}%
                {previewFitScale < 0.99 ? ` (${Math.round(effectiveScale * 100)}%)` : ''}
              </span>
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.min(150, prev + 25))}
                className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-white rounded-full transition-colors cursor-pointer shrink-0"
                title="Zoom layout preview in"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-white/10" />
              <button
                type="button"
                onClick={() => setZoom(100)}
                className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-white rounded-full transition-colors cursor-pointer shrink-0"
                title="Reset zoom fit scale"
                aria-label="Reset zoom"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live Page Layout Sheet */}
          <div className="flex-1 flex flex-col h-full bg-[var(--bg-card)] rounded-3xl p-3 sm:p-5 border border-(--border-color) overflow-hidden shadow-xs card-sheet-container">
            <div className="flex justify-between items-center pb-3 sm:pb-4 border-b border-(--border-color) mb-3 sm:mb-4 shrink-0 pr-36 sm:pr-44">
              <div className="text-left">
                <h4 className="text-xs font-heading uppercase tracking-widest text-[var(--color-text)]">
                  Live Card Sheet Layout
                </h4>
                <span className="text-[10px] text-slate-400 font-bold block mt-0.5">
                  Format: {template.name} •{' '}
                  {cardFormat === 'manual_template'
                    ? 'Manual Template Asset'
                    : 'Digital Dynamic QR'}
                </span>
              </div>
              <div className="text-right shrink-0">
                <span className="text-xs font-mono font-bold text-blue-500 block">
                  {effectiveCardsList.length} Total Cards
                </span>
                <span className="text-[10px] text-slate-400 font-bold block mt-0.5">
                  Requires {totalPagesRequired}{' '}
                  {totalPagesRequired === 1 ? 'Page' : 'Pages'}
                </span>
              </div>
            </div>

            <div
              ref={previewViewportRef}
              className="flex-1 overflow-auto p-2 flex flex-col items-center justify-start gap-6 no-scrollbar"
            >
              <div
                style={{
                  width: `${scaledWidthPx}px`,
                  height: `${scaledHeightPx}px`,
                }}
                className="mx-auto relative shrink-0"
              >
                <div
                  style={{
                    transform: `scale(${effectiveScale})`,
                    transformOrigin: 'top left',
                    width: `${paperWidthMm}mm`,
                    height: `${paperHeightMm * totalPagesRequired}mm`,
                  }}
                  className="absolute top-0 left-0"
                >
                  {Array.from({ length: totalPagesRequired }).map(
                    (_, pageIdx) => {
                      const pageStartIndex = pageIdx * template.cardsPerPage;
                      const pageCards = effectiveCardsList.slice(
                        pageStartIndex,
                        pageStartIndex + template.cardsPerPage
                      );
                      return (
                        <div
                          key={`page-${pageIdx}`}
                          className="page-sheet bg-white shadow-2xl relative border border-slate-300 overflow-hidden mx-auto shrink-0 mb-6 origin-top animate-fade-in"
                          style={{
                            width: `${paperWidthMm}mm`,
                            height: `${paperHeightMm}mm`,
                          }}
                        >
                          <div
                            className="cards-grid"
                            style={{
                              paddingTop: `${template.marginTopMm}mm`,
                              paddingLeft: `${template.marginLeftMm}mm`,
                              gridTemplateColumns: `repeat(${template.cols}, ${template.cardWidthMm}mm)`,
                              gap: `${template.gapVerticalMm}mm ${template.gapHorizontalMm}mm`,
                            }}
                          >
                            {pageCards.map((m, idx) => {
                              if (cardFormat === 'manual_template') {
                                return (
                                  <div
                                    key={`preview-${pageIdx}-${idx}`}
                                    className="card manual-card"
                                    style={{
                                      width: `${template.cardWidthMm}mm`,
                                      height: `${template.cardHeightMm}mm`,
                                    }}
                                  >
                                    <img
                                      src={cardTemplateImg}
                                      alt="Manual Member Card Template"
                                      className="template-img"
                                    />
                                  </div>
                                );
                              }

                              const sub = getMemberSub(m.member_id);
                              const activeSubExp = sub?.end_date
                                ? new Date(sub.end_date)
                                    .toISOString()
                                    .split('T')[0]
                                : 'NO ACTIVE PLAN';
                              const finalExpDate = overrideDates
                                ? customExpireDate
                                : sub?.end_date
                                  ? activeSubExp
                                  : customExpireDate;
                              const isExp = new Date(finalExpDate) < new Date();

                              // STRICT UUID ENCODING: Always uses valid UUID token
                              const qrPayload = getMemberQrUuid(m.member_id);

                              return (
                                <div
                                  key={`preview-${pageIdx}-${idx}-${m.id}`}
                                  className="card"
                                  style={{
                                    width: `${template.cardWidthMm}mm`,
                                    height: `${template.cardHeightMm}mm`,
                                  }}
                                >
                                  {/* CARD TOP HEADER */}
                                  <div className="header">
                                    <div className="gym-title">
                                      WOLF PALOMAR GYM
                                    </div>
                                    <div className="header-red-line" />
                                    <div className="gym-subtitle">
                                      MUAYTHAI BOXING
                                    </div>
                                    <div className="gym-address">
                                      6B Judge A. Roldan St., Navotas City,
                                      Metro Manila
                                    </div>
                                    <div className="gym-contact">
                                      09098893819 / 09054380792
                                    </div>
                                  </div>

                                  {/* CARD MIDDLE GRID */}
                                  <div
                                    className="main-content"
                                    style={{
                                      display: 'flex',
                                      gap: '2.5mm',
                                      alignItems: 'center',
                                      flex: 1,
                                      minHeight: 0,
                                      margin: '0.5mm 0',
                                    }}
                                  >
                                    {/* QR Code Container */}
                                    <div
                                      className="qr-wrapper"
                                      style={{
                                        background: '#ffffff',
                                        padding: '1.2mm',
                                        borderRadius: '2mm',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        width: '22mm',
                                        height: '22mm',
                                        flexShrink: 0,
                                        position: 'relative',
                                      }}
                                    >
                                      <QRCodeSVG
                                        value={qrPayload}
                                        size={180}
                                        level="M"
                                        bgColor="#ffffff"
                                        fgColor="#000000"
                                        style={{
                                          width: '100%',
                                          height: '100%',
                                          opacity: isExp ? 0.25 : 1,
                                        }}
                                      />
                                      {isExp && (
                                        <div
                                          className="expired-overlay"
                                          style={{
                                            position: 'absolute',
                                            inset: 0,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            background:
                                              'rgba(220, 38, 38, 0.85)',
                                            color: '#ffffff',
                                            fontSize: '5pt',
                                            fontWeight: 900,
                                            textTransform: 'uppercase',
                                            textAlign: 'center',
                                            borderRadius: '2mm',
                                            lineHeight: 1.1,
                                          }}
                                        >
                                          <span>EXPIRED</span>
                                          <span>BADGE</span>
                                        </div>
                                      )}
                                    </div>

                                    {/* Dynamic Fields */}
                                    <div
                                      className="details"
                                      style={{
                                        flex: 1,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        justifyContent: 'space-between',
                                        minWidth: 0,
                                        height: '100%',
                                        textAlign: 'left',
                                      }}
                                    >
                                      {/* FULL NAME */}
                                      <div
                                        className="field-group"
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'column',
                                          position: 'static',
                                          margin: 0,
                                          padding: 0,
                                        }}
                                      >
                                        <span
                                          style={{
                                            position: 'static',
                                            top: 'auto',
                                            left: 'auto',
                                            display: 'block',
                                            fontSize: '4.5pt',
                                            color: '#ffffff',
                                            fontWeight: 800,
                                            textTransform: 'uppercase',
                                            marginBottom: '0.3mm',
                                            lineHeight: 1,
                                          }}
                                        >
                                          FULL NAME
                                        </span>
                                        <div
                                          className="field-box"
                                          style={{
                                            background: '#ffffff',
                                            color: '#000000',
                                            borderRadius: '1mm',
                                            padding: '0.6mm 1.2mm',
                                            fontSize: '6pt',
                                            fontWeight: 800,
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            lineHeight: 1.1,
                                          }}
                                        >
                                          {m.full_name.toUpperCase()}
                                        </div>
                                      </div>

                                      {/* CONTACT NUMBER */}
                                      <div
                                        className="field-group"
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'column',
                                          position: 'static',
                                          margin: 0,
                                          padding: 0,
                                        }}
                                      >
                                        <span
                                          style={{
                                            position: 'static',
                                            top: 'auto',
                                            left: 'auto',
                                            display: 'block',
                                            fontSize: '4.5pt',
                                            color: '#ffffff',
                                            fontWeight: 800,
                                            textTransform: 'uppercase',
                                            marginBottom: '0.3mm',
                                            lineHeight: 1,
                                          }}
                                        >
                                          CONTACT NUMBER
                                        </span>
                                        <div
                                          className="field-box"
                                          style={{
                                            background: '#ffffff',
                                            color: '#000000',
                                            borderRadius: '1mm',
                                            padding: '0.6mm 1.2mm',
                                            fontSize: '6pt',
                                            fontWeight: 800,
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            lineHeight: 1.1,
                                          }}
                                        >
                                          {m.phone || 'N/A'}
                                        </div>
                                      </div>

                                      {/* DATES ROW */}
                                      <div
                                        className="dates-row"
                                        style={{
                                          display: 'flex',
                                          gap: '1mm',
                                          alignItems: 'flex-end',
                                        }}
                                      >
                                        <div
                                          className="field-group"
                                          style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            flex: 1,
                                            minWidth: 0,
                                            position: 'static',
                                            margin: 0,
                                            padding: 0,
                                          }}
                                        >
                                          <span
                                            style={{
                                              position: 'static',
                                              top: 'auto',
                                              left: 'auto',
                                              display: 'block',
                                              fontSize: '4.5pt',
                                              color: '#ffffff',
                                              fontWeight: 800,
                                              textTransform: 'uppercase',
                                              marginBottom: '0.3mm',
                                              lineHeight: 1,
                                            }}
                                          >
                                            ISSUE DATE
                                          </span>
                                          <div
                                            className="field-box"
                                            style={{
                                              background: '#ffffff',
                                              color: '#000000',
                                              borderRadius: '1mm',
                                              padding: '0.5mm 0.4mm',
                                              fontSize: '5pt',
                                              fontWeight: 800,
                                              textAlign: 'center',
                                              lineHeight: 1.1,
                                              whiteSpace: 'nowrap',
                                              overflow: 'hidden',
                                            }}
                                          >
                                            {new Date(
                                              issueDate
                                            ).toLocaleDateString()}
                                          </div>
                                        </div>

                                        <div
                                          className="vertical-red-divider"
                                          style={{
                                            width: '0.3mm',
                                            height: '6mm',
                                            backgroundColor: '#2563eb',
                                            flexShrink: 0,
                                            marginBottom: '0.2mm',
                                          }}
                                        />

                                        <div
                                          className="field-group"
                                          style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            flex: 1,
                                            minWidth: 0,
                                            position: 'static',
                                            margin: 0,
                                            padding: 0,
                                          }}
                                        >
                                          <span
                                            style={{
                                              position: 'static',
                                              top: 'auto',
                                              left: 'auto',
                                              display: 'block',
                                              fontSize: '4.5pt',
                                              color: '#ffffff',
                                              fontWeight: 800,
                                              textTransform: 'uppercase',
                                              marginBottom: '0.3mm',
                                              lineHeight: 1,
                                            }}
                                          >
                                            EXPIRATION
                                          </span>
                                          <div
                                            className="field-box"
                                            style={{
                                              background: '#ffffff',
                                              color: isExp
                                                ? '#dc2626'
                                                : '#000000',
                                              borderRadius: '1mm',
                                              padding: '0.5mm 0.4mm',
                                              fontSize: '5pt',
                                              fontWeight: 800,
                                              textAlign: 'center',
                                              lineHeight: 1.1,
                                              whiteSpace: 'nowrap',
                                              overflow: 'hidden',
                                            }}
                                          >
                                            {new Date(
                                              finalExpDate
                                            ).toLocaleDateString()}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  {/* FOOTER */}
                                  <div>
                                    <div className="red-line" />
                                    <div className="footer-text">
                                      NON-REFUNDABLE &nbsp;•&nbsp;
                                      NON-TRANSFERRABLE &nbsp;•&nbsp; BE
                                      RESPONSIBLE WITH EQUIPMENT
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MOBILE PERSISTENT BOTTOM ACTION BAR */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 p-3 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-(--border-color) z-200 shadow-2xl space-y-2">
        <div className="flex items-center justify-between gap-2 bg-[var(--bg-input)] border border-(--border-color) rounded-xl px-2 py-1">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
            JPEG Output
          </span>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setJpegScope('cards')}
              className={`px-2 py-0.5 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                jpegScope === 'cards'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400'
              }`}
            >
              Per Card
            </button>
            <button
              type="button"
              onClick={() => setJpegScope('sheets')}
              className={`px-2 py-0.5 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                jpegScope === 'sheets'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400'
              }`}
            >
              Sheet
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handlePrintClick}
            disabled={isActionDisabled}
            className={`py-2.5 px-2.5 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md font-extrabold border-none ${
              isInvalidDate
                ? 'bg-slate-600 cursor-not-allowed opacity-40'
                : cardFormat === 'manual_template'
                  ? 'bg-amber-600 hover:bg-amber-700 cursor-pointer'
                  : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print ({effectiveCardsList.length})</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadClick}
            disabled={isActionDisabled}
            className={`py-2.5 px-2.5 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md font-extrabold border border-slate-700 ${
              isInvalidDate
                ? 'bg-slate-800 cursor-not-allowed opacity-40'
                : 'bg-slate-800 hover:bg-slate-700 cursor-pointer'
            }`}
          >
            {isGeneratingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>PDF</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleExportJpegClick('individual')}
            disabled={isActionDisabled}
            className="py-2 px-2.5 bg-[var(--bg-input)] hover:bg-slate-200 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-[var(--color-text)] text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 font-extrabold border border-(--border-color) cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 text-sky-500" />
            <span>Export .JPEG</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportJpegClick('zip')}
            disabled={isActionDisabled}
            className="py-2 px-2.5 bg-[var(--bg-input)] hover:bg-slate-200 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-[var(--color-text)] text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all flex items-center justify-center gap-1.5 font-extrabold border border-(--border-color) cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5 text-amber-500" />
            <span>Archive .ZIP</span>
          </button>
        </div>
      </div>

      {/* UNPAID MEMBER CONFIRMATION WARNING MODAL */}
      {showUnpaidConfirmModal && (
        <div className="fixed inset-0 z-[17000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-[var(--bg-card)] border border-(--border-color) rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-left">
            <div className="flex items-center gap-3 text-amber-500 border-b border-(--border-color) pb-3">
              <div className="p-2.5 bg-amber-500/10 rounded-2xl border border-amber-500/20 shrink-0">
                <AlertTriangle className="w-6 h-6 text-amber-500" />
              </div>
              <div>
                <h3 className="font-heading font-black text-sm uppercase tracking-wider text-[var(--color-text)]">
                  Unpaid Member Card Warning
                </h3>
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold block mt-0.5">
                  Payment Status: Not Paid Yet
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
              Are you sure you want to print card even though this member is not
              paid yet?
            </p>

            {/* List affected unpaid members */}
            <div className="p-3 bg-[var(--bg-input)] border border-(--border-color) rounded-2xl space-y-1.5 max-h-36 overflow-y-auto no-scrollbar">
              <span className="text-[9px] font-bold text-slate-400 uppercase block mb-1">
                Unpaid Member(s) Selected ({unpaidSelectedMembers.length}):
              </span>
              {unpaidSelectedMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between text-xs font-mono py-1 px-2.5 rounded-lg bg-[var(--bg-page)] border border-(--border-color)"
                >
                  <span className="font-bold text-[var(--color-text)] truncate mr-2">
                    {m.full_name}
                  </span>
                  <span className="text-amber-600 dark:text-amber-400 font-bold text-[10px] shrink-0">
                    UNPAID
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleRefuseUnpaidPrompt}
                className="py-2.5 px-4 bg-slate-200 hover:bg-slate-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-slate-200 text-xs font-heading font-extrabold uppercase tracking-wider rounded-xl cursor-pointer transition-colors flex items-center justify-center gap-1.5"
              >
                <XCircle className="w-4 h-4 text-rose-500" />
                <span>No, Refuse</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmUnpaidPrompt}
                className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-heading font-extrabold uppercase tracking-wider rounded-xl cursor-pointer transition-colors shadow-lg flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4 text-white" />
                <span>Yes, Confirm</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
