'use client';

import { useAuth } from '@/hooks/useAuth';
import { resolveAccountType } from '@/lib/roleResolver';

export interface UserRoleState {
  user: any;
  loading: boolean;
  isAuthenticated: boolean;
  accountType: 'OWNER' | 'RENTER' | 'ADMIN' | 'SUPER_ADMIN';
  isVerifiedOwner: boolean;
  isUnverifiedOwner: boolean;
  isRenter: boolean;
  isAdmin: boolean;
  kycStatus: string;
  canSwitchToRenter: boolean;
  canSwitchToOwner: boolean;
}

/**
 * Centralized hook for role and verification determination.
 * Uses canonical fields:
 * - user.userType / user.role ('OWNER', 'RENTER', 'ADMIN', 'SUPER_ADMIN')
 * - user.kycStatus ('APPROVED', 'PENDING', etc.)
 * - user.isVerified (boolean)
 */
export function useUserRole(): UserRoleState {
  const { user, loading } = useAuth();

  const rawRole = user?.userType ?? user?.role ?? '';
  const accountType = resolveAccountType(rawRole, user?.role);
  const isOwnerAccount = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';
  
  const isKycApproved = Boolean(
    user?.isVerified === true ||
    user?.kycStatus === 'APPROVED' ||
    (user as any)?.kyc_status === 'APPROVED'
  );

  const isVerifiedOwner = isOwnerAccount && isKycApproved;
  const isUnverifiedOwner = isOwnerAccount && !isKycApproved;
  const isRenter = !isOwnerAccount;
  const isAdmin = accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';

  // Server-aligned mode switching capabilities:
  // - Verified owners are locked in Owner mode and cannot switch to Renter mode.
  // - Incomplete/unverified owners CAN switch back to Renter mode.
  // - Pure renters can switch to Owner mode.
  // - Admins cannot switch roles.
  const canSwitchToRenter = !isAdmin && isUnverifiedOwner;
  const canSwitchToOwner = !isAdmin && isRenter;

  return {
    user,
    loading,
    isAuthenticated: !!user,
    accountType,
    isVerifiedOwner,
    isUnverifiedOwner,
    isRenter,
    isAdmin,
    kycStatus: user?.kycStatus || (user as any)?.kyc_status || 'NOT_SUBMITTED',
    canSwitchToRenter,
    canSwitchToOwner,
  };
}
