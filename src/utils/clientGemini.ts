import { GoogleGenAI, Type } from '@google/genai';
import type {
  Drug,
  DrugInteractionResult,
  DrugLeafletData,
  HybridDrugRecord,
  LabAnalysisResult,
  LabResultStatus,
  OcrScanResult,
  PrescriptionExtractedMed,
} from '../types.ts';

declare const process: {
  env: {
    GEMINI_API_KEY?: string;
    API_KEY?: string;
  };
};

const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-2.5-flash-lite',
] as const;
const RETRY_DELAY_MS = 1200;
const KEY_COOLDOWN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
const AI_CACHE_STORAGE_KEY = 'egypt_drug_gemini_cache_v1';
const MAX_AI_CACHE_ENTRIES = 40;
export const TECHNICAL_ERROR_MARKER = '\nالسبب التقني: ';

const unavailableModels = new Set<string>();

const clientPool = new Map<string, GoogleGenAI>();
const exhaustedKeyCooldowns = new Map<string, number>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const resolvedAiCache = new Map<string, { value: unknown; expiresAt: number }>();
const lookupSessionCache = new Map<string, { value: HybridDrugRecord | null; expiresAt: number }>();
let activeKeyIndex = 0;

function readRawGeminiKeyEnv(): string {
  const primary =
    import.meta.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.API_KEY || '';
  if (primary && primary.trim() && primary.trim() !== 'MY_GEMINI_API_KEY') {
    return primary;
  }
  const fallback = process.env.GEMINI_API_KEY || process.env.API_KEY || '';
  if (fallback && fallback.trim() && fallback.trim() !== 'MY_GEMINI_API_KEY') {
    return fallback;
  }
  return '';
}

function parseClientGeminiKeys(): string[] {
  const raw = readRawGeminiKeyEnv();
  if (!raw) return [];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of String(raw).split(/[,;\n\r]+/)) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === 'MY_GEMINI_API_KEY' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    keys.push(trimmed);
  }
  return keys;
}

function getClientGeminiKeysOrThrow(): string[] {
  const keys = parseClientGeminiKeys();
  if (keys.length === 0) {
    throw new Error(
      `لم يتم ضبط مفتاح Gemini API في إعدادات الاستضافة.${TECHNICAL_ERROR_MARKER}Missing VITE_GEMINI_API_KEY / GEMINI_API_KEY / API_KEY`
    );
  }
  return keys;
}

function getClientForKey(apiKey: string): GoogleGenAI {
  let client = clientPool.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey });
    clientPool.set(apiKey, client);
  }
  return client;
}

export function isClientGeminiConfigured(): boolean {
  return parseClientGeminiKeys().length > 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeKeyPart(value: string | undefined | null): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildMediaFingerprint(mimeType: string, cleanBase64: string): string {
  const len = cleanBase64.length;
  const head = cleanBase64.slice(0, 64);
  const midStart = Math.max(0, Math.floor(len / 2) - 32);
  const mid = cleanBase64.slice(midStart, midStart + 64);
  const tail = cleanBase64.slice(Math.max(0, len - 64));
  return `${mimeType || 'image/jpeg'}|${len}|${head}|${mid}|${tail}`;
}

function dedupeInFlight<T>(key: string, executor: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }
  const promise = executor().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

interface StoredAiCacheEntry {
  value: unknown;
  expiresAt: number;
  savedAt: number;
}

function readStoredAiCacheMap(): Record<string, StoredAiCacheEntry> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(AI_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, StoredAiCacheEntry>;
  } catch {
    return {};
  }
}

function writeStoredAiCacheEntry(key: string, value: unknown, ttlMs: number): void {
  const now = Date.now();
  const expiresAt = now + ttlMs;
  resolvedAiCache.set(key, { value, expiresAt });
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const map = readStoredAiCacheMap();
    const cleanedEntries = Object.entries(map).filter(
      ([k, entry]) =>
        k !== key &&
        entry &&
        typeof entry === 'object' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
    );
    cleanedEntries.push([key, { value, expiresAt, savedAt: now }]);
    cleanedEntries.sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));
    const trimmed = Object.fromEntries(cleanedEntries.slice(0, MAX_AI_CACHE_ENTRIES));
    window.localStorage.setItem(AI_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Fallback gracefully if storage quota is full or blocked
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          AI_CACHE_STORAGE_KEY,
          JSON.stringify({ [key]: { value, expiresAt, savedAt: now } })
        );
      }
    } catch {
      // Ignore unrecoverable storage errors
    }
  }
}

function readCachedAiResult<T>(key: string): T | undefined {
  const now = Date.now();
  const mem = resolvedAiCache.get(key);
  if (mem) {
    if (mem.expiresAt > now) {
      return mem.value as T;
    }
    resolvedAiCache.delete(key);
  }
  const map = readStoredAiCacheMap();
  const stored = map[key];
  if (stored && typeof stored.expiresAt === 'number' && stored.expiresAt > now) {
    resolvedAiCache.set(key, { value: stored.value, expiresAt: stored.expiresAt });
    return stored.value as T;
  }
  return undefined;
}

async function withPersistentAiCache<T>(
  key: string,
  ttlMs: number,
  executor: () => Promise<T>,
  shouldPersist: (val: T) => boolean = () => true
): Promise<T> {
  const cached = readCachedAiResult<T>(key);
  if (cached !== undefined) {
    return cached;
  }
  return dedupeInFlight(key, async () => {
    const fresh = await executor();
    if (shouldPersist(fresh)) {
      writeStoredAiCacheEntry(key, fresh, ttlMs);
    }
    return fresh;
  });
}

function sanitizeKeyTokens(text: string): string {
  return text.replace(/AIza[0-9A-Za-z_-]{20,}/g, 'AIza***');
}

function tryParseJsonErrorSummary(text: string): string | null {
  const trimmed = text.trim();
  const braceStart = trimmed.indexOf('{');
  if (braceStart === -1) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(braceStart)) as {
      error?: { code?: number | string; status?: string; message?: string };
      message?: string;
      status?: string;
      code?: number | string;
    };
    const errObj = parsed.error || parsed;
    const prefix = [errObj.code, errObj.status].filter(Boolean).join(' ');
    const body = typeof errObj.message === 'string' ? errObj.message.trim() : '';
    if (body) {
      return prefix ? `[${prefix}] ${body}` : body;
    }
  } catch {
    // Not a JSON payload
  }
  return null;
}

