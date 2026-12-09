import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Baby,
  Bell,
  BellOff,
  BellRing,
  BookOpen,
  Building2,
  Camera,
  Clock,
  FileDown,
  FileText,
  FlaskConical,
  Globe,
  Heart,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Pill,
  Printer,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Drug, HybridDrugRecord, MonetizationSettings, PillReminder } from '../types.ts';
import { downloadDrugLeafletPdf } from '../utils/leafletPdf.ts';
import { formatRemainingAr } from '../utils/pillReminder.ts';
import { buildWhatsAppDrugShareUrl } from '../utils/shareDrug.ts';
import {
  isVoiceSearchSupported,
  startVoiceSearch,
  type VoiceSearchController,
  type VoiceSearchLang,
} from '../utils/voiceSearch.ts';
import { AdSlot } from './AdSlot.tsx';
import { DrugLeafletModal, toLeafletTarget, type LeafletTargetDrug } from './DrugLeafletModal.tsx';
import { DrugVisual, classifyDosageForm } from './DrugVisual.tsx';
import { MobileInstallBanner } from './MobileInstallBanner.tsx';

interface CatalogViewProps {
  drugs: Drug[];
  allDrugs?: Drug[];
  didYouMeanDrugs: Drug[];
  globalDrugs: HybridDrugRecord[];
  aiFallbackDrug: HybridDrugRecord | null;
  hybridNotices: string[];
  loading: boolean;
  globalSearching: boolean;
  error: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  dosageFormFilter: string;
  onDosageFormChange: (form: string) => void;
  manufacturerFilter: string;
  onManufacturerChange: (mfg: string) => void;
  dosageForms: string[];
  manufacturers: string[];
  favoriteIds: number[];
  showFavoritesOnly: boolean;
  onToggleFavoritesFilter: () => void;
  onShowAllDrugs: () => void;
  onToggleFavorite: (id: number) => void;
  reminders: Record<number, PillReminder>;
  onSetReminder: (drug: Drug, intervalHours: number) => void;
  onCancelReminder: (drugId: number) => void;
  onSelectDrug: (id: number) => void;
  onSelectHybridDrug: (record: HybridDrugRecord) => void;
  onForceGlobalSearch: () => void;
  onOpenScanner: () => void;
  onOpenPrescriptionReader: () => void;
  onOpenPediatricCalculator: () => void;
  onOpenInteractionChecker: () => void;
  onOpenLabReader: () => void;
  onOpenMedicalRadar: () => void;
  onOpenPwaGuide: () => void;
  blogDownloadUrl: string;
  onResetFilters: () => void;
  monetization: Omit<MonetizationSettings, 'admob_app_id' | 'admob_banner_unit_id' | 'updated_at'>;
  onBeforeOpenLeaflet?: () => boolean;
  onAfterCloseLeaflet?: () => void;
}

function getDosageBadgeStyle(form: string): string {
  const category = classifyDosageForm(form);
  switch (category) {
    case 'capsules':
      return 'bg-orange-600/95 text-white';
    case 'syrup':
      return 'bg-emerald-600/95 text-white';
    case 'injection':
      return 'bg-purple-600/95 text-white';
    case 'topical':
      return 'bg-teal-600/95 text-white';
    case 'drops_spray':
      return 'bg-sky-600/95 text-white';
    default:
      return 'bg-blue-600/95 text-white';
  }
}

function normalizeClientFuzzyText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeClientLevenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const lenA = a.length;
  const lenB = b.length;
  const prev = new Array<number>(lenB + 1);
  const curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;
  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= lenB; j++) prev[j] = curr[j];
  }
  const maxLen = Math.max(lenA, lenB);
  return maxLen === 0 ? 1 : (maxLen - prev[lenB]) / maxLen;
}

