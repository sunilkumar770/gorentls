// gorentals-frontend/__tests__/remediation/m2-mobile-viewport-polish.test.tsx
import { describe, it, expect } from 'vitest';
import React from 'react';
import { render } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { Card } from '@/components/ui/Card';

describe('Milestone 2: Frontend UI Stacking Contexts & Mobile Viewport Polish', () => {
  const frontendSrcDir = path.resolve(__dirname, '../../src');

  it('M2-1: layout.tsx exports viewportFit: cover and Toaster zIndex 400', () => {
    const layoutPath = path.join(frontendSrcDir, 'app/layout.tsx');
    const content = fs.readFileSync(layoutPath, 'utf-8');

    expect(content).toMatch(/viewportFit:\s*["']cover["']/);
    expect(content).toMatch(/<Toaster[\s\S]*?containerStyle=\{\{\s*zIndex:\s*400\s*\}\}/);
  });

  it('M2-2: globals.css declares pb-safe and pt-safe utilities and classes', () => {
    const globalsPath = path.join(frontendSrcDir, 'app/globals.css');
    const content = fs.readFileSync(globalsPath, 'utf-8');

    expect(content).toContain('@utility pb-safe');
    expect(content).toContain('@utility pt-safe');
    expect(content).toContain('.pb-safe');
    expect(content).toContain('.pt-safe');
    expect(content).toContain('--color-surface:');
    expect(content).toContain('--color-surface-hover:');
  });

  it('M2-3: tokens.css defines --surface and --surface-hover in root and dark mode', () => {
    const tokensPath = path.join(frontendSrcDir, 'styles/tokens.css');
    const content = fs.readFileSync(tokensPath, 'utf-8');

    expect(content).toMatch(/--surface:\s*var\(--surface-base\);/);
    expect(content).toMatch(/--surface-hover:\s*var\(--surface-raised\);/);
  });

  it('M2-4: Navbar.tsx sets z-[200] for sticky tier and z-[300] for side drawer dialog', () => {
    const navbarPath = path.join(frontendSrcDir, 'components/layout/Navbar.tsx');
    const content = fs.readFileSync(navbarPath, 'utf-8');

    expect(content).toContain('fixed top-0 left-0 right-0 z-[200]');
    expect(content).toMatch(/fixed\s+inset-0\s+z-\[300\][\s\S]*?role="dialog"/);
  });

  it('M2-5: sheet.tsx renders SheetOverlay and sheetVariants at z-[300]', () => {
    const sheetPath = path.join(frontendSrcDir, 'components/ui/sheet.tsx');
    const content = fs.readFileSync(sheetPath, 'utf-8');

    expect(content).toContain('fixed inset-0 z-[300]');
    expect(content).toContain('fixed z-[300] gap-4');
  });

  it('M2-6: Card.tsx defaults to visible overflow and supports overflowHidden prop', () => {
    const { container: defaultCard } = render(
      <Card data-testid="default-card">
        <div>Child content</div>
      </Card>
    );
    expect(defaultCard.firstElementChild?.className).not.toContain('overflow-hidden');

    const { container: clippedCard } = render(
      <Card overflowHidden={true} data-testid="clipped-card">
        <div>Clipped content</div>
      </Card>
    );
    expect(clippedCard.firstElementChild?.className).toContain('overflow-hidden');
  });

  it('M2-7: BookingCalendar.tsx day buttons meet WCAG 2.1 AA min 44x44px target', () => {
    const calendarPath = path.join(frontendSrcDir, 'components/booking/BookingCalendar.tsx');
    const content = fs.readFileSync(calendarPath, 'utf-8');

    expect(content).toContain('min-w-[44px]');
    expect(content).toContain('min-h-[44px]');
    expect(content).toContain('w-11 h-11');
  });

  it('M2-8: ThemeToggle.tsx buttons meet WCAG 2.1 AA min 44x44px target', () => {
    const togglePath = path.join(frontendSrcDir, 'components/ui/ThemeToggle.tsx');
    const content = fs.readFileSync(togglePath, 'utf-8');

    expect(content).toContain('min-w-[44px]');
    expect(content).toContain('min-h-[44px]');
  });

  it('M2-9: MobileChat.tsx uses h-[100dvh], text-base on mobile, and 44px button targets', () => {
    const chatPath = path.join(frontendSrcDir, 'components/chat/MobileChat.tsx');
    const content = fs.readFileSync(chatPath, 'utf-8');

    expect(content).toContain('h-[100dvh]');
    expect(content).toContain('text-base md:text-sm');
    expect(content).toMatch(/min-w-\[44px\]\s+min-h-\[44px\]/);
  });

  it('M2-10: SearchPageClient.tsx positions sticky header at top-16 and location modal at z-[300]', () => {
    const searchPath = path.join(frontendSrcDir, 'app/(public)/search/SearchPageClient.tsx');
    const content = fs.readFileSync(searchPath, 'utf-8');

    expect(content).toContain('sticky top-16 z-30');
    expect(content).toContain('fixed inset-0 z-[300]');
    expect(content).toContain('min-h-[44px]');
  });

  it('M2-11: checkout/[id]/page.tsx hides duplicate in-page navigation header on mobile', () => {
    const checkoutPagePath = path.join(frontendSrcDir, 'app/checkout/[id]/page.tsx');
    const content = fs.readFileSync(checkoutPagePath, 'utf-8');

    expect(content).toContain('hidden md:block');
  });

  it('M2-12: BottomNav.tsx focus listener handles SELECT elements', () => {
    const bottomNavPath = path.join(frontendSrcDir, 'components/layout/BottomNav.tsx');
    const content = fs.readFileSync(bottomNavPath, 'utf-8');

    expect(content).toContain("target.tagName === 'SELECT'");
  });

  it('M2-13: VerifiedAddressField.tsx buttons meet min-h-[44px] touch target requirements', () => {
    const addressPath = path.join(frontendSrcDir, 'components/maps/VerifiedAddressField.tsx');
    const content = fs.readFileSync(addressPath, 'utf-8');

    expect(content).toContain('min-h-[44px]');
    expect(content).toContain('bg-surface-raised');
  });
});
