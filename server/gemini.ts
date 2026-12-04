import { GoogleGenAI, Type } from '@google/genai';
import type {
  Drug,
  DrugInteractionResult,
  HybridDrugRecord,
  OcrScanResult,
  PrescriptionExtractedMed,
} from '../src/types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح Gemini API غير مهيأ على الخادم. يرجى إضافته في إعدادات البيئة (Settings > Secrets).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateContentResilient(
  ai: GoogleGenAI,
  requestWithoutModel: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  try {
    return await ai.models.generateContent({
      ...requestWithoutModel,
      model: 'gemini-4-hydrogen',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429')) {
      return await ai.models.generateContent({
        ...requestWithoutModel,
        model: 'gemini-3.1-flash-lite',
      });
    }
    throw err;
  }
}

export async function analyzeDrugImageWithGemini(base64Data: string, mimeType: string): Promise<OcrScanResult> {
  const ai = getGeminiClient();

  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  const response = await generateContentResilient(ai, {
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: `حلل هذه الصورة لعبوة دواء أو شريط دواء أو روشتة طبية في السوق المصري بدقة.
استخرج كافة النصوص الظاهرة (عربي وإنجليزي)، وحدد الاسم التجاري، والمادة الفعالة، والتركيز، والشكل الدوائي، ورقم الباركود إن كان ظاهراً أسفل الخطوط.
أعط كلمات بحث نظيفة باللغتين العربية والإنجليزية تساعد في مطابقة الدواء مع قاعدة البيانات. لا تخترع نصوصاً غير موجودة في الصورة.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          extractedText: {
            type: Type.STRING,
            description: 'النصوص المقروءة من العبوة عبر OCR',
          },
          detectedTradeName: {
            type: Type.STRING,
            description: 'الاسم التجاري للدواء المكتشف أو سلسلة فارغة إذا لم يظهر',
          },
          detectedActiveIngredient: {
            type: Type.STRING,
            description: 'المادة الفعالة المكتشفة أو سلسلة فارغة',
          },
          detectedStrength: {
            type: Type.STRING,
            description: 'التركيز المكتشف مثل 500 mg أو 1 gm',
          },
          detectedDosageForm: {
            type: Type.STRING,
            description: 'الشكل الدوائي مثل أقراص أو شراب أو كبسولات',
          },
          detectedBarcode: {
            type: Type.STRING,
            description: 'أرقام الباركود الظاهرة أسفل الرمز الشريطي إن وجدت، وإلا سلسلة فارغة',
          },
          searchKeywords: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'كلمات مفتاحية قصيرة للبحث في قاعدة البيانات بالعربية والإنجليزية',
          },
          confidenceNote: {
            type: Type.STRING,
            description: 'ملاحظة مختصرة بالعربية توضح ما تم التعرف عليه وجودة الصورة',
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
        ],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<OcrScanResult>;

  return {
    extractedText: parsed.extractedText || '',
    detectedTradeName: parsed.detectedTradeName || '',
    detectedActiveIngredient: parsed.detectedActiveIngredient || '',
    detectedStrength: parsed.detectedStrength || '',
    detectedDosageForm: parsed.detectedDosageForm || '',
    detectedBarcode: parsed.detectedBarcode || '',
    searchKeywords: Array.isArray(parsed.searchKeywords) ? parsed.searchKeywords : [],
    confidenceNote: parsed.confidenceNote || 'تم تحليل الصورة بنجاح.',
  };
}

export async function askDrugAdvisor(params: {
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  contextDrugs: Drug[];
}): Promise<string> {
  const ai = getGeminiClient();

  const drugsSummary = params.contextDrugs.length
    ? params.contextDrugs
        .slice(0, 6)
        .map(
          (d) =>
            `- ${d.trade_name_ar} (${d.trade_name_en}) | المادة الفعالة: ${d.active_ingredient} | التركيز: ${d.strength} | الشكل: ${d.dosage_form} | السعر الاسترشادي: ${
              d.price_egp !== null ? `${d.price_egp} ج.م (${d.price_updated_at})` : 'غير مسجل حالياً'
            } | دواعي الاستعمال: ${d.indications} | التحذيرات: ${d.warnings} | موانع الاستعمال: ${d.contraindications} | التداخلات: ${d.drug_interactions}`
        )
        .join('\n')
    : 'لا توجد سجلات مطابقة مباشرة في قاعدة البيانات الحالية لهذا الاستفسار.';

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'المستشار'}: ${m.content}`)
    .join('\n');

  const prompt = `${historyText ? `سجل المحادثة السابق:\n${historyText}\n\n` : ''}السياق المتاح من قاعدة بيانات فهرس الدواء المصري:\n${drugsSummary}\n\nسؤال المستخدم الحالي:\n${params.question}`;

  const response = await generateContentResilient(ai, {
    contents: prompt,
    config: {
      systemInstruction: `أنت «المستشار الدوائي الذكي» في تطبيق فهرس الدواء المصري (Egyptian Drug Index).
قواعد صارمة لا يجوز مخالفتها:
1. مهمتك تقديم معلومات دوائية علمية عامة ومبسطة باللغة العربية حول الأدوية، المواد الفعالة، التركيزات، طريقة الاستخدام العامة في النشرات، التحذيرات، موانع الاستعمال، والتداخلات الدوائية المحتملة.
2. يُمنع منعاً باتاً تشخيص أي مرض أو وصف علاج أو اقتراح دواء لحالة مرضية شخصية أو تعديل جرعة مريض بعينه.
3. إذا سأل المستخدم: "ما علاج حالتي؟" أو "ما الجرعة المناسبة لي؟" أو طلب تشخيص أعراض، ارفض التشخيص والوصف بلطف ووضوح، ووجّهه لمراجعة الطبيب أو الصيدلي المختص، مع إمكانية شرح معلومات عامة عن المادة الفعالة إذا ذكر اسم دواء.
4. التزم ببيانات الأسعار والعبوات الموجودة في سياق قاعدة البيانات المرفق فقط. إذا لم يتوفر دواء أو سعر في القاعدة المرفقة، اذكر بوضوح أنه غير مدرج حالياً في القاعدة ولا تخترع أسعاراً أو بيانات تجارية.
5. حافظ على إجابات منظمة ومختصرة وواضحة، واختم عند الحاجة بتذكير بأن هذه المعلومات مرجعية ولا تغني عن استشارة الطبيب أو الصيدلي.`,
    },
  });

  return (response.text ?? '').trim() || 'تعذر توليد رد في الوقت الحالي. يرجى المحاولة مرة أخرى.';
}

export async function translateExternalDrugsToArabic(records: HybridDrugRecord[]): Promise<HybridDrugRecord[]> {
  if (records.length === 0) return [];

  try {
    const ai = getGeminiClient();
    const compactInput = records.slice(0, 4).map((r) => ({
      id: r.id,
      trade_name_en: r.trade_name_en,
      scientific_name: r.scientific_name,
      active_ingredient: r.active_ingredient,
      dosage_form: r.dosage_form,
      therapeutic_class: r.therapeutic_class,
      indications: r.indications.slice(0, 420),
      dosage_administration: r.dosage_administration.slice(0, 420),
      warnings: r.warnings.slice(0, 420),
      contraindications: r.contraindications.slice(0, 350),
      side_effects: r.side_effects.slice(0, 350),
      drug_interactions: r.drug_interactions.slice(0, 350),
    }));

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `ترجم ولخّص بيانات الأدوية التالية من الإنجليزية إلى لغة عربية طبية واضحة وموجزة.
اكتب trade_name_ar بالعربية مع الإبقاء على الاسم الإنجليزي إذا لزم، وترجم الشكل الدوائي ودواعي الاستعمال والجرعة والتحذيرات وموانع الاستعمال والآثار الجانبية والتداخلات للعربية بدقة:\n${JSON.stringify(compactInput)}`,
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
    const translated = Array.isArray(parsed.items) ? parsed.items : [];
    const map = new Map(translated.map((t) => [t.id, t]));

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
  } catch (err) {
    console.error('Arabic translation fallback triggered:', err);
    return records;
  }
}

export async function lookupDrugViaAiFallback(query: string, barcode?: string): Promise<HybridDrugRecord | null> {
  try {
    const ai = getGeminiClient();
    const target = query.trim() || barcode?.trim() || '';
    if (!target) return null;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `ابحث وقدم بطاقة مرجعية علمية باللغة العربية عن الدواء أو المادة الفعالة التالية: "${target}"${
        barcode ? ` (باركود: ${barcode})` : ''
      }.
قواعد صارمة:
- إذا لم يكن الاسم اسماً لدواء أو مادة فعالة معروفة طبياً، اضبط recognized على false.
- لا تخترع سعراً بالجنيه المصري أبداً؛ اترك السعر غير متوفر.
- قدّم معلومات دوائية مرجعية غير تشخيصية (المادة الفعالة، الشكل الدوائي الشائع، دواعي الاستعمال، الجرعة القياسية المرجعية في النشرات، التحذيرات، موانع الاستعمال، الآثار الجانبية، التداخلات، وأسماء بدائل شائعة في مصر أو عالمياً).`,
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
            alternatives_suggestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['recognized', 'trade_name_ar', 'trade_name_en', 'scientific_name', 'active_ingredient'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      recognized?: boolean;
      trade_name_ar?: string;
      trade_name_en?: string;
      scientific_name?: string;
      active_ingredient?: string;
      strength?: string;
      dosage_form?: string;
      manufacturer?: string;
      therapeutic_class?: string;
      indications?: string;
      dosage_administration?: string;
      warnings?: string;
      contraindications?: string;
      side_effects?: string;
      drug_interactions?: string;
      alternatives_suggestions?: string[];
    };

    if (!parsed.recognized) {
      return null;
    }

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
      image_url: '/src/assets/images/form_capsules_vials_1796333141015.jpg',
      leaflet_pdf_url: '',
      alternatives_suggestions: Array.isArray(parsed.alternatives_suggestions)
        ? parsed.alternatives_suggestions
        : [],
      price_notice:
        'تنبيه مهم: هذه البيانات مولّدة فورياً عبر المستشار الدوائي لعدم توفر سجل محلي أو في OpenFDA/RxNorm. لا يتوفر سعر رسمي مؤكد — يرجى مطابقة السعر مع العبوة واستشارة الصيدلي.',
    };
  } catch {
    return null;
  }
}

