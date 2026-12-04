import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_GITHUB_JSON_URL,
  UPLOADS_DIR,
  createDrug,
  db,
  deleteDrug,
  exportEgyptDrugsJson,
  findDidYouMeanDrugs,
  getAdminStats,
  getCachedExternalSearch,
  getDrugWithAlternatives,
  getDrugsCount,
  getFilterFacets,
  getGitHubSyncSettings,
  getMonetizationSettings,
  incrementScanCount,
  incrementSearchCount,
  matchDrugsByKeywordsOrBarcode,
  normalizeAlternatives,
  saveGitHubSyncSettings,
  searchDrugs,
  setCachedExternalSearch,
  updateDrug,
  updateDrugImage,
  updateMonetizationSettings,
  upsertDrugsBatch,
  writeLocalJsonMirror,
} from './server/db.ts';
import { searchOpenFdaDrugs, searchRxNormDrugs } from './server/externalDrugs.ts';
import {
  analyzeDrugImageWithGemini,
  analyzePrescriptionWithGemini,
  askDrugAdvisor,
  checkDrugInteractionWithGemini,
  lookupDrugViaAiFallback,
  translateExternalDrugsToArabic,
} from './server/gemini.ts';
import { buildZipBuffer, collectProjectSourceEntries } from './server/zipBuilder.ts';
import type { DrugFormPayload, HybridDrugRecord, PrescriptionMatchedItem } from './src/types.ts';

const PORT = 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface TokenPayload {
  sub: string;
  exp: number;
}

function signAdminToken(username: string): string {
  const payload: TokenPayload = {
    sub: username,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function safeTimingCompare(aStr: string, bStr: string): boolean {
  const aHash = crypto.createHash('sha256').update(aStr).digest();
  const bHash = crypto.createHash('sha256').update(bStr).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب الإدارة للوصول إلى هذا الإجراء.' });
    return;
  }
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة أو رمز التحقق غير صالح.' });
    return;
  }
  next();
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const extMap: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'application/pdf': '.pdf',
    };
    const ext = extMap[file.mimetype] || '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      cb(new Error('صيغة الملف غير مدعومة. الصيغ المسموحة: JPG, PNG, WEBP, PDF'));
      return;
    }
    cb(null, true);
  },
});

function validateDrugPayload(body: unknown): { valid: true; data: DrugFormPayload } | { valid: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'بيانات الدواء غير صالحة.' };
  }
  const b = body as Record<string, unknown>;
  const str = (key: string, maxLen = 4000) => (typeof b[key] === 'string' ? b[key].trim().slice(0, maxLen) : '');

  const trade_name_ar = str('trade_name_ar', 200) || str('name_ar', 200);
  const trade_name_en = str('trade_name_en', 200) || str('name_en', 200);
  const active_ingredient = str('active_ingredient', 400);
  const scientific_name = str('scientific_name', 250) || active_ingredient || trade_name_en;
  const strength = str('strength', 120);
  const dosage_form = str('dosage_form', 120);
  const manufacturer = str('manufacturer', 200);
  const therapeutic_class = str('therapeutic_class', 200) || str('category', 200);
  const alternatives = normalizeAlternatives(b.alternatives);

  if (!trade_name_ar || !trade_name_en || !active_ingredient || !dosage_form) {
    return {
      valid: false,
      error: 'الحقول الأساسية مطلوبة: الاسم العربي والإنجليزي والمادة الفعالة والشكل الدوائي.',
    };
  }

  let price_egp: number | null = null;
  if (b.price_egp !== null && b.price_egp !== '' && b.price_egp !== undefined) {
    const num = Number(b.price_egp);
    if (Number.isNaN(num) || num < 0 || num > 1000000) {
      return { valid: false, error: 'قيمة السعر بالجنيه المصري غير صالحة.' };
    }
    price_egp = Math.round(num * 100) / 100;
  }

  const image_url = str('image_url', 500);
  const leaflet_pdf_url = str('leaflet_pdf_url', 500);

  const isSafeUrl = (u: string) =>
    !u || u.startsWith('/uploads/') || u.startsWith('/src/assets/') || u.startsWith('https://') || u.startsWith('http://');

  if (!isSafeUrl(image_url) || !isSafeUrl(leaflet_pdf_url)) {
    return { valid: false, error: 'رابط الصورة أو النشرة غير مسموح به.' };
  }

  return {
    valid: true,
    data: {
      trade_name_ar,
      trade_name_en,
      scientific_name,
      active_ingredient,
      strength,
      dosage_form,
      pack_size: str('pack_size', 200),
      manufacturer,
      therapeutic_class,
      indications: str('indications', 4000),
      dosage_administration: str('dosage_administration', 4000),
      warnings: str('warnings', 4000),
      contraindications: str('contraindications', 4000),
      side_effects: str('side_effects', 4000),
      drug_interactions: str('drug_interactions', 4000),
      price_egp,
      price_updated_at: str('price_updated_at', 40) || new Date().toISOString().slice(0, 10),
      price_source: str('price_source', 400),
      barcode: str('barcode', 64),
      image_url,
      leaflet_pdf_url,
      alternatives,
      is_verified: b.is_verified === 0 || b.is_verified === false ? 0 : 1,
    },
  };
}

