// src/app/owner/page.tsx - Dual-State Owner Controller (Public Acquisition vs Command Center)
export const preferredRegion = 'bom1';
export const maxDuration = 15;
export const dynamic = 'force-dynamic';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { getCurrentUserFull } from '@/lib/auth';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';
import { OwnerAcquisitionLandingView } from '@/components/owner/OwnerAcquisitionLandingView';
import { PageContainer } from '@/components/layout/PageContainer';
import { OwnerDashboardContent } from '@/app/(dashboard)/owner/components/OwnerDashboardContent';
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import {
  AlertCircle,
  ShieldCheck,
  Loader2,
  Store,
  CheckCircle2,
  Circle,
  ArrowRight
} from 'lucide-react';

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

  // Otherwise: Render the Full Operational Command Center for authenticated owners / admins
  // Store Activation Checklist is rendered when listingCount === 0 or in setup mode
  const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, listingCount);
  const isSetupMode = resolvedParams?.state === 'setup' || workspaceState === 'OWNER_SETUP' || listingCount === 0;

  const onboardingSteps = [
    {
      id: 'kyc',
      title: 'Complete KYC Verification',
      description: 'Submit government identification to enable active payout routing and store approval.',
      isComplete: Boolean(user.isVerified),
      href: '/owner/kyc',
      actionText: user.isVerified ? 'Verified' : 'Verify KYC',
    },
    {
      id: 'listing',
      title: 'Add First Listing',
      description: 'Upload high-resolution gear pictures, set your daily price, and provide specifications.',
      isComplete: listingCount > 0,
      href: '/create-listing',
      actionText: listingCount > 0 ? 'Listing Added' : '+ Add Listing',
    },
    {
      id: 'publish',
      title: 'Publish Listing',
      description: 'Make your listing discoverable to renters across your local coverage pincodes.',
      isComplete: listingCount > 0,
      href: '/owner/listings',
      actionText: listingCount > 0 ? 'Published' : 'Review Drafts',
    },
    {
      id: 'payouts',
      title: 'Configure Payouts',
      description: 'Connect your bank account or UPI VPA to receive automated escrow disbursements.',
      isComplete: false,
      href: '/owner/payouts',
      actionText: 'Configure',
    },
  ];

  return (
    <PageContainer className="py-8 space-y-10">
      {/* Onboarding Checklist Banner when in OWNER_SETUP */}
      {isSetupMode && (
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border-2 border-brand-primary/20 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.04)] space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border-subtle pb-5">
            <div>
              <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">Owner Onboarding</span>
              <Typography variant="h2" className="text-xl sm:text-2xl font-black text-text-primary mt-1">
                Store Activation Checklist
              </Typography>
              <Typography variant="body-xs" className="text-text-secondary mt-1 max-w-xl">
                Complete these readiness milestones to launch your store, accept automated bookings, and unlock full real-time analytics.
              </Typography>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand-50 dark:bg-brand-950/40 border border-brand-200/50 text-brand-primary text-xs font-bold self-start md:self-auto">
              <span>{onboardingSteps.filter(s => s.isComplete).length} of {onboardingSteps.length} Completed</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {onboardingSteps.map((step) => (
              <div
                key={step.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                  step.isComplete
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/10 border-emerald-500/20'
                    : 'bg-surface-base dark:bg-slate-900 border-border-subtle/70'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {step.isComplete ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="w-5 h-5 text-text-muted" />
                    )}
                  </div>
                  <div>
                    <Typography variant="body-sm" className={`font-bold ${step.isComplete ? 'text-emerald-900 dark:text-emerald-300' : 'text-text-primary'}`}>
                      {step.title}
                    </Typography>
                    <Typography variant="body-xs" className="text-text-secondary mt-0.5 leading-relaxed">
                      {step.description}
                    </Typography>
                  </div>
                </div>
                <div className="self-end pt-1">
                  <Button
                    asChild
                    variant={step.isComplete ? 'outline' : 'primary'}
                    size="sm"
                    className="rounded-full text-xs font-bold min-h-[44px]"
                  >
                    <Link href={step.href}>
                      {step.actionText} {!step.isComplete && <ArrowRight className="w-3.5 h-3.5 ml-1 inline" />}
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Identity Verification Warning Banner if unverified and not in setup mode */}
      {!user.isVerified && !isSetupMode && (
        <div className="bg-status-warn-bg dark:bg-status-warning-bg/15 border-2 border-status-warning-border dark:border-status-warning-border/20 rounded-3xl p-6 shadow-[var(--shadow-md)] transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-6 animate-in fade-in duration-normal">
          <div className="flex gap-4 items-start">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center shrink-0">
              <AlertCircle className="w-6 h-6 text-amber-800 dark:text-amber-400" />
            </div>
            <div>
              <Typography variant="h4" className="text-text-primary font-bold tracking-tight">
                Identity Verification Required
              </Typography>
              <p className="mt-1 text-sm text-text-secondary font-sans leading-relaxed">
                Your listings are held in draft mode until verified. Complete your KYC verification to start accepting bookings and earning active payouts.
              </p>
            </div>
          </div>
          <Button asChild variant="primary" size="md" className="rounded-full shadow-md hover:shadow-lg transition-all font-semibold shrink-0 active:scale-95 duration-100 min-h-[44px]">
            <Link href="/owner/kyc">Verify Store (KYC)</Link>
          </Button>
        </div>
      )}

      {/* Header Banner - Store Overview Command Center */}
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 flex items-center justify-center shadow-sm border border-brand-200/20">
            <Store className="w-7 h-7" />
          </div>
          <div>
            <Typography variant="h1" className="text-2xl sm:text-3xl text-text-primary font-manrope font-black tracking-tight leading-tight">
              {(user.fullName || 'Owner').split(' ')[0]}&apos;s Store
            </Typography>
            <div className="flex items-center gap-2 mt-1">
              <Typography variant="body-sm" className="font-semibold text-text-secondary">
                Owner Command Center
              </Typography>
              {user.isVerified && (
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
        <AutoApproveToggle 
          initialState={user.autoApproveBookings ?? false} 
          userId={user.id} 
          isVerified={user.isVerified} 
        />
      </div>

      {/* Store Analytics & KPI Performance Grid */}
      <div className="space-y-4">
        <Typography variant="h3" className="text-text-primary font-black tracking-tight">Store Performance</Typography>
        <Suspense fallback={
          <div className="h-40 bg-surface-lowest rounded-[2rem] border border-border-subtle/30 flex items-center justify-center text-text-muted text-xs font-bold gap-2 animate-pulse">
            <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
            <span>Synchronizing real-time analytics stream...</span>
          </div>
        }>
          <OwnerDashboardContent userId={user.id} isVerified={user.isVerified} />
        </Suspense>
      </div>
    </PageContainer>
  );
}
