// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f4-pricing-boundaries.test.ts
import { describe, it, expect } from 'vitest';
import { calcQuotePhase1, calcRentalQuote } from '@/lib/pricing';

describe('Tier 2: Feature 4 Boundaries (Pricing & Financial Edge Cases)', () => {
  // F4-B1: Zero-rupee Promotional Rental
  it('F4-B1: should safely calculate ₹0 rental rate without division by zero or NaN', () => {
    const quote = calcRentalQuote(0, 5, 1000);

    expect(quote.base).toBe(0);
    expect(quote.platformFee).toBe(0);
    expect(quote.deposit).toBe(1000);
    expect(quote.total).toBe(1000);
    expect(quote.ownerPayout).toBe(1000);
  });

  // F4-B2: Minimum 1-Day Rental Boundary
  it('F4-B2: should accurately compute minimum 1-day duration booking boundary', () => {
    const quote = calcRentalQuote(1200, 1, 500);

    expect(quote.base).toBe(1200);
    expect(quote.platformFee).toBe(60); // 5% of 1200
    expect(quote.deposit).toBe(500);
    expect(quote.total).toBe(1760);
    expect(quote.ownerPayout).toBe(1700); // 1200 + 500
  });

  // F4-B3: Extended Long-term 365-Day Rental
  it('F4-B3: should calculate 365-day annual rental without floating point degradation', () => {
    const quote = calcRentalQuote(500, 365, 10000);
    const expectedBase = 500 * 365; // 182500
    const expectedFee = expectedBase * 0.05; // 9125

    expect(quote.base).toBe(expectedBase);
    expect(quote.platformFee).toBe(expectedFee);
    expect(quote.total).toBe(expectedBase + expectedFee + 10000);
    expect(quote.ownerPayout).toBe(expectedBase + 10000);
  });

  // F4-B4: Extreme High-Value Cinema Equipment Rental (₹10,00,000)
  it('F4-B4: should process large financial amounts (₹10,00,000+) without overflow', () => {
    const base = 1000000;
    const deposit = 200000;
    const quote = calcQuotePhase1(base, deposit);

    expect(quote.base).toBe(1000000);
    expect(quote.platformFee).toBe(50000); // 5% of 10L is 50k
    expect(quote.deposit).toBe(200000);
    expect(quote.total).toBe(1250000);
    expect(quote.ownerPayout).toBe(1200000);
  });

  // F4-B5: Half-Up Decimal Rounding Integrity
  it('F4-B5: should round half-up at 2 decimal places to match backend Java BigDecimal precision', () => {
    // 33.33 * 0.05 = 1.6665 -> rounds to 1.67
    const quote = calcQuotePhase1(33.33, 0);
    expect(quote.platformFee).toBe(1.67);
    expect(quote.total).toBe(35.00); // 33.33 + 1.67
  });

  // F4-B6: Negative and NaN Input Protection
  it('F4-B6: should clamp negative or NaN amounts safely to 0', () => {
    const quoteNeg = calcRentalQuote(-500, -3, -100);
    expect(quoteNeg.base).toBe(0);
    expect(quoteNeg.platformFee).toBe(0);
    expect(quoteNeg.total).toBe(0);
    expect(quoteNeg.ownerPayout).toBe(0);

    const quoteNaN = calcRentalQuote(NaN, NaN, NaN);
    expect(quoteNaN.base).toBe(0);
    expect(quoteNaN.platformFee).toBe(0);
    expect(quoteNaN.total).toBe(0);
  });
});
