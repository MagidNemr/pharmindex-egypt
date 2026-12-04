import { GoogleGenAI, Type } from '@google/genai';
import type {
  Drug,
  DrugInteractionResult,
  DrugLeafletData,
  HybridDrugRecord,
  OcrScanResult,
  PrescriptionExtractedMed,
} from '../types.ts';

const VERCEL_CLIENT_MODEL = 'gemini-3.5-flash-lite';

function getClientGeminiKey(): string {
  const key = (import.meta.env.VITE_GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'لم يتم ضبط متغير البيئة VITE_GEMINI_API_KEY في إعدادات Vercel. أضفه في Environment Variables ثم أعد النشر لتشغيل الذكاء الاصطناعي مباشرة.'
    );
  }
  return key;
}

function getClientAi(): GoogleGenAI {
  return new GoogleGenAI({ apiKey: getClientGeminiKey() });
}

export function isClientGeminiConfigured(): boolean {
  const key = (import.meta.env.VITE_GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export async function analyzeDrugImageClient(base64Data: string, mimeType: string): Promise<OcrScanResult> {
  const ai = getClientAi();
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  const response = await ai.models.generateContent({
    model: VERCEL_CLIENT_MODEL,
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
2. تعرّف على الاسم التجاري للدواء حتى لو كان الاسم التجاري فقط هو الظاهر في الصورة (مثل Panadol أو Augmentin أو Concor أو Cataflam أو Antinal وغيرها).
3. استنتج علمياً بدقة المادة الفعالة (detectedActiveIngredient) والتركيز (detectedStrength) والشكل الدوائي (detectedDosageForm) بناءً على الاسم التجاري الظاهر حتى لو لم تكن مكتوبة بوضوح على نفس الوجه الظاهر من العبوة.
4. اكتب ملخصاً طبياً شاملاً ودقيقاً باللغة العربية (medicalSummary) يتضمن:
   - activeIngredientAndStrength: المادة الفعالة والتركيز الكامل.
   - indications: دواعي الاستعمال الرئيسية بشكل واضح ومنظم.
   - sideEffects: الأعراض الجانبية المحتملة.
   - contraindicationsAndWarnings: موانع الاستخدام والتحذيرات المهمة.
   - dosageSummary: الجرعة المعتادة المرجعية.
   - egyptianAlternatives: 3 إلى 5 بدائل أو مثائل تجارية متداولة في السوق المصري بنفس المادة الفعالة.
5. أعط كلمات بحث نظيفة باللغتين العربية والإنجليزية تساعد في مطابقة الدواء مع قاعدة البيانات.`,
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
          egyptianAlternatives: Array.isArray(parsed.medicalSummary.egyptianAlternatives)
            ? parsed.medicalSummary.egyptianAlternatives.filter(Boolean).slice(0, 6)
            : [],
        }
      : undefined,
  };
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
  const ai = getClientAi();
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  const response = await ai.models.generateContent({
    model: VERCEL_CLIENT_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: `أنت قارئ روشتات طبية متخصص في السوق المصري.
اقرأ هذه الروشتة الطبية (سواء كانت مكتوبة بخط اليد أو مطبوعة) واستخرج كافة الأدوية المكتوبة فيها بدقة:
1. استخرج النص الكامل الظاهر في الروشتة.
2. لكل دواء في الروشتة حدد: الاسم كما ظهر في الروشتة (rawName)، الاسم الإنجليزي المصحح المتداول في الصيدليات المصرية (normalizedNameEn)، الاسم العربي (normalizedNameAr)، التركيز أو الجرعة إن وجدت (strengthOrDose)، الشكل الدوائي (dosageForm)، ملاحظة التكرار/الاستخدام المكتوبة إن وجدت (frequencyNote)، و2-3 أسماء بدائل شائعة تحتوي على نفس المادة الفعالة في السوق المصري (suggestedAlternatives).
3. لا تخترع أدوية غير موجودة في الصورة، واذكر أي غموض في الخط بوضوح داخل confidenceNote.`,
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
                strengthOrDose: { type: Type.STRING },
                dosageForm: { type: Type.STRING },
                frequencyNote: { type: Type.STRING },
                suggestedAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['rawName', 'normalizedNameEn', 'normalizedNameAr'],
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
      ? parsed.medications.slice(0, 12).map((m) => ({
          rawName: m.rawName || '',
          normalizedNameEn: m.normalizedNameEn || m.rawName || '',
          normalizedNameAr: m.normalizedNameAr || m.normalizedNameEn || m.rawName || '',
          strengthOrDose: m.strengthOrDose || '',
          dosageForm: m.dosageForm || '',
          frequencyNote: m.frequencyNote || '',
          suggestedAlternatives: Array.isArray(m.suggestedAlternatives) ? m.suggestedAlternatives.slice(0, 5) : [],
        }))
      : [],
  };
}

export async function askDrugAdvisorClient(params: {
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  contextDrugs: Drug[];
}): Promise<string> {
  const ai = getClientAi();

  const drugsSummary = params.contextDrugs.length
    ? params.contextDrugs
        .slice(0, 6)
        .map(
          (d) =>
            `- ${d.trade_name_ar} (${d.trade_name_en}) | المادة الفعالة: ${d.active_ingredient} | التركيز: ${d.strength} | الشكل: ${d.dosage_form} | السعر الاسترشادي: ${
              d.price_egp !== null ? `${d.price_egp} ج.م` : 'غير مسجل حالياً'
            } | التصنيف: ${d.therapeutic_class}`
        )
        .join('\n')
    : 'لا توجد سجلات مطابقة مباشرة في قاعدة البيانات الحالية لهذا الاستفسار.';

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'المستشار'}: ${m.content}`)
    .join('\n');

  const prompt = `${historyText ? `سجل المحادثة السابق:\n${historyText}\n\n` : ''}السياق المتاح من قاعدة بيانات فهرس الدواء المصري:\n${drugsSummary}\n\nسؤال المستخدم الحالي:\n${params.question}`;

  const response = await ai.models.generateContent({
    model: VERCEL_CLIENT_MODEL,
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
}

export async function checkDrugInteractionClient(
  drugA: string,
  drugB: string,
  localContext: string
): Promise<DrugInteractionResult> {
  const ai = getClientAi();

  const response = await ai.models.generateContent({
    model: VERCEL_CLIENT_MODEL,
    contents: `افحص التداخل الدوائي العلمي المحتمل بين الدواءين التاليين:
الدواء الأول: ${drugA}
الدواء الثاني: ${drugB}

بيانات من قاعدة فهرس الدواء المصري (إن وجدت):
${localContext || 'اعتمد على المراجع الصيدلانية القياسية.'}

قواعد صارمة:
- حدد درجة التداخل بدقة من القيم التالية فقط: none أو mild أو moderate أو severe.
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

  return {
    drugA,
    drugB,
    severity,
    severityLabelAr: parsed.severityLabelAr || 'تداخل محتمل يتطلب مراجعة',
    summaryAr: parsed.summaryAr || 'تم تقييم التداخل بين المستحضرين.',
    mechanismAr: parsed.mechanismAr || '',
    recommendationsAr: parsed.recommendationsAr || 'راجع الصيدلي أو الطبيب المعالج قبل الجمع بين الدواءين.',
    consultWarning:
      parsed.consultWarning || 'هذه المعلومات مرجعية ولا تغني عن مراجعة الطبيب المعالج أو الصيدلي.',
  };
}

export async function lookupDrugViaAiClient(query: string, barcode?: string): Promise<HybridDrugRecord | null> {
  if (!isClientGeminiConfigured()) return null;
  try {
    const ai = getClientAi();
    const target = query.trim() || barcode?.trim() || '';
    if (!target) return null;

    const response = await ai.models.generateContent({
      model: VERCEL_CLIENT_MODEL,
      contents: `ابحث وقدم بطاقة مرجعية علمية باللغة العربية عن الدواء أو المادة الفعالة التالية: "${target}"${
        barcode ? ` (باركود: ${barcode})` : ''
      }.
قواعد صارمة:
- إذا لم يكن الاسم اسماً لدواء أو مادة فعالة معروفة طبياً، اضبط recognized على false.
- لا تخترع سعراً بالجنيه المصري أبداً.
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
    if (!parsed.recognized) return null;

    return {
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
      alternatives_suggestions: Array.isArray(parsed.alternatives_suggestions)
        ? parsed.alternatives_suggestions
        : [],
      price_notice:
        'تنبيه مهم: هذه البيانات مولّدة فورياً عبر المستشار الدوائي. لا يتوفر سعر رسمي مؤكد — يرجى مطابقة السعر مع العبوة واستشارة الصيدلي.',
    };
  } catch {
    return null;
  }
}

export async function translateExternalDrugsClient(records: HybridDrugRecord[]): Promise<HybridDrugRecord[]> {
  if (records.length === 0 || !isClientGeminiConfigured()) return records;
  try {
    const ai = getClientAi();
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

    const response = await ai.models.generateContent({
      model: VERCEL_CLIENT_MODEL,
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
  const ai = getClientAi();

  const response = await ai.models.generateContent({
    model: VERCEL_CLIENT_MODEL,
    contents: `أنت مرجع صيدلاني عربي متخصص في الدستور الدوائي المصري.
اكتب النشرة الطبية الكاملة باللغة العربية الفصحى الواضحة والمنسقة للدواء التالي:
- الاسم التجاري: ${params.trade_name_ar} (${params.trade_name_en})
- المادة الفعالة: ${params.active_ingredient || 'استنتجها بدقة من الاسم التجاري'}
- التركيز المسجل: ${params.strength || 'غير مسجل — استنتجه بدقة'}
- الشكل الدوائي: ${params.dosage_form || 'غير محدد'}
- الشركة المنتجة: ${params.manufacturer || 'غير مسجلة — اذكر الشركة المنتجة المعروفة في مصر أو عالمياً إن توفرت'}
- التصنيف: ${params.therapeutic_class || 'غير محدد'}

قدّم بيانات مرجعية علمية دقيقة وغير تشخيصية لكل من:
1. scientific_name: الاسم العلمي القياسي للمادة الفعالة.
2. active_ingredient: المادة الفعالة والتركيز الكامل.
3. strength: التركيز المعتاد لهذا المستحضر (مثلاً 500 mg أو 1 gm).
4. manufacturer: اسم الشركة المنتجة المعروفة لهذا الدواء في مصر (إن لم يكن مسجلاً).
5. indications: دواعي الاستعمال بالتفصيل المبسط.
6. dosage_administration: الجرعة وطريقة الاستخدام المعتادة وفق النشرات المرجعية (مع تذكير بمراجعة الطبيب).
7. side_effects: الأعراض الجانبية المحتملة الشائعة والنادرة المهمة.
8. contraindications: موانع الاستخدام القطعية.
9. warnings: التحذيرات والاحتياطات المهمة (الحمل، الرضاعة، الكبد، الكلى، إلخ).
10. drug_interactions: أهم التداخلات الدوائية المحتملة.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          scientific_name: { type: Type.STRING },
          active_ingredient: { type: Type.STRING },
          strength: { type: Type.STRING },
          manufacturer: { type: Type.STRING },
          indications: { type: Type.STRING },
          dosage_administration: { type: Type.STRING },
          side_effects: { type: Type.STRING },
          contraindications: { type: Type.STRING },
          warnings: { type: Type.STRING },
          drug_interactions: { type: Type.STRING },
        },
        required: ['indications', 'dosage_administration', 'side_effects', 'contraindications', 'warnings'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DrugLeafletData>;
  return {
    scientific_name: parsed.scientific_name || params.active_ingredient || '',
    active_ingredient: parsed.active_ingredient || params.active_ingredient || '',
    strength: parsed.strength || params.strength || '',
    manufacturer: parsed.manufacturer || params.manufacturer || '',
    indications: parsed.indications || '',
    dosage_administration: parsed.dosage_administration || '',
    side_effects: parsed.side_effects || '',
    contraindications: parsed.contraindications || '',
    warnings: parsed.warnings || '',
    drug_interactions: parsed.drug_interactions || '',
    cachedAt: new Date().toISOString(),
  };
}

