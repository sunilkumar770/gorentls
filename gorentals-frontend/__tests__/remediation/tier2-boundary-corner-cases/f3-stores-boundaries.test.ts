import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import StoresPage from '@/app/(public)/stores/StoresClient';
import StoresLoading from '@/app/(public)/stores/loading';
import * as listingService from '@/services/listings';

vi.mock('@/services/listings', () => ({
  getListings: vi.fn(),
}));

afterEach(cleanup);

describe('Tier 2: Feature 3 Boundaries (/stores Corner & Edge Cases on Real Components)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // F3-B1: Zero Stores Returned from Database on Real StoresPage
  it('F3-B1: should render clean empty state on real StoresPage when backend database contains 0 verified stores', async () => {
    vi.mocked(listingService.getListings).mockResolvedValue([]);

    render(React.createElement(StoresPage));

    const emptyHeadline = await screen.findByText('No verified fleet operators yet in this area');
    expect(emptyHeadline).not.toBeNull();

    const emptyMessage = screen.getByText(
      'No verified operators yet in this area — check back soon or browse all vehicles'
    );
    expect(emptyMessage).not.toBeNull();

    const browseBtn = screen.getByRole('link', { name: /Browse All Vehicles/i });
    expect(browseBtn.getAttribute('href')).toBe('/search');
  });

  // F3-B2: Network 500 / Timeout Error Containment on Real StoresPage
  it('F3-B2: should contain network 500 errors and provide structured retry without crashing real StoresPage tree', async () => {
    vi.mocked(listingService.getListings).mockRejectedValue(
      new Error('500 Internal Server Error: Database pool exhausted')
    );

    render(React.createElement(StoresPage));

    const errorHeading = await screen.findByText('Unable to Load Fleet Operators');
    expect(errorHeading).not.toBeNull();

    const errorMessage = screen.getByText('500 Internal Server Error: Database pool exhausted');
    expect(errorMessage).not.toBeNull();

    const retryBtn = screen.getByRole('button', { name: /Retry Connection/i });
    expect(retryBtn).not.toBeNull();
  });

  // F3-B3: Sanitization of Malicious / Extreme Search Queries on Real StoresPage
  it('F3-B3: should safely sanitize and filter store names with SQL/HTML meta-characters on real StoresPage', async () => {
    const mockListings = [
      {
        id: 'list-safe-1',
        title: 'Sony Alpha Camera',
        owner_id: 'owner-safe',
        category: 'cameras',
        city: 'Hyderabad',
        stores: { store_name: 'Safe Camera Hub', store_city: 'Hyderabad' },
      },
    ] as any;

    vi.mocked(listingService.getListings).mockResolvedValue(mockListings);

    render(React.createElement(StoresPage));

    await screen.findByText('Safe Camera Hub');

    const searchInput = screen.getByPlaceholderText(/Search by operator name or city/i);
    const attackString = "' OR 1=1; DROP TABLE stores; -- <script>alert(1)</script>";

    fireEvent.change(searchInput, { target: { value: attackString } });

    // No exception thrown, and empty state is rendered
    await screen.findByText('No verified fleet operators yet in this area');
    expect(document.querySelector('script[src*="alert"]')).toBeNull();
  });

  // F3-B4: City Filter with Zero Matches on Real StoresPage
  it('F3-B4: should gracefully handle selection of filters with zero registered stores on real StoresPage', async () => {
    const mockListings = [
      {
        id: 'list-hyd-1',
        title: 'Royal Enfield Classic',
        owner_id: 'owner-hyd',
        category: 'bikes',
        city: 'Hyderabad',
        stores: { store_name: 'Hyderabad Bike Rentals', store_city: 'Hyderabad' },
      },
    ] as any;

    vi.mocked(listingService.getListings).mockResolvedValue(mockListings);

    render(React.createElement(StoresPage));

    await screen.findByText('Hyderabad Bike Rentals');

    // Filter by typing an unserved city name into search input
    const searchInput = screen.getByPlaceholderText(/Search by operator name or city/i);
    fireEvent.change(searchInput, { target: { value: 'Tirupati' } });

    await screen.findByText('No verified fleet operators yet in this area');
    const clearBtn = screen.getByRole('button', { name: /Clear Filters/i });
    expect(clearBtn).not.toBeNull();
  });

  // F3-B5: Real StoresLoading SSR Skeleton Structure
  it('F3-B5: should render valid pulse animated DOM structure in real StoresLoading', () => {
    const { container } = render(React.createElement(StoresLoading));

    const pulseRoot = container.querySelector('.animate-pulse');
    expect(pulseRoot).not.toBeNull();

    // Verify 5 city filter skeleton pills
    const cityPills = container.querySelectorAll('.h-9.w-24.bg-surface-raised.rounded-2xl');
    expect(cityPills.length).toBe(5);

    // Verify 6 card skeletons
    const gridCards = container.querySelectorAll('.grid > div.bg-surface-base');
    expect(gridCards.length).toBe(6);
  });
});
