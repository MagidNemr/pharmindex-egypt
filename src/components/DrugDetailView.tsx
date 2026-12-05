import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  BellOff,
  BellRing,
  BookOpen,
  BookOpenCheck,
  Bot,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDown,
  FileText,
  FlaskConical,
  Heart,
  Info,
  Layers,
  Loader2,
  MessageCircle,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type {
  Drug,
  DrugLeafletData,
  DrugWithAlternatives,
  HybridDrugRecord,
  MonetizationSettings,
  PillReminder,
} from '../types.ts';
import {
  fetchAndCacheDrugLeaflet,
  getCachedLeaflet,
  needsLeafletEnrichment,
} from '../utils/leafletCache.ts';
import { downloadDrugLeafletPdf } from '../utils/leafletPdf.ts';
import { strictActiveIngredientsMatch } from '../utils/ingredientMatcher.ts';
import { formatRemainingAr } from '../utils/pillReminder.ts';
import { buildWhatsAppDrugShareUrl, buildWhatsAppPharmacyInquiryUrl } from '../utils/shareDrug.ts';
import { AdSlot } from './AdSlot.tsx';
import { DrugLeafletModal, toLeafletTarget } from './DrugLeafletModal.tsx';
import { DrugVisual } from './DrugVisual.tsx';

function getStableExternalDrugId(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 1000000;
  }
  return 9000000 + Math.abs(hash || 1);
}

const DOSE_REMINDER_OPTIONS: { hours: number; label: string }[] = [
  { hours: 6, label: 'كل 6 ساعات' },
  { hours: 8, label: 'كل 8 ساعات' },
  { hours: 12, label: 'كل 12 ساعة' },
  { hours: 24, label: 'مرة يومياً' },
];