export interface RawPrescriptionAnalysis {
  extractedText: string;
  doctorNotes: string;
  confidenceNote: string;
  medications: PrescriptionExtractedMed[];
}

export async function analyzePrescriptionWithGemini(
  base64Data: string,
  mimeType: string
): Promise<RawPrescriptionAnalysis> {
  const ai = getGeminiClient();
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  const response = await generateContentResilient(ai, {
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
                suggestedAlternatives: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['rawName', 'normalizedNameEn', 'normalizedNameAr'],
            },
          },
        },
        required: ['extractedText', 'confidenceNote', 'medications'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<RawPrescriptionAnalysis>;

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

export async function checkDrugInteractionWithGemini(
  drugA: string,
  drugB: string,
  localContext: string
): Promise<DrugInteractionResult> {
  const ai = getGeminiClient();

  const response = await generateContentResilient(ai, {
    contents: `افحص التداخل الدوائي العلمي المحتمل بين الدواءين التاليين:
الدواء الأول: ${drugA}
الدواء الثاني: ${drugB}

بيانات مسجلة من قاعدة فهرس الدواء المصري (إن وجدت):
${localContext || 'لا تتوفر بيانات تداخل مسجلة مسبقاً، اعتمد على المراجع الصيدلانية القياسية.'}

قواعد صارمة:
- حدد درجة التداخل بدقة من القيم التالية فقط: none أو mild أو moderate أو severe.
- قدّم ملخصاً علمياً مبسطاً باللغة العربية، وآلية التداخل المحتملة، وتوصيات السلامة (مثل الفصل الزمني أو تجنب الجمع إلا بإشراف طبي).
- لا تشخص حالة المستخدم ولا تصف دواءً بديلاً بعينه، وأكد على مراجعة الطبيب أو الصيدلي قبل تعديل أي علاج.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          severity: {
            type: Type.STRING,
            description: 'Must be one of: none, mild, moderate, severe',
          },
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
  const validSeverities = new Set(['none', 'mild', 'moderate', 'severe']);
  const severity =
    parsed.severity && validSeverities.has(parsed.severity)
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
      parsed.consultWarning ||
      'هذه المعلومات مرجعية ولا تغني عن مراجعة الطبيب المعالج أو الصيدلي قبل إيقاف أو تعديل أي دواء.',
  };
}


