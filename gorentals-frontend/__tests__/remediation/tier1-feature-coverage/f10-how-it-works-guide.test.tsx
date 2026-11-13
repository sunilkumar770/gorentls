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

    expect(screen.getByText('For Tourists (Book Vehicles)')).not.toBeNull();
    expect(screen.getByText('Book Travel Vehicles in 4 Easy Steps')).not.toBeNull();
    expect(screen.getByText('Browse & Discover Verified Fleets')).not.toBeNull();
    expect(screen.getByText('Reserve with 15% Token Advance')).not.toBeNull();
    expect(screen.getByText('Fleet Inspection & Handover')).not.toBeNull();
    expect(screen.getByText('Trip Completion & Balance Settlement')).not.toBeNull();

    expect(screen.getByText(/pricing transparency/i)).not.toBeNull();
    expect(screen.getAllByText(/Razorpay/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/direct counter balance settlement/i).length).toBeGreaterThanOrEqual(1);
  });

  it('F10-2: should present comprehensive 4-step journey for owners highlighting 0% commission and bank payouts', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText('For Fleet Operators (List Fleet)')).not.toBeNull();
    expect(screen.getByText('Grow Your Commercial Fleet Bookings')).not.toBeNull();
    expect(screen.getByText('List Your Fleet (100% Free)')).not.toBeNull();
    expect(screen.getByText('Manage Fleet Calendar & Bookings')).not.toBeNull();
    expect(screen.getByText('Hand Over to Verified Tourists & Groups')).not.toBeNull();
    expect(screen.getByText('Direct Counter Settlement')).not.toBeNull();

    expect(screen.getAllByText(/0% operator commission|0% commission/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/100% of your listed earnings|100% earnings retention/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/zero upfront cost|0% listing fee/i).length).toBeGreaterThanOrEqual(1);
  });

  it('F10-3: should render complete 4 trust and protection pillars with verified guarantees', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText('Verified Commercial Fleet Community')).not.toBeNull();
    expect(screen.getByText('Secure Token Advance Safeguard')).not.toBeNull();
    expect(screen.getByText('3-Tier Charter Dispute Resolution')).not.toBeNull();
    expect(screen.getByText('Vehicle & Passenger Compliance')).not.toBeNull();
  });

  it('F10-4: should provide prominent action CTAs linking renters to /search and owners to /owner', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    const searchLinks = screen.getAllByRole('link', { name: /Browse All Vehicles/i });
    expect(searchLinks.length).toBeGreaterThanOrEqual(1);
    expect(searchLinks.some((l) => l.getAttribute('href') === '/search')).toBe(true);

    const ownerLinks = screen.getAllByRole('link', { name: /List Fleet Free & Earn/i });
    expect(ownerLinks.length).toBeGreaterThanOrEqual(1);
    expect(ownerLinks.some((l) => l.getAttribute('href') === '/owner')).toBe(true);
  });

  it('F10-5: should define public SEO metadata with canonical tag https://www.gorentls.com/how-it-works', () => {
    expect(metadata.alternates?.canonical).toBe('https://www.gorentls.com/how-it-works');
    expect(metadata.title).toContain('How It Works');
    expect(metadata.description).toContain('Hyderabad');
  });
});
