import type {
  Drug,
  DrugWithAlternatives,
  HybridDrugRecord,
  HybridSearchResponse,
  PrescriptionScanResponse,
  ScanResponse,
} from '../types.ts';
import {
  analyzeDrugImageClient,
  analyzePrescriptionClient,
  lookupDrugViaAiClient,
  translateExternalDrugsClient,
} from './clientGemini.ts';

const GITHUB_RAW_DB_URL =
  'https://raw.githubusercontent.com/MagidNemr/egypt-drugs-db/refs/heads/main/egypt_drugs.json';
const STATIC_CACHE_KEY = 'egypt_drug_index_static_catalog_v1';

let inMemoryCatalog: Drug[] | null = null;
let inFlightLoad: Promise<Drug[]> | null = null;

export function normalizeArabicSearchText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a)) return b.startsWith(a) ? 0.94 : 0.86;
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, 1 - levenshtein(a, b) / maxLen);
}

function drugMatchesTokens(drug: Drug, rawQuery: string): boolean {
  const normQ = normalizeArabicSearchText(rawQuery);
  if (!normQ) return true;
  const tokens = normQ.split(' ').filter(Boolean).slice(0, 5);
  const haystack = normalizeArabicSearchText(
    [
      drug.trade_name_ar,
      drug.trade_name_en,
      drug.scientific_name,
      drug.active_ingredient,
      drug.strength,
      drug.dosage_form,
      drug.manufacturer,
      drug.therapeutic_class,
      drug.barcode,
      ...(drug.alternatives || []),
    ].join(' ')
  );
  return tokens.every((tok) => haystack.includes(tok));
}

