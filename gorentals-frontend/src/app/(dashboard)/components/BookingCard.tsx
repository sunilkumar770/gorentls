'use client'
import Link from 'next/link'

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

export function BookingCard({ booking }: { booking: any }) {
  const startDate = new Date(booking.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const endDate = new Date(booking.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  let computedStatus = booking.status
  if (booking.endDate && booking.status !== 'CANCELLED' && booking.status !== 'COMPLETED' && booking.status !== 'EXPIRED') {
    const end = new Date(booking.endDate)
    end.setHours(0, 0, 0, 0)
    if (end < today) {
      computedStatus = 'EXPIRED'
    }
  }

  let startsToday = false;
  try {
    const startD = new Date(booking.startDate);
    const todayStr = today.toISOString().split('T')[0];
    const startStr = startD.toISOString().split('T')[0];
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
              <img 
                src={imageUrl} 
                alt={booking.listing?.title || 'Gear Image'} 
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                  const parent = (e.target as HTMLImageElement).parentElement;
                  if (parent) {
                    const fallback = document.createElement('div');
                    fallback.className = 'w-full h-full flex items-center justify-center text-text-muted text-xl';
                    fallback.innerText = '📦';
                    parent.appendChild(fallback);
                  }
                }}
              />
            );
          }
          return (
            <div className="w-full h-full flex items-center justify-center text-text-muted text-xl">📦</div>
          );
        })()}
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-black dark:text-text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
          {booking.listing?.title ?? 'Rental'}
        </p>
        <p className="text-xs text-black dark:text-text-secondary mt-0.5">
          {startDate} – {endDate}
        </p>
        {computedStatus === 'EXPIRED' && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-1">
            Owner didn&apos;t confirm in time — no charge was made.
          </p>
        )}
      </div>

      {/* Status + price */}
      <div className="text-right shrink-0">
        <div className="flex flex-col items-end gap-1">
          {startsToday && (
            <span className="inline-block text-[8px] font-black px-1.5 py-0.5 rounded bg-orange-600 text-white uppercase tracking-wider animate-pulse mb-1">
              Starts Today! 🔥
            </span>
          )}
          <span className={`inline-block text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${STATUS_STYLES[computedStatus] ?? 'bg-status-muted-bg text-status-muted-text'}`}>
            {displayStatus}
          </span>
        </div>
        <p className="text-xs font-semibold text-black dark:text-text-primary mt-1">
          ₹{booking.totalAmount?.toLocaleString('en-IN') ?? '—'}
        </p>
      </div>
    </Link>
  )
}
