// File: src/app/(dashboard)/owner/verification/page.tsx
'use client';

import React from 'react';
import { useAuth } from '@/hooks/useAuth';
import { StoreOnboardingWizard } from '@/components/onboarding/StoreOnboardingWizard';
import { useRouter } from 'next/navigation';

export default function OwnerStoreVerificationPage() {
  const { user } = useAuth();
  const router = useRouter();

  return (
    <div className="min-h-screen bg-[var(--bg)] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <StoreOnboardingWizard
          initialUserId={user?.id}
          onSuccess={() => {
            router.push('/dashboard?onboarding=submitted');
          }}
        />
      </div>
    </div>
  );
}
