'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useUserRole } from '@/hooks/useUserRole';
import toast from 'react-hot-toast';

interface RenterRouteGuardProps {
  children: React.ReactNode;
}

/**
 * Client-side guard for renter-specific routes.
 * If an authenticated user is a verified owner, blocks access,
 * fires a notification toast, and redirects them to /dashboard/bookings.
 */
export function RenterRouteGuard({ children }: RenterRouteGuardProps) {
  const router = useRouter();
  const { accountType, isVerifiedOwner, isUnverifiedOwner, loading, isAuthenticated } = useUserRole();

  const isBlocked = accountType === 'OWNER' || isVerifiedOwner || isUnverifiedOwner;

  useEffect(() => {
    if (!loading && isAuthenticated && isBlocked) {
      toast.error('Renter features are disabled for owner accounts.');
      router.replace('/dashboard/bookings');
    }
  }, [isBlocked, loading, isAuthenticated, router]);

  if (!loading && isAuthenticated && isBlocked) {
    return null;
  }

  return <>{children}</>;
}
