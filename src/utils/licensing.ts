export const DEFAULT_ACTIVATION_WHATSAPP = '01283450627';
export const DEFAULT_BLOG_DOWNLOAD_URL = 'https://magid-nemr.blogspot.com/2026/12/blog-post_08.html';
export const MAX_FREE_TRIALS = 3;

export const DEVICE_ID_STORAGE_KEY = 'egypt_drug_index_device_id';
export const TRIAL_USED_STORAGE_KEY = 'egypt_drug_index_trial_used';
export const ACTIVATION_KEY_STORAGE_KEY = 'egypt_drug_index_activation_key';
export const WHATSAPP_NUMBER_STORAGE_KEY = 'egypt_drug_index_activation_whatsapp';
export const BLOG_DOWNLOAD_URL_STORAGE_KEY = 'egypt_drug_index_blog_download_url';

const KEY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 chars (no 0/O/1/I)
const DEVICE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export interface LocalLicenseState {
  deviceId: string;
  usedTrials: number;
  remainingTrials: number;
  isActivated: boolean;
  activationKey: string;
  whatsappNumber: string;
}

export function normalizeDeviceId(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^NMR-[A-Z0-9]{4,8}$/.test(existing.trim().toUpperCase())) {
      return existing.trim().toUpperCase();
    }
  } catch {
    // Ignore storage read failure
  }

  let d1 = Math.floor(Math.random() * 9000) + 1000;
  let letterIdx = Math.floor(Math.random() * DEVICE_LETTERS.length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    d1 = 1000 + (buf[0] % 9000);
    letterIdx = buf[1] % DEVICE_LETTERS.length;
  }

  const generated = `NMR-${d1}${DEVICE_LETTERS[letterIdx]}`;
  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Ignore storage write failure
  }
  return generated;
}

/**
 * Computes a deterministic device-bound activation key (`EGY-XXXX-XXXX`)
 * from the given Device ID using multi-lane modular prime mixing and bit rotations.
 * Any key generated for one Device ID will fail verification on every other Device ID.
 */