export function extractTechnicalErrorDetail(err: unknown): string {
  if (!err) return '';
  let raw = '';
  if (typeof err === 'string') {
    raw = err;
  } else if (err instanceof Error) {
    raw = err.message || err.name || '';
  } else if (typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) {
      raw = record.message;
    } else {
      try {
        raw = JSON.stringify(err);
      } catch {
        raw = String(err);
      }
    }
  } else {
    raw = String(err);
  }

  raw = raw.trim();
  if (!raw) return '';

  const markerIdx = raw.indexOf(TECHNICAL_ERROR_MARKER);
  if (markerIdx !== -1) {
    return raw.slice(markerIdx + TECHNICAL_ERROR_MARKER.length).trim();
  }

  const parsedJson = tryParseJsonErrorSummary(raw);
  const normalized = sanitizeKeyTokens((parsedJson || raw).replace(/\s+/g, ' ').trim());
  return normalized.length > 320 ? `${normalized.slice(0, 317)}...` : normalized;
}

function extractRawErrorText(err: unknown): string {
  if (!err) return '';
  if (err instanceof Error) return `${err.name} ${err.message}`;
  if (typeof err === 'object') {
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = extractRawErrorText(err).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('no longer available') ||
    msg.includes('not supported for generatecontent') ||
    msg.includes('is deprecated') ||
    (msg.includes('model') && msg.includes('unavailable'))
  );
}

function isQuotaOrKeyRotationError(err: unknown): boolean {
  const msg = extractRawErrorText(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('try again') ||
    msg.includes('api_key_invalid') ||
    msg.includes('invalid api key') ||
    msg.includes('api key not valid') ||
    msg.includes('api key expired') ||
    msg.includes('permission_denied') ||
    msg.includes('403') ||
    msg.includes('401')
  );
}

function isQuotaExhaustedOnly(err: unknown): boolean {
  const msg = extractRawErrorText(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('api_key_invalid') ||
    msg.includes('invalid api key') ||
    msg.includes('api key not valid') ||
    msg.includes('api key expired') ||
    msg.includes('permission_denied') ||
    msg.includes('403') ||
    msg.includes('401')
  );
}

function isTimeoutOrAbortError(err: unknown): boolean {
  const msg = extractRawErrorText(err).toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('20000ms') ||
    msg.includes('aborterror') ||
    msg.includes('aborted')
  );
}

function isNetworkOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = extractRawErrorText(err).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('err_internet_disconnected')
  );
}

function getArabicSummaryForError(err: unknown): string {
  const msg = extractRawErrorText(err).toLowerCase();
  if (msg.includes('vite_gemini_api_key') || msg.includes('gemini_api_key')) {
    return 'لم يتم ضبط مفتاح Gemini API في إعدادات الاستضافة.';
  }
  if (isNetworkOfflineError(err)) {
    return 'لا يوجد اتصال بالإنترنت أو تعذّر الوصول للشبكة؛ تأكد من اتصالك ثم أعد المحاولة.';
  }
  if (isTimeoutOrAbortError(err)) {
    return 'انتهت مهلة انتظار الخدمة (20 ثانية)؛ يرجى المحاولة مرة أخرى.';
  }
  if (
    msg.includes('api_key_invalid') ||
    msg.includes('invalid api key') ||
    msg.includes('api key not valid') ||
    msg.includes('api key expired') ||
    msg.includes('permission_denied') ||
    msg.includes('403') ||
    msg.includes('401')
  ) {
    return 'تعذر التحقق من صلاحية مفتاح Gemini API حالياً.';
  }
  if (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  ) {
    return 'ضغط مؤقت على الخدمة (429)، جرّب بعد دقيقة.';
  }
  if (msg.includes('503') || msg.includes('unavailable') || msg.includes('high demand') || msg.includes('overloaded')) {
    return 'ضغط مؤقت على خوادم الذكاء الاصطناعي، جرّب بعد دقيقة.';
  }
  if (msg.includes('404') || msg.includes('not_found') || msg.includes('model')) {
    return 'تعذر الوصول إلى نموذج الذكاء الاصطناعي المطلوب حالياً.';
  }
  if (msg.includes('network')) {
    return 'تعذر الاتصال بالإنترنت؛ يرجى التأكد من استقرار الشبكة ثم المحاولة مرة أخرى.';
  }
  return 'تعذر إتمام طلب الذكاء الاصطناعي حالياً. يرجى المحاولة مرة أخرى بعد لحظات.';
}

export function toArabicGeminiError(err: unknown): string {
  const rawMessage = err instanceof Error ? err.message : '';
  if (rawMessage.includes(TECHNICAL_ERROR_MARKER)) {
    return rawMessage;
  }
  const summary = getArabicSummaryForError(err);
  const technicalDetail = extractTechnicalErrorDetail(err);
  if (technicalDetail && technicalDetail !== summary) {
    return `${summary}${TECHNICAL_ERROR_MARKER}${technicalDetail}`;
  }
  return summary;
}

