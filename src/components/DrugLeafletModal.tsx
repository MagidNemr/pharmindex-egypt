import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  Ban,
  BookOpen,
  Check,
  Copy,
  FileDown,
  FlaskConical,
  Layers,
  Loader2,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import type { Drug, DrugLeafletData, HybridDrugRecord } from '../types.ts';
import {
  fetchAndCacheDrugLeaflet,
  getCachedLeaflet,
  isCompletePackageInsert,
} from '../utils/leafletCache.ts';
import { downloadDrugLeafletPdf } from '../utils/leafletPdf.ts';
import { buildLeafletShareText, buildWhatsAppLeafletShareUrl } from '../utils/shareDrug.ts';
import { GeminiErrorAlert } from './GeminiErrorAlert.tsx';

export interface LeafletTargetDrug {
  id?: number | string;
  trade_name_ar: string;
  trade_name_en: string;
  scientific_name?: string;
  active_ingredient: string;
  strength?: string;
  dosage_form?: string;
  manufacturer?: string;
  therapeutic_class?: string;
  price_egp?: number | null;
  indications?: string;
  dosage_administration?: string;
  warnings?: string;
  contraindications?: string;
  side_effects?: string;
  drug_interactions?: string;
}

interface DrugLeafletModalProps {
  drug: LeafletTargetDrug | null;
  isOpen: boolean;
  autoPrint?: boolean;
  onClose: () => void;
}

export function toLeafletTarget(record: Drug | HybridDrugRecord): LeafletTargetDrug {
  return {
    id: record.id,
    trade_name_ar: record.trade_name_ar,
    trade_name_en: record.trade_name_en,
    scientific_name: record.scientific_name,
    active_ingredient: record.active_ingredient,
    strength: record.strength,
    dosage_form: record.dosage_form,
    manufacturer: record.manufacturer,
    therapeutic_class: record.therapeutic_class,
    price_egp: record.price_egp,
    indications: record.indications,
    dosage_administration: record.dosage_administration,
    warnings: record.warnings,
    contraindications: record.contraindications,
    side_effects: record.side_effects,
    drug_interactions: record.drug_interactions,
  };
}

