// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f7-header-avatar-separation.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Navbar } from '@/components/layout/Navbar';

afterEach(cleanup);

const mockUser: any = {
  id: 'usr-1',
  fullName: 'Sunil Teja',
  email: 'sunil@example.com',
  role: 'OWNER',
};

let currentAuth = {
  user: mockUser,
  isLoading: false,
  logout: vi.fn(),
};

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => currentAuth,
}));

vi.mock('@/context/ChatContext', () => ({
  useChat: () => ({ totalUnread: 0 }),
}));

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));

let currentPath = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => currentPath,
  useRouter: () => ({ push: vi.fn() }),
}));

describe('Tier 1: Feature 7 (Header Avatar Initials & Mobile Menu Separation on Real Navbar)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPath = '/';
    currentAuth = {
      user: {
        id: 'usr-1',
        fullName: 'Sunil Teja',
        email: 'sunil@example.com',
        role: 'OWNER',
      },
      isLoading: false,
      logout: vi.fn(),
    };
  });

  // F7-1: Initials Generation Utility on Real Navbar
  it('F7-1: should derive initials ST for user Sunil Teja in real Navbar component', () => {
    const { container } = render(<Navbar />);

    const initialsElements = Array.from(container.querySelectorAll('span[aria-hidden="true"]')).filter(
      (el) => el.textContent === 'ST'
    );
    expect(initialsElements.length).toBeGreaterThanOrEqual(1);
  });

  // F7-2: Semantic Accessible Wrapper on Avatar Initials on Real Navbar
  it('F7-2: should wrap avatar initials in aria-hidden span with dedicated sr-only text in real Navbar', () => {
    render(<Navbar />);

    const accountMenuBtn = screen.getByRole('button', { name: /User Account Menu: Sunil Teja/i });
    expect(accountMenuBtn).not.toBeNull();

    // Check sr-only span
    const srOnlySpan = accountMenuBtn.querySelector('.sr-only');
    expect(srOnlySpan).not.toBeNull();
    expect(srOnlySpan?.textContent).toBe('Account: Sunil Teja');

    // Check aria-hidden span
    const visibleInitialsSpan = accountMenuBtn.querySelector('span[aria-hidden="true"]');
    expect(visibleInitialsSpan).not.toBeNull();
    expect(visibleInitialsSpan?.textContent).toBe('ST');
  });

  // F7-3: Elimination of "STExplore Menu" Text Collision on Real Navbar
  it('F7-3: should render avatar initials and Explore Menu on separate DOM rows with border separator', () => {
    const { container } = render(<Navbar />);

    // Explore Menu button is rendered
    const exploreBtn = screen.getByRole('button', { name: /Open Site Navigation Drawer/i });
    expect(exploreBtn).not.toBeNull();
    expect(exploreBtn.textContent).toContain('Explore Menu');

    // Find the row containing the Explore Menu button
    const exploreRow = exploreBtn.closest('.border-t');
    expect(exploreRow).not.toBeNull();
    expect(exploreRow?.className).toContain('pt-1');
    expect(exploreRow?.className).toContain('mt-1');

    // Avatar button is NOT inside the Explore Menu row
    const accountBtn = screen.getByRole('button', { name: /User Account Menu: Sunil Teja/i });
    expect(exploreRow?.contains(accountBtn)).toBe(false);

    // Ensure no direct text collision like "STExplore Menu"
    expect(container.textContent).not.toContain('STExplore Menu');
  });

  // F7-4: Desktop Navigation Links Parity on Real Navbar
  it('F7-4: should include dedicated navigation links for /owner and /how-it-works in real Navbar', () => {
    render(<Navbar />);

    const howItWorksLink = screen.getByRole('link', { name: 'How It Works' });
    expect(howItWorksLink.getAttribute('href')).toBe('/how-it-works');

    const listGearLink = screen.getByRole('link', { name: /List Fleet|List Gear/i });
    expect(listGearLink.getAttribute('href')).toBe('/owner');

    const browseLink = screen.getByRole('link', { name: 'Browse' });
    expect(browseLink.getAttribute('href')).toBe('/search');
  });

  // F7-5: Mobile Drawer Navigation Links Parity on Real Navbar
  it('F7-5: should verify mobile drawer menu includes entries for /owner and /how-it-works', () => {
    render(<Navbar />);

    const exploreBtn = screen.getByRole('button', { name: /Open Site Navigation Drawer/i });
    fireEvent.click(exploreBtn);

    // Verify drawer links
    const drawerLinks = screen.getAllByRole('link');
    const hrefs = drawerLinks.map((l) => l.getAttribute('href'));

    expect(hrefs).toContain('/how-it-works');
    expect(hrefs).toContain('/owner');
    expect(hrefs).toContain('/search');
    expect(hrefs).toContain('/stores');
    expect(hrefs).toContain('/help');
  });
});
