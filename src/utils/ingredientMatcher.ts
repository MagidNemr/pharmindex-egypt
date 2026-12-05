import type { Drug, OcrScanResult } from '../types.ts';

export interface ParsedIngredientPart {
  name: string;
  strengthMg: number | null;
  rawStrength: string;
}

export interface ParsedComposition {
  isCompound: boolean;
  parts: ParsedIngredientPart[];
}

export function normalizeGeneralText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[^\p{L}\p{N}\s+./]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes a dose expression like "20 mg", "500mg", "1 gm", "1 g" into numeric milligrams when possible.
 */
export function extractStrengthMg(text: string): number | null {
  const clean = (text || '').toLowerCase().replace(/,/g, '.');
  const gmMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:gm|g|جرام|جم)\b/i);
  if (gmMatch) {
    const val = Number(gmMatch[1]);
    if (!Number.isNaN(val) && val > 0) return Math.round(val * 1000 * 100) / 100;
  }
  const mgMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:mg|مجم)\b/i);
  if (mgMatch) {
    const val = Number(mgMatch[1]);
    if (!Number.isNaN(val) && val > 0) return Math.round(val * 100) / 100;
  }
  const mcgMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:mcg|µg|ميكروجرام)\b/i);
  if (mcgMatch) {
    const val = Number(mcgMatch[1]);
    if (!Number.isNaN(val) && val > 0) return Math.round((val / 1000) * 10000) / 10000;
  }
  return null;
}

/**
 * Extracts a standalone trailing strength token from trade names like "Omez 20" or "Concor 5".
 */
export function extractStrengthFromDrug(drug: {
  strength?: string;
  active_ingredient?: string;
  trade_name_en?: string;
  trade_name_ar?: string;
}): number | null {
  const fromExplicit = extractStrengthMg(drug.strength || '');
  if (fromExplicit !== null) return fromExplicit;

  const fromActive = extractStrengthMg(drug.active_ingredient || '');
  if (fromActive !== null) return fromActive;

  // Check standalone number in trade_name_en (e.g. "Omez 20", "Augmentin 1g", "Concor 5 plus")
  const trade = `${drug.trade_name_en || ''} ${drug.trade_name_ar || ''}`;
  const withUnit = extractStrengthMg(trade);
  if (withUnit !== null) return withUnit;

  const bareNumberMatch = (drug.trade_name_en || '').match(/\b(\d+(?:\.\d+)?)\b/);
  if (bareNumberMatch) {
    const num = Number(bareNumberMatch[1]);
    if (!Number.isNaN(num) && num > 0 && num < 5000) return num;
  }
  return null;
}

/**
 * Canonicalizes a single active ingredient segment (stripping dosage numbers/units while keeping full chemical word intact).
 * Never strips prefixes like "es-" (so Omeprazole !== Esomeprazole).
 */
function cleanIngredientToken(segment: string): ParsedIngredientPart | null {
  const strengthMg = extractStrengthMg(segment);
  const rawStrengthMatch = segment.match(/\d+(?:\.\d+)?\s*(?:mg|gm|g|mcg|iu|ml|%|مجم|جم|جرام)\b/gi);
  const rawStrength = rawStrengthMatch ? rawStrengthMatch.join(' ').trim() : '';

  let cleaned = segment
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|gm|g|mcg|iu|ml|%|مجم|جم|جرام)(?:\s*\/\s*\d*\s*(?:ml|5ml))?\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\b/g, ' ')
    .replace(/\b(?:eq\.?|equivalent|to|as|anhydrous|trihydrate|monohydrate|dihydrate|hydrochloride|hcl|sodium|potassium|maleate|tartrate|fumarate|mesylate|calcium|magnesium|sulfate|citrate|phosphate|acetate|succinate|besylate)\b/gi, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Common pharmaceutical spelling aliases only where chemically identical
  if (cleaned === 'clavulanic acid' || cleaned === 'clavulanate') {
    cleaned = 'clavulanate';
  } else if (cleaned === 'acetaminophen') {
    cleaned = 'paracetamol';
  }

  if (!cleaned || cleaned.length < 2) return null;
  return { name: cleaned, strengthMg, rawStrength };
}

