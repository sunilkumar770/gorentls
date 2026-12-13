'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { AlertCircle, Clock, ArrowRight, ShieldCheck, CheckCircle2, DollarSign, Calendar } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { formatISTDateTime, formatISTDisplayDate, formatISTDisplayDateShort } from '@/utils/dateIST';

export interface PendingBookingSummary {
  id: string;
  listingId: string;
  listingTitle: string;
  listingImage?: string | null;
  renterName: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  totalAmount: number;
  advanceAmount: number;
  createdAt: string;
  hasConflict?: boolean;
}

interface OwnerActionRequiredPanelProps {
  pendingRequests: PendingBookingSummary[];
  onActionComplete?: () => void | Promise<void>;
  className?: string;
}

export function OwnerActionRequiredPanel({
  pendingRequests = [],
  onActionComplete,
  className = '',
}: OwnerActionRequiredPanelProps) {
  const router = useRouter();
  const topRequest = pendingRequests?.[0];
  const createdAt = topRequest?.createdAt || '';
  const [formattedAge, setFormattedAge] = useState(() =>
    createdAt ? formatISTDateTime(createdAt) : ''
  );

  useEffect(() => {
    if (!createdAt) {
      setFormattedAge('');
      return;
    }
    try {
      setFormattedAge(formatDistanceToNow(parseISO(createdAt), { addSuffix: true }));
    } catch {
      setFormattedAge(formatISTDateTime(createdAt));
    }
  }, [createdAt]);

  if (!pendingRequests || pendingRequests.length === 0 || !topRequest) {
    return null;
  }

  const count = pendingRequests.length;

  return (
    <div
      className={`bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-950/40 dark:via-amber-950/20 border-2 border-amber-500/40 rounded-3xl p-5 sm:p-6 shadow-md transition-all duration-300 animate-in fade-in slide-in-from-top-2 ${className}`}
      data-testid="owner-action-required-panel"
    >
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-amber-500/20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-extrabold uppercase tracking-wider bg-amber-500 text-white shadow-xs">
                Action Required
              </span>
              <Typography variant="body-xs" className="text-amber-800 dark:text-amber-300 font-bold">
                {count} {count === 1 ? 'booking request needs' : 'booking requests need'} your review
              </Typography>
            </div>
            <Typography variant="h3" className="text-lg sm:text-xl font-black text-text-primary tracking-tight mt-0.5">
              {count === 1
                ? '1 booking request needs your review'
                : `${count} booking requests need your review`}
            </Typography>
          </div>
        </div>

        <Button
          asChild
          variant="primary"
          size="sm"
          className="rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-md shrink-0 active:scale-95 duration-100 min-h-[40px] px-5"
        >
          <Link href={`/dashboard/bookings?tab=pending&bookingId=${topRequest.id}`}>
            Review Request <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </Button>
      </div>

      {/* Top Pending Request Highlight Card */}
      <div className="mt-4 pt-1 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-14 h-14 rounded-2xl bg-surface-subtle border border-border-subtle overflow-hidden relative shrink-0">
            {topRequest.listingImage ? (
              <Image
                src={topRequest.listingImage}
                alt={topRequest.listingTitle}
                fill
                sizes="56px"
                className="object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted text-xs font-bold">
                Vehicle
              </div>
            )}
          </div>
          <div className="min-w-0">
            <Typography variant="body-md" className="font-bold text-text-primary truncate block">
              {topRequest.listingTitle}
            </Typography>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary mt-0.5">
              <span className="flex items-center gap-1 font-medium text-text-primary">
                <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                {formatISTDisplayDateShort(topRequest.startDate)} &rarr; {formatISTDisplayDate(topRequest.endDate)} ({topRequest.totalDays}d)
              </span>
              <span>•</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                ₹{topRequest.totalAmount.toLocaleString('en-IN')} (₹{topRequest.advanceAmount.toLocaleString('en-IN')} in escrow)
              </span>
              <span>•</span>
              <span className="flex items-center gap-1 text-text-muted">
                <Clock className="w-3 h-3" />
                Requested {formattedAge}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 self-end sm:self-center shrink-0 w-full sm:w-auto mt-3 sm:mt-0">
          <Button
            type="button"
            onClick={async () => {
              const { toast } = await import('react-hot-toast');
              const toastId = toast.loading('Approving request...');
              try {
                const { acceptBookingAction } = await import('@/app/actions/bookings');
                const res = await acceptBookingAction(topRequest.id);
                if (res?.success) {
                  toast.success('Request approved!', { id: toastId });
                  await onActionComplete?.();
                  router.refresh();
                } else {
                  toast.error(res?.message || res?.error || 'Failed to approve', { id: toastId });
                }
              } catch (e: any) {
                toast.error(e?.message || 'Failed to approve', { id: toastId });
              }
            }}
            variant="primary"
            size="sm"
            className="rounded-full text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white min-h-[36px] px-4"
          >
            Approve
          </Button>
          <Button
            type="button"
            onClick={async () => {
              const { toast } = await import('react-hot-toast');
              const toastId = toast.loading('Rejecting request...');
              try {
                const { rejectBookingAction } = await import('@/app/actions/bookings');
                const res = await rejectBookingAction(topRequest.id);
                if (res?.success) {
                  toast.success('Request rejected!', { id: toastId });
                  await onActionComplete?.();
                  router.refresh();
                } else {
                  toast.error(res?.message || res?.error || 'Failed to reject', { id: toastId });
                }
              } catch (e: any) {
                toast.error(e?.message || 'Failed to reject', { id: toastId });
              }
            }}
            variant="outline"
            size="sm"
            className="rounded-full text-xs font-bold border-rose-500/40 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 min-h-[36px] px-4"
          >
            Reject
          </Button>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="rounded-full text-xs font-bold border-amber-500/40 text-amber-900 dark:text-amber-200 hover:bg-amber-500/10 min-h-[36px] px-4"
          >
            <Link href={`/dashboard/bookings?tab=pending&bookingId=${topRequest.id}`}>
              Details
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
