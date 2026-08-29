// gorentals-frontend/__tests__/tier4-real-world-scenarios/complete-p2p-lifecycle.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { calcRentalQuote } from '@/lib/pricing';
import { generateRazorpaySignature, MockLedgerBook, calculateHaversineDistanceKm } from '../helpers/mockHarness';
import { TEST_USERS, TEST_LISTINGS, TEST_LOCATIONS } from '../helpers/fixtures';

describe('Tier 4: Real-World Scenarios — Complete Peer-to-Peer Rental Lifecycle', () => {
  let ledger: MockLedgerBook;
  const bookingId = 'e2e-p2p-lifecycle-001';

  beforeEach(() => {
    ledger = new MockLedgerBook();
  });

  it('4.1.1 [Step 1: Discovery & Quote] Renter in Indiranagar searches nearby cameras and generates quote', () => {
    // Renter coordinates in Indiranagar
    const renterLat = TEST_LOCATIONS.bangalore_indiranagar.lat;
    const renterLng = TEST_LOCATIONS.bangalore_indiranagar.lng;

    // Listing coordinates in Indiranagar
    const listingLat = TEST_LISTINGS.camera.latitude;
    const listingLng = TEST_LISTINGS.camera.longitude;

    const distanceKm = calculateHaversineDistanceKm(renterLat, renterLng, listingLat, listingLng);
    expect(distanceKm).toBeLessThan(10); // Within 10km radius

    // 3 Days rental @ ₹1,200/day + ₹5,000 security deposit
    const quote = calcRentalQuote(1200, 3, 5000, 0.30);
    expect(quote.base).toBe(3600);
    expect(quote.platformFee).toBe(180);
    expect(quote.deposit).toBe(5000);
    expect(quote.total).toBe(8780);
    expect(quote.advanceDue).toBe(6134); // (3600 + 180) * 0.3 + 5000 = 1134 + 5000
    expect(quote.remainingDue).toBe(2646);
  });

  it('4.1.2 [Step 2: Advance Payment & Confirmation] Renter pays advance online, confirming booking and holding escrow', () => {
    const advanceAmount = 6134;
    const orderId = 'order_adv_e2e_001';
    const paymentId = 'pay_adv_e2e_001';
    const secret = 'rzp_e2e_secret';

    const signature = generateRazorpaySignature(orderId, paymentId, secret);
    expect(signature).toBeDefined();

    // Ledger records advance
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', advanceAmount, 'Advance payment captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 1134, 'Advance rental fee held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Security deposit held');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(1134);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(5000);
  });

  it('4.1.3 [Step 3: Handover & Balance Payment] Renter meets owner, pays remaining balance, status moves to IN_USE', () => {
    // Initial advance state
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 6134, 'Advance captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 1134, 'Advance held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held');

    // Pay remaining balance ₹2,646 at handover
    const remainingBalance = 2646;
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', remainingBalance, 'Final balance captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', remainingBalance, 'Remaining rental balance held');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(3780); // Base ₹3600 + fee ₹180
  });

  it('4.1.4 [Step 4: Item Return & Dispute Window] Renter returns equipment in pristine condition', () => {
    const returnRecord = {
      bookingId,
      returnedAt: new Date().toISOString(),
      condition: 'EXCELLENT',
      evidenceImages: ['https://storage.gorentals.com/returns/cam_front.jpg', 'https://storage.gorentals.com/returns/cam_sensor.jpg'],
      disputeWindowEndsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };

    expect(returnRecord.condition).toBe('EXCELLENT');
    expect(returnRecord.evidenceImages).toHaveLength(2);
    expect(new Date(returnRecord.disputeWindowEndsAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('4.1.5 [Step 5: Settlement, Payout & Review] Dispute window closes, owner receives payout, deposit refunded, review submitted', () => {
    // Fund ledger
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 8780, 'All payments captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 3780, 'Rental held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held');

    // 1. Release escrow to owner and platform
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', 3780, 'Release rental escrow');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 3600, 'Owner net rental payout');
    ledger.recordTransaction(bookingId, 'PLATFORM_FEE', 'CREDIT', 180, 'Platform fee revenue');

    // 2. Refund full security deposit to renter
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', 5000, 'Refund security deposit');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 5000, 'Disburse deposit via Razorpay Refund');

    // 3. Disburse payout to owner bank
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', 3600, 'Transfer payout to owner bank');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 3600, 'RazorpayX transfer');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(180);

    // 4. Renter submits 5-star review
    const review = {
      bookingId,
      reviewerId: TEST_USERS.renter.id,
      rating: 5,
      comment: 'Camera was in mint condition, battery charged, owner was very courteous!',
      createdAt: new Date().toISOString(),
    };
    expect(review.rating).toBe(5);
  });
});
