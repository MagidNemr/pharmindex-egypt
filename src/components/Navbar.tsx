import React, { useEffect, useState } from 'react';
import { HelpCircle, MapPin } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export type AppRoute = 'catalog' | 'scanner' | 'advisor' | 'pwa-guide' | 'admin' | 'detail';

interface NavbarProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenUserGuide: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeRoute, onNavigate, onOpenUserGuide }) => {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  // If browser geolocation permission is already granted, silently pre-fill coordinates for 1-tap accuracy
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions || !navigator.geolocation) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => undefined,
            { timeout: 4000 }
          );
        }
      })
      .catch(() => undefined);
  }, []);

  const nearestPharmacyUrl = coords
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('صيدلية مفتوحة')}&center=${coords.lat},${coords.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('أقرب صيدلية مفتوحة مني')}`;

  const navItems: { id: AppRoute; label: string }[] = [
    { id: 'catalog', label: 'فهرس الأدوية' },
    { id: 'scanner', label: 'المسح الذكي' },
    { id: 'advisor', label: 'المستشار الدوائي' },
    { id: 'pwa-guide', label: 'تثبيت وتصدير APK' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Luxury Brand Identity */}
        <button
          type="button"
          onClick={() => onNavigate('catalog')}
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
        <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-5">
          {navItems.map((item) => {
            const isActive = activeRoute === item.id || (item.id === 'catalog' && activeRoute === 'detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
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

        {/* Zone 3: Actions including Nearest Pharmacy + Install + Admin */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenUserGuide}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-900 transition-colors hover:bg-sky-100 whitespace-nowrap shrink-0 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
            title="دليل طريقة الاستخدام والتفعيل"
          >
            <HelpCircle className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300" />
            <span>طريقة الاستخدام والتفعيل</span>
          </button>

          <a
            href={nearestPharmacyUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (!coords && navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                  (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
                  () => undefined,
                  { timeout: 3000 }
                );
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
            title="فتح أقرب الصيدليات المفتوحة على خرائط جوجل"
          >
            <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">أقرب صيدلية مني</span>
          </a>

          <PWAInstallButton onOpenInstallGuide={() => onNavigate('pwa-guide')} />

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
    </header>
  );
};
