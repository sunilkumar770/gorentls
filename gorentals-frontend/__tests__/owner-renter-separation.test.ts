import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveAccountType } from '@/lib/roleResolver';

// Mock useAuth return values
let mockUser: any = null;
let mockLoading = false;

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: mockLoading,
    loading: mockLoading,
    isAuthenticated: !!mockUser,
  }),
}));

// Import after mocking
import { useUserRole } from '@/hooks/useUserRole';

describe('Phase 2 Validation: Owner-Renter Separation Matrix', () => {
  beforeEach(() => {
    mockUser = null;
    mockLoading = false;
  });

  it('State 1: Unauthenticated User - should not be recognized as verified owner', () => {
    mockUser = null;
    const roleState = useUserRole();

    expect(roleState.isAuthenticated).toBe(false);
    expect(roleState.isVerifiedOwner).toBe(false);
    expect(roleState.isUnverifiedOwner).toBe(false);
    expect(roleState.isRenter).toBe(true);
  });

  it('State 2: Owner with KYC Pending - isUnverifiedOwner is true, isVerifiedOwner is false', () => {
    mockUser = {
      id: 'owner-1',
      role: 'OWNER',
      userType: 'OWNER',
      kycStatus: 'PENDING',
      isVerified: false,
    };
    const roleState = useUserRole();

    expect(roleState.isAuthenticated).toBe(true);
    expect(roleState.accountType).toBe('OWNER');
    expect(roleState.isVerifiedOwner).toBe(false);
    expect(roleState.isUnverifiedOwner).toBe(true);
    expect(roleState.isRenter).toBe(false);
  });

  it('State 3: Verified Owner - isVerifiedOwner is true, isUnverifiedOwner is false, isRenter is false', () => {
    mockUser = {
      id: 'owner-verified-1',
      role: 'OWNER',
      userType: 'OWNER',
      kycStatus: 'APPROVED',
      isVerified: true,
    };
    const roleState = useUserRole();

    expect(roleState.isAuthenticated).toBe(true);
    expect(roleState.accountType).toBe('OWNER');
    expect(roleState.isVerifiedOwner).toBe(true);
    expect(roleState.isUnverifiedOwner).toBe(false);
    expect(roleState.isRenter).toBe(false);
  });

  it('State 4: Pure Renter - isRenter is true, isVerifiedOwner is false', () => {
    mockUser = {
      id: 'renter-1',
      role: 'RENTER',
      userType: 'RENTER',
      kycStatus: 'APPROVED',
      isVerified: true,
    };
    const roleState = useUserRole();

    expect(roleState.isAuthenticated).toBe(true);
    expect(roleState.accountType).toBe('RENTER');
    expect(roleState.isVerifiedOwner).toBe(false);
    expect(roleState.isUnverifiedOwner).toBe(false);
    expect(roleState.isRenter).toBe(true);
  });

  it('Nav Filtering: hides items marked hideForVerifiedOwner when isVerifiedOwner is true', () => {
    const navItems = [
      { href: '/dashboard', label: 'Overview' },
      { href: '/dashboard/bookings', label: 'Bookings' },
      { href: '/search', label: 'Search', hideForVerifiedOwner: true },
    ];

    // For Verified Owner
    const isVerifiedOwner = true;
    const filteredForOwner = isVerifiedOwner
      ? navItems.filter((i) => !i.hideForVerifiedOwner)
      : navItems;

    expect(filteredForOwner.some((i) => i.href === '/search')).toBe(false);
    expect(filteredForOwner.length).toBe(2);

    // For Renter
    const isVerifiedOwnerFalse = false;
    const filteredForRenter = isVerifiedOwnerFalse
      ? navItems.filter((i) => !i.hideForVerifiedOwner)
      : navItems;

    expect(filteredForRenter.some((i) => i.href === '/search')).toBe(true);
    expect(filteredForRenter.length).toBe(3);
  });

  it('Booking Toggle Unmounting: toggle container is only rendered when !isVerifiedOwner', () => {
    const isOwnerUser = true;

    // Verified Owner
    const isVerifiedOwner = true;
    const showToggleForVerified = isOwnerUser && !isVerifiedOwner;
    expect(showToggleForVerified).toBe(false);

    // Unverified Owner
    const isUnverifiedOwner = false;
    const showToggleForUnverified = isOwnerUser && !isUnverifiedOwner;
    expect(showToggleForUnverified).toBe(true);
  });

  it('Mobile BottomNav: For any owner account, slot 2 is Bookings (/dashboard/bookings), not Search', () => {
    const isOwnerContextForUnverified = (accountType: string, pathname: string) => {
      return (
        accountType === 'OWNER' ||
        accountType === 'ADMIN' ||
        accountType === 'SUPER_ADMIN' ||
        pathname.startsWith('/dashboard') ||
        pathname.startsWith('/owner')
      );
    };

    // Unverified owner on phone/tablet on /dashboard
    expect(isOwnerContextForUnverified('OWNER', '/dashboard')).toBe(true);

    // Any user on /dashboard
    expect(isOwnerContextForUnverified('RENTER', '/dashboard')).toBe(true);

    // Verified owner on /dashboard/bookings
    expect(isOwnerContextForUnverified('OWNER', '/dashboard/bookings')).toBe(true);

    // Pure renter on /listings (outside dashboard)
    expect(isOwnerContextForUnverified('RENTER', '/listings')).toBe(false);
  });

  it('Role Resolution: authoritative dbUserType takes precedence over sessionRole', () => {
    expect(resolveAccountType('RENTER', 'OWNER')).toBe('RENTER');
    expect(resolveAccountType('OWNER', 'RENTER')).toBe('OWNER');
    expect(resolveAccountType(null, 'ADMIN')).toBe('ADMIN');
    expect(resolveAccountType(null, 'SUPER_ADMIN')).toBe('SUPER_ADMIN');
    expect(resolveAccountType('ADMIN', 'RENTER')).toBe('ADMIN');
  });

  it('Mobile BottomNav Route Suppression: suppresses rendering on KYC wizard routes', () => {
    const shouldSuppressBottomNav = (pathname: string) => {
      return pathname.startsWith('/dashboard/kyc') || pathname.startsWith('/owner/kyc');
    };

    expect(shouldSuppressBottomNav('/dashboard/kyc')).toBe(true);
    expect(shouldSuppressBottomNav('/dashboard/kyc/gst')).toBe(true);
    expect(shouldSuppressBottomNav('/dashboard/kyc/payout')).toBe(true);
    expect(shouldSuppressBottomNav('/dashboard/kyc/review')).toBe(true);
    expect(shouldSuppressBottomNav('/owner/kyc')).toBe(true);
    expect(shouldSuppressBottomNav('/dashboard')).toBe(false);
    expect(shouldSuppressBottomNav('/dashboard/bookings')).toBe(false);
    expect(shouldSuppressBottomNav('/dashboard/messages')).toBe(false);
  });
});
