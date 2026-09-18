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

  return {
    user,
    loading,
    isAuthenticated: !!user,
    accountType,
    isVerifiedOwner,
    isUnverifiedOwner,
    isRenter,
    isAdmin: accountType === 'ADMIN' || accountType === 'SUPER_ADMIN',
    kycStatus: user?.kycStatus || (user as any)?.kyc_status || 'NOT_SUBMITTED',
  };
}
