// src/components/ui/EnvironmentNoticeBanner.tsx
import React, { useState } from 'react';
import { FlaskConical, X } from 'lucide-react';
import { getEnvironmentMeta, isDevelopmentEnv } from '../../lib/environment';

const DISMISS_KEY = 'dev_env_banner_dismissed';

export const EnvironmentNoticeBanner: React.FC = () => {
  const isDev = isDevelopmentEnv();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem(DISMISS_KEY) === 'true';
  });

  // Production stays completely clean and uncluttered
  if (!isDev || dismissed) {
    return null;
  }

  const meta = getEnvironmentMeta();

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, 'true');
    setDismissed(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-amber-500 dark:bg-amber-600 text-slate-950 dark:text-white px-3.5 sm:px-6 py-1.5 flex items-center justify-between gap-3 shrink-0 z-40 border-b border-amber-600/40 dark:border-amber-400/30 select-none text-left"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950/15 dark:bg-white/20 text-[10px] font-heading font-black uppercase tracking-wider shrink-0">
          <FlaskConical className="w-3 h-3" />
          {meta.shortLabel}
        </span>
        <span className="text-[11px] sm:text-xs font-semibold truncate leading-tight">
          Development Environment — Changes and testing here do not represent a final live release.
        </span>
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        className="w-6 h-6 rounded-full hover:bg-slate-950/15 dark:hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer shrink-0"
        aria-label="Dismiss development notice"
        title="Dismiss for this session"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export default EnvironmentNoticeBanner;
