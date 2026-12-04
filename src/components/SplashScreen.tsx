import React, { useEffect, useState } from 'react';

export const SplashScreen: React.FC = () => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('edi_splash_seen') !== '1';
    } catch {
      return false;
    }
  });
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    try {
      sessionStorage.setItem('edi_splash_seen', '1');
    } catch {
      // ignore storage errors
    }
    const fadeTimer = setTimeout(() => setFading(true), 850);
    const hideTimer = setTimeout(() => setVisible(false), 1250);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      onClick={() => setVisible(false)}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-br from-emerald-950 via-teal-900 to-sky-950 px-6 text-center text-white transition-opacity duration-400 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="relative flex h-24 w-24 items-center justify-center rounded-3xl bg-white/10 p-1.5 shadow-2xl ring-2 ring-amber-400/50 backdrop-blur-md">
        <img src="/pwa-192x192.png" alt="فهرس الدواء المصري" className="h-full w-full rounded-2xl" />
      </div>

      <h1 className="font-display mt-6 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
        فهرس الدواء المصري
      </h1>
      <p className="mt-1.5 text-sm font-semibold text-amber-300">
        الدليل الصيدلاني الذكي
      </p>

      <div className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-white/15">
        <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-amber-300 via-emerald-300 to-sky-300" />
      </div>

      <p className="mt-6 text-xs text-teal-100/90">
        إعداد وتطوير: <strong className="font-bold text-amber-200">المهندس ماجد نمر</strong> · مدونة النمر للمعلوميات
      </p>
    </div>
  );
};
