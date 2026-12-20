// Shared input validation for free-text forms (profile, pelada config) — the
// goal is to catch a typo/garbage value client-side with a visible message
// instead of silently coercing it to 0/undefined and sending that to Supabase.

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** "HH:MM", 00-23 / 00-59. Empty string is valid — hora is optional everywhere it's used. */
export function isValidHora(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const m = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return !!m;
}

/** Auto-inserts the `:` separator as the user types digits for HH:MM. */
export function maskHora(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 4);
  if (digits.length > 2) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  return digits;
}

/** Auto-inserts `/` separators and limits a date to DD/MM/AAAA while typing. */
export function maskDate(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/** Real calendar validity (rejects 31/02, 30/02 etc.), not just the DD/MM/AAAA shape. */
export function isValidCalendarDate(day: number, month: number, year: number): boolean {
  if (month < 1 || month > 12) return false;
  const daysInMonth = new Date(year, month, 0).getDate();
  return day >= 1 && day <= daysInMonth;
}

/** Date of a specific round. A weekday alone (for example, "sábado") is a
 * recurrence, not a date players can use to tell which round is happening. */
export function isValidRoundDate(value: string): boolean {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return false;
  return isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Chip labels for a weekday picker, index-aligned with JS `Date#getDay()`
 *  (0=domingo..6=sábado) — shared so the "Configurações da pelada" and
 *  "Nova pelada" pickers can't drift apart. */
export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Next occurrence of the given weekday (0=domingo..6=sábado) from today,
 *  inclusive — "toda sábado" prefills with today's date if today IS sábado,
 *  matching how someone marking a round the day-of would expect it to read.
 *  Formats as DD/MM/AAAA, same shape the round-date field expects. */
export function nextDateForWeekday(diaSemana: number, from = new Date()): string {
  const daysAhead = (diaSemana - from.getDay() + 7) % 7;
  const target = new Date(from.getFullYear(), from.getMonth(), from.getDate() + daysAhead);
  const dd = String(target.getDate()).padStart(2, '0');
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${target.getFullYear()}`;
}

/** True if a DD/MM/AAAA round date has already passed (before today, exclusive
 *  of today) — used to avoid prefilling "Marcar pelada" with a stale date left
 *  over from a cancelled round or a past week's config. */
export function isPastDate(value: string, from = new Date()): boolean {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return false;
  const target = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  return target.getTime() < today.getTime();
}

export interface ParsedNumber {
  value?: number;
  error?: string;
}

/** Whole-number field (capacidade, limites de vaga). Empty is valid (means "sem limite"). */
export function parseIntField(raw: string, { min = 1, max }: { min?: number; max?: number } = {}): ParsedNumber {
  const trimmed = raw.trim();
  if (!trimmed) return { value: undefined };
  if (!/^\d+$/.test(trimmed)) {
    return { error: 'Digite um número inteiro válido.' };
  }
  const parsed = parseInt(trimmed, 10);
  if (parsed < min) {
    return { error: `O número deve ser pelo menos ${min}.` };
  }
  if (max !== undefined && parsed > max) {
    return { error: `O número deve ser no máximo ${max}.` };
  }
  return { value: parsed };
}
