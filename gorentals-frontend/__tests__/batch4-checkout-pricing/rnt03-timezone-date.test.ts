import { describe, it, expect } from 'vitest';
import { isDateInPastIST, formatISTDate } from '@/lib/date-utils';

describe('RNT-03: Timezone UTC Midnight Past-Date Parsing', () => {
  it('should evaluate start date 2026-09-02 as valid (not in past) at UTC 00:01 on 2026-09-02 (IST 05:31)', () => {
    const referenceNow = new Date('2026-09-02T00:01:00.000Z');
    const isPast = isDateInPastIST('2026-09-02', referenceNow);
    expect(isPast).toBe(false);
  });

  it('should reject past start date 2026-09-01 when current time is 2026-09-02 in IST', () => {
    const referenceNow = new Date('2026-09-02T00:01:00.000Z');
    const isPast = isDateInPastIST('2026-09-01', referenceNow);
    expect(isPast).toBe(true);
  });

  it('should accept future start date 2026-09-03 when current time is 2026-09-02 in IST', () => {
    const referenceNow = new Date('2026-09-02T00:01:00.000Z');
    const isPast = isDateInPastIST('2026-09-03', referenceNow);
    expect(isPast).toBe(false);
  });

  it('should correctly format date in IST YYYY-MM-DD format', () => {
    const d = new Date('2026-09-01T20:00:00.000Z'); // 01:30 AM IST on Sept 2
    expect(formatISTDate(d)).toBe('2026-09-02');
  });

  it('should preserve calendar date strings without timezone shifts', () => {
    expect(formatISTDate('2026-09-02')).toBe('2026-09-02');
  });
});
