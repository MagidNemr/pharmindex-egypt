import React, { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Cookie,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';

export const COOKIE_CONSENT_STORAGE_KEY = 'egypt_drug_index_cookie_consent_v1';

export interface CookieConsentPreferences {
  choice: 'all' | 'essential' | 'custom';
  essential: true;
  preferences: boolean;
  analytics: boolean;
  updatedAt: string;
}

function readStoredCookieConsent(): CookieConsentPreferences | null {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
    if (
      parsed &&
      (parsed.choice === 'all' || parsed.choice === 'essential' || parsed.choice === 'custom')
    ) {
      return {
        choice: parsed.choice,
        essential: true,
        preferences: Boolean(parsed.preferences),
        analytics: Boolean(parsed.analytics),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function persistCookieConsent(prefs: CookieConsentPreferences): void {
  try {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

export const CookieConsentBanner: React.FC = () => {
  const [savedConsent, setSavedConsent] = useState<CookieConsentPreferences | null>(
    readStoredCookieConsent
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [allowPreferences, setAllowPreferences] = useState(true);
  const [allowAnalytics, setAllowAnalytics] = useState(true);

  if (savedConsent && !detailsOpen) {
    return null;
  }

  const saveAndClose = (
    choice: CookieConsentPreferences['choice'],
    preferences: boolean,
    analytics: boolean
  ) => {
    const record: CookieConsentPreferences = {
      choice,
      essential: true,
      preferences,
      analytics,
      updatedAt: new Date().toISOString(),
    };
    persistCookieConsent(record);
    setSavedConsent(record);
    setDetailsOpen(false);
  };

  return (
    <>
      {/* Glassmorphism Floating Cookie Consent Card (Shown once on first visit) */}
      {!savedConsent && (
        <aside
          role="region"
          aria-label="إشعار ملفات تعريف الارتباط والخصوصية"
          className="no-print pointer-events-none fixed bottom-[86px] left-3 right-3 z-20 mx-auto max-w-2xl md:bottom-5 md:left-6 md:right-6"
        >
          <div className="pointer-events-auto rounded-3xl border border-white/75 bg-white/88 p-4 shadow-[0_22px_54px_-14px_rgba(2,44,34,0.34),0_4px_16px_-2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-xl sm:p-5 dark:border-slate-700/80 dark:bg-slate-900/90 dark:shadow-[0_22px_54px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)]">
            <div className="flex items-start gap-3.5">
              {/* Emerald Privacy Shield / Cookie Badge */}
              <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-emerald-800 text-white shadow-[0_8px_18px_-4px_rgba(6,95,70,0.48)] ring-1 ring-emerald-300/60">
                <ShieldCheck className="h-5 w-5" />
                <span className="absolute -bottom-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-emerald-700 shadow-xs ring-1 ring-emerald-200 dark:bg-slate-900 dark:text-emerald-400 dark:ring-emerald-800">
                  <Cookie className="h-3 w-3" />
                </span>
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-1">
                  <p className="font-display text-xs font-extrabold text-emerald-800 sm:text-sm dark:text-emerald-300">
                    الخصوصية وملفات تعريف الارتباط
                  </p>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    نستخدم ملفات تعريف الارتباط والتخزين المحلي لحفظ تفضيلاتك، قائمة أدويتك، وتفعيل نسختك بأمان تام على جهازك لتحسين تجربتك داخل فهرس الدواء المصري.
                  </p>
                </div>

                {/* 3 Clear Interactive Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => saveAndClose('all', true, true)}
                    className="btn-3d-emerald inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold whitespace-nowrap sm:flex-none"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>موافق على الكل</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => saveAndClose('essential', false, false)}
                    className="btn-3d-glass inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap sm:flex-none"
                  >
                    <span>الضرورية فقط</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDetailsOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1 px-2 py-1 text-[11px] font-bold text-teal-800 underline decoration-teal-400/70 underline-offset-4 transition-colors hover:text-teal-600 dark:text-teal-300 dark:hover:text-teal-200"
                  >
                    <SlidersHorizontal className="h-3 w-3 shrink-0" />
                    <span>تخصيص / تفاصيل الخصوصية</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Privacy Customization & Details Modal */}
      {detailsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-details-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-slate-950/75 p-3 backdrop-blur-sm"
        >
          <div className="mx-auto flex max-h-[90vh] w-[94vw] max-w-lg flex-col overflow-hidden overflow-x-hidden rounded-3xl border border-teal-200/80 bg-white text-right shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 bg-gradient-to-l from-[#022c22] via-[#065f46] to-[#0f766e] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
                  <ShieldCheck className="h-5 w-5 text-emerald-200" />
                </span>
                <div>
                  <h2 id="cookie-details-title" className="font-display text-sm font-extrabold sm:text-base">
                    تخصيص وتفاصيل ملفات تعريف الارتباط
                  </h2>
                  <p className="text-[11px] text-emerald-100/90">
                    إدارة خصوصيتك وبيانات التخزين المحلي على جهازك
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                aria-label="إغلاق تفاصيل الخصوصية"
                className="rounded-xl bg-white/15 p-2 text-white transition-colors hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Categories Explanation */}
            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              {/* 1. Essential */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-emerald-900 dark:text-emerald-200">
                    <Lock className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>1. الضرورية للتشغيل (مفعّلة دائماً)</span>
                  </div>
                  <span className="rounded-lg bg-emerald-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    مطلوبة
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  تُستخدم لحفظ كود تعريف جهازك (Device ID)، حالة تفعيل النسخة، وسلامة جلسات العمل الأساسية دون إرسال أي بيانات شخصية.
                </p>
              </div>

              {/* 2. Preferences */}
              <label className="block cursor-pointer rounded-2xl border border-slate-200 bg-slate-50/80 p-4 transition-colors hover:border-teal-300 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-white">
                    <Cookie className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                    <span>2. حفظ التفضيلات وقائمة «أدويتي»</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowPreferences}
                    onChange={(e) => setAllowPreferences(e.target.checked)}
                    className="h-4 w-4 accent-teal-700"
                  />
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  تحفظ قائمة أدويتك المفضلة، منبه مواعيد الجرعات، الوضع الليلي، وذاكرة التخزين المؤقت للنشرات الطبية لفتحها أسرع.
                </p>
              </label>

              {/* 3. Analytics */}
              <label className="block cursor-pointer rounded-2xl border border-slate-200 bg-slate-50/80 p-4 transition-colors hover:border-teal-300 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-white">
                    <BarChart3 className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" />
                    <span>3. التحليلات وتحسين التجربة</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowAnalytics}
                    onChange={(e) => setAllowAnalytics(e.target.checked)}
                    className="h-4 w-4 accent-teal-700"
                  />
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  تساعد في تحسين دقة نتائج البحث عن الأدوية والبدائل وتطوير جودة الخدمات الطبية داخل التطبيق دون تتبع هويتك الشخصية.
                </p>
              </label>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => saveAndClose('essential', false, false)}
                className="btn-3d-glass inline-flex min-h-[40px] items-center justify-center rounded-xl px-3.5 py-2 text-xs font-bold"
              >
                الضرورية فقط
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => saveAndClose('custom', allowPreferences, allowAnalytics)}
                  className="btn-3d-royal inline-flex min-h-[40px] items-center justify-center rounded-xl px-4 py-2 text-xs font-extrabold"
                >
                  حفظ اختياراتي
                </button>
                <button
                  type="button"
                  onClick={() => saveAndClose('all', true, true)}
                  className="btn-3d-emerald inline-flex min-h-[40px] items-center justify-center rounded-xl px-4 py-2 text-xs font-extrabold"
                >
                  موافق على الكل
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
