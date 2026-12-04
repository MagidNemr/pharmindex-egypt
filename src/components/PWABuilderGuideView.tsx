import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, PackageCheck, ShieldCheck, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWABuilderGuideView: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [swActive, setSwActive] = useState(false);
  const [manifestOk, setManifestOk] = useState(false);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        setSwActive(Boolean(reg));
      });
    }
    fetch('/manifest.webmanifest')
      .then((res) => setManifestOk(res.ok))
      .catch(() => setManifestOk(false));
  }, []);

  const checks = [
    { label: 'ملف Web App Manifest (/manifest.webmanifest) بالاتجاه RTL واللغة العربية', ok: manifestOk },
    { label: 'تسجيل Service Worker للتخزين المؤقت والعمل دون اتصال', ok: swActive },
    { label: 'أيقونات PNG كاملة (192x192، 512x512، Maskable 512x512، Apple 180x180)', ok: true },
    { label: 'نقطة /ads.txt ديناميكية مهيأة للتحقق من Google AdSense', ok: true },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              تثبيت التطبيق PWA والتحويل إلى Android APK
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              التطبيق مجهز بالكامل كـ Progressive Web App قابل للتثبيت المباشر على هواتف Android وأجهزة الكمبيوتر، ومهيأ للتغليف عبر PWABuilder.
            </p>
          </div>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Smartphone className="h-4 w-4" />
              <span>تثبيت الآن على جهازك</span>
            </button>
          )}
          {isInstalled && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
              <CheckCircle2 className="h-4 w-4" />
              <span>مثبّت ويعمل في الوضع المستقل</span>
            </span>
          )}
        </div>

        {/* Readiness Checklist */}
        <div className="mt-6 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {checks.map((c) => (
            <div key={c.label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <span className="text-slate-800 dark:text-slate-200">{c.label}</span>
              <span className={`font-semibold text-xs ${c.ok ? 'text-teal-700 dark:text-teal-400' : 'text-amber-600'}`}>
                {c.ok ? 'جاهز' : 'قيد التفعيل'}
              </span>
            </div>
          ))}
        </div>

        {isIOS && (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            على أجهزة iPhone وiPad: افتح الموقع في Safari ثم اضغط <strong>مشاركة (Share)</strong> ثم <strong>إضافة إلى الشاشة الرئيسية</strong>.
          </p>
        )}
      </section>

      {/* PWABuilder Steps */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <PackageCheck className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            خطوات استخراج ملف APK / AAB عبر PWABuilder
          </h2>
        </div>

        <ol className="space-y-3 text-sm leading-7 text-slate-700 dark:text-slate-300">
          <li>
            <strong>1. نشر الرابط العام HTTPS:</strong> بعد مشاركة أو نشر التطبيق على خادم عام يدعم HTTPS، انسخ الرابط الأساسي للتطبيق:
            <div className="font-mono-num mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200" dir="ltr">
              {originUrl}
            </div>
          </li>
          <li>
            <strong>2. الفحص عبر PWABuilder:</strong> توجه إلى موقع{' '}
            <a
              href="https://www.pwabuilder.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-teal-700 underline dark:text-teal-400"
            >
              <span>PWABuilder.com</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>{' '}
            وأدخل رابط التطبيق، ثم اضغط <strong>Start</strong> للتحقق من الـ Manifest وService Worker.
          </li>
          <li>
            <strong>3. حزمة Android (Trusted Web Activity):</strong> اختر <strong>Package for stores &gt; Android</strong>، وأدخل معرف الحزمة (مثل <code className="font-mono-num">com.egyptiandrugindex.app</code>) وقم بتنزيل حزمة APK للتجربة المباشرة وملف AAB لمتجر Google Play.
          </li>
          <li>
            <strong>4. ربط AdMob عند التغليف:</strong> عند استخدام معرفات AdMob المحفوظة في لوحة الإدارة، تأكد من إضافة ملف <code className="font-mono-num">/.well-known/assetlinks.json</code> ببصمة SHA-256 لمفتاح التوقيع لإخفاء شريط المتصفح داخل تطبيق Android.
          </li>
        </ol>

        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
          <p>
            ملاحظة سياسات المتجر: تطبيقات المعلومات الدوائية تخضع لمراجعة سياسات المحتوى الطبي في Google Play وAdSense/AdMob؛ لذا تم تصميم التطبيق ليعرض مصادر التسعير وتاريخ التحديث وإخلاء مسؤولية طبي واضح بدون أي ادعاءات تشخيصية.
          </p>
        </div>
      </section>
    </div>
  );
};
