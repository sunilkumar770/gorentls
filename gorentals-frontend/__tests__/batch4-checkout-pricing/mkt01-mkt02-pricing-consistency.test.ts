import { describe, it, expect } from 'vitest';
import { PRICING_CONFIG, calcRentalQuote } from '@/lib/pricing';

describe('MKT-01 & MKT-02: Pricing Configuration & Owner Payout Alignment', () => {
  it('should have 0% owner commission in Phase 1 config', () => {
    expect(PRICING_CONFIG.OWNER_COMMISSION).toBe(0.00);
  });

  it('should have 5% platform fee rate in Phase 1 config', () => {
    expect(PRICING_CONFIG.PLATFORM_FEE_RATE).toBe(0.05);
  });

  it('should ensure owner receives 100% of base rental price (plus deposit) without owner commission deductions', () => {
    const dailyRate = 1000;
    const days = 5;
    const deposit = 2000;

    const quote = calcRentalQuote(dailyRate, days, deposit);

    expect(quote.base).toBe(5000);
    expect(quote.platformFee).toBe(250); // 5% of 5000 paid by renter
    expect(quote.deposit).toBe(2000);
    expect(quote.total).toBe(7250); // 5000 + 250 fee + 2000 deposit
    expect(quote.ownerPayout).toBe(7000); // 100% base (5000) + deposit (2000)
  });
});
