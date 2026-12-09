import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileSearch,
  FlaskConical,
  Flashlight,
  FlashlightOff,
  ImageUp,
  Info,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  StopCircle,
  ZoomIn,
} from 'lucide-react';
import type { LabAnalysisResult, LabResultStatus } from '../types.ts';
import { analyzeLabReportClient, isClientGeminiConfigured } from '../utils/clientGemini.ts';
import { captureZoomedVideoFrame } from '../utils/imageEnhancer.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import { GeminiErrorAlert } from './GeminiErrorAlert.tsx';

interface LabReaderViewProps {
  onBeforeScan?: () => boolean;
  onOpenRadarLabs?: () => void;
}

async function prepareLabImageDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  if (file.size <= 1.2 * 1024 * 1024) {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
      if (scale >= 1) {
        resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.88), mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
    img.src = rawDataUrl;
  });
}

function getStatusBadge(status: LabResultStatus, labelAr: string) {
  if (status === 'normal') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>{labelAr || 'ضمن المعدل الطبيعي'}</span>
      </span>
    );
  }
  if (status === 'abnormal') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-extrabold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>{labelAr || 'أعلى أو أقل من المعدل الطبيعي'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <Info className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
      <span>{labelAr || 'راجع المعدل مع الطبيب'}</span>
    </span>
  );
}

