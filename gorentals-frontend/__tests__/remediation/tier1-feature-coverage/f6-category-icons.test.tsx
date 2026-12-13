// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f6-category-icons.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SearchPageClient from '@/app/(public)/search/SearchPageClient';
import { CATEGORIES } from '@/constants';

afterEach(cleanup);

let mockSearchParams = new URLSearchParams();
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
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

describe('Tier 1: Feature 6 (Category Pill Lucide Icon SVG Rendering on Real SearchPageClient)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  // F6-1: Category Inventory Integrity
  it('F6-1: should verify all core categories have defined icon string tokens in CATEGORIES constant', () => {
    expect(CATEGORIES.length).toBeGreaterThanOrEqual(4);
    const expectedValues = ['cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'];

    expectedValues.forEach((val) => {
      const cat = CATEGORIES.find((c) => c.value === val);
      expect(cat).toBeDefined();
      expect(cat?.icon).toBeTruthy();
    });
  });

  // F6-2: Real SearchPageClient Renders Lucide SVG Elements for All Categories
  it('F6-2: should render rendered Lucide SVG elements rather than raw tokens in real SearchPageClient', () => {
    render(<SearchPageClient />);

    CATEGORIES.forEach((c) => {
      const button = screen.getByRole('button', { name: new RegExp(c.label, 'i') });
      expect(button).not.toBeNull();

      // Ensure button contains a rendered SVG element (Lucide icon)
      const svg = button.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.classList.contains('shrink-0')).toBe(true);
    });
  });

  // F6-3: Raw String Absence in Rendered DOM
  it('F6-3: should verify button text content contains only category label and no raw string tokens', () => {
    render(<SearchPageClient />);

    CATEGORIES.forEach((c) => {
      const button = screen.getByRole('button', { name: new RegExp(c.label, 'i') });
      // Button text should strictly be the label, not "carCars" or "bikeBikes"
      expect(button.textContent?.trim()).toBe(c.label);
      // Ensure the raw icon name (e.g. "party-popper") is not leaked as text
      if (c.icon !== c.label.toLowerCase()) {
        expect(button.textContent).not.toContain(c.icon);
      }
    });
  });

  // F6-4: Category Pill Selection & Router Navigation
  it('F6-4: should trigger router replace with category parameter when category pill is clicked', () => {
    render(<SearchPageClient />);

    const carBtn = screen.getByRole('button', { name: /Cars & SUVs/i });
    fireEvent.click(carBtn);

    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('category=cars'),
      { scroll: false }
    );
  });

  // F6-5: Styling Classes & Non-Wrapping Guarantee
  it('F6-5: should apply whitespace-nowrap and shrink-0 classes to category buttons in real SearchPageClient', () => {
    render(<SearchPageClient />);

    CATEGORIES.forEach((c) => {
      const button = screen.getByRole('button', { name: new RegExp(c.label, 'i') });
      expect(button.className).toContain('whitespace-nowrap');
      expect(button.className).toContain('rounded-full');

      const iconSvg = button.querySelector('svg');
      expect(iconSvg?.classList.contains('shrink-0')).toBe(true);
    });
  });
});
