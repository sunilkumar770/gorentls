const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getTodayISTDate(baseDate: Date = new Date()): string {
  return IST_FORMATTER.format(baseDate);
}

export function shiftISTDate(offsetDays: number, baseDate: Date = new Date()): string {
  const todayStr = getTodayISTDate(baseDate);
  const [y, m, d] = todayStr.split('-').map(Number);
  const utcMidnight = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = utcMidnight.getUTCFullYear();
  const mm = String(utcMidnight.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utcMidnight.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function futureISTDate(offsetDays: number, baseDate: Date = new Date()): string {
  if (offsetDays < 0) throw new Error(`futureISTDate requires offsetDays >= 0, got ${offsetDays}`);
  return shiftISTDate(offsetDays, baseDate);
}

export function pastISTDate(daysAgo: number, baseDate: Date = new Date()): string {
  if (daysAgo <= 0) throw new Error(`pastISTDate requires daysAgo > 0, got ${daysAgo}`);
  return shiftISTDate(-daysAgo, baseDate);
}

export function istDateParts(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return {
    year,
    monthIndex: month - 1,
    day,
    monthStart: new Date(year, month - 1, 1),
    localDate: new Date(year, month - 1, day),
  };
}
