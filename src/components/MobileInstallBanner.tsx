import React, { useState } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { DEFAULT_BLOG_DOWNLOAD_URL, sanitizeBlogDownloadUrl } from '../utils/licensing.ts';

interface MobileInstallBannerProps {
  blogDownloadUrl: string;
}

export const MobileInstallBanner: React.FC<MobileInstallBannerProps> = ({ blogDownloadUrl }) => {
  const { isInstalled } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('edi_install_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled || dismissed) {
    return null;
  }

  const safeDownloadUrl = sanitizeBlogDownloadUrl(blogDownloadUrl || DEFAULT_BLOG_DOWNLOAD_URL);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem('edi_install_banner_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="no-print md:hidden mb-4 rounded-2xl border border-teal-200/80 bg-gradient-to-l from-[#022c22] via-[#065f46] to-[#0f766e] p-4 text-white shadow-[0_14px_34px_-12px_rgba(2,44,34,0.48)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="أيقونة فهرس الدواء المصري"
            className="h-11 w-11 shrink-0 rounded-xl border border-amber-300/40 bg-white/10 p-0.5"
          />
          <div>
            <p className="font-display text-sm font-extrabold leading-snug text-white">
              حمّل تطبيق فهرس الدواء المصري الرسمي (APK) للأندرويد
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-100/90">
              تصفح الأدوية، البدائل المتطابقة، قارئ التحاليل، والرادار الطبي في تطبيق أندرويد مستقل.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="إغلاق إشعار التحميل"
          className="rounded-lg p-1.5 text-emerald-200 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3.5">
        <a
          href={safeDownloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-3d-amber inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>الانتقال للتحميل من مدونة النمر للمعلوميات</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </a>
      </div>
    </div>
  );
};
