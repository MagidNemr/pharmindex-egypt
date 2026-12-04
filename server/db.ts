import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  AdminStats,
  BulkImportResult,
  Drug,
  DrugFormPayload,
  DrugWithAlternatives,
  GitHubSyncSettings,
  HybridDrugRecord,
  MonetizationSettings,
} from '../src/types.ts';
import { VERIFIED_STARTER_DRUGS } from './seedData.ts';
import { drugMatchesNormalizedTokens, findClosestFuzzyDrugs } from './fuzzySearch.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const EGYPT_JSON_PATH = path.resolve(DATA_DIR, 'egypt_drugs.json');
export const DEFAULT_GITHUB_JSON_URL =
  'https://raw.githubusercontent.com/MagidNemr/egypt-drugs-db/refs/heads/main/egypt_drugs.json';

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'egyptian_drug_index.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS drugs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    trade_name_ar TEXT NOT NULL,
    trade_name_en TEXT NOT NULL,
    scientific_name TEXT NOT NULL,
    active_ingredient TEXT NOT NULL,
    strength TEXT NOT NULL,
    dosage_form TEXT NOT NULL,
    pack_size TEXT NOT NULL DEFAULT '',
    manufacturer TEXT NOT NULL,
    therapeutic_class TEXT NOT NULL DEFAULT '',
    indications TEXT NOT NULL DEFAULT '',
    dosage_administration TEXT NOT NULL DEFAULT '',
    warnings TEXT NOT NULL DEFAULT '',
    contraindications TEXT NOT NULL DEFAULT '',
    side_effects TEXT NOT NULL DEFAULT '',
    drug_interactions TEXT NOT NULL DEFAULT '',
    price_egp REAL,
    price_updated_at TEXT NOT NULL DEFAULT '',
    price_source TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    leaflet_pdf_url TEXT NOT NULL DEFAULT '',
    alternatives_json TEXT NOT NULL DEFAULT '[]',
    is_verified INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_drugs_trade_en ON drugs(trade_name_en);
  CREATE INDEX IF NOT EXISTS idx_drugs_trade_ar ON drugs(trade_name_ar);
  CREATE INDEX IF NOT EXISTS idx_drugs_active ON drugs(active_ingredient);
  CREATE INDEX IF NOT EXISTS idx_drugs_barcode ON drugs(barcode);

  CREATE TABLE IF NOT EXISTS admin_auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS monetization_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    ads_enabled INTEGER NOT NULL DEFAULT 0,
    adsense_client_id TEXT NOT NULL DEFAULT '',
    adsense_slot_home TEXT NOT NULL DEFAULT '',
    adsense_slot_detail TEXT NOT NULL DEFAULT '',
    admob_app_id TEXT NOT NULL DEFAULT '',
    admob_banner_unit_id TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_metrics (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    total_searches INTEGER NOT NULL DEFAULT 0,
    total_scans INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS external_drug_cache (
    cache_key TEXT PRIMARY KEY,
    tier TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS github_sync_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    github_json_url TEXT NOT NULL DEFAULT '',
    last_synced_at TEXT NOT NULL DEFAULT '',
    last_sync_count INTEGER NOT NULL DEFAULT 0
  );
`);

function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return base || `drug-${crypto.randomBytes(4).toString('hex')}`;
}

export function normalizeAlternatives(input: unknown): string[] {
  let rawList: string[] = [];
  if (Array.isArray(input)) {
    rawList = input.map((v) => (typeof v === 'string' ? v : String(v ?? '')));
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          rawList = parsed.map((v) => String(v ?? ''));
        }
      } catch {
        rawList = trimmed.split(/[|;،,]/);
      }
    } else if (trimmed) {
      rawList = trimmed.split(/[|;،,]/);
    }
  }
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of rawList) {
    const t = item.trim().slice(0, 160);
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      clean.push(t);
    }
    if (clean.length >= 30) break;
  }
  return clean;
}

function mapRowToDrug(row: Record<string, unknown>): Drug {
  const { alternatives_json, ...rest } = row;
  let alternatives: string[] = [];
  if (typeof alternatives_json === 'string' && alternatives_json.trim()) {
    try {
      const parsed = JSON.parse(alternatives_json);
      if (Array.isArray(parsed)) {
        alternatives = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {
      alternatives = [];
    }
  }
  return {
    ...(rest as unknown as Omit<Drug, 'alternatives'>),
    alternatives,
  };
}

function mapRowsToDrugs(rows: unknown[]): Drug[] {
  return (rows as Record<string, unknown>[]).map(mapRowToDrug);
}

export function initDatabase() {
  const now = new Date().toISOString();

  // Safe migration for existing databases created prior to alternatives_json
  const cols = db.prepare('PRAGMA table_info(drugs)').all() as unknown as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'alternatives_json')) {
    db.exec("ALTER TABLE drugs ADD COLUMN alternatives_json TEXT NOT NULL DEFAULT '[]'");
  }

  const metricsRow = db.prepare('SELECT id FROM usage_metrics WHERE id = 1').get();
  if (!metricsRow) {
    db.prepare('INSERT INTO usage_metrics (id, total_searches, total_scans) VALUES (1, 0, 0)').run();
  }

  const monetizationRow = db.prepare('SELECT id FROM monetization_settings WHERE id = 1').get();
  if (!monetizationRow) {
    db.prepare(
      `INSERT INTO monetization_settings (id, ads_enabled, adsense_client_id, adsense_slot_home, adsense_slot_detail, admob_app_id, admob_banner_unit_id, updated_at)
       VALUES (1, 0, '', '', '', '', '', ?)`
    ).run(now);
  }

  const syncRow = db.prepare('SELECT id, github_json_url FROM github_sync_settings WHERE id = 1').get() as
    | { id: number; github_json_url: string }
    | undefined;
  if (!syncRow) {
    db.prepare(
      `INSERT INTO github_sync_settings (id, github_json_url, last_synced_at, last_sync_count)
       VALUES (1, ?, '', 0)`
    ).run(DEFAULT_GITHUB_JSON_URL);
  } else if (!syncRow.github_json_url || !syncRow.github_json_url.trim()) {
    db.prepare('UPDATE github_sync_settings SET github_json_url = ? WHERE id = 1').run(DEFAULT_GITHUB_JSON_URL);
  }

  const countRow = db.prepare('SELECT COUNT(*) as count FROM drugs').get() as { count: number };
  if (countRow.count === 0) {
    const insertStmt = db.prepare(`
      INSERT INTO drugs (
        slug, trade_name_ar, trade_name_en, scientific_name, active_ingredient,
        strength, dosage_form, pack_size, manufacturer, therapeutic_class,
        indications, dosage_administration, warnings, contraindications,
        side_effects, drug_interactions, price_egp, price_updated_at,
        price_source, barcode, image_url, leaflet_pdf_url, is_verified,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of VERIFIED_STARTER_DRUGS) {
      const slug = slugify(item.trade_name_en);
      insertStmt.run(
        slug,
        item.trade_name_ar,
        item.trade_name_en,
        item.scientific_name,
        item.active_ingredient,
        item.strength,
        item.dosage_form,
        item.pack_size,
        item.manufacturer,
        item.therapeutic_class,
        item.indications,
        item.dosage_administration,
        item.warnings,
        item.contraindications,
        item.side_effects,
        item.drug_interactions,
        item.price_egp,
        item.price_updated_at,
        item.price_source,
        item.barcode,
        item.image_url,
        item.leaflet_pdf_url,
        item.is_verified,
        now,
        now
      );
    }
  }
}

