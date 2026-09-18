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
  const { isVerifiedOwner, loading, isAuthenticated } = useUserRole();

  useEffect(() => {
    if (!loading && isAuthenticated && isVerifiedOwner) {
      toast.error('Renter features are disabled for verified owner accounts.');
      router.replace('/dashboard/bookings');
    }
  }, [isVerifiedOwner, loading, isAuthenticated, router]);

  if (!loading && isAuthenticated && isVerifiedOwner) {
    return null;
  }

  return <>{children}</>;
}
