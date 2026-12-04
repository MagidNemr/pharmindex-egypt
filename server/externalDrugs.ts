import type { HybridDrugRecord } from '../src/types.ts';

interface OpenFdaLabelResult {
  openfda?: {
    brand_name?: string[];
    generic_name?: string[];
    substance_name?: string[];
    manufacturer_name?: string[];
    dosage_form?: string[];
    route?: string[];
    upc?: string[];
    package_ndc?: string[];
    pharm_class_epc?: string[];
  };
  indications_and_usage?: string[];
  dosage_and_administration?: string[];
  warnings?: string[];
  warnings_and_cautions?: string[];
  boxed_warning?: string[];
  contraindications?: string[];
  adverse_reactions?: string[];
  drug_interactions?: string[];
  active_ingredient?: string[];
  purpose?: string[];
}

interface RxNormDrugGroup {
  drugGroup?: {
    conceptGroup?: Array<{
      tty?: string;
      conceptProperties?: Array<{
        rxcui: string;
        name: string;
        synonym?: string;
        tty?: string;
      }>;
    }>;
  };
}

interface RxNormRelatedResponse {
  relatedGroup?: {
    conceptGroup?: Array<{
      tty?: string;
      conceptProperties?: Array<{
        rxcui: string;
        name: string;
      }>;
    }>;
  };
}

function pickFirst(arr?: string[], maxLen = 1400): string {
  if (!arr || arr.length === 0) return '';
  return arr[0].replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchOpenFdaDrugs(query: string, barcode?: string): Promise<HybridDrugRecord[]> {
  const cleanQ = query.trim();
  const cleanBarcode = (barcode || '').trim();

  let searchExpr = '';
  if (cleanBarcode) {
    const digits = cleanBarcode.replace(/\D/g, '');
    if (!digits) return [];
    const upc12 = digits.length === 13 && digits.startsWith('0') ? digits.slice(1) : digits;
    searchExpr = `(openfda.upc:"${digits}"+OR+openfda.upc:"${upc12}"+OR+openfda.package_ndc:"${cleanBarcode}")`;
  } else if (cleanQ) {
    const escaped = cleanQ.replace(/["\\]/g, '').trim();
    if (!escaped) return [];
    searchExpr = `(openfda.brand_name:"${escaped}"+OR+openfda.generic_name:"${escaped}"+OR+openfda.substance_name:"${escaped}")`;
  } else {
    return [];
  }

  const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(searchExpr).replace(/%2B/g, '+')}&limit=5`;
  const data = await fetchJsonWithTimeout<{ results?: OpenFdaLabelResult[] }>(url);
  if (!data?.results || data.results.length === 0) {
    return [];
  }

  return data.results.map((item, idx): HybridDrugRecord => {
    const fda = item.openfda || {};
    const brandName = fda.brand_name?.[0] || cleanQ || 'Global Medicine';
    const genericName = fda.generic_name?.[0] || fda.substance_name?.[0] || '';
    const activeIngredient =
      fda.substance_name?.join(' + ') || pickFirst(item.active_ingredient, 300) || genericName;
    const manufacturer = fda.manufacturer_name?.[0] || 'غير محدد (مصدر OpenFDA)';
    const dosageForm = fda.dosage_form?.[0] || fda.route?.[0] || 'مستحضر دوائي';
    const pharmClass = fda.pharm_class_epc?.[0] || pickFirst(item.purpose, 200) || 'مرجع دوائي عالمي (OpenFDA)';

    const warnings = [pickFirst(item.boxed_warning, 600), pickFirst(item.warnings_and_cautions || item.warnings, 1100)]
      .filter(Boolean)
      .join(' — ');

    return {
      id: `openfda-${idx}-${brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      source: 'openfda',
      sourceLabel: 'OpenFDA (قاعدة الغذاء والدواء الأمريكية)',
      trade_name_ar: brandName,
      trade_name_en: brandName,
      scientific_name: genericName || activeIngredient || brandName,
      active_ingredient: activeIngredient || genericName || 'غير محدد',
      strength: 'راجع النشرة / التركيز المسجل',
      dosage_form: dosageForm,
      pack_size: fda.package_ndc?.[0] ? `NDC: ${fda.package_ndc[0]}` : '',
      manufacturer,
      therapeutic_class: pharmClass,
      indications: pickFirst(item.indications_and_usage),
      dosage_administration: pickFirst(item.dosage_and_administration),
      warnings: warnings,
      contraindications: pickFirst(item.contraindications),
      side_effects: pickFirst(item.adverse_reactions),
      drug_interactions: pickFirst(item.drug_interactions),
      price_egp: null,
      price_updated_at: '',
      price_source: 'سجل عالمي مفتوح (OpenFDA) — غير مسعّر محلياً بالجنيه المصري',
      barcode: cleanBarcode || fda.upc?.[0] || '',
      image_url: '/src/assets/images/form_tablets_blister_1796333140165.jpg',
      leaflet_pdf_url: '',
      price_notice: 'هذا الدواء مستجلب من قاعدة OpenFDA العالمية؛ يرجى التحقق من توفره وتسعيرته الرسمية على العبوة داخل مصر.',
    };
  });
}

