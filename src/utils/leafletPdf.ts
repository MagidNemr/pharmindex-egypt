import html2pdf from 'html2pdf.js';
import type { DrugLeafletData } from '../types.ts';
import {
  fetchAndCacheDrugLeaflet,
  getCachedLeaflet,
  isCompletePackageInsert,
} from './leafletCache.ts';

export interface LeafletPdfDrugInput {
  id?: number | string;
  trade_name_ar: string;
  trade_name_en: string;
  scientific_name?: string;
  active_ingredient: string;
  strength?: string;
  dosage_form?: string;
  manufacturer?: string;
  therapeutic_class?: string;
  indications?: string;
  dosage_administration?: string;
  warnings?: string;
  contraindications?: string;
  side_effects?: string;
  drug_interactions?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMultilineHtml(text: string): string {
  return escapeHtml(text.trim()).replace(/\r?\n/g, '<br />');
}

export function buildLeafletPdfFilename(drug: {
  trade_name_en?: string;
  trade_name_ar?: string;
  strength?: string;
}): string {
  const baseName = (drug.trade_name_en || '').trim() || (drug.trade_name_ar || '').trim() || 'Drug';
  const strength = (drug.strength || '').trim();
  const includeStrength =
    Boolean(strength) && !baseName.toLowerCase().includes(strength.toLowerCase());

  const combined = includeStrength ? `${baseName} ${strength}` : baseName;
  const slug = combined
    .replace(/[^a-zA-Z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `${slug || 'Drug'}-Leaflet.pdf`;
}

export async function downloadDrugLeafletPdf(
  drug: LeafletPdfDrugInput,
  preloadedLeaflet?: DrugLeafletData | null
): Promise<string> {
  let leaflet =
    preloadedLeaflet && isCompletePackageInsert(preloadedLeaflet)
      ? preloadedLeaflet
      : getCachedLeaflet({
          trade_name_en: drug.trade_name_en,
          trade_name_ar: drug.trade_name_ar,
          active_ingredient: drug.active_ingredient,
        });

  if (!isCompletePackageInsert(leaflet)) {
    try {
      leaflet = await fetchAndCacheDrugLeaflet(
        {
          id: typeof drug.id === 'number' ? drug.id : -1,
          trade_name_ar: drug.trade_name_ar,
          trade_name_en: drug.trade_name_en,
          active_ingredient: drug.active_ingredient,
          strength: drug.strength || '',
          dosage_form: drug.dosage_form || '',
          manufacturer: drug.manufacturer || '',
          therapeutic_class: drug.therapeutic_class || '',
        },
        { requireFullInsert: true }
      );
    } catch (err) {
      // Fallback gracefully if at least partial clinical text exists locally
      const hasAnyFallbackText = Boolean(
        leaflet?.indications ||
          drug.indications ||
          drug.dosage_administration ||
          drug.warnings ||
          drug.contraindications ||
          drug.side_effects
      );
      if (!hasAnyFallbackText) {
        throw err instanceof Error ? err : new Error('تعذر تجهيز النشرة الكاملة لتصدير ملف PDF.');
      }
    }
  }

  const activeIngredient =
    drug.active_ingredient?.trim() ||
    leaflet?.active_ingredient?.trim() ||
    drug.scientific_name?.trim() ||
    leaflet?.scientific_name?.trim() ||
    'غير محدد';
  const strength = drug.strength?.trim() || leaflet?.strength?.trim() || '';
  const manufacturer = drug.manufacturer?.trim() || leaflet?.manufacturer?.trim() || '';

  const composition =
    leaflet?.composition?.trim() ||
    [
      activeIngredient ? `المادة الفعالة: ${activeIngredient}` : '',
      strength ? `التركيز: ${strength}` : '',
      drug.dosage_form ? `الشكل الصيدلاني: ${drug.dosage_form}` : '',
    ]
      .filter(Boolean)
      .join('\n');

  const pharmAndIndications = [
    leaflet?.pharmacological_properties?.trim()
      ? `الخواص الدوائية:\n${leaflet.pharmacological_properties.trim()}`
      : '',
    (leaflet?.indications?.trim() || drug.indications?.trim())
      ? `دواعي الاستعمال بالتفصيل:\n${leaflet?.indications?.trim() || drug.indications?.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const dosageCombined = [
    leaflet?.dosage_adults?.trim() ? `للبالغين:\n${leaflet.dosage_adults.trim()}` : '',
    leaflet?.dosage_children?.trim() ? `للأطفال:\n${leaflet.dosage_children.trim()}` : '',
    (leaflet?.dosage_administration?.trim() || drug.dosage_administration?.trim())
      ? `طريقة الاستخدام والإرشادات:\n${leaflet?.dosage_administration?.trim() || drug.dosage_administration?.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const sections = [
    { num: '01', title: 'التركيب والمادة الفعالة والتركيز', body: composition, accent: '#0f766e' },
    { num: '02', title: 'الخواص الدوائية ودواعي الاستعمال بالتفصيل', body: pharmAndIndications, accent: '#0f766e' },
    { num: '03', title: 'الجرعة وطريقة الاستخدام للبالغين والأطفال', body: dosageCombined, accent: '#0369a1' },
    {
      num: '04',
      title: 'التحذيرات والاحتياطات الخاصة',
      body: leaflet?.warnings?.trim() || drug.warnings?.trim() || '',
      accent: '#b45309',
    },
    {
      num: '05',
      title: 'موانع الاستعمال',
      body: leaflet?.contraindications?.trim() || drug.contraindications?.trim() || '',
      accent: '#b91c1c',
    },
    {
      num: '06',
      title: 'الأعراض الجانبية المحتملة',
      body: leaflet?.side_effects?.trim() || drug.side_effects?.trim() || '',
      accent: '#b45309',
    },
    {
      num: '07',
      title: 'التفاعلات الدوائية مع الأدوية الأخرى',
      body: leaflet?.drug_interactions?.trim() || drug.drug_interactions?.trim() || '',
      accent: '#0369a1',
    },
    {
      num: '08',
      title: 'ظروف الحفظ والتخزين',
      body: leaflet?.storage_conditions?.trim() || '',
      accent: '#334155',
    },
  ];

  const filename = buildLeafletPdfFilename({
    trade_name_en: drug.trade_name_en,
    trade_name_ar: drug.trade_name_ar,
    strength,
  });

  const sectionsHtml = sections
    .map(
      (sec) => `
      <div style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; background: #ffffff; page-break-inside: avoid; break-inside: avoid;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
          <span style="display: inline-block; padding: 2px 7px; border-radius: 6px; background: #f0fdfa; color: ${sec.accent}; border: 1px solid #ccfbf1; font-size: 11px; font-weight: 700;">${sec.num}</span>
          <h3 style="margin: 0; font-family: 'Cairo', 'IBM Plex Sans Arabic', sans-serif; font-size: 14px; font-weight: 800; color: #0f172a;">${escapeHtml(sec.title)}</h3>
        </div>
        <div style="margin: 0; font-size: 12.5px; line-height: 1.75; color: #334155;">
          ${formatMultilineHtml(sec.body || 'لا تتوفر بيانات إضافية لهذا البند؛ راجع الصيدلي أو النشرة الورقية المرفقة.')}
        </div>
      </div>`
    )
    .join('');

  const host = document.createElement('div');
  host.id = 'leaflet-pdf-export-host';
  host.setAttribute('dir', 'rtl');
  host.style.position = 'fixed';
  host.style.left = '-9999px';
  host.style.top = '0';
  host.style.width = '740px';
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.zIndex = '-1';

  const docRoot = document.createElement('div');
  docRoot.setAttribute('dir', 'rtl');
  docRoot.style.fontFamily = '"IBM Plex Sans Arabic", "Cairo", Tahoma, Arial, sans-serif';
  docRoot.style.background = '#ffffff';
  docRoot.style.color = '#0f172a';
  docRoot.style.padding = '16px';
  docRoot.style.boxSizing = 'border-box';
  docRoot.style.width = '100%';

  docRoot.innerHTML = `
    <div style="border: 1.5px solid #0f766e; border-radius: 12px; padding: 16px 18px; margin-bottom: 14px; background: #f0fdfa;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
        <div>
          <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 700; color: #0f766e;">
            النشرة الطبية الداخلية المعتمدة · فهرس الدواء المصري
          </p>
          <h1 style="margin: 0; font-family: 'Cairo', 'IBM Plex Sans Arabic', sans-serif; font-size: 21px; font-weight: 800; color: #022c22;">
            ${escapeHtml(drug.trade_name_ar || drug.trade_name_en)}
          </h1>
          <p style="margin: 3px 0 0 0; font-size: 12.5px; font-weight: 600; color: #475569;" dir="ltr">
            ${escapeHtml(drug.trade_name_en || '')}
          </p>
        </div>
        <div style="background: #ffffff; border: 1px solid #99f6e4; border-radius: 8px; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #0f766e;">
          راجع السعر الرسمي على العبوة أو في الصيدلية
        </div>
      </div>

      <div style="margin-top: 10px; padding-top: 10px; border-top: 1px solid #ccfbf1; font-size: 12px; color: #1e293b; display: flex; flex-wrap: wrap; gap: 12px;">
        <span><strong>المادة الفعالة:</strong> ${escapeHtml(activeIngredient)}</span>
        ${strength ? `<span><strong>التركيز:</strong> ${escapeHtml(strength)}</span>` : ''}
        ${drug.dosage_form ? `<span><strong>الشكل الدوائي:</strong> ${escapeHtml(drug.dosage_form)}</span>` : ''}
        ${manufacturer ? `<span><strong>الشركة المنتجة:</strong> ${escapeHtml(manufacturer)}</span>` : ''}
      </div>
    </div>

    ${sectionsHtml}

    <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; margin-top: 12px; background: #f8fafc; font-size: 11px; line-height: 1.65; color: #475569;">
      <strong>تنبيه طبي:</strong> هذه النشرة مرجعية إرشادية ولا تغني عن قراءة النشرة الورقية المرفقة بالعبوة واستشارة الطبيب أو الصيدلي قبل استخدام الدواء أو تعديل الجرعة.
    </div>
  `;

  host.appendChild(docRoot);
  document.body.appendChild(host);

  try {
    await new Promise((resolve) => requestAnimationFrame(resolve));

    await html2pdf()
      .set({
        margin: [8, 8, 10, 8],
        filename,
        image: { type: 'jpeg', quality: 0.96 },
        enableLinks: false,
        html2canvas: {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          scrollX: 0,
          scrollY: 0,
          windowWidth: 794,
          onclone: (clonedDoc: Document) => {
            // Strip Tailwind v4 stylesheets containing oklch()/color-mix() so html2canvas never fails parsing colors
            const styleNodes = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
            styleNodes.forEach((node) => {
              const href = node.getAttribute('href') || '';
              if (node.tagName === 'LINK' && href.includes('fonts.googleapis.com')) {
                return;
              }
              node.remove();
            });
            clonedDoc.documentElement.className = '';
            clonedDoc.documentElement.style.background = '#ffffff';
            clonedDoc.body.className = '';
            clonedDoc.body.style.background = '#ffffff';
            clonedDoc.body.style.color = '#0f172a';
            clonedDoc.body.style.margin = '0';
            const clonedHost = clonedDoc.getElementById('leaflet-pdf-export-host');
            if (clonedHost) {
              clonedHost.style.position = 'static';
              clonedHost.style.left = '0';
              clonedHost.style.top = '0';
              clonedHost.style.zIndex = 'auto';
            }
          },
        },
        jsPDF: {
          unit: 'mm',
          format: 'a4',
          orientation: 'portrait',
        },
      })
      .from(docRoot)
      .save();

    return filename;
  } finally {
    host.remove();
  }
}
