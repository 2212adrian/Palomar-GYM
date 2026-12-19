// src/pages/members/components/MemberQRPrintModal.tsx
import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, QrCode } from 'lucide-react';
import { escapeHtml, printHtmlInHiddenFrame } from '../../../lib/securityUtils';
import { generateOfflineQrDataUrl } from '../../../components/ui/OfficialReceipt';

interface Member {
  id: string;
  member_id: string;
  full_name: string;
}

interface MemberQRPrintModalProps {
  selectedIds: string[];
  members: Member[];
  onClose: () => void;
}

export const MemberQRPrintModal: React.FC<MemberQRPrintModalProps> = ({
  selectedIds,
  members,
  onClose,
}) => {
  const [printCollection, setPrintCollection] = useState<
    { id: string; qty: number }[]
  >(() => {
    return selectedIds.map((id) => ({ id, qty: 1 }));
  });

  const targets = useMemo(() => {
    return members.filter((m) =>
      printCollection.some((item) => item.id === m.id)
    );
  }, [members, printCollection]);

  const updateQty = (id: string, delta: number) => {
    setPrintCollection((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, qty: Math.max(1, item.qty + delta) };
        }
        return item;
      })
    );
  };

  const executePrint = () => {
    let elementsMarkup = '';
    targets.forEach((m) => {
      const collectionItem = printCollection.find((item) => item.id === m.id);
      const qty = collectionItem ? collectionItem.qty : 1;
      const qrImageSrc = generateOfflineQrDataUrl(m.member_id, 240);
      const safeName = escapeHtml(String(m.full_name || '').toUpperCase());
      const safeMemberId = escapeHtml(m.member_id);

      for (let i = 0; i < qty; i++) {
        elementsMarkup += `
          <div class="qr-card">
            <div class="header">WOLF PALOMAR GYM</div>
            <div class="qr-container">
              <img src="${escapeHtml(qrImageSrc)}" alt="QR" />
            </div>
            <div class="member-name">${safeName}</div>
            <div class="member-id">${safeMemberId}</div>
          </div>
        `;
      }
    });

    void printHtmlInHiddenFrame(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Member QR Codes - Wolf Palomar Gym</title>
          <style>
            @media print {
              body { margin: 0; padding: 0; }
              @page { size: portrait; margin: 10mm; }
            }
            body {
              font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              gap: 15px;
              padding: 10px;
            }
            .qr-card {
              border: 1px solid #1a1a1a;
              border-radius: 12px;
              padding: 12px;
              text-align: center;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              background: #fff;
              box-shadow: 0 4px 6px rgba(0,0,0,0.05);
              page-break-inside: avoid;
            }
            .header {
              font-size: 8px;
              font-weight: 900;
              letter-spacing: 2px;
              color: #1d4ed8;
              margin-bottom: 8px;
            }
            .qr-container img {
              width: 100px;
              height: 100px;
            }
            .member-name {
              font-size: 10px;
              font-weight: bold;
              color: #1a1a1a;
              margin-top: 6px;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              width: 100%;
            }
            .member-id {
              font-family: monospace;
              font-size: 8px;
              color: #666;
              margin-top: 2px;
            }
          </style>
        </head>
        <body>
          ${elementsMarkup}
        </body>
      </html>
    `);
  };

  return createPortal(
    <div className="fixed inset-0 z-2000 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-fade-in font-body text-xs text-slate-500">
      <div className="bg-slate-50 dark:bg-[#17191c] border border-slate-200 dark:border-white/10 rounded-3xl w-full max-w-lg shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex justify-between items-center border-b border-slate-200 dark:border-white/5 px-6 pt-5 pb-3 text-slate-900 dark:text-white shrink-0">
          <h3 className="font-heading tracking-widest uppercase flex items-center gap-1.5">
            <QrCode className="w-5 h-5 text-(--color-primary-light)" />
            <span>QR BATCH PRINT MANAGER</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full bg-slate-100 dark:bg-neutral-900 border text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4 space-y-3">
          <p className="text-[11px] leading-relaxed">
            Configure printable layouts and quantities for selected access cards.
            QR sheets generate standard sizes optimized for print layouts.
          </p>

          <div className="space-y-2.5 pr-1">
            {targets.map((m) => {
              const currentItem = printCollection.find(
                (item) => item.id === m.id
              );
              const qty = currentItem ? currentItem.qty : 1;

              return (
                <div
                  key={m.id}
                  className="p-3 bg-slate-100 dark:bg-zinc-900 rounded-xl border flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <h5 className="font-bold text-slate-900 dark:text-white truncate">
                      {m.full_name}
                    </h5>
                    <span className="text-[10px] font-mono text-slate-400 mt-0.5 block">
                      {m.member_id}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 select-none">
                    <button
                      type="button"
                      onClick={() => updateQty(m.id, -1)}
                      className="w-7 h-7 aspect-square p-0 rounded-full border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer font-black shrink-0"
                      aria-label={`Decrease copies for ${m.full_name}`}
                    >
                      -
                    </button>
                    <span className="w-8 text-center font-mono font-bold text-slate-900 dark:text-white">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(m.id, 1)}
                      className="w-7 h-7 aspect-square p-0 rounded-full border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer font-black shrink-0"
                      aria-label={`Increase copies for ${m.full_name}`}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex gap-3 px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-slate-200 dark:border-white/5 shrink-0 bg-slate-50 dark:bg-[#17191c]">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 border border-slate-200 dark:border-white/10 bg-transparent text-slate-500 rounded-xl font-heading text-[10px] tracking-wider uppercase cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={executePrint}
            className="flex-1 py-3 bg-(--color-primary) hover:bg-(--color-primary-hover) text-white rounded-xl font-heading text-[10px] tracking-wider uppercase cursor-pointer font-bold flex items-center justify-center gap-1.5 shadow-md border-none transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>Generate PDF Layout</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