export const LabReaderView: React.FC<LabReaderViewProps> = ({ onBeforeScan, onOpenRadarLabs }) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeTrackRef = useRef<MediaStreamTrack | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraZoom, setCameraZoom] = useState(1);
  const [hwZoomSupported, setHwZoomSupported] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LabAnalysisResult | null>(null);

  const stopCamera = useCallback(() => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    activeTrackRef.current = null;
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
    setHwZoomSupported(false);
    setCameraZoom(1);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const analyzeDataUrl = async (dataUrl: string, mimeType: string) => {
    setError(null);
    setResult(null);
    setAnalyzing(true);
    setPreviewUrl(dataUrl);

    try {
      let analysis: LabAnalysisResult;
      if (isClientGeminiConfigured()) {
        analysis = await analyzeLabReportClient(dataUrl, mimeType);
      } else {
        try {
          analysis = await fetchApiJson<LabAnalysisResult>('/api/ai/analyze-lab', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
          });
        } catch (err) {
          if (err instanceof StaticHostUnavailableError) {
            analysis = await analyzeLabReportClient(dataUrl, mimeType);
          } else {
            throw err;
          }
        }
      }

      setResult(analysis);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تحليل ورقة التحاليل حالياً. يرجى التأكد من وضوح الصورة ثم المحاولة مجدداً.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const processLabFile = async (file: File) => {
    if (onBeforeScan && !onBeforeScan()) {
      return;
    }
    stopCamera();
    try {
      const { dataUrl, mimeType } = await prepareLabImageDataUrl(file);
      await analyzeDataUrl(dataUrl, mimeType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة ملف الصورة.');
    }
  };

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    if (onBeforeScan && !onBeforeScan()) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1080 },
          height: { ideal: 1440 },
        },
        audio: false,
      });

      setCameraActive(true);
      setCameraZoom(1);
      setTorchOn(false);

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => undefined);
      }

      const track = stream.getVideoTracks()[0] || null;
      activeTrackRef.current = track;
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          zoom?: { min: number; max: number };
          torch?: boolean;
        };
        setTorchSupported(Boolean(caps.torch));
        setHwZoomSupported(Boolean(caps.zoom && caps.zoom.max > 1));
      }
    } catch {
      setCameraActive(false);
      setCameraError('تعذر تشغيل البث المباشر للكاميرا؛ يمكنك فتح كاميرا الهاتف أو اختيار صورة من المعرض.');
    }
  };

  const handleZoomChange = (nextZoom: number) => {
    setCameraZoom(nextZoom);
    const track = activeTrackRef.current;
    if (track && hwZoomSupported && typeof track.getCapabilities === 'function') {
      const caps = track.getCapabilities() as MediaTrackCapabilities & {
        zoom?: { min: number; max: number };
      };
      if (caps.zoom) {
        const mapped = Math.min(caps.zoom.max, Math.max(caps.zoom.min, nextZoom));
        void track
          .applyConstraints({ advanced: [{ zoom: mapped } as MediaTrackConstraintSet] })
          .catch(() => undefined);
      }
    }
  };

  const toggleTorch = async () => {
    const track = activeTrackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const captureFromLiveCamera = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const cssScale = hwZoomSupported ? 1 : cameraZoom;
    const dataUrl = captureZoomedVideoFrame(video, cssScale);
    if (!dataUrl) return;
    stopCamera();
    void analyzeDataUrl(dataUrl, 'image/jpeg');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void processLabFile(file);
  };

  const resetLabScan = () => {
    stopCamera();
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    setCameraError(null);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#022c22] via-[#065f46] to-[#0f766e] p-5 text-white shadow-lg sm:p-7">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-lg bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
              <FlaskConical className="h-3.5 w-3.5" />
              <span>قارئ التحاليل الطبية الذكي · مدعوم بضوابط السلامة الطبية</span>
            </div>
            <h1 className="font-display mt-2.5 text-xl font-extrabold sm:text-2xl">
              قراءة وشرح أوراق التحاليل الطبية
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-emerald-50/90 sm:text-sm">
              صوّر ورقة التحليل بالكاميرا الطولية أو ارفعها من الاستوديو لاستخراج كل تحليل ومقارنة نتيجتك بالمعدل الطبيعي المطبوع بالورقة مع شرح مبسط لوظيفة كل عنصر في الجسم.
            </p>
          </div>

          {onOpenRadarLabs && (
            <button
              type="button"
              onClick={onOpenRadarLabs}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-white/25 bg-white/15 px-4 py-2 text-xs font-extrabold text-white transition-colors hover:bg-white/25"
            >
              <FlaskConical className="h-4 w-4 text-emerald-200" />
              <span>ابحث عن أقرب معمل تحاليل</span>
            </button>
          )}
        </div>
      </section>

      {/* Strict Non-Diagnostic Safety Banner */}
      <section
        aria-label="تنبيه السلامة الطبية"
        className="rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-xs dark:border-amber-800 dark:bg-amber-950/40"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="space-y-1 text-xs leading-relaxed text-amber-950 dark:text-amber-200">
            <p className="font-extrabold">ضوابط الأمان وعدم التشخيص الذاتي:</p>
            <p>
              يعرض قارئ التحاليل الأرقام والمعدلات المطبوعة على ورقتك فقط ويشرح وظيفة التحليل في الجسم بصورة تثقيفية مبسطة، ولا يقدّم أي تشخيص مرضي أو وصفة علاجية، ولا يستبدل مراجعة الطبيب المعالج.
            </p>
          </div>
        </div>
      </section>

      {/* Upload / Portrait Camera Capture Zone */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800">
            <FileSearch className="h-7 w-7" />
          </div>
          <h2 className="font-display mt-3 text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
            التقط صورة ورقة التحاليل أو اخترها من جهازك
          </h2>
          <p className="mt-1 max-w-lg text-xs text-slate-500 dark:text-slate-400">
            كاميرا تصوير طولية مثالية لصفحات التحاليل؛ وجّه الهاتف عمودياً في إضاءة جيدة ليظهر اسم التحليل والنتيجة والمعدل الطبيعي بوضوح.
          </p>

          {/* Portrait Live Camera Viewport */}
          <div
            className={
              cameraActive
                ? 'relative mx-auto mt-5 flex aspect-[3/4] min-h-[60vh] w-full max-w-[440px] items-center justify-center overflow-hidden rounded-3xl border border-teal-500/40 bg-slate-950 shadow-xl'
                : 'hidden'
            }
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              style={!hwZoomSupported && cameraZoom > 1 ? { transform: `scale(${cameraZoom})` } : undefined}
              className="h-full w-full origin-center object-cover transition-transform duration-150"
            />
            {cameraActive && (
              <>
                <div className="pointer-events-none absolute inset-5 rounded-2xl border-2 border-dashed border-emerald-400/70" />

                {/* Top Overlay Controls: Torch + Zoom Badge */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  {torchSupported ? (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      aria-label={torchOn ? 'إطفاء الفلاش' : 'تشغيل الفلاش'}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold shadow-md backdrop-blur-sm transition-colors ${
                        torchOn
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-900/75 text-white hover:bg-slate-900'
                      }`}
                    >
                      {torchOn ? <Flashlight className="h-4 w-4" /> : <FlashlightOff className="h-4 w-4" />}
                      <span>{torchOn ? 'الفلاش يعمل' : 'تشغيل الفلاش'}</span>
                    </button>
                  ) : (
                    <span className="rounded-xl bg-slate-900/70 px-3 py-1.5 text-[11px] font-bold text-emerald-100 backdrop-blur-sm">
                      وضع التصوير الطولي
                    </span>
                  )}

                  <span className="font-mono-num rounded-xl bg-slate-900/80 px-2.5 py-1 text-xs font-extrabold text-emerald-300 backdrop-blur-sm" dir="ltr">
                    {cameraZoom.toFixed(1)}x
                  </span>
                </div>

                {/* Bottom Zoom Slider Overlay */}
                <div className="absolute bottom-3 left-3 right-3 rounded-2xl bg-slate-950/75 px-3.5 py-2.5 backdrop-blur-md">
                  <div className="flex items-center gap-2.5 text-white">
                    <ZoomIn className="h-4 w-4 shrink-0 text-emerald-300" />
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.1}
                      value={cameraZoom}
                      onChange={(e) => handleZoomChange(Number(e.target.value))}
                      aria-label="تكبير الكاميرا"
                      className="h-2 w-full cursor-pointer accent-emerald-400"
                    />
                    <span className="font-mono-num text-[11px] font-bold text-emerald-200" dir="ltr">
                      3.0x
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          {cameraError && (
            <div className="mt-4 flex w-full max-w-lg flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-right text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{cameraError}</span>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>فتح كاميرا الهاتف</span>
              </button>
            </div>
          )}

          <div className="mt-5 flex w-full max-w-lg flex-col gap-3 sm:flex-row">
            {!cameraActive ? (
              <button
                type="button"
                disabled={analyzing}
                onClick={startLiveCamera}
                className="btn-3d-emerald inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs font-extrabold disabled:opacity-60 sm:text-sm"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>تصوير ورقة التحليل بالكاميرا</span>
              </button>
            ) : (
              <div className="flex flex-1 gap-2">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={captureFromLiveCamera}
                  className="btn-3d-emerald inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold disabled:opacity-60 sm:text-sm"
                >
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span>التقاط وتحليل الورقة</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="btn-3d-glass inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-4 text-xs font-extrabold"
                >
                  <StopCircle className="h-4 w-4 text-rose-600" />
                  <span>إيقاف</span>
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={analyzing}
              onClick={() => galleryInputRef.current?.click()}
              className="btn-3d-glass inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs font-extrabold disabled:opacity-60 sm:text-sm"
            >
              <ImageUp className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <span>رفع صورة من الاستوديو</span>
            </button>
          </div>
        </div>

        {/* Preview + Analyzing State */}
        {previewUrl && !cameraActive && (
          <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">معاينة ورقة التحليل المرفقة</span>
              <button
                type="button"
                onClick={resetLabScan}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>فحص ورقة أخرى</span>
              </button>
            </div>
            <div className="mx-auto mt-3 flex aspect-[3/4] max-h-[62vh] w-full max-w-[420px] justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              <img
                src={previewUrl}
                alt="صورة ورقة التحليل الطبي"
                className="h-full w-full rounded-xl object-contain"
              />
            </div>
          </div>
        )}

        {analyzing && (
          <div className="mt-6 flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50/70 p-6 text-center dark:border-teal-900 dark:bg-teal-950/30">
            <Loader2 className="h-8 w-8 animate-spin text-teal-700 dark:text-teal-400" />
            <p className="text-sm font-extrabold text-teal-950 dark:text-teal-200">
              جاري قراءة التحاليل ومطابقة المعدلات المطبوعة بالورقة...
            </p>
            <p className="text-xs text-teal-800 dark:text-teal-300">
              يتم الآن استخراج القيم وإعداد شرح مبسط لوظيفة كل تحليل في الجسم
            </p>
          </div>
        )}

        {error && (
          <GeminiErrorAlert
            error={error}
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          />
        )}
      </section>

      {/* Lab Results Table & Cards */}
      {result && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h2 className="font-display text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
                {result.reportTitleAr}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {result.confidenceNote}
                {result.sampleDate ? ` · تاريخ الورقة: ${result.sampleDate}` : ''}
              </p>
            </div>
            <span className="font-mono-num rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
              عدد البنود: {result.tests.length}
            </span>
          </div>

          {result.tests.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              لم نتمكن من قراءة بنود واضحة من هذه الصورة. يرجى التقاط صورة أوضح وأقرب لجدول التحاليل.
            </div>
          ) : (
            <>
              {/* Desktop Organized Arabic Table */}
              <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs md:block dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3.5 font-extrabold">اسم التحليل</th>
                      <th className="px-4 py-3.5 font-extrabold">نتيجتك</th>
                      <th className="px-4 py-3.5 font-extrabold">المعدل الطبيعي المطبوع بالورقة</th>
                      <th className="px-4 py-3.5 font-extrabold">الحالة</th>
                      <th className="px-4 py-3.5 font-extrabold">شرح مبسط لوظيفة التحليل في الجسم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {result.tests.map((row, idx) => (
                      <tr key={idx} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3.5 font-extrabold text-slate-900 dark:text-white">
                          {row.testName}
                        </td>
                        <td className="px-4 py-3.5 font-mono-num font-extrabold text-slate-900 dark:text-white" dir="ltr">
                          {row.resultValue} {row.unit}
                        </td>
                        <td className="px-4 py-3.5 font-mono-num text-slate-600 dark:text-slate-300">
                          {row.printedReferenceRange}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {getStatusBadge(row.status, row.statusLabelAr)}
                        </td>
                        <td className="px-4 py-3.5 leading-relaxed text-slate-600 dark:text-slate-300">
                          {row.simpleBodyFunctionAr}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards (No Horizontal Cutoff) */}
              <div className="space-y-3 md:hidden">
                {result.tests.map((row, idx) => (
                  <article
                    key={idx}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                        {row.testName}
                      </h3>
                      {getStatusBadge(row.status, row.statusLabelAr)}
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
                      <div>
                        <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">نتيجتك</span>
                        <span className="font-mono-num mt-0.5 block text-sm font-extrabold text-slate-900 dark:text-white" dir="ltr">
                          {row.resultValue} {row.unit}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          المعدل الطبيعي بالورقة
                        </span>
                        <span className="font-mono-num mt-0.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {row.printedReferenceRange}
                        </span>
                      </div>
                    </div>

                    <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <strong className="text-teal-800 dark:text-teal-300">وظيفته في الجسم: </strong>
                      {row.simpleBodyFunctionAr}
                    </p>
                  </article>
                ))}
              </div>
            </>
          )}

          {/* Post-Result Medical Consultation Reminder */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900/70 dark:bg-teal-950/30">
            <div className="flex items-start gap-3">
              <Stethoscope className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
              <div className="space-y-1 text-xs leading-relaxed text-teal-950 dark:text-teal-200">
                <p className="font-extrabold flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>التقييم الطبي المتخصص مسؤولية الطبيب:</span>
                </p>
                <p>{result.safetyNoticeAr}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
