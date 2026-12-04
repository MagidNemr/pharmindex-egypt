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

  lines.push(
    drug.price_egp !== null
      ? `💰 السعر بالجنيه المصري: ${drug.price_egp.toFixed(2)} ج.م`
      : `💰 السعر: يرجى مطابقة السعر المطبوع على العبوة في الصيدلية`
  );

  if (alternatives && alternatives.length > 0) {
    lines.push(`🔄 البدائل المتاحة: ${alternatives.slice(0, 6).join('، ')}`);
  }

  lines.push('— تمت المشاركة عبر تطبيق فهرس الدواء المصري (Egyptian Drug Index)');

  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}