function scoreClientDidYouMean(drug: Drug, rawQuery: string): number {
  const normQ = normalizeClientFuzzyText(rawQuery);
  if (normQ.length < 2) return 0;
  const qTokens = normQ.split(' ').filter((t) => t.length >= 2);
  const fields = [
    normalizeClientFuzzyText(drug.trade_name_ar),
    normalizeClientFuzzyText(drug.trade_name_en),
    normalizeClientFuzzyText(drug.active_ingredient),
    normalizeClientFuzzyText(drug.scientific_name),
  ].filter(Boolean);

  let best = 0;
  for (const f of fields) {
    best = Math.max(best, computeClientLevenshteinSimilarity(normQ, f));
    for (const fw of f.split(' ').filter((w) => w.length >= 2)) {
      best = Math.max(best, computeClientLevenshteinSimilarity(normQ, fw));
      for (const qt of qTokens) {
        best = Math.max(best, computeClientLevenshteinSimilarity(qt, fw));
      }
    }
  }
  return best;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  drugs,
  allDrugs,
  didYouMeanDrugs,
  globalDrugs,
  aiFallbackDrug,
  hybridNotices,
  loading,
  globalSearching,
  error,
  searchQuery,
  onSearchChange,
  dosageFormFilter,
  onDosageFormChange,
  manufacturerFilter,
  onManufacturerChange,
  dosageForms,
  manufacturers,
  favoriteIds,
  showFavoritesOnly,
  onToggleFavoritesFilter,
  onShowAllDrugs,
  onToggleFavorite,
  reminders,
  onSetReminder,
  onCancelReminder,
  onSelectDrug,
  onSelectHybridDrug,
  onForceGlobalSearch,
  onOpenScanner,
  onOpenPrescriptionReader,
  onOpenPediatricCalculator,
  onOpenInteractionChecker,
  onOpenLabReader,
  onOpenMedicalRadar,
  onOpenPwaGuide,
  blogDownloadUrl,
  onResetFilters,
  monetization,
  onBeforeOpenLeaflet,
  onAfterCloseLeaflet,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const [openReminderDrugId, setOpenReminderDrugId] = useState<number | null>(null);
  const [openAltsDrugId, setOpenAltsDrugId] = useState<number | null>(null);
  const [showCheapestModal, setShowCheapestModal] = useState(false);
  const [altSearchTerm, setAltSearchTerm] = useState('');
  const [leafletModalTarget, setLeafletModalTarget] = useState<LeafletTargetDrug | null>(null);
  const [leafletAutoPrint, setLeafletAutoPrint] = useState(false);
  const [downloadingPdfKey, setDownloadingPdfKey] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const voiceSupported = useMemo(() => isVoiceSearchSupported(), []);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceSearchLang>('ar-EG');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceControllerRef = useRef<VoiceSearchController | null>(null);

  useEffect(() => {
    return () => {
      voiceControllerRef.current?.abort();
      voiceControllerRef.current = null;
    };
  }, []);

  const startVoiceWithLang = (targetLang: VoiceSearchLang) => {
    voiceControllerRef.current?.abort();
    voiceControllerRef.current = null;
    setVoiceError(null);

    const controller = startVoiceSearch({
      lang: targetLang,
      onStart: () => {
        setVoiceListening(true);
      },
      onInterim: (cleanedText) => {
        if (cleanedText) {
          onSearchChange(cleanedText);
        }
      },
      onResult: (cleanedText) => {
        if (cleanedText) {
          onSearchChange(cleanedText);
        }
      },
      onError: (err) => {
        if (err.status !== 'aborted') {
          setVoiceError(err.messageAr);
        }
      },
      onEnd: () => {
        setVoiceListening(false);
        voiceControllerRef.current = null;
      },
    });

    voiceControllerRef.current = controller;
  };

  const handleToggleVoiceSearch = () => {
    if (voiceListening) {
      voiceControllerRef.current?.stop();
      return;
    }
    startVoiceWithLang(voiceLang);
  };

  const handleToggleVoiceLang = () => {
    const nextLang: VoiceSearchLang = voiceLang === 'ar-EG' ? 'en-US' : 'ar-EG';
    setVoiceLang(nextLang);
    setVoiceError(null);
    if (voiceListening) {
      startVoiceWithLang(nextLang);
    }
  };

  const openLeafletModal = (target: LeafletTargetDrug, autoPrint = false) => {
    if (onBeforeOpenLeaflet && !onBeforeOpenLeaflet()) return;
    setLeafletAutoPrint(autoPrint);
    setLeafletModalTarget(target);
  };

  const handleDownloadPdfForTarget = async (target: LeafletTargetDrug, key: string) => {
    if (downloadingPdfKey) return;
    if (onBeforeOpenLeaflet && !onBeforeOpenLeaflet()) return;
    setDownloadingPdfKey(key);
    setPdfNotice(null);
    try {
      const savedName = await downloadDrugLeafletPdf(target);
      setPdfNotice({ type: 'success', text: `تم تنزيل ملف النشرة بنجاح (${savedName})` });
      setTimeout(() => setPdfNotice(null), 4000);
    } catch (err) {
      setPdfNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تصدير النشرة بصيغة PDF حالياً.',
      });
    } finally {
      setDownloadingPdfKey(null);
    }
  };

  const handleHeroSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      searchInputRef.current?.focus();
      return;
    }
    onForceGlobalSearch();
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const displayedLocalDrugs = useMemo(
    () => (showFavoritesOnly ? drugs.filter((d) => favoriteSet.has(d.id)) : drugs),
    [drugs, showFavoritesOnly, favoriteSet]
  );

  const sourceCatalog = allDrugs && allDrugs.length > 0 ? allDrugs : drugs;
  const alternativeSuggestions = useMemo(() => {
    const q = altSearchTerm.trim().toLowerCase();
    const list = q
      ? sourceCatalog.filter(
          (d) =>
            d.trade_name_ar.toLowerCase().includes(q) ||
            d.trade_name_en.toLowerCase().includes(q) ||
            d.active_ingredient.toLowerCase().includes(q) ||
            (d.alternatives || []).some((a) => a.toLowerCase().includes(q))
        )
      : sourceCatalog;
    return list.slice(0, 10);
  }, [sourceCatalog, altSearchTerm]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || dosageFormFilter !== 'all' || manufacturerFilter !== 'all' || showFavoritesOnly
  );
  const quickForms = useMemo(() => ['all', ...dosageForms.slice(0, 6)], [dosageForms]);
  const qualifiedDidYouMeanDrugs = useMemo(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    return didYouMeanDrugs.filter((d) => scoreClientDidYouMean(d, q) >= 0.65);
  }, [didYouMeanDrugs, searchQuery]);
  const totalCount = displayedLocalDrugs.length + globalDrugs.length + (aiFallbackDrug ? 1 : 0);

  const shareOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const appShareMessage = `اكتشف تطبيق «فهرس الدواء المصري - الدليل الصيدلاني الذكي» للاطلاع على النشرات الطبية الداخلية الكاملة، البدائل، قارئ الروشتات بالذكاء الاصطناعي، ومنبه الجرعات:\n${shareOrigin}`;
  const shareWhatsAppUrl = `https://wa.me/?text=${encodeURIComponent(appShareMessage)}`;
  const shareFacebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
    shareOrigin || 'https://magid-nemr.blogspot.com/2026/12/blog-post_08.html'
  )}`;

  return (
    <div className="space-y-7">
      {/* Smart Mobile APK Download Banner */}
      <MobileInstallBanner blogDownloadUrl={blogDownloadUrl} />

      {/* Top Responsive Ad Banner (Admin Controlled) */}
      <AdSlot
        enabled={monetization.ads_enabled}
        clientId={monetization.adsense_client_id}
        slotId={monetization.adsense_slot_home}
        label="إعلان أعلى الفهرس"
      />

      {/* 1. Royal Emerald & Deep Teal Glassmorphism Hero + Elevated White Search Bar */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#022c22] via-[#065f46] to-[#0f766e] p-5 text-white shadow-[0_24px_60px_-20px_rgba(2,44,34,0.55)] sm:p-8 lg:p-10">
        {/* Subtle Medical Geometric Pattern Background */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="medical-hex-grid" width="56" height="56" patternUnits="userSpaceOnUse">
              <path
                d="M28 4 L48 16 L48 40 L28 52 L8 40 L8 16 Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <path
                d="M28 21 V35 M21 28 H35"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#medical-hex-grid)" />
        </svg>

        {/* Soft Ambient Radial Lighting */}
        <div className="pointer-events-none absolute -top-24 -right-20 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-8 h-72 w-72 rounded-full bg-teal-300/15 blur-3xl" />

        {/* Glassmorphism Inner Surface */}
        <div className="relative rounded-2xl border border-white/15 bg-white/[0.07] p-5 backdrop-blur-md shadow-inner sm:p-7">
          <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
            <div className="max-w-3xl">
              <h1 className="font-display text-2xl font-extrabold leading-snug text-white sm:text-3xl lg:text-4xl [text-wrap:balance]">
                دليلك الطبي الذكي
              </h1>
            </div>

            <div className="hidden lg:flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 backdrop-blur-sm">
              <img src="/pwa-192x192.png" alt="شعار فهرس الدواء" className="h-12 w-12 rounded-xl shadow-md ring-1 ring-white/30" />
              <div className="text-right">
                <p className="font-display text-sm font-extrabold text-white">أدوية مصر والعالم</p>
                <p className="text-[11px] text-emerald-200">نشرات طبية شاملة ومثائل دقيقة</p>
              </div>
            </div>
          </div>

          {/* Split Hero Search Bar: Elevated [Input + Search Button] + Independent Camera Scan Button */}
          <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-stretch">
            <form
              onSubmit={handleHeroSearchSubmit}
              role="search"
              aria-label="بحث سريع في فهرس الدواء"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-white p-1.5 shadow-[0_20px_50px_-15px_rgba(2,44,34,0.55)] ring-1 ring-white/95 sm:p-2 dark:bg-slate-900 dark:ring-slate-700"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-teal-700 dark:text-teal-400" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="ابحث عن دواء..."
                  aria-label="ابحث عن دواء"
                  className="h-11 w-full min-w-0 rounded-xl bg-transparent pr-11 pl-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:h-12 dark:text-white"
                />
              </div>

              {voiceSupported && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={handleToggleVoiceLang}
                    title={
                      voiceLang === 'ar-EG'
                        ? 'لغة الإملاء: العربية (اضغط للتبديل للإنجليزية)'
                        : 'لغة الإملاء: الإنجليزية (اضغط للتبديل للعربية)'
                    }
                    aria-label={
                      voiceLang === 'ar-EG'
                        ? 'تبديل لغة الإملاء الصوتي إلى الإنجليزية'
                        : 'تبديل لغة الإملاء الصوتي إلى العربية'
                    }
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-extrabold text-slate-700 transition-colors hover:border-teal-400 hover:text-teal-800 whitespace-nowrap sm:h-10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <span className={voiceLang === 'ar-EG' ? 'text-teal-700 dark:text-teal-400' : 'opacity-45'}>ع</span>
                    <span className="opacity-35">/</span>
                    <span className={voiceLang === 'en-US' ? 'text-teal-700 dark:text-teal-400' : 'opacity-45'}>EN</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleVoiceSearch}
                    aria-pressed={voiceListening}
                    title={voiceListening ? 'إيقاف الإملاء الصوتي' : 'بحث بالإملاء الصوتي'}
                    aria-label={voiceListening ? 'إيقاف الإملاء الصوتي' : 'بحث بالإملاء الصوتي'}
                    className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 sm:h-11 sm:w-11 ${
                      voiceListening
                        ? 'bg-red-50 text-red-600 ring-2 ring-red-400 dark:bg-red-950/70 dark:text-red-400'
                        : 'bg-teal-50/90 text-teal-700 hover:bg-teal-100 dark:bg-slate-800 dark:text-teal-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {voiceListening ? (
                      <>
                        <span className="pointer-events-none absolute inset-0 animate-ping rounded-xl bg-red-400/25" />
                        <MicOff className="relative h-4 w-4 sm:h-5 sm:w-5" />
                      </>
                    ) : (
                      <Mic className="h-4 w-4 sm:h-5 sm:w-5" />
                    )}
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={globalSearching}
                className="btn-3d-royal inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold disabled:opacity-70 sm:h-12 sm:gap-2 sm:px-6 sm:text-sm whitespace-nowrap"
              >
                {globalSearching ? (
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                ) : (
                  <Search className="h-4 w-4 shrink-0" />
                )}
                <span>بحث</span>
              </button>
            </form>

            <button
              type="button"
              onClick={onOpenScanner}
              className="btn-3d-emerald inline-flex h-13 w-full shrink-0 items-center justify-center gap-2.5 rounded-2xl px-6 text-xs font-extrabold lg:h-auto lg:w-auto sm:text-sm whitespace-nowrap"
            >
              <Camera className="h-5 w-5 shrink-0" />
              <span>مسح عبوة أو روشتة</span>
            </button>
          </div>

          {voiceListening && (
            <div
              role="status"
              aria-live="polite"
              className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-300/40 bg-emerald-950/45 px-3.5 py-2 text-xs font-bold text-emerald-100 backdrop-blur-xs"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-400" />
                <span>
                  جاري الاستماع الآن ({voiceLang === 'ar-EG' ? 'العربية' : 'EN'})... انطق اسم الدواء
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleVoiceSearch}
                className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-white/25"
              >
                إيقاف
              </button>
            </div>
          )}

          {!voiceListening && voiceError && (
            <div
              role="alert"
              className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-300/40 bg-amber-950/45 px-3.5 py-2 text-xs font-semibold text-amber-100 backdrop-blur-xs"
            >
              <span>{voiceError}</span>
              <button
                type="button"
                onClick={() => setVoiceError(null)}
                aria-label="إغلاق التنبيه"
                className="shrink-0 rounded-lg p-1 text-amber-200 hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Share & Trust Row */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-emerald-100/90">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>بيانات مرجعية موثوقة · يتطلب صرف العلاج مراجعة الصيدلي أو الطبيب</span>
            </div>
            <div className="flex items-center gap-2.5">
              <a
                href={shareWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="مشاركة عبر واتساب"
                aria-label="مشاركة عبر واتساب"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/25 bg-white/10 text-white backdrop-blur-xs transition-all duration-150 hover:scale-105 hover:border-[#25D366]/70 hover:bg-[#25D366]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5"
                >
                  <path
                    fill="#25D366"
                    d="M12 2a10 10 0 0 0-8.54 15.2L2 22l4.94-1.4A10 10 0 1 0 12 2Z"
                  />
                  <path
                    fill="#ffffff"
                    d="M16.58 14.43c-.22-.11-1.3-.64-1.5-.71-.2-.07-.35-.11-.5.11-.14.22-.57.71-.7.86-.13.15-.26.17-.48.06-.22-.11-.93-.34-1.78-1.1-.66-.59-1.1-1.31-1.23-1.53-.13-.22-.01-.34.1-.45.1-.1.22-.26.33-.39.11-.13.15-.22.22-.37.07-.15.04-.28-.02-.39-.06-.11-.5-1.2-.68-1.64-.18-.43-.36-.37-.5-.38h-.43c-.15 0-.39.06-.59.28-.2.22-.77.75-.77 1.84s.79 2.13.9 2.28c.11.15 1.56 2.38 3.77 3.34.53.23.94.36 1.26.47.53.17 1.01.14 1.39.09.42-.06 1.3-.53 1.48-1.04.18-.52.18-.96.13-1.05-.06-.09-.2-.15-.42-.26Z"
                  />
                </svg>
                <span className="pointer-events-none absolute -top-1 -left-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-slate-800 shadow-xs ring-1 ring-black/10">
                  <Share2 className="h-2.5 w-2.5" />
                </span>
              </a>

              <a
                href={shareFacebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="مشاركة عبر فيسبوك"
                aria-label="مشاركة عبر فيسبوك"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/25 bg-white/10 text-white backdrop-blur-xs transition-all duration-150 hover:scale-105 hover:border-[#1877F2]/70 hover:bg-[#1877F2]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5"
                >
                  <circle cx="12" cy="12" r="10" fill="#1877F2" />
                  <path
                    fill="#ffffff"
                    d="M15.12 12.75l.46-2.97h-2.85V7.85c0-.81.4-1.6 1.67-1.6h1.3V3.72s-1.18-.2-2.3-.2c-2.35 0-3.88 1.42-3.88 4v2.26H6.92v2.97h2.6v7.18a10.4 10.4 0 0 0 3.21 0v-7.18h2.39Z"
                  />
                </svg>
                <span className="pointer-events-none absolute -top-1 -left-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-slate-800 shadow-xs ring-1 ring-black/10">
                  <Share2 className="h-2.5 w-2.5" />
                </span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Unified Crisp-White Medical Service Cards Grid */}
      <section aria-label="الوصول السريع للخدمات الذكية">
        <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-3">
          {/* Card 1: AI Prescription Reader */}
          <button
            type="button"
            onClick={onOpenPrescriptionReader}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-teal-400/70 sm:p-6 dark:hover:border-teal-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-50 via-teal-50 to-emerald-100 text-teal-700 ring-1 ring-teal-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-emerald-950/80 dark:to-teal-900/60 dark:text-emerald-300 dark:ring-teal-800/60">
              <FileText className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-teal-700 sm:text-base dark:text-white dark:group-hover:text-teal-400">
                قارئ الروشتات بالذكاء الاصطناعي
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                صوّر الروشتة لقراءة الأدوية والنشرات الطبية والبدائل فوراً
              </p>
            </div>
          </button>

          {/* Card 2: Exact Ingredient Equivalents */}
          <button
            type="button"
            onClick={() => setShowCheapestModal(true)}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-amber-400/70 sm:p-6 dark:hover:border-amber-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100 text-amber-700 ring-1 ring-amber-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-amber-950/80 dark:to-orange-900/60 dark:text-amber-300 dark:ring-amber-800/60">
              <ArrowLeftRight className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-amber-700 sm:text-base dark:text-white dark:group-hover:text-amber-400">
                البدائل والمثائل المتطابقة
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                اكتشف الأدوية التي تحتوي على نفس المادة الفعالة بدقة
              </p>
            </div>
          </button>

          {/* Card 3: Pill Reminder */}
          <button
            type="button"
            onClick={() => {
              if (!showFavoritesOnly) onToggleFavoritesFilter();
              setTimeout(() => {
                resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 120);
            }}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-sky-400/70 sm:p-6 dark:hover:border-sky-500/60"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-50 via-cyan-50 to-blue-100 text-sky-700 ring-1 ring-sky-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-sky-950/80 dark:to-blue-900/60 dark:text-sky-300 dark:ring-sky-800/60">
                <BellRing className="h-6 w-6" />
              </div>
              {Object.keys(reminders).length > 0 && (
                <span className="font-mono-num text-xs font-bold text-sky-700 dark:text-sky-400">
                  {Object.keys(reminders).length} نشط
                </span>
              )}
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-sky-700 sm:text-base dark:text-white dark:group-hover:text-sky-400">
                منبّه مواعيد الجرعات
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                تذكير صوتي كل 6 أو 8 أو 12 ساعة أو مرة يومياً لأدويتك
              </p>
            </div>
          </button>

          {/* Card 4: Pediatric Weight-Based Calculator */}
          <button
            type="button"
            onClick={onOpenPediatricCalculator}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-rose-400/70 sm:p-6 dark:hover:border-rose-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-50 via-pink-50 to-rose-100 text-rose-700 ring-1 ring-rose-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-rose-950/80 dark:to-pink-900/60 dark:text-rose-300 dark:ring-rose-800/60">
              <Baby className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-rose-700 sm:text-base dark:text-white dark:group-hover:text-rose-400">
                حاسبة جرعات الأطفال
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                حساب الجرعة الاسترشادية بالمليلتر حسب وزن الطفل
              </p>
            </div>
          </button>

          {/* Card 5: Drug-Drug Interaction Checker */}
          <button
            type="button"
            onClick={onOpenInteractionChecker}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-red-400/70 sm:p-6 dark:hover:border-red-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-red-50 via-rose-50 to-red-100 text-red-700 ring-1 ring-red-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-red-950/80 dark:to-rose-900/60 dark:text-red-300 dark:ring-red-800/60">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-red-700 sm:text-base dark:text-white dark:group-hover:text-red-400">
                فحص تعارض الأدوية
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                اكتشف التداخلات الدوائية ودرجة الخطورة بين دواءين أو 3 أدوية
              </p>
            </div>
          </button>

          {/* Card 6: Unified Medical Radar */}
          <button
            type="button"
            onClick={onOpenMedicalRadar}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-teal-400/70 sm:p-6 dark:hover:border-teal-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-50 via-cyan-50 to-emerald-100 text-teal-700 ring-1 ring-teal-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-teal-950/80 dark:to-cyan-900/60 dark:text-teal-300 dark:ring-teal-800/60">
              <MapPin className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-teal-700 sm:text-base dark:text-white dark:group-hover:text-teal-400">
                أقرب خدمة طبية (الرادار الطبي 3D)
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                أقرب 20 صيدلية ومعمل ومستشفى في نطاق 5 كم بخرائط ثلاثية الأبعاد
              </p>
            </div>
          </button>

          {/* Card 7: Smart Lab Reader (Uniform Card Dimensions) */}
          <button
            type="button"
            onClick={onOpenLabReader}
            className="card-tactile group flex h-full flex-col justify-between rounded-2xl p-5 text-right hover:border-cyan-400/70 sm:p-6 dark:hover:border-cyan-500/60"
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-50 via-sky-50 to-teal-100 text-cyan-700 ring-1 ring-cyan-200/70 transition-transform duration-200 group-hover:scale-105 dark:from-cyan-950/80 dark:to-teal-900/60 dark:text-cyan-300 dark:ring-cyan-800/60">
              <FlaskConical className="h-6 w-6" />
            </div>
            <div className="mt-4">
              <h2 className="font-display text-sm font-extrabold text-slate-900 transition-colors group-hover:text-cyan-700 sm:text-base dark:text-white dark:group-hover:text-cyan-400">
                قارئ التحاليل الطبية الذكي
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                صوّر ورقة التحليل لاستخراج القيم والمعدل الطبيعي وشرح كل تحليل بدقة
              </p>
            </div>
          </button>
        </div>
      </section>

      <div ref={resultsRef} className="scroll-mt-24 space-y-5">
        {/* Filter Bar — Shown only when search or filter is active */}
        {hasActiveFilters && (
          <section
            aria-label="تصفية النتائج"
            className="flex flex-col gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-center md:justify-between dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {quickForms.map((form) => {
                const active = dosageFormFilter === form;
                return (
                  <button
                    key={form}
                    type="button"
                    onClick={() => onDosageFormChange(form)}
                    className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {form === 'all' ? 'جميع الأشكال الدوائية' : form}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => (showFavoritesOnly ? onShowAllDrugs() : onToggleFavoritesFilter())}
                className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  showFavoritesOnly
                    ? 'border-rose-500 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${showFavoritesOnly || favoriteIds.length > 0 ? 'fill-rose-500 text-rose-500' : ''}`}
                />
                <span>أدويتي</span>
                <span className="font-mono-num">({favoriteIds.length})</span>
              </button>

              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-slate-400" />
                <select
                  value={manufacturerFilter}
                  onChange={(e) => onManufacturerChange(e.target.value)}
                  aria-label="تصفية حسب الشركة المصنعة"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">كل الشركات المصنعة</option>
                  {manufacturers.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {searchQuery.trim().length >= 2 && (
                <button
                  type="button"
                  onClick={onForceGlobalSearch}
                  disabled={globalSearching}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{globalSearching ? 'جاري البحث عالمياً...' : 'توسيع البحث في القواعد الدوائية العالمية'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>إعادة ضبط</span>
              </button>
            </div>
          </section>
        )}

      {/* Smart Fuzzy Search / Did You Mean Suggestion Banner (>= 0.65 similarity only) */}
      {hasActiveFilters && qualifiedDidYouMeanDrugs.length > 0 && (
        <section
          aria-label="التصحيح التلقائي الذكي"
          className="rounded-2xl border border-amber-300 bg-amber-50/90 p-5 shadow-xs dark:border-amber-800 dark:bg-amber-950/40"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-base font-extrabold text-amber-950 dark:text-amber-200">
                  هل تقصد:
                </p>
                <button
                  type="button"
                  onClick={() => onSearchChange(qualifiedDidYouMeanDrugs[0].trade_name_ar)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-1 font-display text-sm font-extrabold text-teal-800 shadow-xs transition-transform active:scale-95 hover:bg-teal-50 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-300"
                >
                  <span>{qualifiedDidYouMeanDrugs[0].trade_name_ar}</span>
                  <span className="font-mono-num text-xs opacity-75" dir="ltr">
                    ({qualifiedDidYouMeanDrugs[0].trade_name_en})
                  </span>
                </button>
                <span className="font-display text-base font-extrabold text-amber-950 dark:text-amber-200">؟</span>
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                لم نجد تطابقاً حرفياً لـ «{searchQuery}» — اضغط على الاسم الصحيح أعلاه أو تصفح أقرب {qualifiedDidYouMeanDrugs.length} أدوية مشابهة فوراً:
              </p>
            </div>
            {globalDrugs.length === 0 && !aiFallbackDrug && (
              <button
                type="button"
                onClick={onForceGlobalSearch}
                disabled={globalSearching}
                className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                تحليل الاسم بالذكاء الاصطناعي
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {qualifiedDidYouMeanDrugs.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-amber-200 bg-white p-3.5 text-right transition-colors hover:border-teal-600 dark:border-amber-900/70 dark:bg-slate-900"
              >
                <button
                  type="button"
                  onClick={() => onSelectDrug(item.id)}
                  className="min-w-0 text-right focus:outline-none"
                >
                  <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {item.trade_name_ar}
                  </p>
                  <p className="truncate font-mono-num text-[11px] text-slate-500" dir="ltr">
                    {item.trade_name_en}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {item.active_ingredient}
                  </p>
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openLeafletModal(toLeafletTarget(item), false)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-teal-700 via-emerald-700 to-teal-600 px-2.5 text-[11px] font-bold text-white whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0" />
                    <span>قراءة النشرة الداخلية الكاملة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openLeafletModal(toLeafletTarget(item), true)}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5 shrink-0" />
                    <span>طباعة النشرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadPdfForTarget(toLeafletTarget(item), `did-${item.id}`)}
                    disabled={downloadingPdfKey === `did-${item.id}`}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 text-[11px] font-bold text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 whitespace-nowrap disabled:opacity-60"
                  >
                    {downloadingPdfKey === `did-${item.id}` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <FileDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>حفظ النشرة PDF</span>
                  </button>
                </div>
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-800 dark:text-teal-300">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hybrid Notices */}
      {hasActiveFilters &&
        hybridNotices.map((notice, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {notice}
          </div>
        ))}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      {!hasActiveFilters ? (
        <section
          aria-label="بداية البحث في فهرس الدواء"
          className="rounded-3xl border border-teal-200/75 bg-gradient-to-br from-white via-emerald-50/45 to-teal-50/60 p-7 text-center shadow-[0_14px_36px_-16px_rgba(6,95,70,0.16)] sm:p-10 dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/30"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-700 to-emerald-600 text-white shadow-md">
            <Search className="h-6 w-6" />
          </div>
          <h2 className="font-display mt-4 text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
            اكتب اسم الدواء في خانة البحث بالأعلى أو امسح العلبة لعرض التفاصيل والبدائل
          </h2>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            ابدأ بكتابة أي حرف في خانة البحث لعرض الأدوية المطابقة وفلاتر التصفية فوراً
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                setTimeout(() => searchInputRef.current?.focus(), 200);
              }}
              className="btn-3d-royal inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold"
            >
              <Search className="h-4 w-4" />
              <span>ابدأ البحث الآن</span>
            </button>
            <button
              type="button"
              onClick={onOpenScanner}
              className="btn-3d-emerald inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold"
            >
              <Camera className="h-4 w-4" />
              <span>مسح عبوة أو باركود</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Results Header */}
          {(totalCount > 0 || qualifiedDidYouMeanDrugs.length === 0) && (
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                {showFavoritesOnly ? 'قائمة أدويتي المحفوظة: ' : 'النتائج المعروضة: '}
                <strong className="font-mono-num text-slate-900 dark:text-white">{totalCount}</strong> مستحضر دوائي
              </span>
              <span>اضغط على أي دواء لعرض النشرة الكاملة والبدائل</span>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-84 animate-pulse rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="h-40 w-full rounded-xl bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-4 h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-2 h-4 w-1/2 rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="mt-6 h-12 w-full rounded-xl bg-slate-100 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : totalCount === 0 && qualifiedDidYouMeanDrugs.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <Pill className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
              <h2 className="font-display mt-3 text-lg font-bold text-slate-900 dark:text-white">
                {showFavoritesOnly
                  ? 'قائمة «أدويتي» فارغة حالياً'
                  : searchQuery.trim()
                  ? `لم يُعثر على «${searchQuery.trim()}» في القائمة المحلية`
                  : 'لم يُعثر على نتائج مطابقة في القائمة المحلية'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                {showFavoritesOnly
                  ? 'اضغط على أيقونة القلب ❤️ في بطاقة أي دواء لحفظه هنا وضبط منبه مواعيد الجرعات له.'
                  : 'لم نعرض أدوية غير متطابقة حفاظاً على الدقة؛ يمكنك تحليل الاسم بالذكاء الاصطناعي أو مسح عبوة الدواء بالكاميرا.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {!showFavoritesOnly && searchQuery.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={onForceGlobalSearch}
                    disabled={globalSearching}
                    className="btn-3d-emerald inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold disabled:opacity-60"
                  >
                    {globalSearching ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    <span>{globalSearching ? 'جاري التحليل والبحث...' : 'تحليل الاسم بالذكاء الاصطناعي'}</span>
                  </button>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    إعادة ضبط البحث
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenScanner}
                  className="rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  بحث بالكاميرا والباركود
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {/* 3. Modern Healthcare Drug Cards */}
          {displayedLocalDrugs.length > 0 && (
            <div className="space-y-4">
              {globalDrugs.length > 0 && (
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  نتائج القاعدة المصرية المحلية
                </h2>
              )}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {displayedLocalDrugs.map((drug) => {
                  const isFav = favoriteSet.has(drug.id);
                  const activeReminder = reminders[drug.id];
                  const reminderPanelOpen = openReminderDrugId === drug.id;
                  const altsExpanded = openAltsDrugId === drug.id;
                  const waUrl = buildWhatsAppDrugShareUrl(drug, drug.alternatives);

                  return (
                      <article
                        key={drug.id}
                        className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/85 bg-white text-right shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] transition-all duration-200 hover:-translate-y-1 hover:border-teal-400/70 hover:shadow-[0_16px_32px_-12px_rgba(13,148,136,0.18)] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-500/50"
                      >
                      {/* Media Header with Smart Dosage-Form Visual or Real Box Image + Colored Badge */}
                      <div
                        onClick={() => onSelectDrug(drug.id)}
                        className="relative aspect-[16/10] w-full cursor-pointer overflow-hidden border-b border-slate-100 dark:border-slate-800"
                      >
                        <DrugVisual
                          imageUrl={drug.image_url}
                          dosageForm={drug.dosage_form}
                          alt={`${drug.trade_name_ar} - ${drug.trade_name_en}`}
                          size="card"
                          enableZoom={true}
                          drugPriceEgp={null}
                        />
                        {drug.dosage_form && (
                          <span
                            className={`pointer-events-none absolute top-3 right-3 rounded-lg px-2.5 py-1 text-[11px] font-bold shadow-sm backdrop-blur-xs ${getDosageBadgeStyle(
                              drug.dosage_form
                            )}`}
                          >
                            {drug.dosage_form}
                          </span>
                        )}
                      </div>

                      {/* Drug Name Header */}
                      <button
                        type="button"
                        onClick={() => onSelectDrug(drug.id)}
                        className="px-5 pt-4 pb-2.5 text-right focus:outline-none"
                      >
                        {drug.therapeutic_class && (
                          <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                            {drug.therapeutic_class}
                          </p>
                        )}
                        <h3 className="font-display mt-1 text-lg font-extrabold text-slate-900 group-hover:text-teal-700 dark:text-white dark:group-hover:text-teal-400">
                          {drug.trade_name_ar}
                        </h3>
                        <p className="font-mono-num text-xs font-semibold text-slate-500 dark:text-slate-400" dir="ltr">
                          {drug.trade_name_en}
                        </p>
                      </button>

                      {/* Prominent Action Row directly beneath the drug name before other details */}
                      <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
                        <button
                          type="button"
                          onClick={() => openLeafletModal(toLeafletTarget(drug), false)}
                          className="btn-3d-royal inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold whitespace-nowrap"
                        >
                          <BookOpen className="h-4 w-4 shrink-0" />
                          <span>قراءة النشرة الداخلية الكاملة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openLeafletModal(toLeafletTarget(drug), true)}
                          className="btn-3d-glass inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold whitespace-nowrap shrink-0"
                        >
                          <Printer className="h-3.5 w-3.5 shrink-0" />
                          <span>طباعة النشرة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdfForTarget(toLeafletTarget(drug), `local-${drug.id}`)}
                          disabled={downloadingPdfKey === `local-${drug.id}`}
                          className="btn-3d-glass inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border-teal-200 bg-teal-50/90 px-3 py-2 text-xs font-extrabold text-teal-900 dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200 whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          {downloadingPdfKey === `local-${drug.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                          ) : (
                            <FileDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>حفظ النشرة PDF</span>
                        </button>
                      </div>

                      {/* Active Ingredient & Official Price Medical Notice */}
                      <div className="space-y-2.5 px-5 pb-3">
                        <p dir="ltr" className="truncate text-right text-xs font-medium text-slate-700 dark:text-slate-200">
                          {drug.active_ingredient || drug.scientific_name}
                          {drug.strength ? ` · ${drug.strength}` : ''}
                        </p>
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-200/80 bg-gradient-to-l from-teal-50/90 to-emerald-50/60 px-3 py-2 dark:border-teal-900/70 dark:from-teal-950/50 dark:to-emerald-950/30">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-900 dark:text-teal-200">
                            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                          </div>
                          {drug.manufacturer && (
                            <span className="shrink-0 truncate max-w-[90px] text-[10px] text-slate-500 dark:text-slate-400">
                              {drug.manufacturer}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Expandable Alternatives Strip */}
                      {(altsExpanded || (drug.alternatives && drug.alternatives.length > 0 && showFavoritesOnly)) &&
                        drug.alternatives &&
                        drug.alternatives.length > 0 && (
                          <div className="px-5 pb-3">
                            <p className="mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              البدائل المتاحة (اضغط للبحث):
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {drug.alternatives.slice(0, 5).map((altName) => (
                                <button
                                  key={altName}
                                  type="button"
                                  onClick={() => {
                                    onShowAllDrugs();
                                    onSearchChange(altName);
                                  }}
                                  dir="ltr"
                                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 transition-colors hover:border-teal-600 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-950 dark:text-teal-400"
                                >
                                  {altName}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                      {/* Pill Reminder Bar (Inside My Drugs or when active/toggled) */}
                      {(isFav || activeReminder?.enabled || reminderPanelOpen) && (
                        <div className="mx-5 mb-3 rounded-xl border border-sky-200/80 bg-sky-50/70 p-2.5 text-[11px] dark:border-sky-900 dark:bg-sky-950/35">
                          {activeReminder?.enabled ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-sky-900 dark:text-sky-200">
                                <Clock className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" />
                                <span>
                                  كل {activeReminder.intervalHours} س ·{' '}
                                  <strong>{formatRemainingAr(activeReminder.nextDoseAt)}</strong>
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onCancelReminder(drug.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <BellOff className="h-3 w-3" />
                                <span>إيقاف</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-sky-900 dark:text-sky-200">منبّه الجرعة:</span>
                              <div className="flex flex-wrap gap-1">
                                {[6, 8, 12, 24].map((hrs) => (
                                  <button
                                    key={hrs}
                                    type="button"
                                    onClick={() => {
                                      onSetReminder(drug, hrs);
                                      setOpenReminderDrugId(null);
                                    }}
                                    className="rounded-md bg-white px-2 py-1 font-bold text-sky-800 shadow-xs hover:bg-sky-700 hover:text-white dark:bg-slate-900 dark:text-sky-300"
                                  >
                                    {hrs === 24 ? 'يومياً' : `كل ${hrs} س`}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Bottom Quick Action Strip: البدائل · حفظ في أدويتي · مشاركة واتساب */}
                      <div className="mt-auto grid grid-cols-3 gap-1.5 border-t border-slate-100 bg-slate-50/70 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                        <button
                          type="button"
                          onClick={() => {
                            if (drug.alternatives && drug.alternatives.length > 0) {
                              setOpenAltsDrugId((cur) => (cur === drug.id ? null : drug.id));
                            } else {
                              onSelectDrug(drug.id);
                            }
                          }}
                          className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg border font-bold transition-colors ${
                            altsExpanded
                              ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          <span>البدائل</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onToggleFavorite(drug.id);
                            if (!isFav) setOpenReminderDrugId(drug.id);
                          }}
                          className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg border font-bold transition-colors ${
                            isFav
                              ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                          <span>{isFav ? 'في أدويتي' : 'حفظ'}</span>
                        </button>

                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 font-bold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>واتساب</span>
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tier 2: Global OpenFDA & RxNorm Results */}
          {globalDrugs.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  نتائج الموسوعة الدوائية العالمية
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {globalDrugs.map((item) => (
                  <article
                    key={item.id}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-right shadow-sm transition-all hover:-translate-y-0.5 hover:border-teal-600/60 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectHybridDrug(item)}
                        className="w-full text-right focus:outline-none"
                      >
                        <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">{item.sourceLabel}</p>
                        <h3 className="font-display mt-1.5 text-lg font-bold text-slate-900 group-hover:text-teal-700 dark:text-white dark:group-hover:text-teal-400">
                          {item.trade_name_ar}
                        </h3>
                        <p className="font-mono-num text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                          {item.trade_name_en}
                        </p>
                      </button>

                      {/* Prominent Action Row directly under the drug name */}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openLeafletModal(toLeafletTarget(item), false)}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-teal-700 via-emerald-700 to-teal-600 px-3 py-2 text-xs font-extrabold text-white shadow-xs transition-colors hover:from-teal-800 hover:to-emerald-700 whitespace-nowrap"
                        >
                          <BookOpen className="h-4 w-4 shrink-0" />
                          <span>قراءة النشرة الداخلية الكاملة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openLeafletModal(toLeafletTarget(item), true)}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                        >
                          <Printer className="h-3.5 w-3.5 shrink-0" />
                          <span>طباعة النشرة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdfForTarget(toLeafletTarget(item), `global-${item.id}`)}
                          disabled={downloadingPdfKey === `global-${item.id}`}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-900 transition-colors hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          {downloadingPdfKey === `global-${item.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                          ) : (
                            <FileDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>حفظ النشرة PDF</span>
                        </button>
                      </div>

                      <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">
                        <span>{item.active_ingredient}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span>{item.dosage_form}</span>
                      </p>
                      <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.indications}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                      <span className="inline-flex items-center gap-1 font-semibold text-teal-800 dark:text-teal-300">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectHybridDrug(item)}
                        className="inline-flex shrink-0 items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-teal-400"
                      >
                        <span>عرض البطاقة</span>
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Tier 3: AI Advisor Fallback Card */}
          {aiFallbackDrug && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  مرجع فوري عبر المستشار الدوائي الذكي
                </h2>
              </div>
              <article className="group flex w-full flex-col justify-between rounded-2xl border border-amber-300 bg-white p-6 text-right shadow-sm transition-colors hover:border-teal-700 dark:border-amber-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => onSelectHybridDrug(aiFallbackDrug)}
                    className="text-right focus:outline-none"
                  >
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      {aiFallbackDrug.sourceLabel}
                    </p>
                    <h3 className="font-display mt-1 text-xl font-bold text-slate-900 dark:text-white">
                      {aiFallbackDrug.trade_name_ar}
                    </h3>
                    <p className="font-mono-num text-xs text-slate-500" dir="ltr">
                      {aiFallbackDrug.trade_name_en} · {aiFallbackDrug.active_ingredient}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectHybridDrug(aiFallbackDrug)}
                    className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-teal-700 hover:bg-slate-50 dark:border-slate-700 dark:text-teal-400 dark:hover:bg-slate-800"
                  >
                    <span>فتح البطاقة الكاملة</span>
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                </div>

                {/* Prominent Action Row directly under drug name */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openLeafletModal(toLeafletTarget(aiFallbackDrug), false)}
                    className="inline-flex min-h-[42px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-teal-700 via-emerald-700 to-teal-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs transition-colors hover:from-teal-800 hover:to-emerald-700 whitespace-nowrap"
                  >
                    <BookOpen className="h-4 w-4 shrink-0" />
                    <span>قراءة النشرة الداخلية الكاملة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openLeafletModal(toLeafletTarget(aiFallbackDrug), true)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-4 w-4 shrink-0" />
                    <span>طباعة النشرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadPdfForTarget(toLeafletTarget(aiFallbackDrug), `ai-${aiFallbackDrug.id}`)}
                    disabled={downloadingPdfKey === `ai-${aiFallbackDrug.id}`}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-900 transition-colors hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {downloadingPdfKey === `ai-${aiFallbackDrug.id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    ) : (
                      <FileDown className="h-4 w-4 shrink-0" />
                    )}
                    <span>حفظ النشرة PDF</span>
                  </button>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {aiFallbackDrug.indications}
                </p>
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-semibold text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                </div>
              </article>
            </div>
          )}
        </div>
          )}
        </>
      )}
      </div>

      {/* Alternatives & Equivalents Modal */}
      {showCheapestModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center overflow-x-hidden bg-slate-950/65 p-3 backdrop-blur-xs"
        >
          <div className="mx-auto flex max-h-[85vh] w-[94vw] max-w-2xl flex-col overflow-hidden overflow-x-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <ArrowLeftRight className="h-5 w-5 text-amber-600" />
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    البدائل والمثائل المتطابقة
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    اكتشف الأدوية التي تحتوي على نفس المادة الفعالة بدقة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCheapestModal(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-slate-100 px-6 py-3 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={altSearchTerm}
                  onChange={(e) => setAltSearchTerm(e.target.value)}
                  placeholder="اكتب اسم الدواء أو المادة الفعالة (مثال: Paracetamol أو Augmentin)..."
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 pr-10 pl-4 text-xs font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-6">
              {alternativeSuggestions.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 p-4 transition-colors hover:border-teal-600 dark:border-slate-800"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCheapestModal(false);
                        onSelectDrug(item.id);
                      }}
                      className="min-w-0 flex-1 text-right"
                    >
                      <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {item.trade_name_ar}
                      </p>
                      <p className="font-mono-num text-[11px] text-slate-500" dir="ltr">
                        {item.trade_name_en} · {item.active_ingredient}
                      </p>
                      {item.alternatives && item.alternatives.length > 0 && (
                        <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400">
                          البدائل: {item.alternatives.slice(0, 3).join('، ')}
                        </p>
                      )}
                    </button>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-[11px] font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300 shrink-0">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>راجع السعر الرسمي على العبوة أو في الصيدلية</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openLeafletModal(toLeafletTarget(item), false)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-teal-700 via-emerald-700 to-teal-600 px-3 text-[11px] font-bold text-white whitespace-nowrap"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span>قراءة النشرة الداخلية الكاملة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openLeafletModal(toLeafletTarget(item), true)}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-[11px] font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0" />
                      <span>طباعة النشرة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdfForTarget(toLeafletTarget(item), `alt-${item.id}`)}
                      disabled={downloadingPdfKey === `alt-${item.id}`}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3 text-[11px] font-bold text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 whitespace-nowrap disabled:opacity-60"
                    >
                      {downloadingPdfKey === `alt-${item.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      ) : (
                        <FileDown className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>حفظ النشرة PDF</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Responsive Ad Banner */}
      <AdSlot
        enabled={monetization.ads_enabled}
        clientId={monetization.adsense_client_id}
        slotId={monetization.adsense_slot_detail || monetization.adsense_slot_home}
        label="إعلان أسفل قائمة الأدوية"
      />

      {pdfNotice && (
        <div
          role="status"
          className={`no-print fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md rounded-2xl border px-4 py-3 text-xs font-bold shadow-xl backdrop-blur-md sm:left-auto sm:right-6 ${
            pdfNotice.type === 'success'
              ? 'border-emerald-300 bg-emerald-50/95 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/95 dark:text-emerald-200'
              : 'border-red-300 bg-red-50/95 text-red-900 dark:border-red-800 dark:bg-red-950/95 dark:text-red-200'
          }`}
        >
          {pdfNotice.text}
        </div>
      )}

      <DrugLeafletModal
        drug={leafletModalTarget}
        isOpen={Boolean(leafletModalTarget)}
        autoPrint={leafletAutoPrint}
        onClose={() => {
          setLeafletModalTarget(null);
          setLeafletAutoPrint(false);
          onAfterCloseLeaflet?.();
        }}
      />
    </div>
  );
};
