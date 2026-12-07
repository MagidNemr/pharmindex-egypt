import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Barcode,
  BellRing,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  FileText,
  HelpCircle,
  KeyRound,
  MapPin,
  MessageCircle,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  MAX_FREE_TRIALS,
  buildWhatsappActivationUrl,
  formatWhatsappInternational,
} from '../utils/licensing.ts';

interface UserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceId: string;
  remainingTrials: number;
  isActivated: boolean;
  isAdminLoggedIn: boolean;
  whatsappNumber: string;
  onOpenActivation?: () => void;
}

type GuideTab = 'usage' | 'leaflet' | 'activation';

export const UserGuideModal: React.FC<UserGuideModalProps> = ({
  isOpen,
  onClose,
  deviceId,
  remainingTrials,
  isActivated,
  isAdminLoggedIn,
  whatsappNumber,
  onOpenActivation,
}) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('usage');
  const [copiedId, setCopiedId] = useState(false);

  if (!isOpen) return null;

  const { displayPlus } = formatWhatsappInternational(whatsappNumber);
  const whatsappUrl = buildWhatsappActivationUrl(deviceId, whatsappNumber);

  const handleCopyDeviceId = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deviceId);
        setCopiedId(true);
        setTimeout(() => setCopiedId(false), 2000);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="دليل الاستخدام والتفعيل التفاعلي"
      className="no-print fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-slate-950/75 p-3 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-h-[90vh] w-[94vw] max-w-xl flex-col overflow-hidden overflow-x-hidden rounded-3xl border border-teal-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top Medical Gradient Header */}
        <div className="relative flex items-center justify-between gap-2.5 bg-gradient-to-l from-teal-900 via-emerald-800 to-teal-700 px-4 py-4 text-white sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-xs sm:h-11 sm:w-11">
              <HelpCircle className="h-5 w-5 text-emerald-200 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-extrabold sm:text-lg">
                دليل الاستخدام والتفعيل التفاعلي
              </h2>
              <p className="text-[11px] text-emerald-100/90">
                فهرس الدواء المصري · شرح المميزات والتفعيل مدى الحياة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الدليل"
            className="shrink-0 rounded-xl bg-white/15 p-2 text-white transition-colors hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 Clear Interactive Section Tabs (full labels without truncation on mobile) */}
        <div className="border-b border-slate-200 bg-slate-50/90 px-3 py-2.5 sm:px-6 sm:py-3 dark:border-slate-800 dark:bg-slate-950/70">
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('usage')}
              className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-[11px] font-extrabold leading-tight transition-all sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                activeTab === 'usage'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
              <span>طريقة الاستخدام</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('leaflet')}
              className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-[11px] font-extrabold leading-tight transition-all sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                activeTab === 'leaflet'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
              <span>النشرة و PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('activation')}
              className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-[11px] font-extrabold leading-tight transition-all sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                activeTab === 'activation'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <KeyRound className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
              <span>التفعيل مدى الحياة</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-right sm:p-6">
          {/* Section 1: How to Use the App */}
          {activeTab === 'usage' && (
            <div className="space-y-3.5">
              <div className="rounded-2xl border border-teal-200/80 bg-teal-50/60 p-4 dark:border-teal-900/60 dark:bg-teal-950/30">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
                    <Search className="h-5 w-5" />
                  </span>
                  <div className="space-y-1">
                    <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      1. البحث السريع عن الأدوية والبدائل
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      اكتب اسم الدواء بالعربي أو الإنجليزي أو المادة الفعالة واضغط <strong>"بحث"</strong> لعرض النشرة الداخلية والبدائل المتطابقة بدقة.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-sky-200/80 bg-sky-50/60 p-4 dark:border-sky-900/60 dark:bg-sky-950/30">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-700 text-white shadow-xs">
                    <Camera className="h-5 w-5" />
                  </span>
                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      2. المسح الذكي والباركود وقارئ الروشتات
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      اضغط على <strong>"مسح عبوة أو باركود"</strong> لتصوير علبة الدواء، أو اضغط <strong>"مسح الباركود بالكاميرا"</strong> لقراءة الباركود تلقائياً، أو استخدم <strong>"قارئ الروشتات"</strong> لتصوير روشتة الطبيب وتحليل الأدوية بداخلها.
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-sky-800 ring-1 ring-sky-200 dark:bg-slate-900 dark:text-sky-300 dark:ring-sky-800">
                        <Barcode className="h-3.5 w-3.5" />
                        <span>مسح الباركود بالكاميرا</span>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-teal-800 ring-1 ring-teal-200 dark:bg-slate-900 dark:text-teal-300 dark:ring-teal-800">
                        <FileText className="h-3.5 w-3.5" />
                        <span>قارئ الروشتات</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-4 dark:border-rose-900/60 dark:bg-rose-950/30">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
                    <ShieldAlert className="h-5 w-5" />
                  </span>
                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      3. أدوات الأمان والصحة
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      استخدم <strong>"فحص تعارض الأدوية"</strong> للتأكد من عدم وجود تداخل بين دواءين أو ثلاثة، و<strong>"منبه الجرعات"</strong> للتذكير بمواعيد الدواء، و<strong>"أقرب صيدلية"</strong> للوصول لأقرب صيدلية مناوبة على خرائط جوجل.
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-rose-800 ring-1 ring-rose-200 dark:bg-slate-900 dark:text-rose-300 dark:ring-rose-800">
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        <span>فحص تعارض الأدوية</span>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-amber-800 ring-1 ring-amber-200 dark:bg-slate-900 dark:text-amber-300 dark:ring-amber-800">
                        <BellRing className="h-3.5 w-3.5" />
                        <span>منبه الجرعات</span>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-emerald-800 ring-1 ring-emerald-200 dark:bg-slate-900 dark:text-emerald-300 dark:ring-emerald-800">
                        <MapPin className="h-3.5 w-3.5" />
                        <span>أقرب صيدلية</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section 2: Internal Leaflet & PDF Export */}
          {activeTab === 'leaflet' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-gradient-to-l from-emerald-50 via-teal-50/70 to-white p-5 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-slate-900">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-700 to-emerald-600 text-white shadow-sm">
                    <BookOpen className="h-5 w-5" />
                  </span>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                      النشرة الطبية الداخلية المعتمدة وحفظ PDF
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      داخل كل دواء، اضغط <strong>"قراءة النشرة الداخلية الكاملة"</strong> لعرض دواعي الاستعمال، الجرعة للبالغين والأطفال، الأعراض الجانبية، وموانع الاستخدام، مع إمكانية تنزيلها كملف <strong>PDF</strong> بضغطة واحدة أو طباعتها أو سؤال صيدلية على واتساب.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-teal-800 dark:text-teal-300">
                    <BookOpen className="h-4 w-4 shrink-0" />
                    <span>قراءة النشرة الداخلية الكاملة</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    تفتح نافذة منظمة تشمل التركيب العلمي، الخواص الدوائية، الجرعات التفصيلية، التحذيرات، والتفاعلات الدوائية.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                    <FileDown className="h-4 w-4 shrink-0" />
                    <span>حفظ النشرة PDF بضغطة واحدة</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    يقوم زر <strong>"حفظ النشرة PDF"</strong> بتحويل النشرة الكاملة وتنزيلها فوراً على هاتفك أو جهازك كملف PDF منسّق.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    <Printer className="h-4 w-4 shrink-0" />
                    <span>طباعة النشرة مباشرة</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    زر <strong>"طباعة النشرة"</strong> مستقل تماماً ويفتح الطباعة الفورية بتنسيق نظيف يخفي الأزرار الجانبية.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-green-700 dark:text-green-400">
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>اسأل صيدلية على واتساب</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    يرسل رسالة جاهزة باسم الدواء والتركيز للاستفسار عن التوفر والسعر الرسمي الحالي في الصيدلية.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Section 3: Free Trial & Lifetime Device-Bound Activation */}
          {activeTab === 'activation' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 shadow-xs">
                    <Smartphone className="h-5 w-5" />
                  </span>
                  <div className="space-y-1.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                    <p>
                      • يمنحك التطبيق <strong>تجربة محدودة ({MAX_FREE_TRIALS} محاولات)</strong> لاختبار جميع المميزات (فتح تفاصيل الدواء، قراءة النشرة الداخلية أو حفظ PDF، المسح الذكي والباركود، أو فحص تعارض الأدوية).
                    </p>
                    <p>
                      • بعد انتهاء المحاولات الثلاث، يظهر <strong>"كود جهازك الخاص" (Device ID)</strong> في شاشة التفعيل؛ اضغط على زر <strong>"طلب التفعيل عبر واتساب"</strong> لإرسال كود جهازك للإدارة واستلام مفتاح التفعيل الخاص بجهازك مدى الحياة.
                    </p>
                  </div>
                </div>
              </div>

              {/* Current Device ID Card + Copy + Direct WhatsApp */}
              <div className="rounded-2xl border border-teal-200 bg-gradient-to-l from-teal-50/90 via-emerald-50/60 to-white p-4 shadow-xs dark:border-teal-900/60 dark:from-teal-950/40 dark:via-emerald-950/25 dark:to-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    كود جهازك الحالي (Device ID):
                  </span>
                  {isAdminLoggedIn ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>وضع المدير مفعّل</span>
                    </span>
                  ) : isActivated ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>مفعّل مدى الحياة</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-extrabold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                      <span>المتبقي بالتجربة: {remainingTrials} / {MAX_FREE_TRIALS}</span>
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200/90 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <span
                    dir="ltr"
                    className="font-mono-num text-base font-extrabold tracking-wider text-teal-800 sm:text-lg dark:text-emerald-300"
                  >
                    {deviceId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyDeviceId}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {copiedId ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ كود الجهاز</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#16a34a] px-4 py-3 text-xs font-extrabold text-white shadow-md shadow-green-900/15 transition-all hover:bg-[#15803d] active:scale-[0.99]"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>طلب التفعيل عبر واتساب ({displayPlus})</span>
                  </a>

                  {!isActivated && !isAdminLoggedIn && onOpenActivation && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenActivation();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-white px-4 py-3 text-xs font-extrabold text-teal-800 transition-colors hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-slate-800"
                    >
                      <KeyRound className="h-4 w-4 shrink-0" />
                      <span>إدخال مفتاح التفعيل</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <HelpCircle className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>يمكنك فتح هذا الدليل في أي وقت من الشريط العلوي أو أسفل الصفحة</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900"
          >
            إغلاق الدليل
          </button>
        </div>
      </div>
    </div>
  );
};
