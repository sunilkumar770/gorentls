'use client'
import Link from 'next/link'
import Image from 'next/image'
import { Package, Flame, Car, UserCheck } from 'lucide-react'
import { Booking } from '@/types'

export interface BookingCardData {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  totalAmount?: number | null;
  listing?: {
    id?: string;
    title?: string;
    images?: string[] | null;
    listing_images?: Array<{ id?: string; image_url: string; is_primary?: boolean }> | null;
    type?: string;
    rental_mode?: string;
    [key: string]: any;
  } | null;
  renterVerified?: boolean;
  bookingStatus?: string;
  [key: string]: any;
}

const STATUS_STYLES: Record<string, string> = {
  ACTIVE:    'bg-status-success-bg text-status-success-text',
  IN_USE:    'bg-status-success-bg text-status-success-text',
  UPCOMING:  'bg-status-info-bg text-status-info-text',
  CONFIRMED: 'bg-status-info-bg text-status-info-text',
  COMPLETED: 'bg-status-success-bg text-status-success-text',
  CANCELLED: 'bg-status-danger-bg text-status-danger-text',
  REJECTED:  'bg-status-danger-bg text-status-danger-text',
  PENDING:   'bg-status-warning-bg text-status-warning-text',
  PENDING_PAYMENT: 'bg-status-warning-bg text-status-warning-text',
  EXPIRED:   'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800/40 dark:text-slate-400 dark:border-slate-700/50',
}

export function BookingCard({ booking }: { booking: BookingCardData }) {
  const startDate = new Date(booking.startDate).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  })
  const endDate = new Date(booking.endDate).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })

  const istFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
  const todayStr = istFormatter.format(new Date())

  let computedStatus = booking.status
  if (booking.endDate && booking.status !== 'CANCELLED' && booking.status !== 'COMPLETED' && booking.status !== 'EXPIRED') {
    const endStr = istFormatter.format(new Date(booking.endDate))
    if (endStr < todayStr) {
      computedStatus = 'EXPIRED'
    }
  }

  let startsToday = false;
  try {
    const startStr = istFormatter.format(new Date(booking.startDate));
    startsToday = (computedStatus === 'CONFIRMED' || computedStatus === 'IN_USE') && startStr === todayStr;
  } catch (e) {
    // ignore
  }

  const displayStatus = computedStatus === 'PENDING' ? 'Awaiting Approval' : (computedStatus === 'PENDING_PAYMENT' ? 'Payment Pending' : computedStatus);

  return (
    <Link
      href={`/dashboard/bookings/${booking.id}`}
      className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle bg-surface-base hover:border-brand-subtle hover:shadow-sm transition-all group"
    >
      {/* Item image */}
      <div className="w-16 h-16 rounded-xl overflow-hidden flex-shrink-0 bg-slate-100 relative">
        {(() => {
          const imageUrl = booking.listing?.listing_images?.[0]?.image_url || booking.listing?.images?.[0];
          if (imageUrl) {
            return (
              <Image 
                src={imageUrl} 
                alt={booking.listing?.title || 'Vehicle Image'} 
                fill
                sizes="64px"
                className="object-cover"
              />
            );
          }
          return (
            <div className="w-full h-full flex items-center justify-center text-text-muted">
              <Package className="w-6 h-6 opacity-40" />
            </div>
          );
        })()}
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-black dark:text-text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
          {booking.listing?.title ?? 'Rental'}
        </p>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <p className="text-xs text-black dark:text-text-secondary">
            {startDate} – {endDate}
          </p>
          {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
              <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
              <span>With Driver</span>
            </span>
          )}
          {(booking.rentalMode === 'SELF_DRIVE' || booking.rental_mode === 'SELF_DRIVE') && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
              <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Self Drive</span>
            </span>
          )}
        </div>
        {computedStatus === 'EXPIRED' && (
          <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold mt-1">
            Owner didn&apos;t confirm in time — no charge was made.
          </p>
        )}
      </div>

      {/* Status + price */}
      <div className="text-right shrink-0">
        <div className="flex flex-col items-end gap-1">
          {startsToday && (
            <span className="inline-flex items-center gap-1 text-xs font-black px-2 py-0.5 rounded bg-orange-600 text-white uppercase tracking-wider animate-pulse mb-1">
              <Flame className="w-3 h-3 inline" /> Starts Today!
            </span>
          )}
          <span className={`inline-block text-xs font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${STATUS_STYLES[computedStatus] ?? 'bg-status-muted-bg text-status-muted-text'}`}>
            {displayStatus}
          </span>
        </div>
        <p className="text-xs font-semibold text-black dark:text-text-primary mt-1 whitespace-nowrap">
          ₹{'\u00A0'}{(booking.totalAmount || 0).toLocaleString('en-IN')}
        </p>
      </div>
    </Link>
  )
}
