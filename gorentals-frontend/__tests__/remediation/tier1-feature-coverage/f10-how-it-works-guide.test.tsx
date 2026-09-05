// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f10-how-it-works-guide.test.tsx
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import HowItWorksPage, { metadata } from '@/app/(public)/how-it-works/page';

afterEach(cleanup);

describe('Tier 1: Feature 10 (Dedicated How It Works Dual-Journey Guide on Real Page Component)', () => {
  it('F10-1: should present comprehensive 4-step journey for renters including escrow and auto-refund', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText('For Renters (Borrow Gear)')).not.toBeNull();
    expect(screen.getByText('Rent Gear in 4 Easy Steps')).not.toBeNull();
    expect(screen.getByText('Browse & Discover Verified Gear')).not.toBeNull();
    expect(screen.getByText('Reserve with Escrow Protection')).not.toBeNull();
    expect(screen.getByText('Joint Inspection & Handover')).not.toBeNull();
    expect(screen.getByText('Return & Automatic Deposit Release')).not.toBeNull();

    expect(screen.getByText(/clear 5% platform fee/i)).not.toBeNull();
    expect(screen.getAllByText(/Razorpay escrow/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/automatically released back to your account/i)).not.toBeNull();
  });

  it('F10-2: should present comprehensive 4-step journey for owners highlighting 0% commission and bank payouts', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText('For Owners (List & Earn 100%)')).not.toBeNull();
    expect(screen.getByText('Turn Your Idle Gear into Regular Income')).not.toBeNull();
    expect(screen.getByText('List Your Equipment (100% Free)')).not.toBeNull();
    expect(screen.getByText('Manage Calendar & Availability')).not.toBeNull();
    expect(screen.getByText('Hand Over to Screened Renters')).not.toBeNull();
    expect(screen.getByText('Instant Automated Bank Payouts')).not.toBeNull();

    expect(screen.getByText(/0% owner commission/i)).not.toBeNull();
    expect(screen.getByText(/100% of your listed daily rate|100% of your listed earnings/i)).not.toBeNull();
    expect(screen.getAllByText(/zero listing fee|0% listing fee/i).length).toBeGreaterThanOrEqual(1);
  });

  it('F10-3: should render complete 4 trust and protection pillars with verified guarantees', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText('KYC Verified Community')).not.toBeNull();
    expect(screen.getByText('Escrow Payment Safeguard')).not.toBeNull();
    expect(screen.getByText('3-Tier Dispute Resolution')).not.toBeNull();
    expect(screen.getByText('Equipment Damage Protection')).not.toBeNull();
  });

  it('F10-4: should provide prominent action CTAs linking renters to /search and owners to /owner', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    const searchLinks = screen.getAllByRole('link', { name: /Browse All Equipment|Browse Gear Now/i });
    expect(searchLinks.length).toBeGreaterThanOrEqual(1);
    expect(searchLinks.some((l) => l.getAttribute('href') === '/search')).toBe(true);

    const ownerLinks = screen.getAllByRole('link', { name: /List Gear Free & Earn|List Your Gear Free/i });
    expect(ownerLinks.length).toBeGreaterThanOrEqual(1);
    expect(ownerLinks.some((l) => l.getAttribute('href') === '/owner')).toBe(true);
  });

  it('F10-5: should define public SEO metadata with canonical tag https://www.gorentls.com/how-it-works', () => {
    expect(metadata.alternates?.canonical).toBe('https://www.gorentls.com/how-it-works');
    expect(metadata.title).toContain('How It Works');
    expect(metadata.description).toContain('0% owner fees');
  });
});
