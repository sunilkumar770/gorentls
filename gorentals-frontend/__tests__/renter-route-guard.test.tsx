import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RenterRouteGuard } from '@/components/auth/RenterRouteGuard';
import { useUserRole } from '@/hooks/useUserRole';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
}));

vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    error: vi.fn(),
  },
}));

describe('RenterRouteGuard Unit Tests (Fix 3 RBAC Verification)', () => {
  const mockReplace = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useRouter).mockReturnValue({
      replace: mockReplace,
    } as any);
  });

  it('renders children and allows genuine renter access without redirect or toast', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: { id: 'renter-123' },
      accountType: 'RENTER',
      isVerifiedOwner: false,
      isUnverifiedOwner: false,
      isRenter: true,
      loading: false,
      isAuthenticated: true,
      kycStatus: 'NOT_SUBMITTED',
      isAdmin: false,
      canSwitchToRenter: false,
      canSwitchToOwner: true,
    });

    render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.getByTestId('protected-renter-content')).toBeDefined();
    expect(screen.getByText('Renter Dashboard')).toBeDefined();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('blocks verified owner, returns null, triggers toast and redirects to /dashboard/bookings', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: { id: 'owner-123' },
      accountType: 'OWNER',
      isVerifiedOwner: true,
      isUnverifiedOwner: false,
      isRenter: false,
      loading: false,
      isAuthenticated: true,
      kycStatus: 'APPROVED',
      isAdmin: false,
      canSwitchToRenter: false,
      canSwitchToOwner: false,
    });

    const { container } = render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.queryByTestId('protected-renter-content')).toBeNull();
    expect(container.firstChild).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Renter features are disabled for owner accounts.');
    expect(mockReplace).toHaveBeenCalledWith('/dashboard/bookings');
  });

  it('blocks unverified owner (isUnverifiedOwner = true), returns null, triggers toast and redirects', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: { id: 'pending-owner-123' },
      accountType: 'RENTER', // Even if accountType claims renter
      isVerifiedOwner: false,
      isUnverifiedOwner: true, // But unverified owner flag is active
      isRenter: false,
      loading: false,
      isAuthenticated: true,
      kycStatus: 'PENDING',
      isAdmin: false,
      canSwitchToRenter: true,
      canSwitchToOwner: false,
    });

    const { container } = render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.queryByTestId('protected-renter-content')).toBeNull();
    expect(container.firstChild).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Renter features are disabled for owner accounts.');
    expect(mockReplace).toHaveBeenCalledWith('/dashboard/bookings');
  });

  it('blocks explicit OWNER accountType even if isVerifiedOwner and isUnverifiedOwner are false', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: { id: 'owner-new-123' },
      accountType: 'OWNER',
      isVerifiedOwner: false,
      isUnverifiedOwner: false,
      isRenter: false,
      loading: false,
      isAuthenticated: true,
      kycStatus: 'NOT_SUBMITTED',
      isAdmin: false,
      canSwitchToRenter: false,
      canSwitchToOwner: false,
    });

    const { container } = render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.queryByTestId('protected-renter-content')).toBeNull();
    expect(container.firstChild).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Renter features are disabled for owner accounts.');
    expect(mockReplace).toHaveBeenCalledWith('/dashboard/bookings');
  });

  it('does not block or redirect while auth role is still loading', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: null,
      accountType: 'OWNER',
      isVerifiedOwner: true,
      isUnverifiedOwner: false,
      isRenter: false,
      loading: true, // Still loading
      isAuthenticated: true,
      kycStatus: 'APPROVED',
      isAdmin: false,
      canSwitchToRenter: false,
      canSwitchToOwner: false,
    });

    render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.getByTestId('protected-renter-content')).toBeDefined();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('does not block or redirect unauthenticated visitors', () => {
    vi.mocked(useUserRole).mockReturnValue({
      user: null,
      accountType: 'RENTER',
      isVerifiedOwner: false,
      isUnverifiedOwner: false,
      isRenter: true,
      loading: false,
      isAuthenticated: false, // Not authenticated
      kycStatus: 'NOT_SUBMITTED',
      isAdmin: false,
      canSwitchToRenter: false,
      canSwitchToOwner: true,
    });

    render(
      <RenterRouteGuard>
        <div data-testid="protected-renter-content">Renter Dashboard</div>
      </RenterRouteGuard>
    );

    expect(screen.getByTestId('protected-renter-content')).toBeDefined();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
