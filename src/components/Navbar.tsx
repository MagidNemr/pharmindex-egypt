import React, { useState } from 'react';
import {
  AlertTriangle,
  Baby,
  Camera,
  Check,
  FlaskConical,
  HelpCircle,
  Home,
  MapPin,
  Share2,
  Users,
} from 'lucide-react';
import { DEFAULT_BLOG_DOWNLOAD_URL } from '../utils/licensing.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export type AppRoute =
  | 'catalog'
  | 'scanner'
  | 'lab-reader'
  | 'radar'
  | 'advisor'
  | 'family-meds'
  | 'pwa-guide'
  | 'admin'
  | 'detail';

interface NavbarProps {
  activeRoute: AppRoute;
  advisorTab?: 'chat' | 'pediatric' | 'interactions';
  blogDownloadUrl: string;
  onNavigate: (route: AppRoute) => void;
  onGoHomeClean: () => void;
  onOpenScannerClean: () => void;
  onOpenInteractions: () => void;
  onOpenPediatric: () => void;
  onOpenUserGuide: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeRoute,
  advisorTab = 'chat',
  blogDownloadUrl,
  onNavigate,
  onGoHomeClean,
  onOpenScannerClean,
  onOpenInteractions,
  onOpenPediatric,
  onOpenUserGuide,
}) => {
  const [sharedCopied, setSharedCopied] = useState(false);

  const handleShareApp = async () => {
    const shareUrl = window.location.href;
    const shareData = {
      title: 'فهرس الدواء المصري',
      text: 'دليلك الطبي الذكي للأدوية والبدائل والنشرات الطبية',
      url: shareUrl,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch {
      // User cancelled or Web Share unavailable, fallback to clipboard
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setSharedCopied(true);
      window.setTimeout(() => setSharedCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const navItems: { id: AppRoute; label: string }[] = [
    { id: 'catalog', label: 'فهرس الأدوية' },
    { id: 'scanner', label: 'المسح الذكي' },
    { id: 'lab-reader', label: 'قارئ التحاليل' },
    { id: 'radar', label: 'أقرب خدمة طبية' },
    { id: 'advisor', label: 'المستشار الدوائي' },
    { id: 'pwa-guide', label: 'تثبيت وتصدير APK' },
  ];

  const quickBarItems: {
    id: string;
    label: string;
    active: boolean;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }[] = [
    {
      id: 'home',
      label: 'الرئيسية',
      active: activeRoute === 'catalog' || activeRoute === 'detail',
      icon: Home,
      onClick: onGoHomeClean,
    },
    {
      id: 'scanner',
      label: 'المسح والباركود',
      active: activeRoute === 'scanner',
      icon: Camera,
      onClick: onOpenScannerClean,
    },
    {
      id: 'lab-reader',
      label: 'قارئ التحاليل',
      active: activeRoute === 'lab-reader',
      icon: FlaskConical,
      onClick: () => onNavigate('lab-reader'),
    },
    {
      id: 'radar',
      label: 'الرادار الطبي 3D',
      active: activeRoute === 'radar',
      icon: MapPin,
      onClick: () => onNavigate('radar'),
    },
    {
      id: 'interactions',
      label: 'تعارض الأدوية',
      active: activeRoute === 'advisor' && advisorTab === 'interactions',
      icon: AlertTriangle,
      onClick: onOpenInteractions,
    },
    {
      id: 'pediatric',
      label: 'حاسبة الأطفال',
      active: activeRoute === 'advisor' && advisorTab === 'pediatric',
      icon: Baby,
      onClick: onOpenPediatric,
    },
    {
      id: 'family-meds',
      label: 'أدوية العيلة',
      active: activeRoute === 'family-meds',
      icon: Users,
      onClick: () => onNavigate('family-meds'),
    },
  ];

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Luxury Brand Identity */}
        <button
          type="button"
          onClick={onGoHomeClean}
          className="flex items-center gap-2.5 text-right transition-opacity hover:opacity-90 shrink-0"
        >
          <img
            src="/pwa-192x192.png"
            alt="شعار فهرس الدواء المصري"
            className="h-9 w-9 rounded-xl shadow-xs ring-1 ring-amber-400/40"
          />
          <div className="leading-tight">
            <span className="font-display block text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
              فهرس الدواء المصري
            </span>
            <span className="hidden text-[11px] font-medium text-teal-700 sm:block dark:text-teal-400">
              الدليل الصيدلاني الذكي
            </span>
          </div>
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-4 xl:gap-5">
          {navItems.map((item) => {
            const isActive = activeRoute === item.id || (item.id === 'catalog' && activeRoute === 'detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (item.id === 'catalog' ? onGoHomeClean() : onNavigate(item.id))}
                className={`relative py-1 text-xs xl:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'font-semibold text-teal-700 dark:text-teal-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute inset-x-0 -bottom-[20px] h-0.5 bg-teal-700 dark:bg-teal-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Actions including Guide + Nearest Medical Service + Install + Admin */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenUserGuide}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-900 transition-colors hover:bg-sky-100 whitespace-nowrap shrink-0 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
            title="دليل طريقة الاستخدام والتفعيل"
          >
            <HelpCircle className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300" />
            <span className="hidden sm:inline">طريقة الاستخدام والتفعيل</span>
            <span className="sm:hidden">المساعدة</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('radar')}
            className={`inline-flex lg:hidden min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
              activeRoute === 'radar'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950'
            }`}
            title="الرادار الطبي: أقرب صيدليات ومعامل ومستشفيات"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">أقرب خدمة طبية</span>
          </button>

          <button
            type="button"
            onClick={handleShareApp}
            className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:text-teal-300"
            title={sharedCopied ? 'تم نسخ رابط التطبيق' : 'مشاركة التطبيق'}
            aria-label={sharedCopied ? 'تم نسخ رابط التطبيق' : 'مشاركة التطبيق'}
          >
            {sharedCopied ? (
              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Share2 className="h-4 w-4" />
            )}
          </button>

          <PWAInstallButton downloadUrl={blogDownloadUrl || DEFAULT_BLOG_DOWNLOAD_URL} />

          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`hidden sm:inline-flex min-h-[38px] items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeRoute === 'admin'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            لوحة الإدارة
          </button>
        </div>
      </div>

      {/* Persistent Quick Navigation Bar (Always visible under top header on mobile & desktop) */}
      <nav
        aria-label="شريط التنقل السريع"
        className="border-t border-slate-200/80 bg-gradient-to-l from-teal-50/75 via-white to-emerald-50/60 dark:border-slate-800/80 dark:from-slate-900 dark:via-slate-950 dark:to-slate-900"
      >
        <div className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto scroll-smooth px-4 py-2 sm:px-6 lg:justify-center lg:px-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {quickBarItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold whitespace-nowrap transition-all duration-150 active:scale-95 ${
                  item.active
                    ? 'bg-gradient-to-l from-[#0f766e] via-[#0d9488] to-[#059669] text-white shadow-[0_6px_16px_-4px_rgba(13,148,136,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] ring-1 ring-teal-400/50'
                    : 'border border-slate-200/90 bg-white/95 text-slate-700 shadow-xs hover:border-teal-400 hover:bg-teal-50/70 hover:text-teal-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:text-teal-300'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${item.active ? 'text-white' : 'text-teal-700 dark:text-teal-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
};

