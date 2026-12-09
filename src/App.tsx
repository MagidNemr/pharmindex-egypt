import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Baby,
  BellRing,
  Bot,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileText,
  FlaskConical,
  Heart,
  HelpCircle,
  Home,
  LayoutGrid,
  Mail,
  MapPin,
  Moon,
  Shield,
  ShieldAlert,
  Smartphone,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { ActivationLockModal } from './components/ActivationLockModal.tsx';
import { AdminView } from './components/AdminView.tsx';
import { AdvisorView } from './components/AdvisorView.tsx';
import { CatalogView } from './components/CatalogView.tsx';
import { CookieConsentBanner } from './components/CookieConsentBanner.tsx';
import { DrugDetailView } from './components/DrugDetailView.tsx';
import { FamilyMedsView } from './components/FamilyMedsView.tsx';
import { LabReaderView } from './components/LabReaderView.tsx';
import { MedicalRadarView } from './components/MedicalRadarView.tsx';
import { Navbar, type AppRoute } from './components/Navbar.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWABuilderGuideView } from './components/PWABuilderGuideView.tsx';
import { ScannerView } from './components/ScannerView.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { TrialStatusBanner } from './components/TrialStatusBanner.tsx';
import { UserGuideModal } from './components/UserGuideModal.tsx';
import type {
  Drug,
  DrugWithAlternatives,
  HybridDrugRecord,
  HybridSearchResponse,
  LicenseSettings,
  MonetizationSettings,
  PillReminder,
} from './types.ts';
import {
  MAX_FREE_TRIALS,
  getStoredActivationWhatsapp,
  getStoredBlogDownloadUrl,
  readLocalLicenseState,
  resetLocalDeviceTrial,
  saveStoredActivationKey,
  saveStoredActivationWhatsapp,
  saveStoredBlogDownloadUrl,
  saveTrialUsedCount,
} from './utils/licensing.ts';
import {
  REMINDERS_STORAGE_KEY,
  playReminderChime,
  readStoredReminders,
} from './utils/pillReminder.ts';
import { fetchApiJson, StaticHostUnavailableError } from './utils/safeApiFetch.ts';
import {
  findFuzzySuggestions,
  getStaticDrugDetail,
  getStaticDrugsAndFacets,
  normalizeArabicSearchText,
  runStaticHybridSearch,
} from './utils/staticCatalogFallback.ts';

const FAVORITES_STORAGE_KEY = 'egypt_drug_index_fav_ids';
const OFFICIAL_BLOG_URL = 'https://magid-nemr.blogspot.com/2026/12/blog-post_08.html';
const DEVELOPER_EMAIL = 'magid.20071@gmail.com';

