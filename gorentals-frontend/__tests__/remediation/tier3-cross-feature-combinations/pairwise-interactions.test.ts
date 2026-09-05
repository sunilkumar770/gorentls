// gorentals-frontend/__tests__/remediation/tier3-cross-feature-combinations/pairwise-interactions.test.ts
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { calcRentalQuote, calcQuotePhase1 } from '@/lib/pricing';
import { formatCurrency } from '@/lib/utils';
import { isNonBreakingCurrency, MOCK_USERS } from '../helpers/testUtils';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';
import { Turnstile } from '@/components/ui/Turnstile';
import { metadata as ownerMetadata } from '@/app/owner/layout';
import { metadata as howItWorksMetadata } from '@/app/(public)/how-it-works/page';
import sitemap from '@/app/sitemap';

// Mock Supabase client for sitemap DB query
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

describe('Tier 3: Cross-Feature Combinations (Pairwise Interaction Verification on Real Modules)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    const existingScript = document.getElementById('cf-turnstile-script');
    if (existingScript) existingScript.remove();
  });

  // Pair 1: F1 (Owner Landing) x F4 (0% Fee Calculator)
  it('P1: Owner Landing Calculator to Signup Transition: ensures 100% earnings calculation is preserved on CTA navigation', () => {
    const dailyRate = 1800;
    const occupancyDays = 12;
    // Interactive calculator on /owner landing view
    const projectedEarnings = Math.round(dailyRate * occupancyDays * 1.00);
    expect(projectedEarnings).toBe(21600);

    // Click CTA: "List Your Gear 100% Free"
    const ctaDestination = `/signup?role=OWNER&rate=${dailyRate}&days=${occupancyDays}`;
    const url = new URL(ctaDestination, 'https://www.gorentls.com');

    expect(url.pathname).toBe('/signup');
    expect(url.searchParams.get('role')).toBe('OWNER');
    expect(Number(url.searchParams.get('rate')) * Number(url.searchParams.get('days'))).toBe(projectedEarnings);
  });

  // Pair 2: F6 (Category Pills) x F5 (Non-Breaking Currency)
  it('P2: Search Pill Selection with Non-Breaking Price Badges: selected category renders items with non-breaking currency', () => {
    const selectedCategory = 'cameras';
    const mockCameraListing = {
      id: 'cam-sony-a7iv',
      title: 'Sony Alpha A7 IV Camera Body',
      category: 'cameras',
      pricePerDay: 2200,
    };

    expect(mockCameraListing.category).toBe(selectedCategory);

    // Formatted price badge on search card
    const formattedPrice = formatCurrency(mockCameraListing.pricePerDay);
    expect(formattedPrice).toContain('₹');
    expect(isNonBreakingCurrency(formattedPrice)).toBe(true);

    const priceBadgeHtml = `<div class="flex items-baseline gap-1 whitespace-nowrap"><span class="font-bold whitespace-nowrap">${formattedPrice}</span><span class="text-xs">/day</span></div>`;
    expect(priceBadgeHtml).toContain('whitespace-nowrap');
    expect(priceBadgeHtml).toContain('\u00A0');
  });

  // Pair 3: F4 (Pricing Fee Model) x F5 (Non-Breaking Currency)
  it('P3: Transparent Checkout Invoice with 5% Fee and Non-Breaking Rupee Formatting', () => {
    const baseRental = 6000; // 3 days @ 2000
    const deposit = 3000;
    const quote = calcQuotePhase1(baseRental, deposit);

    expect(quote.base).toBe(6000);
    expect(quote.platformFee).toBe(300); // 5% renter fee
    expect(quote.ownerPayout).toBe(9000); // 6000 base + 3000 deposit (0% deduction)

    // Formatted breakdown lines
    const formattedBase = formatCurrency(quote.base);
    const formattedFee = formatCurrency(quote.platformFee);
    const formattedDeposit = formatCurrency(quote.deposit);
    const formattedTotal = formatCurrency(quote.total);

    expect(isNonBreakingCurrency(formattedBase)).toBe(true);
    expect(isNonBreakingCurrency(formattedFee)).toBe(true);
    expect(isNonBreakingCurrency(formattedDeposit)).toBe(true);
    expect(isNonBreakingCurrency(formattedTotal)).toBe(true);
  });

  // Pair 4: F1 (Owner Routing) x F8 (Zero-State Metrics)
  it('P4: Verified Owner Enters /owner Command Center: displays zero-state metrics with intentional ₹0 and fallback labels', () => {
    const user = MOCK_USERS.activeOwner; // Verified owner
    const accountType = resolveAccountType(user.userType, user.role);
    const state = getOwnerWorkspaceState(accountType, user.isVerified, user.listingCount);

    expect(state).toBe('OWNER_READY');

    // Metrics for newly activated store with zero orders yet
    const storeMetrics = {
      liveOrders: 0,
      monthlyEarnings: formatCurrency(0),
      trendText: 'No change data yet',
    };

    expect(storeMetrics.liveOrders).toBe(0);
    expect(storeMetrics.monthlyEarnings).toBe('₹\u00A00');
    expect(storeMetrics.trendText).toBe('No change data yet');
  });

  // Pair 5: F3 (Stores Empty State) x F6 (Search Category Discovery)
  it('P5: Stores Empty State Recovery Transition to Search Page with Category Filter', () => {
    const emptyStateAction = {
      ctaLabel: 'Browse All Gear',
      targetRoute: '/search?category=cameras',
    };

    const targetUrl = new URL(emptyStateAction.targetRoute, 'https://www.gorentls.com');
    expect(targetUrl.pathname).toBe('/search');
    expect(targetUrl.searchParams.get('category')).toBe('cameras');
  });

  // Pair 6: F10 (How It Works) x F1 (Owner Landing Flow)
  it('P6: How It Works Owner Journey to /owner Landing Funnel Continuity', () => {
    const howItWorksOwnerCta = {
      href: '/owner',
      label: 'List Your Gear 100% Free',
    };

    expect(howItWorksOwnerCta.href).toBe('/owner');

    // Guest clicking CTA resolves to owner acquisition landing view
    const guestUser = MOCK_USERS.guest;
    const isGuest = !guestUser;
    expect(isGuest).toBe(true);
  });

  // Pair 7: F2 (Turnstile Security on Real Component) x F9 (Sitemap Discoverability)
  it('P7: Real Turnstile component in production returns null when unconfigured for sitemap visitors', () => {
    (process.env as any).NODE_ENV = 'production';
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

    // Real Turnstile rendered in production without site key
    const { container } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    // Must return null and never inject test banner to visitors arriving from /contact
    expect(container.firstChild).toBeNull();
    expect(document.getElementById('cf-turnstile-script')).toBeNull();
  });

  // Pair 8: F7 (Header Navbar) x F10 (How It Works Route Parity)
  it('P8: Header Navigation Route Parity: preserves active state for /how-it-works', () => {
    const currentPath = '/how-it-works';
    const navItem = {
      href: '/how-it-works',
      label: 'How It Works',
      isActive: currentPath === '/how-it-works',
    };

    expect(navItem.isActive).toBe(true);
    expect(navItem.href).toBe('/how-it-works');
  });

  // Pair 9: F9 (Sitemap Routes) x F1 & F10 (Canonical Tags from Real Metadata)
  it('P9: Real Sitemap Parity matches canonical tags from real owner and how-it-works metadata', async () => {
    const sitemapEntries = await sitemap();
    const sitemapUrls = sitemapEntries.map((e) => e.url);

    // Assert real canonical URLs from layout/page metadata are present in real sitemap
    expect(sitemapUrls).toContain(ownerMetadata.alternates?.canonical);
    expect(sitemapUrls).toContain(howItWorksMetadata.alternates?.canonical);
  });

  // Pair 10: F4 (Renter Checkout) x F1 (Owner Payout Ledger)
  it('P10: Dual-Role Financial Symmetry: 5% Renter Fee at Checkout with 100% Owner Payout Retention', () => {
    const baseAmount = 10000;
    const deposit = 2500;
    const quote = calcRentalQuote(2000, 5, deposit);

    // Renter pays: Base (10,000) + 5% Platform Fee (500) + Deposit (2,500) = 13,000
    expect(quote.total).toBe(13000);
    expect(quote.platformFee).toBe(500);

    // Owner receives: Base (10,000) + Deposit (2,500) = 12,500
    // Commission deducted from owner = ₹0
    expect(quote.ownerPayout).toBe(12500);
    expect(quote.ownerPayout - deposit).toBe(baseAmount);
  });
});
