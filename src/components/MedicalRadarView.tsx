import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crosshair,
  ExternalLink,
  FlaskConical,
  Hospital,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Pill,
  RefreshCw,
} from 'lucide-react';
import type { MedicalPlace, RadarCategory } from '../types.ts';

interface GovernoratePreset {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

const EGYPT_GOVERNORATES: GovernoratePreset[] = [
  { id: 'cairo', name: 'القاهرة', lat: 30.0444, lng: 31.2357 },
  { id: 'giza', name: 'الجيزة', lat: 30.0131, lng: 31.2089 },
  { id: 'alexandria', name: 'الإسكندرية', lat: 31.2001, lng: 29.9187 },
  { id: 'qalyubia', name: 'القليوبية', lat: 30.4660, lng: 31.1848 },
  { id: 'sharqia', name: 'الشرقية', lat: 30.5877, lng: 31.5020 },
  { id: 'dakahlia', name: 'الدقهلية', lat: 31.0409, lng: 31.3785 },
  { id: 'beheira', name: 'البحيرة', lat: 31.0422, lng: 30.4682 },
  { id: 'monufia', name: 'المنوفية', lat: 30.5503, lng: 31.0106 },
  { id: 'gharbia', name: 'الغربية', lat: 30.7865, lng: 31.0004 },
  { id: 'kafr-el-sheikh', name: 'كفر الشيخ', lat: 31.1107, lng: 30.9388 },
  { id: 'damietta', name: 'دمياط', lat: 31.4175, lng: 31.8144 },
  { id: 'port-said', name: 'بورسعيد', lat: 31.2653, lng: 32.3019 },
  { id: 'ismailia', name: 'الإسماعيلية', lat: 30.5965, lng: 32.2715 },
  { id: 'suez', name: 'السويس', lat: 29.9668, lng: 32.5498 },
  { id: 'north-sinai', name: 'شمال سيناء', lat: 31.1321, lng: 33.8033 },
  { id: 'south-sinai', name: 'جنوب سيناء', lat: 27.9158, lng: 34.3299 },
  { id: 'matrouh', name: 'مطروح', lat: 31.3543, lng: 27.2373 },
  { id: 'fayoum', name: 'الفيوم', lat: 29.3084, lng: 30.8428 },
  { id: 'beni-suef', name: 'بني سويف', lat: 29.0661, lng: 31.0994 },
  { id: 'minya', name: 'المنيا', lat: 28.1099, lng: 30.7503 },
  { id: 'asyut', name: 'أسيوط', lat: 27.1809, lng: 31.1837 },
  { id: 'sohag', name: 'سوهاج', lat: 26.5591, lng: 31.6957 },
  { id: 'qena', name: 'قنا', lat: 26.1551, lng: 32.7160 },
  { id: 'luxor', name: 'الأقصر', lat: 25.6872, lng: 32.6396 },
  { id: 'aswan', name: 'أسوان', lat: 24.0889, lng: 32.8998 },
  { id: 'red-sea', name: 'البحر الأحمر', lat: 27.2579, lng: 33.8116 },
  { id: 'new-valley', name: 'الوادي الجديد', lat: 25.4474, lng: 30.5460 },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const OVERPASS_BUSY_MESSAGE =
  'خادم الخرائط مزدحم حالياً، اضغط إعادة المحاولة أو افتح الخريطة مباشرة';

const VECTOR_3D_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function formatDistanceAr(meters: number): string {
  if (meters < 1000) return `${meters} متر`;
  return `${(meters / 1000).toFixed(1)} كم`;
}

function sanitizePhoneDisplay(raw: string): string {
  return raw.split(/[;/,]/)[0].trim();
}

function sanitizeTelHref(phone: string): string | null {
  const cleaned = sanitizePhoneDisplay(phone).replace(/[^\d+]/g, '');
  if (cleaned.replace(/\D/g, '').length < 5) return null;
  return `tel:${cleaned}`;
}

function extractWhatsAppDigits(rawWhatsapp: string, rawPhone: string): string {
  const candidates = [rawWhatsapp, rawPhone].filter(Boolean);
  for (const cand of candidates) {
    const digits = sanitizePhoneDisplay(cand).replace(/\D/g, '');
    if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
    if (/^201[0125]\d{8}$/.test(digits)) return digits;
    if (cand === rawWhatsapp && digits.length >= 10) return digits;
  }
  return '';
}

function buildDirectWhatsAppUrl(place: MedicalPlace): string | null {
  if (!place.whatsapp) return null;
  const msg =
    place.category === 'pharmacy'
      ? `السلام عليكم، أستفسر من ${place.name} عن توفر دواء وإمكانية التوصيل.`
      : place.category === 'lab'
      ? `السلام عليكم، أستفسر من ${place.name} عن أسعار التحاليل ومواعيد العمل أو السحب المنزلي.`
      : `السلام عليكم، أستفسر من ${place.name} عن مواعيد العيادات أو الطوارئ.`;
  return `https://wa.me/${place.whatsapp}?text=${encodeURIComponent(msg)}`;
}

function buildOverpassQuery(category: RadarCategory, lat: number, lng: number, radiusMeters: number): string {
  if (category === 'pharmacy') {
    return `[out:json][timeout:20];(
      node["amenity"="pharmacy"](around:${radiusMeters},${lat},${lng});
      way["amenity"="pharmacy"](around:${radiusMeters},${lat},${lng});
      node["healthcare"="pharmacy"](around:${radiusMeters},${lat},${lng});
      way["healthcare"="pharmacy"](around:${radiusMeters},${lat},${lng});
    );out center tags;`;
  }
  if (category === 'lab') {
    return `[out:json][timeout:20];(
      node["healthcare"="laboratory"](around:${radiusMeters},${lat},${lng});
      way["healthcare"="laboratory"](around:${radiusMeters},${lat},${lng});
      node["healthcare"="sample_collection"](around:${radiusMeters},${lat},${lng});
      way["healthcare"="sample_collection"](around:${radiusMeters},${lat},${lng});
      node["office"="medical_laboratory"](around:${radiusMeters},${lat},${lng});
      way["office"="medical_laboratory"](around:${radiusMeters},${lat},${lng});
      node["name"~"معمل|مختبر|تحاليل|البرج|المختبر|ألفا|كايرو لاب|رويال لاب|سبيد لاب|Al Borg|Al Mokhtabar|Alfa Lab",i](around:${radiusMeters},${lat},${lng});
      way["name"~"معمل|مختبر|تحاليل|البرج|المختبر|ألفا|كايرو لاب|رويال لاب|سبيد لاب|Al Borg|Al Mokhtabar|Alfa Lab",i](around:${radiusMeters},${lat},${lng});
    );out center tags;`;
  }
  return `[out:json][timeout:20];(
    node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
    way["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
    node["healthcare"="hospital"](around:${radiusMeters},${lat},${lng});
    way["healthcare"="hospital"](around:${radiusMeters},${lat},${lng});
  );out center tags;`;
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

async function queryOverpass(
  category: RadarCategory,
  lat: number,
  lng: number,
  radiusMeters: number
): Promise<OverpassElement[]> {
  const ql = buildOverpassQuery(category, lat, lng, radiusMeters);

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(ql)}`,
        signal: controller.signal,
      });

      if (!res.ok) {
        continue;
      }

      const rawText = (await res.text()).trim();
      if (!rawText.startsWith('{')) {
        continue;
      }

      const data = JSON.parse(rawText) as { elements?: OverpassElement[] };
      if (!Array.isArray(data.elements)) {
        continue;
      }
      return data.elements;
    } catch {
      // Automatically try the next Overpass mirror if timeout, network error, or invalid payload occurs
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(OVERPASS_BUSY_MESSAGE);
}

function parsePlaces(
  elements: OverpassElement[],
  category: RadarCategory,
  originLat: number,
  originLng: number
): MedicalPlace[] {
  const defaultName =
    category === 'pharmacy' ? 'صيدلية' : category === 'lab' ? 'معمل تحاليل طبية' : 'مستشفى / مركز طبي';

  const seen = new Set<string>();
  const places: MedicalPlace[] = [];

  for (const el of elements) {
    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;

    const tags = el.tags || {};
    const name = (tags['name:ar'] || tags.name || tags['name:en'] || defaultName).trim();
    const dedupeKey = `${name.toLowerCase()}::${lat.toFixed(4)}::${lng.toFixed(4)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const distanceMeters = haversineDistanceMeters(originLat, originLng, lat, lng);
    const walkMinutes = Math.max(1, Math.round(distanceMeters / 75));
    const rawPhone =
      tags.phone || tags['contact:phone'] || tags['contact:mobile'] || tags['phone:EG'] || tags.mobile || '';
    const rawWa = tags['contact:whatsapp'] || tags.whatsapp || '';
    const phone = sanitizePhoneDisplay(rawPhone);
    const whatsapp = extractWhatsAppDigits(rawWa, rawPhone);

    const addressParts = [
      tags['addr:street'],
      tags['addr:district'] || tags['addr:suburb'] || tags['addr:neighbourhood'],
      tags['addr:city'],
    ].filter(Boolean);
    const address = addressParts.join('، ') || tags['addr:full'] || '';
    const hoursRaw = tags.opening_hours || '';
    const openingHours = hoursRaw === '24/7' ? 'مفتوح 24 ساعة' : hoursRaw;

    places.push({
      id: `${el.type}-${el.id}`,
      category,
      name,
      lat,
      lng,
      distanceMeters,
      walkMinutes,
      phone,
      whatsapp,
      address,
      openingHours,
    });
  }

  places.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return places.slice(0, 20);
}

function findNearestGovernorate(lat: number, lng: number): GovernoratePreset {
  let nearest = EGYPT_GOVERNORATES[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const gov of EGYPT_GOVERNORATES) {
    const dist = haversineDistanceMeters(lat, lng, gov.lat, gov.lng);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = gov;
    }
  }
  return nearest;
}

function matchGovernorateFromText(text: string): GovernoratePreset | null {
  const clean = text.replace(/محافظة\s*/g, '').trim();
  if (!clean) return null;
  for (const gov of EGYPT_GOVERNORATES) {
    if (clean.includes(gov.name) || gov.name.includes(clean)) {
      return gov;
    }
  }
  return null;
}

async function reverseGeocodeArabic(
  lat: number,
  lng: number
): Promise<{ formattedAddress: string; governorate: GovernoratePreset }> {
  const nearestGov = findNearestGovernorate(lat, lng);

  // 1. Primary Arabic Reverse Geocoding (Street / Neighbourhood / Governorate)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&accept-language=ar`,
      {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (res.ok) {
      const rawText = (await res.text()).trim();
      if (rawText.startsWith('{')) {
        const data = JSON.parse(rawText) as {
          address?: Record<string, string>;
          display_name?: string;
        };
        const addr = data.address || {};
        const streetOrDistrict =
          addr.road ||
          addr.neighbourhood ||
          addr.suburb ||
          addr.city_district ||
          addr.town ||
          addr.village ||
          '';
        const stateRaw = addr.state || addr.governorate || addr.city || addr.county || '';
        const matchedGov =
          matchGovernorateFromText(stateRaw) ||
          matchGovernorateFromText(data.display_name || '') ||
          nearestGov;
        const cleanGovLabel = stateRaw ? stateRaw.replace(/^محافظة\s*/g, '').trim() : matchedGov.name;
        const parts = [streetOrDistrict.trim(), cleanGovLabel].filter(Boolean);
        const uniqueParts = parts.filter((part, idx) => parts.indexOf(part) === idx);
        if (uniqueParts.length > 0) {
          return {
            formattedAddress: uniqueParts.join('، '),
            governorate: matchedGov,
          };
        }
      }
    }
  } catch {
    // Fall back to secondary geocoder below
  }

  // 2. Fallback Arabic Reverse Geocoding
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        lat
      )}&longitude=${encodeURIComponent(lng)}&localityLanguage=ar`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        locality?: string;
        city?: string;
        principalSubdivision?: string;
      };
      const district = (data.locality || data.city || '').trim();
      const subdiv = (data.principalSubdivision || '').replace(/^محافظة\s*/g, '').trim();
      const matchedGov = matchGovernorateFromText(subdiv) || matchGovernorateFromText(district) || nearestGov;
      const parts = [district, subdiv || matchedGov.name].filter(Boolean);
      const uniqueParts = parts.filter((part, idx) => parts.indexOf(part) === idx);
      if (uniqueParts.length > 0) {
        return {
          formattedAddress: uniqueParts.join('، '),
          governorate: matchedGov,
        };
      }
    }
  } catch {
    // Gracefully fall back to nearest governorate name
  }

  return {
    formattedAddress: `محافظة ${nearestGov.name}`,
    governorate: nearestGov,
  };
}

const CATEGORY_TABS: {
  id: RadarCategory;
  label: string;
  shortLabel: string;
  comprehensiveTitle: string;
  comprehensiveButton: string;
  mapsSearchQuery: string;
  pinBg: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'pharmacy',
    label: '💊 أقرب صيدليات',
    shortLabel: 'أقرب صيدليات',
    comprehensiveTitle: 'عرض شامل لكافة الصيدليات في نطاق موقعك الحقيقي',
    comprehensiveButton: 'فتح كافة الصيدليات القريبة على خرائط جوجل',
    mapsSearchQuery: 'pharmacy',
    pinBg: '#0f766e',
    icon: Pill,
  },
  {
    id: 'lab',
    label: '🔬 أقرب معامل تحاليل',
    shortLabel: 'معامل تحاليل',
    comprehensiveTitle: 'عرض شامل لكافة معامل التحاليل في نطاق موقعك الحقيقي',
    comprehensiveButton: 'فتح كافة معامل التحاليل القريبة على خرائط جوجل',
    mapsSearchQuery: 'medical lab',
    pinBg: '#0284c7',
    icon: FlaskConical,
  },
  {
    id: 'hospital',
    label: '🏥 أقرب مستشفيات',
    shortLabel: 'مستشفيات',
    comprehensiveTitle: 'عرض شامل لكافة المستشفيات في نطاق موقعك الحقيقي',
    comprehensiveButton: 'فتح كافة المستشفيات القريبة على خرائط جوجل',
    mapsSearchQuery: 'hospital',
    pinBg: '#e11d48',
    icon: Hospital,
  },
];

export const MedicalRadarView: React.FC = () => {
  const [activeCategory, setActiveCategory] = useState<RadarCategory>('pharmacy');
  const [selectedGovernorateId, setSelectedGovernorateId] = useState<string>(EGYPT_GOVERNORATES[0].id);
  const [coords, setCoords] = useState<{ lat: number; lng: number; label: string; isGps: boolean }>({
    lat: EGYPT_GOVERNORATES[0].lat,
    lng: EGYPT_GOVERNORATES[0].lng,
    label: `محافظة ${EGYPT_GOVERNORATES[0].name}`,
    isGps: false,
  });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsDetectedAddress, setGpsDetectedAddress] = useState<string | null>(null);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string>('يتم تحديد موقعك أو اختيار محافظتك من القائمة');

  const [places, setPlaces] = useState<MedicalPlace[]>([]);
  const [activeRadiusKm, setActiveRadiusKm] = useState<number>(5);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, { places: MedicalPlace[]; radiusKm: number }>>(new Map());
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const markerByIdRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const fallbackAppliedRef = useRef(false);

  const requestGpsLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatusMsg('المتصفح لا يدعم تحديد الموقع التلقائي؛ يمكنك اختيار المحافظة من القائمة.');
      return;
    }
    setGpsLoading(true);
    setGpsStatusMsg('جاري تحديد موقعك الحالي بدقة عبر GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGpsLoading(false);
        setSelectedPlaceId(null);
        setGpsDetectedAddress('جاري قراءة اسم الشارع والمحافظة...');
        setCoords({
          lat,
          lng,
          label: 'موقعك الحالي (GPS)',
          isGps: true,
        });
        setGpsStatusMsg('تم التقاط إحداثيات موقعك بدقة وعرض أقرب الخدمات الطبية في نطاق 5 كم');

        void reverseGeocodeArabic(lat, lng).then(({ formattedAddress, governorate }) => {
          setSelectedGovernorateId(governorate.id);
          setGpsDetectedAddress(formattedAddress);
          setCoords((prev) =>
            prev.isGps
              ? {
                  ...prev,
                  label: formattedAddress,
                }
              : prev
          );
        });
      },
      () => {
        setGpsLoading(false);
        setGpsDetectedAddress(null);
        setGpsStatusMsg('تعذر الوصول للـ GPS تلقائياً؛ يمكنك اختيار محافظتك من القائمة أو السماح بالموقع.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  useEffect(() => {
    requestGpsLocation();
  }, [requestGpsLocation]);

  const handleSelectGovernorate = (govId: string) => {
    const gov = EGYPT_GOVERNORATES.find((g) => g.id === govId);
    if (!gov) return;
    setSelectedGovernorateId(gov.id);
    setSelectedPlaceId(null);
    setGpsDetectedAddress(null);
    setCoords({
      lat: gov.lat,
      lng: gov.lng,
      label: `محافظة ${gov.name}`,
      isGps: false,
    });
    setGpsStatusMsg(`عرض أقرب الخدمات الطبية في نطاق 5 كم حول محافظة ${gov.name}`);
  };

  const loadPlaces = useCallback(
    async (category: RadarCategory, lat: number, lng: number, bypassCache = false) => {
      const cacheKey = `${category}:${lat.toFixed(3)}:${lng.toFixed(3)}`;
      if (!bypassCache && cacheRef.current.has(cacheKey)) {
        const cached = cacheRef.current.get(cacheKey);
        if (cached) {
          setPlaces(cached.places);
          setActiveRadiusKm(cached.radiusKm);
          setSelectedPlaceId(cached.places[0]?.id || null);
          setPlacesError(null);
          return;
        }
      }

      setLoadingPlaces(true);
      setPlacesError(null);
      try {
        let elements = await queryOverpass(category, lat, lng, 5000);
        let parsed = parsePlaces(elements, category, lat, lng);
        let radiusKm = 5;

        if (parsed.length < 3) {
          const expandedElements = await queryOverpass(category, lat, lng, 10000);
          const expandedParsed = parsePlaces(expandedElements, category, lat, lng);
          if (expandedParsed.length > parsed.length) {
            parsed = expandedParsed;
            radiusKm = 10;
          }
        }

        cacheRef.current.set(cacheKey, { places: parsed, radiusKm });
        setPlaces(parsed);
        setActiveRadiusKm(radiusKm);
        setSelectedPlaceId(parsed[0]?.id || null);
      } catch (err) {
        setPlacesError(err instanceof Error && err.message ? err.message : OVERPASS_BUSY_MESSAGE);
      } finally {
        setLoadingPlaces(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadPlaces(activeCategory, coords.lat, coords.lng, false);
  }, [activeCategory, coords.lat, coords.lng, loadPlaces]);

  // Initialize 3D MapLibre GL JS Map with pitch: 50 and 3D buildings extrusion
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: VECTOR_3D_STYLE_URL,
      center: [coords.lng, coords.lat],
      zoom: 14.8,
      pitch: 50,
      bearing: -16,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    const ensure3DBuildingsLayer = () => {
      try {
        const style = map.getStyle();
        const sources = style?.sources || {};
        const vectorSourceId = Object.keys(sources).find((k) => sources[k]?.type === 'vector');
        if (!vectorSourceId || map.getLayer('egypt-3d-buildings')) return;

        const layers: maplibregl.LayerSpecification[] = style?.layers || [];
        const hasBuilding3D = layers.some((l: maplibregl.LayerSpecification) => l.type === 'fill-extrusion');
        if (hasBuilding3D) return;

        const labelLayerId = layers.find(
          (l: maplibregl.LayerSpecification) =>
            l.type === 'symbol' &&
            Boolean((l.layout as Record<string, unknown> | undefined)?.['text-field'])
        )?.id;

        map.addLayer(
          {
            id: 'egypt-3d-buildings',
            source: vectorSourceId,
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
              'fill-extrusion-color': '#cbd5e1',
              'fill-extrusion-height': [
                'coalesce',
                ['get', 'render_height'],
                ['get', 'height'],
                12,
              ],
              'fill-extrusion-base': [
                'coalesce',
                ['get', 'render_min_height'],
                ['get', 'min_height'],
                0,
              ],
              'fill-extrusion-opacity': 0.78,
            },
          },
          labelLayerId
        );
      } catch {
        // Ignore if style does not expose building vector layer
      }
    };

    map.on('style.load', ensure3DBuildingsLayer);

    map.on('error', () => {
      if (!fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(RASTER_FALLBACK_STYLE);
      }
    });

    mapInstanceRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      markerByIdRef.current.clear();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Sync colored 3D pins and camera bounds on map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    markerByIdRef.current.clear();

    // User Location Pin
    const userEl = document.createElement('div');
    userEl.style.width = '22px';
    userEl.style.height = '22px';
    userEl.style.borderRadius = '9999px';
    userEl.style.background = '#2563eb';
    userEl.style.border = '3px solid #ffffff';
    userEl.style.boxShadow = '0 0 0 6px rgba(37,99,235,0.3)';
    userEl.style.cursor = 'pointer';

    const userPopupEl = document.createElement('div');
    userPopupEl.style.fontFamily = 'Cairo, sans-serif';
    userPopupEl.style.fontWeight = '800';
    userPopupEl.style.fontSize = '12px';
    userPopupEl.style.color = '#0f172a';
    userPopupEl.textContent = coords.label;

    const userMarker = new maplibregl.Marker({ element: userEl })
      .setLngLat([coords.lng, coords.lat])
      .setPopup(new maplibregl.Popup({ offset: 16 }).setDOMContent(userPopupEl))
      .addTo(map);
    markersRef.current.push(userMarker);

    const activeMeta = CATEGORY_TABS.find((t) => t.id === activeCategory) || CATEGORY_TABS[0];
    const bounds = new maplibregl.LngLatBounds([coords.lng, coords.lat], [coords.lng, coords.lat]);

    places.forEach((place, idx) => {
      const isSelected = place.id === selectedPlaceId;
      const pinColor = isSelected ? '#f59e0b' : activeMeta.pinBg;

      const pinEl = document.createElement('button');
      pinEl.type = 'button';
      pinEl.style.width = isSelected ? '36px' : '30px';
      pinEl.style.height = isSelected ? '36px' : '30px';
      pinEl.style.borderRadius = '9999px';
      pinEl.style.background = pinColor;
      pinEl.style.color = '#ffffff';
      pinEl.style.fontWeight = '800';
      pinEl.style.fontSize = '12px';
      pinEl.style.display = 'flex';
      pinEl.style.alignItems = 'center';
      pinEl.style.justifyContent = 'center';
      pinEl.style.border = '2.5px solid #ffffff';
      pinEl.style.boxShadow = isSelected
        ? '0 8px 20px rgba(245,158,11,0.55)'
        : '0 6px 14px rgba(15,23,42,0.35)';
      pinEl.style.cursor = 'pointer';
      pinEl.textContent = String(idx + 1);
      pinEl.setAttribute('aria-label', place.name);

      const popupEl = document.createElement('div');
      popupEl.style.fontFamily = 'Cairo, sans-serif';
      popupEl.style.textAlign = 'right';
      popupEl.style.direction = 'rtl';
      popupEl.style.minWidth = '165px';

      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '800';
      titleEl.style.fontSize = '13px';
      titleEl.style.color = '#0f172a';
      titleEl.textContent = place.name;

      const distEl = document.createElement('div');
      distEl.style.fontSize = '11px';
      distEl.style.color = '#0f766e';
      distEl.style.marginTop = '3px';
      distEl.textContent = `${formatDistanceAr(place.distanceMeters)} · ~${place.walkMinutes} دقيقة مشي`;

      popupEl.appendChild(titleEl);
      popupEl.appendChild(distEl);

      const marker = new maplibregl.Marker({ element: pinEl })
        .setLngLat([place.lng, place.lat])
        .setPopup(new maplibregl.Popup({ offset: 18 }).setDOMContent(popupEl))
        .addTo(map);

      pinEl.addEventListener('click', () => {
        setSelectedPlaceId(place.id);
      });

      markersRef.current.push(marker);
      markerByIdRef.current.set(place.id, marker);
      bounds.extend([place.lng, place.lat]);
    });

    if (places.length > 0 && !selectedPlaceId) {
      map.fitBounds(bounds, { padding: 48, maxZoom: 15.2, pitch: 50, bearing: -16, duration: 750 });
    } else if (places.length === 0) {
      map.flyTo({ center: [coords.lng, coords.lat], zoom: 14.8, pitch: 50, bearing: -16, duration: 650 });
    }
  }, [places, coords, activeCategory, selectedPlaceId]);

  const handleSelectPlace = (place: MedicalPlace) => {
    setSelectedPlaceId(place.id);
    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo({
        center: [place.lng, place.lat],
        zoom: 16.5,
        pitch: 52,
        bearing: -12,
        duration: 850,
      });
    }
    const marker = markerByIdRef.current.get(place.id);
    if (marker && map) {
      marker.togglePopup();
    }
  };

  const activeTabInfo = useMemo(
    () => CATEGORY_TABS.find((t) => t.id === activeCategory) || CATEGORY_TABS[0],
    [activeCategory]
  );

  const activeGovernorate = useMemo(
    () => EGYPT_GOVERNORATES.find((g) => g.id === selectedGovernorateId) || EGYPT_GOVERNORATES[0],
    [selectedGovernorateId]
  );

  const comprehensiveGoogleMapsUrl = `https://www.google.com/maps/search/${encodeURIComponent(
    activeTabInfo.mapsSearchQuery
  )}/@${coords.lat},${coords.lng},15z`;

  return (
    <div className="space-y-5">
      {/* Prominent Green Auto-Detected GPS Address Badge */}
      {coords.isGps && gpsDetectedAddress && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-gradient-to-l from-emerald-600 via-emerald-700 to-teal-700 px-4 py-3 text-white shadow-[0_12px_28px_-10px_rgba(5,150,105,0.55)] sm:px-5"
        >
          <div className="flex items-center gap-2.5 text-xs font-extrabold sm:text-sm">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-200" />
            <span>تم تحديد موقعك بدقة: {gpsDetectedAddress}</span>
          </div>
          <span className="rounded-xl bg-white/15 px-3 py-1 text-[11px] font-bold text-emerald-50 backdrop-blur-xs">
            محافظة {activeGovernorate.name}
          </span>
        </div>
      )}

      {/* Header Banner + Governorate Rounded Selector */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#022c22] via-[#065f46] to-[#0f766e] p-5 text-white shadow-[0_22px_52px_-16px_rgba(2,44,34,0.6)] sm:p-7">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100 backdrop-blur-xs">
              <MapPin className="h-3.5 w-3.5" />
              <span>الرادار الطبي الموحد 3D · نطاق {activeRadiusKm} كيلومترات</span>
            </div>
            <h1 className="font-display mt-2.5 text-xl font-extrabold sm:text-2xl">
              أقرب خدمة طبية حولك بخرائط 3D مجسمة
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-emerald-50/90 sm:text-sm">
              يعرض حتى 20 نتيجة من أقرب الصيدليات ومعامل التحاليل والمستشفيات في نطاق {activeRadiusKm} كم مرتبة من الأقرب للأبعد مع المسار والمباني المجسمة ثلاثية الأبعاد.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={requestGpsLocation}
              disabled={gpsLoading}
              className="btn-3d-glass inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold text-teal-900 disabled:opacity-70"
            >
              {gpsLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <Crosshair className="h-4 w-4 text-teal-700" />
              )}
              <span>{gpsLoading ? 'جاري التحديد...' : 'تحديد موقعي بالـ GPS'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadPlaces(activeCategory, coords.lat, coords.lng, true)}
              disabled={loadingPlaces}
              aria-label="تحديث النتائج"
              className="btn-3d-emerald inline-flex min-h-[46px] items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loadingPlaces ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {/* Active 5km Location Status + Clean Rounded Governorate Selector */}
        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-100">
            <Navigation className="h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              الموقع النشط:{' '}
              <strong className="font-extrabold text-white">{coords.label}</strong>
              <span className="mx-1.5 text-emerald-300">·</span>
              <span className="font-bold text-emerald-200">في نطاق {activeRadiusKm} كم</span>
            </span>
            <span className="text-[11px] text-emerald-100/85">— {gpsStatusMsg}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <label
              htmlFor="egypt-governorate-select"
              className="text-xs font-bold text-emerald-100 whitespace-nowrap"
            >
              اختر المحافظة:
            </label>
            <div className="relative min-w-[190px] sm:min-w-[220px]">
              <select
                id="egypt-governorate-select"
                value={selectedGovernorateId}
                onChange={(e) => handleSelectGovernorate(e.target.value)}
                className="h-11 w-full appearance-none rounded-full border border-white/35 bg-white/95 pr-4 pl-10 text-xs font-extrabold text-slate-900 shadow-sm transition-colors focus:border-amber-300 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {EGYPT_GOVERNORATES.map((gov) => (
                  <option key={gov.id} value={gov.id}>
                    محافظة {gov.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-800 dark:text-teal-300" />
            </div>
          </div>
        </div>
      </section>

      {/* Quick Medical Services Card for Selected Governorate */}
      <section
        aria-label={`الخدمات الطبية السريعة لمحافظة ${activeGovernorate.name}`}
        className="rounded-3xl border border-teal-200/85 bg-white p-4 shadow-[0_12px_30px_-14px_rgba(15,118,110,0.16)] sm:p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3.5">
          <div>
            <h2 className="font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              الخدمات الطبية السريعة لمحافظة {activeGovernorate.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              وصول فوري إلى أبرز الصيدليات المناوبة ومستشفيات الطوارئ ومعامل التحاليل بالمحافظة
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            <a
              href={`https://www.google.com/maps/search/${encodeURIComponent(
                `صيدليات 24 ساعة في محافظة ${activeGovernorate.name}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-emerald inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl px-3.5 py-2.5 text-center text-xs font-extrabold leading-snug"
            >
              <span>💊 صيدليات 24 ساعة في {activeGovernorate.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
            </a>

            <a
              href={`https://www.google.com/maps/search/${encodeURIComponent(
                `مستشفيات الطوارئ في محافظة ${activeGovernorate.name}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-royal inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl px-3.5 py-2.5 text-center text-xs font-extrabold leading-snug"
            >
              <span>🏥 مستشفيات الطوارئ في {activeGovernorate.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
            </a>

            <a
              href={`https://www.google.com/maps/search/${encodeURIComponent(
                `معامل التحاليل في محافظة ${activeGovernorate.name}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-glass inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border-sky-200 px-3.5 py-2.5 text-center text-xs font-extrabold leading-snug text-sky-900 dark:border-sky-800 dark:text-sky-200"
            >
              <span>🔬 معامل التحاليل في {activeGovernorate.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
            </a>
          </div>
        </div>
      </section>

      {/* 3 Category Tactile Tabs */}
      <div
        role="tablist"
        aria-label="فئات الخدمات الطبية القريبة"
        className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900"
      >
        {CATEGORY_TABS.map((tab) => {
          const active = activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveCategory(tab.id)}
              className={`flex min-h-[48px] items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-[11px] font-extrabold leading-tight transition-all duration-150 active:scale-95 sm:px-3 sm:text-sm ${
                active
                  ? 'btn-3d-royal'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Interactive 3D Map + Up to 20 Places Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 3D MapLibre GL Viewport */}
        <div className="lg:col-span-6">
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_14px_34px_-12px_rgba(15,23,42,0.16)] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <span className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                الخريطة التفاعلية 3D ({activeTabInfo.shortLabel})
              </span>
              <span className="font-mono-num text-xs font-bold text-teal-700 dark:text-teal-400">
                {places.length} موقع قريب · 5 كم
              </span>
            </div>
            <div ref={mapContainerRef} className="h-[340px] w-full sm:h-[460px]" />
          </div>
        </div>

        {/* Closest 20 Places Cards + Dynamic Comprehensive Google Maps Card */}
        <div className="space-y-3 lg:col-span-6">
          {/* Dynamic Category Comprehensive Google Maps Overview Card */}
          <div className="rounded-3xl border border-emerald-200/90 bg-gradient-to-l from-emerald-50/90 via-teal-50/60 to-white p-4 shadow-[0_12px_28px_-14px_rgba(6,95,70,0.22)] sm:p-5 dark:border-emerald-800/70 dark:from-emerald-950/45 dark:via-teal-950/30 dark:to-slate-900">
            <div className="flex flex-col gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                  {activeTabInfo.comprehensiveTitle}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  تصفح الدليل الكامل وساعات العمل والاتجاهات حول {coords.label}
                </p>
              </div>
              <a
                href={comprehensiveGoogleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-3d-emerald inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-center text-xs font-extrabold leading-snug"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>{activeTabInfo.comprehensiveButton}</span>
              </a>
            </div>
          </div>

          {loadingPlaces ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <Loader2 className="h-8 w-8 animate-spin text-teal-700 dark:text-teal-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                جاري تحديد أقرب الخدمات الطبية حول موقعك...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يتم ترتيب النتائج تلقائياً من الأقرب للأبعد في نطاق 5 كم
              </p>
            </div>
          ) : placesError ? (
            <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-900/60 dark:bg-rose-950/40">
              <AlertCircle className="mx-auto h-8 w-8 text-rose-600 dark:text-rose-400" />
              <p className="mt-2.5 text-sm font-extrabold text-rose-900 dark:text-rose-200">{placesError}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void loadPlaces(activeCategory, coords.lat, coords.lng, true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-5 py-2 text-xs font-extrabold text-white shadow-md transition-all hover:bg-rose-700 active:scale-95"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>إعادة المحاولة</span>
                </button>
                <a
                  href={comprehensiveGoogleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-3d-emerald inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-extrabold"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>{activeTabInfo.comprehensiveButton}</span>
                </a>
              </div>
            </div>
          ) : places.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <MapPin className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-bold text-slate-800 dark:text-white">
                لم يتم العثور على أماكن مسجلة في هذا النطاق.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                جرّب اختيار محافظة أخرى من القائمة أو استخدام زر العرض الشامل على خرائط جوجل بالأعلى.
              </p>
            </div>
          ) : (
            places.map((place, index) => {
              const selected = place.id === selectedPlaceId;
              const telHref = place.phone ? sanitizeTelHref(place.phone) : null;
              const whatsappUrl = buildDirectWhatsAppUrl(place);
              const mapsDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`;

              const extraActionsCount = (telHref ? 1 : 0) + (whatsappUrl ? 1 : 0);
              const actionsGridClass =
                extraActionsCount === 2
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : extraActionsCount === 1
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1';

              return (
                <article
                  key={place.id}
                  onClick={() => handleSelectPlace(place)}
                  className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                    selected
                      ? 'border-teal-600 bg-teal-50/50 shadow-[0_12px_28px_-10px_rgba(13,148,136,0.28)] dark:border-teal-500 dark:bg-teal-950/35'
                      : 'border-slate-200 bg-white hover:border-teal-300 shadow-xs dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="font-mono-num flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white shadow-sm"
                        style={{ backgroundColor: selected ? '#f59e0b' : activeTabInfo.pinBg }}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                          {place.name}
                        </h2>
                        {place.address && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {place.address}
                          </p>
                        )}
                        {place.openingHours && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>{place.openingHours}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-left">
                      <span className="font-mono-num block rounded-lg bg-teal-100 px-2.5 py-1 text-xs font-extrabold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                        {formatDistanceAr(place.distanceMeters)}
                      </span>
                      <span className="mt-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        ~{place.walkMinutes} د مشي
                      </span>
                    </div>
                  </div>

                  {/* Tactile Action Buttons — ONLY render Call or WhatsApp when real numbers exist */}
                  <div
                    className={`mt-3.5 grid gap-2 ${actionsGridClass}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <a
                      href={mapsDirUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-3d-royal inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold"
                    >
                      <Navigation className="h-3.5 w-3.5 shrink-0" />
                      <span>ابدأ المسار</span>
                    </a>

                    {telHref && (
                      <a
                        href={telHref}
                        className="btn-3d-glass inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                        <span>اتصال مباشر</span>
                      </a>
                    )}

                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-3d-emerald inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>تواصل واتساب</span>
                      </a>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
