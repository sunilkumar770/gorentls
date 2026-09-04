/**
 * src/utils/dateIST.ts
 * Date utility strictly pinned to Indian Standard Time (IST, Asia/Kolkata).
 * Ensures serverless and edge environments running in UTC do not experience
 * midnight rollover drift between 00:00 IST and 05:30 IST (18:30 UTC - 23:59 UTC).
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export function getTodayIST(referenceDate: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST_TIMEZONE }).format(referenceDate);
}

export function isDateInPastIST(dateStr: string, referenceDate: Date = new Date()): boolean {
  const todayIST = getTodayIST(referenceDate);
  return dateStr < todayIST;
}

export function isDateActiveOrFutureIST(dateStr: string, referenceDate: Date = new Date()): boolean {
  const todayIST = getTodayIST(referenceDate);
  return dateStr >= todayIST;
}
