// File: src/app/(dashboard)/owner/verification/page.tsx
'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { StoreOnboardingWizard } from '@/components/onboarding/StoreOnboardingWizard';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Loader2 } from 'lucide-react';

export default function OwnerStoreVerificationPage() {
  const { user, loading: authLoading, isVerifiedOwner } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [kycApp, setKycApp] = useState<any>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.id) {
      setLoading(false);
      return;
    }

    async function loadStoreProfile() {
      try {
        const [{ data: storeData }, { data: kycData }] = await Promise.all([
          supabase
            .from('store_onboarding_profiles')
            .select('*')
            .eq('owner_user_id', user!.id)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('owner_kyc_applications')
            .select('store_name, store_city, store_state, store_pincode, store_type, status, admin_notes, rejection_reason')
            .eq('user_id', user!.id)
            .maybeSingle(),
        ]);

        setProfile(storeData);
        setKycApp(kycData);
      } catch (err) {
        console.warn('[verification] Failed to fetch existing store profile:', err);
      } finally {
        setLoading(false);
      }
    }

    loadStoreProfile();
  }, [user?.id, authLoading]);

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
      </div>
    );
  }

  const initialData = profile
    ? {
        storeName: profile.store_display_name || '',
        legalEntityName: profile.legal_entity_name || '',
        entityType: profile.entity_type || 'INDIVIDUAL',
        taxStatus: profile.tax_status || 'GST_UNREGISTERED_DECLARED',
        panNumber: '', // Require re-entry or leave empty to keep vaulted unless updated
        gstin: profile.gstin || '',
        stateCode: profile.state_code || '36',
        city: profile.city || 'Hyderabad',
        pincode: profile.pincode || '500081',
        inventoryCategory: profile.inventory_category || 'GENERAL_GEAR_ONLY',
        rentACabOrMotorcycleLicenceNumber: profile.operator_licence_number || '',
        rentACabOrMotorcycleLicenceExpiryIso: profile.operator_licence_expiry || '',
        bankAccountHolderName: profile.bank_account_holder_name || '',
        bankAccountNumberMasked: profile.bank_account_number_masked || '',
        bankIfscCode: profile.bank_ifsc_code || '',
      }
    : kycApp
    ? {
        storeName: kycApp.store_name || '',
        city: kycApp.store_city || 'Hyderabad',
        pincode: kycApp.store_pincode || '500081',
      }
    : undefined;

  const resolvedOnboardingStatus =
    profile?.onboarding_status ||
    (kycApp?.status ? String(kycApp.status).toUpperCase() : null) ||
    (isVerifiedOwner ? 'APPROVED' : null);

  return (
    <div className="min-h-screen bg-[var(--bg)] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <StoreOnboardingWizard
          initialUserId={user?.id}
          initialData={initialData}
          adminNotes={profile?.admin_notes || profile?.rejection_reason || kycApp?.admin_notes || kycApp?.rejection_reason}
          onboardingStatus={resolvedOnboardingStatus}
          onSuccess={() => {
            router.push('/dashboard?onboarding=submitted');
          }}
        />
      </div>
    </div>
  );
}
