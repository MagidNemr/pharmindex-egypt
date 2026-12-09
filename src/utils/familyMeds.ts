export interface FamilyMedication {
  id: string;
  name: string;
  strength?: string;
  timingNote?: string;
}

export interface FamilyMember {
  id: string;
  name: string;
  medications: FamilyMedication[];
  createdAt: number;
}

const FAMILY_MEDS_STORAGE_KEY = 'egypt_drug_family_meds_v1';

const EMERGENCY_CARD_STORAGE_KEYS = [
  'egypt_drug_emergency_card',
  'egypt_drug_index_emergency_card',
  'emergency_card',
  'medical_emergency_card',
];

function makeId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createFamilyMember(name: string): FamilyMember {
  return {
    id: makeId('member'),
    name: name.trim(),
    medications: [],
    createdAt: Date.now(),
  };
}

export function createFamilyMedication(input: {
  name: string;
  strength?: string;
  timingNote?: string;
}): FamilyMedication {
  const cleanStrength = input.strength?.trim();
  const cleanTiming = input.timingNote?.trim();
  return {
    id: makeId('med'),
    name: input.name.trim(),
    ...(cleanStrength ? { strength: cleanStrength } : {}),
    ...(cleanTiming ? { timingNote: cleanTiming } : {}),
  };
}

export function loadFamilyMembers(): FamilyMember[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(FAMILY_MEDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item): item is FamilyMember => {
        return (
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          item.name.trim().length > 0 &&
          Array.isArray(item.medications)
        );
      })
      .map((member) => ({
        id: member.id,
        name: member.name.trim(),
        createdAt: typeof member.createdAt === 'number' ? member.createdAt : Date.now(),
        medications: member.medications
          .filter(
            (med): med is FamilyMedication =>
              Boolean(med) &&
              typeof med === 'object' &&
              typeof med.id === 'string' &&
              typeof med.name === 'string' &&
              med.name.trim().length > 0
          )
          .map((med) => ({
            id: med.id,
            name: med.name.trim(),
            ...(typeof med.strength === 'string' && med.strength.trim()
              ? { strength: med.strength.trim() }
              : {}),
            ...(typeof med.timingNote === 'string' && med.timingNote.trim()
              ? { timingNote: med.timingNote.trim() }
              : {}),
          })),
      }));
  } catch {
    return [];
  }
}

export function saveFamilyMembers(members: FamilyMember[]): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(FAMILY_MEDS_STORAGE_KEY, JSON.stringify(members));
    return true;
  } catch {
    return false;
  }
}

export function readEmergencyAllergies(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';

    for (const key of EMERGENCY_CARD_STORAGE_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') continue;

      const candidate =
        parsed.allergies ??
        parsed.allergy ??
        parsed.drugAllergies ??
        parsed.drug_allergies ??
        parsed['الحساسية'];

      if (Array.isArray(candidate)) {
        const joined = candidate
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .join('، ');
        if (joined) return joined;
      } else if (typeof candidate === 'string' && candidate.trim()) {
        return candidate.trim();
      }
    }
    return '';
  } catch {
    return '';
  }
}

export function formatDoctorSummary(member: FamilyMember, allergies?: string): string {
  const lines: string[] = [`الاسم: ${member.name}`];

  if (member.medications.length === 0) {
    lines.push('الأدوية الحالية: لا توجد أدوية مسجلة');
  } else {
    lines.push('الأدوية الحالية:');
    member.medications.forEach((med, index) => {
      const parts = [med.name];
      if (med.strength) parts.push(`(${med.strength})`);
      if (med.timingNote) parts.push(`- ${med.timingNote}`);
      lines.push(`${index + 1}. ${parts.join(' ')}`);
    });
  }

  const cleanAllergies = allergies?.trim();
  if (cleanAllergies) {
    lines.push(`الحساسية: ${cleanAllergies}`);
  }

  return lines.join('\n');
}
