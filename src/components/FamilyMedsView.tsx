import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Loader2,
  Pill,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Drug, DrugInteractionResult } from '../types.ts';
import { checkDrugInteractionClient, isClientGeminiConfigured } from '../utils/clientGemini.ts';
import {
  createFamilyMedication,
  createFamilyMember,
  formatDoctorSummary,
  loadFamilyMembers,
  readEmergencyAllergies,
  saveFamilyMembers,
  type FamilyMember,
} from '../utils/familyMeds.ts';
import { fetchApiJson, StaticHostUnavailableError } from '../utils/safeApiFetch.ts';
import { loadStaticEgyptianDrugs, matchKeywordsInCatalog } from '../utils/staticCatalogFallback.ts';
import { GeminiErrorAlert } from './GeminiErrorAlert.tsx';

interface FamilyMedsViewProps {
  catalogDrugs: Drug[];
  onBeforeCheckInteraction?: () => boolean;
}

interface MemberDraft {
  name: string;
  strength: string;
  timingNote: string;
}

const EMPTY_DRAFT: MemberDraft = {
  name: '',
  strength: '',
  timingNote: '',
};

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const FamilyMedsView: React.FC<FamilyMedsViewProps> = ({
  catalogDrugs,
  onBeforeCheckInteraction,
}) => {
  const [members, setMembers] = useState<FamilyMember[]>(() => loadFamilyMembers());
  const [newMemberName, setNewMemberName] = useState('');
  const [draftsByMember, setDraftsByMember] = useState<Record<string, MemberDraft>>({});
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);

  const [interactionMemberId, setInteractionMemberId] = useState<string | null>(null);
  const [interactionDrugs, setInteractionDrugs] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [interactionResult, setInteractionResult] = useState<DrugInteractionResult | null>(null);

  const emergenciesAllergies = useMemo(() => readEmergencyAllergies(), []);

  useEffect(() => {
    saveFamilyMembers(members);
  }, [members]);

  const interactionMember = useMemo(
    () => members.find((m) => m.id === interactionMemberId) || null,
    [members, interactionMemberId]
  );

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemberName.trim();
    if (!trimmed) return;

    const created = createFamilyMember(trimmed);
    setMembers((prev) => [...prev, created]);
    setNewMemberName('');
  };

  const handleDeleteMember = (memberId: string) => {
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
    setDraftsByMember((prev) => {
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
    if (interactionMemberId === memberId) {
      setInteractionMemberId(null);
      setInteractionDrugs([]);
      setInteractionResult(null);
      setInteractionError(null);
    }
  };

  const updateDraft = (memberId: string, patch: Partial<MemberDraft>) => {
    setDraftsByMember((prev) => ({
      ...prev,
      [memberId]: {
        ...(prev[memberId] || EMPTY_DRAFT),
        ...patch,
      },
    }));
  };

  const handleAddMedication = (e: React.FormEvent, memberId: string) => {
    e.preventDefault();
    const draft = draftsByMember[memberId] || EMPTY_DRAFT;
    const medName = draft.name.trim();
    if (!medName) return;

    const med = createFamilyMedication({
      name: medName,
      strength: draft.strength,
      timingNote: draft.timingNote,
    });

    setMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, medications: [...m.medications, med] } : m))
    );
    setDraftsByMember((prev) => ({
      ...prev,
      [memberId]: { ...EMPTY_DRAFT },
    }));
  };

  const handleDeleteMedication = (memberId: string, medId: string) => {
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? { ...m, medications: m.medications.filter((med) => med.id !== medId) }
          : m
      )
    );
  };

  const handleCopySummary = async (member: FamilyMember) => {
    const allergies = readEmergencyAllergies();
    const summary = formatDoctorSummary(member, allergies);
    const copied = await copyTextSafely(summary);
    if (copied) {
      setCopiedMemberId(member.id);
      window.setTimeout(() => {
        setCopiedMemberId((current) => (current === member.id ? null : current));
      }, 2200);
    }
  };

  const executeInteractionCheck = async (drugsToCheck: string[]) => {
    if (drugsToCheck.length < 2) return;
    if (onBeforeCheckInteraction && !onBeforeCheckInteraction()) return;

    setChecking(true);
    setInteractionError(null);
    setInteractionResult(null);

    const runClientInteraction = async () => {
      const allCatalog = catalogDrugs.length >= 100 ? catalogDrugs : await loadStaticEgyptianDrugs();
      const contextParts: string[] = [];
      const seenIds = new Set<number>();

      const expandedTerms = drugsToCheck.flatMap((term) => [
        term,
        ...term
          .split(/[()—-]/)
          .map((part) => part.trim())
          .filter((part) => part.length >= 2),
      ]);

      for (const term of expandedTerms) {
        const matches = matchKeywordsInCatalog(allCatalog, [term]).slice(0, 2);
        for (const d of matches) {
          if (seenIds.has(d.id)) continue;
          seenIds.add(d.id);
          contextParts.push(
            `${d.trade_name_ar} (${d.trade_name_en}) - المادة الفعالة: ${d.active_ingredient}${
              d.drug_interactions ? ` - تداخلات مسجلة: ${d.drug_interactions}` : ''
            }`
          );
        }
      }

      const aiRes = await checkDrugInteractionClient(drugsToCheck, contextParts.join('\n'));
      setInteractionResult(aiRes);
    };

    try {
      if (isClientGeminiConfigured()) {
        await runClientInteraction();
        return;
      }

      const data = await fetchApiJson<DrugInteractionResult>('/api/ai/check-interaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drugs: drugsToCheck,
          drugA: drugsToCheck[0],
          drugB: drugsToCheck[1],
          ...(drugsToCheck[2] ? { drugC: drugsToCheck[2] } : {}),
        }),
      });
      setInteractionResult(data);
    } catch (err) {
      if (err instanceof StaticHostUnavailableError) {
        try {
          await runClientInteraction();
          return;
        } catch (clientErr) {
          setInteractionError(
            clientErr instanceof Error ? clientErr.message : 'تعذر فحص التداخل الدوائي حالياً.'
          );
          return;
        }
      }
      setInteractionError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء فحص الأمان والتعارض الدوائي.'
      );
    } finally {
      setChecking(false);
    }
  };

  const handleOpenMemberInteractionCheck = (member: FamilyMember) => {
    if (member.medications.length < 2) return;
    const prefilled = member.medications.map((m) =>
      m.strength ? `${m.name} (${m.strength})` : m.name
    );
    setInteractionMemberId(member.id);
    setInteractionDrugs(prefilled);
    setInteractionError(null);
    setInteractionResult(null);
    void executeInteractionCheck(prefilled);
  };

  const getSeverityMeta = (severity: DrugInteractionResult['severity']) => {
    if (severity === 'none') {
      return {
        statusTitle: 'آمن تماماً',
        containerClass:
          'border-emerald-300 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/45 dark:text-emerald-100',
        badgeClass: 'bg-emerald-600 text-white',
        Icon: CheckCircle2,
      };
    }
    if (severity === 'severe') {
      return {
        statusTitle: 'تعارض خطير يجب تجنبه',
        containerClass:
          'border-red-300 bg-red-50/90 text-red-950 dark:border-red-800 dark:bg-red-950/45 dark:text-red-100',
        badgeClass: 'bg-red-600 text-white',
        Icon: ShieldAlert,
      };
    }
    return {
      statusTitle: 'يتطلب استشارة طبيب',
      containerClass:
        'border-amber-300 bg-amber-50/95 text-amber-950 dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-100',
      badgeClass: 'bg-amber-500 text-slate-950',
      Icon: AlertTriangle,
    };
  };

  return (
    <div className="space-y-6">
      {/* Header & Add Member */}
      <section className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-50 to-emerald-50 text-teal-800 ring-1 ring-teal-200 dark:from-teal-950 dark:to-emerald-950 dark:text-teal-300 dark:ring-teal-800">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
                أدوية العيلة
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                سجل أدوية أفراد الأسرة محلياً مع فحص التعارض ونسخ ملخص للطبيب
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddMember}
            className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[300px] sm:flex-row"
          >
            <input
              type="text"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder="اسم الفرد..."
              aria-label="اسم الفرد"
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 outline-hidden transition-colors focus:border-teal-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-teal-400"
            />
            <button
              type="submit"
              disabled={!newMemberName.trim()}
              className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto dark:bg-teal-600 dark:hover:bg-teal-700"
            >
              <UserPlus className="h-4 w-4" />
              <span>إضافة فرد</span>
            </button>
          </form>
        </div>
      </section>

      {/* Auto-populated Interaction Checker Result Panel */}
      {interactionMember && interactionDrugs.length >= 2 && (
        <section
          aria-label="فحص تعارض أدوية الفرد"
          className="rounded-3xl border border-teal-200 bg-white p-5 shadow-sm sm:p-6 dark:border-teal-800/70 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                <ArrowLeftRight className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  فحص تعارض أدوية {interactionMember.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تمت تعبئة {interactionDrugs.length} أدوية تلقائياً
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checking}
                onClick={() => executeInteractionCheck(interactionDrugs)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
              >
                {checking ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{checking ? 'جاري الفحص...' : 'إعادة الفحص'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInteractionMemberId(null);
                  setInteractionDrugs([]);
                  setInteractionResult(null);
                  setInteractionError(null);
                }}
                aria-label="إغلاق فحص التعارض"
                className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {interactionDrugs.map((drugName, idx) => (
              <span
                key={`${drugName}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-bold text-teal-900 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200"
              >
                <Pill className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                <span>{drugName}</span>
              </span>
            ))}
          </div>

          {checking && (
            <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700 dark:text-teal-400" />
              <span>جاري فحص التداخلات الدوائية لأدوية {interactionMember.name}...</span>
            </div>
          )}

          {interactionError && (
            <GeminiErrorAlert
              error={interactionError}
              className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            />
          )}

          {interactionResult && !checking && (() => {
            const meta = getSeverityMeta(interactionResult.severity);
            const StatusIcon = meta.Icon;
            return (
              <div className={`mt-4 space-y-3 rounded-2xl border p-4 sm:p-5 ${meta.containerClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusIcon className="h-5 w-5 shrink-0" />
                    <span className="font-display text-sm font-extrabold">{meta.statusTitle}</span>
                  </div>
                  <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${meta.badgeClass}`}>
                    {interactionResult.severityLabelAr}
                  </span>
                </div>
                <p className="text-sm font-semibold leading-relaxed">{interactionResult.summaryAr}</p>
                {interactionResult.mechanismAr && (
                  <div className="border-t border-current/15 pt-2.5 text-xs leading-relaxed">
                    <strong>الآلية العلمية:</strong> {interactionResult.mechanismAr}
                  </div>
                )}
                {interactionResult.recommendationsAr && (
                  <div className="rounded-xl bg-white/60 p-3 text-xs font-bold dark:bg-slate-950/40">
                    توصيات السلامة: {interactionResult.recommendationsAr}
                  </div>
                )}
                {interactionResult.consultWarning && (
                  <p className="text-[11px] font-semibold opacity-90">
                    {interactionResult.consultWarning}
                  </p>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* Family Members List */}
      {members.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white/80 p-10 text-center dark:border-slate-700 dark:bg-slate-900/60">
          <Users className="mx-auto h-10 w-10 text-slate-400 dark:text-slate-500" />
          <p className="mt-3 font-display text-base font-bold text-slate-800 dark:text-slate-200">
            لا يوجد أفراد مسجلون بعد
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            أضف اسماً من الأعلى لبدء تسجيل الأدوية
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {members.map((member) => {
            const draft = draftsByMember[member.id] || EMPTY_DRAFT;
            const canCheckInteraction = member.medications.length >= 2;
            const isCopied = copiedMemberId === member.id;

            return (
              <article
                key={member.id}
                className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="space-y-4">
                  {/* Member Header */}
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 font-display text-sm font-extrabold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                        {member.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate font-display text-base font-extrabold text-slate-900 dark:text-white">
                          {member.name}
                        </h2>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {member.medications.length === 0
                            ? 'لا توجد أدوية'
                            : `${member.medications.length} دواء مسجل`}
                          {emergenciesAllergies ? ` · الحساسية: ${emergenciesAllergies}` : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteMember(member.id)}
                      title={`حذف ${member.name}`}
                      aria-label={`حذف ${member.name}`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50/70 text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Add Medication Form */}
                  <form
                    onSubmit={(e) => handleAddMedication(e, member.id)}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => updateDraft(member.id, { name: e.target.value })}
                      placeholder="اسم الدواء *"
                      aria-label={`اسم الدواء لـ ${member.name}`}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 outline-hidden focus:border-teal-600 focus:bg-white sm:col-span-5 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <input
                      type="text"
                      value={draft.strength}
                      onChange={(e) => updateDraft(member.id, { strength: e.target.value })}
                      placeholder="التركيز (اختياري)"
                      aria-label={`التركيز لـ ${member.name}`}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 outline-hidden focus:border-teal-600 focus:bg-white sm:col-span-3 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <input
                      type="text"
                      value={draft.timingNote}
                      onChange={(e) => updateDraft(member.id, { timingNote: e.target.value })}
                      placeholder="التوقيت (اختياري)"
                      aria-label={`ملاحظة التوقيت لـ ${member.name}`}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 outline-hidden focus:border-teal-600 focus:bg-white sm:col-span-4 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!draft.name.trim()}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-12 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة دواء</span>
                    </button>
                  </form>

                  {/* Medications List */}
                  {member.medications.length > 0 && (
                    <ul className="space-y-2">
                      {member.medications.map((med) => (
                        <li
                          key={med.id}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Pill className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                              <span className="text-sm font-bold text-slate-900 dark:text-white">
                                {med.name}
                              </span>
                              {med.strength && (
                                <span
                                  dir="ltr"
                                  className="rounded-md bg-teal-100/80 px-1.5 py-0.5 font-mono-num text-[11px] font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-300"
                                >
                                  {med.strength}
                                </span>
                              )}
                            </div>
                            {med.timingNote && (
                              <p className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                                <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                                <span>{med.timingNote}</span>
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteMedication(member.id, med.id)}
                            title={`حذف ${med.name}`}
                            aria-label={`حذف ${med.name}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Member Actions */}
                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={!canCheckInteraction}
                    onClick={() => handleOpenMemberInteractionCheck(member)}
                    title={
                      canCheckInteraction
                        ? `فحص تعارض أدوية ${member.name}`
                        : 'يتطلب دواءين على الأقل لتفعيل الفحص'
                    }
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:bg-teal-600 dark:hover:bg-teal-700 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                    <span>فحص تعارض أدوية {member.name}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopySummary(member)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 transition-colors hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-slate-800"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        <span>نسخ ملخص للدكتور</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