export function splitGeminiErrorMessage(input: unknown): {
  summary: string;
  technicalDetail: string | null;
} {
  const rawText = typeof input === 'string' ? input.trim() : extractTechnicalErrorDetail(input);
  if (!rawText) {
    return { summary: 'حدث خطأ غير متوقع.', technicalDetail: null };
  }
  const markerIdx = rawText.indexOf(TECHNICAL_ERROR_MARKER);
  if (markerIdx !== -1) {
    const summary = rawText.slice(0, markerIdx).trim();
    const technicalDetail = rawText.slice(markerIdx + TECHNICAL_ERROR_MARKER.length).trim() || null;
    return { summary: summary || 'تعذر إتمام الطلب حالياً.', technicalDetail };
  }

  // If the server returned a raw English/JSON error string directly, derive both Arabic summary and technical detail
  const looksLikeRawApiError =
    /^(?:\{|\[|\d{3}\b)/.test(rawText) ||
    /(api[_\s]?key|quota|resource_exhausted|permission_denied|not_found|failed to fetch|gemini|invalid_argument|rate limit|unavailable|overloaded)/i.test(
      rawText
    );
  if (looksLikeRawApiError) {
    return {
      summary: getArabicSummaryForError(rawText),
      technicalDetail: extractTechnicalErrorDetail(rawText) || rawText,
    };
  }

  return { summary: rawText, technicalDetail: null };
}

type GenerateContentRequestBody = Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>;

/**
 * Calls fallback Gemini models in order:
 * `["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"]`
 * - Automatically moves to the next model on 404 / not found / no longer available without erroring
 * - Automatic multi-key rotation when VITE_GEMINI_API_KEY contains comma-separated keys
 * - Silent switch to the next healthy key on 429 / Quota Exceeded / rate-limit errors
 */
async function callGenerateContentWithTimeout(
  ai: GoogleGenAI,
  model: string,
  request: GenerateContentRequestBody
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Request timeout after ${REQUEST_TIMEOUT_MS}ms`));
    }, REQUEST_TIMEOUT_MS);
  });

  const requestWithSignal: GenerateContentRequestBody = {
    ...request,
    config: {
      ...(request.config || {}),
      abortSignal: controller.signal,
    },
  };

  try {
    return await Promise.race([
      ai.models.generateContent({
        ...requestWithSignal,
        model,
      }),
      timeoutPromise,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateContentWithResilience(request: GenerateContentRequestBody) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      `لا يوجد اتصال بالإنترنت حالياً؛ تأكد من الشبكة ثم أعد المحاولة.${TECHNICAL_ERROR_MARKER}Browser offline (navigator.onLine === false)`
    );
  }

  const keys = getClientGeminiKeysOrThrow();
  let lastError: unknown = null;
  const maxPasses = 2;

  for (let pass = 0; pass < maxPasses; pass++) {
    const candidateModels = GEMINI_FALLBACK_MODELS.filter((m) => !unavailableModels.has(m));
    const modelsToTry = candidateModels.length > 0 ? candidateModels : [...GEMINI_FALLBACK_MODELS];
    let encounteredRetryableQuotaOrBusy = false;

    for (const model of modelsToTry) {
      const now = Date.now();
      const startIdx = activeKeyIndex % keys.length;
      const orderedIndices: number[] = [];

      // Prefer keys that are not currently in a 429 cooldown window
      for (let offset = 0; offset < keys.length; offset++) {
        const idx = (startIdx + offset) % keys.length;
        const cooldownUntil = exhaustedKeyCooldowns.get(keys[idx]) || 0;
        if (cooldownUntil <= now) {
          orderedIndices.push(idx);
        }
      }
      // Fallback to cooled-down keys in order if all keys are currently marked exhausted
      if (orderedIndices.length === 0) {
        for (let offset = 0; offset < keys.length; offset++) {
          orderedIndices.push((startIdx + offset) % keys.length);
        }
      }

      for (const idx of orderedIndices) {
        const key = keys[idx];
        const ai = getClientForKey(key);
        try {
          const result = await callGenerateContentWithTimeout(ai, model, request);
          exhaustedKeyCooldowns.delete(key);
          activeKeyIndex = idx;
          return result;
        } catch (err) {
          lastError = err;
          if (isNetworkOfflineError(err) || isTimeoutOrAbortError(err)) {
            throw new Error(toArabicGeminiError(err));
          }
          if (isModelUnavailableError(err)) {
            unavailableModels.add(model);
            break;
          }
          if (!isQuotaOrKeyRotationError(err)) {
            throw new Error(toArabicGeminiError(err));
          }
          encounteredRetryableQuotaOrBusy = true;
          if (isQuotaExhaustedOnly(err)) {
            exhaustedKeyCooldowns.set(key, Date.now() + KEY_COOLDOWN_MS);
          }
          // Advance pointer so subsequent requests start from the next candidate key
          activeKeyIndex = (idx + 1) % keys.length;
        }
      }
    }

    if (!encounteredRetryableQuotaOrBusy || pass >= maxPasses - 1) {
      break;
    }
    await sleep(RETRY_DELAY_MS);
  }

  throw new Error(toArabicGeminiError(lastError));
}

export async function analyzeDrugImageClient(base64Data: string, mimeType: string): Promise<OcrScanResult> {
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const dedupeKey = `ocr:${buildMediaFingerprint(mimeType, cleanBase64)}`;

  return withPersistentAiCache(dedupeKey, 24 * 60 * 60_000, async () => {
    const response = await generateContentWithResilience({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          },
          {
            text: `أنت صيدلي خبير بسوق الدواء المصري. حلل هذه الصورة لعبوة دواء أو شريط دواء أو روشتة طبية بدقة.
1. استخرج النصوص الظاهرة (عربي وإنجليزي) ورقم الباركود إن ظهر.
2. تعرّف على الاسم التجاري للدواء حتى لو كان الاسم التجاري فقط هو الظاهر في الصورة (مثل Omez أو Panadol أو Augmentin أو Concor أو Cataflam أو Antinal).
3. استنتج بدقة علمية المادة الفعالة (detectedActiveIngredient) بالإنجليزية القياسية بدقة تامة دون الخلط بين المواد المتشابهة (مثلاً فرّق بدقة بين Omeprazole و Esomeprazole و Pantoprazole، وإذا كان الدواء بمادة واحدة لا تضف مواد أخرى)، وحدد التركيز (detectedStrength) والشكل الدوائي (detectedDosageForm).
4. اكتب ملخصاً طبياً شاملاً ودقيقاً باللغة العربية (medicalSummary) يتضمن:
   - activeIngredientAndStrength: المادة الفعالة الدقيقة والتركيز الكامل.
   - indications: دواعي الاستعمال الرئيسية بشكل واضح ومنظم.
   - sideEffects: الأعراض الجانبية المحتملة.
   - contraindicationsAndWarnings: موانع الاستخدام والتحذيرات المهمة.
   - dosageSummary: الجرعة المعتادة المرجعية.
5. مهم جداً: لا تقترح أو تخترع أسماء بدائل تجارية من عندك؛ اجعل egyptianAlternatives مصفوفة فارغة []. سيتم جلب المثائل المتاحة حصرياً من قاعدة البيانات المحلية حسب المادة الفعالة والتركيز.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedText: { type: Type.STRING },
            detectedTradeName: { type: Type.STRING },
            detectedActiveIngredient: { type: Type.STRING },
            detectedStrength: { type: Type.STRING },
            detectedDosageForm: { type: Type.STRING },
            detectedBarcode: { type: Type.STRING },
            searchKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceNote: { type: Type.STRING },
            medicalSummary: {
              type: Type.OBJECT,
              properties: {
                activeIngredientAndStrength: { type: Type.STRING },
                indications: { type: Type.STRING },
                sideEffects: { type: Type.STRING },
                contraindicationsAndWarnings: { type: Type.STRING },
                dosageSummary: { type: Type.STRING },
                egyptianAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'activeIngredientAndStrength',
                'indications',
                'sideEffects',
                'contraindicationsAndWarnings',
                'egyptianAlternatives',
              ],
            },
          },
          required: [
            'extractedText',
            'detectedTradeName',
            'detectedActiveIngredient',
            'detectedStrength',
            'detectedDosageForm',
            'detectedBarcode',
            'searchKeywords',
            'confidenceNote',
            'medicalSummary',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<OcrScanResult>;
    return {
      extractedText: parsed.extractedText || '',
      detectedTradeName: parsed.detectedTradeName || '',
      detectedActiveIngredient: parsed.detectedActiveIngredient || '',
      detectedStrength: parsed.detectedStrength || '',
      detectedDosageForm: parsed.detectedDosageForm || '',
      detectedBarcode: parsed.detectedBarcode || '',
      searchKeywords: Array.isArray(parsed.searchKeywords) ? parsed.searchKeywords : [],
      confidenceNote: parsed.confidenceNote || 'تم تحليل الصورة وإعداد الملخص الطبي بنجاح.',
      medicalSummary: parsed.medicalSummary
        ? {
            activeIngredientAndStrength:
              parsed.medicalSummary.activeIngredientAndStrength ||
              [parsed.detectedActiveIngredient, parsed.detectedStrength].filter(Boolean).join(' · ') ||
              'غير محدد',
            indications: parsed.medicalSummary.indications || '',
            sideEffects: parsed.medicalSummary.sideEffects || '',
            contraindicationsAndWarnings: parsed.medicalSummary.contraindicationsAndWarnings || '',
            dosageSummary: parsed.medicalSummary.dosageSummary || '',
            egyptianAlternatives: [],
          }
        : undefined,
    };
  });
}

