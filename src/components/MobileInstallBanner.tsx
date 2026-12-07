import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface MobileInstallBannerProps {
  onOpenGuide: () => void;
}

export const MobileInstallBanner: React.FC<MobileInstallBannerProps> = ({ onOpenGuide }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('edi_install_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isInstalled || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem('edi_install_banner_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <>
      <div className="no-print md:hidden mb-4 rounded-2xl border border-teal-200 bg-gradient-to-l from-emerald-900 via-teal-800 to-sky-900 p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="أيقونة فهرس الدواء المصري"
              className="h-11 w-11 shrink-0 rounded-xl border border-amber-300/40 bg-white/10 p-0.5"
            />
            <div>
              <p className="font-display text-sm font-bold text-white">
                ثبّت تطبيق فهرس الدواء على هاتفك
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-teal-100">
                وصول أسرع للأسعار، قراءة الروشتات، ومنبه الجرعات بدون متصفح.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="إغلاق إشعار التثبيت"
            className="rounded-lg p-1 text-teal-200 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2">
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors hover:bg-amber-300"
            >
              <Download className="h-4 w-4" />
              <span>تثبيت التطبيق الآن</span>
            </button>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => setShowIOSModal(true)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors hover:bg-amber-300"
            >
              <Smartphone className="h-4 w-4" />
              <span>خطوات التثبيت على iPhone</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenGuide}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors hover:bg-amber-300"
            >
              <Download className="h-4 w-4" />
              <span>تثبيت على الشاشة الرئيسية / APK</span>
            </button>
          )}
        </div>
      </div>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-slate-950/60 p-3 backdrop-blur-xs">
          <div className="mx-auto w-[94vw] max-w-sm overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                تثبيت التطبيق على iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
              <li>1. اضغط على أيقونة <strong>المشاركة (Share)</strong> أسفل متصفح Safari.</li>
              <li>2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
              <li>3. اضغط <strong>إضافة</strong> ليظهر تطبيق «فهرس الدواء» بين تطبيقاتك.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="mt-5 w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white hover:bg-teal-800"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
