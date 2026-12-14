// src/components/dashboard/KycStatusBanner.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ShieldAlert,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  X,
  FileText,
  BadgeCheck,
  RotateCw,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { formatISTDisplayDate, formatISTDateTime } from '@/utils/dateIST';
import {
  KYC_BANNER_COPY,
  KYC_TIMELINE_STEPS,
  resolveKycResumeHref,
  type KycLifecycleState,
} from '@/constants/kyc-dashboard';

export interface KycStatusBannerProps {
  state: KycLifecycleState;
  currentStep?: number;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  adminNote?: string | null;
  hasUpi?: boolean;
  hasVerifiedPayout?: boolean;
  videoCallScheduledAt?: string | null;
  videoCallLink?: string | null;
  onDismiss?: () => void;
  className?: string;
}

export function KycStatusBanner({
  state,
  currentStep = 0,
  submittedAt,
  reviewedAt: _reviewedAt,
  adminNote,
  hasUpi: _hasUpi = false,
  hasVerifiedPayout,
  videoCallScheduledAt,
  videoCallLink,
  onDismiss,
  className = '',
}: KycStatusBannerProps) {
  const effectiveVerifiedPayout = hasVerifiedPayout ?? _hasUpi;
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    onDismiss?.();
  };

  const formattedSubmittedDate = submittedAt ? formatISTDisplayDate(submittedAt) : null;

  // 1. Not Started State
  if (state === 'not_started') {
    const copy = KYC_BANNER_COPY.not_started;
    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-status-warn-bg dark:bg-amber-950/20 border-2 border-status-warning-border dark:border-amber-900/40 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${className}`}
      >
        <div className="flex gap-4 items-start">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-300/40 shadow-xs">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-amber-200/60 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {copy.badge}
              </span>
            </div>
            <Typography variant="h3" className="text-lg font-black text-text-primary">
              {copy.title}
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed max-w-2xl font-sans">
              {copy.description}
            </p>
          </div>
        </div>
        <Button
          asChild
          variant="primary"
          size="md"
          className="rounded-full shadow-md shrink-0 min-h-[44px] px-6 font-bold"
        >
          <Link href={copy.href}>
            {copy.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
          </Link>
        </Button>
      </aside>
    );
  }

  // 2. Draft State
  if (state === 'draft') {
    const copy = KYC_BANNER_COPY.draft;
    const stepNumber = Math.max(1, Math.min(4, currentStep + 1));
    const title = `${copy.titlePrefix}${stepNumber}${copy.titleSuffix}`;
    const resumeHref = resolveKycResumeHref(currentStep);

    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-sky-50/80 dark:bg-sky-950/20 border-2 border-sky-200 dark:border-sky-900/40 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${className}`}
      >
        <div className="flex gap-4 items-start">
          <div className="w-12 h-12 rounded-2xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 border border-sky-300/40 shadow-xs">
            <FileText className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-sky-200/60 dark:bg-sky-900/60 text-sky-900 dark:text-sky-200">
                <RotateCw className="w-3 h-3" aria-hidden="true" /> {copy.badge}
              </span>
            </div>
            <Typography variant="h3" className="text-lg font-black text-text-primary">
              {title}
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed max-w-2xl font-sans">
              {copy.description}
            </p>
          </div>
        </div>
        <Button
          asChild
          variant="primary"
          size="md"
          className="rounded-full shadow-md shrink-0 min-h-[44px] px-6 font-bold bg-sky-600 hover:bg-sky-700 text-white"
        >
          <Link href={resumeHref}>
            {copy.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
          </Link>
        </Button>
      </aside>
    );
  }

  // 3. Submitted State (Includes 4-Dot Timeline)
  if (state === 'submitted') {
    const copy = KYC_BANNER_COPY.submitted;

    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-surface-lowest dark:bg-slate-900/90 border-2 border-indigo-500/20 rounded-3xl p-6 md:p-8 shadow-[0_4px_25px_rgba(11,28,48,0.04)] space-y-6 ${className}`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-border-subtle/50 pb-6">
          <div className="flex gap-4 items-start">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 border border-indigo-200/50 shadow-xs">
              <Clock className="w-6 h-6 animate-pulse" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-300/30">
                  <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" aria-hidden="true" />
                  {copy.badge}
                </span>
              </div>
              <Typography variant="h3" className="text-xl font-black text-text-primary tracking-tight">
                {copy.title}
              </Typography>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed font-sans">
                {formattedSubmittedDate ? `${copy.submittedOnPrefix}${formattedSubmittedDate}. ` : ''}
                {copy.reviewTimeframe}
              </p>
              {videoCallScheduledAt && (
                <div className="mt-2 p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                    Video verification scheduled for {formatISTDateTime(videoCallScheduledAt)}
                  </span>
                  {videoCallLink && (
                    <a
                      href={videoCallLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-indigo-700 dark:text-indigo-300 underline hover:no-underline"
                    >
                      Join Video Call
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
          <Button
            asChild
            variant="outline"
            size="md"
            className="rounded-full shrink-0 min-h-[44px] px-6 font-bold border-indigo-300 dark:border-indigo-800 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30"
          >
            <Link href={copy.href}>
              {copy.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        {/* 4-Dot Interactive Timeline */}
        <div className="pt-2">
          <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-4">
            Verification Lifecycle Progression
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 relative">
            {KYC_TIMELINE_STEPS.map((step, idx) => {
              const isPast = idx === 0;
              const isCurrent = idx === 1; // Under review

              return (
                <div
                  key={step.id}
                  className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2 ${
                    isPast
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/10 border-emerald-500/20'
                      : isCurrent
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-500/40 ring-2 ring-indigo-500/10 shadow-xs'
                      : 'bg-surface-base dark:bg-slate-900 border-border-subtle/50 opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className="shrink-0">
                      {isPast ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : isCurrent ? (
                        <div className="w-4 h-4 rounded-full border-2 border-indigo-600 dark:border-indigo-400 border-t-transparent animate-spin" />
                      ) : (
                        <div className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-700" />
                      )}
                    </div>
                    <span
                      className={`text-xs font-black tracking-tight ${
                        isPast
                          ? 'text-emerald-900 dark:text-emerald-300'
                          : isCurrent
                          ? 'text-indigo-950 dark:text-indigo-200'
                          : 'text-text-muted'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-text-secondary leading-tight pl-6 font-medium">
                    {step.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    );
  }

  // 4. Changes Requested State
  if (state === 'changes_requested') {
    const copy = KYC_BANNER_COPY.changes_requested;

    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-700/60 rounded-3xl p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${className}`}
      >
        <div className="flex gap-4 items-start">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-300 shadow-xs">
            <AlertTriangle className="w-6 h-6 animate-pulse" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-3 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-amber-200 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200 border border-amber-400/40">
                <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {copy.badge}
              </span>
            </div>
            <Typography variant="h3" className="text-xl font-black text-amber-950 dark:text-amber-100">
              {copy.title}
            </Typography>
            <div className="p-3.5 bg-amber-100/60 dark:bg-amber-900/30 border border-amber-300/70 dark:border-amber-700/50 rounded-xl text-xs sm:text-sm text-amber-900 dark:text-amber-200 font-sans leading-relaxed">
              <span className="font-bold">Remarks from compliance reviewer:</span>{' '}
              {adminNote || copy.fallbackNote}
            </div>
          </div>
        </div>
        <Button
          asChild
          variant="primary"
          size="md"
          className="rounded-full shadow-md shrink-0 min-h-[44px] px-6 font-bold bg-amber-600 hover:bg-amber-700 text-white"
        >
          <Link href={copy.href}>
            {copy.cta} <ArrowRight className="w-4 h-4 ml-1.5 inline" aria-hidden="true" />
          </Link>
        </Button>
      </aside>
    );
  }

  // 5. Approved State (Dismissible)
  if (state === 'approved') {
    const copy = KYC_BANNER_COPY.approved;

    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-emerald-50/80 dark:bg-emerald-950/20 border-2 border-emerald-500/20 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative ${className}`}
      >
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-4 right-4 p-1.5 rounded-full text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          aria-label="Dismiss banner"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex gap-4 items-start pr-8">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 border border-emerald-300/40 shadow-xs">
            <BadgeCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-emerald-200/60 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {copy.badge}
              </span>
            </div>
            <Typography variant="h3" className="text-lg font-black text-emerald-950 dark:text-emerald-100">
              {effectiveVerifiedPayout ? copy.title : 'Store KYC Verified — Add Payout Method to Receive Earnings'}
            </Typography>
            <p className="text-xs sm:text-sm text-emerald-900/80 dark:text-emerald-300/80 leading-relaxed max-w-2xl font-sans">
              {effectiveVerifiedPayout
                ? copy.description
                : 'Your store identity is verified. Link a UPI ID or bank account to receive automated rental settlements.'}
            </p>
          </div>
        </div>

        <Button
          asChild
          variant="outline"
          size="sm"
          className="rounded-full shadow-xs shrink-0 min-h-[40px] px-5 font-bold border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/50"
        >
          <Link href={effectiveVerifiedPayout ? copy.href : '/dashboard/payouts'}>
            {effectiveVerifiedPayout ? copy.cta : 'Set up Payouts'}
          </Link>
        </Button>
      </aside>
    );
  }

  // 6. Rejected State
  if (state === 'rejected') {
    const copy = KYC_BANNER_COPY.rejected;

    return (
      <aside
        aria-label={copy.ariaLabel}
        aria-live="polite"
        className={`bg-rose-50/90 dark:bg-rose-950/30 border-2 border-rose-300 dark:border-rose-800/60 rounded-3xl p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${className}`}
      >
        <div className="flex gap-4 items-start">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 flex items-center justify-center shrink-0 border border-rose-300 shadow-xs">
            <XCircle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-3 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-rose-200 dark:bg-rose-900/70 text-rose-900 dark:text-rose-200 border border-rose-400/40">
                <XCircle className="w-3 h-3" aria-hidden="true" /> {copy.badge}
              </span>
            </div>
            <Typography variant="h3" className="text-xl font-black text-rose-950 dark:text-rose-100">
              {copy.title}
            </Typography>
            <div className="p-3.5 bg-rose-100/60 dark:bg-rose-900/30 border border-rose-300/70 dark:border-rose-700/50 rounded-xl text-xs sm:text-sm text-rose-900 dark:text-rose-200 font-sans leading-relaxed">
              <span className="font-bold">Reason:</span>{' '}
              {adminNote || copy.fallbackReason}
            </div>
          </div>
        </div>
        <Button
          asChild
          variant="primary"
          size="md"
          className="rounded-full shadow-md shrink-0 min-h-[44px] px-6 font-bold bg-rose-600 hover:bg-rose-700 text-white"
        >
          <a href={copy.href}>
            {copy.cta}
          </a>
        </Button>
      </aside>
    );
  }

  return null;
}
