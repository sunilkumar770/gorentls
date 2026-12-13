/**
 * src/lib/date-utils.ts
 * Re-exports canonical IST date normalization logic from @/utils/dateIST (QUAL-05).
 * Standardizes on IST (Asia/Kolkata, UTC+05:30) for marketplace booking validity.
 */

export {
  IST_TIMEZONE,
  getTodayIST,
  formatISTDate,
  isDateInPastIST,
  isDateActiveOrFutureIST,
  formatISTDisplayDate,
  formatISTDisplayDateShort,
  formatISTTime,
  formatISTDateTime,
} from '@/utils/dateIST';
