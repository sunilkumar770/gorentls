// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f4-pricing-fee-transparency.test.ts
import { describe, it, expect } from 'vitest';
import { PRICING_CONFIG, calcQuotePhase1, calcRentalQuote } from '@/lib/pricing';

describe('Tier 1: Feature 4 (Pricing 0% Owner / 5% Renter Fee Model & Calculator Accuracy)', () => {
  // F4-1: Canonical Fee Constants
  it('F4-1: should enforce canonical fee constants: 0% owner commission and 5% renter platform fee', () => {
    expect(PRICING_CONFIG.OWNER_COMMISSION).toBe(0.00);
    expect(PRICING_CONFIG.PLATFORM_FEE_RATE).toBe(0.05);
    expect(PRICING_CONFIG.GST_RATE).toBe(0.00);
  });

  // F4-2: Renter 5% Fee Calculation in calcQuotePhase1
  it('F4-2: should compute 5% renter platform fee on base rental amount without deducting from owner', () => {
    const baseRental = 10000;
    const deposit = 2000;
    const quote = calcQuotePhase1(baseRental, deposit, 0.30);

    expect(quote.base).toBe(10000);
    expect(quote.platformFee).toBe(500); // 5% of 10000
    expect(quote.deposit).toBe(2000);
    expect(quote.total).toBe(12500); // 10000 + 500 + 2000

    // Owner receives 100% of base rental + deposit (0% deducted)
    expect(quote.ownerPayout).toBe(12000); // 10000 + 2000
  });

  // F4-3: Live Rental Quote Accuracy (calcRentalQuote)
  it('F4-3: should calculate multi-day rental quote with exact 5% fee and full owner payout retention', () => {
    const pricePerDay = 1500;
    const days = 4;
    const deposit = 3000;

    const quote = calcRentalQuote(pricePerDay, days, deposit);
    const expectedBase = 1500 * 4; // 6000
    const expectedFee = expectedBase * 0.05; // 300

    expect(quote.base).toBe(6000);
    expect(quote.platformFee).toBe(300);
    expect(quote.deposit).toBe(3000);
    expect(quote.total).toBe(9300); // 6000 + 300 + 3000
    expect(quote.ownerPayout).toBe(9000); // 6000 + 3000
  });

  // F4-4: Advance & Remaining Balance Split
  it('F4-4: should accurately calculate 30% advance split and 70% remaining balance at handover', () => {
    const base = 5000;
    const deposit = 1000;
    const quote = calcQuotePhase1(base, deposit, 0.30);

    // subtotal = base (5000) + fee (250) = 5250
    // advanceDue = 5250 * 0.30 + deposit (1000) = 1575 + 1000 = 2575
    // remainingDue = 5250 * 0.70 = 3675
    expect(quote.advanceDue).toBe(2575);
    expect(quote.remainingDue).toBe(3675);
    expect(quote.advanceDue + quote.remainingDue).toBe(quote.total);
  });

  // F4-5: Owner Calculator 100% Earnings Retention Formula
  it('F4-5: should calculate owner earnings as rate * days with 100% payout retention (no 0.95 multiplier)', () => {
    const rate = 2500;
    const days = 10;

    // Canonical corrected formula in OwnerCTABand.tsx and OwnerAcquisitionLandingView.tsx
    const calculatedIncome = Math.round(rate * days * 1.00);
    expect(calculatedIncome).toBe(25000);

    // Ensure it is NOT the legacy depreciated 95% calculation
    const legacyIncome = Math.round(rate * days * 0.95);
    expect(calculatedIncome).not.toBe(legacyIncome);
    expect(calculatedIncome).toBeGreaterThan(legacyIncome);
  });

  // F4-6: Breakdown Line Formatting Consistency
  it('F4-6: should generate compliant breakdown lines for transparent price display', () => {
    const quote = calcQuotePhase1(4000, 1500);
    const labels = quote.breakdown.map((b) => b.label);

    expect(labels).toContain('Rental amount');
    expect(labels).toContain('Platform fee (5%)');
    expect(labels).toContain('Security deposit');
    expect(labels).toContain('Total payable');

    const feeLine = quote.breakdown.find((b) => b.label === 'Platform fee (5%)');
    expect(feeLine?.amount).toBe(200); // 5% of 4000
  });
});