export const DrugLeafletModal: React.FC<DrugLeafletModalProps> = ({
  drug,
  isOpen,
  autoPrint = false,
  onClose,
}) => {
  const [generatedLeaflet, setGeneratedLeaflet] = useState<DrugLeafletData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const autoPrintedForOpenRef = useRef(false);

  const drugIdentity = drug
    ? `${drug.id ?? ''}:${drug.trade_name_en}:${drug.trade_name_ar}:${drug.active_ingredient}`
    : '';

  useEffect(() => {
    if (!isOpen || !drug) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, drug, onClose]);

  useEffect(() => {
    if (!isOpen || !drug) {
      return;
    }

    let cancelled = false;
    autoPrintedForOpenRef.current = false;
    setError(null);
    setCopied(false);
    setPdfFeedback(null);

    const cached = getCachedLeaflet({
      trade_name_en: drug.trade_name_en,
      trade_name_ar: drug.trade_name_ar,
      active_ingredient: drug.active_ingredient,
    });

    if (cached) {
      setGeneratedLeaflet(cached);
      setFromCache(true);
    } else {
      setGeneratedLeaflet(null);
      setFromCache(false);
    }

    if (isCompletePackageInsert(cached)) {
      setLoading(false);
      return;
    }

    setLoading(true);
    fetchAndCacheDrugLeaflet(
      {
        id: typeof drug.id === 'number' ? drug.id : -1,
        trade_name_ar: drug.trade_name_ar,
        trade_name_en: drug.trade_name_en,
        active_ingredient: drug.active_ingredient,
        strength: drug.strength || '',
        dosage_form: drug.dosage_form || '',
        manufacturer: drug.manufacturer || '',
        therapeutic_class: drug.therapeutic_class || '',
      },
      { requireFullInsert: true }
    )
      .then((fetched) => {
        if (cancelled) return;
        setGeneratedLeaflet(fetched);
        setFromCache(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'تعذر توليد النشرة الطبية الداخلية الكاملة حالياً.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, drugIdentity]);

  const handleRetry = () => {
    if (!drug || loading) return;
    setError(null);
    setLoading(true);
    fetchAndCacheDrugLeaflet(
      {
        id: typeof drug.id === 'number' ? drug.id : -1,
        trade_name_ar: drug.trade_name_ar,
        trade_name_en: drug.trade_name_en,
        active_ingredient: drug.active_ingredient,
        strength: drug.strength || '',
        dosage_form: drug.dosage_form || '',
        manufacturer: drug.manufacturer || '',
        therapeutic_class: drug.therapeutic_class || '',
      },
      { requireFullInsert: true }
    )
      .then((fetched) => {
        setGeneratedLeaflet(fetched);
        setFromCache(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'تعذر توليد النشرة الطبية الداخلية الكاملة حالياً.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const merged = useMemo(() => {
    if (!drug) return null;
    const activeIngredient =
      drug.active_ingredient?.trim() ||
      generatedLeaflet?.active_ingredient?.trim() ||
      drug.scientific_name?.trim() ||
      generatedLeaflet?.scientific_name?.trim() ||
      '';
    const strength = drug.strength?.trim() || generatedLeaflet?.strength?.trim() || '';
    const manufacturer = drug.manufacturer?.trim() || generatedLeaflet?.manufacturer?.trim() || '';
    const composition =
      generatedLeaflet?.composition?.trim() ||
      [
        activeIngredient ? `المادة الفعالة: ${activeIngredient}` : '',
        strength ? `التركيز: ${strength}` : '',
        drug.dosage_form ? `الشكل الصيدلاني: ${drug.dosage_form}` : '',
      ]
        .filter(Boolean)
        .join('\n');

    return {
      activeIngredient,
      strength,
      manufacturer,
      composition,
      pharmacological_properties: generatedLeaflet?.pharmacological_properties?.trim() || '',
      indications: generatedLeaflet?.indications?.trim() || drug.indications?.trim() || '',
      dosage_administration:
        generatedLeaflet?.dosage_administration?.trim() || drug.dosage_administration?.trim() || '',
      dosage_adults: generatedLeaflet?.dosage_adults?.trim() || '',
      dosage_children: generatedLeaflet?.dosage_children?.trim() || '',
      warnings: generatedLeaflet?.warnings?.trim() || drug.warnings?.trim() || '',
      contraindications:
        generatedLeaflet?.contraindications?.trim() || drug.contraindications?.trim() || '',
      side_effects: generatedLeaflet?.side_effects?.trim() || drug.side_effects?.trim() || '',
      drug_interactions:
        generatedLeaflet?.drug_interactions?.trim() || drug.drug_interactions?.trim() || '',
      storage_conditions: generatedLeaflet?.storage_conditions?.trim() || '',
    };
  }, [drug, generatedLeaflet]);

  const handlePrint = useCallback(() => {
    document.body.classList.add('printing-leaflet-modal');
    const cleanup = () => {
      document.body.classList.remove('printing-leaflet-modal');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1200);
  }, []);

  const handleDownloadPdf = useCallback(async () => {
    if (!drug || downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfFeedback(null);
    setError(null);
    try {
      const savedName = await downloadDrugLeafletPdf(drug, generatedLeaflet);
      setPdfFeedback(`تم تنزيل ${savedName}`);
      setTimeout(() => setPdfFeedback(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير النشرة بصيغة PDF حالياً.');
    } finally {
      setDownloadingPdf(false);
    }
  }, [drug, generatedLeaflet, downloadingPdf]);

  useEffect(() => {
    if (!isOpen || !autoPrint || loading || !merged || autoPrintedForOpenRef.current) {
      return;
    }
    autoPrintedForOpenRef.current = true;
    const timer = setTimeout(() => {
      handlePrint();
    }, 180);
    return () => clearTimeout(timer);
  }, [isOpen, autoPrint, loading, merged, handlePrint]);

  const handleShareNativeOrCopy = async () => {
    if (!drug || !merged) return;
    const shareText = buildLeafletShareText(drug, merged);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `النشرة الطبية الداخلية المعتمدة - ${drug.trade_name_ar}`,
          text: shareText,
        });
        return;
      } catch {
        // Fall through to clipboard copy if user dismissed or browser restricts share in iframe
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2600);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  };

  if (!isOpen || !drug || !merged) return null;

  const waShareUrl = buildWhatsAppLeafletShareUrl(drug, merged);

  const dosageCombinedText = [
    merged.dosage_adults ? `للبالغين:\n${merged.dosage_adults}` : '',
    merged.dosage_children ? `للأطفال:\n${merged.dosage_children}` : '',
    merged.dosage_administration ? `طريقة الاستخدام والإرشادات:\n${merged.dosage_administration}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const pharmAndIndicationsText = [
    merged.pharmacological_properties ? `الخواص الدوائية:\n${merged.pharmacological_properties}` : '',
    merged.indications ? `دواعي الاستعمال بالتفصيل:\n${merged.indications}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const insertSections = [
    {
      num: '01',
      title: 'التركيب والمادة الفعالة والتركيز',
      icon: FlaskConical,
      tone: 'teal',
      body: merged.composition,
    },
    {
      num: '02',
      title: 'الخواص الدوائية ودواعي الاستعمال بالتفصيل',
      icon: Stethoscope,
      tone: 'teal',
      body: pharmAndIndicationsText,
    },
    {
      num: '03',
      title: 'الجرعة وطريقة الاستخدام للبالغين والأطفال',
      icon: Users,
      tone: 'sky',
      body: dosageCombinedText,
    },
    {
      num: '04',
      title: 'التحذيرات والاحتياطات الخاصة',
      icon: AlertTriangle,
      tone: 'amber',
      body: merged.warnings,
    },
    {
      num: '05',
      title: 'موانع الاستعمال',
      icon: Ban,
      tone: 'danger',
      body: merged.contraindications,
    },
    {
      num: '06',
      title: 'الأعراض الجانبية المحتملة',
      icon: ShieldAlert,
      tone: 'amber',
      body: merged.side_effects,
    },
    {
      num: '07',
      title: 'التفاعلات الدوائية مع الأدوية الأخرى',
      icon: Layers,
      tone: 'sky',
      body: merged.drug_interactions,
    },
    {
      num: '08',
      title: 'ظروف الحفظ والتخزين',
      icon: Archive,
      tone: 'slate',
      body: merged.storage_conditions,
    },
  ];

  const toneBadgeClass = (tone: string) => {
    switch (tone) {
      case 'danger':
        return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900';
      case 'amber':
        return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900';
      case 'sky':
        return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900';
      case 'slate':
        return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
      default:
        return 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-900';
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="approved-leaflet-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="leaflet-modal-backdrop fixed inset-0 z-50 flex items-center justify-center overflow-x-hidden bg-slate-950/70 p-3 backdrop-blur-xs sm:p-6"
    >
      <div className="leaflet-modal-panel mx-auto flex max-h-[92vh] w-[94vw] max-w-4xl flex-col overflow-hidden overflow-x-hidden rounded-2xl border border-slate-200 bg-white text-right shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Sticky Modal Header */}
        <div className="flex flex-col gap-4 border-b border-slate-200 bg-slate-50/90 px-5 py-4 sm:px-6 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-teal-700 dark:text-teal-400">
                  النشرة الطبية الداخلية المعتمدة
                </p>
                <h2
                  id="approved-leaflet-modal-title"
                  className="font-display mt-0.5 text-lg font-extrabold text-slate-900 sm:text-xl dark:text-white [text-wrap:balance]"
                >
                  {drug.trade_name_ar}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono-num font-semibold" dir="ltr">
                    {drug.trade_name_en}
                  </span>
                  {merged.activeIngredient && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr">{merged.activeIngredient}</span>
                    </>
                  )}
                  {merged.manufacturer && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{merged.manufacturer}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    راجع السعر الرسمي على العبوة أو في الصيدلية
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق النشرة"
              className="no-print flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Modal Toolbar: Print, Download PDF, Share, Copy, Cache indicator */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 pt-3 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrint}
                disabled={loading && !generatedLeaflet}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <Printer className="h-4 w-4 shrink-0" />
                <span>طباعة النشرة</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={(loading && !generatedLeaflet) || downloadingPdf}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {downloadingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                ) : (
                  <FileDown className="h-4 w-4 shrink-0" />
                )}
                <span>{downloadingPdf ? 'جاري حفظ PDF...' : 'حفظ النشرة PDF'}</span>
              </button>

              <button
                type="button"
                onClick={handleShareNativeOrCopy}
                disabled={loading && !generatedLeaflet}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-teal-300 bg-teal-50 px-4 text-xs font-bold text-teal-900 transition-colors hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Share2 className="h-4 w-4" />}
                <span>{copied ? 'تم نسخ النشرة للمشاركة' : 'مشاركة النشرة'}</span>
              </button>

              <a
                href={waShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>واتساب</span>
              </a>
            </div>

            {pdfFeedback ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                <span>{pdfFeedback}</span>
              </span>
            ) : !loading && generatedLeaflet ? (
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {fromCache ? 'محفوظة في الذاكرة للعرض الفوري' : 'مُحدّثة ومحفوظة في الذاكرة'}
              </span>
            ) : null}
          </div>
        </div>

        {/* Scrollable Package Insert Content */}
        <div className="leaflet-modal-scroll flex-1 overflow-y-auto p-5 sm:p-6">
          {loading ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs font-bold text-teal-900 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
                <Loader2 className="h-5 w-5 animate-spin text-teal-700 dark:text-teal-400" />
                <span>
                  جاري توليد النشرة الطبية الداخلية المعتمدة الكاملة لدواء «{drug.trade_name_ar}» وحفظها للعرض الفوري...
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <GeminiErrorAlert
                  error={error}
                  className="no-print rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  action={
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>إعادة التوليد</span>
                    </button>
                  }
                />
              )}

              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
                {insertSections.map((sec) => {
                  const Icon = sec.icon;
                  return (
                    <section key={sec.num} className="p-5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${toneBadgeClass(
                            sec.tone
                          )}`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div>
                          <h3 className="font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                            {sec.num}. {sec.title}
                          </h3>
                        </div>
                      </div>
                      <p className="mt-2.5 whitespace-pre-line text-sm leading-7 text-slate-700 dark:text-slate-300">
                        {sec.body || 'لا تتوفر بيانات إضافية لهذا البند؛ راجع الصيدلي أو النشرة الورقية المرفقة.'}
                      </p>
                    </section>
                  );
                })}
              </div>

              <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                تنبيه طبي: هذه النشرة مرجعية إرشادية ولا تغني عن قراءة النشرة الورقية المرفقة بالعبوة واستشارة الطبيب أو الصيدلي قبل استخدام الدواء أو تعديل الجرعة.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
