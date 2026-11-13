// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f6-category-boundaries.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SearchPageClient from '@/app/(public)/search/SearchPageClient';
import { CATEGORIES } from '@/constants';

afterEach(cleanup);

let mockSearchParams = new URLSearchParams();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => '/search',
}));

vi.mock('@/services/listings', () => ({
  getListings: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/components/listing/WishlistButton', () => ({
  WishlistButton: () => <button>Wishlist</button>,
}));

describe('Tier 2: Feature 6 Boundaries (Category Pill Icon Edge Cases on Real SearchPageClient)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  // F6-B1: Active Category State from URL Search Params
  it('F6-B1: should apply active style (bg-indigo-600 text-white) to category button matching URL param', () => {
    mockSearchParams = new URLSearchParams('category=cars');

    render(<SearchPageClient />);

    const carBtn = screen.getByRole('button', { name: /Cars & SUVs/i });
    expect(carBtn.className).toContain('bg-indigo-600');
    expect(carBtn.className).toContain('text-white');

    const bikesBtn = screen.getByRole('button', { name: /Bikes & Scooters/i });
    expect(bikesBtn.className).not.toContain('bg-indigo-600');
  });

  // F6-B2: Clicking Active Category Deselects Filter
  it('F6-B2: should deselect active category and clear URL param when clicking already selected category', () => {
    mockSearchParams = new URLSearchParams('category=cars');

    render(<SearchPageClient />);

    const carBtn = screen.getByRole('button', { name: /Cars & SUVs/i });
    fireEvent.click(carBtn);

    // Clicking active category calls router.push without category
    expect(mockPush).toHaveBeenCalled();
    const pushArg = mockPush.mock.calls[0][0];
    expect(pushArg).not.toContain('category=cars');
  });

  // F6-B3: All Categories Button Reset Behavior
  it('F6-B3: should highlight All Categories when category is empty and allow resetting via click', () => {
    mockSearchParams = new URLSearchParams();

    render(<SearchPageClient />);

    const allCategoriesBtn = screen.getByRole('button', { name: 'All Categories' });
    expect(allCategoriesBtn.className).toContain('bg-indigo-600');

    fireEvent.click(allCategoriesBtn);
    expect(mockPush).toHaveBeenCalled();
  });

  // F6-B4: Rapid Consecutive Category Switches
  it('F6-B4: should handle rapid consecutive category button clicks without state desync', () => {
    render(<SearchPageClient />);

    const carsBtn = screen.getByRole('button', { name: /Cars & SUVs/i });
    const bikesBtn = screen.getByRole('button', { name: /Bikes & Scooters/i });
    const tempoBtn = screen.getByRole('button', { name: /Tempo Travellers/i });

    fireEvent.click(carsBtn);
    fireEvent.click(bikesBtn);
    fireEvent.click(tempoBtn);

    expect(mockPush).toHaveBeenCalledTimes(3);
    expect(mockPush.mock.calls[0][0]).toContain('category=cars');
    expect(mockPush.mock.calls[1][0]).toContain('category=bikes');
    expect(mockPush.mock.calls[2][0]).toContain('category=tempo_travellers');
  });

  // F6-B5: Long Category Name Overflow Protection
  it('F6-B5: should maintain whitespace-nowrap and shrink-0 on multi-word categories like Tempo Travellers', () => {
    render(<SearchPageClient />);

    const tempoBtn = screen.getByRole('button', { name: /Tempo Travellers/i });
    expect(tempoBtn.className).toContain('whitespace-nowrap');

    const svg = tempoBtn.querySelector('svg');
    expect(svg?.classList.contains('shrink-0')).toBe(true);
  });
});