initDatabase();

export function incrementSearchCount() {
  db.prepare('UPDATE usage_metrics SET total_searches = total_searches + 1 WHERE id = 1').run();
}

export function incrementScanCount() {
  db.prepare('UPDATE usage_metrics SET total_scans = total_scans + 1 WHERE id = 1').run();
}

export function searchDrugs(params: {
  q?: string;
  dosageForm?: string;
  manufacturer?: string;
  barcode?: string;
  limit?: number;
}): Drug[] {
  const { q = '', dosageForm = '', manufacturer = '', barcode = '', limit = 250 } = params;
  const conditions: string[] = [];
  const args: Array<string | number> = [];

  if (barcode.trim()) {
    conditions.push('barcode = ?');
    args.push(barcode.trim());
  }

  if (dosageForm.trim() && dosageForm !== 'all') {
    conditions.push('dosage_form = ?');
    args.push(dosageForm.trim());
  }

  if (manufacturer.trim() && manufacturer !== 'all') {
    conditions.push('manufacturer = ?');
    args.push(manufacturer.trim());
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.min(Math.max(1, Number(limit) || 250), 500);
  const trimmedQ = q.trim();

  if (!trimmedQ) {
    args.push(safeLimit);
    const sql = `SELECT * FROM drugs ${whereClause} ORDER BY is_verified DESC, trade_name_ar ASC LIMIT ?`;
    return mapRowsToDrugs(db.prepare(sql).all(...args));
  }

  const sqlAllCandidates = `SELECT * FROM drugs ${whereClause} ORDER BY is_verified DESC, trade_name_ar ASC`;
  const allCandidates = mapRowsToDrugs(db.prepare(sqlAllCandidates).all(...args));
  return allCandidates.filter((drug) => drugMatchesNormalizedTokens(drug, trimmedQ)).slice(0, safeLimit);
}

export function findDidYouMeanDrugs(q: string, limit = 3): Drug[] {
  const trimmedQ = q.trim();
  if (trimmedQ.length < 2) return [];
  const all = mapRowsToDrugs(db.prepare('SELECT * FROM drugs ORDER BY is_verified DESC, id ASC').all());
  return findClosestFuzzyDrugs(all, trimmedQ, limit);
}

export function getDrugsCount(): number {
  const row = db.prepare('SELECT COUNT(*) as count FROM drugs').get() as { count: number } | undefined;
  return row?.count || 0;
}

export function matchDrugsByKeywordsOrBarcode(keywords: string[], barcode?: string): Drug[] {
  const resultMap = new Map<number, Drug>();

  if (barcode && barcode.trim()) {
    const byBarcode = mapRowsToDrugs(
      db.prepare('SELECT * FROM drugs WHERE barcode = ? LIMIT 10').all(barcode.trim())
    );
    for (const d of byBarcode) resultMap.set(d.id, d);
  }

  for (const kw of keywords.slice(0, 8)) {
    const cleaned = kw.trim();
    if (cleaned.length < 2) continue;
    const pat = `%${cleaned}%`;
    const rows = mapRowsToDrugs(
      db
        .prepare(
          `SELECT * FROM drugs WHERE trade_name_ar LIKE ? OR trade_name_en LIKE ? OR scientific_name LIKE ? OR active_ingredient LIKE ? OR manufacturer LIKE ? OR therapeutic_class LIKE ? LIMIT 15`
        )
        .all(pat, pat, pat, pat, pat, pat)
    );
    for (const r of rows) {
      resultMap.set(r.id, r);
    }
  }

  return Array.from(resultMap.values());
}

export function getDrugWithAlternatives(id: number): DrugWithAlternatives | null {
  const rawDrug = db.prepare('SELECT * FROM drugs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!rawDrug) return null;
  const drug = mapRowToDrug(rawDrug);

  const exactAlternatives = mapRowsToDrugs(
    db
      .prepare('SELECT * FROM drugs WHERE id != ? AND LOWER(scientific_name) = LOWER(?) ORDER BY price_egp ASC')
      .all(drug.id, drug.scientific_name)
  );

  const exactIds = new Set(exactAlternatives.map((d) => d.id));
  exactIds.add(drug.id);

  const sameClass = drug.therapeutic_class
    ? mapRowsToDrugs(
        db
          .prepare('SELECT * FROM drugs WHERE id != ? AND therapeutic_class = ? ORDER BY price_egp ASC')
          .all(drug.id, drug.therapeutic_class)
      )
    : [];

  const therapeuticAlternatives = sameClass.filter((d) => !exactIds.has(d.id));

  return {
    ...drug,
    exactAlternatives,
    therapeuticAlternatives,
  };
}

export function getFilterFacets(): { dosageForms: string[]; manufacturers: string[] } {
  const forms = db
    .prepare("SELECT DISTINCT dosage_form FROM drugs WHERE dosage_form != '' ORDER BY dosage_form ASC")
    .all() as unknown as { dosage_form: string }[];
  const mfgs = db
    .prepare("SELECT DISTINCT manufacturer FROM drugs WHERE manufacturer != '' ORDER BY manufacturer ASC")
    .all() as unknown as { manufacturer: string }[];

  return {
    dosageForms: forms.map((f) => f.dosage_form),
    manufacturers: mfgs.map((m) => m.manufacturer),
  };
}

export function createDrug(payload: DrugFormPayload): Drug {
  const now = new Date().toISOString();
  const baseSlug = slugify(payload.trade_name_en || payload.trade_name_ar);
  const uniqueSlug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
  const alternativesJson = JSON.stringify(normalizeAlternatives(payload.alternatives));

  const info = db
    .prepare(
      `INSERT INTO drugs (
        slug, trade_name_ar, trade_name_en, scientific_name, active_ingredient,
        strength, dosage_form, pack_size, manufacturer, therapeutic_class,
        indications, dosage_administration, warnings, contraindications,
        side_effects, drug_interactions, price_egp, price_updated_at,
        price_source, barcode, image_url, leaflet_pdf_url, alternatives_json, is_verified,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      uniqueSlug,
      payload.trade_name_ar,
      payload.trade_name_en,
      payload.scientific_name,
      payload.active_ingredient,
      payload.strength,
      payload.dosage_form,
      payload.pack_size || '',
      payload.manufacturer,
      payload.therapeutic_class || '',
      payload.indications || '',
      payload.dosage_administration || '',
      payload.warnings || '',
      payload.contraindications || '',
      payload.side_effects || '',
      payload.drug_interactions || '',
      payload.price_egp,
      payload.price_updated_at || now.slice(0, 10),
      payload.price_source || '',
      payload.barcode || '',
      payload.image_url || '',
      payload.leaflet_pdf_url || '',
      alternativesJson,
      payload.is_verified ? 1 : 0,
      now,
      now
    );

  const created = db.prepare('SELECT * FROM drugs WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  return mapRowToDrug(created);
}

export function updateDrug(id: number, payload: DrugFormPayload): Drug | null {
  const existing = db.prepare('SELECT id FROM drugs WHERE id = ?').get(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const alternativesJson = JSON.stringify(normalizeAlternatives(payload.alternatives));
  db.prepare(
    `UPDATE drugs SET
      trade_name_ar = ?, trade_name_en = ?, scientific_name = ?, active_ingredient = ?,
      strength = ?, dosage_form = ?, pack_size = ?, manufacturer = ?, therapeutic_class = ?,
      indications = ?, dosage_administration = ?, warnings = ?, contraindications = ?,
      side_effects = ?, drug_interactions = ?, price_egp = ?, price_updated_at = ?,
      price_source = ?, barcode = ?, image_url = ?, leaflet_pdf_url = ?, alternatives_json = ?, is_verified = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    payload.trade_name_ar,
    payload.trade_name_en,
    payload.scientific_name,
    payload.active_ingredient,
    payload.strength,
    payload.dosage_form,
    payload.pack_size || '',
    payload.manufacturer,
    payload.therapeutic_class || '',
    payload.indications || '',
    payload.dosage_administration || '',
    payload.warnings || '',
    payload.contraindications || '',
    payload.side_effects || '',
    payload.drug_interactions || '',
    payload.price_egp,
    payload.price_updated_at || now.slice(0, 10),
    payload.price_source || '',
    payload.barcode || '',
    payload.image_url || '',
    payload.leaflet_pdf_url || '',
    alternativesJson,
    payload.is_verified ? 1 : 0,
    now,
    id
  );

  const updated = db.prepare('SELECT * FROM drugs WHERE id = ?').get(id) as Record<string, unknown>;
  return mapRowToDrug(updated);
}

export function updateDrugImage(id: number, imageUrl: string): Drug | null {
  const existing = db.prepare('SELECT id FROM drugs WHERE id = ?').get(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare('UPDATE drugs SET image_url = ?, updated_at = ? WHERE id = ?').run(imageUrl, now, id);
  const updated = db.prepare('SELECT * FROM drugs WHERE id = ?').get(id) as Record<string, unknown>;
  return mapRowToDrug(updated);
}

export function deleteDrug(id: number): boolean {
  const info = db.prepare('DELETE FROM drugs WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

export function getMonetizationSettings(): MonetizationSettings {
  const row = db.prepare('SELECT * FROM monetization_settings WHERE id = 1').get() as unknown as {
    ads_enabled: number;
    adsense_client_id: string;
    adsense_slot_home: string;
    adsense_slot_detail: string;
    admob_app_id: string;
    admob_banner_unit_id: string;
    updated_at: string;
  };
  return {
    ads_enabled: Boolean(row.ads_enabled),
    adsense_client_id: row.adsense_client_id,
    adsense_slot_home: row.adsense_slot_home,
    adsense_slot_detail: row.adsense_slot_detail,
    admob_app_id: row.admob_app_id,
    admob_banner_unit_id: row.admob_banner_unit_id,
    updated_at: row.updated_at,
  };
}

export function updateMonetizationSettings(settings: Omit<MonetizationSettings, 'updated_at'>): MonetizationSettings {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE monetization_settings SET
      ads_enabled = ?, adsense_client_id = ?, adsense_slot_home = ?,
      adsense_slot_detail = ?, admob_app_id = ?, admob_banner_unit_id = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    settings.ads_enabled ? 1 : 0,
    settings.adsense_client_id.trim(),
    settings.adsense_slot_home.trim(),
    settings.adsense_slot_detail.trim(),
    settings.admob_app_id.trim(),
    settings.admob_banner_unit_id.trim(),
    now
  );
  return getMonetizationSettings();
}

export function getAdminStats(): AdminStats {
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) as totalDrugs,
         SUM(CASE WHEN is_verified = 1 THEN 1 ELSE 0 END) as verifiedCount,
         SUM(CASE WHEN leaflet_pdf_url != '' THEN 1 ELSE 0 END) as withLeafletCount
       FROM drugs`
    )
    .get() as unknown as { totalDrugs: number; verifiedCount: number; withLeafletCount: number };

  const metrics = db.prepare('SELECT total_searches, total_scans FROM usage_metrics WHERE id = 1').get() as unknown as {
    total_searches: number;
    total_scans: number;
  };

  const breakdown = db
    .prepare('SELECT dosage_form, COUNT(*) as count FROM drugs GROUP BY dosage_form ORDER BY count DESC')
    .all() as unknown as { dosage_form: string; count: number }[];

  return {
    totalDrugs: totals.totalDrugs || 0,
    verifiedCount: totals.verifiedCount || 0,
    withLeafletCount: totals.withLeafletCount || 0,
    totalSearches: metrics?.total_searches || 0,
    totalScans: metrics?.total_scans || 0,
    dosageFormBreakdown: breakdown,
  };
}

export function exportEgyptDrugsJson(): Drug[] {
  return mapRowsToDrugs(db.prepare('SELECT * FROM drugs ORDER BY id ASC').all());
}

export function writeLocalJsonMirror() {
  try {
    const allDrugs = exportEgyptDrugsJson();
    fs.writeFileSync(EGYPT_JSON_PATH, JSON.stringify(allDrugs, null, 2), 'utf8');
  } catch {
    // Non-fatal mirror write
  }
}

writeLocalJsonMirror();

export function getCachedExternalSearch(cacheKey: string): HybridDrugRecord[] | null {
  const row = db
    .prepare('SELECT payload_json, created_at FROM external_drug_cache WHERE cache_key = ?')
    .get(cacheKey) as unknown as { payload_json: string; created_at: string } | undefined;
  if (!row) return null;
  const ageMs = Date.now() - new Date(row.created_at).getTime();
  if (ageMs > 1000 * 60 * 60 * 24 * 7) return null;
  try {
    return JSON.parse(row.payload_json) as HybridDrugRecord[];
  } catch {
    return null;
  }
}

export function setCachedExternalSearch(cacheKey: string, tier: string, records: HybridDrugRecord[]) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO external_drug_cache (cache_key, tier, payload_json, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET tier = excluded.tier, payload_json = excluded.payload_json, created_at = excluded.created_at`
  ).run(cacheKey, tier, JSON.stringify(records), now);
}

export function getGitHubSyncSettings(): GitHubSyncSettings {
  const row = db.prepare('SELECT * FROM github_sync_settings WHERE id = 1').get() as unknown as GitHubSyncSettings;
  return {
    github_json_url: row?.github_json_url || DEFAULT_GITHUB_JSON_URL,
    last_synced_at: row?.last_synced_at || '',
    last_sync_count: row?.last_sync_count || 0,
  };
}

export function saveGitHubSyncSettings(url: string, lastSyncedAt?: string, lastCount?: number): GitHubSyncSettings {
  const current = getGitHubSyncSettings();
  db.prepare(
    `UPDATE github_sync_settings SET github_json_url = ?, last_synced_at = ?, last_sync_count = ? WHERE id = 1`
  ).run(
    url.trim(),
    lastSyncedAt !== undefined ? lastSyncedAt : current.last_synced_at,
    lastCount !== undefined ? lastCount : current.last_sync_count
  );
  return getGitHubSyncSettings();
}

export function upsertDrugsBatch(rows: Array<Record<string, unknown>>): BulkImportResult {
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: string[] = [];
  const now = new Date().toISOString();

  const findByEnAndStrength = db.prepare(
    'SELECT id FROM drugs WHERE LOWER(trade_name_en) = LOWER(?) AND LOWER(strength) = LOWER(?) LIMIT 1'
  );
  const findByEnAndForm = db.prepare(
    'SELECT id FROM drugs WHERE LOWER(trade_name_en) = LOWER(?) AND LOWER(dosage_form) = LOWER(?) LIMIT 1'
  );
  const findByArAndForm = db.prepare(
    'SELECT id FROM drugs WHERE LOWER(trade_name_ar) = LOWER(?) AND LOWER(dosage_form) = LOWER(?) LIMIT 1'
  );
  const findByBarcode = db.prepare("SELECT id FROM drugs WHERE barcode = ? AND barcode != '' LIMIT 1");

  const getStr = (row: Record<string, unknown>, keys: string[], maxLen: number): string => {
    for (const k of keys) {
      const val = row[k];
      if (typeof val === 'string' && val.trim()) {
        return val.trim().slice(0, maxLen);
      }
    }
    return '';
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const tradeEn = getStr(r, ['trade_name_en', 'name_en', 'name'], 200);
    const tradeAr = getStr(r, ['trade_name_ar', 'name_ar'], 200) || tradeEn;
    const active = getStr(r, ['active_ingredient', 'scientific_name'], 400);
    const sci = getStr(r, ['scientific_name', 'active_ingredient'], 250) || tradeEn || tradeAr;
    const strength = getStr(r, ['strength'], 120);
    const form = getStr(r, ['dosage_form', 'form'], 120) || 'أقراص';
    const mfg = getStr(r, ['manufacturer', 'company'], 200);
    const category = getStr(r, ['therapeutic_class', 'category'], 200);
    const alternatives = normalizeAlternatives(r.alternatives ?? r['البدائل']);

    if (!tradeEn && !tradeAr) {
      skipped++;
      errors.push(`صف ${i + 1}: اسم الدواء (name_en / name_ar) مفقود.`);
      continue;
    }

    let priceEgp: number | null = null;
    const rawPrice = r.price_egp ?? r.price;
    if (rawPrice !== null && rawPrice !== undefined && String(rawPrice).trim() !== '') {
      const n = Number(rawPrice);
      if (!Number.isNaN(n) && n >= 0 && n <= 1000000) {
        priceEgp = Math.round(n * 100) / 100;
      }
    }

    const cleanBarcode = getStr(r, ['barcode'], 64);
    const imageUrl = getStr(r, ['image_url'], 500);
    const pdfUrl = getStr(r, ['leaflet_pdf_url'], 500);
    const safeUrl = (u: string) =>
      !u || u.startsWith('/uploads/') || u.startsWith('/src/assets/') || u.startsWith('https://') || u.startsWith('http://');

    const payload: DrugFormPayload = {
      trade_name_ar: tradeAr || tradeEn,
      trade_name_en: tradeEn || tradeAr,
      scientific_name: sci,
      active_ingredient: active || sci,
      strength,
      dosage_form: form,
      pack_size: getStr(r, ['pack_size'], 200),
      manufacturer: mfg,
      therapeutic_class: category,
      indications: getStr(r, ['indications'], 4000),
      dosage_administration: getStr(r, ['dosage_administration'], 4000),
      warnings: getStr(r, ['warnings'], 4000),
      contraindications: getStr(r, ['contraindications'], 4000),
      side_effects: getStr(r, ['side_effects'], 4000),
      drug_interactions: getStr(r, ['drug_interactions'], 4000),
      price_egp: priceEgp,
      price_updated_at: getStr(r, ['price_updated_at'], 40) || now.slice(0, 10),
      price_source: getStr(r, ['price_source'], 400) || 'قاعدة الأدوية المصرية المستوردة',
      barcode: cleanBarcode,
      image_url: safeUrl(imageUrl) && imageUrl ? imageUrl : '',
      leaflet_pdf_url: safeUrl(pdfUrl) ? pdfUrl : '',
      alternatives,
      is_verified: r.is_verified === 0 || r.is_verified === false ? 0 : 1,
    };

    const existing =
      (cleanBarcode ? (findByBarcode.get(cleanBarcode) as { id: number } | undefined) : undefined) ||
      (findByEnAndStrength.get(payload.trade_name_en, payload.strength) as { id: number } | undefined) ||
      (findByEnAndForm.get(payload.trade_name_en, payload.dosage_form) as { id: number } | undefined) ||
      (findByArAndForm.get(payload.trade_name_ar, payload.dosage_form) as { id: number } | undefined);

    if (existing) {
      updateDrug(existing.id, payload);
      updated++;
    } else {
      createDrug(payload);
      inserted++;
    }
  }

  writeLocalJsonMirror();
  return { inserted, updated, skipped, errors: errors.slice(0, 20) };
}

