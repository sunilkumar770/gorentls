import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { InventorySwitcher } from '../InventorySwitcher';
import { ListingSummary } from '../types';

describe('Tier 1: InventorySwitcher Component Tests', () => {
  const mockOnSelectListing = vi.fn();

  const mockListings: ListingSummary[] = [
    {
      id: 'listing-1',
      title: 'Toyota Innova Crysta 7-Seater',
      is_published: true,
      is_available: true,
      price_per_day: 2500,
      images: ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32'],
      nextBookingDate: '2026-11-15',
    },
    {
      id: 'listing-2',
      title: 'Force Urbania 10-Seater',
      is_published: true,
      is_available: false, // Paused
      price_per_day: 1800,
      images: ['https://images.unsplash.com/photo-1589872782431-a0a647008ecb'],
      nextBookingDate: null,
    },
    {
      id: 'listing-3',
      title: 'BharatBenz 36-Seater Coach',
      is_published: false, // Draft
      is_available: true,
      price_per_day: 1200,
      images: null,
      nextBookingDate: undefined,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('1.1.1: renders all listings with thumbnail, title, status badge, price, and count', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-1"
        onSelectListing={mockOnSelectListing}
      />
    );

    // Header count
    expect(screen.getByText(/Select Vehicle \(3\)/i)).toBeDefined();

    // Titles
    expect(screen.getByText('Toyota Innova Crysta 7-Seater')).toBeDefined();
    expect(screen.getByText('Force Urbania 10-Seater')).toBeDefined();
    expect(screen.getByText('BharatBenz 36-Seater Coach')).toBeDefined();

    // Status badges
    expect(screen.getByText('Live')).toBeDefined();
    expect(screen.getByText('Paused')).toBeDefined();
    expect(screen.getByText('Draft')).toBeDefined();

    // Prices
    expect(screen.getByText('₹2500/day')).toBeDefined();
    expect(screen.getByText('₹1800/day')).toBeDefined();
    expect(screen.getByText('₹1200/day')).toBeDefined();

    // Next booking date formatted (e.g., Nov 15)
    expect(screen.getByText(/Next booked:/i)).toBeDefined();
    expect(screen.getByText('Nov 15')).toBeDefined();
  });

  it('1.1.2: visually highlights active selected listing with bold border and checkmark', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-1"
        onSelectListing={mockOnSelectListing}
      />
    );

    const cards = screen.getAllByRole('button');
    const selectedCard = cards[0];
    const unselectedCard = cards[1];

    expect(selectedCard.getAttribute('aria-pressed')).toBe('true');
    expect(selectedCard.className).toContain('border-brand-primary');
    expect(selectedCard.className).toContain('border-2');

    expect(unselectedCard.getAttribute('aria-pressed')).toBe('false');
    expect(unselectedCard.className).not.toContain('border-2');
  });

  it('1.1.3: calls onSelectListing when a non-selected listing card is clicked', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-1"
        onSelectListing={mockOnSelectListing}
      />
    );

    const unselectedCard = screen.getByRole('button', {
      name: /Select Force Urbania 10-Seater, status Paused/i,
    });

    fireEvent.click(unselectedCard);
    expect(mockOnSelectListing).toHaveBeenCalledTimes(1);
    expect(mockOnSelectListing).toHaveBeenCalledWith('listing-2');
  });

  it('1.1.4: displays next booking date when available and omits when null', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-1"
        onSelectListing={mockOnSelectListing}
      />
    );

    // listing-1 has nextBookingDate '2026-11-15' -> "Nov 15"
    expect(screen.getByText('Nov 15')).toBeDefined();

    // Only one next booking indicator should be rendered
    const bookingIndicators = screen.getAllByText(/Next booked:/i);
    expect(bookingIndicators.length).toBe(1);
  });

  it('1.1.5: renders zero-inventory state illustration and CTA when listings array is empty', () => {
    render(
      <InventorySwitcher
        listings={[]}
        selectedListingId=""
        onSelectListing={mockOnSelectListing}
      />
    );

    expect(screen.getByText('No vehicles in fleet')).toBeDefined();
    expect(
      screen.getByText(
        'Add your first vehicle listing to unlock availability and date blocking controls.'
      )
    ).toBeDefined();

    const ctaLink = screen.getByRole('link', { name: /Add Your First Vehicle/i });
    expect(ctaLink).toBeDefined();
    expect(ctaLink.getAttribute('href')).toBe('/create-listing');
  });

  it('1.1.6: meets WCAG accessibility requirements with roles, pressed state, and labels', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-2"
        onSelectListing={mockOnSelectListing}
      />
    );

    const region = screen.getByRole('region', { name: /Vehicle inventory selector/i });
    expect(region).toBeDefined();

    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBe(3);

    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[2].getAttribute('aria-pressed')).toBe('false');

    expect(buttons[0].getAttribute('aria-label')).toBe(
      'Select Toyota Innova Crysta 7-Seater, status Live'
    );
    expect(buttons[1].getAttribute('aria-label')).toBe(
      'Select Force Urbania 10-Seater, status Paused'
    );
    expect(buttons[2].getAttribute('aria-label')).toBe(
      'Select BharatBenz 36-Seater Coach, status Draft'
    );
  });

  it('1.1.7: falls back gracefully to package icon when listing image fails to load', () => {
    render(
      <InventorySwitcher
        listings={mockListings}
        selectedListingId="listing-1"
        onSelectListing={mockOnSelectListing}
      />
    );

    const img = screen.getByAltText('Toyota Innova Crysta 7-Seater');
    expect(img).toBeDefined();

    // Trigger image error
    fireEvent.error(img);

    // Image is replaced by package fallback icon
    expect(screen.queryByAltText('Toyota Innova Crysta 7-Seater')).toBeNull();
  });
});