export async function searchRxNormDrugs(query: string): Promise<HybridDrugRecord[]> {
  const cleanQ = query.trim();
  if (!cleanQ || cleanQ.length < 2) return [];

  const url = `https://rxnav.nlm.nih.gov/REST/drugs.json?name=${encodeURIComponent(cleanQ)}`;
  const data = await fetchJsonWithTimeout<RxNormDrugGroup>(url);
  const groups = data?.drugGroup?.conceptGroup || [];

  const concepts: Array<{ rxcui: string; name: string; tty: string }> = [];
  for (const g of groups) {
    for (const c of g.conceptProperties || []) {
      concepts.push({ rxcui: c.rxcui, name: c.name, tty: g.tty || c.tty || '' });
      if (concepts.length >= 4) break;
    }
    if (concepts.length >= 4) break;
  }

  if (concepts.length === 0) return [];

  const results: HybridDrugRecord[] = [];
  for (const c of concepts.slice(0, 3)) {
    const relUrl = `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(c.rxcui)}/related.json?tty=IN+BN`;
    const rel = await fetchJsonWithTimeout<RxNormRelatedResponse>(relUrl, 5000);
    const ingredients: string[] = [];
    const brands: string[] = [];

    for (const rg of rel?.relatedGroup?.conceptGroup || []) {
      for (const prop of rg.conceptProperties || []) {
        if (rg.tty === 'IN') ingredients.push(prop.name);
        if (rg.tty === 'BN') brands.push(prop.name);
      }
    }

    results.push({
      id: `rxnorm-${c.rxcui}`,
      source: 'rxnorm',
      sourceLabel: 'NIH RxNorm (المكتبة الوطنية الأمريكية للطب)',
      trade_name_ar: c.name,
      trade_name_en: c.name,
      scientific_name: ingredients.join(' + ') || c.name,
      active_ingredient: ingredients.join(' + ') || c.name,
      strength: 'موضح بالاسم العلمي والتركيب',
      dosage_form: 'راجع التركيب المسجل في RxNorm',
      pack_size: `RxCUI: ${c.rxcui}`,
      manufacturer: 'مرجع RxNorm / NLM',
      therapeutic_class: 'مصنف ضمن المكتبة الوطنية الأمريكية للطب (NLM)',
      indications: `سجل قياسي في قاعدة RxNorm للمادة الفعالة (${ingredients.join(' + ') || c.name}).`,
      dosage_administration: 'يرجى مراجعة النشرة المعتمدة أو استشارة الطبيب/الصيدلي لتحديد الجرعة وفق الحالة.',
      warnings: 'يجب مطابقة التركيز والجرعة مع المنتج المسجل محلياً قبل الاستخدام.',
      contraindications: 'فرط الحساسية للمادة الفعالة أو أي من مكونات المستحضر.',
      side_effects: 'تختلف الآثار الجانبية حسب التركيز والشكل الدوائي؛ راجع النشرة أو استشر الصيدلي.',
      drug_interactions: 'تحقق من التداخلات الدوائية للمادة الفعالة عبر المستشار الدوائي أو الصيدلي.',
      price_egp: null,
      price_updated_at: '',
      price_source: 'قاعدة RxNorm العالمية المجانية — لا تتضمن تسعير السوق المصري',
      barcode: '',
      image_url: '/src/assets/images/form_capsules_vials_1796333141015.jpg',
      leaflet_pdf_url: '',
      alternatives_suggestions: brands.slice(0, 6),
      price_notice: 'بيانات مستجلبة من قاعدة RxNorm العالمية؛ يرجى مطابقة البدائل المحلية والسعر الرسمي على العبوة في مصر.',
    });
  }

  return results;
}
