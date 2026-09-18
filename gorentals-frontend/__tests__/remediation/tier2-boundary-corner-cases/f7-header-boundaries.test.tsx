// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f7-header-boundaries.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Navbar } from '@/components/layout/Navbar';

afterEach(cleanup);

const currentAuth: any = {
  user: {
    id: 'usr-boundary-1',
    fullName: 'Sunil Teja',
    email: 'sunil@example.com',
    role: 'OWNER',
  },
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

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));

describe('Tier 2: Feature 7 Boundaries (Header Avatar & Spacing Edge Cases on Real Navbar)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // F7-B1: Single-Word Name Boundary on Real Navbar
  it('F7-B1: should generate 2-letter uppercase initials for single-word user names on real Navbar', () => {
    currentAuth.user = {
      id: 'usr-b1',
      fullName: 'Prince',
      email: 'prince@example.com',
      role: 'OWNER',
    };

    const { container } = render(<Navbar />);
    const initialsSpans = Array.from(container.querySelectorAll('span[aria-hidden="true"]')).filter(
      (el) => el.textContent === 'PR'
    );
    expect(initialsSpans.length).toBeGreaterThanOrEqual(1);
  });

  // F7-B2: Multi-Word Name Capped at 2 Letters on Real Navbar
  it('F7-B2: should cap multi-word names (3+ words) to strictly 2 initials on real Navbar', () => {
    currentAuth.user = {
      id: 'usr-b2',
      fullName: 'Sri Venkata Satya Narayana Murthy',
      email: 'sri@example.com',
      role: 'OWNER',
    };

    const { container } = render(<Navbar />);
    const initialsSpans = Array.from(container.querySelectorAll('span[aria-hidden="true"]')).filter(
      (el) => el.textContent === 'SV'
    );
    expect(initialsSpans.length).toBeGreaterThanOrEqual(1);
  });

  // F7-B3: Null or Empty Name Fallback on Real Navbar
  it('F7-B3: should fallback to default ST when user full name is null or undefined on real Navbar', () => {
    currentAuth.user = {
      id: 'usr-b3',
      fullName: null,
      email: 'anonymous@example.com',
      role: 'OWNER',
    };

    const { container } = render(<Navbar />);
    const initialsSpans = Array.from(container.querySelectorAll('span[aria-hidden="true"]')).filter(
      (el) => el.textContent === 'ST'
    );
    expect(initialsSpans.length).toBeGreaterThanOrEqual(1);
  });

  // F7-B4: Screen Reader Accessible Name Reading
  it('F7-B4: should ensure assistive technology reads full user name on real Navbar button', () => {
    currentAuth.user = {
      id: 'usr-b4',
      fullName: 'Priya Sharma',
      email: 'priya@example.com',
      role: 'OWNER',
    };

    render(<Navbar />);
    const accountBtn = screen.getByRole('button', { name: /User Account Menu: Priya Sharma/i });
    expect(accountBtn).not.toBeNull();

    const srOnly = accountBtn.querySelector('.sr-only');
    expect(srOnly?.textContent).toBe('Account: Priya Sharma');
  });

  // F7-B5: Unauthenticated Guest State on Real Navbar
  it('F7-B5: should render Sign In links for unauthenticated guest sessions on real Navbar', () => {
    currentAuth.user = null;

    render(<Navbar />);
    const signInLinks = screen.getAllByRole('link', { name: /Sign In/i });
    expect(signInLinks.length).toBeGreaterThanOrEqual(1);
  });
});
