export type VoiceSearchLang = 'ar-EG' | 'en-US';

export type VoiceSearchStatus =
  | 'unsupported'
  | 'permission-denied'
  | 'no-speech'
  | 'audio-error'
  | 'network-error'
  | 'aborted'
  | 'error';

export interface VoiceSearchError {
  status: VoiceSearchStatus;
  messageAr: string;
}

export interface VoiceSearchStartOptions {
  lang: VoiceSearchLang;
  onStart?: () => void;
  onInterim?: (cleanedText: string) => void;
  onResult: (cleanedText: string, rawText: string) => void;
  onError?: (error: VoiceSearchError) => void;
  onEnd?: () => void;
}

export interface VoiceSearchController {
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructorLike | null {
  try {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructorLike;
      webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
    };
    const ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    return typeof ctor === 'function' ? ctor : null;
  } catch {
    return null;
  }
}

export function isVoiceSearchSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

// Strip common Arabic/English search filler phrases ONLY at the beginning of the utterance.
const LEADING_FILLER_REGEX =
  /^(?:عايز|عاوز|ابحث\s+عن|دور\s+على|ابحثلي\s+عن|هات|هاتلي|جيب|لو\s+سمحت|ممكن|دواء|دوا|برشام|اقراص|أقراص|شراب|search\s+for|find\s+medicine|find)\b[\s،,.؟?!:\-]*/i;

export function cleanVoiceQuery(rawText: string): string {
  let text = (rawText || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading filler words iteratively so combinations like "عايز دواء بنادول" become "بنادول"
  let prev = '';
  let guard = 0;
  while (text && text !== prev && guard < 5) {
    prev = text;
    text = text.replace(LEADING_FILLER_REGEX, '').trim();
    guard += 1;
  }

  return text.replace(/[،,.؟?!]+$/g, '').trim();
}

function mapSpeechError(errorCode: string | undefined): VoiceSearchError {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        status: 'permission-denied',
        messageAr: 'تم رفض إذن الميكروفون؛ يرجى السماح بالوصول للميكروفون من إعدادات المتصفح.',
      };
    case 'no-speech':
      return {
        status: 'no-speech',
        messageAr: 'لم يتم التقاط صوت واضح؛ اضغط على الميكروفون وحاول التحدث بوضوح.',
      };
    case 'audio-capture':
      return {
        status: 'audio-error',
        messageAr: 'تعذر الوصول إلى الميكروفون على هذا الجهاز.',
      };
    case 'network':
      return {
        status: 'network-error',
        messageAr: 'تعذر التعرف على الصوت بسبب ضعف أو انقطاع الاتصال بالإنترنت.',
      };
    case 'aborted':
      return {
        status: 'aborted',
        messageAr: 'تم إيقاف الإملاء الصوتي.',
      };
    default:
      return {
        status: 'error',
        messageAr: 'تعذر إتمام الإملاء الصوتي حالياً؛ يمكنك الكتابة في خانة البحث مباشرة.',
      };
  }
}

export function startVoiceSearch(options: VoiceSearchStartOptions): VoiceSearchController | null {
  const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
  if (!SpeechRecognitionCtor) {
    options.onError?.({
      status: 'unsupported',
      messageAr: 'المتصفح الحالي لا يدعم ميزة البحث الصوتي.',
    });
    return null;
  }

  let recognition: SpeechRecognitionInstanceLike | null = null;
  let manuallyAborted = false;
  let finished = false;

  const finalize = () => {
    if (finished) return;
    finished = true;
    options.onEnd?.();
  };

  try {
    recognition = new SpeechRecognitionCtor();
    recognition.lang = options.lang;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      options.onStart?.();
    };

    recognition.onresult = (event) => {
      try {
        let interimRaw = '';
        let finalRaw = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript || '';
          if (result?.isFinal) {
            finalRaw += `${transcript} `;
          } else {
            interimRaw += `${transcript} `;
          }
        }

        if (finalRaw.trim()) {
          const cleaned = cleanVoiceQuery(finalRaw);
          if (cleaned) {
            options.onResult(cleaned, finalRaw.trim());
          }
        } else if (interimRaw.trim()) {
          const cleanedInterim = cleanVoiceQuery(interimRaw);
          if (cleanedInterim) {
            options.onInterim?.(cleanedInterim);
          }
        }
      } catch {
        options.onError?.({
          status: 'error',
          messageAr: 'حدث خطأ أثناء معالجة النص الصوتي.',
        });
      }
    };

    recognition.onerror = (event) => {
      if (manuallyAborted && event?.error === 'aborted') {
        finalize();
        return;
      }
      options.onError?.(mapSpeechError(event?.error));
      finalize();
    };

    recognition.onend = () => {
      finalize();
    };

    recognition.start();
  } catch {
    options.onError?.({
      status: 'error',
      messageAr: 'تعذر بدء تشغيل الميكروفون؛ تأكد من منح الإذن في المتصفح.',
    });
    finalize();
    return null;
  }

  return {
    stop: () => {
      try {
        recognition?.stop();
      } catch {
        finalize();
      }
    },
    abort: () => {
      manuallyAborted = true;
      try {
        recognition?.abort();
      } catch {
        finalize();
      }
    },
  };
}
