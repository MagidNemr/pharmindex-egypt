import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import {
  Ban,
  Barcode,
  BookOpenCheck,
  Camera,
  FileText,
  FlaskConical,
  ImageUp,
  Info,
  Loader2,
  Package,
  Pill,
  Search,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  StopCircle,
  X,
} from 'lucide-react';
import type {
  Drug,
  HybridDrugRecord,
  HybridSearchResponse,
  PrescriptionScanResponse,
  ScanResponse,
} from '../types.ts';
import { isClientGeminiConfigured } from '../utils/clientGemini.ts';
import { prewarmLeafletFromOcr } from '../utils/leafletCache.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import {
  runStaticHybridSearch,
  runStaticReadPrescription,
  runStaticScanPackage,
} from '../utils/staticCatalogFallback.ts';

interface ScannerViewProps {
  initialMode?: ScannerMode;
  onSelectDrug: (id: number) => void;
  onSelectHybridDrug: (record: HybridDrugRecord) => void;
  onSearchInCatalog: (query: string) => void;
}

type ScannerMode = 'package' | 'prescription';

async function prepareImageDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  // Downscale oversized smartphone gallery photos smoothly so preview & AI upload are instant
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

export const ScannerView: React.FC<ScannerViewProps> = ({
  initialMode = 'package',
  onSelectDrug,
  onSelectHybridDrug,
  onSearchInCatalog,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<ScannerMode>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualBarcode, setManualBarcode] = useState('');
  const [barcodeMatches, setBarcodeMatches] = useState<Drug[] | null>(null);
  const [barcodeGlobalMatches, setBarcodeGlobalMatches] = useState<HybridDrugRecord[]>([]);
  const [barcodeAiFallback, setBarcodeAiFallback] = useState<HybridDrugRecord | null>(null);
  const [barcodeSearching, setBarcodeSearching] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [lastBarcodeDecoded, setLastBarcodeDecoded] = useState<string | null>(null);

  // Prescription Reader State
  const [rxPreviewUrl, setRxPreviewUrl] = useState<string | null>(null);
  const [rxLoading, setRxLoading] = useState(false);
  const [rxError, setRxError] = useState<string | null>(null);
  const [rxResult, setRxResult] = useState<PrescriptionScanResponse | null>(null);

  const stopCamera = () => {
    try {
      controlsRef.current?.stop();
    } catch {
      // ignore stop error
    }
    controlsRef.current = null;
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const lookupBarcodeInDb = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setBarcodeSearching(true);
    setLastBarcodeDecoded(clean);
    setManualBarcode(clean);
    setBarcodeGlobalMatches([]);
    setBarcodeAiFallback(null);
    try {
      const data = await fetchApiJson<HybridSearchResponse>(`/api/hybrid-search?barcode=${encodeURIComponent(clean)}`);
      setBarcodeMatches(data.localDrugs || []);
      setBarcodeGlobalMatches(data.globalDrugs || []);
      setBarcodeAiFallback(data.aiFallbackDrug || null);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          const fallback = await runStaticHybridSearch({ barcode: clean });
          setBarcodeMatches(fallback.localDrugs || []);
          setBarcodeGlobalMatches(fallback.globalDrugs || []);
          setBarcodeAiFallback(fallback.aiFallbackDrug || null);
          return;
        } catch {
          // fall through
        }
      }
      setBarcodeMatches([]);
    } finally {
      setBarcodeSearching(false);
    }
  };

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('المتصفح الحالي لا يدعم البث الحي للكاميرا. يمكنك فتح كاميرا الهاتف أو اختيار صورة من المعرض.');
      return;
    }

    try {
      const reader = new BrowserMultiFormatReader();
      setCameraActive(true);
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' } } },
        videoRef.current!,
        (result) => {
          if (result && mode === 'package') {
            const text = result.getText();
            if (text && text !== lastBarcodeDecoded) {
              lookupBarcodeInDb(text);
            }
          }
        }
      );
      controlsRef.current = controls;
    } catch {
      setCameraActive(false);
      setCameraError('تعذر تشغيل البث المباشر للكاميرا (تأكد من منح الإذن أو استخدم كاميرا الهاتف / اختيار صورة من المعرض).');
    }
  };

  const looksLikePrescription = (scan: ScanResponse): boolean => {
    const combined = `${scan.ocrResult.extractedText} ${scan.ocrResult.confidenceNote}`;
    if (/(^|\b)(rx|r\/|روشت|وصفة طبية|تؤخذ|قرص يوميا|كبسولة كل|مرتين يوميا|ثلاث مرات)(\b|$)/i.test(combined)) {
      return true;
    }
    const lineCount = scan.ocrResult.extractedText.split('\n').filter((l) => l.trim().length > 3).length;
    return lineCount >= 4 && (scan.ocrResult.searchKeywords?.length || 0) >= 3 && !scan.ocrResult.detectedBarcode;
  };

  const runGeminiPrescription = async (base64DataUrl: string, mimeType: string) => {
    setRxLoading(true);
    setRxError(null);
    setRxResult(null);
    try {
      if (isClientGeminiConfigured()) {
        const data = await runStaticReadPrescription(base64DataUrl, mimeType);
        setRxResult(data);
        return;
      }
      const data = await fetchApiJson<PrescriptionScanResponse>('/api/ai/read-prescription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64DataUrl, mimeType }),
      });
      setRxResult(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          const data = await runStaticReadPrescription(base64DataUrl, mimeType);
          setRxResult(data);
          return;
        } catch (clientErr) {
          setRxError(clientErr instanceof Error ? clientErr.message : 'تعذر تحليل صورة الروشتة بالذكاء الاصطناعي.');
          return;
        }
      }
      setRxError(err instanceof Error ? err.message : 'تعذر تحليل صورة الروشتة بالذكاء الاصطناعي.');
    } finally {
      setRxLoading(false);
    }
  };

  const runGeminiOcr = async (base64DataUrl: string, mimeType: string) => {
    setOcrLoading(true);
    setOcrError(null);
    setScanResult(null);
    try {
      const data = isClientGeminiConfigured()
        ? await runStaticScanPackage(base64DataUrl, mimeType)
        : await fetchApiJson<ScanResponse>('/api/ai/scan-package', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageBase64: base64DataUrl, mimeType }),
          });

      if (looksLikePrescription(data)) {
        setOcrLoading(false);
        setRxPreviewUrl(base64DataUrl);
        setMode('prescription');
        await runGeminiPrescription(base64DataUrl, mimeType);
        return;
      }
      prewarmLeafletFromOcr(data.ocrResult);
      setScanResult(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          const data = await runStaticScanPackage(base64DataUrl, mimeType);
          if (looksLikePrescription(data)) {
            setOcrLoading(false);
            setRxPreviewUrl(base64DataUrl);
            setMode('prescription');
            await runGeminiPrescription(base64DataUrl, mimeType);
            return;
          }
          prewarmLeafletFromOcr(data.ocrResult);
          setScanResult(data);
          return;
        } catch (clientErr) {
          setOcrError(clientErr instanceof Error ? clientErr.message : 'تعذر تحليل الصورة بالذكاء الاصطناعي.');
          return;
        }
      }
      setOcrError(err instanceof Error ? err.message : 'تعذر تحليل الصورة بالذكاء الاصطناعي.');
    } finally {
      setOcrLoading(false);
    }
  };

  const captureFromLiveCamera = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;

    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1400 / (video.videoWidth || 1280));
    canvas.width = Math.round((video.videoWidth || 1280) * scale);
    canvas.height = Math.round((video.videoHeight || 720) * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    if (mode === 'prescription') {
      setRxPreviewUrl(dataUrl);
      runGeminiPrescription(dataUrl, 'image/jpeg');
    } else {
      setPreviewUrl(dataUrl);
      runGeminiOcr(dataUrl, 'image/jpeg');
    }
  };

  const processSelectedImageFile = async (file: File) => {
    stopCamera();
    try {
      const { dataUrl, mimeType } = await prepareImageDataUrl(file);
      if (mode === 'prescription') {
        setRxPreviewUrl(dataUrl);
        await runGeminiPrescription(dataUrl, mimeType);
      } else {
        setPreviewUrl(dataUrl);
        try {
          const zxingReader = new BrowserMultiFormatReader();
          const barcodeResult = await zxingReader.decodeFromImageUrl(dataUrl);
          if (barcodeResult) {
            lookupBarcodeInDb(barcodeResult.getText());
          }
        } catch {
          // No barcode in uploaded photo — AI OCR handles package recognition
        }
        await runGeminiOcr(dataUrl, mimeType);
      }
    } catch (err) {
      if (mode === 'prescription') {
        setRxError(err instanceof Error ? err.message : 'تعذر معالجة صورة الروشتة.');
      } else {
        setOcrError(err instanceof Error ? err.message : 'تعذر معالجة صورة العبوة.');
      }
    }
  };

  const handleGalleryOrCameraFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedImageFile(file);
  };

  const currentPreviewUrl = mode === 'prescription' ? rxPreviewUrl : previewUrl;
  const isAnalyzing = mode === 'prescription' ? rxLoading : ocrLoading;

  const clearPreview = () => {
    if (mode === 'prescription') {
      setRxPreviewUrl(null);
      setRxResult(null);
      setRxError(null);
    } else {
      setPreviewUrl(null);
      setScanResult(null);
      setOcrError(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Hidden Gallery Input (no capture attribute -> opens Phone Gallery / Computer Files) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleGalleryOrCameraFile}
        className="hidden"
      />
      {/* Hidden Native Camera Fallback Input */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleGalleryOrCameraFile}
        className="hidden"
      />

      {/* Header + Mode Switcher */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {mode === 'package' ? 'المسح الذكي بالكاميرا والباركود (OCR)' : 'قارئ الروشتات الذكي (AI Prescription Reader)'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              {mode === 'package'
                ? 'صوّر عبوة الدواء أو الباركود مباشرة بالكاميرا، أو اختر صورة محفوظة من معرض الصور لتحليلها وعرض السعر والبدائل.'
                : 'صوّر الروشتة الطبية بالكاميرا أو اختر صورتها من المعرض ليقوم الذكاء الاصطناعي باستخراج الأدوية وعرض أسعارها بالجنيه وبدائلها.'}
            </p>
          </div>

          <div className="inline-flex shrink-0 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setMode('package')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                mode === 'package'
                  ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Package className="h-4 w-4" />
              <span>مسح عبوة أو باركود</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('prescription')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                mode === 'prescription'
                  ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <FileText className="h-4 w-4" />
              <span>قارئ الروشتات الذكي</span>
            </button>
          </div>
        </div>

        {/* Camera / Gallery Upload Area */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {/* Viewport is hidden until camera is active or a photo is selected — no empty black box */}
            <div
              className={
                cameraActive || currentPreviewUrl
                  ? 'relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-800'
                  : 'hidden'
              }
            >
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />

              {!cameraActive && currentPreviewUrl && (
                <>
                  <img
                    src={currentPreviewUrl}
                    alt={mode === 'prescription' ? 'معاينة صورة الروشتة' : 'معاينة عبوة الدواء'}
                    className="h-full w-full object-contain"
                  />
                  {!isAnalyzing && (
                    <button
                      type="button"
                      onClick={clearPreview}
                      aria-label="إزالة الصورة واختيار صورة أخرى"
                      className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-xl bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-md backdrop-blur-xs hover:bg-slate-900"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>مسح الصورة</span>
                    </button>
                  )}
                  {isAnalyzing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/65 text-white backdrop-blur-xs">
                      <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
                      <p className="text-xs font-bold">
                        {mode === 'prescription'
                          ? 'جاري قراءة الروشتة بالذكاء الاصطناعي...'
                          : 'جاري تحليل الصورة ومطابقة الأسعار والبدائل...'}
                      </p>
                    </div>
                  )}
                </>
              )}

              {cameraActive && (
                <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-teal-400/70" />
              )}
            </div>

            {cameraError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <span>{cameraError}</span>
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>فتح كاميرا الهاتف</span>
                </button>
              </div>
            )}

            {/* Clear Persistent Action Toolbar */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startLiveCamera}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-teal-800"
                >
                  <Camera className="h-4 w-4" />
                  <span>تصوير بالكاميرا</span>
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={captureFromLiveCamera}
                    disabled={isAnalyzing}
                    className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    <span>{mode === 'prescription' ? 'التقاط وقراءة الروشتة' : 'التقاط وقراءة العبوة'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <StopCircle className="h-4 w-4 text-red-600" />
                    <span>إيقاف</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                disabled={isAnalyzing}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 text-xs font-bold text-sky-900 shadow-xs transition-colors hover:bg-sky-100 disabled:opacity-60 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-950"
              >
                {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4 text-sky-700 dark:text-sky-300" />}
                <span>اختيار صورة من المعرض</span>
              </button>
            </div>
          </div>

          {/* Right Column: Barcode Lookup in Package mode OR Prescription Instructions in Rx mode */}
          <div className="space-y-5 lg:col-span-5">
            {mode === 'package' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                <div className="flex items-center gap-2">
                  <Barcode className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    البحث برقم الباركود
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  يُملأ تلقائياً عند التقاط الباركود بالكاميرا، أو يمكنك إدخال الرقم يدوياً:
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    lookupBarcodeInDb(manualBarcode);
                  }}
                  className="mt-3 flex gap-2"
                >
                  <input
                    type="text"
                    value={manualBarcode}
                    onChange={(e) => setManualBarcode(e.target.value)}
                    placeholder="مثال: 6221234567890"
                    dir="ltr"
                    className="font-mono-num h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={barcodeSearching}
                    className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  >
                    {barcodeSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    <span>بحث</span>
                  </button>
                </form>

                {lastBarcodeDecoded && barcodeMatches !== null && (
                  <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      نتيجة الباركود <span className="font-mono-num">{lastBarcodeDecoded}</span>:
                    </p>
                    {barcodeMatches.length > 0 && (
                      <div className="space-y-2">
                        {barcodeMatches.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onSelectDrug(m.id)}
                            className="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-white p-3 text-right hover:bg-teal-50 dark:border-teal-900 dark:bg-slate-900"
                          >
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">{m.trade_name_ar}</p>
                              <p className="text-xs text-slate-500">
                                {m.trade_name_en} · {m.strength}
                              </p>
                            </div>
                            <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400">
                              {m.price_egp !== null ? `${m.price_egp} ج.م` : '—'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {barcodeGlobalMatches.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">مطابقة عالمية (OpenFDA):</p>
                        {barcodeGlobalMatches.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => onSelectHybridDrug(g)}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white p-3 text-right hover:border-teal-600 dark:border-slate-800 dark:bg-slate-900"
                          >
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">{g.trade_name_ar}</p>
                              <p className="text-xs text-slate-500">{g.active_ingredient}</p>
                            </div>
                            <span className="text-xs font-semibold text-amber-700">عرض النشرة</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {barcodeAiFallback && (
                      <button
                        type="button"
                        onClick={() => onSelectHybridDrug(barcodeAiFallback)}
                        className="flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 p-3 text-right dark:border-amber-800 dark:bg-amber-950/40"
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">{barcodeAiFallback.trade_name_ar}</p>
                          <p className="text-xs text-slate-500">{barcodeAiFallback.active_ingredient}</p>
                        </div>
                        <span className="text-xs font-semibold text-teal-700">مرجع ذكي</span>
                      </button>
                    )}

                    {barcodeMatches.length === 0 && barcodeGlobalMatches.length === 0 && !barcodeAiFallback && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        هذا الباركود غير مسجل في القاعدة المحلية أو OpenFDA. التقط صورة وجه العبوة للتعرف عليه عبر OCR.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    إرشادات قراءة الروشتة بدقة
                  </h2>
                </div>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>• صوّر الروشتة في إضاءة جيدة وبشكل عمودي واضح دون اهتزاز.</li>
                  <li>• يقرأ المحرك الذكي الخط اليدوي والمطبوع ويستخرج أسماء الأدوية والتركيزات.</li>
                  <li>• تتم مطابقة كل دواء تلقائياً مع القاعدة المصرية لعرض السعر بالجنيه المصري والبدائل.</li>
                </ul>
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    تنبيه مهم: قراءة الروشتات آلياً أداة مساعدة فقط ولا تغني عن مراجعة الصيدلي للروشتة الورقية الأصلية قبل صرف أي دواء.
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Package OCR Results */}
      {mode === 'package' && ocrLoading && (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
          <span>جاري قراءة النصوص من العبوة ومطابقتها مع قاعدة البيانات...</span>
        </div>
      )}

      {mode === 'package' && ocrError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {ocrError}
        </div>
      )}

      {mode === 'package' && scanResult && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                نتائج التعرف على العبوة (OCR)
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{scanResult.ocrResult.confidenceNote}</p>
            </div>
            {(scanResult.ocrResult.detectedTradeName || scanResult.ocrResult.detectedActiveIngredient) && (
              <button
                type="button"
                onClick={() =>
                  onSearchInCatalog(
                    scanResult.ocrResult.detectedTradeName || scanResult.ocrResult.detectedActiveIngredient
                  )
                }
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                بحث في الفهرس عن «{scanResult.ocrResult.detectedTradeName || scanResult.ocrResult.detectedActiveIngredient}»
              </button>
            )}
          </div>

          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <dt className="text-xs text-slate-500">الاسم التجاري المكتشف</dt>
              <dd className="mt-1 font-bold text-slate-900 dark:text-white">
                {scanResult.ocrResult.detectedTradeName || 'غير محدد'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <dt className="text-xs text-slate-500">المادة الفعالة</dt>
              <dd className="mt-1 font-bold text-slate-900 dark:text-white">
                {scanResult.ocrResult.detectedActiveIngredient || 'غير محدد'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <dt className="text-xs text-slate-500">التركيز والشكل</dt>
              <dd className="mt-1 font-bold text-slate-900 dark:text-white">
                {[scanResult.ocrResult.detectedStrength, scanResult.ocrResult.detectedDosageForm]
                  .filter(Boolean)
                  .join(' · ') || 'غير محدد'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <dt className="text-xs text-slate-500">باركود مقروء</dt>
              <dd className="font-mono-num mt-1 font-bold text-slate-900 dark:text-white" dir="ltr">
                {scanResult.ocrResult.detectedBarcode || '—'}
              </dd>
            </div>
          </dl>

          {scanResult.ocrResult.medicalSummary && (
            <div className="overflow-hidden rounded-2xl border border-teal-200 bg-gradient-to-b from-teal-50/60 to-white dark:border-teal-900/60 dark:from-teal-950/30 dark:to-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 px-5 py-3.5 dark:border-teal-900/50">
                <div className="flex items-center gap-2">
                  <BookOpenCheck className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    الملخص الطبي الكامل للدواء
                  </h3>
                </div>
                {scanResult.matchedDrugs[0]?.price_egp !== null && scanResult.matchedDrugs[0]?.price_egp !== undefined ? (
                  <span className="font-mono-num rounded-xl bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white">
                    السعر في مصر: {scanResult.matchedDrugs[0].price_egp.toFixed(2)} ج.م
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300">
                    <FlaskConical className="h-4 w-4" />
                    <span>المادة الفعالة والتركيز المستنتجان</span>
                  </div>
                  <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                    {scanResult.ocrResult.medicalSummary.activeIngredientAndStrength}
                  </p>
                </div>

                {scanResult.ocrResult.medicalSummary.dosageSummary && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex items-center gap-2 text-xs font-bold text-sky-800 dark:text-sky-300">
                      <Info className="h-4 w-4" />
                      <span>الجرعة المعتادة المرجعية</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-6 text-slate-700 dark:text-slate-300">
                      {scanResult.ocrResult.medicalSummary.dosageSummary}
                    </p>
                  </div>
                )}

                {scanResult.ocrResult.medicalSummary.indications && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300">
                      <Stethoscope className="h-4 w-4" />
                      <span>دواعي الاستعمال</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-6 text-slate-700 dark:text-slate-300">
                      {scanResult.ocrResult.medicalSummary.indications}
                    </p>
                  </div>
                )}

                {scanResult.ocrResult.medicalSummary.sideEffects && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <ShieldAlert className="h-4 w-4" />
                      <span>الأعراض الجانبية المحتملة</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-6 text-slate-700 dark:text-slate-300">
                      {scanResult.ocrResult.medicalSummary.sideEffects}
                    </p>
                  </div>
                )}

                {scanResult.ocrResult.medicalSummary.contraindicationsAndWarnings && (
                  <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 md:col-span-2 dark:border-red-900/50 dark:bg-red-950/20">
                    <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-400">
                      <Ban className="h-4 w-4" />
                      <span>موانع الاستخدام والتحذيرات</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-6 text-slate-800 dark:text-slate-200">
                      {scanResult.ocrResult.medicalSummary.contraindicationsAndWarnings}
                    </p>
                  </div>
                )}

                {(() => {
                  const egyptianAlts = Array.from(
                    new Set([
                      ...scanResult.matchedDrugs.flatMap((d) => d.alternatives || []),
                      ...(scanResult.ocrResult.medicalSummary?.egyptianAlternatives || []),
                    ])
                  ).filter(Boolean);
                  if (egyptianAlts.length === 0) return null;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 md:col-span-2 dark:border-slate-800 dark:bg-slate-950/60">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        البدائل والمثائل المتاحة في مصر (اضغط للبحث عن البديل وسعره):
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {egyptianAlts.slice(0, 8).map((alt) => (
                          <button
                            key={alt}
                            type="button"
                            onClick={() => onSearchInCatalog(alt)}
                            dir="ltr"
                            className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:border-teal-600 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
                          >
                            {alt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {scanResult.ocrResult.extractedText && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs font-semibold text-slate-500">النص الكامل المستخرج:</p>
              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {scanResult.ocrResult.extractedText}
              </p>
            </div>
          )}

          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              الأدوية المطابقة بالأسعار في مصر ({scanResult.matchedDrugs.length + (scanResult.globalDrugs?.length || 0) + (scanResult.aiFallbackDrug ? 1 : 0)})
            </h3>
            {scanResult.matchedDrugs.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {scanResult.matchedDrugs.map((drug) => (
                  <button
                    key={drug.id}
                    type="button"
                    onClick={() => onSelectDrug(drug.id)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-4 text-right transition-colors hover:border-teal-600 dark:border-slate-800"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{drug.trade_name_ar}</p>
                      <p className="text-xs text-slate-500">
                        {drug.trade_name_en} · {drug.strength} · {drug.dosage_form}
                      </p>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400">
                      {drug.price_egp !== null ? `${drug.price_egp.toFixed(2)} ج.م` : '—'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {scanResult.globalDrugs && scanResult.globalDrugs.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {scanResult.globalDrugs.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onSelectHybridDrug(g)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-4 text-right transition-colors hover:border-teal-600 dark:border-slate-800"
                  >
                    <div>
                      <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">{g.sourceLabel}</p>
                      <p className="font-bold text-slate-900 dark:text-white">{g.trade_name_ar}</p>
                      <p className="text-xs text-slate-500">{g.active_ingredient}</p>
                    </div>
                    <span className="text-xs font-semibold text-amber-700">عرض النشرة</span>
                  </button>
                ))}
              </div>
            )}

            {scanResult.aiFallbackDrug && (
              <button
                type="button"
                onClick={() => onSelectHybridDrug(scanResult.aiFallbackDrug!)}
                className="mt-3 flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 p-4 text-right dark:border-amber-800 dark:bg-amber-950/40"
              >
                <div>
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {scanResult.aiFallbackDrug.sourceLabel}
                  </p>
                  <p className="font-bold text-slate-900 dark:text-white">{scanResult.aiFallbackDrug.trade_name_ar}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {scanResult.aiFallbackDrug.active_ingredient}
                  </p>
                </div>
                <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">عرض البطاقة الكاملة</span>
              </button>
            )}

            {scanResult.matchedDrugs.length === 0 &&
              (!scanResult.globalDrugs || scanResult.globalDrugs.length === 0) &&
              !scanResult.aiFallbackDrug && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  لم يتم التعرف على دواء مطابق؛ حاول تقريب الكاميرا من اسم الدواء بوضوح.
                </p>
              )}
          </div>
        </section>
      )}

      {/* AI Prescription Reader Results */}
      {mode === 'prescription' && rxLoading && (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
          <span>جاري فك خط الروشتة واستخراج الأدوية ومطابقة أسعارها وبدائلها من قاعدة البيانات...</span>
        </div>
      )}

      {mode === 'prescription' && rxError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {rxError}
        </div>
      )}

      {mode === 'prescription' && rxResult && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              الأدوية المستخرجة من الروشتة ({rxResult.medications.length})
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{rxResult.confidenceNote}</p>
          </div>

          {rxResult.extractedText && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs font-semibold text-slate-500">النص المقروء من الروشتة:</p>
              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {rxResult.extractedText}
              </p>
              {rxResult.doctorNotes && (
                <p className="mt-2 border-t border-slate-200 pt-2 text-xs text-teal-700 dark:border-slate-800 dark:text-teal-400">
                  <strong>ملاحظات الروشتة:</strong> {rxResult.doctorNotes}
                </p>
              )}
            </div>
          )}

          {rxResult.medications.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              لم يتضح أي اسم دواء في هذه الصورة؛ جرب التقاط صورة أقرب وأكثر وضوحاً للروشتة.
            </div>
          ) : (
            <div className="space-y-4">
              {rxResult.medications.map((med, index) => {
                const altNames = Array.from(
                  new Set([
                    ...med.extracted.suggestedAlternatives,
                    ...med.localMatches.flatMap((m) => m.alternatives || []),
                  ])
                ).filter(Boolean);

                return (
                  <div
                    key={`${med.extracted.rawName}-${index}`}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400">
                          <Pill className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                            {med.extracted.normalizedNameAr}
                          </h3>
                          <p className="font-mono-num text-xs text-slate-500" dir="ltr">
                            {med.extracted.normalizedNameEn}
                            {med.extracted.rawName && med.extracted.rawName !== med.extracted.normalizedNameEn
                              ? ` (المكتوب: ${med.extracted.rawName})`
                              : ''}
                          </p>
                          {(med.extracted.strengthOrDose ||
                            med.extracted.dosageForm ||
                            med.extracted.frequencyNote) && (
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                              {[med.extracted.strengthOrDose, med.extracted.dosageForm, med.extracted.frequencyNote]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onSearchInCatalog(med.extracted.normalizedNameEn || med.extracted.normalizedNameAr)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        بحث في الفهرس
                      </button>
                    </div>

                    {/* Matched Egyptian DB products */}
                    {med.localMatches.length > 0 && (
                      <div className="mt-4 space-y-2">
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          الأسعار المسجلة في القاعدة المصرية:
                        </p>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {med.localMatches.map((local) => (
                            <button
                              key={local.id}
                              type="button"
                              onClick={() => onSelectDrug(local.id)}
                              className="flex items-center justify-between rounded-xl border border-teal-200 bg-white p-3.5 text-right transition-colors hover:border-teal-600 dark:border-teal-900 dark:bg-slate-900"
                            >
                              <div>
                                <p className="text-sm font-bold text-slate-900 dark:text-white">{local.trade_name_ar}</p>
                                <p className="text-xs text-slate-500">
                                  {local.trade_name_en} · {local.dosage_form}
                                </p>
                              </div>
                              <div className="text-left">
                                {local.price_egp !== null ? (
                                  <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400">
                                    {local.price_egp.toFixed(2)} ج.م
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400">قيد التحديث</span>
                                )}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Fallback AI Info when not in Local DB */}
                    {med.localMatches.length === 0 && med.fallbackInfo && (
                      <button
                        type="button"
                        onClick={() => onSelectHybridDrug(med.fallbackInfo!)}
                        className="mt-4 flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-right dark:border-amber-800 dark:bg-amber-950/40"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {med.fallbackInfo.trade_name_ar} ({med.fallbackInfo.active_ingredient})
                          </p>
                          <p className="text-[11px] text-amber-800 dark:text-amber-300">
                            غير مسجل محلياً — اضغط لعرض البطاقة العلمية المرجعية
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">عرض التفاصيل</span>
                      </button>
                    )}

                    {/* Clickable Alternatives */}
                    {altNames.length > 0 && (
                      <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                        <p className="mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          البدائل المقترحة (اضغط للبحث الفوري عن البديل وسعره):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {altNames.slice(0, 6).map((alt) => (
                            <button
                              key={alt}
                              type="button"
                              onClick={() => onSearchInCatalog(alt)}
                              dir="ltr"
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-teal-700 hover:border-teal-600 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-400"
                            >
                              {alt}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
