// src/pages/dashboard/components/QuickActions.tsx
import React from 'react';
import {
  QrCode,
  ShoppingBag,
  UserPlus,
  FileCheck,
  ArrowRight,
  Zap,
  Wallet,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCashSessionStore } from '../../../stores/useCashSessionStore';
import { useScannerStore } from '../../../stores/useScannerStore';

interface QuickActionsProps {
  onScanClick?: () => void;
  onNewSaleClick?: () => void;
  onAddMemberClick?: () => void;
  onNewSubscriptionClick?: () => void;
  onCashRegisterClick?: () => void;
  className?: string;
}

export const QuickActions: React.FC<QuickActionsProps> = ({
  onScanClick,
  onNewSaleClick,
  onAddMemberClick,
  onNewSubscriptionClick,
  onCashRegisterClick,
  className = '',
}) => {
  const navigate = useNavigate();
  const { isSessionOpen } = useCashSessionStore();
  const { openScanner } = useScannerStore();

  return (
    <div
      className={`hidden sm:block bg-white dark:bg-[#161920] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xs ${className}`}
    >
      <div className="flex items-center justify-between gap-3 mb-3.5">
        <div>
          <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white font-heading flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-amber-500" />
            Quick Actions
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            Access the most common operations with a single click.
          </p>
        </div>
      </div>

      {/* 5-Item Responsive Matrix */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        {/* 1. SCAN MEMBER (PRIMARY ACTION) */}
        <button
          id="btn-quick-scan-member"
          onClick={onScanClick || openScanner}
          className="group relative col-span-1 bg-(--color-primary) hover:bg-(--color-primary-hover) text-white p-3 sm:p-3.5 rounded-xl font-medium transition-all shadow-xs hover:shadow-md flex flex-col justify-between text-left active:scale-[0.97] cursor-pointer overflow-hidden border border-blue-800/40 dark:border-blue-500/40"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <QrCode className="w-4 h-4 text-white" />
            </div>
            <span className="text-[9px] bg-emerald-500 text-white font-extrabold px-1.5 py-0.5 rounded-full flex items-center gap-1 shadow-2xs">
              <span className="w-1 h-1 rounded-full bg-white animate-pulse" />
              Live
            </span>
          </div>

          <div className="mt-2.5 min-w-0">
            <div className="text-xs font-black uppercase font-heading leading-tight flex items-center justify-between gap-1.5">
              <span className="break-words">Scan Member</span>
              <ArrowRight className="w-3 h-3 opacity-70 group-hover:translate-x-1 group-hover:opacity-100 transition-all shrink-0" />
            </div>
            <p className="text-[10px] text-blue-100 opacity-90 leading-snug break-words mt-0.5">
              QR / Card Entry
            </p>
          </div>
        </button>

        {/* 2. NEW POS SALE */}
        <button
          id="btn-quick-new-sale"
          onClick={onNewSaleClick || (() => navigate('/sales'))}
          className="group col-span-1 bg-slate-50 dark:bg-[#1e232d] hover:bg-blue-50/70 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 hover:border-blue-300 dark:hover:border-blue-500/40 transition-all text-left flex flex-col justify-between active:scale-[0.97] cursor-pointer min-w-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100/80 dark:bg-blue-950/60 text-[#123c73] dark:text-blue-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>

          <div className="mt-2.5 min-w-0">
            <div className="text-xs font-black uppercase font-heading leading-tight flex items-center justify-between gap-1.5">
              <span className="break-words">POS Sale</span>
              <ArrowRight className="w-3 h-3 text-slate-400 group-hover:translate-x-1 group-hover:text-[#123c73] dark:group-hover:text-blue-400 transition-all shrink-0" />
            </div>
            <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug break-words mt-0.5">
              Retail & Drinks
            </p>
          </div>
        </button>

        {/* 3. ADD NEW MEMBER */}
        <button
          id="btn-quick-add-member"
          onClick={onAddMemberClick || (() => navigate('/members/list'))}
          className="group col-span-1 bg-slate-50 dark:bg-[#1e232d] hover:bg-emerald-50/70 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 hover:border-emerald-300 dark:hover:border-emerald-500/40 transition-all text-left flex flex-col justify-between active:scale-[0.97] cursor-pointer min-w-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <UserPlus className="w-4 h-4" />
            </div>
          </div>

          <div className="mt-2.5 min-w-0">
            <div className="text-xs font-black uppercase font-heading leading-tight flex items-center justify-between gap-1.5">
              <span className="break-words">Member List</span>
              <ArrowRight className="w-3 h-3 text-slate-400 group-hover:translate-x-1 group-hover:text-emerald-600 transition-all shrink-0" />
            </div>
            <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug break-words mt-0.5">
              Add / Manage
            </p>
          </div>
        </button>

        {/* 4. NEW SUBSCRIPTION / LOG ENTRY */}
        <button
          id="btn-quick-new-subscription"
          onClick={onNewSubscriptionClick || (() => navigate('/logbook'))}
          className="group col-span-1 bg-slate-50 dark:bg-[#1e232d] hover:bg-sky-50/70 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-sky-500/40 transition-all text-left flex flex-col justify-between active:scale-[0.97] cursor-pointer min-w-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-8 h-8 rounded-lg bg-sky-100/80 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <FileCheck className="w-4 h-4" />
            </div>
          </div>

          <div className="mt-2.5 min-w-0">
            <div className="text-xs font-black uppercase font-heading leading-tight flex items-center justify-between gap-1.5">
              <span className="break-words">Subscriptions</span>
              <ArrowRight className="w-3 h-3 text-slate-400 group-hover:translate-x-1 group-hover:text-sky-600 transition-all shrink-0" />
            </div>
            <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug break-words mt-0.5">
              Plans & Logbook
            </p>
          </div>
        </button>

        {/* 5. CASH REGISTER / DRAWER */}
        <button
          id="btn-quick-cash-register"
          onClick={onCashRegisterClick || (() => navigate('/cash'))}
          className="group col-span-2 sm:col-span-1 bg-slate-50 dark:bg-[#1e232d] hover:bg-amber-50/70 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 hover:border-amber-300 dark:hover:border-amber-500/40 transition-all text-left flex flex-col justify-between active:scale-[0.97] cursor-pointer min-w-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-100/80 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Wallet className="w-4 h-4" />
            </div>
            <span
              className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full ${
                isSessionOpen
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
              }`}
            >
              {isSessionOpen ? 'Open' : 'Closed'}
            </span>
          </div>

          <div className="mt-2.5 min-w-0">
            <div className="text-xs font-black uppercase font-heading leading-tight flex items-center justify-between gap-1.5">
              <span className="break-words">Cash Drawer</span>
              <ArrowRight className="w-3 h-3 text-slate-400 group-hover:translate-x-1 group-hover:text-amber-600 transition-all shrink-0" />
            </div>
            <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug break-words mt-0.5">
              In / Out & Balancing
            </p>
          </div>
        </button>
      </div>
    </div>
  );
};
