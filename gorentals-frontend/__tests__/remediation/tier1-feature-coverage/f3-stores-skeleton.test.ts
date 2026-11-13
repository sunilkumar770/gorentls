// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f3-stores-skeleton.test.ts
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import StoresLoading from '@/app/(public)/stores/loading';
import StoresPage from '@/app/(public)/stores/StoresClient';
import * as listingService from '@/services/listings';

vi.mock('@/services/listings', () => ({
  getListings: vi.fn(),
}));

afterEach(cleanup);

describe('Tier 1: Feature 3 (/stores Streaming Skeleton, Error Boundary & Empty State CTAs)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // F3-1: Skeleton Grid Structure on REAL StoresLoading Component
  it('F3-1: should define 6-card responsive skeleton grid with pulse animation on real StoresLoading', () => {
    const { container } = render(React.createElement(StoresLoading));

    // Verify main animated pulse container
    const pulseContainer = container.querySelector('.animate-pulse');
    expect(pulseContainer).not.toBeNull();

    // Verify 6-card grid container
    const grid = container.querySelector('.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3');
    expect(grid).not.toBeNull();

    // Verify exactly 6 card skeletons inside the grid
    const cards = grid?.children;
    expect(cards?.length).toBe(6);

    // Verify card structure elements (avatar, stats, action button)
    Array.from(cards || []).forEach((card) => {
      expect(card.querySelector('.w-16.h-16')).not.toBeNull(); // Avatar skeleton
      expect(card.querySelector('.h-11.w-full')).not.toBeNull(); // Action button skeleton
    });
  });

  // F3-2: Loading State Transition on REAL StoresPage Component
  it('F3-2: should render 6-card skeleton grid while real StoresPage is in loading state', () => {
    // Return pending promise to keep component in loading state
    vi.mocked(listingService.getListings).mockReturnValue(new Promise(() => {}));

    const { container } = render(React.createElement(StoresPage));

    // Verify pulse container is rendered during loading
    const skeletonGrid = container.querySelector('.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3.gap-6.animate-pulse');
    expect(skeletonGrid).not.toBeNull();
    expect(skeletonGrid?.children.length).toBe(6);
  });

  // F3-3: Error Boundary Banner & Message on REAL StoresPage Component
  it('F3-3: should render error card with retry button when real StoresPage fetch fails', async () => {
    vi.mocked(listingService.getListings).mockRejectedValue(
      new Error('Failed to load verified stores. Please check your connection.')
    );

    render(React.createElement(StoresPage));

    // Wait for error card to appear
    const errorHeading = await screen.findByText('Unable to Load Fleet Operators');
    expect(errorHeading).not.toBeNull();

    const errorMessage = screen.getByText('Failed to load verified stores. Please check your connection.');
    expect(errorMessage).not.toBeNull();

    const retryButton = screen.getByRole('button', { name: /Retry Connection/i });
    expect(retryButton).not.toBeNull();
  });

  // F3-4: Error Boundary Retry Execution on REAL StoresPage Component
  it('F3-4: should invoke fetch handler again upon clicking retry button in real StoresPage', async () => {
    let attempts = 0;
    vi.mocked(listingService.getListings).mockImplementation(async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error('Network timeout');
      }
      return [];
    });

    render(React.createElement(StoresPage));

    // Wait for error state
    await screen.findByText('Unable to Load Fleet Operators');
    expect(attempts).toBe(1);

    // Click retry button
    const retryBtn = screen.getByRole('button', { name: /Retry Connection/i });
    fireEvent.click(retryBtn);

    // Wait for second fetch attempt to resolve to empty state
    await screen.findByText('No verified fleet operators yet in this area');
    expect(attempts).toBe(2);
  });

  // F3-5: Empty State Headline & Recovery CTAs on REAL StoresPage Component
  it('F3-5: should render explicit empty state with recovery CTAs when real StoresPage returns 0 stores', async () => {
    vi.mocked(listingService.getListings).mockResolvedValue([]);

    render(React.createElement(StoresPage));

    // Wait for empty state to render
    const headline = await screen.findByText('No verified fleet operators yet in this area');
    expect(headline).not.toBeNull();

    const subtext = screen.getByText(
      'No verified operators yet in this area — check back soon or browse all vehicles'
    );
    expect(subtext).not.toBeNull();

    // Verify recovery CTAs
    const browseLink = screen.getByRole('link', { name: /Browse All Vehicles/i });
    expect(browseLink.getAttribute('href')).toBe('/search');

    const openStoreLink = screen.getByRole('link', { name: /List Your Fleet/i });
    expect(openStoreLink.getAttribute('href')).toBe('/owner');
  });

  // F3-6: Filtered Empty State Reset Behavior on REAL StoresPage Component
  it('F3-6: should reset search filter and city selection when Clear Filters recovery CTA is clicked', async () => {
    const mockListings = [
      {
        id: 'list-1',
        title: 'Sony FX3 Cinema Camera',
        owner_id: 'owner-1',
        category: 'cameras',
        city: 'Hyderabad',
        stores: { store_name: 'Hyderabadi Cine Gear', store_city: 'Hyderabad' },
      },
    ] as any;

    vi.mocked(listingService.getListings).mockResolvedValue(mockListings);

    render(React.createElement(StoresPage));

    // Wait for store to be rendered
    await screen.findByText('Hyderabadi Cine Gear');

    // Type a query that matches 0 stores
    const searchInput = screen.getByPlaceholderText(/Search by operator name or city/i) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'NonExistentStore12345' } });

    // Verify empty state is rendered with Clear Filters button
    await screen.findByText('No verified fleet operators yet in this area');
    const clearFiltersBtn = screen.getByRole('button', { name: /Clear Filters/i });
    expect(clearFiltersBtn).not.toBeNull();

    // Click Clear Filters
    fireEvent.click(clearFiltersBtn);

    // Verify store reappears and input is cleared
    await screen.findByText('Hyderabadi Cine Gear');
    expect(searchInput.value).toBe('');
  });
});
