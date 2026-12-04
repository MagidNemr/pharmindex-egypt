import React, { useEffect, useRef } from 'react';

interface AdSlotProps {
  enabled: boolean;
  clientId: string;
  slotId: string;
  label?: string;
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

export const AdSlot: React.FC<AdSlotProps> = ({ enabled, clientId, slotId, label = 'مساحة إعلانية' }) => {
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !clientId || !slotId || !clientId.startsWith('ca-pub-')) return;

    const scriptId = 'adsense-runtime-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
      document.head.appendChild(script);
    }

    if (!pushedRef.current) {
      try {
        window.adsbygoogle = window.adsbygoogle || [];
        window.adsbygoogle.push({});
        pushedRef.current = true;
      } catch {
        // Ignore AdSense initialization error in ad-blocked previews
      }
    }
  }, [enabled, clientId, slotId]);

  if (!enabled || !clientId || !slotId) {
    return null;
  }

  return (
    <aside
      aria-label={label}
      className="no-print my-6 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-center dark:border-slate-800 dark:bg-slate-900/60"
    >
      <p className="mb-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">إعلان</p>
      <ins
        className="adsbygoogle block min-h-[90px] w-full overflow-hidden"
        style={{ display: 'block' }}
        data-ad-client={clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
};
