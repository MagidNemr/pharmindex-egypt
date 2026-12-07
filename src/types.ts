export interface Drug {
  id: number;
  slug: string;
  trade_name_ar: string;
  trade_name_en: string;
  scientific_name: string;
  active_ingredient: string;
  strength: string;
  dosage_form: string;
  pack_size: string;
  manufacturer: string;
  therapeutic_class: string;
  indications: string;
  dosage_administration: string;
  warnings: string;
  contraindications: string;
  side_effects: string;
  drug_interactions: string;
  price_egp: number | null;
  price_updated_at: string;
  price_source: string;
  barcode: string;
  image_url: string;
  leaflet_pdf_url: string;
  alternatives: string[];
  is_verified: number;
  created_at: string;
  updated_at: string;
}

export interface DrugWithAlternatives extends Drug {
  exactAlternatives: Drug[];
  therapeuticAlternatives: Drug[];
}

export interface DrugFormPayload {
  trade_name_ar: string;
  trade_name_en: string;
  scientific_name: string;
  active_ingredient: string;
  strength: string;
  dosage_form: string;
  pack_size: string;
  manufacturer: string;
  therapeutic_class: string;
  indications: string;
  dosage_administration: string;
  warnings: string;
  contraindications: string;
  side_effects: string;
  drug_interactions: string;
  price_egp: number | null;
  price_updated_at: string;
  price_source: string;
  barcode: string;
  image_url: string;
  leaflet_pdf_url: string;
  alternatives?: string[];
  is_verified: number;
}

export interface OcrMedicalSummary {
  activeIngredientAndStrength: string;
  indications: string;
  sideEffects: string;
  contraindicationsAndWarnings: string;
  dosageSummary?: string;
  egyptianAlternatives: string[];
}

export interface DrugLeafletData {
  scientific_name?: string;
  active_ingredient?: string;
  strength?: string;
  manufacturer?: string;
  composition?: string;
  pharmacological_properties?: string;
  indications: string;
  dosage_administration: string;
  dosage_adults?: string;
  dosage_children?: string;
  side_effects: string;
  contraindications: string;
  warnings: string;
  drug_interactions?: string;
  storage_conditions?: string;
  cachedAt?: string;
}

export interface OcrScanResult {
  extractedText: string;
  detectedTradeName: string;
  detectedActiveIngredient: string;
  detectedStrength: string;
  detectedDosageForm: string;
  detectedBarcode: string;
  searchKeywords: string[];
  confidenceNote: string;
  medicalSummary?: OcrMedicalSummary;
}

export interface ScanResponse {
  ocrResult: OcrScanResult;
  matchedDrugs: Drug[];
  globalDrugs?: HybridDrugRecord[];
  aiFallbackDrug?: HybridDrugRecord | null;
}

export interface AdvisorMessage {
  role: 'user' | 'assistant';
  content: string;
  referencedDrugs?: Pick<Drug, 'id' | 'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'strength' | 'price_egp'>[];
}

export interface MonetizationSettings {
  ads_enabled: boolean;
  adsense_client_id: string;
  adsense_slot_home: string;
  adsense_slot_detail: string;
  admob_app_id: string;
  admob_banner_unit_id: string;
  updated_at: string;
}

export interface AdminAuthStatus {
  claimed: boolean;
  envConfigured: boolean;
  username?: string;
}

export interface AdminStats {
  totalDrugs: number;
  verifiedCount: number;
  withLeafletCount: number;
  totalSearches: number;
  totalScans: number;
  dosageFormBreakdown: { dosage_form: string; count: number }[];
}

export type HybridResultSource = 'local_egypt' | 'openfda' | 'rxnorm' | 'ai_fallback';

export interface HybridDrugRecord {
  id: string;
  localId?: number;
  source: HybridResultSource;
  sourceLabel: string;
  trade_name_ar: string;
  trade_name_en: string;
  scientific_name: string;
  active_ingredient: string;
  strength: string;
  dosage_form: string;
  pack_size: string;
  manufacturer: string;
  therapeutic_class: string;
  indications: string;
  dosage_administration: string;
  warnings: string;
  contraindications: string;
  side_effects: string;
  drug_interactions: string;
  price_egp: number | null;
  price_updated_at: string;
  price_source: string;
  barcode: string;
  image_url: string;
  leaflet_pdf_url: string;
  alternatives_suggestions?: string[];
  price_notice?: string;
}

export interface HybridSearchResponse {
  query: string;
  barcode: string;
  tierUsed: 'local_egypt' | 'global_api' | 'ai_fallback';
  localDrugs: Drug[];
  didYouMeanDrugs?: Drug[];
  globalDrugs: HybridDrugRecord[];
  aiFallbackDrug: HybridDrugRecord | null;
  notices: string[];
}

export interface BulkImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface GitHubSyncSettings {
  github_json_url: string;
  last_synced_at: string;
  last_sync_count: number;
}

export interface PrescriptionExtractedMed {
  rawName: string;
  normalizedNameEn: string;
  normalizedNameAr: string;
  strengthOrDose: string;
  dosageForm: string;
  frequencyNote: string;
  suggestedAlternatives: string[];
}

export interface PrescriptionMatchedItem {
  extracted: PrescriptionExtractedMed;
  localMatches: Drug[];
  fallbackInfo: HybridDrugRecord | null;
}

export interface PrescriptionScanResponse {
  extractedText: string;
  doctorNotes: string;
  confidenceNote: string;
  medications: PrescriptionMatchedItem[];
}

export interface DrugInteractionResult {
  drugA: string;
  drugB: string;
  drugC?: string;
  drugs?: string[];
  severity: 'none' | 'mild' | 'moderate' | 'severe';
  severityLabelAr: string;
  summaryAr: string;
  mechanismAr: string;
  recommendationsAr: string;
  consultWarning: string;
}

export interface PillReminder {
  drugId: number;
  drugNameAr: string;
  drugNameEn: string;
  intervalHours: number;
  nextDoseAt: number;
  enabled: boolean;
}

export interface LicenseSettings {
  activation_whatsapp: string;
  updated_at: string;
}

export type RadarCategory = 'pharmacy' | 'lab' | 'hospital';

export interface MedicalPlace {
  id: string;
  category: RadarCategory;
  name: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  walkMinutes: number;
  phone: string;
  whatsapp: string;
  address: string;
  openingHours: string;
}

export type LabResultStatus = 'normal' | 'abnormal' | 'unknown';

export interface LabTestRow {
  testName: string;
  resultValue: string;
  unit: string;
  printedReferenceRange: string;
  status: LabResultStatus;
  statusLabelAr: string;
  simpleBodyFunctionAr: string;
}

export interface LabAnalysisResult {
  reportTitleAr: string;
  sampleDate: string;
  tests: LabTestRow[];
  safetyNoticeAr: string;
  confidenceNote: string;
}
