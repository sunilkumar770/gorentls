// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f8-zero-state-metrics.test.tsx
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { KPICard } from '@/components/analytics/KPICard';
import { BookingCard } from '@/app/(dashboard)/components/BookingCard';
import { formatCurrency } from '@/lib/utils';

afterEach(cleanup);

describe('Tier 1: Feature 8 (Zero-State Metric Labels & Stat Displays)', () => {
  // F8-1: Missing Trend Displays "No change data yet" on REAL KPICard
  it('F8-1: should display "No change data yet" on real KPICard when trend is undefined or omitted', () => {
    const { getByText, queryByText } = render(
      <KPICard title="Total Bookings" value={0} icon={<span>icon</span>} />
    );

    const noChangeEl = getByText('No change data yet');
    expect(noChangeEl).not.toBeNull();
    expect(noChangeEl.className).toContain('text-slate-400');
    // Ensure no emerald/rose trend badge is displayed
    expect(queryByText('+')).toBeNull();
  });

  // F8-2: Intentional Zero Value Rendering on REAL KPICard
  it('F8-2: should render intentional 0 instead of placeholder dashes (- -) for empty metrics on real KPICard', () => {
    const { getByRole, queryByText } = render(
      <KPICard title="Active Orders" value={0} icon={<span>icon</span>} />
    );

    const heading = getByRole('heading', { level: 3 });
    expect(heading.textContent).toBe('0');
    expect(queryByText('- -')).toBeNull();
    expect(queryByText('—')).toBeNull();
  });

  // F8-3: Intentional Rupee Zero (₹0) Formatting on REAL BookingCard
  it('F8-3: should format zero monetary values as ₹\u00A00 on real BookingCard when totalAmount is 0 or missing', () => {
    const bookingWithZero = {
      id: 'bkg-zero-1',
      startDate: '2026-09-01T00:00:00.000Z',
      endDate: '2026-09-05T00:00:00.000Z',
      status: 'CONFIRMED',
      totalAmount: 0,
      listing: { title: 'Sony Alpha A7 IV', listing_images: [] },
    };

    const { getByText: getByTextZero } = render(
      <BookingCard booking={bookingWithZero} />
    );

    const zeroPriceEl = getByTextZero((_, el) => el?.textContent?.replace(/\s+/g, '\u00A0') === '₹\u00A00');
    expect(zeroPriceEl).not.toBeNull();
    expect(zeroPriceEl.className).toContain('whitespace-nowrap');
    expect(zeroPriceEl.textContent).toContain('\u00A0');

    cleanup();

    const bookingWithMissingAmount = {
      id: 'bkg-missing-1',
      startDate: '2026-09-01T00:00:00.000Z',
      endDate: '2026-09-05T00:00:00.000Z',
      status: 'PENDING',
      totalAmount: undefined,
      listing: { title: 'Camping Tent', listing_images: [] },
    };

    const { getByText: getByTextMissing } = render(
      <BookingCard booking={bookingWithMissingAmount} />
    );

    const missingPriceEl = getByTextMissing((_, el) => el?.textContent?.replace(/\s+/g, '\u00A0') === '₹\u00A00');
    expect(missingPriceEl).not.toBeNull();
  });

  // F8-4: Active Trend Badge Rendering when Data Exists on REAL KPICard
  it('F8-4: should display formatted trend badge when trend data is actively provided on real KPICard', () => {
    const { getByText, queryByText } = render(
      <KPICard
        title="Monthly Revenue"
        value="₹15,000"
        icon={<span>icon</span>}
        trend="+18.5%"
        trendUp={true}
      />
    );

    const trendBadge = getByText('+18.5%');
    expect(trendBadge).not.toBeNull();
    expect(trendBadge.className).toContain('text-emerald-400');
    expect(queryByText('No change data yet')).toBeNull();
  });

  // F8-5: Owner Dashboard Zero-State Metric Portfolio on REAL KPICard
  it('F8-5: should render complete zero-state owner metrics portfolio using real KPICards without undefined or NaN', () => {
    const { getByText, getAllByText } = render(
      <div>
        <KPICard title="Total Earnings" value={formatCurrency(0)} icon={<span>icon</span>} />
        <KPICard title="Active Listings" value={0} icon={<span>icon</span>} />
        <KPICard title="Completed Rentals" value={0} icon={<span>icon</span>} />
        <KPICard title="Pending Requests" value={0} icon={<span>icon</span>} />
      </div>
    );

    const earningsEl = getByText((_, el) => el?.textContent?.replace(/\s+/g, '\u00A0') === '₹\u00A00');
    expect(earningsEl).not.toBeNull();
    expect(earningsEl.textContent).toContain('\u00A0');

    const zeroValues = getAllByText('0');
    expect(zeroValues.length).toBe(3); // Active Listings, Completed Rentals, Pending Requests

    const noChangeLabels = getAllByText('No change data yet');
    expect(noChangeLabels.length).toBe(4);
  });
});
