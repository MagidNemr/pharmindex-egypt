import React, { useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, Sparkles, Unlock } from 'lucide-react';
import { MAX_FREE_TRIALS } from '../utils/licensing.ts';

interface TrialStatusBannerProps {
  deviceId: string;
  usedTrials: number;
  remainingTrials: number;
  isActivated: boolean;
  isAdminLoggedIn: boolean;
  onOpenActivation: () => void;
  onOpenAdmin: () => void;
}

export const TrialStatusBanner: React.FC<TrialStatusBannerProps> = ({
  deviceId,
  usedTrials,
  remainingTrials,
  isActivated,
  isAdminLoggedIn,
  onOpenActivation,
  onOpenAdmin,
}) => {
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyDeviceId = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deviceId);
        setCopiedId(true);
        setTimeout(() => setCopiedId(false), 2000);
      }
    } catch {
      // Ignore clipboard failure
    }
  };

  if (isAdminLoggedIn) {
    return (
      <div className="no-print border-b border-amber-200/80 bg-gradient-to-l from-amber-50 via-emerald-50/80 to-white dark:border-amber-900/50 dark:from-amber-950/35 dark:via-emerald-950/30 dark:to-slate-950">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>وضع المدير مفعّل — استثناء كامل من قيود التجربة والوصول مفتوح بلا حدود</span>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
          >
            <span>لوحة الإدارة</span>
          </button>
        </div>
      </div>
    );
  }

  if (isActivated) {
    return (
      <div className="no-print border-b border-emerald-200/70 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/25">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] sm:px-6 lg:px-8">
          <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
            <Unlock className="h-3.5 w-3.5 shrink-0" />
            <span>النسخة الكاملة مفعّلة على هذا الجهاز بدون قيود</span>
          </div>
          <button
            type="button"
            onClick={handleCopyDeviceId}
            className="inline-flex items-center gap-1.5 font-mono-num font-semibold text-teal-800 hover:underline dark:text-teal-300"
            dir="ltr"
          >
            {copiedId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            <span>{deviceId}</span>
          </button>
        </div>
      </div>
    );
  }

  const exhausted = remainingTrials <= 0;

  return (
    <div
      className={`no-print border-b ${
        exhausted
          ? 'border-red-200 bg-red-50/90 dark:border-red-900/60 dark:bg-red-950/35'
          : remainingTrials === 1
          ? 'border-amber-200 bg-amber-50/90 dark:border-amber-900/60 dark:bg-amber-950/30'
          : 'border-teal-200/80 bg-teal-50/80 dark:border-teal-900/60 dark:bg-teal-950/30'
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 text-xs sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 font-extrabold ${
              exhausted
                ? 'text-red-800 dark:text-red-300'
                : remainingTrials === 1
                ? 'text-amber-900 dark:text-amber-200'
                : 'text-teal-900 dark:text-teal-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {exhausted ? (
              <span>انتهت محاولات التجربة المحدودة ({MAX_FREE_TRIALS} محاولات) — فعّل التطبيق للمتابعة</span>
            ) : (
              <span>
                التجربة المحدودة: متبقي <strong className="font-mono-num">{remainingTrials}</strong> من{' '}
                <strong className="font-mono-num">{MAX_FREE_TRIALS}</strong> محاولات
              </span>
            )}
          </span>

          {/* Visual 3-dot trial usage indicator */}
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: MAX_FREE_TRIALS }).map((_, idx) => {
              const isRemainingDot = idx >= usedTrials;
              return (
                <span
                  key={idx}
                  className={`h-2 w-2 rounded-full transition-colors ${
                    isRemainingDot
                      ? remainingTrials === 1
                        ? 'bg-amber-500'
                        : 'bg-emerald-600 dark:bg-emerald-400'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyDeviceId}
            title="نسخ كود تعريف الجهاز"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <span>كود الجهاز:</span>
            <span className="font-mono-num font-bold text-teal-800 dark:text-teal-300" dir="ltr">
              {deviceId}
            </span>
            {copiedId ? (
              <Check className="h-3 w-3 text-emerald-600" />
            ) : (
              <Copy className="h-3 w-3 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenActivation}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-extrabold text-white shadow-xs transition-colors ${
              exhausted ? 'bg-red-600 hover:bg-red-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            <KeyRound className="h-3 w-3" />
            <span>تفعيل التطبيق</span>
          </button>
        </div>
      </div>
    </div>
  );
};
