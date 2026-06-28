// src/app/(dashboard)/owner/page.tsx - Cleaned Server Core Dashboard Controller
import React, { Suspense } from 'react';
import { getCurrentUserFull } from '@/lib/auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { PageContainer } from '@/components/layout/PageContainer';
import { OwnerDashboardContent } from './components/OwnerDashboardContent';
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { AlertCircle, ShieldCheck, Loader2, CheckCircle2, Circle } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';

export const preferredRegion = 'bom1'; // Pin execution directly to Vercel Mumbai data hub
export const maxDuration = 15;
export const dynamic = 'force-dynamic';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export default async function OwnerDashboardPage() {
  const user = await getCurrentUserFull();

  if (!user) redirect('/login?clear=true&from=/owner');
  if (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') redirect('/dashboard');

  const supabaseAdmin = getSupabaseAdminClient();

  // 1. Fetch Email verification from auth schema (admin API)
  let isEmailVerified = false;
  try {
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(user.id);
    isEmailVerified = !!authUser?.user?.email_confirmed_at;
  } catch (err) {
    console.error('Error fetching auth user for email check:', err);
  }

  // 2. Fetch KYC status
  const kycStatus = user.kycStatus || 'PENDING';
  const isKycSubmitted = ['PENDING_REVIEW', 'SUBMITTED', 'APPROVED'].includes(kycStatus);
  const isKycApproved = kycStatus === 'APPROVED';

  // 3. Fetch Payout Account status
  let isBankLinked = false;
  try {
    const { data: payoutAcct } = await supabaseAdmin
      .from('owner_payout_accounts')
      .select('status')
      .eq('owner_id', user.id)
      .maybeSingle();
    isBankLinked = payoutAcct?.status === 'VERIFIED';
  } catch (err) {
    console.error('Error fetching payout account status:', err);
  }

  // 4. Fetch First Listing Published
  let isListingPublished = false;
  try {
    const { count: listingsCount } = await supabaseAdmin
      .from('listings')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', user.id)
      .eq('is_published', true);
    isListingPublished = (listingsCount || 0) > 0;
  } catch (err) {
    console.error('Error fetching listings count:', err);
  }

  const steps = [
    { id: 1, label: 'Email Verified', isComplete: isEmailVerified, description: 'Confirm your registered email address.' },
    { id: 2, label: 'KYC Submitted', isComplete: isKycSubmitted, description: 'Provide identity details (PAN/Aadhaar).' },
    { id: 3, label: 'KYC Approved', isComplete: isKycApproved, description: 'Administrative verification of submitted documents.' },
    { id: 4, label: 'Bank Account Linked', isComplete: isBankLinked, description: 'Secure RazorpayX payout details verified.' },
    { id: 5, label: 'First Listing Published', isComplete: isListingPublished, description: 'Publish at least one listing to start earning.' }
  ];

  const completedCount = steps.filter(s => s.isComplete).length;
  const isAllOnboardingComplete = completedCount === 5;

  return (
    <PageContainer className="py-8 space-y-10">
      
      {/* Onboarding Checklist Banner */}
      {!isAllOnboardingComplete && (
        <div className="bg-[#0f1115] border border-gray-850 rounded-3xl p-6 shadow-xl space-y-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-gray-850 pb-4">
            <div>
              <Typography variant="h3" className="text-white font-bold tracking-tight">
                Store Onboarding Checklist
              </Typography>
              <p className="text-sm text-gray-400 mt-1">
                Complete all 5 steps to verify your account, link your payouts bank, and list active products.
              </p>
            </div>
            
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Progress</span>
              <div className="px-3 py-1 bg-gray-900 border border-gray-800 rounded-full font-mono text-xs font-bold text-white">
                {completedCount}/5 Steps Done
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-gray-950 rounded-full h-2 overflow-hidden border border-gray-905">
            <div 
              className="bg-[#4f46e5] h-full transition-all duration-500" 
              style={{ width: `${(completedCount / 5) * 100}%` }}
            />
          </div>

          {/* Checklist grid */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {steps.map((step) => (
              <div 
                key={step.id} 
                className={`p-4 rounded-2xl border transition ${
                  step.isComplete 
                    ? 'bg-emerald-950/5 border-emerald-900/30' 
                    : 'bg-gray-950 border-gray-850'
                }`}
              >
                <div className="flex items-center gap-2 mb-2">
                  {step.isComplete ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
                  ) : (
                    <Circle className="h-5 w-5 text-gray-600 shrink-0" />
                  )}
                  <span className={`text-xs font-bold ${step.isComplete ? 'text-emerald-400' : 'text-gray-300'}`}>
                    {step.label}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 leading-snug">
                  {step.description}
                </p>
              </div>
            ))}
          </div>

          {/* Call-to-action details */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 bg-gray-950 border border-gray-850 rounded-2xl">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 text-[#4f46e5] shrink-0" />
              <p className="text-xs text-gray-400">
                {!isEmailVerified && 'Check your email inbox for a verification link to confirm your account.'}
                {isEmailVerified && !isKycSubmitted && 'Next: Complete your identity and payouts configuration form.'}
                {isEmailVerified && isKycSubmitted && !isKycApproved && 'Next: Administrative verification under review.'}
                {isEmailVerified && isKycApproved && !isBankLinked && 'Next: Link verified bank credentials to receive payments.'}
                {isEmailVerified && isKycApproved && isBankLinked && !isListingPublished && 'Next: Create your first product listing to go live.'}
              </p>
            </div>

            <div className="shrink-0">
              {!isKycSubmitted && (
                <Button asChild className="bg-[#4f46e5] hover:bg-[#4338ca] text-white rounded-xl text-xs py-2 px-4 font-semibold">
                  <Link href="/owner/onboarding/kyc">Complete KYC & Payouts</Link>
                </Button>
              )}
              {isKycSubmitted && !isKycApproved && (
                <span className="inline-flex items-center px-3 py-1 bg-amber-950/30 border border-amber-900/40 text-amber-500 rounded-full text-xs font-bold uppercase tracking-wide">
                  Documents Under Review
                </span>
              )}
              {isKycApproved && !isListingPublished && (
                <Button asChild className="bg-[#4f46e5] hover:bg-[#4338ca] text-white rounded-xl text-xs py-2 px-4 font-semibold">
                  <Link href="/create-listing">Publish First Listing</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Header Banner - Store Overview */}
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 flex items-center justify-center text-3xl shadow-sm border border-brand-200/20">
            🏬
          </div>
          <div>
            <Typography variant="h2" className="text-text-primary font-manrope font-black tracking-tight leading-tight">
              {user.fullName.split(' ')[0]}'s Store
            </Typography>
            <div className="flex items-center gap-2 mt-1">
              <Typography variant="body-sm" className="font-semibold text-text-secondary">
                Owner Command Center
              </Typography>
              {isKycApproved && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" /> Verified
                </span>
              )}
            </div>
          </div>
        </div>
        <Button asChild variant="primary" size="lg" className="bg-brand-primary hover:bg-brand-hover text-white rounded-full shadow-md active:scale-95 duration-100 shrink-0">
          <Link href="/create-listing">+ Create Listing</Link>
        </Button>
      </div>

      {/* Auto-Approve Toggle Card */}
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 shadow-[0_4px_20px_rgba(11,28,48,0.03)]">
        <AutoApproveToggle initialState={user.autoApproveBookings ?? false} userId={user.id} />
      </div>

      <div className="space-y-4">
        <Typography variant="h3" className="text-text-primary font-black tracking-tight">Store Performance</Typography>
        <Suspense fallback={
          <div className="h-40 bg-surface-lowest rounded-[2rem] border border-border-subtle/30 flex items-center justify-center text-text-muted text-xs font-bold gap-2 animate-pulse">
            <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
            <span>Synchronizing real-time analytics stream...</span>
          </div>
        }>
          <OwnerDashboardContent />
        </Suspense>
      </div>
    </PageContainer>
  );
}
