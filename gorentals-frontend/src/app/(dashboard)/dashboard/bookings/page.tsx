'use client'

import { useState, useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { EmptyState } from '../../components/EmptyState'
import { BookingCard } from '../../components/BookingCard'
import { Loader2, Calendar, Filter } from 'lucide-react'

import { useRouter } from 'next/navigation'

import { useRenterBookings } from '@/hooks/useBookings'

export default function RenterBookingsPage() {
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [filter, setFilter] = useState('ALL') // ALL, UPCOMING, COMPLETED, CANCELLED
  const { bookings, loading: bookingsLoading, refetch } = useRenterBookings(user?.id)

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/dashboard/bookings')
    }
  }, [authLoading, user, router])

  // Client-side deduplication to prevent showing concurrent sandbox creations
  const seenBookings = new Set()
  const uniqueBookings = (bookings || []).filter((b: any) => {
    const key = `${b.listing?.id || b.listing_id}-${b.startDate || b.start_date}-${b.endDate || b.end_date}-${b.status}`
    if (seenBookings.has(key)) return false
    seenBookings.add(key)
    return true
  })

  const filteredBookings = uniqueBookings.filter((b: any) => {
    const isPast = b.endDate ? new Date(b.endDate + 'T23:59:59') < new Date() : false;
    if (filter === 'ALL') return b.status !== 'EXPIRED';
    if (filter === 'UPCOMING') return ['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && !isPast;
    if (filter === 'PENDING') return ['PENDING', 'PENDING_PAYMENT'].includes(b.status) && !isPast;
    if (filter === 'COMPLETED') return b.status === 'COMPLETED' || (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && isPast);
    if (filter === 'EXPIRED') return b.status === 'EXPIRED' || (['PENDING', 'PENDING_PAYMENT'].includes(b.status) && isPast);
    if (filter === 'CANCELLED') return ['CANCELLED', 'REJECTED'].includes(b.status);
    return true;
  })

  if (authLoading || (bookingsLoading && user)) {
    return (
      <div className="max-w-4xl mx-auto space-y-8 animate-pulse">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="h-8 bg-surface-subtle rounded-xl w-48" />
            <div className="h-4 bg-surface-subtle rounded-xl w-64" />
          </div>
          <div className="h-10 bg-surface-subtle rounded-2xl w-64" />
        </div>
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-36 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50" />
          ))}
        </div>
      </div>
    )
  }

  if (!user) return null

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-bold text-text-primary tracking-tight font-display">
            Your Bookings
          </h1>
          <p className="text-text-secondary mt-1 font-medium">
            Manage your rental requests and history
          </p>
        </div>

        <div className="relative max-w-full overflow-hidden">
          <div className="flex items-center gap-2 bg-surface-base p-1.5 rounded-2xl border border-border-subtle shadow-sm overflow-x-auto scrollbar-hide flex-nowrap">
            {[
              { key: 'ALL', label: 'All' },
              { key: 'UPCOMING', label: 'Upcoming' },
              { key: 'PENDING', label: 'Awaiting Approval' },
              { key: 'COMPLETED', label: 'Completed' },
              { key: 'EXPIRED', label: 'Expired' },
              { key: 'CANCELLED', label: 'Cancelled' }
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setFilter(tab.key)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all uppercase tracking-wider whitespace-nowrap min-h-[40px] ${
                  filter === tab.key
                    ? 'bg-brand-primary text-white shadow-lg shadow-brand-500/20'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-background to-transparent pointer-events-none z-10" />
        </div>
      </div>

      {filteredBookings.length === 0 ? (
        <div className="bg-surface-base rounded-3xl border border-dashed border-border-subtle p-12">
          <EmptyState
            icon={<Calendar className="w-12 h-12 text-text-muted opacity-40 mx-auto" />}
            title="No bookings found"
            description={filter === 'ALL' ? "You haven't booked anything yet." : `No ${filter.toLowerCase()} bookings found.`}
            cta={filter === 'ALL' ? { label: 'Explore Gear', href: '/search' } : undefined}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((booking: any) => (
            <BookingCard key={booking.id} booking={booking} />
          ))}
        </div>
      )}
    </div>
  )
}
