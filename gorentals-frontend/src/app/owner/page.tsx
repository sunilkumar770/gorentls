// src/app/owner/page.tsx - Dual-State Owner Controller (Public Acquisition vs Command Center)
export const preferredRegion = 'bom1';
export const maxDuration = 15;
export const dynamic = 'force-dynamic';

import React from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUserFull } from '@/lib/auth';
import { resolveAccountType } from '@/lib/roleResolver';
import { OwnerAcquisitionLandingView } from '@/components/owner/OwnerAcquisitionLandingView';

interface OwnerPageProps {
  searchParams: Promise<{ state?: string }>;
}

export default async function OwnerPage({ searchParams }: OwnerPageProps) {
  const user = await getCurrentUserFull();
  const resolvedParams = await searchParams;

  const accountType = user ? resolveAccountType(user.userType, user.role) : null;
  const isOwnerOrAdmin = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';
  const listingCount = user?.listingCount ?? 0;

  // Condition: If unauthenticated or renter -> Render Acquisition Landing View
  if (!user || resolveAccountType(user.userType, user.role) === 'RENTER') {
    return (
      <OwnerAcquisitionLandingView
        user={user}
        accountType={accountType}
        listingCount={listingCount}
      />
    );
  }

  // Canonical Owner Workspace: Authenticated owner redirects directly to /dashboard
  redirect('/dashboard');
}
