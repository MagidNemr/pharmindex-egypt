import type { Drug, HybridDrugRecord } from '../types.ts';

export function buildWhatsAppDrugShareUrl(
  drug: Pick<
    Drug | HybridDrugRecord,
    'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'dosage_form' | 'price_egp'
  >,
  alternatives?: string[]
): string {
  const lines: string[] = [
    `💊 *${drug.trade_name_ar}* (${drug.trade_name_en})`,
    `🧪 المادة الفعالة: ${drug.active_ingredient || 'غير محدد'}`,
  ];

  if (drug.dosage_form) {
    lines.push(`📦 الشكل الدوائي: ${drug.dosage_form}`);
  }

  lines.push('💰 السعر: راجع السعر الرسمي على العبوة أو في الصيدلية');

  if (alternatives && alternatives.length > 0) {
    lines.push(`🔄 البدائل المتاحة: ${alternatives.slice(0, 6).join('، ')}`);
  }

  lines.push('— تمت المشاركة عبر تطبيق فهرس الدواء المصري (Egyptian Drug Index)');

  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildWhatsAppPharmacyInquiryUrl(drugName: string, strength?: string | null): string {
  const cleanName = (drugName || '').trim() || 'هذا الدواء';
  const cleanStrength = (strength || '').trim();
  const fullDrugLabel =
    cleanStrength && !cleanName.toLowerCase().includes(cleanStrength.toLowerCase())
      ? `${cleanName} ${cleanStrength}`
      : cleanName;

  const message = `السلام عليكم، أرجو إفادتي بتوفر دواء ${fullDrugLabel} وسعره الرسمي الحالي.`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildLeafletShareText(
  drug: {
    trade_name_ar: string;
    trade_name_en: string;
    active_ingredient: string;
    strength?: string;
    dosage_form?: string;
    manufacturer?: string;
    price_egp?: number | null;
  },
  leaflet: {
    composition?: string;
    pharmacological_properties?: string;
    indications?: string;
    dosage_administration?: string;
    dosage_adults?: string;
    dosage_children?: string;
    warnings?: string;
    contraindications?: string;
    side_effects?: string;
    drug_interactions?: string;
    storage_conditions?: string;
  }
): string {
  const sections: string[] = [
    `📖 *النشرة الطبية الداخلية المعتمدة: ${drug.trade_name_ar}* (${drug.trade_name_en})`,
    '💰 السعر: راجع السعر الرسمي على العبوة أو في الصيدلية',
  ];

  const compositionText =
    leaflet.composition ||
    [drug.active_ingredient, drug.strength, drug.dosage_form].filter(Boolean).join(' · ');
  if (compositionText) {
    sections.push(`\n1) *التركيب والمادة الفعالة والتركيز:*\n${compositionText}`);
  }

  const pharmAndIndications = [
    leaflet.pharmacological_properties ? `الخواص الدوائية: ${leaflet.pharmacological_properties}` : '',
    leaflet.indications ? `دواعي الاستعمال: ${leaflet.indications}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  if (pharmAndIndications) {
    sections.push(`\n2) *الخواص الدوائية ودواعي الاستعمال:*\n${pharmAndIndications}`);
  }

  const dosageCombined = [
    leaflet.dosage_adults ? `• البالغين: ${leaflet.dosage_adults}` : '',
    leaflet.dosage_children ? `• الأطفال: ${leaflet.dosage_children}` : '',
    leaflet.dosage_administration ? `• طريقة الاستخدام: ${leaflet.dosage_administration}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  if (dosageCombined) {
    sections.push(`\n3) *الجرعة وطريقة الاستخدام:*\n${dosageCombined}`);
  }

  if (leaflet.warnings) {
    sections.push(`\n4) *التحذيرات والاحتياطات:*\n${leaflet.warnings}`);
  }
  if (leaflet.contraindications) {
    sections.push(`\n5) *موانع الاستعمال:*\n${leaflet.contraindications}`);
  }
  if (leaflet.side_effects) {
    sections.push(`\n6) *الأعراض الجانبية المحتملة:*\n${leaflet.side_effects}`);
  }
  if (leaflet.drug_interactions) {
    sections.push(`\n7) *التفاعلات الدوائية:*\n${leaflet.drug_interactions}`);
  }
  if (leaflet.storage_conditions) {
    sections.push(`\n8) *ظروف الحفظ والتخزين:*\n${leaflet.storage_conditions}`);
  }

  sections.push('\n— فهرس الدواء المصري (الدليل الصيدلاني الذكي)');
  return sections.join('\n');
}

export function buildWhatsAppLeafletShareUrl(
  drug: Parameters<typeof buildLeafletShareText>[0],
  leaflet: Parameters<typeof buildLeafletShareText>[1]
): string {
  const full = buildLeafletShareText(drug, leaflet);
  // Keep WhatsApp URL concise if very long
  const truncated = full.length > 3200 ? `${full.slice(0, 3150)}\n... (راجع النشرة الكاملة داخل التطبيق)` : full;
  return `https://wa.me/?text=${encodeURIComponent(truncated)}`;
}
