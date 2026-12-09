import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Pill,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Drug, DrugInteractionResult } from '../types.ts';
import { checkDrugInteractionClient, isClientGeminiConfigured } from '../utils/clientGemini.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import {
  loadStaticEgyptianDrugs,
  matchKeywordsInCatalog,
  normalizeArabicSearchText,
} from '../utils/staticCatalogFallback.ts';
import { GeminiErrorAlert } from './GeminiErrorAlert.tsx';

interface DrugInteractionCheckerProps {
  catalogDrugs: Drug[];
  initialDrugA?: string;
  compact?: boolean;
  onBeforeCheck?: () => boolean;
}

interface DrugComboboxProps {
  id: string;
  label: string;
  value: string;
  onChange: (nextVal: string) => void;
  placeholder: string;
  options: Drug[];
  required?: boolean;
  headerAction?: React.ReactNode;
}

const DrugCombobox: React.FC<DrugComboboxProps> = ({
  id,
  label,
  value,
  onChange,
  placeholder,
  options,
  required = false,
  headerAction,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredOptions = useMemo(() => {
    const normQuery = normalizeArabicSearchText(value);
    if (!normQuery) {
      return options.slice(0, 120);
    }

    const prefixMatches: Drug[] = [];
    const containsMatches: Drug[] = [];

    for (const drug of options) {
      const ar = normalizeArabicSearchText(drug.trade_name_ar);
      const en = normalizeArabicSearchText(drug.trade_name_en);
      const active = normalizeArabicSearchText(drug.active_ingredient);
      const sci = normalizeArabicSearchText(drug.scientific_name);

      if (ar.startsWith(normQuery) || en.startsWith(normQuery)) {
        prefixMatches.push(drug);
      } else if (
        ar.includes(normQuery) ||
        en.includes(normQuery) ||
        active.includes(normQuery) ||
        sci.includes(normQuery)
      ) {
        containsMatches.push(drug);
      }

      if (prefixMatches.length + containsMatches.length >= 100 && prefixMatches.length >= 40) {
        break;
      }
    }

    return [...prefixMatches, ...containsMatches].slice(0, 80);
  }, [options, value]);

  const selectDrug = (drug: Drug) => {
    const ar = (drug.trade_name_ar || '').trim();
    const en = (drug.trade_name_en || '').trim();
    const displayValue = ar && en && ar !== en ? `${ar} (${en})` : ar || en;
    onChange(displayValue);
    setOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'Escape') {
      setOpen(false);
      setHighlightedIndex(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? -1 : Math.min(prev + 1, filteredOptions.length - 1)
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.max(prev - 1, -1));
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
      e.preventDefault();
      selectDrug(filteredOptions[highlightedIndex]);
    }
  };

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-bold text-slate-700 dark:text-slate-300">
          {label}
        </label>
        {headerAction}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlightedIndex(-1);
          }}
          placeholder={placeholder}
          required={required}
          className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 pr-9 pl-14 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-teal-500"
        />

        <div className="absolute left-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {value.trim() && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(true);
                setHighlightedIndex(-1);
              }}
              aria-label="مسح اسم الدواء"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((cur) => !cur)}
            aria-label="عرض قائمة الأدوية"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_44px_-12px_rgba(15,23,42,0.22)] dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/90 px-3.5 py-2 text-[11px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
            <span>
              {value.trim()
                ? `نتائج مطابقة: ${filteredOptions.length}`
                : `قاعدة الأدوية المسجلة (${options.length} دواء)`}
            </span>
            <span className="text-teal-700 dark:text-teal-400">اختر أو اكتب أي دواء يدوياً</span>
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {value.trim() && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-between gap-2 bg-emerald-50/70 px-3.5 py-2.5 text-right text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
              >
                <span className="truncate">استخدام الاسم المكتوب: «{value.trim()}»</span>
                <span className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  إدخال حر
                </span>
              </button>
            )}

            {filteredOptions.length === 0 ? (
              <div className="px-4 py-4 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                <p className="font-bold text-slate-700 dark:text-slate-200">
                  لم يُعثر على «{value.trim()}» في القائمة المحلية
                </p>
                <p className="mt-0.5">
                  يمكنك المتابعة والضغط على زر «فحص الأمان والتعارض» وسيقوم الذكاء الاصطناعي بفحصه مباشرة.
                </p>
              </div>
            ) : (
              filteredOptions.map((drug, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${drug.id}-${drug.trade_name_en}`}
                    type="button"
                    role="option"
                    aria-selected={isHighlighted}
                    onClick={() => selectDrug(drug)}
                    className={`flex w-full items-start justify-between gap-2.5 px-3.5 py-2.5 text-right transition-colors ${
                      isHighlighted
                        ? 'bg-teal-50 dark:bg-teal-950/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                        <Pill className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-xs font-extrabold text-slate-900 dark:text-white">
                          {drug.trade_name_ar}
                        </p>
                        <p
                          className="truncate font-mono-num text-[11px] font-semibold text-teal-700 dark:text-teal-400"
                          dir="ltr"
                        >
                          {drug.trade_name_en}
                        </p>
                        {(drug.active_ingredient || drug.strength) && (
                          <p className="truncate text-[10px] text-slate-500 dark:text-slate-400" dir="ltr">
                            {drug.active_ingredient}
                            {drug.strength ? ` · ${drug.strength}` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const DrugInteractionChecker: React.FC<DrugInteractionCheckerProps> = ({
  catalogDrugs,
  initialDrugA,
  compact = false,
  onBeforeCheck,
}) => {
  const [drugA, setDrugA] = useState(initialDrugA || '');
  const [drugB, setDrugB] = useState('');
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
    if (catalogDrugs.length >= 100 || fallbackCatalog.length > 0) return;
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

  const suggestionSource = useMemo(() => {
    const merged = [...catalogDrugs, ...fallbackCatalog];
    const seen = new Set<string>();
    const unique: Drug[] = [];
    for (const d of merged) {
      const key = `${d.id}|${(d.trade_name_en || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(d);
    }
    return unique;
  }, [catalogDrugs, fallbackCatalog]);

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
      const allCatalog = suggestionSource.length > 0 ? suggestionSource : await loadStaticEgyptianDrugs();
      const contextParts: string[] = [];
      const seenIds = new Set<number>();

      const expandedTerms = activeDrugsList.flatMap((term) => [
        term,
        ...term
          .split(/[()—-]/)
          .map((part) => part.trim())
          .filter((part) => part.length >= 2),
      ]);

      for (const term of expandedTerms) {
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
      className={`overflow-visible rounded-3xl border border-slate-200/90 bg-white shadow-[0_4px_24px_-8px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900 ${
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
              اختر من قاعدة الأدوية أو اكتب أي دواء يدوياً لفحص الأمان والتداخلات الدوائية بالذكاء الاصطناعي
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

      <form onSubmit={handleCheck} className="mt-5 space-y-4">
        <div className={`grid grid-cols-1 gap-3.5 ${showThirdDrug ? 'md:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <DrugCombobox
            id="interaction-drug-a"
            label="الدواء الأول:"
            value={drugA}
            onChange={setDrugA}
            placeholder="اكتب أو اختر الدواء الأول..."
            options={suggestionSource}
            required
          />

          <DrugCombobox
            id="interaction-drug-b"
            label="الدواء الثاني:"
            value={drugB}
            onChange={setDrugB}
            placeholder="اكتب أو اختر الدواء الثاني..."
            options={suggestionSource}
            required
          />

          {showThirdDrug && (
            <DrugCombobox
              id="interaction-drug-c"
              label="الدواء الثالث (اختياري):"
              value={drugC}
              onChange={setDrugC}
              placeholder="اكتب أو اختر الدواء الثالث..."
              options={suggestionSource}
              headerAction={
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
              }
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {!showThirdDrug && (
              <button
                type="button"
                onClick={() => setShowThirdDrug(true)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-dashed border-teal-400 bg-teal-50/70 px-3.5 py-1.5 font-bold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة دواء ثالث</span>
              </button>
            )}

            {(drugA || drugB || drugC) && (
              <button
                type="button"
                onClick={() => {
                  setDrugA('');
                  setDrugB('');
                  setDrugC('');
                  setResult(null);
                  setError(null);
                }}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
                <span>تفريغ الحقول</span>
              </button>
            )}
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
        <GeminiErrorAlert
          error={error}
          className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        />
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
                    <strong className="font-mono-num">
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
