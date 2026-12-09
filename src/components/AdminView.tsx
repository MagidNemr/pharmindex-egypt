import React, { useEffect, useState } from 'react';
import {
  Archive,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  DollarSign,
  Download,
  Edit3,
  FileUp,
  GitBranch,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AdminAuthStatus,
  AdminStats,
  BulkImportResult,
  Drug,
  DrugFormPayload,
  GitHubSyncSettings,
  MonetizationSettings,
} from '../types.ts';
import {
  DEFAULT_BLOG_DOWNLOAD_URL,
  MAX_FREE_TRIALS,
  formatWhatsappInternational,
  generateActivationKeyForDevice,
  normalizeDeviceId,
  sanitizeBlogDownloadUrl,
} from '../utils/licensing.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import { loadStaticEgyptianDrugs } from '../utils/staticCatalogFallback.ts';
import { DrugVisual, isCustomDrugImageUrl } from './DrugVisual.tsx';

const STATIC_ADMIN_AUTH_KEY = 'egypt_drug_index_static_admin_auth';

interface StaticAdminAuthRecord {
  username: string;
  salt: string;
  hashHex: string;
}

function readStaticAdminAuth(): StaticAdminAuthRecord | null {
  try {
    const raw = localStorage.getItem(STATIC_ADMIN_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StaticAdminAuthRecord>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hashHex === 'string' &&
      parsed.username &&
      parsed.salt &&
      parsed.hashHex
    ) {
      return parsed as StaticAdminAuthRecord;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function createRandomSaltHex(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashStaticAdminPassword(password: string, salt: string): Promise<string> {
  const input = new TextEncoder().encode(`${salt}:${password}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', input);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    h1 = Math.imul(h1 ^ input[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ input[i], 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

interface AdminViewProps {
  adminToken: string | null;
  adminUsername: string;
  onAdminAuthenticated: (token: string, username: string) => void;
  onAdminLogout: () => void;
  currentDeviceId: string;
  usedTrials: number;
  isActivated: boolean;
  activationWhatsapp: string;
  onActivationWhatsappUpdated: (phone: string) => void;
  blogDownloadUrl: string;
  onBlogDownloadUrlUpdated: (url: string) => void;
  onResetMyDeviceTrial: () => void;
  onCatalogUpdated: () => void;
  onMonetizationUpdated: () => void;
}

const EMPTY_FORM: DrugFormPayload = {
  trade_name_ar: '',
  trade_name_en: '',
  scientific_name: '',
  active_ingredient: '',
  strength: '',
  dosage_form: 'أقراص مغلفة',
  pack_size: '',
  manufacturer: '',
  therapeutic_class: '',
  indications: '',
  dosage_administration: '',
  warnings: '',
  contraindications: '',
  side_effects: '',
  drug_interactions: '',
  price_egp: null,
  price_updated_at: new Date().toISOString().slice(0, 10),
  price_source: 'تسعيرة محدثة وفق هيئة الدواء المصرية EDA',
  barcode: '',
  image_url: '',
  leaflet_pdf_url: '',
  alternatives: [],
  is_verified: 1,
};

export const AdminView: React.FC<AdminViewProps> = ({
  adminToken,
  adminUsername,
  onAdminAuthenticated,
  onAdminLogout,
  currentDeviceId,
  usedTrials,
  isActivated,
  activationWhatsapp,
  onActivationWhatsappUpdated,
  blogDownloadUrl,
  onBlogDownloadUrlUpdated,
  onResetMyDeviceTrial,
  onCatalogUpdated,
  onMonetizationUpdated,
}) => {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const token = adminToken;
  const adminUser = adminUsername;
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [usernameInput, setUsernameInput] = useState('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<'drugs' | 'import' | 'monetization' | 'licensing'>('drugs');
  const [clientDeviceInput, setClientDeviceInput] = useState('');
  const [generatedClientKey, setGeneratedClientKey] = useState('');
  const [copiedGeneratedKey, setCopiedGeneratedKey] = useState(false);
  const [copiedDeliveryMsg, setCopiedDeliveryMsg] = useState(false);
  const [whatsappInput, setWhatsappInput] = useState(activationWhatsapp);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [blogUrlInput, setBlogUrlInput] = useState(blogDownloadUrl || DEFAULT_BLOG_DOWNLOAD_URL);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [drugs, setDrugs] = useState<Drug[]>([]);
  const [filterText, setFilterText] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [importFormat, setImportFormat] = useState<'csv' | 'json'>('json');
  const [importContent, setImportContent] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingSourceZip, setExportingSourceZip] = useState(false);

  const [githubSync, setGithubSync] = useState<GitHubSyncSettings>({
    github_json_url: '',
    last_synced_at: '',
    last_sync_count: 0,
  });
  const [savingGithub, setSavingGithub] = useState(false);
  const [runningGithubSync, setRunningGithubSync] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<DrugFormPayload>(EMPTY_FORM);
  const [savingDrug, setSavingDrug] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  const [photoModalDrug, setPhotoModalDrug] = useState<Drug | null>(null);
  const [photoModalUrl, setPhotoModalUrl] = useState('');
  const [uploadingModalPhoto, setUploadingModalPhoto] = useState(false);
  const [savingModalPhoto, setSavingModalPhoto] = useState(false);

  const [monetization, setMonetization] = useState<MonetizationSettings>({
    ads_enabled: false,
    adsense_client_id: '',
    adsense_slot_home: '',
    adsense_slot_detail: '',
    admob_app_id: '',
    admob_banner_unit_id: '',
    updated_at: '',
  });
  const [savingMonetization, setSavingMonetization] = useState(false);
  const [isStaticHost, setIsStaticHost] = useState(false);

  useEffect(() => {
    setWhatsappInput(activationWhatsapp);
  }, [activationWhatsapp]);

  useEffect(() => {
    setBlogUrlInput(blogDownloadUrl || DEFAULT_BLOG_DOWNLOAD_URL);
  }, [blogDownloadUrl]);

  useEffect(() => {
    fetchApiJson<AdminAuthStatus>('/api/admin/auth-status')
      .then((data) => {
        setAuthStatus(data);
        if (data.username) setUsernameInput(data.username);
      })
      .catch((err) => {
        if (err instanceof StaticHostUnavailableError) {
          setIsStaticHost(true);
          setActiveTab('licensing');
          const staticRec = readStaticAdminAuth();
          if (staticRec) {
            setAuthStatus({ claimed: true, envConfigured: false, username: staticRec.username });
            setUsernameInput(staticRec.username);
          } else {
            setAuthStatus({ claimed: false, envConfigured: false });
          }
          return;
        }
        setAuthError('تعذر التحقق من حالة حساب الإدارة.');
      })
      .finally(() => setAuthLoading(false));
  }, []);

  const loadAdminData = async (bearerToken: string) => {
    setDataLoading(true);
    try {
      if (isStaticHost || bearerToken === 'static-admin-session') {
        const staticDrugs = await loadStaticEgyptianDrugs();
        setDrugs(staticDrugs);
        setStats({
          totalDrugs: staticDrugs.length,
          verifiedCount: staticDrugs.filter((d) => d.is_verified === 1).length,
          withLeafletCount: staticDrugs.filter((d) => Boolean(d.leaflet_pdf_url)).length,
          totalSearches: 0,
          totalScans: 0,
          dosageFormBreakdown: [],
        });
        return;
      }

      const headers = { Authorization: `Bearer ${bearerToken}` };
      const [statsRes, drugsRes, monRes, ghRes, licRes] = await Promise.all([
        fetch('/api/admin/stats', { headers }),
        fetch('/api/drugs'),
        fetch('/api/admin/monetization', { headers }),
        fetch('/api/admin/github-sync', { headers }),
        fetch('/api/license/config'),
      ]);
      if (statsRes.status === 401 || monRes.status === 401 || ghRes.status === 401) {
        onAdminLogout();
        return;
      }
      const statsData = (await statsRes.json()) as AdminStats;
      const drugsData = (await drugsRes.json()) as { drugs: Drug[] };
      const monData = (await monRes.json()) as MonetizationSettings;
      const ghData = (await ghRes.json()) as GitHubSyncSettings;
      if (licRes.ok) {
        const licData = (await licRes.json()) as { activation_whatsapp?: string };
        if (licData.activation_whatsapp) {
          setWhatsappInput(licData.activation_whatsapp);
          onActivationWhatsappUpdated(licData.activation_whatsapp);
        }
      }
      setStats(statsData);
      setDrugs(drugsData.drugs || []);
      setMonetization(monData);
      setGithubSync(ghData);
    } catch {
      setFeedback({ type: 'err', text: 'تعذر تحميل بيانات لوحة الإدارة.' });
    } finally {
      setDataLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      loadAdminData(token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, isStaticHost]);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      if (isStaticHost) {
        const cleanUser = usernameInput.trim() || 'admin';
        if (cleanUser.length < 3 || passwordInput.length < 8) {
          throw new Error('اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل.');
        }
        const salt = createRandomSaltHex();
        const hashHex = await hashStaticAdminPassword(passwordInput, salt);
        try {
          localStorage.setItem(
            STATIC_ADMIN_AUTH_KEY,
            JSON.stringify({ username: cleanUser, salt, hashHex } satisfies StaticAdminAuthRecord)
          );
        } catch {
          // Ignore storage quota or private mode failures
        }
        onAdminAuthenticated('static-admin-session', cleanUser);
        setPasswordInput('');
        setAuthStatus({ claimed: true, envConfigured: false, username: cleanUser });
        setActiveTab('licensing');
        await loadAdminData('static-admin-session');
        return;
      }

      const res = await fetch('/api/admin/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameInput, password: passwordInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل إنشاء حساب الإدارة.');
      onAdminAuthenticated(data.token, data.username);
      setPasswordInput('');
      setAuthStatus({ claimed: true, envConfigured: false, username: data.username });
      await loadAdminData(data.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'حدث خطأ أثناء الإعداد.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      if (isStaticHost) {
        const cleanUser = usernameInput.trim() || 'admin';
        const stored = readStaticAdminAuth();
        if (!stored) {
          throw new Error('لم يتم إعداد كلمة مرور الإدارة على هذا المتصفح بعد.');
        }
        const candidateHash = await hashStaticAdminPassword(passwordInput, stored.salt);
        if (cleanUser !== stored.username || candidateHash !== stored.hashHex) {
          throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
        }
        onAdminAuthenticated('static-admin-session', stored.username);
        setPasswordInput('');
        setActiveTab('licensing');
        await loadAdminData('static-admin-session');
        return;
      }

      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameInput, password: passwordInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'بيانات الدخول غير صحيحة.');
      onAdminAuthenticated(data.token, data.username);
      setPasswordInput('');
      await loadAdminData(data.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'فشل تسجيل الدخول.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGenerateClientKey = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeDeviceId(clientDeviceInput);
    if (!clean || clean.length < 4) {
      setFeedback({ type: 'err', text: 'يرجى إدخال كود جهاز العميل بشكل صحيح (مثال: NMR-4829A).' });
      return;
    }
    const key = generateActivationKeyForDevice(clean);
    setClientDeviceInput(clean);
    setGeneratedClientKey(key);
    setCopiedGeneratedKey(false);
    setCopiedDeliveryMsg(false);
    setFeedback({ type: 'ok', text: `تم توليد مفتاح التفعيل المرتبط بكود الجهاز ${clean} بنجاح.` });
  };

  const handleSaveActivationWhatsapp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const cleaned = whatsappInput.trim();
    if (!cleaned) {
      setFeedback({ type: 'err', text: 'يرجى إدخال رقم واتساب صحيح.' });
      return;
    }
    setSavingWhatsapp(true);
    setFeedback(null);
    try {
      if (isStaticHost || token === 'static-admin-session') {
        onActivationWhatsappUpdated(cleaned);
        setWhatsappInput(cleaned);
        setFeedback({
          type: 'ok',
          text: `تم حفظ رقم واتساب التفعيل (${cleaned}) مباشرة في المتصفح بنجاح.`,
        });
        return;
      }

      const data = await fetchApiJson<{ activation_whatsapp: string }>('/api/admin/license/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activation_whatsapp: cleaned }),
      });
      onActivationWhatsappUpdated(data.activation_whatsapp);
      setWhatsappInput(data.activation_whatsapp);
      setFeedback({ type: 'ok', text: `تم تحديث رقم واتساب التفعيل إلى ${data.activation_whatsapp} بنجاح.` });
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        onActivationWhatsappUpdated(cleaned);
        setWhatsappInput(cleaned);
        setFeedback({
          type: 'ok',
          text: `تم حفظ رقم واتساب التفعيل (${cleaned}) في المتصفح بنجاح.`,
        });
        return;
      }
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر حفظ رقم الواتساب.' });
    } finally {
      setSavingWhatsapp(false);
    }
  };

  const handleSaveBlogDownloadUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeBlogDownloadUrl(blogUrlInput);
    onBlogDownloadUrlUpdated(cleaned);
    setBlogUrlInput(cleaned);
    setFeedback({
      type: 'ok',
      text: `تم حفظ رابط تحميل التطبيق بمدونة النمر للمعلوميات (${cleaned}) بنجاح.`,
    });
  };

  const handleFileUpload = async (file: File, target: 'image' | 'pdf') => {
    if (!token) return;
    if (target === 'image') setUploadingImage(true);
    else setUploadingPdf(true);
    setFeedback(null);

    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل رفع الملف.');
      if (target === 'image') {
        setForm((prev) => ({ ...prev, image_url: data.url }));
      } else {
        setForm((prev) => ({ ...prev, leaflet_pdf_url: data.url }));
      }
      setFeedback({ type: 'ok', text: target === 'image' ? 'تم رفع صورة الدواء بنجاح.' : 'تم رفع ملف النشرة PDF بنجاح.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر رفع الملف.' });
    } finally {
      setUploadingImage(false);
      setUploadingPdf(false);
    }
  };

  const handleSaveDrug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingDrug(true);
    setFeedback(null);

    try {
      const url = editingId ? `/api/admin/drugs/${editingId}` : '/api/admin/drugs';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ بيانات الدواء.');

      setFeedback({ type: 'ok', text: editingId ? 'تم تحديث الدواء بنجاح.' : 'تمت إضافة الدواء بنجاح.' });
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadAdminData(token);
      onCatalogUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل الحفظ.' });
    } finally {
      setSavingDrug(false);
    }
  };

  const handleDeleteDrug = async (drug: Drug) => {
    if (!token) return;
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/drugs/${drug.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الحذف.');
      setFeedback({ type: 'ok', text: `تم حذف «${drug.trade_name_ar}» من الفهرس.` });
      await loadAdminData(token);
      onCatalogUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر الحذف.' });
    }
  };

  const handleSaveMonetization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingMonetization(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/monetization', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(monetization),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل حفظ إعدادات الأرباح.');
      setMonetization(data);
      setFeedback({ type: 'ok', text: 'تم تحديث إعدادات AdSense وAdMob وتحديث ملف /ads.txt.' });
      onMonetizationUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'حدث خطأ أثناء الحفظ.' });
    } finally {
      setSavingMonetization(false);
    }
  };

  const handleImportFileSelect = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const trimmed = text.trim();
      if (file.name.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
        setImportFormat('json');
      } else {
        setImportFormat('csv');
      }
      setImportContent(text);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleDownloadSampleCsv = () => {
    const csvHeader =
      'name_ar,name_en,active_ingredient,dosage_form,price_egp,category,alternatives';
    const sampleRow =
      '"بانادول اكسترا","Panadol Extra","Paracetamol 500mg + Caffeine 65mg","أقراص (24 قرص)",58.0,"مسكن للآلام وخافض للحرارة","Abimol Extra|Adol Extra|Paramol"';
    const blob = new Blob(['\uFEFF' + csvHeader + '\n' + sampleRow + '\n'], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'egypt_drugs_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSampleJson = () => {
    const sample = [
      {
        id: 1,
        name_en: 'Panadol Extra',
        name_ar: 'بانادول اكسترا',
        active_ingredient: 'Paracetamol 500mg + Caffeine 65mg',
        dosage_form: 'أقراص (24 قرص)',
        price_egp: 58.0,
        category: 'مسكن للآلام وخافض للحرارة',
        alternatives: ['Abimol Extra', 'Adol Extra', 'Paramol'],
      },
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'egypt_drugs_template.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = async () => {
    if (!token) return;
    setExportingJson(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/export-json', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('تعذر تصدير ملف JSON.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'egypt_drugs.json';
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({ type: 'ok', text: 'تم تصدير ملف egypt_drugs.json بنجاح لرفعه إلى مستودع GitHub.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل تصدير JSON.' });
    } finally {
      setExportingJson(false);
    }
  };

  const handleExportSourceZip = async () => {
    if (!token) return;
    setExportingSourceZip(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/export-source-zip', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error((errData as { error?: string }).error || 'تعذر إنشاء ملف ZIP للكود المصدري.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'egyptian-drug-index-source.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({
        type: 'ok',
        text: 'تم تجهيز وتحميل أرشيف الكود المصدري للمشروع (egyptian-drug-index-source.zip) بنجاح.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل تحميل الكود المصدري.' });
    } finally {
      setExportingSourceZip(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setImporting(true);
    setFeedback(null);
    setImportResult(null);
    try {
      const res = await fetch('/api/admin/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ format: importFormat, content: importContent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الاستيراد الجماعي.');
      const result = data as BulkImportResult;
      setImportResult(result);
      setFeedback({
        type: 'ok',
        text: `اكتمل الاستيراد: تمت إضافة ${result.inserted} دواء جديد وتحديث ${result.updated} دواء.`,
      });
      await loadAdminData(token);
      onCatalogUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر تنفيذ الاستيراد الجماعي.' });
    } finally {
      setImporting(false);
    }
  };

  const handleSaveGithubUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingGithub(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/github-sync', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ github_json_url: githubSync.github_json_url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ رابط GitHub.');
      setGithubSync(data as GitHubSyncSettings);
      setFeedback({ type: 'ok', text: 'تم حفظ رابط ملف الأدوية على GitHub.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل حفظ الرابط.' });
    } finally {
      setSavingGithub(false);
    }
  };

  const handleRunGithubSync = async () => {
    if (!token) return;
    setRunningGithubSync(true);
    setFeedback(null);
    setImportResult(null);
    try {
      const res = await fetch('/api/admin/github-sync/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ github_json_url: githubSync.github_json_url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشلت المزامنة مع GitHub.');
      const payload = data as { result: BulkImportResult; syncState: GitHubSyncSettings };
      setGithubSync(payload.syncState);
      setImportResult(payload.result);
      setFeedback({
        type: 'ok',
        text: `تمت المزامنة من GitHub: ${payload.result.inserted} جديد، ${payload.result.updated} محدّث.`,
      });
      await loadAdminData(token);
      onCatalogUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر جلب البيانات من GitHub.' });
    } finally {
      setRunningGithubSync(false);
    }
  };

  const startEditDrug = (d: Drug) => {
    setEditingId(d.id);
    setForm({
      trade_name_ar: d.trade_name_ar,
      trade_name_en: d.trade_name_en,
      scientific_name: d.scientific_name,
      active_ingredient: d.active_ingredient,
      strength: d.strength,
      dosage_form: d.dosage_form,
      pack_size: d.pack_size,
      manufacturer: d.manufacturer,
      therapeutic_class: d.therapeutic_class,
      indications: d.indications,
      dosage_administration: d.dosage_administration,
      warnings: d.warnings,
      contraindications: d.contraindications,
      side_effects: d.side_effects,
      drug_interactions: d.drug_interactions,
      price_egp: d.price_egp,
      price_updated_at: d.price_updated_at,
      price_source: d.price_source,
      barcode: d.barcode,
      image_url: d.image_url,
      leaflet_pdf_url: d.leaflet_pdf_url,
      alternatives: Array.isArray(d.alternatives) ? d.alternatives : [],
      is_verified: d.is_verified,
    });
    setShowForm(true);
  };

  const openPhotoModal = (d: Drug) => {
    setPhotoModalDrug(d);
    setPhotoModalUrl(isCustomDrugImageUrl(d.image_url) ? d.image_url : '');
  };

  const handleModalPhotoUpload = async (file: File) => {
    if (!token) return;
    setUploadingModalPhoto(true);
    setFeedback(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل رفع الصورة.');
      setPhotoModalUrl(data.url);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر رفع الصورة.' });
    } finally {
      setUploadingModalPhoto(false);
    }
  };

  const handleSaveModalPhoto = async (overrideUrl?: string) => {
    if (!token || !photoModalDrug) return;
    const targetUrl = overrideUrl !== undefined ? overrideUrl : photoModalUrl.trim();
    setSavingModalPhoto(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/drugs/${photoModalDrug.id}/image`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ image_url: targetUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ صورة العبوة.');
      setFeedback({
        type: 'ok',
        text: targetUrl
          ? `تم تحديث صورة علبة ${photoModalDrug.trade_name_ar} في قاعدة البيانات.`
          : `تمت إعادة ${photoModalDrug.trade_name_ar} للتصميم البصري التلقائي حسب الشكل الدوائي.`,
      });
      setPhotoModalDrug(null);
      await loadAdminData(token);
      onCatalogUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر تحديث الصورة.' });
    } finally {
      setSavingModalPhoto(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-500">
        <Loader2 className="ml-2 h-5 w-5 animate-spin text-teal-700" />
        <span>جاري التحقق من أمان لوحة الإدارة...</span>
      </div>
    );
  }

  // Unauthenticated View: First-Run Claim OR Login (Works on both Node/Express and Static Hosting)
  if (!token) {
    const needsClaim = authStatus && !authStatus.claimed && !authStatus.envConfigured;
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {needsClaim ? 'إعداد حساب الإدارة لأول مرة' : 'تسجيل دخول الإدارة'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {needsClaim
                ? isStaticHost
                  ? 'أنشئ كلمة مرور المدير لحماية مولّد مفاتيح التفعيل وإعدادات المتصفح.'
                  : 'أنشئ بيانات المشرف الأولى لتأمين قاعدة البيانات ولوحة التحكم.'
                : isStaticHost
                  ? 'أدخل كلمة مرور الإدارة لفتح مولّد مفاتيح التفعيل وإدارة التجربة.'
                  : 'أدخل بيانات الإدارة لإدارة الأدوية والأسعار والنشرات والإعلانات.'}
            </p>
          </div>
        </div>

        <form onSubmit={needsClaim ? handleClaim : handleLogin} className="mt-6 space-y-4">
          {!authStatus?.envConfigured && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم المستخدم
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                dir="ltr"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {authStatus?.envConfigured ? 'رمز الدخول (ADMIN_PASSCODE)' : 'كلمة المرور (8 أحرف على الأقل)'}
            </label>
            <input
              type="password"
              required
              minLength={needsClaim ? 8 : 1}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              dir="ltr"
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {authError && (
            <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={authSubmitting}
            className="btn-3d-royal flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60"
          >
            {authSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{needsClaim ? 'تأمين الحساب والدخول' : 'تسجيل الدخول'}</span>
          </button>

          {isStaticHost && !needsClaim && (
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem(STATIC_ADMIN_AUTH_KEY);
                } catch {
                  // Ignore storage restrictions
                }
                setAuthStatus({ claimed: false, envConfigured: false });
                setAuthError(null);
                setPasswordInput('');
              }}
              className="w-full text-center text-[11px] font-semibold text-slate-500 hover:text-teal-700 dark:text-slate-400"
            >
              إعادة تعيين كلمة مرور الإدارة المحلية في هذا المتصفح
            </button>
          )}
        </form>
      </div>
    );
  }

  const filteredDrugs = drugs.filter((d) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      d.trade_name_ar.toLowerCase().includes(q) ||
      d.trade_name_en.toLowerCase().includes(q) ||
      d.active_ingredient.toLowerCase().includes(q) ||
      d.manufacturer.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Admin Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            لوحة إدارة فهرس الدواء المصري
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            مسجّل الدخول: <strong className="text-slate-800 dark:text-slate-200">{adminUser}</strong> · تحكم كامل في الأدوية والأسعار والنشرات وإعدادات الإعلانات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('drugs')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'drugs'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              إدارة الأدوية
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('licensing')}
              className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'licensing'
                  ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-900 dark:text-teal-300'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>التفعيل والتراخيص</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'import'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              استيراد جماعي و GitHub
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('monetization')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'monetization'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              الأرباح (AdSense / AdMob)
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportSourceZip}
            disabled={exportingSourceZip}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
          >
            {exportingSourceZip ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
            <span>تحميل الكود المصدري (ZIP)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onAdminLogout();
              setPasswordInput('');
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <LogOut className="h-4 w-4" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Real Stats Strip */}
      {stats && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">إجمالي الأدوية المسجلة</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">{stats.totalDrugs}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">أدوية موثقة المصدر</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-teal-700 dark:text-teal-400">{stats.verifiedCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">نشرات PDF مرفوعة</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">{stats.withLeafletCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">عمليات البحث / المسح</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {stats.totalSearches} / {stats.totalScans}
            </p>
          </div>
        </div>
      )}

      {isStaticHost && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs leading-relaxed text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <strong>وضع المتصفح المباشر:</strong> تبويب <strong>«التفعيل والتراخيص»</strong> (توليد مفاتيح العملاء المرتبطة بكود الجهاز، إعادة ضبط التجربة، وتحديث رقم واتساب التفعيل) يعمل بالكامل مباشرة من المتصفح.
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3.5 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {activeTab === 'drugs' ? (
        <div className="space-y-6">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="تصفية جدول الأدوية..."
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm sm:w-80 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm(EMPTY_FORM);
                setShowForm((s) => !s);
              }}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>{showForm && !editingId ? 'إغلاق النموذج' : 'إضافة دواء جديد'}</span>
            </button>
          </div>

          {/* Add / Edit Drug Form */}
          {showForm && (
            <form
              onSubmit={handleSaveDrug}
              className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {editingId ? 'تعديل بيانات الدواء' : 'إضافة مستحضر دوائي جديد'}
              </h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">الاسم التجاري (عربي) *</label>
                  <input
                    required
                    value={form.trade_name_ar}
                    onChange={(e) => setForm({ ...form, trade_name_ar: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الاسم التجاري (إنجليزي) *</label>
                  <input
                    required
                    dir="ltr"
                    value={form.trade_name_en}
                    onChange={(e) => setForm({ ...form, trade_name_en: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الاسم العلمي</label>
                  <input
                    dir="ltr"
                    value={form.scientific_name}
                    onChange={(e) => setForm({ ...form, scientific_name: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">المادة الفعالة *</label>
                  <input
                    required
                    dir="ltr"
                    value={form.active_ingredient}
                    onChange={(e) => setForm({ ...form, active_ingredient: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">التركيز</label>
                  <input
                    dir="ltr"
                    value={form.strength}
                    onChange={(e) => setForm({ ...form, strength: e.target.value })}
                    placeholder="500 mg"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الشكل الدوائي *</label>
                  <input
                    required
                    value={form.dosage_form}
                    onChange={(e) => setForm({ ...form, dosage_form: e.target.value })}
                    placeholder="أقراص (24 قرص)"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">حجم العبوة</label>
                  <input
                    value={form.pack_size}
                    onChange={(e) => setForm({ ...form, pack_size: e.target.value })}
                    placeholder="عبوة 20 قرصاً"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الشركة المصنعة</label>
                  <input
                    value={form.manufacturer}
                    onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">التصنيف (Category)</label>
                  <input
                    value={form.therapeutic_class}
                    onChange={(e) => setForm({ ...form, therapeutic_class: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">السعر الرسمي (ج.م)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={form.price_egp ?? ''}
                    onChange={(e) =>
                      setForm({ ...form, price_egp: e.target.value === '' ? null : Number(e.target.value) })
                    }
                    className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">تاريخ تحديث السعر</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={form.price_updated_at}
                    onChange={(e) => setForm({ ...form, price_updated_at: e.target.value })}
                    className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الباركود (EAN-13 / GTIN)</label>
                  <input
                    dir="ltr"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="622..."
                    className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="mb-1 block text-xs font-semibold">البدائل (alternatives — مفصولة بفاصلة)</label>
                  <input
                    dir="ltr"
                    value={(form.alternatives || []).join(', ')}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        alternatives: e.target.value
                          .split(/[,،|;]/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Abimol Extra, Adol Extra, Paramol"
                    className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">مصدر التسعيرة</label>
                <input
                  value={form.price_source}
                  onChange={(e) => setForm({ ...form, price_source: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {/* Image & PDF Uploaders */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold">صورة علبة الدواء الحقيقية (اختياري)</label>
                    <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                      {isCustomDrugImageUrl(form.image_url) ? 'صورة مخصصة' : 'تصميم تلقائي حسب الشكل الدوائي'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                    <DrugVisual
                      imageUrl={form.image_url}
                      dosageForm={form.dosage_form}
                      alt={form.trade_name_ar || 'معاينة الدواء'}
                      size="thumb"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                      {uploadingImage ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                      <span>رفع صورة</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFileUpload(f, 'image');
                        }}
                      />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                      <Camera className="h-4 w-4" />
                      <span>تصوير العبوة</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFileUpload(f, 'image');
                        }}
                      />
                    </label>
                    {isCustomDrugImageUrl(form.image_url) && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, image_url: '' })}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة التصميم التلقائي</span>
                      </button>
                    )}
                  </div>
                  <input
                    dir="ltr"
                    value={form.image_url}
                    onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    placeholder="اتركه فارغاً للتصميم التلقائي أو الصق رابط صورة https://... أو /uploads/..."
                    className="mt-2.5 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <label className="block text-xs font-semibold">النشرة الداخلية (PDF)</label>
                  <div className="mt-2 flex items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                      {uploadingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                      <span>رفع PDF</span>
                      <input
                        type="file"
                        accept="application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFileUpload(f, 'pdf');
                        }}
                      />
                    </label>
                    <input
                      dir="ltr"
                      value={form.leaflet_pdf_url}
                      onChange={(e) => setForm({ ...form, leaflet_pdf_url: e.target.value })}
                      placeholder="/uploads/..."
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              {/* Clinical Textareas */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold">دواعي الاستعمال</label>
                  <textarea
                    rows={3}
                    value={form.indications}
                    onChange={(e) => setForm({ ...form, indications: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الجرعات المعتمدة</label>
                  <textarea
                    rows={3}
                    value={form.dosage_administration}
                    onChange={(e) => setForm({ ...form, dosage_administration: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">التحذيرات والاحتياطات</label>
                  <textarea
                    rows={3}
                    value={form.warnings}
                    onChange={(e) => setForm({ ...form, warnings: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">موانع الاستعمال</label>
                  <textarea
                    rows={3}
                    value={form.contraindications}
                    onChange={(e) => setForm({ ...form, contraindications: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الآثار الجانبية</label>
                  <textarea
                    rows={3}
                    value={form.side_effects}
                    onChange={(e) => setForm({ ...form, side_effects: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">التداخلات الدوائية</label>
                  <textarea
                    rows={3}
                    value={form.drug_interactions}
                    onChange={(e) => setForm({ ...form, drug_interactions: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingDrug}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingDrug && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{editingId ? 'حفظ التعديلات' : 'إضافة إلى القاعدة'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Drugs Data Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {dataLoading ? (
              <div className="p-8 text-center text-sm text-slate-500">جاري تحميل السجلات...</div>
            ) : (
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">الاسم التجاري</th>
                    <th className="px-4 py-3 font-semibold">المادة الفعالة والتركيز</th>
                    <th className="px-4 py-3 font-semibold">الشركة</th>
                    <th className="px-4 py-3 font-semibold">السعر (ج.م)</th>
                    <th className="px-4 py-3 font-semibold">تحديث السعر</th>
                    <th className="px-4 py-3 font-semibold">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDrugs.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <DrugVisual
                            imageUrl={d.image_url}
                            dosageForm={d.dosage_form}
                            alt={d.trade_name_ar}
                            size="thumb"
                          />
                          <div>
                            <p className="font-bold text-slate-900 dark:text-white">{d.trade_name_ar}</p>
                            <p className="font-mono-num text-xs text-slate-500" dir="ltr">{d.trade_name_en}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {d.scientific_name} · <span className="font-mono-num">{d.strength}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{d.manufacturer}</td>
                      <td className="font-mono-num px-4 py-3 font-bold text-teal-700 dark:text-teal-400">
                        {d.price_egp !== null ? `${d.price_egp.toFixed(2)}` : '—'}
                      </td>
                      <td className="font-mono-num px-4 py-3 text-xs text-slate-500">{d.price_updated_at}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openPhotoModal(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            <span>تحديث الصورة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditDrug(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDrug(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : activeTab === 'import' ? (
        <div className="space-y-6">
          {/* Bulk Import Card */}
          <form
            onSubmit={handleBulkImport}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="mt-1 h-5 w-5 text-teal-700 dark:text-teal-400" />
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    الاستيراد الجماعي للأدوية المصرية (CSV / JSON)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    أضف أو حدّث مئات الأدوية المصرية وأسعارها بالجنيه دفعة واحدة عبر لصق الجدول أو رفع ملف CSV أو JSON (حتى 2000 صنف في الدفعة).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSampleJson}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>نموذج JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSampleCsv}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>نموذج CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  disabled={exportingJson}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                >
                  {exportingJson ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>تصدير egypt_drugs.json</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">صيغة البيانات:</span>
                <button
                  type="button"
                  onClick={() => setImportFormat('json')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    importFormat === 'json'
                      ? 'bg-teal-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  JSON (مصفوفة أدوية)
                </button>
                <button
                  type="button"
                  onClick={() => setImportFormat('csv')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    importFormat === 'csv'
                      ? 'bg-teal-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  CSV (جداول Excel)
                </button>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <UploadCloud className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>رفع ملف (.json أو .csv)</span>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFileSelect(f);
                  }}
                />
              </label>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الصق محتوى JSON أو CSV هنا (يدعم حقول name_en, name_ar, active_ingredient, dosage_form, price_egp, category, alternatives تلقائياً):
              </label>
              <textarea
                rows={9}
                dir="ltr"
                value={importContent}
                onChange={(e) => {
                  const val = e.target.value;
                  const t = val.trim();
                  if (t.startsWith('[') || t.startsWith('{')) setImportFormat('json');
                  setImportContent(val);
                }}
                placeholder={
                  importFormat === 'csv'
                    ? 'name_ar,name_en,active_ingredient,dosage_form,price_egp,category,alternatives\n"بانادول اكسترا","Panadol Extra","Paracetamol 500mg + Caffeine 65mg","أقراص (24 قرص)",58.0,"مسكن للآلام وخافض للحرارة","Abimol Extra|Adol Extra|Paramol"'
                    : '[\n  {\n    "id": 1,\n    "name_en": "Panadol Extra",\n    "name_ar": "بانادول اكسترا",\n    "active_ingredient": "Paracetamol 500mg + Caffeine 65mg",\n    "dosage_form": "أقراص (24 قرص)",\n    "price_egp": 58.0,\n    "category": "مسكن للآلام وخافض للحرارة",\n    "alternatives": ["Abimol Extra", "Adol Extra", "Paramol"]\n  }\n]'
                }
                className="font-mono-num w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-xs text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {importResult && (
              <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs dark:border-teal-900 dark:bg-teal-950/40">
                <div className="flex flex-wrap gap-4 font-semibold text-teal-900 dark:text-teal-200">
                  <span>تمت الإضافة: {importResult.inserted}</span>
                  <span>تم التحديث: {importResult.updated}</span>
                  <span>تم التخطي: {importResult.skipped}</span>
                </div>
                {importResult.errors.length > 0 && (
                  <ul className="max-h-28 list-inside list-disc overflow-y-auto text-red-700 dark:text-red-300">
                    {importResult.errors.map((errMsg, idx) => (
                      <li key={idx}>{errMsg}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={importing || !importContent.trim()}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                <span>بدء الاستيراد الجماعي</span>
              </button>
            </div>
          </form>

          {/* GitHub JSON Sync Card */}
          <form
            onSubmit={handleSaveGithubUrl}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start gap-3">
              <GitBranch className="mt-1 h-5 w-5 text-teal-700 dark:text-teal-400" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  ربط ومزامنة ملف الأدوية المصرية عبر GitHub JSON
                </h2>
                <p className="mt-1 text-xs leading-6 text-slate-500 dark:text-slate-400">
                  تُحفظ نسخة متزامنة محلياً في <code className="font-mono-num">data/egypt_drugs.json</code> بعد كل تعديل. يمكنك رفعها إلى مستودع GitHub وإدخال رابط <code className="font-mono-num">raw.githubusercontent.com</code> لتحديث الأسعار والبدائل المصرية بضغطة زر.
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رابط ملف JSON على GitHub (HTTPS Raw URL)
              </label>
              <input
                type="url"
                dir="ltr"
                value={githubSync.github_json_url}
                onChange={(e) => setGithubSync({ ...githubSync, github_json_url: e.target.value })}
                placeholder="https://raw.githubusercontent.com/username/egypt-drugs/main/egypt_drugs.json"
                className="font-mono-num h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {githubSync.last_synced_at && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                آخر مزامنة ناجحة:{' '}
                <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                  {new Date(githubSync.last_synced_at).toLocaleString('ar-EG')}
                </span>{' '}
                · عدد الأصناف المتزامنة: <strong className="font-mono-num">{githubSync.last_sync_count}</strong>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="submit"
                disabled={savingGithub}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {savingGithub && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>حفظ الرابط</span>
              </button>
              <button
                type="button"
                onClick={handleRunGithubSync}
                disabled={runningGithubSync || !githubSync.github_json_url.trim()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {runningGithubSync ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                <span>مزامنة الآن من GitHub</span>
              </button>
            </div>
          </form>
        </div>
      ) : activeTab === 'licensing' ? (
        /* Device Licensing, Key Generator, Trial Reset & Activation WhatsApp Number */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Card 1: Generate Device-Bound Activation Key for a Client */}
          <form
            onSubmit={handleGenerateClientKey}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  توليد مفتاح تفعيل لعميل
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  أدخل كود الجهاز (Device ID) الذي أرسله العميل عبر واتساب لتوليد مفتاح تفعيل مشفّر لا يعمل إلا على جهازه فقط.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  كود جهاز العميل (Device ID)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setClientDeviceInput(currentDeviceId);
                    setGeneratedClientKey('');
                  }}
                  className="text-[11px] font-bold text-teal-700 hover:underline dark:text-teal-400"
                >
                  استخدام كود هذا الجهاز ({currentDeviceId})
                </button>
              </div>
              <input
                type="text"
                dir="ltr"
                value={clientDeviceInput}
                onChange={(e) => {
                  setClientDeviceInput(e.target.value.toUpperCase());
                  setGeneratedClientKey('');
                }}
                placeholder="NMR-4829A"
                className="font-mono-num h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-center text-base font-bold tracking-wider text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <button
              type="submit"
              className="btn-3d-royal inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-xs font-extrabold"
            >
              <KeyRound className="h-4 w-4" />
              <span>توليد مفتاح التفعيل</span>
            </button>

            {generatedClientKey && (
              <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-800 dark:bg-emerald-950/40">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      مفتاح التفعيل الصادر للجهاز ({clientDeviceInput}):
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono-num mt-1 text-xl font-extrabold tracking-widest text-slate-900 dark:text-white"
                    >
                      {generatedClientKey}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(generatedClientKey);
                        setCopiedGeneratedKey(true);
                        setTimeout(() => setCopiedGeneratedKey(false), 2200);
                      }
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                  >
                    {copiedGeneratedKey ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedGeneratedKey ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    const deliveryMsg = `تم تفعيل تطبيق «فهرس الدواء المصري» لجهازك (${clientDeviceInput}).\nمفتاح التفعيل الخاص بك هو: ${generatedClientKey}`;
                    if (navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(deliveryMsg);
                      setCopiedDeliveryMsg(true);
                      setTimeout(() => setCopiedDeliveryMsg(false), 2200);
                    }
                  }}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white/80 text-xs font-semibold text-emerald-800 hover:bg-white dark:border-emerald-800 dark:bg-slate-900/80 dark:text-emerald-300"
                >
                  {copiedDeliveryMsg ? <Check className="h-3.5 w-3.5" /> : <MessageCircle className="h-3.5 w-3.5" />}
                  <span>{copiedDeliveryMsg ? 'تم نسخ رسالة التسليم للعميل!' : 'نسخ رسالة الرد للعميل على واتساب'}</span>
                </button>
              </div>
            )}
          </form>

          {/* Card 2: Trial Reset Testing Tool + Editable Activation WhatsApp Number */}
          <div className="space-y-6">
            {/* Local Trial Reset Card */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    إعادة ضبط عداد التجربة على جهازي
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    استخدم هذه الأداة لاختبار دورة التجربة المحدودة (3 محاولات) وقفل التفعيل على متصفحك الحالي وإعادة العداد إلى الصفر.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center text-xs dark:border-slate-800 dark:bg-slate-950">
                <div>
                  <p className="text-[11px] text-slate-500">كود جهازك</p>
                  <p className="font-mono-num mt-0.5 font-bold text-slate-900 dark:text-white" dir="ltr">
                    {currentDeviceId}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">المستخدم / الحد</p>
                  <p className="font-mono-num mt-0.5 font-bold text-teal-700 dark:text-teal-300" dir="ltr">
                    {usedTrials} / {MAX_FREE_TRIALS}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">حالة الترخيص</p>
                  <p className="mt-0.5 font-bold text-slate-900 dark:text-white">
                    {isActivated ? 'مفعّل' : 'تجريبي'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onResetMyDeviceTrial();
                  setFeedback({
                    type: 'ok',
                    text: 'تمت إعادة ضبط عداد التجربة المحدودة على جهازك (3/3 محاولات) وإلغاء التفعيل المحلي للاختبار.',
                  });
                }}
                className="btn-3d-amber inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-xs font-extrabold"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة ضبط عداد التجربة على جهازي</span>
              </button>
            </div>

            {/* Editable Activation WhatsApp Number */}
            <form
              onSubmit={handleSaveActivationWhatsapp}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    رقم واتساب التفعيل
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    الرقم الذي يفتح عند ضغط المستخدم على «طلب التفعيل عبر واتساب». الرقم الحالي دولياً:{' '}
                    <strong className="font-mono-num text-emerald-700 dark:text-emerald-400" dir="ltr">
                      {formatWhatsappInternational(whatsappInput).displayPlus}
                    </strong>
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  رقم الواتساب (مثال: 01283450627 أو +201283450627)
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  value={whatsappInput}
                  onChange={(e) => setWhatsappInput(e.target.value)}
                  placeholder="01283450627"
                  className="font-mono-num h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm font-bold text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingWhatsapp}
                className="btn-3d-emerald inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-xs font-extrabold disabled:opacity-60"
              >
                {savingWhatsapp && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>حفظ رقم واتساب التفعيل</span>
              </button>
            </form>

            {/* Editable Alnemr Blog APK Download Article URL */}
            <form
              onSubmit={handleSaveBlogDownloadUrl}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    رابط تحميل التطبيق (مدونة النمر للمعلوميات)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    الرابط الذي ينتقل إليه الزائر عند الضغط على زر تحميل التطبيق APK في الشريط العلوي أو إشعار الموبايل.
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  رابط مقال التحميل في المدونة
                </label>
                <input
                  type="url"
                  dir="ltr"
                  required
                  value={blogUrlInput}
                  onChange={(e) => setBlogUrlInput(e.target.value)}
                  placeholder="https://magid-nemr.blogspot.com/2026/12/blog-post_08.html"
                  className="font-mono-num h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-xs font-bold text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                className="btn-3d-royal inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-xs font-extrabold"
              >
                <Check className="h-4 w-4" />
                <span>حفظ رابط مقال التحميل</span>
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Monetization Settings Tab */
        <form
          onSubmit={handleSaveMonetization}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <DollarSign className="mt-1 h-5 w-5 text-teal-700 dark:text-teal-400" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  إعدادات تحقيق الأرباح (Google AdSense & AdMob)
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  أدخل معرفات الناشر لتفعيل المساحات الإعلانية في الموقع وملف /ads.txt وتصدير إعدادات AdMob لتطبيق Android.
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={monetization.ads_enabled}
                onChange={(e) => setMonetization({ ...monetization, ads_enabled: e.target.checked })}
                className="h-4 w-4 accent-teal-700"
              />
              <span>تفعيل عرض الإعلانات</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">معرف ناشر AdSense (Client ID)</label>
              <input
                dir="ltr"
                value={monetization.adsense_client_id}
                onChange={(e) => setMonetization({ ...monetization, adsense_client_id: e.target.value })}
                placeholder="ca-pub-xxxxxxxxxxxxxxxx"
                className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">AdSense Slot (أعلى وأسفل الفهرس الرئيسي)</label>
              <input
                dir="ltr"
                value={monetization.adsense_slot_home}
                onChange={(e) => setMonetization({ ...monetization, adsense_slot_home: e.target.value })}
                placeholder="1234567890"
                className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">AdSense Slot (أسفل القائمة وصفحة التفاصيل)</label>
              <input
                dir="ltr"
                value={monetization.adsense_slot_detail}
                onChange={(e) => setMonetization({ ...monetization, adsense_slot_detail: e.target.value })}
                placeholder="0987654321"
                className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">AdMob App ID (لتغليف Android APK)</label>
              <input
                dir="ltr"
                value={monetization.admob_app_id}
                onChange={(e) => setMonetization({ ...monetization, admob_app_id: e.target.value })}
                placeholder="ca-app-pub-xxxxxxxxxxxxxxxx~yyyyyyyyyy"
                className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">AdMob Banner Ad Unit ID</label>
              <input
                dir="ltr"
                value={monetization.admob_banner_unit_id}
                onChange={(e) => setMonetization({ ...monetization, admob_banner_unit_id: e.target.value })}
                placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/zzzzzzzzzz"
                className="font-mono-num h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-6 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>ضوابط الامتثال لسياسات AdSense وAdMob للمحتوى الطبي:</span>
            </div>
            <ul className="mt-2 list-inside list-disc space-y-1">
              <li>تُعرض الإعلانات في مواضع مخصصة فقط مع تسمية واضحة «إعلان» ولا تغطي التحذيرات الطبية أو شاشة الكاميرا.</li>
              <li>لا تُعرض أي إعلانات في صفحات الإدارة أو تسجيل الدخول أو صفحات الخطأ.</li>
              <li>نقطة <code className="font-mono-num">/ads.txt</code> تُحدّث تلقائياً فور حفظ معرف الناشر أعلاه.</li>
            </ul>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingMonetization}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {savingMonetization && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>حفظ إعدادات الإعلانات</span>
            </button>
          </div>
        </form>
      )}

      {/* Quick Package Image Updater Modal */}
      {photoModalDrug && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`تحديث صورة علبة ${photoModalDrug.trade_name_ar}`}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-slate-950/65 p-3 backdrop-blur-xs"
        >
          <div className="mx-auto w-[94vw] max-w-lg overflow-x-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  تحديث صورة علبة الدواء
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {photoModalDrug.trade_name_ar} · <span className="font-mono-num" dir="ltr">{photoModalDrug.trade_name_en}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModalDrug(null)}
                aria-label="إغلاق"
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Live Visual Preview */}
              <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                <DrugVisual
                  imageUrl={photoModalUrl}
                  dosageForm={photoModalDrug.dosage_form}
                  alt={photoModalDrug.trade_name_ar}
                  size="detail"
                />
              </div>

              {/* Upload or Camera Buttons */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {uploadingModalPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4 text-teal-700 dark:text-teal-400" />}
                  <span>رفع صورة من الجهاز</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleModalPhotoUpload(f);
                    }}
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                  {uploadingModalPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  <span>تصوير بالكاميرا</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleModalPhotoUpload(f);
                    }}
                  />
                </label>
              </div>

              {/* Direct URL Field */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  أو الصق رابط صورة العلبة مباشرة (URL)
                </label>
                <input
                  dir="ltr"
                  value={photoModalUrl}
                  onChange={(e) => setPhotoModalUrl(e.target.value)}
                  placeholder="https://example.com/box.jpg"
                  className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={savingModalPhoto}
                  onClick={() => handleSaveModalPhoto('')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>التصميم التلقائي</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPhotoModalDrug(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={savingModalPhoto || uploadingModalPhoto}
                    onClick={() => handleSaveModalPhoto()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {savingModalPhoto && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>حفظ الصورة</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
