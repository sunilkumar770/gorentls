// src/components/dashboard/StoreActivationChecklist.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Circle,
  Clock,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Package,
  Share2,
  CreditCard,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import {
  CHECKLIST_COPY,
  resolveKycResumeHref,
  type KycLifecycleState,
  type ChecklistItemStatus,
} from '@/constants/kyc-dashboard';

export interface StoreActivationChecklistProps {
  kycState: KycLifecycleState;
  kycStep?: number;
  listingCount?: number;
  publishedListingCount?: number;
  hasUpi?: boolean;
  hasVerifiedPayout?: boolean;
  payoutLabel?: string | null;
  payoutUpiId?: string | null;
  className?: string;
}

interface ChecklistStepResolved {
  id: string;
  title: string;
  description: string;
  status: ChecklistItemStatus;
  href: string;
  actionText: string;
  icon: React.ReactNode;
}

export function StoreActivationChecklist({
  kycState,
  kycStep = 0,
  listingCount = 0,
  publishedListingCount,
  hasUpi = false,
  hasVerifiedPayout,
  payoutLabel,
  payoutUpiId,
  className = '',
}: StoreActivationChecklistProps) {
  const effectivePublishedCount = publishedListingCount ?? listingCount;
  const effectivePayoutReady = hasVerifiedPayout ?? hasUpi;
  const displayPayoutLabel = payoutLabel || payoutUpiId;

  // 1. Resolve KYC item state
  let kycItemStatus: ChecklistItemStatus = 'todo';
  let kycDesc: string = CHECKLIST_COPY.items.kyc.descriptions.not_started;
  let kycCta: string = CHECKLIST_COPY.items.kyc.ctaLabels.todo;
  let kycHref: string = CHECKLIST_COPY.items.kyc.href;

  if (kycState === 'approved') {
    kycItemStatus = 'done';
    kycDesc = CHECKLIST_COPY.items.kyc.descriptions.approved;
    kycCta = CHECKLIST_COPY.items.kyc.ctaLabels.done;
    kycHref = '/owner/profile';
  } else if (kycState === 'submitted') {
    kycItemStatus = 'in_review';
    kycDesc = CHECKLIST_COPY.items.kyc.descriptions.submitted;
    kycCta = CHECKLIST_COPY.items.kyc.ctaLabels.in_review;
    kycHref = CHECKLIST_COPY.items.kyc.reviewHref;
  } else if (kycState === 'changes_requested') {
    kycItemStatus = 'needs_action';
    kycDesc = CHECKLIST_COPY.items.kyc.descriptions.changes_requested;
    kycCta = CHECKLIST_COPY.items.kyc.ctaLabels.needs_action;
    kycHref = CHECKLIST_COPY.items.kyc.href;
  } else if (kycState === 'draft') {
    kycItemStatus = 'in_progress';
    kycDesc = CHECKLIST_COPY.items.kyc.descriptions.draft(kycStep);
    kycCta = CHECKLIST_COPY.items.kyc.ctaLabels.in_progress;
    kycHref = resolveKycResumeHref(kycStep);
  } else if (kycState === 'rejected') {
    kycItemStatus = 'needs_action';
    kycDesc = CHECKLIST_COPY.items.kyc.descriptions.rejected;
    kycCta = 'Contact Support';
    kycHref = 'mailto:support@gorentls.com';
  }

  // 2. Resolve Listing item state
  const hasListing = listingCount > 0;
  const listingItemStatus: ChecklistItemStatus = hasListing ? 'done' : 'todo';
  const listingCta = hasListing
    ? CHECKLIST_COPY.items.listing.ctaLabels.done
    : CHECKLIST_COPY.items.listing.ctaLabels.todo;

  // 3. Resolve Publish item state
  const hasPublishedListing = effectivePublishedCount > 0;
  let publishItemStatus: ChecklistItemStatus = 'todo';
  let publishDesc: string = CHECKLIST_COPY.items.publish.descriptions.todo;
  let publishCta: string = hasListing ? CHECKLIST_COPY.items.publish.ctaLabels.todo : 'Add First Listing';
  let publishHref: string = hasListing ? CHECKLIST_COPY.items.publish.href : CHECKLIST_COPY.items.listing.href;

  if (hasPublishedListing && kycState === 'approved') {
    publishItemStatus = 'done';
    publishDesc = CHECKLIST_COPY.items.publish.descriptions.done;
    publishCta = CHECKLIST_COPY.items.publish.ctaLabels.done;
    publishHref = CHECKLIST_COPY.items.publish.href;
  } else if (hasListing && kycState === 'submitted') {
    publishItemStatus = 'in_review';
    publishDesc = CHECKLIST_COPY.items.publish.descriptions.in_review;
    publishCta = CHECKLIST_COPY.items.publish.ctaLabels.in_review;
  }

  // 4. Resolve Payout item state
  const isApprovedOwner = kycState === 'approved';
  const payoutItemStatus: ChecklistItemStatus = effectivePayoutReady ? 'done' : 'todo';
  const payoutDesc = effectivePayoutReady
    ? CHECKLIST_COPY.items.payouts.descriptions.done(displayPayoutLabel || 'Active')
    : CHECKLIST_COPY.items.payouts.descriptions.todo;
  const payoutCta = isApprovedOwner
    ? (effectivePayoutReady ? 'Manage Payouts' : 'Add Payout Method')
    : (effectivePayoutReady
        ? CHECKLIST_COPY.items.payouts.ctaLabels.done
        : CHECKLIST_COPY.items.payouts.ctaLabels.todo);
  const payoutHref = isApprovedOwner
    ? CHECKLIST_COPY.items.payouts.payoutsHref
    : CHECKLIST_COPY.items.payouts.href;

  const steps: ChecklistStepResolved[] = [
    {
      id: 'kyc',
      title: CHECKLIST_COPY.items.kyc.title,
      description: kycDesc,
      status: kycItemStatus,
      href: kycHref,
      actionText: kycCta,
      icon: <ShieldCheck className="w-5 h-5" aria-hidden="true" />,
    },
    {
      id: 'listing',
      title: CHECKLIST_COPY.items.listing.title,
      description: CHECKLIST_COPY.items.listing.description,
      status: listingItemStatus,
      href: CHECKLIST_COPY.items.listing.href,
      actionText: listingCta,
      icon: <Package className="w-5 h-5" aria-hidden="true" />,
    },
    {
      id: 'publish',
      title: CHECKLIST_COPY.items.publish.title,
      description: publishDesc,
      status: publishItemStatus,
      href: publishHref,
      actionText: publishCta,
      icon: <Share2 className="w-5 h-5" aria-hidden="true" />,
    },
    {
      id: 'payouts',
      title: CHECKLIST_COPY.items.payouts.title,
      description: payoutDesc,
      status: payoutItemStatus,
      href: payoutHref,
      actionText: payoutCta,
      icon: <CreditCard className="w-5 h-5" aria-hidden="true" />,
    },
  ];

  // Calculate Progress: done = 1.0, in_review = 0.5, others = 0.0
  const doneCount = steps.filter((s) => s.status === 'done').length;
  const inReviewCount = steps.filter((s) => s.status === 'in_review').length;
  const totalScore = steps.reduce((sum, s) => {
    if (s.status === 'done') return sum + 1;
    if (s.status === 'in_review') return sum + 0.5;
    return sum;
  }, 0);

  const percentage = Math.round((totalScore / steps.length) * 100);

  return (
    <div
      className={`bg-surface-lowest dark:bg-surface-subtle rounded-3xl border-2 border-brand-primary/20 p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.04)] space-y-6 ${className}`}
    >
      {/* Header and Progress Display */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border-subtle pb-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">
            {CHECKLIST_COPY.header.eyebrow}
          </span>
          <Typography
            variant="h2"
            className="text-xl sm:text-2xl font-black text-text-primary mt-1"
          >
            {CHECKLIST_COPY.header.title}
          </Typography>
          <Typography
            variant="body-xs"
            className="text-text-secondary mt-1 max-w-xl font-sans"
          >
            {CHECKLIST_COPY.header.description}
          </Typography>
        </div>

        {/* Counter Badge */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-brand-50 dark:bg-brand-950/40 border border-brand-200/50 text-brand-primary text-xs font-extrabold">
            <span>{CHECKLIST_COPY.header.progressText(doneCount, inReviewCount)}</span>
          </div>
          {/* Progress Bar with in_review at 50% */}
          <div className="w-36 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              role="progressbar"
              aria-valuenow={percentage}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-full bg-brand-primary transition-all duration-500 rounded-full"
              style={{ width: `${percentage}%` }}
            />
          </div>
        </div>
      </div>

      {/* 4 Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((step) => {
          const isDone = step.status === 'done';
          const isInReview = step.status === 'in_review';
          const isNeedsAction = step.status === 'needs_action';
          const isInProgress = step.status === 'in_progress';

          const chip = CHECKLIST_COPY.statusChips[step.status];

          return (
            <div
              key={step.id}
              className={`p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 ${
                isDone
                  ? 'bg-emerald-50/40 dark:bg-emerald-950/10 border-emerald-500/20'
                  : isInReview
                  ? 'bg-indigo-50/40 dark:bg-indigo-950/15 border-indigo-500/30 ring-1 ring-indigo-500/10'
                  : isNeedsAction
                  ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-500/40'
                  : 'bg-surface-base dark:bg-slate-900 border-border-subtle/70'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="shrink-0">
                      {isDone ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      ) : isInReview ? (
                        <Clock className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-pulse" />
                      ) : isNeedsAction ? (
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      ) : isInProgress ? (
                        <div className="w-5 h-5 rounded-full border-2 border-sky-600 dark:border-sky-400 border-t-transparent animate-spin" />
                      ) : (
                        <Circle className="w-5 h-5 text-text-muted" />
                      )}
                    </div>
                    <Typography
                      variant="body-sm"
                      className={`font-black ${
                        isDone
                          ? 'text-emerald-950 dark:text-emerald-300'
                          : isInReview
                          ? 'text-indigo-950 dark:text-indigo-200'
                          : isNeedsAction
                          ? 'text-amber-950 dark:text-amber-200'
                          : 'text-text-primary'
                      }`}
                    >
                      {step.title}
                    </Typography>
                  </div>

                  {/* Status Chip */}
                  <span
                    className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                      isDone
                        ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300/40'
                        : isInReview
                        ? 'bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-300/40'
                        : isNeedsAction
                        ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/40'
                        : isInProgress
                        ? 'bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-300/40'
                        : 'bg-slate-100 dark:bg-slate-800 text-text-muted border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {chip.label}
                  </span>
                </div>

                <p className="text-xs text-text-secondary leading-relaxed font-sans pl-7">
                  {step.description}
                </p>
              </div>

              <div className="self-end pt-1">
                <Button
                  asChild
                  variant={isDone ? 'outline' : isNeedsAction ? 'primary' : isInReview ? 'secondary' : 'primary'}
                  size="sm"
                  className={`rounded-full text-xs font-bold min-h-[44px] px-5 ${
                    isNeedsAction
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : ''
                  }`}
                >
                  {step.href.startsWith('mailto:') ? (
                    <a href={step.href}>
                      {step.actionText}{' '}
                      {!isDone && (
                        <ArrowRight className="w-3.5 h-3.5 ml-1.5 inline" aria-hidden="true" />
                      )}
                    </a>
                  ) : (
                    <Link href={step.href}>
                      {step.actionText}{' '}
                      {!isDone && (
                        <ArrowRight className="w-3.5 h-3.5 ml-1.5 inline" aria-hidden="true" />
                      )}
                    </Link>
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
