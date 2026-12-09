import type { Drug } from '../src/types.ts';

function normalizeConcentrationUnits(text: string): string {
  return text
    .replace(
      /(^|[\s\d/.,+\-])(?:ملليجرام|مليجرام|مللي\s+جرام|ملي\s+جرام|مللي|ملي|ملجم|مجم)(?=$|[\s\d/.,+\-])/gi,
      '$1 mg '
    )
    .replace(/(^|[\s\d/.,+\-])(?:جرام|جم)(?=$|[\s\d/.,+\-])/gi, '$1 g ')
    .replace(/(\d)\s*(mg|g)(?=$|[\s\d/.,+\-])/gi, '$1 $2');
}

export function normalizeSearchText(input: string): string {
  const preNormalized = input
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Arabic diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا') // Normalize Alef forms
    .replace(/ة/g, 'ه') // Normalize Ta Marbuta -> Ha
    .replace(/[ىئ]/g, 'ي') // Normalize Alef Maksura & Ya Hamza -> Ya
    .replace(/ؤ/g, 'و'); // Normalize Waw Hamza -> Waw

  return normalizeConcentrationUnits(preNormalized)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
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

function normalizePhoneticSkeleton(normText: string): string {
  if (!normText) return '';
  return normText
    // English phonetic equivalents
    .replace(/ph/g, 'f')
    .replace(/[kq]/g, 'c')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/x/g, 'ks')
    // Arabic common typo equivalents: strip medial silent Alef in drug transliterations (بانادول <-> بنادول)
    .replace(/([\u0621-\u064A])ا+([\u0621-\u064A])/g, '$1$2')
    // Collapse consecutive duplicate characters (ll -> l, tt -> t, نن -> ن)
    .replace(/(.)\1+/g, '$1')
    .trim();
}

function similarityRatio(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a)) {
    return b.startsWith(a) ? 0.94 : 0.86;
  }
  const dist = levenshteinDistance(a, b);
  const maxLen = Math.max(a.length, b.length);
  let score = Math.max(0, 1 - dist / maxLen);

  const pa = normalizePhoneticSkeleton(a);
  const pb = normalizePhoneticSkeleton(b);
  if (pa.length >= 2 && pb.length >= 2) {
    if (pa === pb) {
      score = Math.max(score, 0.96);
    } else if (pb.includes(pa)) {
      score = Math.max(score, pb.startsWith(pa) ? 0.9 : 0.82);
    } else {
      const pDist = levenshteinDistance(pa, pb);
      const pMaxLen = Math.max(pa.length, pb.length);
      score = Math.max(score, Math.max(0, 1 - pDist / pMaxLen) * 0.96);
    }
  }

  return score;
}

export function drugMatchesNormalizedTokens(drug: Drug, rawQuery: string): boolean {
  const normQ = normalizeSearchText(rawQuery);
  if (!normQ) return true;
  const tokens = normQ.split(' ').filter(Boolean).slice(0, 5);

  const haystack = normalizeSearchText(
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

const UNIT_OR_NUMBER_TOKEN_RE = /^(?:\d+|mg|g)$/;

export function scoreDrugFuzzySimilarity(drug: Drug, rawQuery: string): number {
  const normQ = normalizeSearchText(rawQuery);
  if (!normQ) return 0;

  const qTokens = normQ.split(' ').filter((t) => t.length >= 2);
  const strengthNorm = normalizeSearchText(drug.strength || '');
  const primaryFields = [
    normalizeSearchText(drug.trade_name_ar),
    normalizeSearchText(drug.trade_name_en),
    normalizeSearchText(drug.active_ingredient),
    normalizeSearchText(drug.scientific_name),
    strengthNorm ? `${normalizeSearchText(drug.trade_name_ar)} ${strengthNorm}`.trim() : '',
    strengthNorm ? `${normalizeSearchText(drug.trade_name_en)} ${strengthNorm}`.trim() : '',
  ].filter(Boolean);

  let bestScore = 0;

  for (const field of primaryFields) {
    // Full string comparison (high weight on trade names)
    const fullRatio = similarityRatio(normQ, field);
    if (fullRatio > bestScore) bestScore = fullRatio;

    const fieldWords = field.split(' ').filter((w) => w.length >= 2);
    if (qTokens.length <= 1) {
      if (!UNIT_OR_NUMBER_TOKEN_RE.test(normQ)) {
        for (const fw of fieldWords) {
          if (UNIT_OR_NUMBER_TOKEN_RE.test(fw)) continue;
          const wholeWordToQuery = similarityRatio(normQ, fw);
          if (wholeWordToQuery > bestScore) bestScore = wholeWordToQuery;
        }
      }
    } else if (fieldWords.length > 0) {
      // Multi-token query: score every query token against best word in this field
      // so matching only a unit like "mg" or "500" never yields a false positive.
      let minTokenScore = 1;
      let sumTokenScore = 0;
      for (const qt of qTokens) {
        let bestForToken = 0;
        for (const fw of fieldWords) {
          const s = similarityRatio(qt, fw);
          if (s > bestForToken) bestForToken = s;
        }
        if (bestForToken < minTokenScore) minTokenScore = bestForToken;
        sumTokenScore += bestForToken;
      }
      const avgTokenScore = sumTokenScore / qTokens.length;
      const combinedScore = Math.min(avgTokenScore, minTokenScore + 0.12);
      if (combinedScore > bestScore) bestScore = combinedScore;
    }
  }

  return bestScore;
}

export function findClosestFuzzyDrugs(allDrugs: Drug[], rawQuery: string, limit = 3): Drug[] {
  const normQ = normalizeSearchText(rawQuery);
  if (normQ.length < 2) return [];

  const scored = allDrugs
    .map((drug) => ({
      drug,
      score: scoreDrugFuzzySimilarity(drug, rawQuery),
    }))
    .filter((entry) => entry.score >= 0.75)
    .sort((a, b) => b.score - a.score || b.drug.is_verified - a.drug.is_verified);

  const unique: Drug[] = [];
  const seenKeys = new Set<string>();
  for (const entry of scored) {
    const key = `${normalizeSearchText(entry.drug.trade_name_en)}|${normalizeSearchText(entry.drug.trade_name_ar)}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      unique.push(entry.drug);
    }
    if (unique.length >= limit) break;
  }

  return unique;
}