interface DrugDetailViewProps {
  drug: DrugWithAlternatives | null;
  externalDrug: HybridDrugRecord | null;
  loading: boolean;
  error: string | null;
  isFavorite: boolean;
  onToggleFavorite: (id: number) => void;
  reminder?: PillReminder;
  reminders?: Record<number, PillReminder>;
  onSetReminder: (drug: Drug, intervalHours: number) => void;
  onCancelReminder: (drugId: number) => void;
  onBack: () => void;
  onSelectDrug: (id: number) => void;
  onSearchTerm: (q: string) => void;
  onAskAdvisor: (drug: Pick<Drug, 'id' | 'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'strength'>) => void;
  monetization: Omit<MonetizationSettings, 'admob_app_id' | 'admob_banner_unit_id' | 'updated_at'>;
  onBeforeOpenLeaflet?: () => boolean;
  onAfterCloseLeaflet?: () => void;
}

export const DrugDetailView: React.FC<DrugDetailViewProps> = ({
  drug,
  externalDrug,
  loading,
  error,
  isFavorite,
  onToggleFavorite,
  reminder,
  reminders,
  onSetReminder,
  onCancelReminder,
  onBack,
  onSelectDrug,
  onSearchTerm,
  onAskAdvisor,
  monetization,
  onBeforeOpenLeaflet,
  onAfterCloseLeaflet,
}) => {
  const activeRecord = drug || externalDrug;

  const [aiLeaflet, setAiLeaflet] = useState<DrugLeafletData | null>(null);
  const [leafletLoading, setLeafletLoading] = useState(false);
  const [leafletError, setLeafletError] = useState<string | null>(null);
  const [leafletFromCache, setLeafletFromCache] = useState(false);
  const [leafletModalOpen, setLeafletModalOpen] = useState(false);
  const [leafletModalAutoPrint, setLeafletModalAutoPrint] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [reminderPopoverOpen, setReminderPopoverOpen] = useState(false);
  const [reminderSavedNotice, setReminderSavedNotice] = useState<string | null>(null);

  const openLeafletModal = (autoPrint: boolean) => {
    if (onBeforeOpenLeaflet && !onBeforeOpenLeaflet()) return;
    setLeafletModalAutoPrint(autoPrint);
    setLeafletModalOpen(true);
  };

  const recordIdentityKey = activeRecord
    ? `${typeof activeRecord.id === 'number' ? activeRecord.id : activeRecord.id}:${activeRecord.trade_name_en}:${activeRecord.active_ingredient}`
    : '';

  useEffect(() => {
    if (!activeRecord) {
      setAiLeaflet(null);
      setLeafletLoading(false);
      setLeafletError(null);
      setLeafletFromCache(false);
      return;
    }

    let cancelled = false;
    setLeafletError(null);

    const cached = getCachedLeaflet(activeRecord);
    if (cached) {
      setAiLeaflet(cached);
      setLeafletFromCache(true);
    } else {
      setAiLeaflet(null);
      setLeafletFromCache(false);
    }

    const mergedCheck = {
      indications: activeRecord.indications || cached?.indications || '',
      dosage_administration: activeRecord.dosage_administration || cached?.dosage_administration || '',
      side_effects: activeRecord.side_effects || cached?.side_effects || '',
      contraindications: activeRecord.contraindications || cached?.contraindications || '',
      warnings: activeRecord.warnings || cached?.warnings || '',
    };

    if (!needsLeafletEnrichment(mergedCheck)) {
      setLeafletLoading(false);
      return;
    }

    setLeafletLoading(true);
    fetchAndCacheDrugLeaflet(activeRecord)
      .then((fetched) => {
        if (cancelled) return;
        setAiLeaflet(fetched);
        setLeafletFromCache(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLeafletError(err instanceof Error ? err.message : 'تعذر جلب النشرة الطبية الكاملة تلقائياً.');
      })
      .finally(() => {
        if (!cancelled) {
          setLeafletLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [recordIdentityKey]);

  const retryLeafletFetch = () => {
    if (!activeRecord || leafletLoading) return;
    setLeafletError(null);
    setLeafletLoading(true);
    fetchAndCacheDrugLeaflet(activeRecord)
      .then((fetched) => {
        setAiLeaflet(fetched);
        setLeafletFromCache(false);
      })
      .catch((err) => {
        setLeafletError(err instanceof Error ? err.message : 'تعذر جلب النشرة الطبية الكاملة تلقائياً.');
      })
      .finally(() => {
        setLeafletLoading(false);
      });
  };

  const resolved = useMemo(() => {
    if (!activeRecord) return null;
    const scientificName =
      (activeRecord.scientific_name && activeRecord.scientific_name.trim()) ||
      aiLeaflet?.scientific_name ||
      activeRecord.active_ingredient;
    const activeIngredient =
      (activeRecord.active_ingredient && activeRecord.active_ingredient.trim()) ||
      aiLeaflet?.active_ingredient ||
      scientificName;
    const strength = (activeRecord.strength && activeRecord.strength.trim()) || aiLeaflet?.strength || '';
    const manufacturer =
      (activeRecord.manufacturer && activeRecord.manufacturer.trim()) || aiLeaflet?.manufacturer || '';
    const indications = (activeRecord.indications && activeRecord.indications.trim()) || aiLeaflet?.indications || '';
    const dosageAdministration =
      (activeRecord.dosage_administration && activeRecord.dosage_administration.trim()) ||
      aiLeaflet?.dosage_administration ||
      '';
    const sideEffects =
      (activeRecord.side_effects && activeRecord.side_effects.trim()) || aiLeaflet?.side_effects || '';
    const contraindications =
      (activeRecord.contraindications && activeRecord.contraindications.trim()) || aiLeaflet?.contraindications || '';
    const warnings = (activeRecord.warnings && activeRecord.warnings.trim()) || aiLeaflet?.warnings || '';
    const drugInteractions =
      (activeRecord.drug_interactions && activeRecord.drug_interactions.trim()) ||
      aiLeaflet?.drug_interactions ||
      '';

    return {
      scientificName,
      activeIngredient,
      strength,
      manufacturer,
      indications,
      dosageAdministration,
      sideEffects,
      contraindications,
      warnings,
      drugInteractions,
    };
  }, [activeRecord, aiLeaflet]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-36 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  if (error || !activeRecord || !resolved) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-red-700 dark:text-red-400">{error || 'تعذر العثور على الدواء المطلوب.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-slate-900"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة إلى الفهرس</span>
        </button>
      </div>
    );
  }

  const reminderTargetDrug: Drug = drug
    ? drug
    : {
        id: getStableExternalDrugId(`${activeRecord.trade_name_en}:${activeRecord.trade_name_ar}`),
        slug: `external-${getStableExternalDrugId(activeRecord.trade_name_en || activeRecord.trade_name_ar)}`,
        trade_name_ar: activeRecord.trade_name_ar,
        trade_name_en: activeRecord.trade_name_en,
        scientific_name: resolved.scientificName,
        active_ingredient: resolved.activeIngredient,
        strength: resolved.strength,
        dosage_form: activeRecord.dosage_form || '',
        manufacturer: resolved.manufacturer,
        price_egp: null,
        price_updated_at: '',
        price_source: '',
        pack_size: activeRecord.pack_size || '',
        barcode: activeRecord.barcode || '',
        image_url: activeRecord.image_url || '',
        therapeutic_class: activeRecord.therapeutic_class || '',
        indications: resolved.indications,
        dosage_administration: resolved.dosageAdministration,
        warnings: resolved.warnings,
        contraindications: resolved.contraindications,
        side_effects: resolved.sideEffects,
        drug_interactions: resolved.drugInteractions,
        leaflet_pdf_url: activeRecord.leaflet_pdf_url || '',
        is_verified: 0,
        alternatives: [],
        created_at: '',
        updated_at: '',
      };

  const activeReminder = (reminders && reminders[reminderTargetDrug.id]) || reminder;

  const handleActivateReminder = (hours: number, label: string) => {
    if (drug && !isFavorite) {
      onToggleFavorite(drug.id);
    }
    onSetReminder(reminderTargetDrug, hours);
    setReminderSavedNotice(`تم ضبط منبه الجرعة بنجاح (${label}) وسيظهر إشعار وتنبيه صوتي في الموعد.`);
    setReminderPopoverOpen(false);
  };

  const whatsappPharmacyUrl = buildWhatsAppPharmacyInquiryUrl(
    activeRecord.trade_name_ar || activeRecord.trade_name_en,
    resolved.strength
  );

  const handleDirectPrint = () => {
    document.body.classList.remove('printing-leaflet-modal');
    window.print();
  };

  const handleDownloadLeafletPdf = async () => {
    if (downloadingPdf) return;
    if (onBeforeOpenLeaflet && !onBeforeOpenLeaflet()) return;
    setDownloadingPdf(true);
    setPdfFeedback(null);
    try {
      const target = toLeafletTarget(activeRecord);
      target.active_ingredient = resolved.activeIngredient;
      target.strength = resolved.strength;
      target.manufacturer = resolved.manufacturer;
      const savedName = await downloadDrugLeafletPdf(target, aiLeaflet);
      setPdfFeedback({ type: 'success', message: `تم تنزيل ملف النشرة بنجاح (${savedName})` });
      setTimeout(() => setPdfFeedback(null), 4000);
    } catch (err) {
      setPdfFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر تحويل النشرة وتنزيلها كملف PDF حالياً.',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const combinedContraAndWarnings = [
    resolved.contraindications ? `موانع الاستخدام:\n${resolved.contraindications}` : '',
    resolved.warnings && resolved.warnings !== resolved.contraindications
      ? `التحذيرات والاحتياطات:\n${resolved.warnings}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const leafletSections = [
    {
      title: 'دواعي الاستعمال',
      icon: Stethoscope,
      content: resolved.indications,
      tone: 'teal' as const,
    },
    {
      title: 'الجرعة وطريقة الاستخدام المعتادة',
      icon: Info,
      content: resolved.dosageAdministration,
      tone: 'sky' as const,
    },
    {
      title: 'الأعراض الجانبية المحتملة',
      icon: ShieldAlert,
      content: resolved.sideEffects,
      tone: 'amber' as const,
    },
    {
      title: 'موانع الاستخدام والتحذيرات',
      icon: Ban,
      content: combinedContraAndWarnings,
      tone: 'danger' as const,
    },
    ...(resolved.drugInteractions
      ? [
          {
            title: 'التداخلات الدوائية المحتملة',
            icon: Layers,
            content: resolved.drugInteractions,
            tone: 'amber' as const,
          },
        ]
      : []),
  ];

  const renderAlternativeList = (title: string, items: Drug[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {items.map((alt) => (
            <button
              key={alt.id}
              type="button"
              onClick={() => onSelectDrug(alt.id)}
              className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{alt.trade_name_ar}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono-num" dir="ltr">
                    {alt.trade_name_en}
                  </span>
                  <span className="mx-1.5">·</span>
                  <span>{alt.manufacturer || 'مستحضر صيدلاني'}</span>
                  <span className="mx-1.5">·</span>
                  <span>{alt.pack_size || alt.dosage_form}</span>
                </p>
              </div>
              <div className="shrink-0 text-left">
                <span className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-[11px] font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <article className="space-y-8">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة إلى فهرس الأدوية</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {drug && (
            <button
              type="button"
              onClick={() => onToggleFavorite(drug.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                isFavorite
                  ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              <span>{isFavorite ? 'محفوظ في أدويتي' : 'حفظ في أدويتي'}</span>
            </button>
          )}
          <a
            href={buildWhatsAppDrugShareUrl(
              activeRecord,
              drug ? drug.exactAlternatives.map((alt) => alt.trade_name_ar) : []
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Share2 className="h-4 w-4" />
            <span>مشاركة عبر واتساب</span>
          </a>
          <button
            type="button"
            onClick={() =>
              onAskAdvisor({
                id: drug ? drug.id : 0,
                trade_name_ar: activeRecord.trade_name_ar,
                trade_name_en: activeRecord.trade_name_en,
                active_ingredient: resolved.activeIngredient,
                strength: resolved.strength,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
          >
            <Bot className="h-4 w-4" />
            <span>اسأل المستشار الدوائي</span>
          </button>
        </div>
      </div>

      {/* External / AI Source Notice */}
      {externalDrug?.price_notice && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>{externalDrug.sourceLabel}:</strong> {externalDrug.price_notice}
        </div>
      )}

      {/* Pill Reminder Control Strip */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs dark:border-teal-900 dark:bg-teal-950/30">
        <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
          <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <div>
            <p className="font-bold">منبّه مواعيد الجرعات لهذا الدواء</p>
            {activeReminder?.enabled ? (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-300">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  مفعّل {activeReminder.intervalHours === 24 ? 'مرة يومياً' : `كل ${activeReminder.intervalHours} ساعات`} · الجرعة القادمة:{' '}
                  <strong>{formatRemainingAr(activeReminder.nextDoseAt)}</strong>
                </span>
              </p>
            ) : (
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                اختر الفاصل الزمني لتلقي إشعار وتنبيه صوتي بموعد الجرعة:
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {DOSE_REMINDER_OPTIONS.map((opt) => (
            <button
              key={opt.hours}
              type="button"
              onClick={() => handleActivateReminder(opt.hours, opt.label)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                activeReminder?.enabled && activeReminder.intervalHours === opt.hours
                  ? 'bg-teal-700 text-white'
                  : 'border border-teal-200 bg-white text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {activeReminder?.enabled && (
            <button
              type="button"
              onClick={() => {
                onCancelReminder(reminderTargetDrug.id);
                setReminderSavedNotice(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
            >
              <BellOff className="h-3.5 w-3.5" />
              <span>إيقاف التذكير</span>
            </button>
          )}
        </div>
      </div>

      {/* Primary Overview Card — Trade Name, Prominent Leaflet/PDF Actions, Official Price Notice, Scientific Name, Strength & Manufacturer */}
      <section className="overflow-hidden rounded-3xl border border-slate-200/85 bg-white shadow-[0_4px_24px_-8px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
          <div className="min-h-[240px] border-b border-slate-100 lg:col-span-4 lg:border-b-0 lg:border-l dark:border-slate-800">
            <DrugVisual
              imageUrl={activeRecord.image_url}
              dosageForm={activeRecord.dosage_form}
              alt={`${activeRecord.trade_name_ar} (${activeRecord.trade_name_en})`}
              size="detail"
              enableZoom={true}
              drugPriceEgp={null}
            />
          </div>

          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-8">
            <div>
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                {externalDrug ? externalDrug.sourceLabel : activeRecord.therapeutic_class || 'مستحضر دوائي مسجل'}
              </p>

              {/* Top Prominence Header: Trade Name + Official Pharmacy Price Badge */}
              <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">الاسم التجاري</span>
                  <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">
                    {activeRecord.trade_name_ar}
                  </h1>
                  <p className="font-mono-num mt-0.5 text-sm font-semibold text-slate-500 dark:text-slate-400" dir="ltr">
                    {activeRecord.trade_name_en}
                  </p>
                </div>

                <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-l from-teal-50 via-emerald-50/70 to-white px-4 py-3 text-right shadow-xs dark:border-teal-900/70 dark:from-teal-950/50 dark:via-emerald-950/30 dark:to-slate-900">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-teal-800 dark:text-teal-300">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <Calendar className="h-3 w-3" />
                    <span>تخضع التسعيرة للتحديثات الرسمية من هيئة الدواء المصرية</span>
                  </p>
                </div>
              </div>

              {/* Prominent Top-of-Card Primary Action Row directly under the drug name */}
              <div className="no-print mt-5 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openLeafletModal(false)}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#064e3b] via-teal-700 to-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_-6px_rgba(13,148,136,0.48)] transition-all duration-200 hover:-translate-y-0.5 hover:from-[#022c22] hover:to-emerald-700 hover:shadow-[0_14px_28px_-6px_rgba(13,148,136,0.55)] active:scale-[0.98] whitespace-nowrap"
                  >
                    <BookOpen className="h-5 w-5 shrink-0" />
                    <span>قراءة النشرة الداخلية الكاملة</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDirectPrint}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-xs font-extrabold text-slate-900 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-400 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 whitespace-nowrap shrink-0 sm:text-sm"
                  >
                    <Printer className="h-4 w-4 shrink-0" />
                    <span>طباعة النشرة</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadLeafletPdf}
                    disabled={downloadingPdf}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/90 px-4 py-3 text-xs font-extrabold text-teal-900 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-400 hover:bg-teal-100 active:scale-[0.98] disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 whitespace-nowrap shrink-0 sm:text-sm"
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
                    onClick={() => setReminderPopoverOpen((open) => !open)}
                    className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-xs font-extrabold shadow-xs transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] whitespace-nowrap shrink-0 sm:text-sm ${
                      activeReminder?.enabled
                        ? 'border-sky-500 bg-sky-600 text-white hover:bg-sky-700'
                        : 'border-sky-200 bg-sky-50 text-sky-900 hover:border-sky-400 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                    }`}
                  >
                    <BellRing className="h-4 w-4 shrink-0" />
                    <span>
                      {activeReminder?.enabled
                        ? `منبه الجرعة (${activeReminder.intervalHours === 24 ? 'يومياً' : `كل ${activeReminder.intervalHours} س`})`
                        : 'ضبط منبه الجرعة'}
                    </span>
                  </button>

                  <a
                    href={whatsappPharmacyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#16a34a] px-4 py-3 text-xs font-extrabold text-white shadow-[0_8px_20px_-6px_rgba(22,163,74,0.5)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#15803d] active:scale-[0.98] whitespace-nowrap shrink-0 sm:text-sm"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>اسأل صيدلية على واتساب</span>
                  </a>
                </div>

                {pdfFeedback && (
                  <div
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                      pdfFeedback.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{pdfFeedback.message}</span>
                  </div>
                )}

                {/* Inline Dose Reminder Interval Picker */}
                {reminderPopoverOpen && (
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/90 p-4 shadow-sm dark:border-sky-800 dark:bg-sky-950/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-sky-950 dark:text-sky-200">
                        اختر مواعيد التذكير الصوتي والإشعار لـ «{activeRecord.trade_name_ar}»:
                      </p>
                      {activeReminder?.enabled && (
                        <button
                          type="button"
                          onClick={() => {
                            onCancelReminder(reminderTargetDrug.id);
                            setReminderSavedNotice(null);
                            setReminderPopoverOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
                        >
                          <BellOff className="h-3.5 w-3.5" />
                          <span>إيقاف المنبه</span>
                        </button>
                      )}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {DOSE_REMINDER_OPTIONS.map((opt) => {
                        const isSelected = activeReminder?.enabled && activeReminder.intervalHours === opt.hours;
                        return (
                          <button
                            key={opt.hours}
                            type="button"
                            onClick={() => handleActivateReminder(opt.hours, opt.label)}
                            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                              isSelected
                                ? 'border-sky-700 bg-sky-700 text-white'
                                : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200'
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {reminderSavedNotice && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{reminderSavedNotice}</span>
                  </div>
                )}
              </div>

              {/* Key Identification Highlights: Scientific Name / Active Ingredient, Strength, Manufacturer */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <FlaskConical className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>الاسم العلمي (المادة الفعالة)</span>
                  </div>
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                    {resolved.activeIngredient || 'جاري الاستنتاج...'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>التركيز والشكل الدوائي</span>
                  </div>
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {resolved.strength ? (
                      <span className="font-mono-num" dir="ltr">
                        {resolved.strength}
                      </span>
                    ) : null}
                    {resolved.strength && activeRecord.dosage_form ? ' · ' : ''}
                    {activeRecord.dosage_form || (!resolved.strength ? 'غير محدد' : '')}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Building2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>الشركة المنتجة</span>
                  </div>
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {resolved.manufacturer || (leafletLoading ? 'جاري التحقق...' : 'غير محددة في السجل')}
                  </p>
                </div>
              </div>

              {/* Additional Metadata Strip */}
              <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3 dark:border-slate-800">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">التصنيف الدوائي</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {activeRecord.therapeutic_class || 'غير مصنف'}
                  </dd>
                </div>
                {activeRecord.pack_size && (
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">حجم العبوة</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">{activeRecord.pack_size}</dd>
                  </div>
                )}
                {activeRecord.barcode && (
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">الباركود</dt>
                    <dd className="font-mono-num mt-0.5 font-semibold text-slate-900 dark:text-white" dir="ltr">
                      {activeRecord.barcode}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>راجع السعر الرسمي على العبوة أو في الصيدلية (يخضع لتحديثات هيئة الدواء المصرية)</span>
              {activeRecord.leaflet_pdf_url ? (
                <a
                  href={activeRecord.leaflet_pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-500/30 dark:bg-teal-950/60 dark:text-teal-300"
                >
                  <FileText className="h-4 w-4" />
                  <span>فتح ملف النشرة الأصلي</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="no-print text-slate-400 dark:text-slate-500">
                  يمكنك طباعة النشرة مباشرة أو حفظها كملف PDF من الأزرار أعلى البطاقة
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Complete Arabic Medical Leaflet Section ("النشرة الطبية الكاملة") */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-l from-emerald-50/80 via-white to-teal-50/70 px-6 py-4 dark:border-slate-800 dark:from-emerald-950/30 dark:via-slate-900 dark:to-teal-950/30">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                النشرة الطبية الكاملة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                دواعي الاستعمال، الجرعة المعتادة، الأعراض الجانبية، وموانع الاستخدام باللغة العربية
              </p>
            </div>
          </div>

          {leafletLoading ? (
            <span className="no-print inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>جاري تجهيز النشرة الكاملة...</span>
            </span>
          ) : aiLeaflet ? (
            <span className="no-print inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{leafletFromCache ? 'محفوظة في الذاكرة للعرض الفوري' : 'مُحدّثة ومحفوظة تلقائياً'}</span>
            </span>
          ) : null}
        </div>

        {leafletLoading && !leafletSections.some((s) => Boolean(s.content && s.content.trim())) ? (
          <div className="space-y-4 p-6">
            <div className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs font-semibold text-teal-900 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
              <Loader2 className="h-5 w-5 animate-spin text-teal-700 dark:text-teal-400" />
              <span>
                يتم الآن إعداد النشرة الطبية الكاملة لدواء «{activeRecord.trade_name_ar}» وحفظها في الذاكرة المؤقتة...
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-xl border border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {leafletError && (
              <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-amber-50/80 px-6 py-3.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <span>{leafletError}</span>
                <button
                  type="button"
                  onClick={retryLeafletFetch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>إعادة جلب النشرة</span>
                </button>
              </div>
            )}

            {leafletSections
              .filter((sec) => Boolean(sec.content && sec.content.trim()))
              .map((sec) => {
                const Icon = sec.icon;
                const iconColor =
                  sec.tone === 'danger'
                    ? 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50'
                    : sec.tone === 'amber'
                    ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50'
                    : sec.tone === 'sky'
                    ? 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/50'
                    : 'text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50';
                return (
                  <div key={sec.title} className="p-6">
                    <div className="flex items-center gap-2.5">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconColor}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{sec.title}</h3>
                    </div>
                    <p className="mt-2.5 whitespace-pre-line text-sm leading-7 text-slate-700 dark:text-slate-300">
                      {sec.content}
                    </p>
                  </div>
                );
              })}

            {!leafletLoading && !leafletSections.some((s) => Boolean(s.content && s.content.trim())) && (
              <div className="p-6 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                لم تتوفر تفاصيل النشرة السريرية لهذا الصنف بعد. يمكنك الضغط على{' '}
                <strong>«اسأل المستشار الدوائي»</strong> للاطلاع على كافة التفاصيل العلمية.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Local DB Equivalents (Strict Active Ingredient Match Only) */}
      {drug && (() => {
        const strictExactAlts = (drug.exactAlternatives || []).filter((alt) =>
          strictActiveIngredientsMatch(alt.active_ingredient, drug.active_ingredient)
        );
        return (
          <section className="space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              المثائل المتاحة في قاعدة البيانات (بنفس المادة الفعالة والتركيز)
            </h2>
            {strictExactAlts.length > 0 ? (
              <div className="grid grid-cols-1 gap-6">
                {renderAlternativeList('مثائل مطابقة تحتوي على نفس المادة الفعالة', strictExactAlts)}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                لا توجد مثائل أخرى مسجلة بنفس المادة الفعالة ({drug.active_ingredient}) في قاعدة البيانات المحلية حالياً.
              </div>
            )}
          </section>
        );
      })()}

      <AdSlot
        enabled={monetization.ads_enabled}
        clientId={monetization.adsense_client_id}
        slotId={monetization.adsense_slot_detail}
        label="إعلان صفحة تفاصيل الدواء"
      />

      <DrugLeafletModal
        drug={toLeafletTarget(activeRecord)}
        isOpen={leafletModalOpen}
        autoPrint={leafletModalAutoPrint}
        onClose={() => {
          setLeafletModalOpen(false);
          setLeafletModalAutoPrint(false);
          onAfterCloseLeaflet?.();
        }}
      />
    </article>
  );
};