function findFuzzySuggestions(allDrugs: Drug[], rawQuery: string, limit = 3): Drug[] {
  const normQ = normalizeArabicSearchText(rawQuery);
  if (normQ.length < 2) return [];
  const qTokens = normQ.split(' ').filter((t) => t.length >= 2);

  const scored = allDrugs
    .map((drug) => {
      const fields = [
        normalizeArabicSearchText(drug.trade_name_ar),
        normalizeArabicSearchText(drug.trade_name_en),
        normalizeArabicSearchText(drug.active_ingredient),
        normalizeArabicSearchText(drug.scientific_name),
      ].filter(Boolean);

      let best = 0;
      for (const f of fields) {
        best = Math.max(best, similarity(normQ, f));
        for (const fw of f.split(' ').filter((w) => w.length >= 2)) {
          best = Math.max(best, similarity(normQ, fw));
          for (const qt of qTokens) {
            best = Math.max(best, similarity(qt, fw));
          }
        }
      }
      return { drug, score: best };
    })
    .filter((x) => x.score >= 0.45)
    .sort((a, b) => b.score - a.score);

  const unique: Drug[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    const key = `${normalizeArabicSearchText(item.drug.trade_name_en)}|${normalizeArabicSearchText(item.drug.trade_name_ar)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item.drug);
    }
    if (unique.length >= limit) break;
  }
  return unique;
}

function mapRawItemToDrug(raw: Record<string, unknown>, idx: number): Drug {
  const tradeEn = String(raw.trade_name_en ?? raw.name_en ?? '').trim();
  const tradeAr = String(raw.trade_name_ar ?? raw.name_ar ?? '').trim();
  const active = String(raw.active_ingredient ?? raw.scientific_name ?? '').trim();
  const strength = String(raw.strength ?? '').trim();
  const dosageForm = String(raw.dosage_form ?? 'أقراص').trim();
  const category = String(raw.therapeutic_class ?? raw.category ?? '').trim();
  const rawPrice = raw.price_egp ?? raw.price;
  const priceEgp =
    rawPrice !== null && rawPrice !== undefined && String(rawPrice).trim() !== '' && !Number.isNaN(Number(rawPrice))
      ? Math.round(Number(rawPrice) * 100) / 100
      : null;

  const alts = Array.isArray(raw.alternatives)
    ? raw.alternatives.map((a) => String(a).trim()).filter(Boolean)
    : [];

  const numId = Number(raw.id);
  const id = Number.isInteger(numId) && numId > 0 ? numId : idx + 1;
  const now = new Date().toISOString();

  return {
    id,
    slug: `${(tradeEn || tradeAr).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id}`,
    trade_name_ar: tradeAr || tradeEn,
    trade_name_en: tradeEn || tradeAr,
    scientific_name: active,
    active_ingredient: active,
    strength,
    dosage_form: dosageForm,
    pack_size: String(raw.pack_size ?? '').trim(),
    manufacturer: String(raw.manufacturer ?? '').trim(),
    therapeutic_class: category,
    indications: String(raw.indications ?? '').trim(),
    dosage_administration: String(raw.dosage_administration ?? '').trim(),
    warnings: String(raw.warnings ?? '').trim(),
    contraindications: String(raw.contraindications ?? '').trim(),
    side_effects: String(raw.side_effects ?? '').trim(),
    drug_interactions: String(raw.drug_interactions ?? '').trim(),
    price_egp: priceEgp,
    price_updated_at: String(raw.price_updated_at ?? now.slice(0, 10)),
    price_source: String(raw.price_source ?? 'تسعيرة قاعدة الأدوية المصرية (GitHub)'),
    barcode: String(raw.barcode ?? '').trim(),
    image_url: String(raw.image_url ?? '').trim(),
    leaflet_pdf_url: String(raw.leaflet_pdf_url ?? '').trim(),
    alternatives: alts,
    is_verified: 1,
    created_at: now,
    updated_at: now,
  };
}

export async function loadStaticEgyptianDrugs(): Promise<Drug[]> {
  if (inMemoryCatalog && inMemoryCatalog.length > 0) {
    return inMemoryCatalog;
  }

  if (inFlightLoad) {
    return inFlightLoad;
  }

  inFlightLoad = (async () => {
    try {
      const res = await fetch(GITHUB_RAW_DB_URL);
      if (res.ok) {
        const json = await res.json();
        const arr = Array.isArray(json)
          ? json
          : Array.isArray((json as { drugs?: unknown[] })?.drugs)
          ? (json as { drugs: unknown[] }).drugs
          : [];
        const mapped = arr
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawItemToDrug)
          .filter((d) => d.trade_name_ar || d.trade_name_en);

        if (mapped.length > 0) {
          inMemoryCatalog = mapped;
          try {
            localStorage.setItem(STATIC_CACHE_KEY, JSON.stringify(mapped));
          } catch {
            // ignore quota
          }
          return mapped;
        }
      }
    } catch {
      // Fall through to cached localStorage copy
    }

    try {
      const cached = localStorage.getItem(STATIC_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as Drug[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          inMemoryCatalog = parsed;
          return parsed;
        }
      }
    } catch {
      // ignore invalid cache
    }

    return [];
  })().finally(() => {
    inFlightLoad = null;
  });

  return inFlightLoad;
}

export async function getStaticDrugsAndFacets(params: {
  q?: string;
  dosageForm?: string;
  manufacturer?: string;
}) {
  const all = await loadStaticEgyptianDrugs();
  const dosageForms = Array.from(new Set(all.map((d) => d.dosage_form).filter(Boolean))).sort();
  const manufacturers = Array.from(new Set(all.map((d) => d.manufacturer).filter(Boolean))).sort();

  const filtered = all.filter((d) => {
    if (params.dosageForm && params.dosageForm !== 'all' && d.dosage_form !== params.dosageForm) return false;
    if (params.manufacturer && params.manufacturer !== 'all' && d.manufacturer !== params.manufacturer) return false;
    if (params.q && !drugMatchesTokens(d, params.q)) return false;
    return true;
  });

  return {
    drugs: filtered,
    facets: { dosageForms, manufacturers },
  };
}

export async function getStaticDrugDetail(id: number): Promise<DrugWithAlternatives | null> {
  const all = await loadStaticEgyptianDrugs();
  const target = all.find((d) => d.id === id);
  if (!target) return null;

  const normIngredient = normalizeArabicSearchText(target.active_ingredient.split(/[+,(]/)[0] || '');
  const altNamesNorm = new Set((target.alternatives || []).map((a) => normalizeArabicSearchText(a)));

  const exactAlternatives = all.filter((other) => {
    if (other.id === target.id) return false;
    const otherNameNorm = normalizeArabicSearchText(other.trade_name_en);
    if (altNamesNorm.has(otherNameNorm)) return true;
    const otherIng = normalizeArabicSearchText(other.active_ingredient);
    return Boolean(normIngredient.length >= 4 && otherIng.includes(normIngredient));
  });

  const exactIds = new Set(exactAlternatives.map((d) => d.id));
  const normClass = normalizeArabicSearchText(target.therapeutic_class);
  const therapeuticAlternatives = normClass
    ? all.filter(
        (other) =>
          other.id !== target.id &&
          !exactIds.has(other.id) &&
          normalizeArabicSearchText(other.therapeutic_class) === normClass
      )
    : [];

  return {
    ...target,
    exactAlternatives: exactAlternatives.slice(0, 10),
    therapeuticAlternatives: therapeuticAlternatives.slice(0, 10),
  };
}

async function searchOpenFdaDirect(query: string, barcode?: string): Promise<HybridDrugRecord[]> {
  try {
    const clean = query.replace(/["\\]/g, ' ').trim();
    const searchExpr = barcode
      ? `openfda.upc:"${barcode}"+OR+openfda.package_ndc:"${barcode}"`
      : `openfda.brand_name:"${clean}"+OR+openfda.generic_name:"${clean}"+OR+active_ingredient:"${clean}"`;
    const res = await fetch(`https://api.fda.gov/drug/label.json?search=${encodeURIComponent(searchExpr)}&limit=4`);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const results = Array.isArray(json.results) ? json.results : [];

    return results.map((item, idx) => {
      const openfda = (item.openfda as Record<string, string[] | undefined>) || {};
      const brand = openfda.brand_name?.[0] || openfda.generic_name?.[0] || query;
      const generic = openfda.generic_name?.[0] || openfda.substance_name?.[0] || brand;
      const pickArr = (k: string) => {
        const v = item[k];
        return Array.isArray(v) ? String(v[0] || '').slice(0, 800) : '';
      };

      return {
        id: `openfda-${idx}-${Date.now()}`,
        source: 'openfda',
        sourceLabel: 'OpenFDA (قاعدة الغذاء والدواء الأمريكية)',
        trade_name_ar: brand,
        trade_name_en: brand,
        scientific_name: generic,
        active_ingredient: generic,
        strength: '',
        dosage_form: openfda.dosage_form?.[0] || '',
        pack_size: '',
        manufacturer: openfda.manufacturer_name?.[0] || '',
        therapeutic_class: openfda.pharm_class_epc?.[0] || '',
        indications: pickArr('indications_and_usage'),
        dosage_administration: pickArr('dosage_and_administration'),
        warnings: pickArr('warnings') || pickArr('warnings_and_cautions'),
        contraindications: pickArr('contraindications'),
        side_effects: pickArr('adverse_reactions'),
        drug_interactions: pickArr('drug_interactions'),
        price_egp: null,
        price_updated_at: '',
        price_source: 'دواء عالمي (OpenFDA) — راجع السعر الرسمي على العبوة في مصر',
        barcode: barcode || openfda.upc?.[0] || '',
        image_url: '',
        leaflet_pdf_url: '',
        alternatives_suggestions: [],
        price_notice:
          'هذا السجل مستورد من قاعدة OpenFDA العالمية ولا يتوفر له سعر رسمي بالجنيه المصري؛ يرجى مطابقة السعر مع العبوة في الصيدلية.',
      };
    });
  } catch {
    return [];
  }
}

