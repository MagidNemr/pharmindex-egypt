import type { Drug, DrugLeafletData, HybridDrugRecord, OcrScanResult } from '../types.ts';
import { generateDrugLeafletClient, isClientGeminiConfigured } from './clientGemini.ts';
import { fetchApiJson, StaticHostUnavailableError } from './safeApiFetch.ts';

const LEAFLET_CACHE_KEY = 'egypt_drug_leaflet_cache_v1';
const memoryLeafletCache = new Map<string, DrugLeafletData>();
const inFlightRequests = new Map<string, Promise<DrugLeafletData>>();
let cacheLoaded = false;

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = localStorage.getItem(LEAFLET_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, DrugLeafletData>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object') {
          memoryLeafletCache.set(k, v);
        }
      }
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistCache() {
  try {
    const obj: Record<string, DrugLeafletData> = {};
    // Keep up to 250 most recent cached leaflets to avoid exceeding localStorage quota
    const entries = Array.from(memoryLeafletCache.entries()).slice(-250);
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    localStorage.setItem(LEAFLET_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage quota errors
  }
}

export function buildLeafletCacheKey(
  record: Pick<Drug | HybridDrugRecord, 'trade_name_en' | 'trade_name_ar' | 'active_ingredient'>
): string {
  const en = (record.trade_name_en || record.trade_name_ar || '').toLowerCase().trim().replace(/\s+/g, ' ');
  const ing = (record.active_ingredient || '').toLowerCase().trim().replace(/\s+/g, ' ');
  return `${en}|${ing}`;
}

export function getCachedLeaflet(
  record: Pick<Drug | HybridDrugRecord, 'trade_name_en' | 'trade_name_ar' | 'active_ingredient'>
): DrugLeafletData | null {
  ensureCacheLoaded();
  const key = buildLeafletCacheKey(record);
  const direct = memoryLeafletCache.get(key);
  if (direct) return direct;

  // Fallback match by trade name alone if active ingredient differed slightly
  const enPrefix = `${(record.trade_name_en || record.trade_name_ar || '').toLowerCase().trim().replace(/\s+/g, ' ')}|`;
  if (enPrefix.length > 2) {
    for (const [k, v] of memoryLeafletCache.entries()) {
      if (k.startsWith(enPrefix)) return v;
    }
  }
  return null;
}

export function setCachedLeaflet(
  record: Pick<Drug | HybridDrugRecord, 'trade_name_en' | 'trade_name_ar' | 'active_ingredient'>,
  leaflet: DrugLeafletData
) {
  ensureCacheLoaded();
  const key = buildLeafletCacheKey(record);
  const entry: DrugLeafletData = {
    ...leaflet,
    cachedAt: leaflet.cachedAt || new Date().toISOString(),
  };
  memoryLeafletCache.set(key, entry);
  persistCache();
}

export function prewarmLeafletFromOcr(ocr: OcrScanResult) {
  if (!ocr.medicalSummary || !ocr.detectedTradeName) return;
  const summary = ocr.medicalSummary;
  if (!summary.indications && !summary.sideEffects && !summary.contraindicationsAndWarnings) return;

  setCachedLeaflet(
    {
      trade_name_en: ocr.detectedTradeName,
      trade_name_ar: ocr.detectedTradeName,
      active_ingredient: ocr.detectedActiveIngredient || summary.activeIngredientAndStrength || '',
    },
    {
      active_ingredient: ocr.detectedActiveIngredient || summary.activeIngredientAndStrength,
      strength: ocr.detectedStrength || '',
      indications: summary.indications || '',
      dosage_administration: summary.dosageSummary || '',
      side_effects: summary.sideEffects || '',
      contraindications: summary.contraindicationsAndWarnings || '',
      warnings: summary.contraindicationsAndWarnings || '',
      cachedAt: new Date().toISOString(),
    }
  );
}

export function isCompletePackageInsert(leaflet: DrugLeafletData | null | undefined): boolean {
  if (!leaflet) return false;
  return Boolean(
    leaflet.indications &&
      leaflet.indications.trim() &&
      leaflet.dosage_administration &&
      leaflet.dosage_administration.trim() &&
      leaflet.side_effects &&
      leaflet.side_effects.trim() &&
      (leaflet.contraindications?.trim() || leaflet.warnings?.trim()) &&
      leaflet.pharmacological_properties &&
      leaflet.pharmacological_properties.trim() &&
      leaflet.storage_conditions &&
      leaflet.storage_conditions.trim() &&
      leaflet.drug_interactions &&
      leaflet.drug_interactions.trim()
  );
}

export function needsLeafletEnrichment(
  record: Pick<
    Drug | HybridDrugRecord,
    'indications' | 'dosage_administration' | 'side_effects' | 'contraindications' | 'warnings'
  >,
  cached?: DrugLeafletData | null,
  requireFullInsert = false
): boolean {
  if (requireFullInsert) {
    return !isCompletePackageInsert(cached);
  }
  const hasIndications = Boolean(record.indications?.trim() || cached?.indications?.trim());
  const hasDosage = Boolean(record.dosage_administration?.trim() || cached?.dosage_administration?.trim());
  const hasSideEffects = Boolean(record.side_effects?.trim() || cached?.side_effects?.trim());
  const hasContraOrWarn = Boolean(
    record.contraindications?.trim() ||
      record.warnings?.trim() ||
      cached?.contraindications?.trim() ||
      cached?.warnings?.trim()
  );
  return !(hasIndications && hasDosage && hasSideEffects && hasContraOrWarn);
}

export async function fetchAndCacheDrugLeaflet(
  record: Pick<
    Drug | HybridDrugRecord,
    | 'id'
    | 'trade_name_ar'
    | 'trade_name_en'
    | 'active_ingredient'
    | 'strength'
    | 'dosage_form'
    | 'manufacturer'
    | 'therapeutic_class'
  >,
  options: { requireFullInsert?: boolean } = {}
): Promise<DrugLeafletData> {
  const { requireFullInsert = true } = options;
  const existing = getCachedLeaflet(record);
  if (requireFullInsert ? isCompletePackageInsert(existing) : Boolean(existing && existing.indications && existing.dosage_administration && existing.side_effects && (existing.contraindications || existing.warnings))) {
    return existing!;
  }

  const baseKey = buildLeafletCacheKey(record);
  const fullKey = `${baseKey}|full:1`;
  const key = `${baseKey}|full:${requireFullInsert ? '1' : '0'}`;
  const activePromise =
    inFlightRequests.get(key) || (!requireFullInsert ? inFlightRequests.get(fullKey) : undefined);
  if (activePromise) return activePromise;

  const promise = (async (): Promise<DrugLeafletData> => {
    const payload = {
      drugId: typeof record.id === 'number' ? record.id : undefined,
      trade_name_ar: record.trade_name_ar,
      trade_name_en: record.trade_name_en,
      active_ingredient: record.active_ingredient,
      strength: record.strength,
      dosage_form: record.dosage_form,
      manufacturer: record.manufacturer,
      therapeutic_class: record.therapeutic_class,
      fullInsert: requireFullInsert,
    };

    if (isClientGeminiConfigured()) {
      const generated = await generateDrugLeafletClient(payload);
      setCachedLeaflet(record, generated);
      return generated;
    }

    try {
      const serverData = await fetchApiJson<DrugLeafletData>('/api/ai/drug-leaflet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setCachedLeaflet(record, serverData);
      return serverData;
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        const generated = await generateDrugLeafletClient(payload);
        setCachedLeaflet(record, generated);
        return generated;
      }
      throw err;
    }
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}
