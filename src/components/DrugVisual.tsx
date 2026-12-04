import React, { useState } from 'react';
import { X, ZoomIn } from 'lucide-react';

export type DosageVisualCategory =
  | 'tablets'
  | 'capsules'
  | 'syrup'
  | 'injection'
  | 'topical'
  | 'drops_spray';

const GENERIC_PLACEHOLDER_PATTERNS = [
  'form_tablets_blister_1796333140165.jpg',
  'form_capsules_vials_1796333141015.jpg',
  'form_syrup_bottle_1796333141024.jpg',
  'hero_pharmacy_desk',
];

/**
 * Returns true only when the drug has a real, custom package image URL
 * (uploaded from Admin or linked from a real product image source) rather
 * than empty text or a repeated generic fallback asset.
 */
export function isCustomDrugImageUrl(imageUrl?: string | null): boolean {
  const clean = (imageUrl || '').trim();
  if (!clean) return false;
  return !GENERIC_PLACEHOLDER_PATTERNS.some((p) => clean.includes(p));
}

export function classifyDosageForm(dosageForm?: string | null): DosageVisualCategory {
  const f = (dosageForm || '').toLowerCase();

  // Capsules
  if (/كبسول|capsule|كبسولات|جلاتين|softgel/.test(f)) {
    return 'capsules';
  }

  // Drops & Sprays
  if (/قطر|بخاخ|سبراي|رذاذ|استنشاق|نقط|drop|spray|inhaler|nasal|ophthalmic|optic|ear|eye/.test(f)) {
    return 'drops_spray';
  }

  // Injections, Vials & Ampoules
  if (/حقن|أمبول|امبول|فيال|وريد|عضل|إبرة|ampoule|amp|vial|inject|infusion|syringe/.test(f)) {
    return 'injection';
  }

  // Creams, Ointments, Gels & Topicals
  if (/كريم|مرهم|جل|لوسيون|دهان|لبوس|تحاميل|غسول|لصق|cream|ointment|gel|lotion|topical|supp|patch/.test(f)) {
    return 'topical';
  }

  // Syrups, Suspensions, Oral Liquids & Sachets
  if (/شراب|معلق|فوار|سائل|أكياس|كيس|محلول فم|syrup|susp|elixir|oral solution|sachet|powder/.test(f)) {
    return 'syrup';
  }

  // Tablets (default)
  return 'tablets';
}

const CATEGORY_META: Record<
  DosageVisualCategory,
  { labelAr: string; wrapperBg: string; accentBadge: string }
