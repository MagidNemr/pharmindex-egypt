import React, { useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Drug, DrugInteractionResult } from '../types.ts';
import { checkDrugInteractionClient, isClientGeminiConfigured } from '../utils/clientGemini.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import { loadStaticEgyptianDrugs, matchKeywordsInCatalog } from '../utils/staticCatalogFallback.ts';

interface DrugInteractionCheckerProps {
  catalogDrugs: Drug[];
  initialDrugA?: string;
  compact?: boolean;
  onBeforeCheck?: () => boolean;
}

export const DrugInteractionChecker: React.FC<DrugInteractionCheckerProps> = ({
  catalogDrugs,
  initialDrugA,
  compact = false,
  onBeforeCheck,
}) => {
  const datalistId = useId();
  const [drugA, setDrugA] = useState(initialDrugA || 'Panadol Extra');
  const [drugB, setDrugB] = useState('Cataflam');
  const [drugC, setDrugC] = useState('');
  const [showThirdDrug, setShowThirdDrug] = useState(false);
  const [fallbackCatalog, setFallbackCatalog] = useState<Drug[]>([]);

  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DrugInteractionResult | null>(null);

  useEffect(() => {
    if (initialDrugA) {
      setDrugA(initialDrugA);
    }
  }, [initialDrugA]);

  useEffect(() => {
    if (catalogDrugs.length >= 20 || fallbackCatalog.length > 0) return;
    let cancelled = false;
    loadStaticEgyptianDrugs()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setFallbackCatalog(list);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [catalogDrugs.length, fallbackCatalog.length]);

  const suggestionSource = catalogDrugs.length >= 20 ? catalogDrugs : fallbackCatalog.length > 0 ? fallbackCatalog : catalogDrugs;
  const activeDrugsList = [drugA.trim(), drugB.trim(), showThirdDrug ? drugC.trim() : ''].filter(Boolean);
  const canSubmit = Boolean(drugA.trim() && drugB.trim()) && !checking;

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (onBeforeCheck && !onBeforeCheck()) return;

    setChecking(true);
    setError(null);
    setResult(null);

    const runClientInteraction = async () => {
      const allCatalog = catalogDrugs.length > 0 ? catalogDrugs : await loadStaticEgyptianDrugs();
      const contextParts: string[] = [];
      const seenIds = new Set<number>();

      for (const term of activeDrugsList) {
        const matches = matchKeywordsInCatalog(allCatalog, [term]).slice(0, 2);
        for (const d of matches) {
          if (seenIds.has(d.id)) continue;
          seenIds.add(d.id);
          contextParts.push(
            `${d.trade_name_ar} (${d.trade_name_en}) - المادة الفعالة: ${d.active_ingredient}${
              d.drug_interactions ? ` - تداخلات مسجلة: ${d.drug_interactions}` : ''
            }`
          );
        }
      }

      const aiRes = await checkDrugInteractionClient(activeDrugsList, contextParts.join('\n'));
      setResult(aiRes);
    };

    try {
      if (isClientGeminiConfigured()) {
        await runClientInteraction();
        return;
      }

      const data = await fetchApiJson<DrugInteractionResult>('/api/ai/check-interaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drugs: activeDrugsList,
          drugA: drugA.trim(),
          drugB: drugB.trim(),
          ...(showThirdDrug && drugC.trim() ? { drugC: drugC.trim() } : {}),
        }),
      });
      setResult(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          await runClientInteraction();
          return;
        } catch (clientErr) {
          setError(clientErr instanceof Error ? clientErr.message : 'تعذر فحص التداخل الدوائي حالياً.');
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء فحص الأمان والتعارض الدوائي.');
    } finally {
      setChecking(false);
    }
  };

  const getGuidanceMeta = (severity: DrugInteractionResult['severity']) => {
    if (severity === 'none') {
      return {
        statusTitle: 'آمن تماماً',
        containerClass:
          'border-emerald-300 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/45 dark:text-emerald-100',
        badgeClass: 'bg-emerald-600 text-white',
        Icon: CheckCircle2,
      };
    }
    if (severity === 'severe') {
      return {
        statusTitle: 'تعارض خطير يجب تجنبه',
        containerClass:
          'border-red-300 bg-red-50/90 text-red-950 dark:border-red-800 dark:bg-red-950/45 dark:text-red-100',
        badgeClass: 'bg-red-600 text-white',
        Icon: ShieldAlert,
      };
    }
    return {
      statusTitle: 'يتطلب استشارة طبيب',
      containerClass:
        'border-amber-300 bg-amber-50/95 text-amber-950 dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-100',
      badgeClass: 'bg-amber-500 text-slate-950',
      Icon: AlertTriangle,
    };
  };

  const checkedDrugsDisplay =
    result?.drugs && result.drugs.length > 0
      ? result.drugs
      : [result?.drugA, result?.drugB, result?.drugC].filter((x): x is string => Boolean(x));

  return (
    <section
      aria-label="فحص تعارض الأدوية"
      className={`overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_4px_24px_-8px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900 ${
        compact ? 'p-5 sm:p-6' : 'p-6'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-50 via-amber-50 to-teal-50 text-teal-800 ring-1 ring-teal-200/80 dark:from-teal-950 dark:to-rose-950/50 dark:text-teal-300 dark:ring-teal-800/60">
            <ArrowLeftRight className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
              فحص تعارض الأدوية
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أدخل دواءين أو ثلاثة أدوية تتناولها معاً لفحص الأمان والتداخلات الدوائية بالذكاء الاصطناعي
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            آمن تماماً
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            استشارة طبيب
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 text-red-800 dark:bg-red-950/50 dark:text-red-300">
            <span className="h-2 w-2 rounded-full bg-red-600" />
            تعارض خطير
          </span>
        </div>
      </div>

      <datalist id={datalistId}>
        {suggestionSource.slice(0, 220).map((d) => (
          <option key={d.id} value={d.trade_name_en}>
            {d.trade_name_ar} ({d.active_ingredient})
          </option>
        ))}
      </datalist>

      <form onSubmit={handleCheck} className="mt-5 space-y-4">
        <div className={`grid grid-cols-1 gap-3.5 ${showThirdDrug ? 'md:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              الدواء الأول:
            </label>
            <input
              type="text"
              list={datalistId}
              value={drugA}
              onChange={(e) => setDrugA(e.target.value)}
              placeholder="مثال: Panadol أو Augmentin"
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              الدواء الثاني:
            </label>
            <input
              type="text"
              list={datalistId}
              value={drugB}
              onChange={(e) => setDrugB(e.target.value)}
              placeholder="مثال: Cataflam أو Aspirin"
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              required
            />
          </div>

          {showThirdDrug && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  الدواء الثالث (اختياري):
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowThirdDrug(false);
                    setDrugC('');
                  }}
                  aria-label="إزالة الدواء الثالث"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline dark:text-red-400"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>إزالة</span>
                </button>
              </div>
              <input
                type="text"
                list={datalistId}
                value={drugC}
                onChange={(e) => setDrugC(e.target.value)}
                placeholder="مثال: Warfarin أو Concor"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {!showThirdDrug && (
              <button
                type="button"
                onClick={() => setShowThirdDrug(true)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-dashed border-teal-400 bg-teal-50/70 px-3 py-1.5 font-bold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة دواء ثالث</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDrugA('Aspirin');
                setDrugB('Ibuprofen');
                setShowThirdDrug(true);
                setDrugC('Warfarin');
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              مثال: Aspirin + Ibuprofen + Warfarin
            </button>

            <button
              type="button"
              onClick={() => {
                setDrugA('Panadol');
                setDrugB('Vitamin C');
                setShowThirdDrug(false);
                setDrugC('');
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              مثال: Panadol + Vitamin C
            </button>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#064e3b] via-teal-700 to-emerald-600 px-6 py-2.5 text-xs font-extrabold text-white shadow-[0_8px_20px_-4px_rgba(13,148,136,0.45)] transition-all hover:-translate-y-0.5 hover:from-[#022c22] hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
          >
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0" />
            )}
            <span>فحص الأمان والتعارض</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      {result && (() => {
        const meta = getGuidanceMeta(result.severity);
        const StatusIcon = meta.Icon;
        return (
          <div className={`mt-5 space-y-4 rounded-2xl border p-5 shadow-xs ${meta.containerClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <StatusIcon className="mt-0.5 h-6 w-6 shrink-0" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-lg px-2.5 py-1 text-xs font-extrabold ${meta.badgeClass}`}>
                      {meta.statusTitle}
                    </span>
                    <h3 className="font-display text-base font-extrabold">{result.severityLabelAr}</h3>
                  </div>
                  <p className="mt-1.5 text-xs font-medium opacity-90">
                    تم الفحص بين:{' '}
                    <strong dir="ltr" className="font-mono-num">
                      {checkedDrugsDisplay.join(' + ')}
                    </strong>
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/60 px-2.5 py-1 text-[11px] font-bold dark:bg-slate-900/40">
                <Sparkles className="h-3.5 w-3.5" />
                <span>تحليل صيدلاني ذكي</span>
              </span>
            </div>

            <p className="text-sm leading-7">{result.summaryAr}</p>

            {result.mechanismAr && (
              <div className="border-t border-current/15 pt-3 text-xs leading-relaxed">
                <strong>الآلية العلمية:</strong> {result.mechanismAr}
              </div>
            )}

            <div className="border-t border-current/15 pt-3 text-xs leading-relaxed">
              <strong>توصيات السلامة:</strong> {result.recommendationsAr}
            </div>

            <p className="text-[11px] font-semibold opacity-90">{result.consultWarning}</p>
          </div>
        );
      })()}
    </section>
  );
};
