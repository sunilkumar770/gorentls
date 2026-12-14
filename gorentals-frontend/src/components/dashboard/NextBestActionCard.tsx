// src/components/dashboard/NextBestActionCard.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import {
  Sparkles,
  ArrowRight,
  AlertTriangle,
  RotateCw,
  ShieldCheck,
  Package,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import {
  NEXT_BEST_ACTION_COPY,
  resolveKycResumeHref,
  type KycLifecycleState,
} from '@/constants/kyc-dashboard';

export interface NextBestActionCardProps {
  kycState: KycLifecycleState;
  kycStep?: number;
  listingCount?: number;
  publishedListingCount?: number;
  hasVerifiedPayout?: boolean;
  adminNote?: string | null;
  className?: string;
}

export function NextBestActionCard({
  kycState,
  kycStep = 0,
  listingCount = 0,
  publishedListingCount,
  hasVerifiedPayout = true,
  adminNote,
  className = '',
}: NextBestActionCardProps) {
  const effectivePublishedCount = publishedListingCount ?? listingCount;
  // Determine dominant action by strict priority
  let action: {
    badge: string;
    title: string;
    description: string;
    cta: string;
    href: string;
    icon: React.ReactNode;
    variant: 'warning' | 'info' | 'brand' | 'success';
  };

  if (kycState === 'changes_requested') {
    const p = NEXT_BEST_ACTION_COPY.priorities.needs_action;
    action = {
      ...p,
      icon: <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
      variant: 'warning',
    };
  } else if (kycState === 'draft') {
    const p = NEXT_BEST_ACTION_COPY.priorities.continue_kyc;
    action = {
      ...p,
      href: resolveKycResumeHref(kycStep),
      icon: <RotateCw className="w-5 h-5 text-sky-600 dark:text-sky-400" />,
      variant: 'info',
    };
  } else if (kycState === 'rejected') {
    action = {
      badge: 'Declined',
      title: 'Store KYC Application Declined',
      description:
        adminNote ||
        'Your store KYC verification was declined. Contact our compliance team for appeal or clarification.',
      cta: 'Contact Support',
      href: 'mailto:support@gorentls.com',
      icon: <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" />,
      variant: 'warning',
    };
  } else if (kycState === 'not_started') {
    const p = NEXT_BEST_ACTION_COPY.priorities.start_kyc;
    action = {
      ...p,
      icon: <ShieldCheck className="w-5 h-5 text-brand-primary" />,
      variant: 'brand',
    };
  } else if (kycState === 'approved' && !hasVerifiedPayout) {
    action = {
      badge: 'Payouts Required',
      title: 'Add Payout Method to Receive Earnings',
      description:
        'Your store KYC is verified. Link a UPI ID or bank account so customer bookings can settle to your account.',
      cta: 'Add Payout Method',
      href: '/dashboard/payouts',
      icon: <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
      variant: 'warning',
    };
  } else if (listingCount === 0) {
    if (kycState === 'submitted') {
      action = {
        badge: 'Recommended While In Review',
        title: 'Create Your Vehicle Listing Drafts',
        description:
          'Your KYC review is underway (24–48h). Create your vehicle listings now so they go live the moment you are approved.',
        cta: '+ Create Listing Draft',
        href: '/create-listing',
        icon: <Package className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />,
        variant: 'brand',
      };
    } else {
      const p = NEXT_BEST_ACTION_COPY.priorities.add_first_listing;
      action = {
        ...p,
        icon: <Package className="w-5 h-5 text-brand-primary" />,
        variant: 'brand',
      };
    }
  } else if (kycState === 'approved' && effectivePublishedCount === 0) {
    action = {
      badge: 'Publishing',
      title: 'Publish Your First Listing',
      description:
        'Your vehicle drafts are saved and KYC is verified. Publish a listing to make it bookable by renters.',
      cta: 'Review & Publish',
      href: '/dashboard/listings',
      icon: <Package className="w-5 h-5 text-brand-primary" />,
      variant: 'brand',
    };
  } else if (kycState === 'approved') {
    const p = NEXT_BEST_ACTION_COPY.priorities.store_ready;
    action = {
      ...p,
      icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      variant: 'success',
    };
  } else {
    // kyc submitted with listings already
    action = {
      badge: 'Under Review',
      title: 'Review in Progress',
      description:
        'Your store KYC and inventory are registered. Our compliance team is verifying your records.',
      cta: 'View Application Status',
      href: '/dashboard/kyc/review',
      icon: <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />,
      variant: 'info',
    };
  }

  const borderStyles = {
    warning: 'border-amber-300 dark:border-amber-700/50 bg-amber-50/40 dark:bg-amber-950/20',
    info: 'border-sky-200 dark:border-sky-800/40 bg-sky-50/40 dark:bg-sky-950/20',
    brand: 'border-brand-primary/20 bg-brand-50/30 dark:bg-brand-950/20',
    success: 'border-emerald-300 dark:border-emerald-800/40 bg-emerald-50/40 dark:bg-emerald-950/20',
  }[action.variant];

  const badgeStyles = {
    warning: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 border-amber-300',
    info: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200 border-sky-300',
    brand: 'bg-brand-100 text-brand-primary dark:bg-brand-950/60 dark:text-brand-300 border-brand-300',
    success: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-300',
  }[action.variant];

  return (
    <div
      className={`rounded-3xl border-2 p-6 md:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-6 transition-all ${borderStyles} ${className}`}
    >
      <div className="flex gap-4 items-start">
        <div className="w-12 h-12 rounded-2xl bg-surface-lowest dark:bg-slate-800 flex items-center justify-center shrink-0 border border-border-subtle shadow-xs">
          {action.icon}
        </div>
        <div className="space-y-1 max-w-xl">
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badgeStyles}`}
            >
              {action.badge}
            </span>
          </div>
          <Typography variant="h3" className="text-lg font-black text-text-primary">
            {action.title}
          </Typography>
          <p className="text-xs sm:text-sm text-text-secondary leading-relaxed font-sans">
            {action.description}
          </p>
        </div>
      </div>

      <Button
        asChild
        variant="primary"
        size="md"
        className="rounded-full shadow-md font-bold shrink-0 min-h-[44px] px-6"
      >
        {action.href.startsWith('mailto:') ? (
          <a href={action.href}>
            {action.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
          </a>
        ) : (
          <Link href={action.href}>
            {action.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
          </Link>
        )}
      </Button>
    </div>
  );
}
