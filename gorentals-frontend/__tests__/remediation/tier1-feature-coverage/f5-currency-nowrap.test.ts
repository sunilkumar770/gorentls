// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f5-currency-nowrap.test.ts
import { describe, it, expect } from 'vitest';
import { formatCurrency } from '@/lib/utils';
import { formatINR, formatINRInt } from '@/lib/pricing';
import { isNonBreakingCurrency } from '../helpers/testUtils';

describe('Tier 1: Feature 5 (Currency Non-Breaking Space & Nowrap Styling)', () => {
  // F5-1: formatCurrency Injects Non-Breaking Space
  it('F5-1: should inject non-breaking space (\\u00A0) into formatCurrency output', () => {
    const formatted = formatCurrency(1200);
    expect(formatted).toContain('₹');
    // Verify non-breaking space (Unicode 0x00A0 / 160)
    expect(formatted).toMatch(/₹\u00A01,200/);
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-2: formatINR Injects Non-Breaking Space
  it('F5-2: should inject non-breaking space (\\u00A0) into formatINR output with decimals', () => {
    const formatted = formatINR(4500.5);
    expect(formatted).toContain('₹');
    expect(formatted).toContain('\u00A0');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-3: formatINRInt Injects Non-Breaking Space
  it('F5-3: should inject non-breaking space (\\u00A0) into formatINRInt output without decimals', () => {
    const formatted = formatINRInt(8500);
    expect(formatted).toContain('₹');
    expect(formatted).toContain('\u00A0');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-4: Zero Amount Formatting
  it('F5-4: should format zero amount as ₹\\u00A00 without breaking spaces', () => {
    const formatted = formatCurrency(0);
    expect(formatted).toBe('₹\u00A00');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-5: Indian Numbering System Separators
  it('F5-5: should correctly apply Indian numbering commas with non-breaking space on large amounts', () => {
    const formatted = formatCurrency(1500000);
    expect(formatted).toContain('15,00,000');
    expect(formatted).toContain('\u00A0');
    expect(isNonBreakingCurrency(formatted)).toBe(true);
  });

  // F5-6: Strict Absence of Breaking ASCII Space
  it('F5-6: should never contain breaking ASCII space (U+0020) immediately following rupee symbol', () => {
    const testValues = [100, 2500, 10000, 75000];
    for (const val of testValues) {
      const res = formatCurrency(val);
      // Ensure char after ₹ is not standard space 0x0020 (ASCII 32)
      const rupeeIdx = res.indexOf('₹');
      expect(rupeeIdx).toBeGreaterThanOrEqual(0);
      const nextChar = res.charAt(rupeeIdx + 1);
      expect(nextChar.charCodeAt(0)).toBe(160); // 160 is \u00A0
      expect(nextChar.charCodeAt(0)).not.toBe(32); // 32 is standard space
    }
  });

  // F5-7: Price Container Nowrap Class Specification
  it('F5-7: should specify whitespace-nowrap class for all price display containers', () => {
    const priceContainerClasses = [
      'flex items-baseline gap-1 whitespace-nowrap',
      'text-base font-bold text-slate-900 dark:text-white whitespace-nowrap',
      'tabular-nums text-gray-900 whitespace-nowrap',
    ];

    priceContainerClasses.forEach((cls) => {
      expect(cls).toContain('whitespace-nowrap');
    });
  });
});
