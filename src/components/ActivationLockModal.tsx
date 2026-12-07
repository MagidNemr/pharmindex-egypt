import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  MessageCircle,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  MAX_FREE_TRIALS,
  buildWhatsappActivationUrl,
  formatWhatsappInternational,
  verifyActivationKeyForDevice,
} from '../utils/licensing.ts';

interface ActivationLockModalProps {
  isOpen: boolean;
  isHardLocked: boolean;
  deviceId: string;
  remainingTrials: number;
  whatsappNumber: string;
  onActivated: (validKey: string) => void;
  onClose?: () => void;
  onOpenAdmin: () => void;
}

export const ActivationLockModal: React.FC<ActivationLockModalProps> = ({
  isOpen,
  isHardLocked,
  deviceId,
  remainingTrials,
  whatsappNumber,
  onActivated,
  onClose,
  onOpenAdmin,
}) => {
  const [copiedDeviceId, setCopiedDeviceId] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const { displayPlus } = formatWhatsappInternational(whatsappNumber);
  const whatsappUrl = buildWhatsappActivationUrl(deviceId, whatsappNumber);

  const handleCopyDeviceId = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deviceId);
        setCopiedDeviceId(true);
        setTimeout(() => setCopiedDeviceId(false), 2400);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSubmitKey = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmed = keyInput.trim();
    if (!trimmed) {
      setError('يرجى إدخال مفتاح التفعيل أولاً.');
      return;
    }

    if (!verifyActivationKeyForDevice(deviceId, trimmed)) {
      setError('مفتاح التفعيل غير صحيح أو غير مطابق لكود هذا الجهاز.');
      return;
    }

    setSuccessMsg('تم التحقق من مفتاح التفعيل بنجاح! جاري فتح التطبيق بالكامل...');
    setTimeout(() => {
      onActivated(trimmed);
      setKeyInput('');
      setSuccessMsg(null);
    }, 550);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="activation-lock-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-slate-950/80 p-3 backdrop-blur-md"
    >
      <div className="relative mx-auto max-h-[92vh] w-[94vw] max-w-xl overflow-y-auto overflow-x-hidden rounded-3xl border border-teal-500/30 bg-white shadow-[0_28px_80px_-16px_rgba(2,44,34,0.65)] dark:border-slate-700 dark:bg-slate-900">
        {/* Luxury Royal Emerald Header */}
        <div className="relative bg-gradient-to-br from-[#022c22] via-[#065f46] to-[#0f766e] px-6 py-6 text-white">
          {!isHardLocked && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق نافذة التفعيل"
              className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur-xs">
              {isHardLocked ? <Lock className="h-6 w-6 text-amber-300" /> : <KeyRound className="h-6 w-6 text-emerald-200" />}
            </div>
            <div>
              <p className="text-[11px] font-bold text-emerald-200">
                فهرس الدواء المصري · التفعيل المرتبط بالجهاز
              </p>
              <h2 id="activation-lock-title" className="font-display mt-0.5 text-xl font-extrabold">
                {isHardLocked ? `انتهت التجربة المحدودة (${MAX_FREE_TRIALS} محاولات)` : 'تفعيل النسخة الكاملة على جهازك'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-emerald-50/90">
                {isHardLocked
                  ? `لقد استنفدت محاولات التجربة المحدودة المتاحة (${MAX_FREE_TRIALS} محاولات). فعّل التطبيق الآن لفتح التفاصيل والنشرات والمسح الذكي وفحص التعارضات مدى الحياة.`
                  : `متبقي لك حالياً ${remainingTrials} من ${MAX_FREE_TRIALS} محاولات بالتجربة المحدودة. يمكنك التفعيل الآن لفتح جميع الميزات بلا حدود.`}
              </p>
            </div>
          </div>
        </div>

        {/* Body Content */}
        <div className="space-y-5 p-6 text-right">
          {/* Device ID Card with Quick Copy */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/80 p-4 dark:border-teal-900 dark:bg-teal-950/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="block text-[11px] font-bold text-teal-800 dark:text-teal-300">
                  كود جهازك (Device ID)
                </span>
                <p
                  className="font-mono-num mt-1 text-2xl font-extrabold tracking-wider text-slate-900 dark:text-white"
                  dir="ltr"
                >
                  {deviceId}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyDeviceId}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 text-xs font-extrabold text-teal-900 shadow-xs transition-colors hover:bg-teal-100 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-200 dark:hover:bg-slate-800"
              >
                {copiedDeviceId ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span>تم النسخ!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>نسخ الكود</span>
                  </>
                )}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
              مفتاح التفعيل يُولّد خصيصاً لهذا الكود ولا يعمل على أي جهاز آخر.
            </p>
          </div>

          {/* Step 1: Prominent Green WhatsApp Request Button */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              1. اطلب مفتاح التفعيل الخاص بجهازك مباشرة عبر واتساب:
            </p>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#16a34a] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_-6px_rgba(22,163,74,0.55)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#15803d] active:scale-[0.99]"
            >
              <MessageCircle className="h-5 w-5 shrink-0" />
              <span>طلب التفعيل عبر واتساب</span>
              <span className="font-mono-num rounded-lg bg-white/20 px-2 py-0.5 text-xs" dir="ltr">
                {displayPlus}
              </span>
            </a>
          </div>

          {/* Step 2: Enter Activation Key & Activate */}
          <form onSubmit={handleSubmitKey} className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <label
              htmlFor="activation-key-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300"
            >
              2. أدخل مفتاح التفعيل الذي وصلك لتفعيل التطبيق:
            </label>
            <input
              id="activation-key-input"
              type="text"
              dir="ltr"
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="EGY-XXXX-XXXX"
              autoComplete="off"
              className="font-mono-num h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-center text-base font-bold tracking-widest text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {error}
              </div>
            )}

            {successMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            )}

            <button
              type="submit"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#022c22] via-[#064e3b] to-[#0f766e] px-5 py-3 text-sm font-extrabold text-white shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:from-[#042f2e] hover:to-[#0d9488] active:scale-[0.99]"
            >
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <span>تفعيل التطبيق الآن</span>
            </button>
          </form>

          {/* Footer: Optional Close + Admin Bypass Entry */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-500 transition-colors hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-300"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>دخول الإدارة (استثناء المدير)</span>
            </button>

            {!isHardLocked && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                متابعة التجربة المحدودة
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
