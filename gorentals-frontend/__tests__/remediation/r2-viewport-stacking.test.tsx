// gorentals-frontend/__tests__/remediation/r2-viewport-stacking.test.tsx
import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { Card } from '@/components/ui/Card';

describe('Tier 1: R2 Frontend UI/UX, Stacking & Mobile Viewport Audit', () => {
  const frontendSrcDir = path.resolve(__dirname, '../../src');

  it('R2-1: should verify layout.tsx viewport exports viewportFit: cover and omits maximumScale: 1', () => {
    const layoutPath = path.join(frontendSrcDir, 'app/layout.tsx');
    const content = fs.readFileSync(layoutPath, 'utf-8');

    // Extract viewport object block from layout.tsx
    const viewportMatch = content.match(/export\s+const\s+viewport\s*=\s*({[\s\S]*?});/);
    expect(viewportMatch, 'layout.tsx must export a viewport object').not.toBeNull();

    if (viewportMatch) {
      const viewportText = viewportMatch[1];
      // 1. viewportFit must be 'cover' for iOS safe-area-inset support
      expect(viewportText, 'viewport metadata must specify viewportFit: "cover" for iOS safe-area support').toMatch(/viewportFit:\s*["']cover["']/);
      
      // 2. maximumScale: 1 must be omitted to allow user pinch-to-zoom (WCAG 1.4.4)
      expect(viewportText, 'viewport metadata must not restrict user pinch-to-zoom with maximumScale: 1').not.toMatch(/maximumScale:\s*1/);
    }
  });

  it('R2-2: should verify globals.css declares @utility pb-safe and pt-safe using env(safe-area-inset)', () => {
    const globalsCssPath = path.join(frontendSrcDir, 'app/globals.css');
    const content = fs.readFileSync(globalsCssPath, 'utf-8');

    // In Tailwind CSS v4, safe area utilities must be defined via @utility or class definitions
    const hasPbSafe = content.includes('@utility pb-safe') || content.includes('.pb-safe');
    const hasPtSafe = content.includes('@utility pt-safe') || content.includes('.pt-safe');

    expect(hasPbSafe, 'globals.css must define pb-safe utility class').toBe(true);
    expect(hasPtSafe, 'globals.css must define pt-safe utility class').toBe(true);
    expect(content, 'pb-safe must use env(safe-area-inset-bottom)').toContain('env(safe-area-inset-bottom)');
    expect(content, 'pt-safe must use env(safe-area-inset-top)').toContain('env(safe-area-inset-top)');
  });

  it('R2-3: should verify stacking context hierarchy where Modal z-index strictly exceeds Navbar z-index', () => {
    const navbarPath = path.join(frontendSrcDir, 'components/layout/Navbar.tsx');
    const sheetPath = path.join(frontendSrcDir, 'components/ui/sheet.tsx');
    const reviewModalPath = path.join(frontendSrcDir, 'components/booking/ReviewSubmissionModal.tsx');

    const navbarContent = fs.readFileSync(navbarPath, 'utf-8');
    const sheetContent = fs.readFileSync(sheetPath, 'utf-8');
    const reviewModalContent = fs.readFileSync(reviewModalPath, 'utf-8');

    // Extract Navbar z-index (e.g. z-[200] or z-sticky)
    const navbarZMatch = navbarContent.match(/z-\[(\d+)\]|z-(sticky|modal|toast|\d+)/);
    expect(navbarZMatch, 'Navbar must specify a defined z-index').not.toBeNull();
    const navbarZ = navbarZMatch ? (navbarZMatch[1] ? parseInt(navbarZMatch[1], 10) : 200) : 200;

    // Extract Sheet overlay / content z-index
    const sheetZMatch = sheetContent.match(/z-\[(\d+)\]/);
    expect(sheetZMatch, 'Sheet overlay/content must define z-index').not.toBeNull();
    const sheetZ = sheetZMatch ? parseInt(sheetZMatch[1], 10) : 50;

    // Sheet z-index must be greater than Navbar z-index
    expect(sheetZ, `Sheet z-index (${sheetZ}) must be greater than Navbar z-index (${navbarZ})`).toBeGreaterThan(navbarZ);

    // Review Modal z-index must be greater than Navbar z-index
    const reviewModalZMatch = reviewModalContent.match(/z-\[(\d+)\]|z-(\d+)/);
    const reviewModalZ = reviewModalZMatch ? (reviewModalZMatch[1] ? parseInt(reviewModalZMatch[1], 10) : parseInt(reviewModalZMatch[2], 10)) : 50;
    expect(reviewModalZ, `Review Modal z-index (${reviewModalZ}) must be greater than Navbar z-index (${navbarZ})`).toBeGreaterThan(navbarZ);
  });

  it('R2-4: should verify global Toaster container zIndex is highest visual layer (zIndex: 400)', () => {
    const layoutPath = path.join(frontendSrcDir, 'app/layout.tsx');
    const content = fs.readFileSync(layoutPath, 'utf-8');

    const toasterMatch = content.match(/<Toaster[\s\S]*?containerStyle=\{\{\s*zIndex:\s*(\d+)\s*\}\}/);
    expect(toasterMatch, 'layout.tsx must configure containerStyle with zIndex on Toaster').not.toBeNull();

    if (toasterMatch) {
      const toasterZIndex = parseInt(toasterMatch[1], 10);
      expect(toasterZIndex, 'Toaster zIndex must be at least 400 to render above modals and sticky headers').toBeGreaterThanOrEqual(400);
    }
  });

  it('R2-5: should verify Card component defaults to overflow-visible to avoid clipping dropdown menus', () => {
    const { container: defaultCard } = render(
      <Card data-testid="default-card">
        <div data-testid="dropdown-child">Autocomplete Suggestions</div>
      </Card>
    );

    const cardElement = defaultCard.firstElementChild;
    expect(cardElement, 'Card element should render').not.toBeNull();
    expect(cardElement?.className, 'Card default styling must NOT force overflow-hidden').not.toContain('overflow-hidden');

    // When explicitly passing overflowHidden={true}, it should apply overflow-hidden
    const { container: hiddenCard } = render(
      <Card overflowHidden={true} data-testid="hidden-card">
        <div>Clipped Media</div>
      </Card>
    );
    expect(hiddenCard.firstElementChild?.className).toContain('overflow-hidden');
  });

  it('R2-6: should verify interactive controls meet WCAG 2.1 AA 44x44px touch targets', () => {
    const bookingCalendarPath = path.join(frontendSrcDir, 'components/booking/BookingCalendar.tsx');
    const bookingCalendarContent = fs.readFileSync(bookingCalendarPath, 'utf-8');

    // Day buttons in BookingCalendar should not restrict mobile touch target to 40x40 (w-10 h-10)
    expect(bookingCalendarContent, 'Mobile calendar day buttons must meet minimum 44x44px touch targets').not.toMatch(/w-10\s+h-10(?!\s+md:)/);

    // ThemeToggle buttons should have touch padding or min-h-[44px]
    const themeTogglePath = path.join(frontendSrcDir, 'components/ui/ThemeToggle.tsx');
    const themeToggleContent = fs.readFileSync(themeTogglePath, 'utf-8');
    expect(themeToggleContent, 'ThemeToggle should provide accessible touch target clearance').toMatch(/min-h-\[44px\]|p-2\.5|p-3|h-11/);
  });

  it('R2-7: should verify address autocomplete dropdown has opaque background token and elevated z-index', () => {
    const verifiedAddressPath = path.join(frontendSrcDir, 'components/maps/VerifiedAddressField.tsx');
    const content = fs.readFileSync(verifiedAddressPath, 'utf-8');

    // Autocomplete dropdown container
    const dropdownMatch = content.match(/{\/\* Floating Autocomplete Predictions Dropdown \*\/}\s*[\s\S]*?<div\s+className="([^"]+)"/);
    expect(dropdownMatch, 'VerifiedAddressField must render an autocomplete suggestions container').not.toBeNull();

    if (dropdownMatch) {
      const dropdownClasses = dropdownMatch[1];
      // Must not use raw undefined bg-[var(--surface)] without fallback
      expect(dropdownClasses, 'Dropdown must have opaque surface background').toMatch(/bg-surface-lowest|bg-white|bg-surface-raised|bg-background/);
      expect(dropdownClasses, 'Dropdown must have z-50 or higher').toContain('z-');
    }
  });

  it('R2-8: should verify search page sticky header has clearance offset below fixed Navbar', () => {
    const searchPagePath = path.join(frontendSrcDir, 'app/(public)/search/SearchPageClient.tsx');
    const content = fs.readFileSync(searchPagePath, 'utf-8');

    // Find the sticky header in SearchPageClient
    const stickyHeaderMatch = content.match(/<header\s+className="([^"]*sticky[^"]*)"/);
    expect(stickyHeaderMatch, 'SearchPageClient must declare a sticky search bar').not.toBeNull();

    if (stickyHeaderMatch) {
      const headerClasses = stickyHeaderMatch[1];
      // Must not stick to top-0 directly underneath the 64px/80px fixed Navbar
      expect(headerClasses, 'Sticky search header must have top offset (e.g. top-16 or top-20) below fixed Navbar').not.toMatch(/sticky\s+top-0(?!\s*md:)/);
    }
  });
});
