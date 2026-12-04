import type { PillReminder } from '../types.ts';

export const REMINDERS_STORAGE_KEY = 'egypt_drug_index_reminders';

export function readStoredReminders(): PillReminder[] {
  try {
    const raw = localStorage.getItem(REMINDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (r): r is PillReminder =>
            Boolean(r) &&
            Number.isInteger(r.drugId) &&
            typeof r.intervalHours === 'number' &&
            typeof r.nextDoseAt === 'number'
        )
      : [];
  } catch {
    return [];
  }
}

export function playReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // Audio playback blocked prior to user gesture
  }
}

export function formatRemainingAr(nextDoseAt: number): string {
  const diffMs = nextDoseAt - Date.now();
  if (diffMs <= 0) return 'حان الموعد الآن';
  const totalMins = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0 && mins > 0) return `بعد ${hours} س و ${mins} د`;
  if (hours > 0) return `بعد ${hours} ساعة`;
  return `بعد ${mins} دقيقة`;
}