> = {
  tablets: {
    labelAr: 'أقراص طبية',
    wrapperBg:
      'bg-gradient-to-br from-blue-50 via-sky-50/70 to-indigo-50/80 dark:from-blue-950/60 dark:via-slate-900 dark:to-indigo-950/50',
    accentBadge: 'bg-blue-600/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  },
  capsules: {
    labelAr: 'كبسولات',
    wrapperBg:
      'bg-gradient-to-br from-orange-50 via-amber-50/70 to-white dark:from-orange-950/60 dark:via-slate-900 dark:to-amber-950/40',
    accentBadge: 'bg-orange-600/10 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300',
  },
  syrup: {
    labelAr: 'شراب ومعلق',
    wrapperBg:
      'bg-gradient-to-br from-emerald-50 via-green-50/80 to-teal-50/60 dark:from-emerald-950/60 dark:via-slate-900 dark:to-green-950/40',
    accentBadge: 'bg-emerald-600/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  },
  injection: {
    labelAr: 'حقن وأمبولات',
    wrapperBg:
      'bg-gradient-to-br from-purple-50 via-violet-50/80 to-fuchsia-50/60 dark:from-purple-950/60 dark:via-slate-900 dark:to-violet-950/40',
    accentBadge: 'bg-purple-600/10 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300',
  },
  topical: {
    labelAr: 'كريم ومرهم',
    wrapperBg:
      'bg-gradient-to-br from-teal-50 via-cyan-50/80 to-emerald-50/50 dark:from-teal-950/60 dark:via-slate-900 dark:to-cyan-950/40',
    accentBadge: 'bg-teal-600/10 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300',
  },
  drops_spray: {
    labelAr: 'قطرات وبخاخات',
    wrapperBg:
      'bg-gradient-to-br from-sky-50 via-cyan-50/80 to-blue-50/60 dark:from-sky-950/60 dark:via-slate-900 dark:to-cyan-950/40',
    accentBadge: 'bg-sky-600/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  },
};

const DosageArtworkSvg: React.FC<{ category: DosageVisualCategory; className?: string }> = ({
  category,
  className = 'h-full w-full',
}) => {
  switch (category) {
    case 'tablets':
      // Medical Blue Blister Pack + Scored Tablets
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="blisterBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#dbeafe" />
              <stop offset="100%" stopColor="#bfdbfe" />
            </linearGradient>
            <linearGradient id="pillBlue" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>
          {/* Decorative medical rings */}
          <circle cx="195" cy="30" r="24" fill="#60a5fa" opacity="0.16" />
          <circle cx="42" cy="122" r="20" fill="#2563eb" opacity="0.12" />
          {/* Tilted Blister Card */}
          <g transform="translate(46, 22) rotate(-6 74 52)">
            <rect x="4" y="6" width="144" height="96" rx="14" fill="#1e3a8a" opacity="0.14" />
            <rect
              x="0"
              y="0"
              width="144"
              height="96"
              rx="14"
              fill="url(#blisterBg)"
              stroke="#60a5fa"
              strokeWidth="2.5"
            />
            <rect x="7" y="7" width="130" height="82" rx="10" fill="none" stroke="#ffffff" strokeWidth="1.5" opacity="0.8" />
            {/* 6 Tablets in 2x3 grid */}
            {[28, 72, 116].map((cx) =>
              [30, 66].map((cy) => (
                <g key={`${cx}-${cy}`}>
                  <circle cx={cx} cy={cy + 2} r="13" fill="#1e40af" opacity="0.18" />
                  <circle cx={cx} cy={cy} r="12.5" fill="url(#pillBlue)" stroke="#eff6ff" strokeWidth="2" />
                  <line x1={cx - 8} y1={cy} x2={cx + 8} y2={cy} stroke="#dbeafe" strokeWidth="1.8" strokeLinecap="round" />
                  <circle cx={cx - 4} cy={cy - 4} r="2.2" fill="#ffffff" opacity="0.45" />
                </g>
              ))
            )}
          </g>
          {/* Loose foreground scored tablet */}
          <g transform="translate(168, 96)">
            <ellipse cx="18" cy="24" rx="17" ry="6" fill="#1e3a8a" opacity="0.15" />
            <circle cx="18" cy="14" r="14" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
            <line x1="9" y1="14" x2="27" y2="14" stroke="#bfdbfe" strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
      );

    case 'capsules':
      // Orange & White Dual-Tone Capsules
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="capOrange" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fb923c" />
              <stop offset="100%" stopColor="#ea580c" />
            </linearGradient>
            <linearGradient id="capWhite" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#fed7aa" />
            </linearGradient>
          </defs>
          <circle cx="52" cy="36" r="24" fill="#fb923c" opacity="0.16" />
          <circle cx="192" cy="112" r="22" fill="#f97316" opacity="0.14" />
          {/* Main Large Capsule */}
          <g transform="translate(52, 46) rotate(-22 50 22)">
            <rect x="6" y="10" width="96" height="40" rx="20" fill="#9a3412" opacity="0.16" />
            <clipPath id="mainCapClip">
              <rect x="0" y="0" width="96" height="40" rx="20" />
            </clipPath>
            <g clipPath="url(#mainCapClip)">
              <rect x="0" y="0" width="48" height="40" fill="url(#capOrange)" />
              <rect x="48" y="0" width="48" height="40" fill="url(#capWhite)" />
              <rect x="46" y="0" width="3" height="40" fill="#ea580c" opacity="0.28" />
            </g>
            <rect x="0" y="0" width="96" height="40" rx="20" fill="none" stroke="#ea580c" strokeWidth="2" />
            <rect x="14" y="7" width="66" height="6" rx="3" fill="#ffffff" opacity="0.5" />
          </g>
          {/* Second Tilted Capsule */}
          <g transform="translate(114, 72) rotate(18 42 17)">
            <rect x="4" y="8" width="80" height="32" rx="16" fill="#9a3412" opacity="0.14" />
            <clipPath id="secCapClip">
              <rect x="0" y="0" width="80" height="32" rx="16" />
            </clipPath>
            <g clipPath="url(#secCapClip)">
              <rect x="0" y="0" width="40" height="32" fill="url(#capWhite)" />
              <rect x="40" y="0" width="40" height="32" fill="url(#capOrange)" />
            </g>
            <rect x="0" y="0" width="80" height="32" rx="16" fill="none" stroke="#ea580c" strokeWidth="2" />
            <rect x="12" y="5" width="54" height="4.5" rx="2" fill="#ffffff" opacity="0.45" />
          </g>
        </svg>
      );

    case 'syrup':
      // Green Medical Syrup Bottle + Dosing Spoon
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="syrupGlass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>
            <linearGradient id="capGreen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ecfdf5" />
              <stop offset="100%" stopColor="#a7f3d0" />
            </linearGradient>
          </defs>
          <circle cx="185" cy="40" r="24" fill="#10b981" opacity="0.14" />
          <ellipse cx="120" cy="132" rx="68" ry="8" fill="#064e3b" opacity="0.14" />
          {/* Syrup Bottle */}
          <g transform="translate(66, 16)">
            {/* Cap */}
            <rect x="18" y="0" width="32" height="16" rx="4" fill="url(#capGreen)" stroke="#059669" strokeWidth="2" />
            <line x1="25" y1="4" x2="25" y2="12" stroke="#059669" strokeWidth="1.5" />
            <line x1="34" y1="4" x2="34" y2="12" stroke="#059669" strokeWidth="1.5" />
            <line x1="43" y1="4" x2="43" y2="12" stroke="#059669" strokeWidth="1.5" />
            {/* Neck & Shoulder */}
            <path
              d="M21 16 L47 16 L51 28 Q64 34 64 48 L64 106 Q64 114 54 114 L14 114 Q4 114 4 106 L4 48 Q4 34 17 28 Z"
              fill="url(#syrupGlass)"
              stroke="#065f46"
              strokeWidth="2.2"
            />
            {/* Label */}
            <rect x="12" y="48" width="44" height="46" rx="6" fill="#ffffff" />
            {/* Medical Plus on Label */}
            <rect x="31" y="55" width="6" height="18" rx="2" fill="#10b981" />
            <rect x="25" y="61" width="18" height="6" rx="2" fill="#10b981" />
            <line x1="20" y1="80" x2="48" y2="80" stroke="#a7f3d0" strokeWidth="3" strokeLinecap="round" />
            <line x1="24" y1="87" x2="44" y2="87" stroke="#d1fae5" strokeWidth="3" strokeLinecap="round" />
            {/* Bottle shine */}
            <rect x="10" y="38" width="4" height="64" rx="2" fill="#ffffff" opacity="0.32" />
          </g>
          {/* Measuring Spoon */}
          <g transform="translate(142, 74) rotate(-14)">
            <rect x="22" y="20" width="46" height="8" rx="4" fill="#d1fae5" stroke="#059669" strokeWidth="2" />
            <ellipse cx="16" cy="24" rx="16" ry="11" fill="#ecfdf5" stroke="#059669" strokeWidth="2" />
            <ellipse cx="16" cy="25" rx="10" ry="6" fill="#10b981" opacity="0.7" />
          </g>
        </svg>
      );

    case 'injection':
      // Violet Vial & Glass Ampoule
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vialPurple" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#6b21a8" />
            </linearGradient>
          </defs>
          <circle cx="54" cy="40" r="24" fill="#a855f7" opacity="0.15" />
          <ellipse cx="122" cy="130" rx="66" ry="8" fill="#581c87" opacity="0.14" />
          {/* Vial */}
          <g transform="translate(68, 22)">
            {/* Flip-off Purple Cap */}
            <rect x="14" y="0" width="32" height="10" rx="3" fill="#7e22ce" />
            <rect x="17" y="10" width="26" height="7" rx="2" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
            {/* Glass Body */}
            <path
              d="M19 17 L41 17 L43 27 Q56 32 56 44 L56 98 Q56 106 48 106 L12 106 Q4 106 4 98 L4 44 Q4 32 17 27 Z"
              fill="#f3e8ff"
              stroke="#7e22ce"
              strokeWidth="2.2"
            />
            {/* Liquid inside */}
            <path d="M6 68 L54 68 L54 97 Q54 104 47 104 L13 104 Q6 104 6 97 Z" fill="url(#vialPurple)" opacity="0.82" />
            {/* White Label */}
            <rect x="9" y="42" width="42" height="36" rx="5" fill="#ffffff" stroke="#d8b4fe" strokeWidth="1.2" />
            <line x1="16" y1="53" x2="44" y2="53" stroke="#9333ea" strokeWidth="3.5" strokeLinecap="round" />
            <line x1="16" y1="63" x2="36" y2="63" stroke="#d8b4fe" strokeWidth="3" strokeLinecap="round" />
          </g>
          {/* Glass Ampoule */}
          <g transform="translate(148, 30) rotate(10)">
            <path
              d="M14 0 Q19 0 19 8 L18 28 L26 40 Q28 45 28 52 L28 90 Q28 96 20 96 L8 96 Q0 96 0 90 L0 52 Q0 45 2 40 L10 28 L9 8 Q9 0 14 0 Z"
              fill="#faf5ff"
              stroke="#7e22ce"
              strokeWidth="2"
            />
            <rect x="9" y="25" width="10" height="3" fill="#a855f7" />
            <path d="M2 58 L26 58 L26 89 Q26 94 20 94 L8 94 Q2 94 2 89 Z" fill="#9333ea" opacity="0.72" />
          </g>
        </svg>
      );

    case 'topical':
      // Turquoise Cream / Ointment Tube
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="tubeTeal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#2dd4bf" />
              <stop offset="100%" stopColor="#0f766e" />
            </linearGradient>
          </defs>
          <circle cx="186" cy="36" r="24" fill="#14b8a6" opacity="0.15" />
          <ellipse cx="122" cy="128" rx="64" ry="8" fill="#134e4a" opacity="0.14" />
          {/* Tilted Ointment Tube */}
          <g transform="translate(52, 42) rotate(-26 68 34)">
            {/* Crimped Base */}
            <rect x="0" y="10" width="12" height="44" rx="2" fill="#0f766e" />
            <line x1="5" y1="14" x2="5" y2="50" stroke="#99f6e4" strokeWidth="1.5" strokeDasharray="3 3" />
            {/* Main Tube Body */}
            <path d="M12 10 L104 16 L104 48 L12 54 Z" fill="url(#tubeTeal)" stroke="#0f766e" strokeWidth="2" />
            {/* White Label Band */}
            <path d="M28 14 L84 18 L84 46 L28 50 Z" fill="#ffffff" />
            <line x1="38" y1="27" x2="72" y2="29" stroke="#0d9488" strokeWidth="4" strokeLinecap="round" />
            <line x1="38" y1="36" x2="62" y2="37" stroke="#99f6e4" strokeWidth="3" strokeLinecap="round" />
            {/* Neck & Cap */}
            <rect x="104" y="23" width="10" height="18" fill="#ccfbf1" stroke="#0f766e" strokeWidth="1.8" />
            <rect x="114" y="20" width="18" height="24" rx="4" fill="#f0fdfa" stroke="#0f766e" strokeWidth="2" />
          </g>
          {/* Smooth Cream Swirl Drop */}
          <path
            d="M168 112 C156 112 152 102 158 96 C163 91 174 88 176 78 C184 88 188 100 182 108 C179 111 174 112 168 112 Z"
            fill="#ffffff"
            stroke="#14b8a6"
            strokeWidth="2"
          />
        </svg>
      );

    case 'drops_spray':
      // Sky Blue Dropper Bottle & Mist Drops
      return (
        <svg viewBox="0 0 240 150" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="skyBottle" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#0284c7" />
            </linearGradient>
          </defs>
          <circle cx="56" cy="40" r="22" fill="#38bdf8" opacity="0.16" />
          <ellipse cx="120" cy="132" rx="64" ry="8" fill="#0c4a6e" opacity="0.14" />
          {/* Dropper Bottle */}
          <g transform="translate(82, 18)">
            {/* Narrow Dropper Tip */}
            <path d="M26 0 L34 0 L38 22 L22 22 Z" fill="#ffffff" stroke="#0284c7" strokeWidth="2" />
            <rect x="18" y="22" width="24" height="12" rx="3" fill="#0369a1" />
            {/* Bottle Body */}
            <path
              d="M15 34 L45 34 L54 46 L54 102 Q54 110 46 110 L14 110 Q6 110 6 102 L6 46 Z"
              fill="url(#skyBottle)"
              stroke="#0369a1"
              strokeWidth="2.2"
            />
            <rect x="12" y="54" width="36" height="40" rx="6" fill="#ffffff" />
            {/* Droplet Icon Inside Label */}
            <path d="M30 62 C30 62 23 71 23 76 A7 7 0 0 0 37 76 C37 71 30 62 30 62 Z" fill="#0ea5e9" />
            <line x1="20" y1="88" x2="40" y2="88" stroke="#bae6fd" strokeWidth="3" strokeLinecap="round" />
          </g>
          {/* Floating Liquid Droplet */}
          <path
            d="M164 42 C164 42 152 58 152 66 A12 12 0 0 0 176 66 C176 58 164 42 164 42 Z"
            fill="#0ea5e9"
            stroke="#ffffff"
            strokeWidth="2"
          />
          <circle cx="160" cy="64" r="2.5" fill="#ffffff" opacity="0.65" />
        </svg>
      );
  }
};