export async function runStaticHybridSearch(params: {
  q?: string;
  barcode?: string;
  dosageForm?: string;
  manufacturer?: string;
  forceGlobal?: boolean;
}): Promise<HybridSearchResponse> {
  const all = await loadStaticEgyptianDrugs();
  const q = (params.q || '').trim();
  const barcode = (params.barcode || '').trim();

  const localDrugs = all.filter((d) => {
    if (params.dosageForm && params.dosageForm !== 'all' && d.dosage_form !== params.dosageForm) return false;
    if (params.manufacturer && params.manufacturer !== 'all' && d.manufacturer !== params.manufacturer) return false;
    if (barcode && d.barcode === barcode) return true;
    return q ? drugMatchesTokens(d, q) : true;
  });

  const didYouMeanDrugs = localDrugs.length === 0 && q.length >= 2 ? findFuzzySuggestions(all, q, 3) : [];
  let globalDrugs: HybridDrugRecord[] = [];
  let aiFallbackDrug: HybridDrugRecord | null = null;
  const notices: string[] = [];

  if ((localDrugs.length === 0 || params.forceGlobal) && (q.length >= 2 || barcode.length >= 4)) {
    const rawGlobal = await searchOpenFdaDirect(q, barcode || undefined);
    globalDrugs = rawGlobal.length > 0 ? await translateExternalDrugsClient(rawGlobal) : [];

    if (localDrugs.length === 0 && globalDrugs.length === 0) {
      aiFallbackDrug = await lookupDrugViaAiClient(q, barcode || undefined);
      if (aiFallbackDrug) {
        notices.push('تم إنشاء بطاقة مرجعية ذكية عبر المستشار الدوائي لعدم العثور على سجل مباشر في القواعد.');
      }
    }
  }

  const tierUsed: HybridSearchResponse['tierUsed'] =
    localDrugs.length > 0 ? 'local_egypt' : globalDrugs.length > 0 ? 'global_api' : 'ai_fallback';

  return {
    query: q || barcode,
    barcode,
    tierUsed,
    localDrugs,
    didYouMeanDrugs,
    globalDrugs,
    aiFallbackDrug,
    notices,
  };
}

