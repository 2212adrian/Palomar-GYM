import React from 'react';
import {
  Eye,
  EyeOff,
  FileSignature,
  Lock,
  RefreshCw,
} from 'lucide-react';

interface MemberSignatureViewerProps {
  applicantSignature: string | null | undefined;
  parentSignature: string | null | undefined;
  isExpanded: boolean;
  isLoading?: boolean;
  hasLoadedOnce?: boolean;
  isLocked?: boolean;
  onToggle: () => void;
  title?: string;
  showParent?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Shared read-only signature viewer used across Member Profile,
 * Customer Details (Intake Wizard), and Online Queue preview so
 * signatures always load, label, and render identically everywhere.
 */
export const MemberSignatureViewer: React.FC<MemberSignatureViewerProps> = ({
  applicantSignature,
  parentSignature,
  isExpanded,
  isLoading = false,
  hasLoadedOnce = false,
  isLocked = false,
  onToggle,
  title = 'Digital Signatures',
  showParent = true,
  compact = false,
  className = '',
}) => {
  const hasAnySignature = Boolean(applicantSignature || parentSignature);

  return (
    <div className={`space-y-2.5 ${className}`.trim()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
            <FileSignature className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span>{title}</span>
          </span>

          {isLoading ? (
            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-full">
              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              Loading...
            </span>
          ) : hasAnySignature ? (
            <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
              On file
            </span>
          ) : hasLoadedOnce ? (
            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 bg-slate-500/10 border border-slate-500/20 px-2 py-0.5 rounded-full">
              No file attached
            </span>
          ) : null}
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={onToggle}
          className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 border rounded-xl text-[10px] sm:text-xs font-bold uppercase tracking-wider transition-colors shrink-0 ${
            isLoading
              ? 'bg-slate-500/10 text-slate-400 border-(--border-color) cursor-wait'
              : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/25 cursor-pointer active:scale-95'
          }`}
        >
          {isLoading ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Loading...</span>
            </>
          ) : isExpanded ? (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              <span>Hide Signatures</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" />
              <span>Show Signatures</span>
            </>
          )}
        </button>
      </div>

      {isExpanded && (
        <div
          className={`grid grid-cols-1 ${showParent ? 'sm:grid-cols-2' : ''} gap-3 pt-1 animate-fade-in`}
        >
          {/* Applicant Signature */}
          <div className="space-y-1 text-left">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <FileSignature className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span>Applicant Signature</span>
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 text-[8px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 shrink-0">
                  <Lock className="w-2.5 h-2.5" /> Locked
                </span>
              )}
            </div>

            {applicantSignature ? (
              <div
                className={`p-2 bg-white rounded-xl border border-slate-300 dark:border-white/20 ${compact ? 'h-16' : 'h-20 sm:h-24'} flex items-center justify-center shadow-inner`}
              >
                <img
                  src={applicantSignature}
                  alt="Applicant Signature"
                  className="max-h-full max-w-full object-contain pointer-events-none select-none"
                />
              </div>
            ) : (
              <div
                className={`p-3 bg-(--bg-card) rounded-xl border border-(--border-color) ${compact ? 'h-16' : 'h-20 sm:h-24'} flex items-center justify-center text-xs text-slate-400 italic text-center`}
              >
                {isLoading ? 'Loading signature...' : 'No e-signature attached'}
              </div>
            )}
          </div>

          {/* Parent / Guardian Signature */}
          {showParent && (
            <div className="space-y-1 text-left">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1">
                  <FileSignature className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>Parent Signature</span>
                </span>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 text-[8px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 shrink-0">
                    <Lock className="w-2.5 h-2.5" /> Locked
                  </span>
                )}
              </div>

              {parentSignature ? (
                <div
                  className={`p-2 bg-white rounded-xl border border-slate-300 dark:border-white/20 ${compact ? 'h-16' : 'h-20 sm:h-24'} flex items-center justify-center shadow-inner`}
                >
                  <img
                    src={parentSignature}
                    alt="Parent Signature"
                    className="max-h-full max-w-full object-contain pointer-events-none select-none"
                  />
                </div>
              ) : (
                <div
                  className={`p-3 bg-(--bg-card) rounded-xl border border-(--border-color) ${compact ? 'h-16' : 'h-20 sm:h-24'} flex items-center justify-center text-xs text-slate-400 italic text-center`}
                >
                  {isLoading
                    ? 'Loading signature...'
                    : 'No e-signature attached'}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
