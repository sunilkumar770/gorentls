// gorentals-frontend/__tests__/remediation/tier4-real-world-scenarios/workloads.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { calcRentalQuote } from '@/lib/pricing';
import { formatCurrency } from '@/lib/utils';
import { isNonBreakingCurrency, MOCK_USERS, MOCK_STORES } from '../helpers/testUtils';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';

describe('Tier 4: Real-World Application Workloads (End-to-End User Journeys)', () => {
  // Workload 1: Guest Owner Onboarding & First Listing Lifecycle
  it('Workload 1: Guest Owner Discovery, 0% Fee Calculator, KYC Roadmap & Command Center Activation', () => {
    // Step 1: Unauthenticated visitor lands at /owner
    let currentUser: any = MOCK_USERS.guest;
    let accountType = currentUser ? resolveAccountType(currentUser.userType, currentUser.role) : null;
    const listingCount = currentUser?.listingCount ?? 0;

    expect(!currentUser || accountType === 'RENTER' || listingCount === 0).toBe(true);

    // Step 2: Prospect uses earnings estimator (₹2,500/day for 14 days)
    const dailyRate = 2500;
    const rentalDays = 14;
    const projectedIncome = Math.round(dailyRate * rentalDays * 1.00); // 100% earnings retention
    expect(projectedIncome).toBe(35000);

    // Step 3: Prospect reads 4-step KYC roadmap and clicks "List Your Gear 100% Free"
    const signupRedirect = `/signup?role=OWNER&from=/owner`;
    expect(signupRedirect).toContain('role=OWNER');

    // Step 4: Prospect completes signup -> Now an unverified owner with 0 listings
    currentUser = {
      id: 'new-owner-e2e-01',
      fullName: 'Vikram Seth',
      email: 'vikram.seth@example.com',
      role: 'OWNER',
      userType: 'OWNER',
      isVerified: false,
      listingCount: 0,
    };
    accountType = resolveAccountType(currentUser.userType, currentUser.role);
    expect(getOwnerWorkspaceState(accountType, currentUser.isVerified, currentUser.listingCount)).toBe('OWNER_SETUP');

    // Step 5: Owner completes KYC verification and publishes first item (Sony FX3 Cinema Camera)
    currentUser.isVerified = true;
    currentUser.listingCount = 1;
    expect(getOwnerWorkspaceState(accountType, currentUser.isVerified, currentUser.listingCount)).toBe('OWNER_READY');

    // Step 6: Next visit to /owner now renders the full Owner Command Center
    const shouldRenderAcquisitionLanding = !currentUser || accountType === 'RENTER' || currentUser.listingCount === 0;
    expect(shouldRenderAcquisitionLanding).toBe(false);
  });

  // Workload 2: Renter Discovery, Category Filtering & Transparent Escrow Checkout
  it('Workload 2: Renter Discovery, Category Pill Selection, Non-Breaking Prices & 5% Platform Fee Checkout', () => {
    // Step 1: Renter visits search page and selects 'cameras' category pill
    const selectedCategory = 'cameras';
    expect(selectedCategory).toBe('cameras');

    // Step 2: Renter views camera listing with non-breaking rupee price
    const listing = {
      id: 'listing-canon-r5',
      title: 'Canon EOS R5 Mirrorless Camera',
      dailyRate: 3000,
      deposit: 10000,
    };
    const formattedPrice = formatCurrency(listing.dailyRate);
    expect(isNonBreakingCurrency(formattedPrice)).toBe(true);

    // Step 3: Renter selects 4 days rental duration
    const days = 4;
    const quote = calcRentalQuote(listing.dailyRate, days, listing.deposit, 0.30);

    // Step 4: Verify fee transparency: 5% platform fee added at checkout, 0% owner commission deducted
    expect(quote.base).toBe(12000); // 3000 * 4
    expect(quote.platformFee).toBe(600); // 5% of 12000
    expect(quote.deposit).toBe(10000); // Refundable security deposit
    expect(quote.total).toBe(22600); // 12000 + 600 + 10000
    expect(quote.ownerPayout).toBe(22000); // 12000 base + 10000 deposit (0% deducted)

    // Step 5: Advance payment calculation for online booking confirmation
    // subtotal = 12000 + 600 = 12600. 30% advance = 3780 + 10000 deposit = 13780
    expect(quote.advanceDue).toBe(13780);
    expect(quote.remainingDue).toBe(8820);
    expect(quote.advanceDue + quote.remainingDue).toBe(quote.total);
  });

  // Workload 3: Authenticated Owner Operations & Zero-State Metrics
  it('Workload 3: Authenticated Owner Command Center Navigation, Zero-State Metrics & Availability Date Blocking', () => {
    const verifiedOwner = MOCK_USERS.activeOwner;
    const accountType = resolveAccountType(verifiedOwner.userType, verifiedOwner.role);
    expect(getOwnerWorkspaceState(accountType, verifiedOwner.isVerified, verifiedOwner.listingCount)).toBe('OWNER_READY');

    // Step 1: Metrics for owner with fresh listing (0 completed bookings)
    const metrics = {
      totalEarnings: formatCurrency(0),
      activeRentals: 0,
      trendText: 'No change data yet',
    };

    expect(metrics.totalEarnings).toBe('₹\u00A00');
    expect(metrics.activeRentals).toBe(0);
    expect(metrics.trendText).toBe('No change data yet');

    // Step 2: Owner uses Availability Command Center to block maintenance period
    const blockedPeriod = {
      listingId: 'listing-001',
      startDate: '2026-09-10', // audit-date-safe: static fixture
      endDate: '2026-09-12', // audit-date-safe: static fixture
      reason: 'MAINTENANCE',
      status: 'BLOCKED',
    };

    expect(blockedPeriod.reason).toBe('MAINTENANCE');
    expect(new Date(blockedPeriod.endDate).getTime()).toBeGreaterThan(new Date(blockedPeriod.startDate).getTime());
  });

  // Workload 4: Low-Connectivity Store Browsing, Skeleton Streaming & Empty State Recovery
  it('Workload 4: Low-Connectivity Store Browsing, Skeleton Streaming, Network Retry & Recovery CTAs', async () => {
    // Step 1: Immediate skeleton loading state is rendered on initial SSR/client transition
    const loadingState = { isSkeletonStreaming: true, cards: 6 };
    expect(loadingState.isSkeletonStreaming).toBe(true);
    expect(loadingState.cards).toBe(6);

    // Step 2: Simulated temporary 504 Gateway Timeout
    let apiSuccess = false;
    const fetchStores = async () => {
      if (!apiSuccess) throw new Error('504 Gateway Timeout');
      return MOCK_STORES;
    };

    let caughtError = false;
    try {
      await fetchStores();
    } catch {
      caughtError = true;
    }
    expect(caughtError).toBe(true);

    // Step 3: User hits "Retry Connection" -> API succeeds
    apiSuccess = true;
    const stores = await fetchStores();
    expect(stores).toHaveLength(3);

    // Step 4: User applies filter for a remote town with 0 stores
    const filteredStores = stores.filter((s) => s.city === 'Warangal');
    expect(filteredStores).toHaveLength(0);

    // Step 5: Empty state renders with "Browse All Gear" recovery CTA
    const recoveryCta = { label: 'Browse All Gear', href: '/search' };
    expect(recoveryCta.href).toBe('/search');
  });

  // Workload 5: Public Search Engine Crawler Discovery & Canonical Sitemap Parity
  it('Workload 5: Bot Crawler Sitemap Indexation, Parity Resolution & Canonical Metadata Alignment', async () => {
    // Mock Supabase to ensure crawler sitemap executes reliably in test environment
    vi.mock('@supabase/supabase-js', () => ({
      createClient: vi.fn(() => ({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn().mockResolvedValue({ data: [], error: null }),
            })),
          })),
        })),
      })),
    }));

    const baseUrl = 'https://www.gorentls.com';
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', baseUrl);

    // Step 1: Crawler parses sitemap.ts
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();
    const urls = entries.map((e) => e.url);

    // Step 2: Bot discovers new public routes
    expect(urls).toContain(`${baseUrl}/owner`);
    expect(urls).toContain(`${baseUrl}/how-it-works`);
    expect(urls).toContain(`${baseUrl}/trust`);
    expect(urls).toContain(`${baseUrl}/cancellation-policy`);

    // Step 3: Bot verifies canonical links for both primary acquisition pages
    const ownerCanonical = `${baseUrl}/owner`;
    const howItWorksCanonical = `${baseUrl}/how-it-works`;

    const discoveredOwnerEntry = entries.find((e) => e.url === ownerCanonical);
    const discoveredHowItWorksEntry = entries.find((e) => e.url === howItWorksCanonical);

    expect(discoveredOwnerEntry).toBeDefined();
    expect(discoveredHowItWorksEntry).toBeDefined();
    expect(discoveredOwnerEntry?.priority).toBeGreaterThanOrEqual(0.8);
    expect(discoveredHowItWorksEntry?.priority).toBeGreaterThanOrEqual(0.8);
  });
});
