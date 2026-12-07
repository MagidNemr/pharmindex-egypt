import React from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { sanitizeBlogDownloadUrl } from '../utils/licensing.ts';

interface PWAInstallButtonProps {
  downloadUrl: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ downloadUrl }) => {
  const safeDownloadUrl = sanitizeBlogDownloadUrl(downloadUrl);

  return (
    <a
      href={safeDownloadUrl}
      target="_blank"
      rel="noopener noreferrer"
      title="تحميل تطبيق فهرس الدواء المصري (APK) من مدونة النمر للمعلوميات"
      className="btn-3d-emerald inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0"
    >
      <Download className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden sm:inline">تحميل التطبيق APK</span>
      <span className="sm:hidden">تحميل APK</span>
      <ExternalLink className="hidden xl:inline h-3 w-3 shrink-0 opacity-85" />
    </a>
  );
};
