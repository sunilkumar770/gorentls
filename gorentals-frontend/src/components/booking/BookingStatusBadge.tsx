'use client';

import type { BookingStatus } from '@/types';

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  PENDING:              { label: 'Pending',       color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
  PENDING_PAYMENT:      { label: 'Pending Payment', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
  PENDING_OWNER_REVIEW: { label: 'Under Review',  color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
  ACCEPTED:             { label: 'Accepted',      color: 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300' },
  CONFIRMED:            { label: 'Confirmed',     color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' },
  IN_PROGRESS:          { label: 'In Progress',   color: 'bg-purple-100 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300' },
  IN_USE:               { label: 'In Use',        color: 'bg-purple-100 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300' },
  COMPLETED:            { label: 'Completed',     color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' },
  RETURNED:             { label: 'Returned',      color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  CANCELLED:            { label: 'Cancelled',     color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  EXPIRED:              { label: 'Expired',       color: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
  REFUNDED:             { label: 'Refunded',      color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300' },
  DISPUTED:             { label: 'Disputed',      color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300' },
  REJECTED:             { label: 'Rejected',      color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300' },
};

interface BookingStatusBadgeProps {
  status: BookingStatus | string;
  className?: string;
}

export function BookingStatusBadge({ status, className = '' }: BookingStatusBadgeProps) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold
                  ${cfg.color} ${className}`}
    >
      {cfg.label}
    </span>
  );
}
