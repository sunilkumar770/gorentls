/**
 * src/utils/dateIST.ts
 * Single source of truth for Indian Standard Time (IST, Asia/Kolkata) date calculations.
 * Ensures serverless, edge, and browser runtimes do not suffer from UTC rollover drift
 * or inconsistencies between calendar days and ISO timestamps (QUAL-05).
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's date formatted as YYYY-MM-DD in IST (Asia/Kolkata).
 */
export function getTodayIST(referenceDate: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST_TIMEZONE }).format(referenceDate);
}

/**
 * Formats a Date object or ISO string as YYYY-MM-DD in IST (Asia/Kolkata).
 * If a plain calendar string YYYY-MM-DD is passed, it is preserved without shifting.
 */
export function formatISTDate(date: Date | string): string {
  if (typeof date === 'string' && !date.includes('T')) {
    return date.trim().slice(0, 10);
  }
  const d = typeof date === 'string' ? new Date(date) : date;
  return getTodayIST(d);
}

/**
 * Checks if a given start date (string or Date) represents a calendar day before today in IST.
 * Same-day bookings created in IST evaluate as valid (false).
 */
export function isDateInPastIST(dateInput: Date | string, referenceDate: Date = new Date()): boolean {
  const targetDay = formatISTDate(dateInput);
  const todayIST = getTodayIST(referenceDate);
  return targetDay < todayIST;
}

/**
 * Checks if a given date (string or Date) represents today or a future day in IST.
 */
export function isDateActiveOrFutureIST(dateInput: Date | string, referenceDate: Date = new Date()): boolean {
  const targetDay = formatISTDate(dateInput);
  const todayIST = getTodayIST(referenceDate);
  return targetDay >= todayIST;
}