export function parseActiveIngredientComposition(raw: string): ParsedComposition {
  const normalized = (raw || '').trim();
  if (!normalized) return { isCompound: false, parts: [] };

  // Split by '+' or '/' or '&' or Arabic 'مع' / '+' outside parentheses
  const segments = normalized
    .split(/\s*(?:\+|\/|&|،|\band\b|\bمع\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const parts: ParsedIngredientPart[] = [];
  const seenNames = new Set<string>();

  for (const seg of segments) {
    const parsed = cleanIngredientToken(seg);
    if (parsed && !seenNames.has(parsed.name)) {
      seenNames.add(parsed.name);
      parts.push(parsed);
    }
  }

  return {
    isCompound: parts.length > 1,
    parts,
  };
}

/**
 * Checks whether `term` appears in `text` on exact word boundaries (prevents "omeprazole" matching "esomeprazole").
 */
export function hasExactWordBoundaryMatch(text: string, term: string): boolean {
  const normText = normalizeGeneralText(text);
  const normTerm = normalizeGeneralText(term);
  if (!normText || !normTerm) return false;

  const textWords = normText.split(/[\s+/]+/).filter(Boolean);
  const termWords = normTerm.split(/[\s+/]+/).filter(Boolean);
  if (termWords.length === 0) return false;

  if (termWords.length === 1) {
    return textWords.includes(termWords[0]);
  }

  for (let i = 0; i <= textWords.length - termWords.length; i++) {
    let allMatch = true;
    for (let j = 0; j < termWords.length; j++) {
      if (textWords[i + j] !== termWords[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

/**
 * Strict comparison of two active ingredient strings:
 * - Single ingredient MUST match single ingredient (isCompound === false)
 * - Compound ingredient MUST match compound with identical component set and length
 * - Each component name must match identically (no substring matching like omeprazole inside esomeprazole)
 */
export function strictActiveIngredientsMatch(ingA: string, ingB: string): boolean {
  const compA = parseActiveIngredientComposition(ingA);
  const compB = parseActiveIngredientComposition(ingB);

  if (compA.parts.length === 0 || compB.parts.length === 0) return false;
  if (compA.isCompound !== compB.isCompound) return false;
  if (compA.parts.length !== compB.parts.length) return false;

  const namesA = compA.parts.map((p) => p.name).sort();
  const namesB = compB.parts.map((p) => p.name).sort();

  return namesA.every((name, idx) => name === namesB[idx]);
}

/**
 * Checks whether a drug strictly matches a target active ingredient and (when available on both) strength.
 */
export function strictDrugStrengthCompatible(
  drug: { strength?: string; active_ingredient?: string; trade_name_en?: string; trade_name_ar?: string },
  targetStrength?: string,
  targetActiveIngredient?: string
): boolean {
  const sA = extractStrengthFromDrug(drug);
  const sB = extractStrengthMg(targetStrength || '') ?? extractStrengthMg(targetActiveIngredient || '');
  if (sA === null || sB === null) return true;
  return Math.abs(sA - sB) < 0.01;
}

function stripStrengthFromTradeName(name: string): string {
  return (name || '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|gm|g|mcg|iu|ml|%|مجم|جم|جرام)?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strict matching for camera/OCR drug scans:
 * 1. Exact barcode match (if present).
 * 2. If active ingredient was detected/inferred, ONLY return drugs whose active_ingredient strictly matches
 *    (respecting single vs compound and exact word boundary). Never returns mismatched active ingredients!
 * 3. Ranks exact trade name + strength match first, then same strength equivalents, then remaining same-ingredient equivalents.
 */
export function matchScanResultStrictly(allDrugs: Drug[], ocr: OcrScanResult): Drug[] {
  const barcode = (ocr.detectedBarcode || '').trim();
  const detectedActive = (ocr.detectedActiveIngredient || '').trim();
  const detectedTrade = (ocr.detectedTradeName || '').trim();
  const coreTradeName = stripStrengthFromTradeName(detectedTrade) || detectedTrade;
  const detectedStrength = (ocr.detectedStrength || '').trim();

  if (barcode) {
    const byBarcode = allDrugs.filter((d) => d.barcode && d.barcode === barcode);
    if (byBarcode.length > 0) {
      const verified = detectedActive
        ? byBarcode.filter((d) => strictActiveIngredientsMatch(d.active_ingredient, detectedActive))
        : byBarcode;
      if (verified.length > 0) return verified;
    }
  }

  if (detectedActive) {
    const ingMatches = allDrugs.filter((d) => strictActiveIngredientsMatch(d.active_ingredient, detectedActive));
    if (ingMatches.length === 0) {
      return [];
    }

    const strengthMatches = detectedStrength
      ? ingMatches.filter((d) => strictDrugStrengthCompatible(d, detectedStrength, detectedActive))
      : ingMatches;

    const pool = strengthMatches.length > 0 ? strengthMatches : ingMatches;

    return [...pool].sort((a, b) => {
      const aTradeMatch =
        coreTradeName &&
        (hasExactWordBoundaryMatch(a.trade_name_en, coreTradeName) ||
          hasExactWordBoundaryMatch(a.trade_name_ar, coreTradeName))
          ? 1
          : 0;
      const bTradeMatch =
        coreTradeName &&
        (hasExactWordBoundaryMatch(b.trade_name_en, coreTradeName) ||
          hasExactWordBoundaryMatch(b.trade_name_ar, coreTradeName))
          ? 1
          : 0;
      if (aTradeMatch !== bTradeMatch) return bTradeMatch - aTradeMatch;

      const aStr = strictDrugStrengthCompatible(a, detectedStrength, detectedActive) ? 1 : 0;
      const bStr = strictDrugStrengthCompatible(b, detectedStrength, detectedActive) ? 1 : 0;
      if (aStr !== bStr) return bStr - aStr;

      return (a.price_egp ?? 999999) - (b.price_egp ?? 999999);
    });
  }

  // Fallback ONLY if AI did not detect any active ingredient: require exact word-boundary trade name match
  if (coreTradeName) {
    const tradeMatches = allDrugs.filter(
      (d) =>
        hasExactWordBoundaryMatch(d.trade_name_en, coreTradeName) ||
        hasExactWordBoundaryMatch(d.trade_name_ar, coreTradeName)
    );
    return tradeMatches.slice(0, 10);
  }

  return [];
}

/**
 * Finds exact equivalents strictly from the database sharing identical active ingredient (single vs compound exact match)
 * and prefers/matches identical strength when both records have strength.
 */
export function findStrictExactEquivalents(target: Drug, allDrugs: Drug[]): Drug[] {
  const targetStrMg = extractStrengthFromDrug(target);
  const strictSameIngredient = allDrugs.filter(
    (other) => other.id !== target.id && strictActiveIngredientsMatch(target.active_ingredient, other.active_ingredient)
  );

  if (targetStrMg !== null) {
    const sameStrength = strictSameIngredient.filter((other) => {
      const otherMg = extractStrengthFromDrug(other);
      return otherMg === null || Math.abs(otherMg - targetStrMg) < 0.01;
    });
    if (sameStrength.length > 0) {
      return sameStrength.sort((a, b) => (a.price_egp ?? 999999) - (b.price_egp ?? 999999));
    }
  }

  return strictSameIngredient.sort((a, b) => (a.price_egp ?? 999999) - (b.price_egp ?? 999999));
}
