'use client'
import Link from 'next/link'

const STATUS_STYLES: Record<string, string> = {
  ACTIVE:    'bg-status-success-bg text-status-success-text',
  IN_USE:    'bg-status-success-bg text-status-success-text',
  UPCOMING:  'bg-status-info-bg text-status-info-text',
  CONFIRMED: 'bg-status-info-bg text-status-info-text',
  COMPLETED: 'bg-status-muted-bg text-status-muted-text',
  CANCELLED: 'bg-status-danger-bg text-status-danger-text',
  PENDING:   'bg-status-warn-bg text-status-warn-text',
}

export function BookingCard({ booking }: { booking: any }) {
  const startDate = new Date(booking.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const endDate = new Date(booking.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <Link
      href={`/dashboard/bookings/${booking.id}`}
      className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle bg-surface-base hover:border-brand-subtle hover:shadow-sm transition-all group"
    >
      {/* Item image */}
      <div className="w-14 h-14 rounded-xl bg-surface-subtle overflow-hidden shrink-0">
        {booking.listing?.images?.[0] ? (
          <img src={booking.listing.images[0]} alt={booking.listing.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-text-muted text-xl">📦</div>
        )}
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-black dark:text-text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
          {booking.listing?.title ?? 'Rental'}
        </p>
        <p className="text-xs text-black dark:text-text-secondary mt-0.5">
          {startDate} – {endDate}
        </p>
      </div>

      {/* Status + price */}
      <div className="text-right shrink-0">
        <span className={`inline-block text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${STATUS_STYLES[booking.status] ?? 'bg-status-muted-bg text-status-muted-text'}`}>
          {booking.status}
        </span>
        <p className="text-xs font-semibold text-black dark:text-text-primary mt-1">
          ₹{booking.totalAmount?.toLocaleString('en-IN') ?? '—'}
        </p>
      </div>
    </Link>
  )
}
