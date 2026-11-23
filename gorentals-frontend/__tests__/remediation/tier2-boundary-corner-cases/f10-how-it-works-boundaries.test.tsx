// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f10-how-it-works-boundaries.test.tsx
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import HowItWorksPage, { metadata } from '@/app/(public)/how-it-works/page';

afterEach(cleanup);

describe('Tier 2: Feature 10 Boundaries (How It Works Edge Cases & Structure on Real Page)', () => {
  // F10-B1: Canonical URL & SEO Property Integrity
  it('F10-B1: should strictly define canonical tag and title matching production SEO specification', () => {
    expect(metadata.alternates?.canonical).toBe('https://www.gorentls.com/how-it-works');
    expect(metadata.title).toBe('How It Works — Travel Vehicle Charter Marketplace | GoRentls');
    expect(metadata.description).toContain('Hyderabad');
  });

  // F10-B2: FAQ Accordion Details and Summary Elements
  it('F10-B2: should render all FAQ items inside accessible details and summary elements', async () => {
    const ui = await HowItWorksPage({});
    const { container } = render(ui);

    const detailsList = container.querySelectorAll('details');
    expect(detailsList.length).toBeGreaterThanOrEqual(5);

    detailsList.forEach((detailsEl) => {
      const summary = detailsEl.querySelector('summary');
      expect(summary).not.toBeNull();
      expect(summary?.textContent?.length).toBeGreaterThan(10);
      expect(summary?.querySelector('svg')).not.toBeNull(); // Chevron icon
    });
  });

  // F10-B3: Navigation and Anchor Link Destinations
  it('F10-B3: should verify all internal links resolve to valid platform routes without empty or hash-only hrefs', async () => {
    const ui = await HowItWorksPage({});
    const { container } = render(ui);

    const anchorElements = container.querySelectorAll('a');
    expect(anchorElements.length).toBeGreaterThanOrEqual(4);

    const validHrefs = ['/search', '/owner', '/help', '/contact', '/trust', '/how-it-works'];
    anchorElements.forEach((a) => {
      const href = a.getAttribute('href');
      expect(href).not.toBeNull();
      expect(href).not.toBe('#');
      expect(href).not.toBe('');
      expect(validHrefs.some((prefix) => href?.startsWith(prefix))).toBe(true);
    });
  });

  // F10-B4: Transparent Fee Guarantee Callout Banner
  it('F10-B4: should render the transparent fee guarantee callout highlighting 0% owner commission', async () => {
    const ui = await HowItWorksPage({});
    render(ui);

    expect(screen.getByText(/Fee Guarantee:/i)).not.toBeNull();
    expect(screen.getByText(/Fleet operators always keep 100% of listed rental earnings with ₹0 commissions/i)).not.toBeNull();
    expect(screen.getByText(/transparent platform fee paid by tourists at checkout/i)).not.toBeNull();
  });

  // F10-B5: Dual Conversion Footprint CTA Banner
  it('F10-B5: should render dual conversion CTAs in the bottom gradient banner', async () => {
    const ui = await HowItWorksPage({});
    const { container } = render(ui);

    expect(screen.getByText('Ready to Experience GoRentls?')).not.toBeNull();

    const ctaContainer = container.querySelector('.bg-gradient-to-br');
    expect(ctaContainer).not.toBeNull();

    const browseBtn = screen.getByRole('link', { name: 'Browse All Vehicles' });
    const listBtn = screen.getByRole('link', { name: 'List Fleet Free & Earn' });

    expect(browseBtn.getAttribute('href')).toBe('/search');
    expect(listBtn.getAttribute('href')).toBe('/owner');
  });
});
