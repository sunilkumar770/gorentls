// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f8-zero-state-boundaries.test.tsx
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { KPICard } from '@/components/analytics/KPICard';
import { BookingCard } from '@/app/(dashboard)/components/BookingCard';

afterEach(cleanup);

describe('Tier 2: Feature 8 Boundaries (Zero-State & Metric Edge Cases on Real Components)', () => {
  // F8-B1: Zero Percent Trend Handling in Real KPICard
  it('F8-B1: should render explicit 0% and +0% trend badges when trend string is provided on real KPICard', () => {
    const { getByText: getByText1 } = render(
      <KPICard title="Revenue" value={100} icon={<span>icon</span>} trend="0%" trendUp={true} />
    );
    expect(getByText1('0%')).not.toBeNull();
    cleanup();

    const { getByText: getByText2 } = render(
      <KPICard title="Revenue" value={100} icon={<span>icon</span>} trend="+0%" trendUp={true} />
    );
    expect(getByText2('+0%')).not.toBeNull();
    cleanup();

    // When trend is undefined, renders "No change data yet" fallback
    const { getByText: getByTextFallback } = render(
      <KPICard title="Revenue" value={100} icon={<span>icon</span>} />
    );
    expect(getByTextFallback('No change data yet')).not.toBeNull();
  });

  // F8-B2: Deeply Negative Trend Handling in Real KPICard
  it('F8-B2: should render negative trend indicator accurately with rose styling on real KPICard', () => {
    const { getByText } = render(
      <KPICard title="Utilization" value={50} icon={<span>icon</span>} trend="-75.4%" trendUp={false} />
    );

    const trendEl = getByText('-75.4%');
    expect(trendEl).not.toBeNull();
    expect(trendEl.className).toContain('text-rose-400');
  });

  // F8-B3: Extreme 10,000% Spike on Real KPICard
  it('F8-B3: should display extreme multi-digit percentage spikes without layout corruption on real KPICard', () => {
    const { getByText } = render(
      <KPICard
        title="Demand Surge"
        value="₹5,00,000"
        icon={<span>icon</span>}
        trend="+12,450%"
        trendUp={true}
      />
    );

    const trendEl = getByText('+12,450%');
    expect(trendEl).not.toBeNull();
    expect(trendEl.className).toContain('text-emerald-400');
    expect(getByText('₹5,00,000')).not.toBeNull();
  });

  // F8-B4: Completely Null / Missing Metric Fields on Real BookingCard
  it('F8-B4: should safely render ₹\u00A00 on real BookingCard when totalAmount is null or missing', () => {
    const bookingWithNullAmount = {
      id: 'bkg-null-amount',
      startDate: '2026-09-01T00:00:00.000Z',
      endDate: '2026-09-05T00:00:00.000Z',
      status: 'PENDING',
      totalAmount: null,
      listing: { title: 'Trekking Backpack', listing_images: [] },
    };

    const { getByText } = render(
      <BookingCard booking={bookingWithNullAmount} />
    );

    const priceEl = getByText((_, el) => el?.textContent?.replace(/\s+/g, '\u00A0') === '₹\u00A00');
    expect(priceEl).not.toBeNull();
    expect(priceEl.className).toContain('whitespace-nowrap');
    expect(priceEl.textContent).toContain('\u00A0');
  });

  // F8-B5: String Representation of Zero on Real KPICard
  it('F8-B5: should preserve string zero representations ("0", "₹0") accurately on real KPICard', () => {
    const { getByRole: getByRole1 } = render(
      <KPICard title="Earnings" value="₹0" icon={<span>icon</span>} />
    );
    expect(getByRole1('heading', { level: 3 }).textContent).toBe('₹0');
    cleanup();

    const { getByRole: getByRole2 } = render(
      <KPICard title="Rentals" value="0" icon={<span>icon</span>} />
    );
    expect(getByRole2('heading', { level: 3 }).textContent).toBe('0');
  });
});