export function generateActivationKeyForDevice(deviceIdInput: string): string {
  const cleanId = normalizeDeviceId(deviceIdInput);
  if (!cleanId) return '';

  const boundInput = `EGY-MED-IDX:${cleanId}:NMR-DEVICE-BIND`;

  let s1 = 0x811c9dc5 >>> 0;
  let s2 = 0x9e3779b9 >>> 0;
  let s3 = 0x85ebca6b >>> 0;
  let s4 = 0xc2b2ae35 >>> 0;

  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < boundInput.length; i++) {
      const code = boundInput.charCodeAt(i);
      const posWeight = ((i + 1) * (round + 3)) >>> 0;

      s1 = Math.imul(s1 ^ (code + posWeight), 0x01000193) >>> 0;
      s1 = ((s1 << 13) | (s1 >>> 19)) >>> 0;

      s2 = (s2 + Math.imul(code ^ s1, 0x27d4eb2d)) >>> 0;
      s2 = ((s2 << 11) | (s2 >>> 21)) >>> 0;

      s3 = Math.imul(s3 ^ (s2 + code * 17), 0x165667b1) >>> 0;
      s3 = ((s3 << 7) | (s3 >>> 25)) >>> 0;

      s4 = (s4 ^ Math.imul(s3 + s1 + posWeight, 0x9e3779b1)) >>> 0;
      s4 = ((s4 << 15) | (s4 >>> 17)) >>> 0;
    }
  }

  const lanes = [s1, s2, s3, s4];
  let raw = '';
  for (let i = 0; i < 8; i++) {
    const lane = lanes[i % lanes.length];
    const shift = Math.floor(i / lanes.length) * 11;
    const mixed = ((lane >>> shift) ^ (lanes[(i + 1) % lanes.length] >>> (i + 2))) >>> 0;
    raw += KEY_ALPHABET[mixed % KEY_ALPHABET.length];
  }

  return `EGY-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function normalizeActivationKey(input: string): string {
  const cleaned = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = cleaned.startsWith('EGY') ? cleaned.slice(3) : cleaned;
  if (body.length !== 8) return input.trim().toUpperCase();
  return `EGY-${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

export function verifyActivationKeyForDevice(deviceIdInput: string, candidateKey: string): boolean {
  const cleanId = normalizeDeviceId(deviceIdInput);
  if (!cleanId || cleanId.length < 4) return false;

  const expected = generateActivationKeyForDevice(cleanId);
  const actual = normalizeActivationKey(candidateKey);
  if (!expected || actual.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

export function getStoredTrialUsedCount(): number {
  try {
    const raw = localStorage.getItem(TRIAL_USED_STORAGE_KEY);
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0) {
      return Math.min(parsed, MAX_FREE_TRIALS);
    }
  } catch {
    // Ignore storage read error
  }
  return 0;
}

export function saveTrialUsedCount(count: number): number {
  const bounded = Math.max(0, Math.min(Math.trunc(count), MAX_FREE_TRIALS));
  try {
    localStorage.setItem(TRIAL_USED_STORAGE_KEY, String(bounded));
  } catch {
    // Ignore storage write error
  }
  return bounded;
}

export function getStoredActivationKey(): string {
  try {
    return (localStorage.getItem(ACTIVATION_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveStoredActivationKey(key: string): string {
  const normalized = normalizeActivationKey(key);
  try {
    localStorage.setItem(ACTIVATION_KEY_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage write error
  }
  return normalized;
}

export function clearStoredActivationKey(): void {
  try {
    localStorage.removeItem(ACTIVATION_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage remove error
  }
}

export function sanitizeWhatsappPhone(rawPhone: string): string {
  const cleaned = rawPhone.trim().replace(/[^\d+]/g, '');
  return cleaned || DEFAULT_ACTIVATION_WHATSAPP;
}

export function formatWhatsappInternational(rawPhone: string): {
  waDigits: string;
  displayPlus: string;
} {
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) {
    digits = DEFAULT_ACTIVATION_WHATSAPP;
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (/^01\d{9}$/.test(digits)) {
    digits = `2${digits}`;
  } else if (/^1\d{9}$/.test(digits)) {
    digits = `20${digits}`;
  } else if (digits.startsWith('0') && digits.length >= 10) {
    digits = `20${digits.slice(1)}`;
  }
  return {
    waDigits: digits,
    displayPlus: `+${digits}`,
  };
}

export function getStoredActivationWhatsapp(): string {
  try {
    const val = (localStorage.getItem(WHATSAPP_NUMBER_STORAGE_KEY) || '').trim();
    return val ? sanitizeWhatsappPhone(val) : DEFAULT_ACTIVATION_WHATSAPP;
  } catch {
    return DEFAULT_ACTIVATION_WHATSAPP;
  }
}

export function saveStoredActivationWhatsapp(phone: string): string {
  const clean = sanitizeWhatsappPhone(phone);
  try {
    localStorage.setItem(WHATSAPP_NUMBER_STORAGE_KEY, clean);
  } catch {
    // Ignore storage write error
  }
  return clean;
}

export function buildWhatsappActivationMessage(deviceId: string): string {
  return `السلام عليكم، أرغب في تفعيل تطبيق فهرس الدواء المصري. كود جهازي هو: ${normalizeDeviceId(deviceId)}`;
}

export function buildWhatsappActivationUrl(deviceId: string, rawPhone?: string): string {
  const { waDigits } = formatWhatsappInternational(rawPhone || getStoredActivationWhatsapp());
  const msg = buildWhatsappActivationMessage(deviceId);
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
}

export function readLocalLicenseState(): LocalLicenseState {
  const deviceId = getOrCreateDeviceId();
  const usedTrials = getStoredTrialUsedCount();
  const savedKey = getStoredActivationKey();
  const isActivated = Boolean(savedKey && verifyActivationKeyForDevice(deviceId, savedKey));
  const whatsappNumber = getStoredActivationWhatsapp();
  return {
    deviceId,
    usedTrials,
    remainingTrials: Math.max(0, MAX_FREE_TRIALS - usedTrials),
    isActivated,
    activationKey: isActivated ? savedKey : '',
    whatsappNumber,
  };
}

export function resetLocalDeviceTrial(): LocalLicenseState {
  saveTrialUsedCount(0);
  clearStoredActivationKey();
  return readLocalLicenseState();
}

export function sanitizeBlogDownloadUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_BLOG_DOWNLOAD_URL;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Fall back to default official blog URL
  }
  return DEFAULT_BLOG_DOWNLOAD_URL;
}

export function getStoredBlogDownloadUrl(): string {
  try {
    const raw = (localStorage.getItem(BLOG_DOWNLOAD_URL_STORAGE_KEY) || '').trim();
    if (!raw || raw === 'https://magid-nemr.blogspot.com/' || raw === 'https://magid-nemr.blogspot.com') {
      return DEFAULT_BLOG_DOWNLOAD_URL;
    }
    return sanitizeBlogDownloadUrl(raw);
  } catch {
    return DEFAULT_BLOG_DOWNLOAD_URL;
  }
}

export function saveStoredBlogDownloadUrl(url: string): string {
  const safe = sanitizeBlogDownloadUrl(url);
  try {
    localStorage.setItem(BLOG_DOWNLOAD_URL_STORAGE_KEY, safe);
  } catch {
    // Ignore storage write error
  }
  return safe;
}

