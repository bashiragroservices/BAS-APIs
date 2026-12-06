import { z } from 'zod';

export const paymentMethodSchema = z.enum([
  'Cash',
  'Bank Transfer',
  'Cheque',
  'EasyPaisa / JazzCash',
  'JazzCash / EasyPaisa',
  'Easypaisa',
  'JazzCash',
  'Other',
]);

export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const entityStatusSchema = z.enum(['Active', 'Inactive']);
export type EntityStatus = z.infer<typeof entityStatusSchema>;

export const settlementStatusSchema = z.enum([
  'Draft',
  'Posted',
  'Paid',
  'Partial',
  'Unpaid',
  'Reversed',
]);
export type SettlementStatus = z.infer<typeof settlementStatusSchema>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function isValidCalendarDate(year: number, monthIndexZeroBased: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2100 ||
    monthIndexZeroBased < 0 ||
    monthIndexZeroBased > 11 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const dt = new Date(Date.UTC(year, monthIndexZeroBased, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === monthIndexZeroBased &&
    dt.getUTCDate() === day
  );
}

export function normalizeDateToIso(raw: string): string | null {
  const trimmed = raw.trim();

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day) ? trimmed : null;
  }

  const displayMatch = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(trimmed);
  if (displayMatch?.[1] && displayMatch[2] && displayMatch[3]) {
    const day = Number(displayMatch[1]);
    const monthToken = displayMatch[2].toLowerCase();
    const year = Number(displayMatch[3]);
    const monthIdx = MONTHS.findIndex((m) => m.toLowerCase() === monthToken);
    if (monthIdx === -1 || !isValidCalendarDate(year, monthIdx, day)) {
      return null;
    }
    const mm = String(monthIdx + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${String(year)}-${mm}-${dd}`;
  }

  return null;
}

export const isoDateSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizeDateToIso(value);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message: 'Date must be a valid calendar date in YYYY-MM-DD or DD MMM YYYY format.',
      });
      return z.NEVER;
    }
    return normalized;
  });

export function resolveDocumentIsoDate(
  isoDate?: string,
  fallbackDate?: string,
): string {
  if (isoDate) {
    const normalized = normalizeDateToIso(isoDate);
    if (normalized) return normalized;
  }
  if (fallbackDate) {
    const normalized = normalizeDateToIso(fallbackDate);
    if (normalized) return normalized;
  }
  return toIsoDate(new Date());
}

export function formatDisplayDate(input: Date | string): string {
  const iso = typeof input === 'string' ? input.slice(0, 10) : toIsoDate(input);
  const parts = iso.split('-');
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = parts[2] ?? '01';
  const monthLabel = MONTHS[monthIdx] ?? 'Jan';
  return `${day} ${monthLabel} ${String(year)}`;
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function deriveInitials(name: string): string {
  const tokens = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = tokens[0];
  if (!first) {
    return 'BA';
  }
  const second = tokens[1];
  if (!second) {
    return first.slice(0, 2).toUpperCase();
  }
  return `${first.slice(0, 1)}${second.slice(0, 1)}`.toUpperCase();
}
