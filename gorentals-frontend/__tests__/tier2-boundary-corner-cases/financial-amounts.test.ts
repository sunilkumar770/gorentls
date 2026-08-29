// gorentals-frontend/__tests__/tier2-boundary-corner-cases/financial-amounts.test.ts
import { describe, it, expect } from 'vitest';
import { calcQuotePhase1, calcRentalQuote } from '@/lib/pricing';

describe('Tier 2: Boundary & Corner Cases — Financial Amounts & Arithmetic Precision', () => {
  it('2.2.1 should safely guard against zero amount rental calculations', () => {
    const quote = calcQuotePhase1(0, 0, 0.30);
    expect(quote.base).toBe(0);
    expect(quote.platformFee).toBe(0);
    expect(quote.gst).toBe(0);
    expect(quote.total).toBe(0);
    expect(quote.advanceDue).toBe(0);
    expect(quote.remainingDue).toBe(0);
  });

  it('2.2.2 should clamp negative rental amounts to 0 to prevent underflow exploits', () => {
    const quote = calcQuotePhase1(-500, -1000, 0.30);
    expect(quote.base).toBe(0);
    expect(quote.deposit).toBe(0);
    expect(quote.total).toBe(0);
  });

  it('2.2.3 should round fractional paise with exact 2 decimal place precision', () => {
    // Rental base ₹1,234.567 -> 5% fee = ₹61.72835 -> rounded to ₹61.73
    const quote = calcQuotePhase1(1234.57, 0, 0.30);
    expect(quote.platformFee).toBe(61.73);
    // Subtotal: 1234.57 + 61.73 = 1296.30
    // Advance 30%: 1296.30 * 0.3 = 388.89
    expect(quote.advanceDue).toBe(388.89);
    // Remaining: 1296.30 - 388.89 = 907.41
    expect(quote.remainingDue).toBe(907.41);
    expect(quote.advanceDue + quote.remainingDue).toBe(quote.total);
  });

  it('2.2.4 should handle extreme large value transactions without precision overflow', () => {
    // ₹10,00,000 industrial generator rental with ₹5,00,000 security deposit
    const largeRental = 1000000;
    const largeDeposit = 500000;
    const quote = calcQuotePhase1(largeRental, largeDeposit, 0.50);

    expect(quote.base).toBe(1000000);
    expect(quote.platformFee).toBe(50000); // 5% of 10L = 50k
    expect(quote.deposit).toBe(500000);
    expect(quote.total).toBe(1550000);
    // Advance: (1000000 + 50000) * 0.5 + 500000 = 525000 + 500000 = 1025000
    expect(quote.advanceDue).toBe(1025000);
    expect(quote.remainingDue).toBe(525000);
  });

  it('2.2.5 should clamp advance percentages strictly between 0% and 100%', () => {
    // Negative percentage clamped to 0%
    const quoteZeroPct = calcQuotePhase1(1000, 500, -0.5);
    expect(quoteZeroPct.advanceDue).toBe(500); // Only deposit upfront
    expect(quoteZeroPct.remainingDue).toBe(1050);

    // Excessive percentage > 1 clamped to 100%
    const quoteMaxPct = calcQuotePhase1(1000, 500, 2.5);
    expect(quoteMaxPct.advanceDue).toBe(1550); // 100% upfront
    expect(quoteMaxPct.remainingDue).toBe(0);
  });

  it('2.2.6 should handle zero security deposit rentals seamlessly', () => {
    const quote = calcRentalQuote(500, 2, 0, 0.30);
    expect(quote.base).toBe(1000);
    expect(quote.deposit).toBe(0);
    expect(quote.platformFee).toBe(50);
    expect(quote.total).toBe(1050);
    expect(quote.advanceDue).toBe(315);
    expect(quote.remainingDue).toBe(735);
  });
});