let backgroundSyncInFlight = false;

async function runGitHubAutoSyncIfNeeded(): Promise<void> {
  if (backgroundSyncInFlight) return;
  try {
    const settings = getGitHubSyncSettings();
    const targetUrl = (settings.github_json_url || DEFAULT_GITHUB_JSON_URL).trim();
    if (!targetUrl) return;

    const currentCount = getDrugsCount();
    const lastSyncMs = settings.last_synced_at ? new Date(settings.last_synced_at).getTime() : 0;
    const sixHoursMs = 1000 * 60 * 60 * 6;
    const isStale = !lastSyncMs || Number.isNaN(lastSyncMs) || Date.now() - lastSyncMs > sixHoursMs;

    if (currentCount >= 50 && !isStale) {
      return;
    }

    let parsedUrl = new URL(targetUrl);
    if (parsedUrl.protocol !== 'https:') return;
    if (parsedUrl.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(parsedUrl.pathname)) {
      const rawPath = parsedUrl.pathname.replace('/blob/', '/');
      parsedUrl = new URL(`https://raw.githubusercontent.com${rawPath}`);
    }
    const allowedHosts = new Set(['raw.githubusercontent.com', 'gist.githubusercontent.com', 'cdn.jsdelivr.net']);
    if (!allowedHosts.has(parsedUrl.hostname.toLowerCase())) return;

    backgroundSyncInFlight = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(parsedUrl.toString(), { signal: controller.signal });
    clearTimeout(timer);

    if (!response.ok) return;
    const jsonBody = await response.json();
    const rows = Array.isArray(jsonBody)
      ? jsonBody
      : Array.isArray(jsonBody?.drugs)
      ? jsonBody.drugs
      : Array.isArray(jsonBody?.items)
      ? jsonBody.items
      : null;
    if (!rows || rows.length === 0) return;

    const result = upsertDrugsBatch(rows.slice(0, 2000));
    saveGitHubSyncSettings(parsedUrl.toString(), new Date().toISOString(), result.inserted + result.updated);
    console.log(
      `Background GitHub drug DB sync completed: inserted=${result.inserted}, updated=${result.updated}, total=${getDrugsCount()}`
    );
  } catch (err) {
    console.error('Background GitHub auto-sync skipped/failed:', err instanceof Error ? err.message : err);
  } finally {
    backgroundSyncInFlight = false;
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '12mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use('/uploads', express.static(UPLOADS_DIR));

  // Dynamic ads.txt for Google AdSense verification
  app.get('/ads.txt', (_req, res) => {
    const settings = getMonetizationSettings();
    res.type('text/plain');
    if (settings.ads_enabled && settings.adsense_client_id.startsWith('ca-pub-')) {
      const pubId = settings.adsense_client_id.replace(/^ca-/, '');
      res.send(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`);
      return;
    }
    res.send('# AdSense publisher ID not configured yet in Admin Panel.\n');
  });

  // 3-Tier Hybrid Search Endpoint (Tier 1: Local Egypt DB -> Tier 2: OpenFDA & RxNorm -> Tier 3: AI Advisor Fallback)
  app.get('/api/hybrid-search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const dosageForm = typeof req.query.dosageForm === 'string' ? req.query.dosageForm : '';
      const manufacturer = typeof req.query.manufacturer === 'string' ? req.query.manufacturer : '';
      const barcode = typeof req.query.barcode === 'string' ? req.query.barcode.trim() : '';
      const forceGlobal = req.query.forceGlobal === '1';

      if (q || barcode) {
        incrementSearchCount();
      }

      const localDrugs = searchDrugs({ q, dosageForm, manufacturer, barcode });

      if (!q && !barcode) {
        res.json({
          query: q,
          barcode,
          tierUsed: 'local_egypt',
          localDrugs,
          globalDrugs: [],
          aiFallbackDrug: null,
          notices: [],
        });
        return;
      }

      const didYouMeanDrugs =
        localDrugs.length === 0 && q.length >= 2 ? findDidYouMeanDrugs(q, 3) : [];

      if (localDrugs.length > 0 && !forceGlobal) {
        res.json({
          query: q,
          barcode,
          tierUsed: 'local_egypt',
          localDrugs,
          didYouMeanDrugs: [],
          globalDrugs: [],
          aiFallbackDrug: null,
          notices: [],
        });
        return;
      }

      if (localDrugs.length === 0 && didYouMeanDrugs.length > 0 && !forceGlobal) {
        res.json({
          query: q,
          barcode,
          tierUsed: 'local_egypt',
          localDrugs: [],
          didYouMeanDrugs,
          globalDrugs: [],
          aiFallbackDrug: null,
          notices: [],
        });
        return;
      }

      // Tier 2: Free OpenFDA + NIH RxNorm Global APIs
      const globalKey = `global:${q.toLowerCase()}:${barcode}`;
      let globalDrugs = getCachedExternalSearch(globalKey);

      if (!globalDrugs) {
        const [fdaResults, rxResults] = await Promise.all([
          searchOpenFdaDrugs(q, barcode),
          q.length >= 2 ? searchRxNormDrugs(q) : Promise.resolve([]),
        ]);
        const combined = [...fdaResults, ...rxResults].slice(0, 4);
        globalDrugs = combined.length > 0 ? await translateExternalDrugsToArabic(combined) : [];
        if (globalDrugs.length > 0) {
          setCachedExternalSearch(globalKey, 'global_api', globalDrugs);
        }
      }

      if (globalDrugs.length > 0) {
        res.json({
          query: q,
          barcode,
          tierUsed: 'global_api',
          localDrugs,
          didYouMeanDrugs,
          globalDrugs,
          aiFallbackDrug: null,
          notices: [
            'تم جلب هذه النتائج من قواعد OpenFDA و NIH RxNorm العالمية المجانية وترجمتها تلقائياً. الأسعار المحلية غير مدرجة في القواعد العالمية — يرجى مطابقة السعر مع العبوة في الصيدلية.',
          ],
        });
        return;
      }

      // Tier 3: Embedded AI Drug Information Fallback
      const aiKey = `ai:${q.toLowerCase()}:${barcode}`;
      let aiCached = getCachedExternalSearch(aiKey);
      let aiFallbackDrug: HybridDrugRecord | null = aiCached?.[0] || null;

      if (!aiCached) {
        aiFallbackDrug = await lookupDrugViaAiFallback(q, barcode);
        if (aiFallbackDrug) {
          setCachedExternalSearch(aiKey, 'ai_fallback', [aiFallbackDrug]);
        }
      }

      res.json({
        query: q,
        barcode,
        tierUsed: aiFallbackDrug ? 'ai_fallback' : 'local_egypt',
        localDrugs,
        didYouMeanDrugs,
        globalDrugs: [],
        aiFallbackDrug,
        notices: aiFallbackDrug
          ? [
              'لم يتم العثور على الدواء في القاعدة المحلية أو القواعد العالمية، وتم جلب بياناته عبر المستشار الذكي. يرجى مطابقة السعر المطبوع على العبوة واستشارة الصيدلي.',
            ]
          : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إتمام البحث الهجين.';
      res.status(500).json({ error: message });
    }
  });

  // Public Drug API
  app.get('/api/drugs', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const dosageForm = typeof req.query.dosageForm === 'string' ? req.query.dosageForm : '';
    const manufacturer = typeof req.query.manufacturer === 'string' ? req.query.manufacturer : '';
    const barcode = typeof req.query.barcode === 'string' ? req.query.barcode : '';

    if (q.trim() || barcode.trim()) {
      incrementSearchCount();
    }

    const drugs = searchDrugs({ q, dosageForm, manufacturer, barcode });
    const facets = getFilterFacets();
    const syncInfo = {
      totalCount: getDrugsCount(),
      lastSyncedAt: getGitHubSyncSettings().last_synced_at,
    };
    res.json({ drugs, facets, syncInfo });
  });

  app.get('/api/drugs/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'معرّف الدواء غير صحيح.' });
      return;
    }
    const drug = getDrugWithAlternatives(id);
    if (!drug) {
      res.status(404).json({ error: 'الدواء غير موجود في قاعدة البيانات.' });
      return;
    }
    res.json(drug);
  });

  // Public Monetization Config (no secrets, only public AdSense client ID/slot IDs)
  app.get('/api/monetization/public', (_req, res) => {
    const settings = getMonetizationSettings();
    res.json({
      ads_enabled: settings.ads_enabled,
      adsense_client_id: settings.adsense_client_id,
      adsense_slot_home: settings.adsense_slot_home,
      adsense_slot_detail: settings.adsense_slot_detail,
    });
  });

  // AI Camera / Image OCR & Package Recognition (with OpenFDA/RxNorm/AI Fallback)
  app.post('/api/ai/scan-package', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as { imageBase64?: string; mimeType?: string };
      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'يرجى إرسال صورة صالحة لعبوة الدواء.' });
        return;
      }

      incrementScanCount();
      const ocrResult = await analyzeDrugImageWithGemini(imageBase64, typeof mimeType === 'string' ? mimeType : 'image/jpeg');

      const keywordPool = [
        ocrResult.detectedTradeName,
        ocrResult.detectedActiveIngredient,
        ...ocrResult.searchKeywords,
      ].filter((k) => typeof k === 'string' && k.trim().length >= 2);

      const matchedDrugs = matchDrugsByKeywordsOrBarcode(keywordPool, ocrResult.detectedBarcode);
      let globalDrugs: HybridDrugRecord[] = [];
      let aiFallbackDrug: HybridDrugRecord | null = null;

      if (matchedDrugs.length === 0) {
        const lookupName = ocrResult.detectedTradeName || ocrResult.detectedActiveIngredient || keywordPool[0] || '';
        const [fda, rx] = await Promise.all([
          searchOpenFdaDrugs(lookupName, ocrResult.detectedBarcode),
          lookupName ? searchRxNormDrugs(lookupName) : Promise.resolve([]),
        ]);
        const combined = [...fda, ...rx].slice(0, 4);
        if (combined.length > 0) {
          globalDrugs = await translateExternalDrugsToArabic(combined);
        } else if (lookupName) {
          aiFallbackDrug = await lookupDrugViaAiFallback(lookupName, ocrResult.detectedBarcode);
        }
      }

      res.json({ ocrResult, matchedDrugs, globalDrugs, aiFallbackDrug });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل الصورة.';
      res.status(500).json({ error: message });
    }
  });

  // AI Pharmaceutical Advisor (Non-diagnostic, Non-prescribing)
  app.post('/api/ai/advisor', async (req, res) => {
    try {
      const { question, history, drugId } = req.body as {
        question?: string;
        history?: { role: 'user' | 'assistant'; content: string }[];
        drugId?: number;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'يرجى كتابة سؤالك الدوائي أولاً.' });
        return;
      }

      const safeQuestion = question.trim().slice(0, 1500);
      const safeHistory = Array.isArray(history)
        ? history
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
            .slice(-6)
        : [];

      const contextMap = new Map<number, ReturnType<typeof searchDrugs>[number]>();
      if (drugId && Number.isInteger(Number(drugId))) {
        const focused = getDrugWithAlternatives(Number(drugId));
        if (focused) contextMap.set(focused.id, focused);
      }

      const keywords = safeQuestion
        .replace(/[؟?.,!،]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3);

      const matched = matchDrugsByKeywordsOrBarcode(keywords);
      for (const m of matched.slice(0, 5)) {
        contextMap.set(m.id, m);
      }

      const contextDrugs = Array.from(contextMap.values());
      const answer = await askDrugAdvisor({
        question: safeQuestion,
        history: safeHistory,
        contextDrugs,
      });

      res.json({
        answer,
        referencedDrugs: contextDrugs.map((d) => ({
          id: d.id,
          trade_name_ar: d.trade_name_ar,
          trade_name_en: d.trade_name_en,
          active_ingredient: d.active_ingredient,
          strength: d.strength,
          price_egp: d.price_egp,
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ في المستشار الذكي.';
      res.status(500).json({ error: message });
    }
  });

  // AI Prescription Reader (Extracts handwritten/printed medications & matches local EGP prices + alternatives)
  app.post('/api/ai/read-prescription', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as { imageBase64?: string; mimeType?: string };
      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'يرجى إرفاق صورة واضحة للروشتة الطبية.' });
        return;
      }

      incrementScanCount();
      const analysis = await analyzePrescriptionWithGemini(
        imageBase64,
        typeof mimeType === 'string' ? mimeType : 'image/jpeg'
      );

      const medications: PrescriptionMatchedItem[] = [];
      for (const item of analysis.medications) {
        const keywords = [item.normalizedNameEn, item.normalizedNameAr, item.rawName].filter(
          (k) => typeof k === 'string' && k.trim().length >= 2
        );
        const localMatches = matchDrugsByKeywordsOrBarcode(keywords).slice(0, 4);
        let fallbackInfo: HybridDrugRecord | null = null;
        if (localMatches.length === 0 && (item.normalizedNameEn || item.normalizedNameAr)) {
          const lookupName = item.normalizedNameEn || item.normalizedNameAr;
          const aiKey = `ai:${lookupName.toLowerCase()}:`;
          const cached = getCachedExternalSearch(aiKey);
          fallbackInfo = cached?.[0] || null;
          if (!cached && medications.length < 4) {
            fallbackInfo = await lookupDrugViaAiFallback(lookupName);
            if (fallbackInfo) {
              setCachedExternalSearch(aiKey, 'ai_fallback', [fallbackInfo]);
            }
          }
        }
        medications.push({
          extracted: item,
          localMatches,
          fallbackInfo,
        });
      }

      res.json({
        extractedText: analysis.extractedText,
        doctorNotes: analysis.doctorNotes,
        confidenceNote: analysis.confidenceNote,
        medications,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل الروشتة الطبية.';
      res.status(500).json({ error: message });
    }
  });

  // AI + Local DB Drug-Drug Interaction Checker
  app.post('/api/ai/check-interaction', async (req, res) => {
    try {
      const { drugA, drugB } = req.body as { drugA?: string; drugB?: string };
      const cleanA = typeof drugA === 'string' ? drugA.trim().slice(0, 180) : '';
      const cleanB = typeof drugB === 'string' ? drugB.trim().slice(0, 180) : '';

      if (!cleanA || !cleanB) {
        res.status(400).json({ error: 'يرجى إدخال اسم الدواء الأول والدواء الثاني للفحص.' });
        return;
      }

      const matchesA = matchDrugsByKeywordsOrBarcode([cleanA]).slice(0, 2);
      const matchesB = matchDrugsByKeywordsOrBarcode([cleanB]).slice(0, 2);

      const contextLines: string[] = [];
      for (const d of [...matchesA, ...matchesB]) {
        contextLines.push(
          `- ${d.trade_name_ar} (${d.trade_name_en}) | المادة الفعالة: ${d.active_ingredient} | تداخلات مسجلة: ${
            d.drug_interactions || 'غير مسجل تفصيلاً'
          }`
        );
      }

      const result = await checkDrugInteractionWithGemini(cleanA, cleanB, contextLines.join('\n'));
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر فحص التداخل الدوائي حالياً.';
      res.status(500).json({ error: message });
    }
  });

  // Admin Authentication Routes
  app.get('/api/admin/auth-status', (_req, res) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminRow = db.prepare('SELECT username FROM admin_auth WHERE id = 1').get() as
      | { username: string }
      | undefined;

    res.json({
      claimed: Boolean(adminRow),
      envConfigured,
      username: adminRow?.username,
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      res.status(403).json({ error: 'الإدارة مهيأة عبر متغير البيئة ADMIN_PASSCODE؛ يرجى تسجيل الدخول مباشرة.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM admin_auth WHERE id = 1').get();
    if (existing) {
      res.status(409).json({ error: 'تم إعداد حساب الإدارة مسبقاً.' });
      return;
    }

    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUser = typeof username === 'string' ? username.trim() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (cleanUser.length < 3 || cleanPass.length < 8) {
      res.status(400).json({ error: 'اسم المستخدم (3 أحرف على الأقل) وكلمة المرور (8 أحرف على الأقل) مطلوبة.' });
      return;
    }

    const hash = hashPassword(cleanPass);
    const now = new Date().toISOString();
    db.prepare('INSERT INTO admin_auth (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)').run(
      cleanUser,
      hash,
      now
    );

    const token = signAdminToken(cleanUser);
    res.status(201).json({ token, username: cleanUser });
  });

  app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanPass = typeof password === 'string' ? password : '';
    const cleanUser = typeof username === 'string' ? username.trim() : 'admin';

    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      if (!safeTimingCompare(cleanPass, envPasscode)) {
        res.status(401).json({ error: 'رمز الإدارة غير صحيح.' });
        return;
      }
      const token = signAdminToken(cleanUser || 'admin');
      res.json({ token, username: cleanUser || 'admin' });
      return;
    }

    const adminRow = db.prepare('SELECT username, password_hash FROM admin_auth WHERE id = 1').get() as
      | { username: string; password_hash: string }
      | undefined;

    if (!adminRow) {
      res.status(400).json({ error: 'لم يتم إنشاء حساب الإدارة بعد.' });
      return;
    }

    if (cleanUser !== adminRow.username || !verifyPassword(cleanPass, adminRow.password_hash)) {
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      return;
    }

    const token = signAdminToken(adminRow.username);
    res.json({ token, username: adminRow.username });
  });

  app.get('/api/admin/verify', requireAdmin, (_req, res) => {
    res.json({ valid: true });
  });

  // Protected Admin CRUD & Upload Routes
  app.get('/api/admin/stats', requireAdmin, (_req, res) => {
    res.json(getAdminStats());
  });

  app.post('/api/admin/drugs', requireAdmin, (req, res) => {
    const validation = validateDrugPayload(req.body);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const created = createDrug(validation.data);
    writeLocalJsonMirror();
    res.status(201).json(created);
  });

  app.put('/api/admin/drugs/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'معرّف الدواء غير صحيح.' });
      return;
    }
    const validation = validateDrugPayload(req.body);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const updated = updateDrug(id, validation.data);
    if (!updated) {
      res.status(404).json({ error: 'الدواء غير موجود.' });
      return;
    }
    writeLocalJsonMirror();
    res.json(updated);
  });

  app.patch('/api/admin/drugs/:id/image', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'معرّف الدواء غير صحيح.' });
      return;
    }
    const rawUrl = typeof req.body?.image_url === 'string' ? req.body.image_url.trim().slice(0, 500) : '';
    const isSafeImageUrl =
      rawUrl === '' ||
      rawUrl.startsWith('/uploads/') ||
      rawUrl.startsWith('/src/assets/') ||
      rawUrl.startsWith('https://') ||
      rawUrl.startsWith('http://');
    if (!isSafeImageUrl) {
      res.status(400).json({ error: 'رابط الصورة غير صالح. استخدم رابط http/https أو ارفع صورة من جهازك.' });
      return;
    }
    const updated = updateDrugImage(id, rawUrl);
    if (!updated) {
      res.status(404).json({ error: 'الدواء غير موجود.' });
      return;
    }
    writeLocalJsonMirror();
    res.json(updated);
  });

  app.delete('/api/admin/drugs/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'معرّف الدواء غير صحيح.' });
      return;
    }
    const deleted = deleteDrug(id);
    if (!deleted) {
      res.status(404).json({ error: 'الدواء غير موجود.' });
      return;
    }
    writeLocalJsonMirror();
    res.json({ ok: true });
  });

  // Export local Egyptian JSON catalog (GitHub-ready)
  app.get('/api/admin/export-json', requireAdmin, (_req, res) => {
    const drugs = exportEgyptDrugsJson();
    res.setHeader('Content-Disposition', 'attachment; filename="egypt_drugs.json"');
    res.json(drugs);
  });

  // Export full project source code as a single ZIP file (allowlisted, excludes secrets & DB)
  app.get('/api/admin/export-source-zip', requireAdmin, (_req, res) => {
    try {
      const entries = collectProjectSourceEntries(process.cwd(), 'egyptian-drug-index');
      const zipBuffer = buildZipBuffer(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="egyptian-drug-index-source.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر ضغط ملفات الكود المصدري.' });
    }
  });

  // Bulk Import CSV / JSON
  app.post('/api/admin/import', requireAdmin, (req, res) => {
    try {
      const { format, content } = req.body as { format?: 'json' | 'csv'; content?: string };
      if (!content || typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'يرجى لصق بيانات CSV أو JSON أو رفع ملف صالح.' });
        return;
      }

      const trimmed = content.replace(/^\uFEFF/, '').trim();
      let rows: Array<Record<string, unknown>> = [];

      if (format === 'json' || trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        rows = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.drugs)
          ? parsed.drugs
          : Array.isArray(parsed.items)
          ? parsed.items
          : [parsed];
      } else {
        const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
          res.status(400).json({ error: 'ملف CSV يجب أن يحتوي على صف العناوين وصف بيانات واحد على الأقل.' });
          return;
        }
        const parseCsvLine = (line: string): string[] => {
          const out: string[] = [];
          let cur = '';
          let inQuotes = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
              if (inQuotes && line[i + 1] === '"') {
                cur += '"';
                i++;
              } else {
                inQuotes = !inQuotes;
              }
            } else if (ch === ',' && !inQuotes) {
              out.push(cur.trim());
              cur = '';
            } else {
              cur += ch;
            }
          }
          out.push(cur.trim());
          return out;
        };

        const rawHeaders = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
        const headerAlias: Record<string, string> = {
          trade_name_ar: 'trade_name_ar',
          'الاسم التجاري': 'trade_name_ar',
          'الاسم العربي': 'trade_name_ar',
          name_ar: 'name_ar',
          trade_name_en: 'trade_name_en',
          name_en: 'name_en',
          name: 'name_en',
          'الاسم الإنجليزي': 'trade_name_en',
          scientific_name: 'scientific_name',
          'الاسم العلمي': 'scientific_name',
          active_ingredient: 'active_ingredient',
          'المادة الفعالة': 'active_ingredient',
          strength: 'strength',
          'التركيز': 'strength',
          dosage_form: 'dosage_form',
          form: 'dosage_form',
          'الشكل الدوائي': 'dosage_form',
          pack_size: 'pack_size',
          'العبوة': 'pack_size',
          manufacturer: 'manufacturer',
          company: 'manufacturer',
          'الشركة': 'manufacturer',
          therapeutic_class: 'therapeutic_class',
          category: 'category',
          'التصنيف': 'category',
          'التصنيف العلاجي': 'category',
          alternatives: 'alternatives',
          'البدائل': 'alternatives',
          indications: 'indications',
          'دواعي الاستعمال': 'indications',
          dosage_administration: 'dosage_administration',
          'الجرعة': 'dosage_administration',
          warnings: 'warnings',
          'التحذيرات': 'warnings',
          contraindications: 'contraindications',
          'موانع الاستعمال': 'contraindications',
          side_effects: 'side_effects',
          'الآثار الجانبية': 'side_effects',
          drug_interactions: 'drug_interactions',
          'التداخلات الدوائية': 'drug_interactions',
          price_egp: 'price_egp',
          price: 'price_egp',
          'السعر': 'price_egp',
          price_updated_at: 'price_updated_at',
          price_source: 'price_source',
          barcode: 'barcode',
          'الباركود': 'barcode',
        };

        for (let rIdx = 1; rIdx < lines.length; rIdx++) {
          const vals = parseCsvLine(lines[rIdx]);
          const rowObj: Record<string, unknown> = {};
          rawHeaders.forEach((h, colIdx) => {
            const mapped = headerAlias[h];
            if (mapped && vals[colIdx] !== undefined) {
              rowObj[mapped] = vals[colIdx];
            }
          });
          rows.push(rowObj);
        }
      }

      if (rows.length > 2000) {
        res.status(400).json({ error: 'الحد الأقصى للدفعة الواحدة هو 2000 دواء.' });
        return;
      }

      const result = upsertDrugsBatch(rows);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'صيغة البيانات غير صالحة للاستيراد.' });
    }
  });

  // GitHub JSON Sync Settings & Runner (SSRF-Hardened)
  app.get('/api/admin/github-sync', requireAdmin, (_req, res) => {
    res.json(getGitHubSyncSettings());
  });

  app.put('/api/admin/github-sync', requireAdmin, (req, res) => {
    const url = typeof req.body?.github_json_url === 'string' ? req.body.github_json_url.trim() : '';
    const updated = saveGitHubSyncSettings(url);
    res.json(updated);
  });

  app.post('/api/admin/github-sync/run', requireAdmin, async (req, res) => {
    try {
      const requestedUrl =
        typeof req.body?.github_json_url === 'string' && req.body.github_json_url.trim()
          ? req.body.github_json_url.trim()
          : getGitHubSyncSettings().github_json_url;

      if (!requestedUrl) {
        res.status(400).json({ error: 'يرجى إدخال رابط ملف JSON على GitHub أولاً.' });
        return;
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(requestedUrl);
      } catch {
        res.status(400).json({ error: 'الرابط المدخل غير صالح.' });
        return;
      }

      if (parsedUrl.protocol !== 'https:') {
        res.status(400).json({ error: 'يجب أن يستخدم رابط GitHub بروتوكول HTTPS فقط.' });
        return;
      }

      if (parsedUrl.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(parsedUrl.pathname)) {
        const rawPath = parsedUrl.pathname.replace('/blob/', '/');
        parsedUrl = new URL(`https://raw.githubusercontent.com${rawPath}`);
      }

      const allowedHosts = new Set(['raw.githubusercontent.com', 'gist.githubusercontent.com', 'cdn.jsdelivr.net']);
      if (!allowedHosts.has(parsedUrl.hostname.toLowerCase())) {
        res.status(400).json({
          error: 'لأسباب أمنية، يُسمح بالمزامنة فقط من روابط raw.githubusercontent.com أو gist.githubusercontent.com أو cdn.jsdelivr.net.',
        });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const response = await fetch(parsedUrl.toString(), { signal: controller.signal });
      clearTimeout(timer);

      if (!response.ok) {
        res.status(502).json({ error: `تعذر جلب الملف من GitHub (الحالة: ${response.status}).` });
        return;
      }

      const jsonBody = await response.json();
      const rows = Array.isArray(jsonBody)
        ? jsonBody
        : Array.isArray(jsonBody?.drugs)
        ? jsonBody.drugs
        : Array.isArray(jsonBody?.items)
        ? jsonBody.items
        : null;
      if (!rows) {
        res.status(400).json({ error: 'يجب أن يحتوي ملف GitHub على مصفوفة JSON من الأدوية.' });
        return;
      }

      const result = upsertDrugsBatch(rows.slice(0, 2000));
      const syncState = saveGitHubSyncSettings(
        parsedUrl.toString(),
        new Date().toISOString(),
        result.inserted + result.updated
      );
      res.json({ result, syncState });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'فشلت مزامنة GitHub JSON.' });
    }
  });

  app.post('/api/admin/upload', requireAdmin, (req, res) => {
    uploadMiddleware.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'فشل رفع الملف.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'لم يتم إرفاق أي ملف.' });
        return;
      }
      const resolvedPath = path.resolve(UPLOADS_DIR, req.file.filename);
      if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'مسار الملف غير صالح.' });
        return;
      }
      res.status(201).json({
        url: `/uploads/${req.file.filename}`,
        mimeType: req.file.mimetype,
        size: req.file.size,
      });
    });
  });

  app.get('/api/admin/monetization', requireAdmin, (_req, res) => {
    res.json(getMonetizationSettings());
  });

  app.put('/api/admin/monetization', requireAdmin, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const updated = updateMonetizationSettings({
      ads_enabled: Boolean(body.ads_enabled),
      adsense_client_id: typeof body.adsense_client_id === 'string' ? body.adsense_client_id.slice(0, 64) : '',
      adsense_slot_home: typeof body.adsense_slot_home === 'string' ? body.adsense_slot_home.slice(0, 64) : '',
      adsense_slot_detail: typeof body.adsense_slot_detail === 'string' ? body.adsense_slot_detail.slice(0, 64) : '',
      admob_app_id: typeof body.admob_app_id === 'string' ? body.admob_app_id.slice(0, 80) : '',
      admob_banner_unit_id: typeof body.admob_banner_unit_id === 'string' ? body.admob_banner_unit_id.slice(0, 80) : '',
    });
    res.json(updated);
  });

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Egyptian Drug Index server running on http://0.0.0.0:${PORT}`);
    void runGitHubAutoSyncIfNeeded();
    setInterval(() => {
      void runGitHubAutoSyncIfNeeded();
    }, 1000 * 60 * 60 * 6);
  });
}

startServer();
