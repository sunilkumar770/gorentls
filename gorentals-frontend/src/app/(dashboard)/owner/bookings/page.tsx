'use client'

import { useState, useMemo, useCallback } from 'react'
import Image from 'next/image'
import { useAuth } from '@/hooks/useAuth'
import { EmptyState } from '@/components/ui/EmptyState'
import { Button } from '@/components/ui/Button'
import { Loader2, Check, X, Clock, Calendar, AlertCircle, Inbox, ClipboardList, Package, Car, UserCheck } from 'lucide-react'
import { toast } from 'react-hot-toast'

import { useOwnerBookings } from '@/hooks/useBookings'
import { acceptBookingAction, rejectBookingAction, handoverBookingAction } from '@/app/actions/bookings'

export default function OwnerBookingsPage() {
  const { user } = useAuth()
  const { bookings, loading: isLoading, refetch: fetchBookings } = useOwnerBookings()
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'pending' | 'upcoming' | 'past'>('pending')

  const handleAction = useCallback(async (bookingId: string, action: 'CONFIRMED' | 'CANCELLED' | 'IN_USE') => {
    setProcessingId(bookingId)
    try {
      let res;
      if (action === 'CONFIRMED') {
        res = await acceptBookingAction(bookingId);
      } else if (action === 'CANCELLED') {
        res = await rejectBookingAction(bookingId);
      } else if (action === 'IN_USE') {
        res = await handoverBookingAction(bookingId);
      }

      if (res && res.error) {
        toast.error(res.error);
        return;
      }

      toast.success(action === 'CONFIRMED' ? 'Booking accepted!' : action === 'IN_USE' ? 'Item marked as handed over!' : 'Booking declined')
      fetchBookings()
    } catch (err) {
      toast.error('Connection error')
    } finally {
      setProcessingId(null)
    }
  }, [fetchBookings])

  const today = useMemo(() => {
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return t
  }, [])

  const isExpired = useCallback((b: any) => {
    const isPend = b.status === 'PENDING' || b.status === 'PENDING_PAYMENT'
    if (!isPend) return false
    if (!b.startDate) return true
    const start = new Date(b.startDate)
    start.setHours(0, 0, 0, 0)
    return start < today
  }, [today])

  const pendingList = useMemo(() => {
    return (bookings || []).filter((b: any) => {
      const isPend = b.status === 'PENDING' || b.status === 'PENDING_PAYMENT'
      if (!isPend) return false
      return !isExpired(b)
    })
  }, [bookings, isExpired])

  const isBookingEnded = useCallback((b: any) => {
    if (!b.endDate) return false
    const end = new Date(b.endDate)
    end.setHours(23, 59, 59, 999)
    return end < today
  }, [today])

  const upcomingList = useMemo(() => {
    return (bookings || []).filter((b: any) => {
      const isConfirmedState = b.status === 'CONFIRMED' || b.status === 'IN_USE' || b.status === 'RETURNED'
      return isConfirmedState && !isBookingEnded(b)
    })
  }, [bookings, isBookingEnded])

  const pastList = useMemo(() => {
    return (bookings || []).filter((b: any) => {
      const isPastStatus = b.status === 'COMPLETED' || b.status === 'CANCELLED' || b.status === 'NO_SHOW' || b.status === 'DISPUTED'
      return isPastStatus || isExpired(b) || isBookingEnded(b)
    })
  }, [bookings, isExpired, isBookingEnded])

  const currentList = 
    activeTab === 'pending' ? pendingList :
    activeTab === 'upcoming' ? upcomingList :
    pastList

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-normal">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-text-primary tracking-tight font-display">
            Manage Requests
          </h1>
          <p className="text-text-secondary mt-1 font-medium text-sm">
            Review, approve, and track bookings for your rental listings in real time
          </p>
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="flex border-b border-border-subtle gap-6">
        <button
          type="button"
          onClick={() => setActiveTab('pending')}
          className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'pending'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
          aria-selected={activeTab === 'pending'}
          role="tab"
        >
          Active Requests
          {pendingList.length > 0 && (
            <span className="bg-brand-50 dark:bg-brand-950/40 text-brand-primary text-xs px-2.5 py-0.5 rounded-full font-bold">
              {pendingList.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('upcoming')}
          className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'upcoming'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
          aria-selected={activeTab === 'upcoming'}
          role="tab"
        >
          Ongoing & Confirmed
          {upcomingList.length > 0 && (
            <span className="bg-surface-base dark:bg-slate-800 text-text-secondary text-xs px-2.5 py-0.5 rounded-full font-bold">
              {upcomingList.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('past')}
          className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'past'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
          aria-selected={activeTab === 'past'}
          role="tab"
        >
          History & Expired
        </button>
      </div>

      {isLoading ? (
        <div className="py-24 flex flex-col items-center justify-center gap-4 text-text-muted">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-xs font-semibold uppercase tracking-widest">Syncing with backend...</p>
        </div>
      ) : currentList.length === 0 ? (
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle p-16">
          <EmptyState
            icon={
              activeTab === 'pending' ? <Inbox className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
              activeTab === 'upcoming' ? <Calendar className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
              <ClipboardList className="w-12 h-12 text-text-muted opacity-40 mx-auto" />
            }
            title={
              activeTab === 'pending' ? 'No active requests' :
              activeTab === 'upcoming' ? 'No ongoing bookings' :
              'No past bookings'
            }
            description={
              activeTab === 'pending' ? 'When renters book your items, active requests will show up here.' :
              activeTab === 'upcoming' ? 'Confirmed and active rentals will be listed here.' :
              'Your completed, cancelled, and expired booking requests will appear in your history.'
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {currentList.map((booking: any) => {
            const expired = isExpired(booking)
            return (
              <div 
                key={booking.id}
                className={`group relative bg-surface-lowest dark:bg-surface-subtle rounded-3xl border transition-all p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-6 ${
                  booking.status === 'PENDING' && !expired
                    ? 'border-brand-primary shadow-lg shadow-brand-500/5 bg-brand-selected/5' 
                    : 'border-border-subtle'
                }`}
              >
                {/* Item Info */}
                <div className="flex items-center gap-5 flex-1 min-w-0">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-surface-base overflow-hidden shrink-0 border border-border-subtle relative">
                    {booking.listing?.images?.[0] ? (
                      <Image 
                        src={booking.listing.images[0]} 
                        alt={booking.listing?.title || 'Listing'} 
                        fill 
                        sizes="80px"
                        className="object-cover" 
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-text-muted">
                        <Package className="w-8 h-8 opacity-30" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full uppercase tracking-tighter border ${
                        expired ? 'bg-status-danger-bg text-status-danger-text border-status-error-border/50' :
                        booking.status === 'PENDING' ? 'bg-status-warning-bg text-status-warning-text border-status-warning-border/50' :
                        booking.status === 'CONFIRMED' ? 'bg-status-info-bg text-status-info-text border-status-info-border/50' :
                        booking.status === 'IN_USE' ? 'bg-status-success-bg text-status-success-text border-status-success-border/50' :
                        'bg-status-neutral-bg text-status-neutral-text border-status-neutral-border/50'
                      }`}>
                        {expired ? 'EXPIRED' : booking.status}
                      </span>
                      {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center gap-1">
                          <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span>With Driver</span>
                        </span>
                      )}
                      {(booking.rentalMode === 'SELF_DRIVE' || booking.rental_mode === 'SELF_DRIVE') && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 flex items-center gap-1">
                          <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Self Drive</span>
                        </span>
                      )}
                      <span className="text-xs font-bold text-text-muted uppercase tracking-widest">
                        ID: {booking.id.slice(0, 8)}
                      </span>
                    </div>
                    <h3 className="font-bold text-text-primary truncate text-lg">
                      {booking.listing?.title || 'Unknown Item'}
                    </h3>
                    <p className="text-xs font-medium text-text-secondary mt-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-text-muted" />
                      {new Date(booking.startDate).toLocaleDateString()} – {new Date(booking.endDate).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                {/* Renter & Price */}
                <div className="grid grid-cols-2 sm:flex sm:flex-col justify-between sm:justify-center items-start gap-4 px-0 sm:px-6 sm:border-x border-border-subtle shrink-0 min-w-[140px]">
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-widest mb-0.5">Renter</p>
                    <p className="text-sm font-bold text-text-primary truncate max-w-[120px]">
                      {booking.renter?.fullName || 'Customer'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-widest mb-0.5">Earnings</p>
                    <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{booking.totalAmount?.toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  {booking.status === 'PENDING' && !expired ? (
                    <>
                      <Button
                        onClick={() => handleAction(booking.id, 'CONFIRMED')}
                        loading={processingId === booking.id}
                        variant="success"
                        size="sm"
                        leftIcon={<Check className="w-3.5 h-3.5" />}
                        className="flex-1 sm:flex-none shadow-md shadow-emerald-500/10 min-h-[44px]"
                      >
                        Approve
                      </Button>
                      <Button
                        onClick={() => handleAction(booking.id, 'CANCELLED')}
                        disabled={processingId === booking.id}
                        variant="outline"
                        size="sm"
                        className="flex-1 sm:flex-none min-h-[44px]"
                      >
                        Decline
                      </Button>
                    </>
                  ) : booking.status === 'CONFIRMED' ? (
                    <Button
                      onClick={() => handleAction(booking.id, 'IN_USE')}
                      loading={processingId === booking.id}
                      variant="primary"
                      size="sm"
                      className="w-full sm:w-auto shadow-md shadow-brand-500/10 min-h-[44px]"
                    >
                      Mark Handed Over
                    </Button>
                  ) : expired ? (
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 px-4 py-2.5 rounded-2xl border border-rose-100 dark:border-rose-900/30">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      Date Passed
                    </div>
                  ) : (
                    <span className="w-full sm:w-auto flex items-center justify-center gap-2 text-text-muted text-xs font-bold px-6 py-3 rounded-2xl border border-border-subtle cursor-default">
                      {booking.status === 'CANCELLED' ? <X className="w-3.5 h-3.5" /> : <Calendar className="w-3.5 h-3.5" />}
                      {booking.status === 'CANCELLED' ? 'Cancelled' : booking.status === 'COMPLETED' ? 'Completed' : booking.status === 'IN_USE' ? 'In Use' : booking.status === 'RETURNED' ? 'Returned' : 'View Details'}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