function readStoredFavoriteIds(): number[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>('catalog');
  const [darkMode, setDarkMode] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'disclaimer' | 'contact' | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<number[]>(readStoredFavoriteIds);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [scannerInitialMode, setScannerInitialMode] = useState<'package' | 'prescription'>('package');
  const [advisorInitialTab, setAdvisorInitialTab] = useState<'chat' | 'pediatric' | 'interactions'>('chat');
  const [showMobileMoreDrawer, setShowMobileMoreDrawer] = useState(false);

  const [remindersList, setRemindersList] = useState<PillReminder[]>(readStoredReminders);
  const [dueReminder, setDueReminder] = useState<PillReminder | null>(null);
  const [lastAlertedDoseMap, setLastAlertedDoseMap] = useState<Record<number, number>>({});

  const [allCatalogDrugs, setAllCatalogDrugs] = useState<Drug[]>([]);
  const hasCachedCatalogRef = useRef(false);
  const [drugs, setDrugs] = useState<Drug[]>([]);
  const [didYouMeanDrugs, setDidYouMeanDrugs] = useState<Drug[]>([]);
  const [globalDrugs, setGlobalDrugs] = useState<HybridDrugRecord[]>([]);
  const [aiFallbackDrug, setAiFallbackDrug] = useState<HybridDrugRecord | null>(null);
  const [hybridNotices, setHybridNotices] = useState<string[]>([]);

  const [dosageForms, setDosageForms] = useState<string[]>([]);
  const [manufacturers, setManufacturers] = useState<string[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dosageFormFilter, setDosageFormFilter] = useState('all');
  const [manufacturerFilter, setManufacturerFilter] = useState('all');

  const [selectedDrug, setSelectedDrug] = useState<DrugWithAlternatives | null>(null);
  const [selectedExternalDrug, setSelectedExternalDrug] = useState<HybridDrugRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [advisorDrug, setAdvisorDrug] = useState<Pick<
    Drug,
    'id' | 'trade_name_ar' | 'trade_name_en' | 'active_ingredient' | 'strength'
  > | null>(null);

  const [monetization, setMonetization] = useState<
    Omit<MonetizationSettings, 'admob_app_id' | 'admob_banner_unit_id' | 'updated_at'>
  >({
    ads_enabled: false,
    adsense_client_id: '',
    adsense_slot_home: '',
    adsense_slot_detail: '',
  });

  // Lifted Admin Session (memory-only for security) & Device-Bound Trial/Activation State
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('');
  const [licenseState, setLicenseState] = useState(readLocalLicenseState);
  const [activationWhatsapp, setActivationWhatsapp] = useState<string>(getStoredActivationWhatsapp);
  const [blogDownloadUrl, setBlogDownloadUrl] = useState<string>(getStoredBlogDownloadUrl);
  const [showActivationModal, setShowActivationModal] = useState(false);
  const [showUserGuideModal, setShowUserGuideModal] = useState(false);
  const [allowCurrentThirdResult, setAllowCurrentThirdResult] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [favoriteIds]);

  useEffect(() => {
    try {
      localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(remindersList));
    } catch {
      // Ignore storage quota errors
    }
  }, [remindersList]);

  const toggleFavorite = useCallback((id: number) => {
    setFavoriteIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const setReminderForDrug = useCallback((drug: Drug, intervalHours: number) => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
    const nextDoseAt = Date.now() + intervalHours * 60 * 60 * 1000;
    const reminder: PillReminder = {
      drugId: drug.id,
      drugNameAr: drug.trade_name_ar,
      drugNameEn: drug.trade_name_en,
      intervalHours,
      nextDoseAt,
      enabled: true,
    };
    setRemindersList((prev) => [...prev.filter((r) => r.drugId !== drug.id), reminder]);
    playReminderChime();
  }, []);

  const cancelReminderForDrug = useCallback((drugId: number) => {
    setRemindersList((prev) => prev.filter((r) => r.drugId !== drugId));
    setDueReminder((cur) => (cur?.drugId === drugId ? null : cur));
  }, []);

  const confirmDoseTaken = useCallback((reminder: PillReminder) => {
    const nextDoseAt = Date.now() + reminder.intervalHours * 60 * 60 * 1000;
    setRemindersList((prev) =>
      prev.map((r) => (r.drugId === reminder.drugId ? { ...r, nextDoseAt, enabled: true } : r))
    );
    setDueReminder(null);
  }, []);

  // Poll reminders every 15 seconds for due doses (Web Notification + Web Audio Chime + In-App Modal)
  useEffect(() => {
    const checkDue = () => {
      const now = Date.now();
      for (const rem of remindersList) {
        if (!rem.enabled) continue;
        if (now >= rem.nextDoseAt && lastAlertedDoseMap[rem.drugId] !== rem.nextDoseAt) {
          setLastAlertedDoseMap((prev) => ({ ...prev, [rem.drugId]: rem.nextDoseAt }));
          setDueReminder(rem);
          playReminderChime();
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification('موعد جرعة الدواء - فهرس الدواء المصري', {
                body: `حان الآن موعد جرعة: ${rem.drugNameAr} (${rem.drugNameEn})`,
                icon: '/pwa-192x192.png',
              });
            } catch {
              // Ignore browser notification exceptions in restricted iframes
            }
          }
          break;
        }
      }
    };
    checkDue();
    const id = setInterval(checkDue, 15000);
    return () => clearInterval(id);
  }, [remindersList, lastAlertedDoseMap]);

  const remindersById = remindersList.reduce<Record<number, PillReminder>>((acc, r) => {
    acc[r.drugId] = r;
    return acc;
  }, {});

  const fetchMonetization = useCallback(async () => {
    try {
      const data = await fetchApiJson<Omit<MonetizationSettings, 'admob_app_id' | 'admob_banner_unit_id' | 'updated_at'>>(
        '/api/monetization/public'
      );
      setMonetization(data);
    } catch {
      // Keep default disabled state offline or on static host
    }
  }, []);

  const fetchLicenseConfig = useCallback(async () => {
    try {
      const data = await fetchApiJson<LicenseSettings>('/api/license/config');
      if (data?.activation_whatsapp) {
        const cleaned = saveStoredActivationWhatsapp(data.activation_whatsapp);
        setActivationWhatsapp(cleaned);
      }
    } catch {
      // Keep cached/default WhatsApp number offline or on static host
    }
  }, []);

  const fetchDrugs = useCallback(
    async (forceGlobal = false) => {
      if (forceGlobal) {
        setGlobalSearching(true);
      } else if (!hasCachedCatalogRef.current) {
        setLoadingCatalog(true);
      }
      setCatalogError(null);

      try {
        const q = searchQuery.trim();
        const params = new URLSearchParams();
        if (q) params.set('q', q);
        if (dosageFormFilter !== 'all') params.set('dosageForm', dosageFormFilter);
        if (manufacturerFilter !== 'all') params.set('manufacturer', manufacturerFilter);

        if (q.length >= 2) {
          if (forceGlobal) params.set('forceGlobal', '1');
          const data = await fetchApiJson<HybridSearchResponse>(`/api/hybrid-search?${params.toString()}`);
          setDrugs(data.localDrugs || []);
          setDidYouMeanDrugs(data.didYouMeanDrugs || []);
          setGlobalDrugs(data.globalDrugs || []);
          setAiFallbackDrug(data.aiFallbackDrug || null);
          setHybridNotices(data.notices || []);
        } else {
          const data = await fetchApiJson<{
            drugs: Drug[];
            facets: { dosageForms: string[]; manufacturers: string[] };
          }>(`/api/drugs?${params.toString()}`);
          const list = data.drugs || [];
          setDrugs(list);
          if (!q && dosageFormFilter === 'all' && manufacturerFilter === 'all' && list.length > 0) {
            hasCachedCatalogRef.current = true;
            setAllCatalogDrugs(list);
          }
          setDidYouMeanDrugs([]);
          setGlobalDrugs([]);
          setAiFallbackDrug(null);
          setHybridNotices([]);
          setDosageForms(data.facets?.dosageForms || []);
          setManufacturers(data.facets?.manufacturers || []);
        }
      } catch (err) {
        if (err instanceof StaticHostUnavailableError) {
          try {
            const q = searchQuery.trim();
            if (q.length >= 2) {
              const data = await runStaticHybridSearch({
                q,
                dosageForm: dosageFormFilter,
                manufacturer: manufacturerFilter,
                forceGlobal,
              });
              setDrugs(data.localDrugs || []);
              setDidYouMeanDrugs(data.didYouMeanDrugs || []);
              setGlobalDrugs(data.globalDrugs || []);
              setAiFallbackDrug(data.aiFallbackDrug || null);
              setHybridNotices(data.notices || []);
            } else {
              const data = await getStaticDrugsAndFacets({
                q,
                dosageForm: dosageFormFilter,
                manufacturer: manufacturerFilter,
              });
              setDrugs(data.drugs);
              if (!q && dosageFormFilter === 'all' && manufacturerFilter === 'all' && data.drugs.length > 0) {
                hasCachedCatalogRef.current = true;
                setAllCatalogDrugs(data.drugs);
              }
              setDidYouMeanDrugs([]);
              setGlobalDrugs([]);
              setAiFallbackDrug(null);
              setHybridNotices([]);
              setDosageForms(data.facets.dosageForms);
              setManufacturers(data.facets.manufacturers);
            }
            return;
          } catch (staticErr) {
            setCatalogError(
              staticErr instanceof Error ? staticErr.message : 'تعذر تحميل قاعدة بيانات الأدوية.'
            );
            return;
          }
        }
        setCatalogError(err instanceof Error ? err.message : 'تعذر الاتصال بقاعدة البيانات.');
      } finally {
        setLoadingCatalog(false);
        setGlobalSearching(false);
      }
    },
    [searchQuery, dosageFormFilter, manufacturerFilter]
  );

  useEffect(() => {
    fetchMonetization();
    fetchLicenseConfig();
  }, [fetchMonetization, fetchLicenseConfig]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setDidYouMeanDrugs([]);
      setGlobalDrugs([]);
      setAiFallbackDrug(null);
      setHybridNotices([]);
    }
    if (allCatalogDrugs.length > 0) {
      const normQ = normalizeArabicSearchText(q);
      const tokens = normQ ? normQ.split(' ').filter(Boolean).slice(0, 5) : [];
      const instant = allCatalogDrugs.filter((d) => {
        if (dosageFormFilter !== 'all' && d.dosage_form !== dosageFormFilter) return false;
        if (manufacturerFilter !== 'all' && d.manufacturer !== manufacturerFilter) return false;
        if (tokens.length === 0) return true;
        const hay = normalizeArabicSearchText(
          [
            d.trade_name_ar,
            d.trade_name_en,
            d.scientific_name,
            d.active_ingredient,
            d.strength,
            d.dosage_form,
            d.manufacturer,
            d.therapeutic_class,
            d.barcode,
            ...(d.alternatives || []),
          ].join(' ')
        );
        return tokens.every((t) => hay.includes(t));
      });
      setDrugs(instant);
      if (instant.length === 0 && q.length >= 2) {
        const pool = allCatalogDrugs.filter((d) => {
          if (dosageFormFilter !== 'all' && d.dosage_form !== dosageFormFilter) return false;
          if (manufacturerFilter !== 'all' && d.manufacturer !== manufacturerFilter) return false;
          return true;
        });
        setDidYouMeanDrugs(findFuzzySuggestions(pool.length > 0 ? pool : allCatalogDrugs, q, 3));
      } else {
        setDidYouMeanDrugs([]);
      }
    }
    const timer = setTimeout(() => {
      fetchDrugs(false);
    }, 260);
    return () => clearTimeout(timer);
  }, [searchQuery, dosageFormFilter, manufacturerFilter, allCatalogDrugs, fetchDrugs]);

  // If background GitHub auto-sync is populating the 168 drugs on first boot, refresh seamlessly once
  useEffect(() => {
    if (!loadingCatalog && !searchQuery.trim() && drugs.length > 0 && drugs.length < 30) {
      const refreshTimer = setTimeout(() => {
        fetchDrugs(false);
      }, 2800);
      return () => clearTimeout(refreshTimer);
    }
    return undefined;
  }, [loadingCatalog, searchQuery, drugs.length, fetchDrugs]);

  const isAdminLoggedIn = Boolean(adminToken);
  const isHardLocked =
    !isAdminLoggedIn && !licenseState.isActivated && licenseState.usedTrials >= MAX_FREE_TRIALS;
  const remainingTrials = Math.max(0, MAX_FREE_TRIALS - licenseState.usedTrials);

  const consumeTrialOperation = useCallback((): boolean => {
    if (adminToken || licenseState.isActivated) {
      return true;
    }
    if (licenseState.usedTrials >= MAX_FREE_TRIALS) {
      setAllowCurrentThirdResult(false);
      setShowActivationModal(true);
      return false;
    }
    const nextUsed = saveTrialUsedCount(licenseState.usedTrials + 1);
    setLicenseState((prev) => ({
      ...prev,
      usedTrials: nextUsed,
    }));
    if (nextUsed >= MAX_FREE_TRIALS) {
      setAllowCurrentThirdResult(true);
    }
    return true;
  }, [adminToken, licenseState.isActivated, licenseState.usedTrials]);

  const handleAfterCloseThirdModal = useCallback(() => {
    if (!adminToken && !licenseState.isActivated && licenseState.usedTrials >= MAX_FREE_TRIALS) {
      setAllowCurrentThirdResult(false);
    }
  }, [adminToken, licenseState.isActivated, licenseState.usedTrials]);

  const openDrugDetail = async (id: number) => {
    if (!consumeTrialOperation()) return;
    setRoute('detail');
    setSelectedExternalDrug(null);
    setLoadingDetail(true);
    setDetailError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const data = await fetchApiJson<DrugWithAlternatives>(`/api/drugs/${id}`);
      setSelectedDrug(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        const detail = await getStaticDrugDetail(id);
        if (detail) {
          setSelectedDrug(detail);
          return;
        }
        setDetailError('تعذر العثور على تفاصيل الدواء.');
        return;
      }
      setDetailError(err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل الدواء.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const openHybridDrugDetail = (record: HybridDrugRecord) => {
    if (!consumeTrialOperation()) return;
    setSelectedDrug(null);
    setSelectedExternalDrug(record);
    setDetailError(null);
    setLoadingDetail(false);
    setRoute('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (nextRoute: AppRoute) => {
    setShowMobileMoreDrawer(false);
    if (nextRoute === 'admin') {
      setShowActivationModal(false);
      setRoute('admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setAllowCurrentThirdResult(false);
    if (nextRoute === 'catalog') {
      setShowFavoritesOnly(false);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoCleanHome = () => {
    setShowMobileMoreDrawer(false);
    setShowActivationModal(false);
    setAllowCurrentThirdResult(false);
    setSearchQuery('');
    setDosageFormFilter('all');
    setManufacturerFilter('all');
    setShowFavoritesOnly(false);
    setRoute('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFavoritesView = () => {
    setShowMobileMoreDrawer(false);
    setAllowCurrentThirdResult(false);
    setShowFavoritesOnly(true);
    setRoute('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleActivated = (validKey: string) => {
    const normalizedKey = saveStoredActivationKey(validKey);
    setLicenseState((prev) => ({
      ...prev,
      activationKey: normalizedKey,
      isActivated: true,
    }));
    setAllowCurrentThirdResult(false);
    setShowActivationModal(false);
  };

  const handleResetMyDeviceTrial = () => {
    const fresh = resetLocalDeviceTrial();
    setLicenseState(fresh);
    setAllowCurrentThirdResult(false);
    setShowActivationModal(false);
  };

  const activationModalOpen =
    route !== 'admin' &&
    (showActivationModal || (isHardLocked && !allowCurrentThirdResult));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-0 dark:bg-slate-950 dark:text-slate-100">
      <SplashScreen />
      <Navbar
        activeRoute={route}
        advisorTab={advisorInitialTab}
        blogDownloadUrl={blogDownloadUrl}
        onNavigate={handleNavigate}
        onGoHomeClean={handleGoCleanHome}
        onOpenScannerClean={() => {
          setScannerInitialMode('package');
          handleNavigate('scanner');
        }}
        onOpenInteractions={() => {
          setAdvisorInitialTab('interactions');
          handleNavigate('advisor');
        }}
        onOpenPediatric={() => {
          setAdvisorInitialTab('pediatric');
          handleNavigate('advisor');
        }}
        onOpenUserGuide={() => setShowUserGuideModal(true)}
      />
      <TrialStatusBanner
        deviceId={licenseState.deviceId}
        usedTrials={licenseState.usedTrials}
        remainingTrials={remainingTrials}
        isActivated={licenseState.isActivated}
        isAdminLoggedIn={isAdminLoggedIn}
        onOpenActivation={() => setShowActivationModal(true)}
        onOpenAdmin={() => handleNavigate('admin')}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {route !== 'catalog' && (
          <div className="no-print mb-5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleGoCleanHome}
              className="btn-3d-glass inline-flex min-h-[42px] items-center gap-2 rounded-xl border-teal-200/90 px-4 py-2 text-xs font-extrabold text-teal-900 dark:border-teal-800 dark:text-teal-200"
            >
              <ArrowRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <Home className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>الرجوع للرئيسية</span>
            </button>
          </div>
        )}
        {route === 'catalog' && (
          <CatalogView
            drugs={drugs}
            allDrugs={allCatalogDrugs.length > 0 ? allCatalogDrugs : drugs}
            didYouMeanDrugs={didYouMeanDrugs}
            globalDrugs={globalDrugs}
            aiFallbackDrug={aiFallbackDrug}
            hybridNotices={hybridNotices}
            loading={loadingCatalog}
            globalSearching={globalSearching}
            error={catalogError}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            dosageFormFilter={dosageFormFilter}
            onDosageFormChange={setDosageFormFilter}
            manufacturerFilter={manufacturerFilter}
            onManufacturerChange={setManufacturerFilter}
            dosageForms={dosageForms}
            manufacturers={manufacturers}
            favoriteIds={favoriteIds}
            showFavoritesOnly={showFavoritesOnly}
            onToggleFavoritesFilter={() => setShowFavoritesOnly((s) => !s)}
            onShowAllDrugs={() => setShowFavoritesOnly(false)}
            onToggleFavorite={toggleFavorite}
            reminders={remindersById}
            onSetReminder={setReminderForDrug}
            onCancelReminder={cancelReminderForDrug}
            onSelectDrug={openDrugDetail}
            onSelectHybridDrug={openHybridDrugDetail}
            onForceGlobalSearch={() => fetchDrugs(true)}
            onOpenScanner={() => {
              setScannerInitialMode('package');
              handleNavigate('scanner');
            }}
            onOpenPrescriptionReader={() => {
              setScannerInitialMode('prescription');
              handleNavigate('scanner');
            }}
            onOpenPediatricCalculator={() => {
              setAdvisorInitialTab('pediatric');
              handleNavigate('advisor');
            }}
            onOpenInteractionChecker={() => {
              setAdvisorInitialTab('interactions');
              handleNavigate('advisor');
            }}
            onOpenLabReader={() => handleNavigate('lab-reader')}
            onOpenMedicalRadar={() => handleNavigate('radar')}
            onOpenPwaGuide={() => handleNavigate('pwa-guide')}
            blogDownloadUrl={blogDownloadUrl}
            onResetFilters={() => {
              setSearchQuery('');
              setDosageFormFilter('all');
              setManufacturerFilter('all');
              setShowFavoritesOnly(false);
            }}
            monetization={monetization}
            onBeforeOpenLeaflet={consumeTrialOperation}
            onAfterCloseLeaflet={handleAfterCloseThirdModal}
          />
        )}

        {route === 'detail' && (
          <DrugDetailView
            drug={selectedDrug}
            externalDrug={selectedExternalDrug}
            loading={loadingDetail}
            error={detailError}
            isFavorite={selectedDrug ? favoriteIds.includes(selectedDrug.id) : false}
            onToggleFavorite={toggleFavorite}
            reminder={selectedDrug ? remindersById[selectedDrug.id] : undefined}
            reminders={remindersById}
            onSetReminder={setReminderForDrug}
            onCancelReminder={cancelReminderForDrug}
            onBack={() => handleNavigate('catalog')}
            onSelectDrug={openDrugDetail}
            onSearchTerm={(term) => {
              setSearchQuery(term);
              handleNavigate('catalog');
            }}
            onAskAdvisor={(d) => {
              setAdvisorDrug(d);
              setAdvisorInitialTab('chat');
              handleNavigate('advisor');
            }}
            monetization={monetization}
            onBeforeOpenLeaflet={consumeTrialOperation}
            onAfterCloseLeaflet={handleAfterCloseThirdModal}
          />
        )}

        {route === 'scanner' && (
          <ScannerView
            initialMode={scannerInitialMode}
            onSelectDrug={openDrugDetail}
            onSelectHybridDrug={openHybridDrugDetail}
            onSearchInCatalog={(q) => {
              setSearchQuery(q);
              handleNavigate('catalog');
            }}
            onBeforeScan={consumeTrialOperation}
            onBeforeOpenLeaflet={consumeTrialOperation}
            onAfterCloseLeaflet={handleAfterCloseThirdModal}
          />
        )}

        {route === 'advisor' && (
          <AdvisorView
            initialTab={advisorInitialTab}
            focusedDrug={advisorDrug}
            catalogDrugs={allCatalogDrugs.length > 0 ? allCatalogDrugs : drugs}
            onClearFocusedDrug={() => setAdvisorDrug(null)}
            onSelectDrug={openDrugDetail}
            onBeforeCheckInteraction={consumeTrialOperation}
            onTabChange={setAdvisorInitialTab}
          />
        )}

        {route === 'radar' && <MedicalRadarView />}

        {route === 'lab-reader' && (
          <LabReaderView
            onBeforeScan={consumeTrialOperation}
            onOpenRadarLabs={() => handleNavigate('radar')}
          />
        )}

        {route === 'family-meds' && (
          <FamilyMedsView
            catalogDrugs={allCatalogDrugs.length > 0 ? allCatalogDrugs : drugs}
            onBeforeCheckInteraction={consumeTrialOperation}
          />
        )}

        {route === 'pwa-guide' && <PWABuilderGuideView />}

        {route === 'admin' && (
          <AdminView
            adminToken={adminToken}
            adminUsername={adminUsername}
            onAdminAuthenticated={(token, username) => {
              setAdminToken(token);
              setAdminUsername(username);
              setShowActivationModal(false);
            }}
            onAdminLogout={() => {
              setAdminToken(null);
              setAdminUsername('');
            }}
            currentDeviceId={licenseState.deviceId}
            usedTrials={licenseState.usedTrials}
            isActivated={licenseState.isActivated}
            activationWhatsapp={activationWhatsapp}
            onActivationWhatsappUpdated={(phone) => {
              const cleaned = saveStoredActivationWhatsapp(phone);
              setActivationWhatsapp(cleaned);
            }}
            blogDownloadUrl={blogDownloadUrl}
            onBlogDownloadUrlUpdated={(url) => {
              const saved = saveStoredBlogDownloadUrl(url);
              setBlogDownloadUrl(saved);
            }}
            onResetMyDeviceTrial={handleResetMyDeviceTrial}
            onCatalogUpdated={() => fetchDrugs(false)}
            onMonetizationUpdated={fetchMonetization}
          />
        )}
      </main>

      {/* Luxury About & Developer Signature Footer */}
      <footer className="no-print mt-12 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 text-xs text-slate-500 sm:px-6 lg:px-8 dark:text-slate-400">
          {/* About App & Developer Card */}
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-teal-100 bg-gradient-to-l from-emerald-50/70 via-white to-sky-50/70 p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:from-emerald-950/30 dark:via-slate-900 dark:to-sky-950/30">
            <div className="flex items-start gap-3.5">
              <img
                src="/pwa-192x192.png"
                alt="شعار فهرس الدواء المصري"
                className="h-12 w-12 shrink-0 rounded-xl shadow-xs ring-1 ring-amber-400/50"
              />
              <div className="space-y-1">
                <h2 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                  عن التطبيق والمطور · فهرس الدواء المصري - الدليل الصيدلاني الذكي
                </h2>
                <p className="text-xs font-bold text-teal-800 dark:text-amber-300">
                  إعداد وتطوير: المهندس ماجد نمر - مدونة النمر للمعلوميات
                </p>
                <p className="max-w-2xl text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  دليل صيدلاني ذكي متكامل للبحث عن الأدوية المصرية والعالمية، البدائل المتطابقة، والنشرات الطبية الكاملة، مع قارئ الروشتات والتحاليل ومنبّه مواعيد الجرعات.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLegalModal('contact')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>تواصل معنا</span>
              </button>
              <a
                href={blogDownloadUrl || OFFICIAL_BLOG_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <span>مدونة النمر للمعلوميات</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Bottom Legal & Mode Row */}
          <div className="flex flex-col gap-4 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <p className="leading-relaxed">
              لا يغني التطبيق عن استشارة الطبيب أو الصيدلي أو مراجعة تسعيرة العبوة الرسمية من الصيدلية.
            </p>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setLegalModal('privacy')}
                className="hover:text-slate-900 dark:hover:text-white"
              >
                سياسة الخصوصية
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => setLegalModal('disclaimer')}
                className="hover:text-slate-900 dark:hover:text-white"
              >
                إخلاء المسؤولية الطبية
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => setShowUserGuideModal(true)}
                className="inline-flex items-center gap-1 font-bold text-teal-700 hover:text-teal-900 dark:text-teal-400 dark:hover:text-teal-300"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>طريقة الاستخدام والتفعيل</span>
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => handleNavigate('pwa-guide')}
                className="hover:text-slate-900 dark:hover:text-white"
              >
                تثبيت PWA / APK
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}</span>
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Due Pill Reminder Interactive Alert Modal */}
      {dueReminder && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
        >
          <div className="w-[94vw] max-w-md mx-auto overflow-x-hidden rounded-2xl border border-amber-300 bg-white p-5 sm:p-6 shadow-2xl dark:border-amber-700 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                <BellRing className="h-6 w-6 animate-bounce" />
              </div>
              <div>
                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">منبّه مواعيد الجرعات</p>
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  حان الآن موعد جرعة الدواء
                </h2>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                {dueReminder.drugNameAr}
              </p>
              <p className="font-mono-num text-xs text-slate-500" dir="ltr">
                {dueReminder.drugNameEn} ·{' '}
                {dueReminder.intervalHours === 24 ? 'مرة يومياً' : `كل ${dueReminder.intervalHours} ساعات`}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => confirmDoseTaken(dueReminder)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>تم تناول الجرعة (جدولة التالية)</span>
              </button>
              <button
                type="button"
                onClick={() => cancelReminderForDrug(dueReminder.drugId)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                إيقاف المنبه
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Privacy / Disclaimer / Contact Modals */}
      {legalModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs"
        >
          <div className="w-[94vw] max-w-lg mx-auto max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {legalModal === 'privacy'
                  ? 'سياسة الخصوصية'
                  : legalModal === 'disclaimer'
                  ? 'إخلاء المسؤولية الطبية'
                  : 'تواصل مع مطور التطبيق'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="إغلاق النافذة"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-6 text-slate-600 dark:text-slate-300">
              {legalModal === 'privacy' ? (
                <>
                  <p>
                    يحترم تطبيق <strong>فهرس الدواء المصري - الدليل الصيدلاني الذكي</strong> خصوصية المستخدمين؛ لا يتطلب البحث في الأدوية أو استخدام حاسبة الجرعات إنشاء حساب أو جمع بيانات صحية شخصية.
                  </p>
                  <p>
                    يتم حفظ قائمة «أدويتي» ومنبّه مواعيد الجرعات محلياً داخل جهازك فقط، كما تُرسل صور العبوات أو الروشتات عند طلب المسح الذكي لمعالجتها فورياً دون مشاركتها مع أي أطراف ثالثة.
                  </p>
                  <p>
                    عند تفعيل إعلانات Google AdSense أو AdMob مستقبلاً، قد تستخدم جوجل ملفات تعريف الارتباط القياسية وفق سياساتها المعلنة.
                  </p>
                </>
              ) : legalModal === 'disclaimer' ? (
                <>
                  <p>
                    المعلومات الدوائية، النشرات الطبية الداخلية، بدائل الأدوية، حاسبة جرعات الأطفال، وفحص التعارضات الدوائية المعروضة في هذا التطبيق مخصصة للأغراض المرجعية والتثقيفية فقط.
                  </p>
                  <p>
                    لا يقدم التطبيق ولا المستشار الدوائي الذكي أي تشخيص طبي أو وصفة علاجية، ولا يغني بأي حال عن استشارة الطبيب المعالج أو الصيدلي المختص أو مراجعة السعر الرسمي على العبوة أو في الصيدلية.
                  </p>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900 dark:bg-teal-950/30">
                    <UserCheck className="h-6 w-6 shrink-0 text-teal-700 dark:text-teal-400" />
                    <div>
                      <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        المهندس ماجد نمر
                      </p>
                      <p className="text-xs text-teal-800 dark:text-teal-300">
                        مطور ومؤسس مدونة النمر للمعلوميات
                      </p>
                    </div>
                  </div>
                  <p>
                    نرحب بمقترحاتكم لتحديث بيانات الأدوية، الإبلاغ عن أي سعر جديد، أو طلبات التعاون والإعلانات عبر القنوات الرسمية التالية:
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <a
                      href={`mailto:${DEVELOPER_EMAIL}?subject=${encodeURIComponent('تواصل بخصوص تطبيق فهرس الدواء المصري')}`}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800"
                    >
                      <Mail className="h-4 w-4" />
                      <span>إرسال بريد إلكتروني</span>
                    </a>
                    <a
                      href={OFFICIAL_BLOG_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>زيارة مدونة النمر للمعلوميات</span>
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Native "More" Bottom Sheet Drawer */}
      {showMobileMoreDrawer && (
        <div className="no-print fixed inset-0 z-30 md:hidden">
          <div
            role="presentation"
            onClick={() => setShowMobileMoreDrawer(false)}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="قائمة المزيد والأدوات الطبية"
            className="absolute bottom-[88px] left-3 right-3 mx-auto max-w-lg max-h-[78vh] overflow-y-auto rounded-3xl border border-white/60 bg-white/95 p-5 shadow-[0_24px_60px_-14px_rgba(2,44,34,0.4)] backdrop-blur-xl dark:border-slate-700/80 dark:bg-slate-900/95"
          >
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-700" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="فهرس الدواء المصري"
                  className="h-9 w-9 rounded-xl ring-1 ring-amber-400/50"
                />
                <div>
                  <h2 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                    الأدوات والإعدادات
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    وصول سريع لجميع خدمات فهرس الدواء
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label="تبديل المظهر"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {darkMode ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
                  <span>{darkMode ? 'نهاري' : 'ليلي'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMobileMoreDrawer(false)}
                  aria-label="إغلاق القائمة"
                  className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={openFavoritesView}
                className="col-span-2 flex items-center justify-between gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/80 p-3 text-right transition-transform active:scale-95 dark:border-rose-900/60 dark:bg-rose-950/35"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
                    <Heart className={`h-5 w-5 ${favoriteIds.length > 0 ? 'fill-current' : ''}`} />
                  </span>
                  <div>
                    <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">
                      قائمة أدويتي المحفوظة ومنبه الجرعات
                    </p>
                    <p className="text-[10px] text-rose-700 dark:text-rose-300">
                      الوصول السريع للأدوية المفضلة وجدولة المنبه
                    </p>
                  </div>
                </div>
                <span className="font-mono-num rounded-xl bg-white px-2.5 py-1 text-xs font-extrabold text-rose-700 shadow-xs dark:bg-slate-900 dark:text-rose-300">
                  {favoriteIds.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('radar')}
                className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-right transition-transform active:scale-95 dark:border-emerald-900/60 dark:bg-emerald-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                  <MapPin className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">أقرب خدمة طبية</p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">صيدليات · معامل · مستشفيات</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('lab-reader')}
                className="flex items-center gap-2.5 rounded-2xl border border-cyan-200 bg-cyan-50/70 p-3 text-right transition-transform active:scale-[0.98] dark:border-cyan-900/60 dark:bg-cyan-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-600 text-white shadow-xs">
                  <FlaskConical className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">قارئ التحاليل</p>
                  <p className="text-[10px] text-cyan-700 dark:text-cyan-300">قراءة وشرح النتائج</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setScannerInitialMode('prescription');
                  handleNavigate('scanner');
                }}
                className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-right transition-transform active:scale-[0.98] dark:border-teal-900/60 dark:bg-teal-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
                  <FileText className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">قارئ الروشتات الذكي</p>
                  <p className="text-[10px] text-teal-700 dark:text-teal-300">تحليل الخطوط والنشرات</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdvisorInitialTab('pediatric');
                  handleNavigate('advisor');
                }}
                className="flex items-center gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 p-3 text-right transition-transform active:scale-[0.98] dark:border-sky-900/60 dark:bg-sky-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white shadow-xs">
                  <Baby className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">حاسبة الأطفال</p>
                  <p className="text-[10px] text-sky-700 dark:text-sky-300">الجرعة بالوزن (مل)</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdvisorInitialTab('interactions');
                  handleNavigate('advisor');
                }}
                className="flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-right transition-transform active:scale-[0.98] dark:border-rose-900/60 dark:bg-rose-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">تعارض الأدوية</p>
                  <p className="text-[10px] text-rose-700 dark:text-rose-300">فحص الأمان الدوائي</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('pwa-guide')}
                className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-right transition-transform active:scale-[0.98] dark:border-amber-900/60 dark:bg-amber-950/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 shadow-xs">
                  <Smartphone className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">تثبيت / APK</p>
                  <p className="text-[10px] text-amber-800 dark:text-amber-300">إضافة للشاشة</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('admin')}
                className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-right transition-transform active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800/70"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs dark:bg-slate-700">
                  <Shield className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">لوحة الإدارة</p>
                  <p className="text-[10px] text-slate-600 dark:text-slate-400">إدارة وتصدير البيانات</p>
                </div>
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreDrawer(false);
                  setShowUserGuideModal(true);
                }}
                className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>طريقة الاستخدام والتفعيل</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreDrawer(false);
                  setLegalModal('contact');
                }}
                className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>تواصل مع المطور</span>
              </button>
              <a
                href={blogDownloadUrl || OFFICIAL_BLOG_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400"
              >
                <span>مدونة النمر للمعلوميات</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreDrawer(false);
                  setLegalModal('privacy');
                }}
              >
                الخصوصية
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreDrawer(false);
                  setLegalModal('disclaimer');
                }}
              >
                إخلاء المسؤولية
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Glass Bottom Bar (5 Clear, Legible Touch Destinations) */}
      <nav
        aria-label="التنقل السريع للجوال"
        className="no-print fixed bottom-3 left-3 right-3 z-40 mx-auto grid h-[66px] max-w-lg grid-cols-5 items-center rounded-2xl border border-white/70 bg-white/82 px-1 shadow-[0_16px_40px_-10px_rgba(2,44,34,0.34),0_4px_14px_-2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-xl md:hidden dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_16px_40px_-10px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)]"
      >
        <button
          type="button"
          onClick={handleGoCleanHome}
          className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 transition-all duration-150 active:scale-95 ${
            (route === 'catalog' || route === 'detail') && !showFavoritesOnly && !showMobileMoreDrawer
              ? 'bg-teal-50/95 font-extrabold text-teal-800 shadow-xs dark:bg-teal-950/70 dark:text-teal-300'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Home className="h-5 w-5 shrink-0" />
          <span className="text-[11px] leading-none whitespace-nowrap">الرئيسية</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setScannerInitialMode('package');
            handleNavigate('scanner');
          }}
          className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 transition-all duration-150 active:scale-95 ${
            route === 'scanner' && !showMobileMoreDrawer
              ? 'bg-teal-50/95 font-extrabold text-teal-800 shadow-xs dark:bg-teal-950/70 dark:text-teal-300'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Camera className="h-5 w-5 shrink-0" />
          <span className="text-[11px] leading-none whitespace-nowrap">المسح الذكي</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('radar')}
          className={`relative -mt-3 flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-1.5 transition-all duration-150 active:scale-95 ${
            route === 'radar' && !showMobileMoreDrawer
              ? 'btn-3d-royal text-white'
              : 'btn-3d-emerald text-white'
          }`}
        >
          <MapPin className="h-5 w-5 shrink-0" />
          <span className="text-[10px] font-extrabold leading-tight whitespace-nowrap">أقرب خدمة طبية</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdvisorInitialTab('chat');
            handleNavigate('advisor');
          }}
          className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 transition-all duration-150 active:scale-95 ${
            route === 'advisor' && !showMobileMoreDrawer
              ? 'bg-teal-50/95 font-extrabold text-teal-800 shadow-xs dark:bg-teal-950/70 dark:text-teal-300'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Bot className="h-5 w-5 shrink-0" />
          <span className="text-[11px] leading-none whitespace-nowrap">المستشار</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMobileMoreDrawer((o) => !o)}
          className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 transition-all duration-150 active:scale-95 ${
            showMobileMoreDrawer ||
            route === 'admin' ||
            route === 'pwa-guide' ||
            route === 'lab-reader' ||
            (route === 'catalog' && showFavoritesOnly)
              ? 'bg-teal-50/95 font-extrabold text-teal-800 shadow-xs dark:bg-teal-950/70 dark:text-teal-300'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <div className="relative">
            <LayoutGrid className="h-5 w-5 shrink-0" />
            {favoriteIds.length > 0 && (
              <span className="font-mono-num absolute -left-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-extrabold text-slate-950 ring-1 ring-white dark:ring-slate-900">
                {favoriteIds.length > 9 ? '+9' : favoriteIds.length}
              </span>
            )}
          </div>
          <span className="text-[11px] leading-none whitespace-nowrap">المزيد</span>
        </button>
      </nav>

      <ActivationLockModal
        isOpen={activationModalOpen}
        isHardLocked={isHardLocked}
        deviceId={licenseState.deviceId}
        remainingTrials={remainingTrials}
        whatsappNumber={activationWhatsapp}
        onActivated={handleActivated}
        onClose={isHardLocked ? undefined : () => setShowActivationModal(false)}
        onOpenAdmin={() => handleNavigate('admin')}
      />

      <UserGuideModal
        isOpen={showUserGuideModal}
        onClose={() => setShowUserGuideModal(false)}
        deviceId={licenseState.deviceId}
        remainingTrials={remainingTrials}
        isActivated={licenseState.isActivated}
        isAdminLoggedIn={isAdminLoggedIn}
        whatsappNumber={activationWhatsapp}
        onOpenActivation={() => setShowActivationModal(true)}
      />

      <CookieConsentBanner />

      <OfflineIndicator />
    </div>
  );
}