interface DrugVisualProps {
  imageUrl?: string | null;
  dosageForm?: string | null;
  alt: string;
  size?: 'card' | 'detail' | 'thumb';
  enableZoom?: boolean;
  drugPriceEgp?: number | null;
}

export const DrugVisual: React.FC<DrugVisualProps> = ({
  imageUrl,
  dosageForm,
  alt,
  size = 'card',
  enableZoom = false,
  drugPriceEgp,
}) => {
  const [imgError, setImgError] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  const hasCustomImage = isCustomDrugImageUrl(imageUrl) && !imgError;
  const category = classifyDosageForm(dosageForm);
  const meta = CATEGORY_META[category];

  if (size === 'thumb') {
    return (
      <div
        className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 ${
          hasCustomImage ? 'bg-white dark:bg-slate-900' : meta.wrapperBg
        }`}
      >
        {hasCustomImage ? (
          <img
            src={imageUrl!}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <DosageArtworkSvg category={category} className="h-9 w-9" />
        )}
      </div>
    );
  }

  return (
    <>
      <div
        className={`relative h-full w-full overflow-hidden ${
          hasCustomImage ? 'bg-white dark:bg-slate-900' : meta.wrapperBg
        }`}
      >
        {hasCustomImage ? (
          <>
            <img
              src={imageUrl!}
              alt={alt}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              onClick={
                enableZoom
                  ? (e) => {
                      e.stopPropagation();
                      setZoomOpen(true);
                    }
                  : undefined
              }
              className={`h-full w-full ${
                size === 'detail' ? 'object-contain p-3' : 'object-cover transition-transform duration-300 group-hover:scale-[1.04]'
              } ${enableZoom ? 'cursor-zoom-in' : ''}`}
            />
            {enableZoom && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomOpen(true);
                }}
                aria-label="تكبير صورة علبة الدواء"
                className="no-print absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-xl bg-slate-900/75 px-3 py-1.5 text-[11px] font-bold text-white shadow-md backdrop-blur-xs transition-colors hover:bg-slate-900"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>تكبير الصورة</span>
              </button>
            )}
          </>
        ) : (
          <div className="relative flex h-full w-full flex-col items-center justify-center p-3">
            <DosageArtworkSvg
              category={category}
              className={size === 'detail' ? 'max-h-56 w-auto' : 'h-[82%] w-[82%] transition-transform duration-300 group-hover:scale-[1.06]'}
            />
            {size === 'detail' && (
              <span className={`mt-2 rounded-lg px-3 py-1 text-[11px] font-bold ${meta.accentBadge}`}>
                تصنيف بصري: {meta.labelAr}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Real Package Image Lightbox Modal */}
      {zoomOpen && hasCustomImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`تكبير صورة ${alt}`}
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-700 bg-white shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div>
                <p className="font-display text-sm font-extrabold text-slate-900 dark:text-white">{alt}</p>
                {drugPriceEgp !== undefined && drugPriceEgp !== null && (
                  <p className="font-mono-num text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    السعر الرسمي: {drugPriceEgp.toFixed(2)} ج.م
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                aria-label="إغلاق التكبير"
                className="rounded-xl bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
              <img
                src={imageUrl!}
                alt={alt}
                referrerPolicy="no-referrer"
                className="max-h-[68vh] w-auto rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
