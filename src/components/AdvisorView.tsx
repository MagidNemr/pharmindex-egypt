import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Baby,
  Bot,
  Calculator,
  CheckCircle2,
  Loader2,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AdvisorMessage, Drug, DrugInteractionResult } from '../types.ts';
import {
  askDrugAdvisorClient,
  checkDrugInteractionClient,
  isClientGeminiConfigured,
} from '../utils/clientGemini.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import { loadStaticEgyptianDrugs, matchKeywordsInCatalog } from '../utils/staticCatalogFallback.ts';

interface AdvisorViewProps {
  initialTab?: AdvisorTab;
  focusedDrug: Pick<Drug, 'id' | 'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'strength'> | null;
  catalogDrugs: Drug[];
  onClearFocusedDrug: () => void;
  onSelectDrug: (id: number) => void;
}

type AdvisorTab = 'chat' | 'pediatric' | 'interactions';

interface PediatricPreset {
  id: string;
  nameAr: string;
  ingredientAr: string;
  category: 'خافض حرارة ومسكن' | 'مضاد حيوي';
  mgPer5Ml: number;
  minMgPerKgDose?: number;
  maxMgPerKgDose?: number;
  minMgPerKgDay?: number;
  maxMgPerKgDay?: number;
  dosesPerDay: number;
  intervalLabel: string;
  maxSingleDoseMg: number;
  maxDailyDoseMg: number;
  minAgeNote: string;
}

const PEDIATRIC_PRESETS: PediatricPreset[] = [
  {
    id: 'cetal-120',
    nameAr: 'سيتال / أبيمول / بارامول شراب (120 مجم / 5 مل)',
    ingredientAr: 'Paracetamol (باراسيتامول)',
    category: 'خافض حرارة ومسكن',
    mgPer5Ml: 120,
    minMgPerKgDose: 10,
    maxMgPerKgDose: 15,
    dosesPerDay: 4,
    intervalLabel: 'كل 6 ساعات عند اللزوم (بحد أقصى 4 جرعات يومياً)',
    maxSingleDoseMg: 500,
    maxDailyDoseMg: 2000,
    minAgeNote: 'مناسب للأطفال والرضع تحت إشراف طبي.',
  },
  {
    id: 'cetal-250',
    nameAr: 'سيتال / بنادول شراب أطفال مركز (250 مجم / 5 مل)',
    ingredientAr: 'Paracetamol (باراسيتامول)',
    category: 'خافض حرارة ومسكن',
    mgPer5Ml: 250,
    minMgPerKgDose: 10,
    maxMgPerKgDose: 15,
    dosesPerDay: 4,
    intervalLabel: 'كل 6 ساعات عند اللزوم (بحد أقصى 4 جرعات يومياً)',
    maxSingleDoseMg: 500,
    maxDailyDoseMg: 2000,
    minAgeNote: 'يُفضل للأطفال الأكبر وزناً أو عمراً لتجنب التركيز المرتفع للرضع.',
  },
  {
    id: 'brufen-100',
    nameAr: 'بروفين / ماركوفين شراب (100 مجم / 5 مل)',
    ingredientAr: 'Ibuprofen (إيبوبروفين)',
    category: 'خافض حرارة ومسكن',
    mgPer5Ml: 100,
    minMgPerKgDose: 5,
    maxMgPerKgDose: 10,
    dosesPerDay: 3,
    intervalLabel: 'كل 8 ساعات بعد الأكل',
    maxSingleDoseMg: 400,
    maxDailyDoseMg: 1200,
    minAgeNote: 'يُمنع للرضع أقل من 6 أشهر أو في حالات الجفاف وقرحة المعدة.',
  },
  {
    id: 'augmentin-457',
    nameAr: 'أوجمنتين / هايبوتك / كيورام شراب (457 مجم / 5 مل)',
    ingredientAr: 'Amoxicillin 400mg + Clavulanate 57mg / 5ml',
    category: 'مضاد حيوي',
    mgPer5Ml: 400,
    minMgPerKgDay: 25,
    maxMgPerKgDay: 45,
    dosesPerDay: 2,
    intervalLabel: 'كل 12 ساعة (مرتين يومياً)',
    maxSingleDoseMg: 875,
    maxDailyDoseMg: 1750,
    minAgeNote: 'حساب الجرعة على مكون الأموكسيسيلين (400 مجم/5 مل) بوصفة طبية فقط.',
  },
  {
    id: 'augmentin-312',
    nameAr: 'أوجمنتين / إيموكسكلاف شراب (312.5 مجم / 5 مل)',
    ingredientAr: 'Amoxicillin 250mg + Clavulanate 62.5mg / 5ml',
    category: 'مضاد حيوي',
    mgPer5Ml: 250,
    minMgPerKgDay: 20,
    maxMgPerKgDay: 40,
    dosesPerDay: 3,
    intervalLabel: 'كل 8 ساعات (3 مرات يومياً)',
    maxSingleDoseMg: 500,
    maxDailyDoseMg: 1500,
    minAgeNote: 'حساب الجرعة على مكون الأموكسيسيلين (250 مجم/5 مل) بوصفة طبية فقط.',
  },
  {
    id: 'zithromax-200',
    nameAr: 'زيثروماكس / أزيروليد معلق (200 مجم / 5 مل)',
    ingredientAr: 'Azithromycin (أزيثرومايسين)',
    category: 'مضاد حيوي',
    mgPer5Ml: 200,
    minMgPerKgDay: 10,
    maxMgPerKgDay: 10,
    dosesPerDay: 1,
    intervalLabel: 'مرة واحدة يومياً لمدة 3 إلى 5 أيام حسب وصف الطبيب',
    maxSingleDoseMg: 500,
    maxDailyDoseMg: 500,
    minAgeNote: 'المضادات الحيوية لا تُصرف أو تُستخدم إلا بوصفة طبية.',
  },
  {
    id: 'suprax-100',
    nameAr: 'سوبراكس / زيماسيف معلق (100 مجم / 5 مل)',
    ingredientAr: 'Cefixime (سيفيكسيم)',
    category: 'مضاد حيوي',
    mgPer5Ml: 100,
    minMgPerKgDay: 8,
    maxMgPerKgDay: 8,
    dosesPerDay: 1,
    intervalLabel: 'مرة واحدة يومياً أو تُقسّم كل 12 ساعة حسب توجيه الطبيب',
    maxSingleDoseMg: 400,
    maxDailyDoseMg: 400,
    minAgeNote: 'مناسب عادة لعمر 6 أشهر فأكثر؛ راجع طبيب الأطفال.',
  },
];

