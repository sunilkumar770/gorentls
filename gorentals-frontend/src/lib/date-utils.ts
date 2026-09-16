import { getTodayIST, isDateInPastIST as isDateInPastISTBase } from '@/utils/dateIST';

/**
 * Date utility functions for calendar-day and timezone normalization.
 * Standardizes on IST (Asia/Kolkata, UTC+05:30) for marketplace booking validity.
 * Delegates to canonical @/utils/dateIST.
 */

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
export function isDateInPastIST(dateInput: Date | string, referenceNow: Date = new Date()): boolean {
  const targetDay = formatISTDate(dateInput);
  return isDateInPastISTBase(targetDay, referenceNow);
}
