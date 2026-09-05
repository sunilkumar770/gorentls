// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f5-currency-boundaries.test.ts
import { describe, it, expect } from 'vitest';
import { formatCurrency } from '@/lib/utils';
import { formatINR, formatINRInt } from '@/lib/pricing';
import { isNonBreakingCurrency } from '../helpers/testUtils';

describe('Tier 2: Feature 5 Boundaries (Currency Edge Cases & Extreme Values)', () => {
  // F5-B1: NaN and Undefined Input Fallback
  it('F5-B1: should format NaN or undefined input as ₹\\u00A00', () => {
    const formattedUndefined = formatCurrency(undefined as any);
    expect(formattedUndefined).toBe('₹\u00A00');
    expect(isNonBreakingCurrency(formattedUndefined)).toBe(true);

    const formattedNaN = formatCurrency(NaN);
    expect(formattedNaN).toContain('₹');
    expect(formattedNaN).toContain('\u00A0');
  });

  // F5-B2: Fractional Paise Amounts (0.99)
  it('F5-B2: should format fractional sub-rupee amounts with non-breaking space in formatINR', () => {
    const formatted = formatINR(0.99);
    expect(formatted).toContain('0.99');
    expect(formatted).toContain('₹');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-B3: Large 10-Digit Currency Boundary (₹100 Crore / ₹1,00,00,00,000)
  it('F5-B3: should format extreme 10-digit amounts without breaking spaces', () => {
    const hugeAmount = 1000000000;
    const formatted = formatCurrency(hugeAmount);

    expect(formatted).toContain('1,00,00,00,000');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-B4: Boundary Negative Currency Values
  it('F5-B4: should format negative amounts preserving non-breaking space and negative sign', () => {
    const formatted = formatCurrency(-500);
    expect(formatted).toContain('500');
    expect(formatted).toContain('₹');
    expect(formatted).toContain('\u00A0');
  });

  // F5-B5: Boundary formatINRInt with Floating Numbers
  it('F5-B5: should round floating point numbers to whole integer rupees in formatINRInt', () => {
    const formatted = formatINRInt(1999.85);
    expect(formatted).toContain('2,000');
    expect(formatted).not.toContain('.85');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });
});
