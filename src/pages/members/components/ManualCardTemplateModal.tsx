// src/pages/members/components/ManualCardTemplateModal.tsx

import React from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, CreditCard } from 'lucide-react';
import type { Member } from '../../../types/members';
import cardTemplateImg from '../../../assets/Member-Card-Template.webp';
import { escapeHtml, printHtmlInHiddenFrame } from '../../../lib/securityUtils';

interface ManualCardTemplateModalProps {
  member: Member;
  onClose: () => void;
}

export const ManualCardTemplateModal: React.FC<
  ManualCardTemplateModalProps
> = ({ member, onClose }) => {
  const handlePrint = () => {
    void printHtmlInHiddenFrame(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Manual Card Template - ${escapeHtml(member.full_name)}</title>
          <style>
            @media print {
              body { margin: 0; padding: 0; background: #000; }
              @page { size: 85.6mm 53.98mm; margin: 0; }
            }
            body {
              display: flex;
              align-items: center;
              justify-content: center;
              height: 100vh;
              margin: 0;
              background: #000000;
            }
            .card-container {
              width: 85.6mm;
              height: 53.98mm;
              border-radius: 3.5mm;
              overflow: hidden;
              background: #000000;
              display: flex;
              align-items: center;
              justify-content: center;
              box-sizing: border-box;
            }
            .card-container img {
              width: 100%;
              height: 100%;
              object-fit: contain;
              display: block;
            }
          </style>
        </head>
        <body>
          <div class="card-container">
            <img src="${escapeHtml(cardTemplateImg)}" alt="Palomar Gym Physical Card Template" />
          </div>
        </body>
      </html>
    `);
  };

  return createPortal(
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in font-body text-xs text-(--color-text)">
      <div className="bg-(--bg-card) border border-(--border-color) rounded-3xl w-full max-w-lg max-h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex justify-between items-center border-b border-(--border-color) px-6 pt-5 pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-amber-500" />
            <h3 className="font-heading text-sm font-bold tracking-wider uppercase">
              MANUAL CARD TEMPLATE
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 aspect-square p-0 flex items-center justify-center rounded-full bg-(--bg-page) border border-(--border-color) text-slate-400 hover:text-(--color-text) cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4 space-y-4">
          <p className="text-[11px] text-slate-400 leading-relaxed text-left">
            Official printable physical card background template for manually
            filled client passes.
          </p>

          {/* Template Image Preview Container - FIXED: Padding + object-contain */}
          <div className="flex flex-col items-center gap-3">
            <div className="w-full max-w-[400px] aspect-[1.586/1] rounded-2xl overflow-hidden border border-zinc-800 shadow-xl bg-black p-1.5 flex items-center justify-center">
              <img
                src={cardTemplateImg}
                alt="Physical Member Card Template"
                className="w-full h-full object-contain block"
              />
            </div>
            <span className="text-[10px] font-mono text-slate-400 uppercase tracking-widest">
              Template Reference • Unmodified Full Asset
            </span>
          </div>
        </div>

        {/* Pinned Actions */}
        <div className="flex gap-3 px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-(--border-color) shrink-0 bg-(--bg-card)">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 bg-(--bg-page) border border-(--border-color) text-slate-400 hover:text-(--color-text) rounded-xl font-heading text-[10px] tracking-wider uppercase font-bold cursor-pointer transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-heading text-[10px] tracking-wider uppercase font-bold cursor-pointer flex items-center justify-center gap-2 shadow-md transition-colors border-none"
          >
            <Printer className="w-4 h-4" />
            <span>Print Template Sheet</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
