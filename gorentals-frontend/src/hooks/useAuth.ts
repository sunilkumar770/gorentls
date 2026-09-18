// src/hooks/useAuth.ts
'use client'
import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContext';

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  
  const user = ctx.user;
  const rawRole = user?.userType ?? user?.role ?? '';
  const role = String(rawRole).replace(/^ROLE_/, '').toUpperCase();

  const isVerified = Boolean(
    user?.isVerified === true ||
    user?.kycStatus === 'APPROVED' ||
    (user as any)?.kyc_status === 'APPROVED'
  );
  const isOwnerAccount = role === 'OWNER' || role === 'ADMIN' || role === 'SUPER_ADMIN';

  return {
    ...ctx,
    isAuthenticated: !!user,
    isAdmin: role === 'ADMIN' || role === 'SUPER_ADMIN',
    isSuperAdmin: role === 'SUPER_ADMIN',
    isOwner: role === 'OWNER',
    isRenter: role === 'RENTER',
    isVerifiedOwner: isOwnerAccount && isVerified,
    isUnverifiedOwner: isOwnerAccount && !isVerified,
    userType: role, // compatibility
    profile: user, // compatibility
    loading: ctx.isLoading, // compatibility
  }
}