export function matchKeywordsInCatalog(
  drugs: Drug[],
  keywords: string[],
  barcode?: string,
  strictActiveIngredient?: string
): Drug[] {
  if (barcode) {
    const byBarcode = drugs.filter((d) => d.barcode && d.barcode === barcode.trim());
    if (byBarcode.length > 0) return byBarcode;
  }

  const matched: Drug[] = [];
  const seen = new Set<number>();

  const cleanActive = normalizeArabicSearchText((strictActiveIngredient || '').split(/[+,(]/)[0] || '');
  if (cleanActive.length >= 4) {
    for (const d of drugs) {
      const drugActive = normalizeArabicSearchText(d.active_ingredient);
      const drugSci = normalizeArabicSearchText(d.scientific_name);
     const isSingleIngredient = !d.active_ingredient.includes('+');
const exactTokenMatch = new RegExp(`(^|\\s)${cleanActive}(\\s|$)`).test(drugActive) || new RegExp(`(^|\\s)${cleanActive}(\\s|$)`).test(drugSci);
if (!seen.has(d.id) && isSingleIngredient && exactTokenMatch) {
        seen.add(d.id);
        matched.push(d);
      }
    }
  }

  const ignoredWords = new Set(['mg', 'gm', 'ml', 'mcg', 'tablet', 'tablets', 'capsule', 'capsules', 'syrup', 'cream', 'gel', 'drops', 'amp', 'vial', 'sachets', 'قرص', 'اقراص', 'كبسول', 'كبسولات', 'شراب', 'كريم', 'مرهم', 'نقط', 'حقن']);
  const tradeKeywords = keywords
    .map((k) => normalizeArabicSearchText(k))
    .filter((k) => k.length >= 4 && !ignoredWords.has(k) && !/^\d+(\s*(mg|gm|ml))?$/.test(k));

  for (const kw of tradeKeywords) {
    for (const d of drugs) {
      const nameEn = normalizeArabicSearchText(d.trade_name_en);
      const nameAr = normalizeArabicSearchText(d.trade_name_ar);
      if (!seen.has(d.id) && (nameEn.includes(kw) || nameAr.includes(kw) || (nameEn.length >= 4 && kw.includes(nameEn)))) {
        seen.add(d.id);
        matched.push(d);
      }
    }
  }

  return matched.slice(0, 8);
}

export async function runStaticScanPackage(imageBase64: string, mimeType: string): Promise<ScanResponse> {
  const ocrResult = await analyzeDrugImageClient(imageBase64, mimeType);
  const all = await loadStaticEgyptianDrugs();

  const keywords = [
    ocrResult.detectedTradeName,
    ocrResult.detectedActiveIngredient,
    ...(ocrResult.searchKeywords || []),
  ].filter(Boolean);

  const matchedDrugs = matchKeywordsInCatalog(
    all,
    keywords,
    ocrResult.detectedBarcode,
    ocrResult.detectedActiveIngredient
  );
  let globalDrugs: HybridDrugRecord[] = [];
  let aiFallbackDrug: HybridDrugRecord | null = null;

  if (matchedDrugs.length === 0 && (ocrResult.detectedTradeName || ocrResult.detectedActiveIngredient)) {
    const queryTerm = ocrResult.detectedTradeName || ocrResult.detectedActiveIngredient;
    const rawGlobal = await searchOpenFdaDirect(queryTerm, ocrResult.detectedBarcode || undefined);
    globalDrugs = rawGlobal.length > 0 ? await translateExternalDrugsClient(rawGlobal) : [];
    if (globalDrugs.length === 0) {
      aiFallbackDrug = await lookupDrugViaAiClient(queryTerm, ocrResult.detectedBarcode || undefined);
    }
  }

  return {
    ocrResult,
    matchedDrugs,
    globalDrugs,
    aiFallbackDrug,
  };
}
export async function runStaticReadPrescription(
  imageBase64: string,
  mimeType: string
): Promise<PrescriptionScanResponse> {
  const analysis = await analyzePrescriptionClient(imageBase64, mimeType);
  const all = await loadStaticEgyptianDrugs();

  const medications = await Promise.all(
    analysis.medications.map(async (extracted) => {
      const localMatches = matchKeywordsInCatalog(all, [
        extracted.normalizedNameEn,
        extracted.normalizedNameAr,
        extracted.rawName,
      ]);

      let fallbackInfo: HybridDrugRecord | null = null;
      if (localMatches.length === 0 && (extracted.normalizedNameEn || extracted.normalizedNameAr)) {
        fallbackInfo = await lookupDrugViaAiClient(extracted.normalizedNameEn || extracted.normalizedNameAr);
      }

      return {
        extracted,
        localMatches: localMatches.slice(0, 4),
        fallbackInfo,
      };
    })
  );

  return {
    extractedText: analysis.extractedText,
    doctorNotes: analysis.doctorNotes,
    confidenceNote: analysis.confidenceNote,
    medications,
  };
}