const STARTER_PROMPTS = [
  'ما الفرق العلمي والسعري بين أوجمنتين 1 جم وهايبوتك 1 جم؟',
  'ما أهم التداخلات الدوائية والتحذيرات لدواء كتافلام 50 مجم؟',
  'اشرح لي التحذيرات العامة لاستخدام كونكور 5 مجم وهل يوقف فجأة؟',
  'ما البدائل الدوائية المتاحة لعلاج ارتجاع المريء في الفهرس؟',
];

export const AdvisorView: React.FC<AdvisorViewProps> = ({
  focusedDrug,
  catalogDrugs,
  onClearFocusedDrug,
  onSelectDrug,
}) => {
  const [activeTab, setActiveTab] = useState<AdvisorTab>('chat');

  // Chat state
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pediatric calculator state
  const [weightKg, setWeightKg] = useState<number>(12);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(PEDIATRIC_PRESETS[0].id);

  // Interaction checker state
  const [drugA, setDrugA] = useState('Panadol Extra');
  const [drugB, setDrugB] = useState('Cataflam');
  const [checkingInteraction, setCheckingInteraction] = useState(false);
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [interactionResult, setInteractionResult] = useState<DrugInteractionResult | null>(null);

  const selectedPreset = useMemo(
    () => PEDIATRIC_PRESETS.find((p) => p.id === selectedPresetId) || PEDIATRIC_PRESETS[0],
    [selectedPresetId]
  );

  const pediatricCalc = useMemo(() => {
    const safeWeight = Math.min(Math.max(Number(weightKg) || 0, 2), 65);
    const preset = selectedPreset;

    let minDoseMg = 0;
    let maxDoseMg = 0;

    if (preset.minMgPerKgDose !== undefined && preset.maxMgPerKgDose !== undefined) {
      minDoseMg = safeWeight * preset.minMgPerKgDose;
      maxDoseMg = safeWeight * preset.maxMgPerKgDose;
    } else if (preset.minMgPerKgDay !== undefined && preset.maxMgPerKgDay !== undefined) {
      minDoseMg = (safeWeight * preset.minMgPerKgDay) / preset.dosesPerDay;
      maxDoseMg = (safeWeight * preset.maxMgPerKgDay) / preset.dosesPerDay;
    }

    const cappedMinMg = Math.min(minDoseMg, preset.maxSingleDoseMg);
    const cappedMaxMg = Math.min(maxDoseMg, preset.maxSingleDoseMg);

    const minMl = (cappedMinMg / preset.mgPer5Ml) * 5;
    const maxMl = (cappedMaxMg / preset.mgPer5Ml) * 5;
    const recMl = Math.round(((minMl + maxMl) / 2) * 2) / 2;

    return {
      weight: safeWeight,
      minDoseMg: Math.round(cappedMinMg),
      maxDoseMg: Math.round(cappedMaxMg),
      minMl: Number(minMl.toFixed(1)),
      maxMl: Number(maxMl.toFixed(1)),
      recMl: Number(recMl.toFixed(1)),
      capped: maxDoseMg > preset.maxSingleDoseMg,
    };
  }, [weightKg, selectedPreset]);

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || loading) return;

    const userMsg: AdvisorMessage = { role: 'user', content: clean };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    const runClientAdvisor = async () => {
      const allCatalog = catalogDrugs.length > 0 ? catalogDrugs : await loadStaticEgyptianDrugs();
      const matched = matchKeywordsInCatalog(allCatalog, [
        focusedDrug?.trade_name_en || '',
        focusedDrug?.trade_name_ar || '',
        ...clean.split(/\s+/),
      ]);
      const answer = await askDrugAdvisorClient({
        question: clean,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        contextDrugs: matched,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: answer,
          referencedDrugs: matched.slice(0, 4).map((d) => ({
            id: d.id,
            trade_name_ar: d.trade_name_ar,
            trade_name_en: d.trade_name_en,
            active_ingredient: d.active_ingredient,
            strength: d.strength,
            price_egp: d.price_egp,
          })),
        },
      ]);
    };

    try {
      if (isClientGeminiConfigured()) {
        await runClientAdvisor();
        return;
      }
      const data = await fetchApiJson<{
        answer: string;
        referencedDrugs?: AdvisorMessage['referencedDrugs'];
      }>('/api/ai/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
          drugId: focusedDrug?.id,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.answer,
          referencedDrugs: data.referencedDrugs,
        },
      ]);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          await runClientAdvisor();
          return;
        } catch (clientErr) {
          setError(clientErr instanceof Error ? clientErr.message : 'تعذر الاتصال بالمستشار الدوائي.');
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drugA.trim() || !drugB.trim() || checkingInteraction) return;
    setCheckingInteraction(true);
    setInteractionError(null);
    setInteractionResult(null);

    const runClientInteraction = async () => {
      const allCatalog = catalogDrugs.length > 0 ? catalogDrugs : await loadStaticEgyptianDrugs();
      const matchesA = matchKeywordsInCatalog(allCatalog, [drugA.trim()]);
      const matchesB = matchKeywordsInCatalog(allCatalog, [drugB.trim()]);
      const contextLines = [...matchesA.slice(0, 2), ...matchesB.slice(0, 2)]
        .map((d) => `${d.trade_name_ar} (${d.trade_name_en}) - المادة الفعالة: ${d.active_ingredient}`)
        .join('\n');
      const result = await checkDrugInteractionClient(drugA.trim(), drugB.trim(), contextLines);
      setInteractionResult(result);
    };

    try {
      if (isClientGeminiConfigured()) {
        await runClientInteraction();
        return;
      }
      const data = await fetchApiJson<DrugInteractionResult>('/api/ai/check-interaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drugA: drugA.trim(), drugB: drugB.trim() }),
      });
      setInteractionResult(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          await runClientInteraction();
          return;
        } catch (clientErr) {
          setInteractionError(clientErr instanceof Error ? clientErr.message : 'تعذر فحص التداخل الدوائي.');
          return;
        }
      }
      setInteractionError(err instanceof Error ? err.message : 'حدث خطأ أثناء فحص التداخل الدوائي.');
    } finally {
      setCheckingInteraction(false);
    }
  };

  const severityStyles: Record<DrugInteractionResult['severity'], string> = {
    none: 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    mild: 'border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200',
    moderate: 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
    severe: 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200',
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header & Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                المستشار الدوائي والأدوات السريرية المرجعية
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                مستشار دوائي ذكي، وحاسبة استرشادية لجرعات الأطفال بالوزن، وفاحص التداخلات بين الأدوية.
              </p>
            </div>
          </div>

          {focusedDrug && (
            <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200">
              <span>السياق الحالي: {focusedDrug.trade_name_ar}</span>
              <button type="button" onClick={onClearFocusedDrug} aria-label="إلغاء تحديد الدواء">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Sub-tools Tab Navigation */}
        <div className="mt-5 grid grid-cols-1 gap-2 rounded-xl bg-slate-100 p-1 sm:grid-cols-3 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-colors ${
              activeTab === 'chat'
                ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Bot className="h-4 w-4" />
            <span>المستشار الدوائي</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pediatric')}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-colors ${
              activeTab === 'pediatric'
                ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Baby className="h-4 w-4" />
            <span>حاسبة جرعات الأطفال</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('interactions')}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-colors ${
              activeTab === 'interactions'
                ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <ArrowLeftRight className="h-4 w-4" />
            <span>فحص تعارض الأدوية</span>
          </button>
        </div>

        {/* Strict Medical Disclaimer */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>تنبيه طبي مهم:</strong> جميع المعلومات والحسابات في هذا القسم مرجعية للتثقيف الصيدلاني فقط؛ ولا تُستخدم لتشخيص أي مرض أو وصف علاج. القرار العلاجي والجرعة الدقيقة يعودان دائماً للطبيب أو الصيدلي المختص.
          </p>
        </div>
      </div>

      {/* TAB 1: Smart Advisor Chat */}
      {activeTab === 'chat' && (
        <div className="flex min-h-[420px] flex-col justify-between rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-5 p-6">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  أمثلة لأسئلة دوائية يمكنك البدء بها:
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-right text-xs font-medium text-slate-700 transition-colors hover:border-teal-600/50 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-start' : 'items-stretch'}`}
                >
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm leading-7 ${
                      msg.role === 'user'
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  </div>

                  {msg.referencedDrugs && msg.referencedDrugs.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>مراجع من الفهرس:</span>
                      {msg.referencedDrugs.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => onSelectDrug(d.id)}
                          className="font-semibold text-teal-700 underline-offset-4 hover:underline dark:text-teal-400"
                        >
                          {d.trade_name_ar} ({d.strength})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
                <span>جاري مراجعة البيانات الدوائية...</span>
              </div>
            )}

            {error && (
              <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {error}
              </p>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex gap-2.5 border-t border-slate-200 p-4 dark:border-slate-800"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اسأل عن مادة فعالة، تداخل دوائي، بديل، أو تحذير نشرة..."
              className="h-12 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>إرسال</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: Pediatric Weight-Based Dose Calculator */}
      {activeTab === 'pediatric' && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              حاسبة جرعات الأطفال حسب الوزن (بالمليلتر)
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                اختر الدواء والتركيز:
              </label>
              <select
                value={selectedPresetId}
                onChange={(e) => setSelectedPresetId(e.target.value)}
                className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-900 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {PEDIATRIC_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.category}] {p.nameAr}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
                {selectedPreset.ingredientAr}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="child-weight" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  وزن الطفل بالكيلوجرام (كجم):
                </label>
                <span className="font-mono-num text-sm font-extrabold text-teal-700 dark:text-teal-400">
                  {pediatricCalc.weight} كجم
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  id="child-weight"
                  type="number"
                  min={2}
                  max={65}
                  step="0.5"
                  value={weightKg}
                  onChange={(e) => setWeightKg(Number(e.target.value))}
                  className="font-mono-num h-12 w-28 rounded-xl border border-slate-300 bg-slate-50 px-3 text-center text-base font-bold text-slate-900 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <input
                  type="range"
                  min={3}
                  max={50}
                  step="0.5"
                  value={Math.min(50, Math.max(3, Number(weightKg) || 3))}
                  onChange={(e) => setWeightKg(Number(e.target.value))}
                  aria-label="شريط وزن الطفل"
                  className="flex-1 accent-teal-700"
                />
              </div>
            </div>
          </div>

          {/* Calculation Result Box */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-teal-200 bg-teal-50/70 p-5 sm:grid-cols-3 dark:border-teal-900 dark:bg-teal-950/30">
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">الجرعة المقترحة (بالمليلتر)</p>
              <p className="font-mono-num mt-1 text-2xl font-extrabold text-teal-800 dark:text-teal-300">
                {pediatricCalc.minMl === pediatricCalc.maxMl
                  ? `${pediatricCalc.minMl} مل`
                  : `${pediatricCalc.minMl} – ${pediatricCalc.maxMl} مل`}
              </p>
              <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400">
                الجرعة العملية المتوسطة: <strong>{pediatricCalc.recMl} مل</strong>
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">ما يعادلها بالمليجرام</p>
              <p className="font-mono-num mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {pediatricCalc.minDoseMg === pediatricCalc.maxDoseMg
                  ? `${pediatricCalc.minDoseMg} مجم`
                  : `${pediatricCalc.minDoseMg} – ${pediatricCalc.maxDoseMg} مجم`}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                التركيز المرجعي: {selectedPreset.mgPer5Ml} مجم / 5 مل
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">معدل التكرار</p>
              <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{selectedPreset.intervalLabel}</p>
              {pediatricCalc.capped && (
                <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                  تم تطبيق السقف الأقصى للجرعة الواحدة ({selectedPreset.maxSingleDoseMg} مجم)
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <p>
              <strong>ملاحظة السلامة السريرية:</strong> {selectedPreset.minAgeNote}
            </p>
            <p className="mt-1 text-slate-500 dark:text-slate-400">
              استخدم سرنجة أو معيار الجرعات المرقم بالمل ولا تستخدم ملاعق المنزل. هذه الحاسبة استرشادية ويجب اعتماد الجرعة من طبيب الأطفال قبل الاستخدام.
            </p>
          </div>
        </section>
      )}

      {/* TAB 3: Drug-Drug Interaction Checker */}
      {activeTab === 'interactions' && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              فحص التداخل والتعارض بين دواءين
            </h2>
          </div>

          <datalist id="egypt-drugs-datalist">
            {catalogDrugs.slice(0, 200).map((d) => (
              <option key={d.id} value={d.trade_name_en}>
                {d.trade_name_ar} ({d.active_ingredient})
              </option>
            ))}
          </datalist>

          <form onSubmit={handleCheckInteraction} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">الدواء الأول:</label>
                <input
                  type="text"
                  list="egypt-drugs-datalist"
                  value={drugA}
                  onChange={(e) => setDrugA(e.target.value)}
                  placeholder="مثال: Augmentin أو Warfarin"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">الدواء الثاني:</label>
                <input
                  type="text"
                  list="egypt-drugs-datalist"
                  value={drugB}
                  onChange={(e) => setDrugB(e.target.value)}
                  placeholder="مثال: Cataflam أو Aspirin"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setDrugA('Aspirin');
                    setDrugB('Ibuprofen');
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  مثال: Aspirin + Ibuprofen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrugA('Augmentin');
                    setDrugB('Allopurinol');
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  مثال: Augmentin + Allopurinol
                </button>
              </div>

              <button
                type="submit"
                disabled={checkingInteraction || !drugA.trim() || !drugB.trim()}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {checkingInteraction ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowLeftRight className="h-4 w-4" />}
                <span>فحص التعارض الآن</span>
              </button>
            </div>
          </form>

          {interactionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {interactionError}
            </div>
          )}

          {interactionResult && (
            <div className={`space-y-4 rounded-2xl border p-5 ${severityStyles[interactionResult.severity]}`}>
              <div className="flex items-center gap-2.5">
                {interactionResult.severity === 'none' ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                )}
                <div>
                  <h3 className="font-display text-base font-bold">{interactionResult.severityLabelAr}</h3>
                  <p className="text-xs opacity-85">
                    بين <strong>{interactionResult.drugA}</strong> و<strong>{interactionResult.drugB}</strong>
                  </p>
                </div>
              </div>

              <p className="text-sm leading-7">{interactionResult.summaryAr}</p>

              {interactionResult.mechanismAr && (
                <div className="border-t border-current/15 pt-3 text-xs leading-relaxed">
                  <strong>الآلية العلمية:</strong> {interactionResult.mechanismAr}
                </div>
              )}

              <div className="border-t border-current/15 pt-3 text-xs leading-relaxed">
                <strong>توصيات السلامة:</strong> {interactionResult.recommendationsAr}
              </div>

              <p className="text-[11px] font-semibold opacity-90">{interactionResult.consultWarning}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
