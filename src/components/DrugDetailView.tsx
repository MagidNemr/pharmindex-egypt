import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  BellOff,
  Bot,
  Calendar,
  Clock,
  ExternalLink,
  FileText,
  Heart,
  Info,
  Layers,
  Printer,
  Share2,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import type { Drug, DrugWithAlternatives, HybridDrugRecord, MonetizationSettings, PillReminder } from '../types.ts';
import { formatRemainingAr } from '../utils/pillReminder.ts';
import { buildWhatsAppDrugShareUrl } from '../utils/shareDrug.ts';
import { AdSlot } from './AdSlot.tsx';
import { DrugVisual } from './DrugVisual.tsx';

interface DrugDetailViewProps {
  drug: DrugWithAlternatives | null;
  externalDrug: HybridDrugRecord | null;
  loading: boolean;
  error: string | null;
  isFavorite: boolean;
  onToggleFavorite: (id: number) => void;
  reminder?: PillReminder;
  onSetReminder: (drug: Drug, intervalHours: number) => void;
  onCancelReminder: (drugId: number) => void;
  onBack: () => void;
  onSelectDrug: (id: number) => void;
  onSearchTerm: (q: string) => void;
  onAskAdvisor: (drug: Pick<Drug, 'id' | 'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'strength'>) => void;
  monetization: Omit<MonetizationSettings, 'admob_app_id' | 'admob_banner_unit_id' | 'updated_at'>;
}

export const DrugDetailView: React.FC<DrugDetailViewProps> = ({
  drug,
  externalDrug,
  loading,
  error,
  isFavorite,
  onToggleFavorite,
  reminder,
  onSetReminder,
  onCancelReminder,
  onBack,
  onSelectDrug,
  onSearchTerm,
  onAskAdvisor,
  monetization,
}) => {
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-36 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  const activeRecord = drug || externalDrug;

  if (error || !activeRecord) {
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

  const sections = [
    {
      title: 'دواعي الاستعمال',
      icon: Stethoscope,
      content: activeRecord.indications,
      tone: 'normal',
    },
    {
      title: 'الجرعات المعتمدة وطريقة الاستخدام',
      icon: Info,
      content: activeRecord.dosage_administration,
      tone: 'normal',
    },
    {
      title: 'التحذيرات والاحتياطات',
      icon: AlertTriangle,
      content: activeRecord.warnings,
      tone: 'warning',
    },
    {
      title: 'موانع الاستعمال',
      icon: Ban,
      content: activeRecord.contraindications,
      tone: 'danger',
    },
    {
      title: 'الآثار الجانبية المحتملة',
      icon: ShieldAlert,
      content: activeRecord.side_effects,
      tone: 'normal',
    },
    {
      title: 'التداخلات الدوائية',
      icon: Layers,
      content: activeRecord.drug_interactions,
      tone: 'warning',
    },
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
                  <span className="font-mono-num" dir="ltr">{alt.trade_name_en}</span>
                  <span className="mx-1.5">·</span>
                  <span>{alt.manufacturer}</span>
                  <span className="mx-1.5">·</span>
                  <span>{alt.pack_size || alt.dosage_form}</span>
                </p>
              </div>
              <div className="shrink-0 text-left">
                {alt.price_egp !== null ? (
                  <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400">
                    {alt.price_egp.toFixed(2)} ج.م
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">غير مسجل</span>
                )}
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
              drug ? drug.alternatives : externalDrug?.alternatives_suggestions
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
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة / حفظ PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onAskAdvisor({
                id: drug ? drug.id : 0,
                trade_name_ar: activeRecord.trade_name_ar,
                trade_name_en: activeRecord.trade_name_en,
                active_ingredient: activeRecord.active_ingredient,
                strength: activeRecord.strength,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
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
      {drug && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs dark:border-teal-900 dark:bg-teal-950/30">
          <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
            <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <div>
              <p className="font-bold">منبّه مواعيد الجرعات لهذا الدواء</p>
              {reminder?.enabled ? (
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-300">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    مفعّل كل {reminder.intervalHours} ساعة · الجرعة القادمة: <strong>{formatRemainingAr(reminder.nextDoseAt)}</strong>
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
            {[8, 12, 24].map((hrs) => (
              <button
                key={hrs}
                type="button"
                onClick={() => {
                  if (!isFavorite) onToggleFavorite(drug.id);
                  onSetReminder(drug, hrs);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  reminder?.enabled && reminder.intervalHours === hrs
                    ? 'bg-teal-700 text-white'
                    : 'border border-teal-200 bg-white text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300'
                }`}
              >
                كل {hrs} ساعة
              </button>
            ))}
            {reminder?.enabled && (
              <button
                type="button"
                onClick={() => onCancelReminder(drug.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
              >
                <BellOff className="h-3.5 w-3.5" />
                <span>إيقاف التذكير</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Overview Card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
          <div className="min-h-[240px] border-b border-slate-100 lg:col-span-4 lg:border-b-0 lg:border-l dark:border-slate-800">
            <DrugVisual
              imageUrl={activeRecord.image_url}
              dosageForm={activeRecord.dosage_form}
              alt={`${activeRecord.trade_name_ar} (${activeRecord.trade_name_en})`}
              size="detail"
              enableZoom={true}
              drugPriceEgp={activeRecord.price_egp}
            />
          </div>

          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-8">
            <div>
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                {externalDrug ? externalDrug.sourceLabel : activeRecord.therapeutic_class || 'مستحضر دوائي مسجل'}
              </p>
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">
                    {activeRecord.trade_name_ar}
                  </h1>
                  <p className="font-mono-num mt-0.5 text-sm font-semibold text-slate-500 dark:text-slate-400" dir="ltr">
                    {activeRecord.trade_name_en}
                  </p>
                </div>

                <div className="text-right sm:text-left">
                  {activeRecord.price_egp !== null ? (
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono-num text-3xl font-extrabold text-teal-700 dark:text-teal-400">
                        {activeRecord.price_egp.toFixed(2)}
                      </span>
                      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">جنيه مصري</span>
                    </div>
                  ) : (
                    <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                      السعر غير مسجل — طابقه مع العبوة
                    </span>
                  )}
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>تاريخ التحديث: <span className="font-mono-num">{activeRecord.price_updated_at || 'غير محدد'}</span></span>
                  </p>
                </div>
              </div>

              <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-3 border-t border-slate-100 pt-5 text-sm sm:grid-cols-2 dark:border-slate-800">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">المادة الفعالة</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white" dir="ltr">{activeRecord.active_ingredient}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">التصنيف</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {activeRecord.therapeutic_class || 'غير مصنف'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الشكل الدوائي والعبوة</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {activeRecord.dosage_form}{activeRecord.pack_size ? ` · ${activeRecord.pack_size}` : ''}
                  </dd>
                </div>
                {activeRecord.strength && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">التركيز</dt>
                    <dd className="font-mono-num mt-0.5 font-semibold text-slate-900 dark:text-white" dir="ltr">{activeRecord.strength}</dd>
                  </div>
                )}
                {activeRecord.scientific_name && activeRecord.scientific_name !== activeRecord.active_ingredient && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">الاسم العلمي</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white" dir="ltr">{activeRecord.scientific_name}</dd>
                  </div>
                )}
                {activeRecord.manufacturer && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">الشركة المصنعة</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">{activeRecord.manufacturer}</dd>
                  </div>
                )}
                {activeRecord.barcode && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">الباركود</dt>
                    <dd className="font-mono-num mt-0.5 font-semibold text-slate-900 dark:text-white" dir="ltr">
                      {activeRecord.barcode}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>{activeRecord.price_source || 'السعر استرشادي ويخضع لتحديثات هيئة الدواء المصرية'}</span>
              {activeRecord.leaflet_pdf_url ? (
                <a
                  href={activeRecord.leaflet_pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-500/30 dark:bg-teal-950/60 dark:text-teal-300"
                >
                  <FileText className="h-4 w-4" />
                  <span>فتح النشرة الداخلية PDF</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="text-slate-400 dark:text-slate-500">
                  استخدم «طباعة / حفظ PDF» أعلاه لحفظ ملخص النشرة
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Clickable Alternatives List (from JSON alternatives / AI / Global API) */}
      {(() => {
        const directAlts =
          (drug && Array.isArray(drug.alternatives) ? drug.alternatives : []) ||
          [];
        const suggestedAlts = externalDrug?.alternatives_suggestions || [];
        const allClickableAlts = Array.from(new Set([...directAlts, ...suggestedAlts].filter(Boolean)));
        if (allClickableAlts.length === 0) return null;
        return (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              البدائل المتاحة (اضغط للبحث عن البديل مباشرة)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              اضغط على اسم أي بديل للبحث عنه فوراً في القاعدة المحلية أو القواعد العالمية ومقارنة السعر:
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {allClickableAlts.map((altName) => (
                <button
                  key={altName}
                  type="button"
                  onClick={() => onSearchTerm(altName)}
                  dir="ltr"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2 text-xs font-semibold text-teal-800 transition-colors hover:border-teal-600 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-950"
                >
                  <span>{altName}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Clinical Monograph Sections */}
      {sections.some((s) => Boolean(s.content && s.content.trim())) ? (
        <section className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {sections
            .filter((sec) => Boolean(sec.content && sec.content.trim()))
            .map((sec) => {
              const Icon = sec.icon;
              const isDanger = sec.tone === 'danger';
              const isWarning = sec.tone === 'warning';
              return (
                <div key={sec.title} className="p-6">
                  <div className="flex items-center gap-2.5">
                    <Icon
                      className={`h-5 w-5 shrink-0 ${
                        isDanger
                          ? 'text-red-600 dark:text-red-400'
                          : isWarning
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-teal-700 dark:text-teal-400'
                      }`}
                    />
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {sec.title}
                    </h2>
                  </div>
                  <p className="mt-2.5 text-sm leading-7 text-slate-700 dark:text-slate-300">
                    {sec.content}
                  </p>
                </div>
              );
            })}
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          لم تُدرج تفاصيل النشرة السريرية لهذا الصنف المستورد بعد. يمكنك الضغط على <strong>«اسأل المستشار الدوائي»</strong> أو استخدام البحث الهجين للاطلاع على تفاصيل المادة الفعالة.
        </section>
      )}

      {/* Local Alternatives */}
      {drug && (drug.exactAlternatives.length > 0 || drug.therapeuticAlternatives.length > 0) && (
        <section className="space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            بدائل مسجلة بنفس المادة الفعالة أو التصنيف في القاعدة
          </h2>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {renderAlternativeList('مثائل تحتوي على نفس المادة الفعالة', drug.exactAlternatives)}
            {renderAlternativeList('بدائل علاجية من نفس الفئة الدوائية', drug.therapeuticAlternatives)}
          </div>
        </section>
      )}

      <AdSlot
        enabled={monetization.ads_enabled}
        clientId={monetization.adsense_client_id}
        slotId={monetization.adsense_slot_detail}
        label="إعلان صفحة تفاصيل الدواء"
      />
    </article>
  );
};
