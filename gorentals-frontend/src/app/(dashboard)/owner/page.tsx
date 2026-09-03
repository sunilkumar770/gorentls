// src/app/(dashboard)/owner/page.tsx - Owner Command Center Dashboard
import React, { Suspense } from 'react';
import { getCurrentUserFull } from '@/lib/auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { PageContainer } from '@/components/layout/PageContainer';
import { OwnerDashboardContent } from './components/OwnerDashboardContent';
import { AutoApproveToggle } from '@/app/(dashboard)/components/AutoApproveToggle';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { AlertCircle, ShieldCheck, Loader2, Store } from 'lucide-react';

export const preferredRegion = 'bom1'; // Pin execution directly to Vercel Mumbai data hub
export const maxDuration = 15;
export const dynamic = 'force-dynamic';

export default async function OwnerDashboardPage() {
  const user = await getCurrentUserFull();

  if (!user) redirect('/login?clear=true&from=/owner');
  if (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') redirect('/dashboard');

  return (
    <PageContainer className="py-8 space-y-10">
      {/* Identity Verification Warning Banner */}
      {!user.isVerified && (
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
          <Button asChild variant="primary" size="md" className="rounded-full shadow-md hover:shadow-lg transition-all font-semibold shrink-0 active:scale-95 duration-100">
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