export interface ClientPrescriptionRaw {
  extractedText: string;
  doctorNotes: string;
  confidenceNote: string;
  medications: PrescriptionExtractedMed[];
}

export async function analyzePrescriptionClient(
  base64Data: string,
  mimeType: string
): Promise<ClientPrescriptionRaw> {
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const dedupeKey = `rx:${buildMediaFingerprint(mimeType, cleanBase64)}`;

  return withPersistentAiCache(dedupeKey, 24 * 60 * 60_000, async () => {
    const response = await generateContentWithResilience({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          },
          {
            text: `أنت صيدلي خبير بقراءة الروشتات الطبية في السوق المصري (الخط اليدوي والمطبوع).
اتبع قواعد الأمان الدوائي ومنع التخمين التالية بصرامة:
1. حلّل شكل الحروف الصاعدة والهابطة واتصال الأحرف في خط الطبيب، وقارنها بأسماء الأدوية المسجلة في السوق المصري (مثل: Augmentin, Hibiotic, Megamox, Curam, Panadol, Cataflam, Brufen, Congestal, Omez, Antinal, Controloc, Nexium, Concor, Amaryl, Glucophage, Flagyl, Tavanic, Zithromax, Ciprofar، إلخ).
2. استخرج لكل دواء مكتوب في الصورة:
   - rawName: ما يظهر من شكل الحروف كما كُتب.
   - normalizedNameEn: "الاحتمال الأرجح" لاسم الدواء بالإنجليزية المتداول في مصر.
   - normalizedNameAr: "الاحتمال الأرجح" بالعربية.
   - activeIngredient: المادة الفعالة القياسية بالإنجليزية بدقة تامة.
   - strengthOrDose: التركيز المكتوب (مثل 500mg أو 1g أو 125mg/5ml).
   - dosageForm: الشكل الدوائي (أقراص / كبسولات / شراب / حقن / نقط / مرهم).
   - frequencyNote: الجرعة والتكرار المكتوب إن وُجد.
   - confidencePercent: نسبة الثقة في القراءة من 0 إلى 100.
   - isAmbiguous: اضبطها true إذا كان الخط غير واضح أو متشابه الحروف مع أكثر من دواء مصري (أو إذا كانت الثقة أقل من 85%).
   - possibleAlternatives: في حال وجود أي غموض أو تشابه في شكل الحروف، ممنوع التخمين بدواء واحد قاطع؛ قدّم من 2 إلى 4 احتمالات بديلة حقيقية في السوق المصري تتطابق في شكل الحروف المكتوبة (nameEn, nameAr, activeIngredient, strength, dosageForm, reason).
3. اجعل suggestedAlternatives مصفوفة فارغة [] (تُجلب المثائل من قاعدة البيانات فقط).
4. لا تخترع أدوية غير موجودة في الصورة، واذكر بوضوح داخل confidenceNote أي مواضع غير واضحة أو تحتاج مطابقة صيدلي.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedText: { type: Type.STRING },
            doctorNotes: { type: Type.STRING },
            confidenceNote: { type: Type.STRING },
            medications: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rawName: { type: Type.STRING },
                  normalizedNameEn: { type: Type.STRING },
                  normalizedNameAr: { type: Type.STRING },
                  activeIngredient: { type: Type.STRING },
                  strengthOrDose: { type: Type.STRING },
                  dosageForm: { type: Type.STRING },
                  frequencyNote: { type: Type.STRING },
                  confidencePercent: { type: Type.NUMBER },
                  isAmbiguous: { type: Type.BOOLEAN },
                  possibleAlternatives: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        nameEn: { type: Type.STRING },
                        nameAr: { type: Type.STRING },
                        activeIngredient: { type: Type.STRING },
                        strength: { type: Type.STRING },
                        dosageForm: { type: Type.STRING },
                        reason: { type: Type.STRING },
                      },
                      required: ['nameEn', 'nameAr'],
                    },
                  },
                  suggestedAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['rawName', 'normalizedNameEn', 'normalizedNameAr', 'confidencePercent', 'isAmbiguous'],
              },
            },
          },
          required: ['extractedText', 'confidenceNote', 'medications'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ClientPrescriptionRaw>;
    return {
      extractedText: parsed.extractedText || '',
      doctorNotes: parsed.doctorNotes || '',
      confidenceNote: parsed.confidenceNote || 'تمت قراءة الروشتة بنجاح.',
      medications: Array.isArray(parsed.medications)
        ? parsed.medications.slice(0, 12).map((m) => {
            const rawConf = typeof m.confidencePercent === 'number' ? m.confidencePercent : 75;
            const confidencePercent = Math.max(10, Math.min(100, Math.round(rawConf)));
            const possibleAlternatives = Array.isArray(m.possibleAlternatives)
              ? m.possibleAlternatives
                  .filter((c) => c && (c.nameEn || c.nameAr))
                  .slice(0, 4)
                  .map((c) => ({
                    nameEn: c.nameEn || c.nameAr || '',
                    nameAr: c.nameAr || c.nameEn || '',
                    activeIngredient: c.activeIngredient || '',
                    strength: c.strength || '',
                    dosageForm: c.dosageForm || '',
                    reason: c.reason || '',
                  }))
              : [];
            const isAmbiguous = Boolean(m.isAmbiguous) || confidencePercent < 85 || possibleAlternatives.length > 0;
            return {
              rawName: m.rawName || '',
              normalizedNameEn: m.normalizedNameEn || m.rawName || '',
              normalizedNameAr: m.normalizedNameAr || m.normalizedNameEn || m.rawName || '',
              activeIngredient: m.activeIngredient || '',
              strengthOrDose: m.strengthOrDose || '',
              dosageForm: m.dosageForm || '',
              frequencyNote: m.frequencyNote || '',
              confidencePercent,
              isAmbiguous,
              possibleAlternatives,
              suggestedAlternatives: [],
            };
          })
        : [],
    };
  });
}

export async function askDrugAdvisorClient(params: {
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  contextDrugs: Drug[];
}): Promise<string> {
  const lastTurn = params.history.length > 0 ? normalizeKeyPart(params.history[params.history.length - 1]?.content).slice(0, 64) : '';
  const dedupeKey = `advisor:${normalizeKeyPart(params.question)}|${params.history.length}|${lastTurn}|${params.contextDrugs
    .slice(0, 6)
    .map((d) => d.id)
    .join(',')}`;

  return withPersistentAiCache(dedupeKey, 30 * 60_000, async () => {
    const drugsSummary = params.contextDrugs.length
      ? params.contextDrugs
          .slice(0, 6)
          .map(
            (d) =>
              `- ${d.trade_name_ar} (${d.trade_name_en}) | المادة الفعالة: ${d.active_ingredient} | التركيز: ${d.strength} | الشكل: ${d.dosage_form} | السعر: راجع السعر الرسمي على العبوة أو في الصيدلية | التصنيف: ${d.therapeutic_class}`
          )
          .join('\n')
      : 'لا توجد سجلات مطابقة مباشرة في قاعدة البيانات الحالية لهذا الاستفسار.';

    const historyText = params.history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'المستخدم' : 'المستشار'}: ${m.content}`)
      .join('\n');

    const prompt = `${historyText ? `سجل المحادثة السابق:\n${historyText}\n\n` : ''}السياق المتاح من قاعدة بيانات فهرس الدواء المصري:\n${drugsSummary}\n\nسؤال المستخدم الحالي:\n${params.question}`;

    const response = await generateContentWithResilience({
      contents: prompt,
      config: {
        systemInstruction: `أنت «المستشار الدوائي الذكي» في تطبيق فهرس الدواء المصري (Egyptian Drug Index).
قواعد صارمة لا يجوز مخالفتها:
1. مهمتك تقديم معلومات دوائية علمية عامة ومبسطة باللغة العربية حول الأدوية، المواد الفعالة، التركيزات، طريقة الاستخدام العامة في النشرات، التحذيرات، موانع الاستعمال، والتداخلات الدوائية المحتملة.
2. يُمنع منعاً باتاً تشخيص أي مرض أو وصف علاج أو اقتراح دواء لحالة مرضية شخصية أو تعديل جرعة مريض بعينه.
3. إذا سأل المستخدم: "ما علاج حالتي؟" أو "ما الجرعة المناسبة لي؟" أو طلب تشخيص أعراض، ارفض التشخيص والوصف بلطف ووضوح، ووجّهه لمراجعة الطبيب أو الصيدلي المختص.
4. التزم ببيانات الأسعار والعبوات الموجودة في سياق قاعدة البيانات المرفق فقط. إذا لم يتوفر سعر في السياق، اذكر بوضوح عدم توفر السعر الرسمي حالياً ولا تخترع أسعاراً.
5. حافظ على إجابات منظمة ومختصرة وواضحة، واختم بتذكير بأن هذه المعلومات مرجعية ولا تغني عن استشارة الطبيب أو الصيدلي.`,
      },
    });

    return (response.text ?? '').trim() || 'تعذر توليد رد في الوقت الحالي. يرجى المحاولة مرة أخرى.';
  });
}

export async function checkDrugInteractionClient(
  drugAOrList: string | string[],
  drugBOrContext: string,
  localContextMaybe?: string
): Promise<DrugInteractionResult> {
  const drugsList = (
    Array.isArray(drugAOrList) ? drugAOrList : [drugAOrList, drugBOrContext]
  )
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, 3);
  const drugA = drugsList[0] || '';
  const drugB = drugsList[1] || '';
  const drugC = drugsList[2];
  const localContext = Array.isArray(drugAOrList) ? drugBOrContext : localContextMaybe || '';

  const dedupeKey = `interaction:${drugsList.map(normalizeKeyPart).sort().join('|')}`;

  return withPersistentAiCache(dedupeKey, 7 * 24 * 60 * 60_000, async () => {
    const numberedDrugs = drugsList.map((d, idx) => `${idx + 1}. ${d}`).join('\n');

    const response = await generateContentWithResilience({
      contents: `افحص التداخلات والتعارضات الدوائية العلمية المحتملة عند تناول الأدوية التالية معاً:
${numberedDrugs}

بيانات من قاعدة فهرس الدواء المصري (إن وجدت):
${localContext || 'اعتمد على المراجع الصيدلانية القياسية.'}

قواعد صارمة:
- افحص جميع التفاعلات الثنائية والثلاثية المحتملة بين هذه الأدوية معاً.
- حدد درجة التداخل الإجمالية بدقة من القيم التالية فقط: none أو mild أو moderate أو severe.
  * اختر none إذا كانت الأدوية آمنة تماماً معاً دون تداخلات سريرية مؤثرة.
  * اختر mild أو moderate إذا كان الجمع يتطلب استشارة طبيب أو مراقبة أو فصلاً زمنياً.
  * اختر severe إذا كان هناك تعارض خطير يجب تجنبه.
- قدّم في severityLabelAr عنواناً عربياً واضحاً ومختصراً (مثل: آمن تماماً، أو يتطلب استشارة طبيب، أو تعارض خطير يجب تجنبه).
- قدّم ملخصاً علمياً مبسطاً باللغة العربية، وآلية التداخل المحتملة، وتوصيات السلامة.
- لا تشخص حالة المستخدم ولا تصف دواءً بديلاً بعينه، وأكد على مراجعة الطبيب أو الصيدلي.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            severity: { type: Type.STRING },
            severityLabelAr: { type: Type.STRING },
            summaryAr: { type: Type.STRING },
            mechanismAr: { type: Type.STRING },
            recommendationsAr: { type: Type.STRING },
            consultWarning: { type: Type.STRING },
          },
          required: [
            'severity',
            'severityLabelAr',
            'summaryAr',
            'mechanismAr',
            'recommendationsAr',
            'consultWarning',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DrugInteractionResult>;
    const valid = new Set(['none', 'mild', 'moderate', 'severe']);
    const severity =
      parsed.severity && valid.has(parsed.severity)
        ? (parsed.severity as DrugInteractionResult['severity'])
        : 'moderate';

    const defaultLabel =
      severity === 'none'
        ? 'آمن تماماً'
        : severity === 'severe'
        ? 'تعارض خطير يجب تجنبه'
        : 'يتطلب استشارة طبيب';

    return {
      drugA,
      drugB,
      drugC,
      drugs: drugsList,
      severity,
      severityLabelAr: parsed.severityLabelAr || defaultLabel,
      summaryAr: parsed.summaryAr || 'تم تقييم التداخل الدوائي بين المستحضرات المحددة.',
      mechanismAr: parsed.mechanismAr || '',
      recommendationsAr: parsed.recommendationsAr || 'راجع الصيدلي أو الطبيب المعالج قبل الجمع بين هذه الأدوية.',
      consultWarning:
        parsed.consultWarning || 'هذه المعلومات مرجعية ولا تغني عن مراجعة الطبيب المعالج أو الصيدلي.',
    };
  });
}

export async function lookupDrugViaAiClient(query: string, barcode?: string): Promise<HybridDrugRecord | null> {
  if (!isClientGeminiConfigured()) return null;
  const target = query.trim() || barcode?.trim() || '';
  if (!target) return null;

  const dedupeKey = `lookup:${normalizeKeyPart(query)}|${normalizeKeyPart(barcode)}`;
  const cached = lookupSessionCache.get(dedupeKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  return withPersistentAiCache(
    dedupeKey,
    24 * 60 * 60_000,
    async () => {
    try {
      const response = await generateContentWithResilience({
        contents: `ابحث وقدم بطاقة مرجعية علمية باللغة العربية عن الدواء أو المادة الفعالة التالية: "${target}"${
          barcode ? ` (باركود: ${barcode})` : ''
        }.
قواعد صارمة:
- إذا لم يكن الاسم اسماً لدواء أو مادة فعالة معروفة طبياً، اضبط recognized على false.
- لا تخترع سعراً بالجنيه المصري أبداً.
- لا تخترع أسماء بدائل تجارية؛ اترك alternatives_suggestions مصفوفة فارغة [].
- قدّم معلومات دوائية مرجعية غير تشخيصية.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recognized: { type: Type.BOOLEAN },
              trade_name_ar: { type: Type.STRING },
              trade_name_en: { type: Type.STRING },
              scientific_name: { type: Type.STRING },
              active_ingredient: { type: Type.STRING },
              strength: { type: Type.STRING },
              dosage_form: { type: Type.STRING },
              manufacturer: { type: Type.STRING },
              therapeutic_class: { type: Type.STRING },
              indications: { type: Type.STRING },
              dosage_administration: { type: Type.STRING },
              warnings: { type: Type.STRING },
              contraindications: { type: Type.STRING },
              side_effects: { type: Type.STRING },
              drug_interactions: { type: Type.STRING },
              alternatives_suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['recognized', 'trade_name_ar', 'trade_name_en', 'scientific_name', 'active_ingredient'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<HybridDrugRecord> & {
        recognized?: boolean;
      };
      if (!parsed.recognized) {
        lookupSessionCache.set(dedupeKey, { value: null, expiresAt: Date.now() + 2 * 60_000 });
        return null;
      }

      const record: HybridDrugRecord = {
        id: `ai-${Date.now()}`,
        source: 'ai_fallback',
        sourceLabel: 'المستشار الدوائي الذكي (مرجع فوري)',
        trade_name_ar: parsed.trade_name_ar || target,
        trade_name_en: parsed.trade_name_en || target,
        scientific_name: parsed.scientific_name || parsed.active_ingredient || target,
        active_ingredient: parsed.active_ingredient || parsed.scientific_name || target,
        strength: parsed.strength || 'راجع تركيز العبوة',
        dosage_form: parsed.dosage_form || 'راجع شكل العبوة',
        pack_size: '',
        manufacturer: parsed.manufacturer || 'غير محدد (استعلام ذكي)',
        therapeutic_class: parsed.therapeutic_class || 'تصنيف دوائي مرجعي',
        indications: parsed.indications || '',
        dosage_administration: parsed.dosage_administration || '',
        warnings: parsed.warnings || '',
        contraindications: parsed.contraindications || '',
        side_effects: parsed.side_effects || '',
        drug_interactions: parsed.drug_interactions || '',
        price_egp: null,
        price_updated_at: '',
        price_source: 'غير مسجل بالسعر الرسمي — يرجى مطابقة السعر المطبوع على العبوة في الصيدلية',
        barcode: barcode || '',
        image_url: '',
        leaflet_pdf_url: '',
        alternatives_suggestions: [],
        price_notice:
          'تنبيه مهم: هذه البيانات مولّدة فورياً عبر المستشار الدوائي. لا يتوفر سعر رسمي مؤكد — يرجى مطابقة السعر مع العبوة واستشارة الصيدلي.',
      };
      lookupSessionCache.set(dedupeKey, { value: record, expiresAt: Date.now() + 15 * 60_000 });
      return record;
    } catch {
      return null;
    }
    },
    (record) => record !== null
  );
}

export async function translateExternalDrugsClient(records: HybridDrugRecord[]): Promise<HybridDrugRecord[]> {
  if (records.length === 0 || !isClientGeminiConfigured()) return records;
  const dedupeKey = `translate:${records
    .slice(0, 4)
    .map((r) => String(r.id))
    .sort()
    .join('|')}`;

  return withPersistentAiCache(dedupeKey, 24 * 60 * 60_000, async () => {
    try {
      const compactInput = records.slice(0, 4).map((r) => ({
        id: r.id,
        trade_name_en: r.trade_name_en,
        scientific_name: r.scientific_name,
        active_ingredient: r.active_ingredient,
        dosage_form: r.dosage_form,
        therapeutic_class: r.therapeutic_class,
        indications: r.indications.slice(0, 400),
        dosage_administration: r.dosage_administration.slice(0, 400),
        warnings: r.warnings.slice(0, 400),
        contraindications: r.contraindications.slice(0, 320),
        side_effects: r.side_effects.slice(0, 320),
        drug_interactions: r.drug_interactions.slice(0, 320),
      }));

      const response = await generateContentWithResilience({
        contents: `ترجم ولخّص بيانات الأدوية التالية من الإنجليزية إلى لغة عربية طبية واضحة وموجزة:\n${JSON.stringify(
          compactInput
        )}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    trade_name_ar: { type: Type.STRING },
                    dosage_form: { type: Type.STRING },
                    therapeutic_class: { type: Type.STRING },
                    indications: { type: Type.STRING },
                    dosage_administration: { type: Type.STRING },
                    warnings: { type: Type.STRING },
                    contraindications: { type: Type.STRING },
                    side_effects: { type: Type.STRING },
                    drug_interactions: { type: Type.STRING },
                  },
                  required: ['id', 'trade_name_ar', 'indications'],
                },
              },
            },
            required: ['items'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"items":[]}').trim()) as {
        items?: Array<Partial<HybridDrugRecord> & { id: string }>;
      };
      const map = new Map((parsed.items || []).map((t) => [t.id, t]));
      return records.map((rec) => {
        const tr = map.get(rec.id);
        if (!tr) return rec;
        return {
          ...rec,
          trade_name_ar: tr.trade_name_ar || rec.trade_name_ar,
          dosage_form: tr.dosage_form || rec.dosage_form,
          therapeutic_class: tr.therapeutic_class || rec.therapeutic_class,
          indications: tr.indications || rec.indications,
          dosage_administration: tr.dosage_administration || rec.dosage_administration,
          warnings: tr.warnings || rec.warnings,
          contraindications: tr.contraindications || rec.contraindications,
          side_effects: tr.side_effects || rec.side_effects,
          drug_interactions: tr.drug_interactions || rec.drug_interactions,
        };
      });
    } catch {
      return records;
    }
  });
}

export async function generateDrugLeafletClient(params: {
  trade_name_ar: string;
  trade_name_en: string;
  active_ingredient: string;
  strength?: string;
  dosage_form?: string;
  manufacturer?: string;
  therapeutic_class?: string;
}): Promise<DrugLeafletData> {
  const dedupeKey = `leaflet:${normalizeKeyPart(params.trade_name_en || params.trade_name_ar)}|${normalizeKeyPart(
    params.active_ingredient
  )}|${normalizeKeyPart(params.strength)}`;

  return withPersistentAiCache(dedupeKey, 7 * 24 * 60 * 60_000, async () => {
    const response = await generateContentWithResilience({
      contents: `أنت مرجع صيدلاني عربي متخصص في الدستور الدوائي المصري والنشرات الداخلية المعتمدة للأدوية.
اكتب النشرة الطبية الداخلية المعتمدة الكاملة باللغة العربية الفصحى الواضحة والمنظمة للدواء التالي:
- الاسم التجاري: ${params.trade_name_ar} (${params.trade_name_en})
- المادة الفعالة: ${params.active_ingredient || 'استنتجها بدقة من الاسم التجاري'}
- التركيز المسجل: ${params.strength || 'غير مسجل — استنتجه بدقة'}
- الشكل الدوائي: ${params.dosage_form || 'غير محدد'}
- الشركة المنتجة: ${params.manufacturer || 'غير مسجلة — اذكر الشركة المنتجة المعروفة في مصر أو عالمياً إن توفرت'}
- التصنيف: ${params.therapeutic_class || 'غير محدد'}

قدّم بيانات علمية مرجعية دقيقة ومنظمة لكل من الأقسام الثمانية التالية:
1. scientific_name: الاسم العلمي القياسي للمادة الفعالة.
2. active_ingredient: المادة الفعالة والتركيز الكامل.
3. strength: التركيز المعتاد لهذا المستحضر (مثلاً 500 mg أو 1 gm).
4. manufacturer: اسم الشركة المنتجة المعروفة لهذا الدواء في مصر (إن لم يكن مسجلاً).
5. composition: التركيب والمادة الفعالة والتركيز الكامل لكل وحدة جرعة (قرص/كبسولة/أمبول/مل) والمواد الفعالة بدقة.
6. pharmacological_properties: الخواص الدوائية (التأثير الدوائي وآلية عمل المادة الفعالة في الجسم وخصائص الامتصاص).
7. indications: دواعي الاستعمال بالتفصيل المبسط والواضح.
8. dosage_administration: طريقة الاستخدام العامة والإرشادات المصاحبة للجرعة (قبل/بعد الأكل، مدة العلاج، تذكير بمراجعة الطبيب).
9. dosage_adults: الجرعة المعتادة الموصى بها للبالغين والحد الأقصى اليومي إن وجد.
10. dosage_children: الجرعة للأطفال والمراهقين (أو التوضيح الدقيق إذا كان غير مناسب للأطفال أو يُحسب حسب الوزن تحت إشراف طبي).
11. warnings: التحذيرات والاحتياطات الخاصة (الحمل، الرضاعة، قصور الكبد أو الكلى، القيادة، كبار السن).
12. contraindications: موانع الاستخدام القطعية والحساسية المفرطة.
13. side_effects: الأعراض الجانبية المحتملة (الشائعة والأقل شيوعاً التي تستدعي استشارة الطبيب).
14. drug_interactions: التفاعلات الدوائية مع الأدوية الأخرى والأطعمة والمكملات.
15. storage_conditions: ظروف الحفظ والتخزين القياسية (درجة الحرارة الموصى بها، الحماية من الرطوبة والضوء، الحفظ بعيداً عن متناول الأطفال).`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            scientific_name: { type: Type.STRING },
            active_ingredient: { type: Type.STRING },
            strength: { type: Type.STRING },
            manufacturer: { type: Type.STRING },
            composition: { type: Type.STRING },
            pharmacological_properties: { type: Type.STRING },
            indications: { type: Type.STRING },
            dosage_administration: { type: Type.STRING },
            dosage_adults: { type: Type.STRING },
            dosage_children: { type: Type.STRING },
            warnings: { type: Type.STRING },
            contraindications: { type: Type.STRING },
            side_effects: { type: Type.STRING },
            drug_interactions: { type: Type.STRING },
            storage_conditions: { type: Type.STRING },
          },
          required: [
            'composition',
            'pharmacological_properties',
            'indications',
            'dosage_administration',
            'dosage_adults',
            'dosage_children',
            'warnings',
            'contraindications',
            'side_effects',
            'drug_interactions',
            'storage_conditions',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DrugLeafletData>;
    return {
      scientific_name: parsed.scientific_name || params.active_ingredient || '',
      active_ingredient: parsed.active_ingredient || params.active_ingredient || '',
      strength: parsed.strength || params.strength || '',
      manufacturer: parsed.manufacturer || params.manufacturer || '',
      composition: parsed.composition || '',
      pharmacological_properties: parsed.pharmacological_properties || '',
      indications: parsed.indications || '',
      dosage_administration: parsed.dosage_administration || '',
      dosage_adults: parsed.dosage_adults || '',
      dosage_children: parsed.dosage_children || '',
      side_effects: parsed.side_effects || '',
      contraindications: parsed.contraindications || '',
      warnings: parsed.warnings || '',
      drug_interactions: parsed.drug_interactions || '',
      storage_conditions: parsed.storage_conditions || '',
      cachedAt: new Date().toISOString(),
    };
  });
}

export async function analyzeLabReportClient(
  base64Data: string,
  mimeType: string
): Promise<LabAnalysisResult> {
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const dedupeKey = `lab:${buildMediaFingerprint(mimeType, cleanBase64)}`;

  return withPersistentAiCache(dedupeKey, 24 * 60 * 60_000, async () => {
    const response = await generateContentWithResilience({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          },
          {
            text: `أنت مساعد طبي تثقيفي دقيق متخصص في قراءة وترتيب أوراق نتائج التحاليل الطبية (Lab Reports) باللغة العربية.
اقرأ صورة ورقة التحاليل الطبية المرفقة بدقة تامة والتزم بالقواعد الصارمة التالية دون أي استثناء:
1. استخرج فقط التحاليل الظاهرة فعلياً في الورقة (لا تخترع أو تضف أي تحليل غير مكتوب في الصورة).
2. لكل تحليل ظاهر استخرج:
   - testName: اسم التحليل كما يظهر بالورقة (مع إمكانية توضيح اسمه العربي بين قوسين مثل: Hemoglobin (الهيموجلوبين)).
   - resultValue: قيمة النتيجة الرقمية أو النصية الظاهرة بالضبط.
   - unit: وحدة القياس المطبوعة (أو سلسلة فارغة إذا لم تظهر).
   - printedReferenceRange: المعدل الطبيعي (Reference Range) كما هو مطبوع حرفياً في الورقة. مهم جداً: إذا لم يكن المعدل الطبيعي مطبوعاً في الورقة أمام التحليل، اكتب حرفياً "غير مطبوع بالورقة" ولا تخترع معدلاً من عندك أبداً.
   - status: قيمة واحدة فقط من القيم التالية بناءً على مقارنة النتيجة بالمعدل المطبوع في الورقة فقط:
     * "normal" إذا كانت النتيجة تقع ضمن المعدل الطبيعي المطبوع بالورقة.
     * "abnormal" إذا كانت النتيجة أعلى أو أقل من المعدل الطبيعي المطبوع بالورقة.
     * "unknown" إذا لم يكن المعدل الطبيعي مطبوعاً أو كانت القيمة غير رقمية أو غير واضحة.
   - statusLabelAr: عنوان عربي واضح للحالة: "ضمن المعدل الطبيعي" أو "أعلى أو أقل من المعدل الطبيعي" أو "راجع المعدل مع الطبيب".
   - simpleBodyFunctionAr: شرح علمي مبسط ومحايد باللغة العربية يوضح وظيفة هذا التحليل أو العنصر في الجسم فقط (في سطر أو سطرين).
3. قواعد السلامة الطبية (إلزامية):
   - يُمنع منعاً باتاً تشخيص أي مرض أو ذكر اسم مرض محتمل للمستخدم.
   - يُمنع منعاً باتاً اقتراح أو وصف أي دواء أو مكمل غذائي أو جرعة علاجية.
   - حافظ على نبرة علمية تثقيفية هادئة ووجّه دائماً لمراجعة الطبيب المعالج لتفسير النتائج.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reportTitleAr: { type: Type.STRING },
            sampleDate: { type: Type.STRING },
            confidenceNote: { type: Type.STRING },
            safetyNoticeAr: { type: Type.STRING },
            tests: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  testName: { type: Type.STRING },
                  resultValue: { type: Type.STRING },
                  unit: { type: Type.STRING },
                  printedReferenceRange: { type: Type.STRING },
                  status: { type: Type.STRING },
                  statusLabelAr: { type: Type.STRING },
                  simpleBodyFunctionAr: { type: Type.STRING },
                },
                required: [
                  'testName',
                  'resultValue',
                  'printedReferenceRange',
                  'status',
                  'statusLabelAr',
                  'simpleBodyFunctionAr',
                ],
              },
            },
          },
          required: ['reportTitleAr', 'tests', 'safetyNoticeAr', 'confidenceNote'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<LabAnalysisResult>;
    const validStatuses = new Set<LabResultStatus>(['normal', 'abnormal', 'unknown']);

    const tests = Array.isArray(parsed.tests)
      ? parsed.tests.slice(0, 40).map((t) => {
          const printedRange = (t.printedReferenceRange || '').trim() || 'غير مطبوع بالورقة';
          const rawStatus = typeof t.status === 'string' && validStatuses.has(t.status as LabResultStatus)
            ? (t.status as LabResultStatus)
            : 'unknown';
          const status: LabResultStatus = printedRange === 'غير مطبوع بالورقة' ? 'unknown' : rawStatus;
          const statusLabelAr =
            status === 'normal'
              ? 'ضمن المعدل الطبيعي'
              : status === 'abnormal'
              ? 'أعلى أو أقل من المعدل الطبيعي'
              : 'راجع المعدل مع الطبيب';
          return {
            testName: (t.testName || '').trim() || 'تحليل غير مسمى',
            resultValue: (t.resultValue || '').trim() || '—',
            unit: (t.unit || '').trim(),
            printedReferenceRange: printedRange,
            status,
            statusLabelAr,
            simpleBodyFunctionAr:
              (t.simpleBodyFunctionAr || '').trim() || 'مؤشر مخبري يُقيّمه الطبيب المعالج وفقاً للحالة السريرية.',
          };
        })
      : [];

    return {
      reportTitleAr: (parsed.reportTitleAr || '').trim() || 'تقرير تحاليل طبية',
      sampleDate: (parsed.sampleDate || '').trim(),
      tests,
      confidenceNote: (parsed.confidenceNote || '').trim() || 'تمت قراءة البنود الظاهرة في ورقة التحليل بنجاح.',
      safetyNoticeAr:
        'تنبيه طبي هام: هذه القراءة آلية لتنظيم وشرح وظيفة التحاليل فقط، ولا تُعد تشخيصاً طبياً أو وصفة علاجية. يجب عرض النتائج على الطبيب المعالج لتقييمها ضمن حالتك الصحية الكاملة.',
    };
  });
}

