'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { 
  ArrowLeft, 
  Calendar, 
  MapPin, 
  User, 
  Package, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  MessageSquare,
  FileText,
  Download,
  Car,
  UserCheck
} from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Typography } from '@/components/ui/Typography'
import { Card } from '@/components/ui/Card'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { toast } from 'react-hot-toast'
import { formatISTDisplayDate } from '@/utils/dateIST'
import { 
  getBooking, 
  cancelBooking, 
  acceptBooking, 
  rejectBooking, 
  triggerReceiptDownload,
} from '@/services/bookings'
import { getOrCreateConversation } from '@/services/messages'
import { supabase } from '@/lib/supabase'
import ReviewSubmissionModal from '@/components/booking/ReviewSubmissionModal'

const STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Payment Pending',
  PENDING: 'Awaiting Approval',
  CONFIRMED: 'Confirmed',
  IN_USE: 'Currently Renting',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
  RETURNED: 'Returned',
  EXPIRED: 'Expired',
}

const STATUS_COLORS: Record<string, string> = {
  PENDING_PAYMENT: 'bg-status-warning-bg text-status-warning-text border border-status-warning-border/50',
  PENDING: 'bg-status-info-bg text-status-info-text border border-status-info-border/50',
  CONFIRMED: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/30 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-800/30',
  IN_USE: 'bg-status-success-bg text-status-success-text border border-status-success-border/50',
  COMPLETED: 'bg-status-neutral-bg text-status-neutral-text border border-status-neutral-border/50',
  CANCELLED: 'bg-status-danger-bg text-status-danger-text border border-status-error-border/50',
  REJECTED: 'bg-status-danger-bg text-status-danger-text border border-status-error-border/50',
  RETURNED: 'bg-status-success-bg text-status-success-text border border-status-success-border/50',
  EXPIRED: 'bg-status-muted-bg text-status-muted-text border border-border-subtle/50',
}

export default function BookingDetailPage() {
  const params = useParams()
  const id = params.id as string
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [booking, setBooking] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isActionLoading, setIsActionLoading] = useState(false)
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false)
  const [hasReviewed, setHasReviewed] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)

  useEffect(() => {
    if (!authLoading && !user) {
      router.push(`/login?from=/dashboard/bookings/${id}`)
    }
  }, [authLoading, user, id, router])

  const fetchBooking = async () => {
    try {
      setIsLoading(true)
      const data = await getBooking(id)
      setBooking(data)
      
      if (data && user) {
        const { data: rev, error: revErr } = await supabase
          .from('reviews')
          .select('id')
          .eq('booking_id', data.id)
          .eq('reviewer_id', user.id)
          .maybeSingle()
        
        if (!revErr && rev) {
          setHasReviewed(true)
        }
      }
    } catch (err: any) {
      console.error(err)
      toast.error(err.response?.data?.message || 'Failed to load booking details')
      if (err.response?.status === 404) {
        router.push('/dashboard/bookings')
      }
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (user && id) fetchBooking()
  }, [user, id])

  const handleAction = async (actionFn: (id: string) => Promise<any>, successMsg: string) => {
    try {
      setIsActionLoading(true)
      await actionFn(id)
      toast.success(successMsg)
      setConfirmCancelOpen(false)
      await fetchBooking()
    } catch (err: any) {
      toast.error(err.response?.data?.message || err?.message || 'Action failed')
    } finally {
      setIsActionLoading(false)
    }
  }

  const handleDownloadReceipt = async () => {
    try {
      toast.loading('Preparing your receipt...', { id: 'receipt' })
      await triggerReceiptDownload(id)
      toast.success('Receipt downloaded successfully!', { id: 'receipt' })
    } catch (err) {
      toast.error('Failed to download receipt', { id: 'receipt' })
    }
  }

  const handleChat = async () => {
    if (!booking || !user) return
    try {
      setIsActionLoading(true)
      const isRenter = user.id === booking.renter.id
      const isOwner = user.id === booking.owner.id

      if (isRenter || isOwner) {
        const newConv = await getOrCreateConversation(
          booking.listing.id,
          isOwner ? booking.renter.id : undefined
        )
        router.push(`/dashboard/messages/${newConv.id}`)
      } else {
        toast.error('You are not authorized to chat for this booking.')
      }
    } catch (err) {
      console.error('[Chat] Error:', err)
      toast.error('Failed to open chat')
    } finally {
      setIsActionLoading(false)
    }
  }

  if (authLoading || isLoading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-4">
        <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
        <p className="text-sm font-medium text-slate-500">Loading booking details...</p>
      </div>
    )
  }

  if (!booking) return null

  const startDate = new Date(booking.startDate)
  const endDate = new Date(booking.endDate)
  const days = booking.totalDays || Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
  
  const isOwner = user?.id === booking.owner?.id
  const isRenter = user?.id === booking.renter?.id

  return (
    <div className="max-w-4xl mx-auto pb-12 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Navigation */}
      <button 
        onClick={() => router.back()}
        className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-indigo-600 transition-colors mb-8 group"
      >
        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
        Back to Bookings
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column: Details */}
        <div className="lg:col-span-2 space-y-6">
          <Card padding="none" className="overflow-hidden border border-border-subtle shadow-md bg-surface-lowest rounded-3xl">
            {/* Hero Image / Header */}
            <div className="relative h-64 bg-slate-100 dark:bg-slate-800">
              {(() => {
                const imageUrl = booking.listing?.listing_images?.[0]?.image_url || booking.listing?.images?.[0];
                if (imageUrl) {
                  return (
                    <img 
                      src={imageUrl} 
                      alt={booking.listing?.title || 'Booked vehicle image'} 
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                        const parent = (e.target as HTMLImageElement).parentElement;
                        if (parent) {
                          const fallback = document.createElement('div');
                          fallback.className = 'w-full h-full flex items-center justify-center text-6xl opacity-20';
                          fallback.innerText = '📦';
                          parent.appendChild(fallback);
                        }
                      }}
                    />
                  );
                }
                return (
                  <div className="w-full h-full flex items-center justify-center text-6xl opacity-20">📦</div>
                );
              })()}
              <div className="absolute bottom-4 left-4 right-4 z-10">
                <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur rounded-2xl px-5 py-3 flex justify-between items-center shadow-md">
                  <div>
                    <p className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">PICKUP</p>
                    <p className="text-sm font-extrabold text-slate-800 dark:text-white mt-0.5">
                      {startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="text-slate-400 font-bold">→</div>
                  <div>
                    <p className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">RETURN</p>
                    <p className="text-sm font-extrabold text-slate-800 dark:text-white mt-0.5">
                      {endDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                </div>
              </div>
              <div className="absolute top-4 right-4">
                <Badge className={`${STATUS_COLORS[booking.status]} border-none px-4 py-1.5 text-xs font-bold uppercase tracking-widest`}>
                  {STATUS_LABELS[booking.status] ?? booking.status}
                </Badge>
              </div>
            </div>

            <div className="p-8 space-y-8">
              <div>
                <Typography variant="h2" className="text-3xl font-bold tracking-tight">
                  {booking.listing?.title ?? 'Vehicle Rental'}
                </Typography>
                <div className="flex items-center gap-2 mt-2 text-slate-500 dark:text-slate-400 font-medium flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" />
                    <span>{booking.listing?.city || booking.listing?.state || 'Location unavailable'}</span>
                  </div>
                  {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                      <span>With Driver</span>
                    </span>
                  )}
                  {(booking.rentalMode === 'SELF_DRIVE' || booking.rental_mode === 'SELF_DRIVE') && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 flex items-center gap-1">
                      <Car className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>Self Drive</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="py-2 border-b border-slate-100 dark:border-slate-800" />

              <div>
                <Typography variant="h4" className="mb-4">Rental Information</Typography>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-surface-lowest dark:bg-slate-800 flex items-center justify-center border border-border-subtle shadow-sm">
                        <Clock className="w-5 h-5 text-indigo-500" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Duration</p>
                        <p className="font-bold text-slate-900 dark:text-white">{days} Days</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Price</p>
                      <p className="text-xl font-black text-indigo-600 dark:text-indigo-400">₹{booking.totalAmount?.toLocaleString('en-IN')}</p>
                    </div>
                  </div>

                  {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (booking.listing?.driver_notes || booking.listing?.driverNotes) && (
                    <div className="p-4 bg-purple-50 dark:bg-purple-950/30 rounded-2xl border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200 flex items-start gap-2">
                      <UserCheck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Driver Guidelines:</span>{' '}
                        <span>{booking.listing?.driver_notes || booking.listing?.driverNotes}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* Role-based Information Card */}
          <Card className="p-6 bg-surface-lowest border border-border-subtle rounded-3xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Avatar 
                  src={isOwner ? booking.renter?.avatarUrl : booking.owner?.avatarUrl} 
                  name={isOwner ? (booking.renter?.fullName ?? 'Renter') : (booking.owner?.fullName ?? 'Owner')} 
                  size="lg" 
                  className="rounded-2xl"
                />
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-0.5">
                    {isOwner ? 'Rented by' : 'Lent by'}
                  </p>
                  <Typography variant="h4">
                    {isOwner ? (booking.renter?.fullName ?? 'Verified Renter') : (booking.owner?.fullName ?? 'Verified Owner')}
                  </Typography>
                </div>
              </div>
              <Button 
                variant="secondary" 
                className="rounded-xl gap-2"
                onClick={handleChat}
                disabled={isActionLoading}
              >
                <MessageSquare className="w-4 h-4" />
                Chat
              </Button>
            </div>
          </Card>
        </div>

        {/* Right Column: Sidebar Actions */}
        <div className="space-y-6">
          <Card className="p-6 bg-indigo-600 text-white border-none rounded-3xl shadow-xl shadow-indigo-200/50 dark:shadow-none overflow-hidden relative">
            <div className="relative z-10 space-y-4">
              <h3 className="text-xl font-bold">Manage Booking</h3>
              <p className="text-indigo-100 text-sm font-medium leading-relaxed">
                {isOwner 
                  ? (booking.status === 'CONFIRMED' ? "You have confirmed this booking. Prepare the vehicle for pickup/handover." : "Respond to this rental request to confirm the availability of your vehicle.")
                  : ({
                      PENDING_PAYMENT:    "Complete your payment to confirm this booking.",
                      PENDING:            "Waiting for the owner to accept your request. You can cancel for free.",
                      AWAITING_APPROVAL:  "Waiting for the owner to accept your request. You can cancel for free.",
                      CONFIRMED:          "Your booking is confirmed! You can cancel up to 24 hours before pickup.",
                      CANCELLED:          "This booking has been cancelled.",
                      COMPLETED:          "This rental has been completed. Leave a review for the owner!",
                      EXPIRED:            "This booking has expired. You can rebook the vehicle.",
                      REJECTED:           "This booking request was rejected by the owner.",
                    }[booking.status as string] ?? "Manage your booking below.")}
              </p>
              
              <div className="pt-4 space-y-3">
                {/* Renter Actions */}
                {isRenter && (booking.status === 'PENDING' || booking.status === 'AWAITING_APPROVAL' || booking.status === 'PENDING_OWNER_REVIEW') && (
                  <Button 
                    variant="secondary" 
                    onClick={() => handleAction(cancelBooking, 'Booking cancelled successfully')}
                    disabled={isActionLoading}
                    className="w-full bg-white text-indigo-600 hover:bg-indigo-50 border-none h-12 rounded-2xl font-bold"
                  >
                    Cancel Request
                  </Button>
                )}
                {isRenter && booking.status === 'PENDING_PAYMENT' && (
                  <Button 
                    variant="primary" 
                    onClick={() => router.push(`/checkout/${id}`)}
                    className="w-full bg-emerald-500 hover:bg-emerald-600 text-white border-none h-12 rounded-2xl font-bold shadow-lg shadow-emerald-900/20"
                  >
                    Pay Now
                  </Button>
                )}

                {/* Owner Actions */}
                {isOwner && (booking.status === 'PENDING' || booking.status === 'AWAITING_APPROVAL' || booking.status === 'PENDING_OWNER_REVIEW') && (
                  <div className="space-y-3">
                    <Button 
                      variant="primary" 
                      onClick={() => handleAction(acceptBooking, 'Booking accepted!')}
                      disabled={isActionLoading}
                      className="w-full bg-white text-indigo-600 hover:bg-indigo-50 border-none h-12 rounded-2xl font-bold"
                    >
                      Accept Booking
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => handleAction(rejectBooking, 'Booking rejected')}
                      disabled={isActionLoading}
                      className="w-full border-white/20 text-white hover:bg-white/10 h-12 rounded-2xl font-bold"
                    >
                      Reject
                    </Button>
                  </div>
                )}

                {/* Shared Actions */}
                {booking.status === 'CONFIRMED' && (
                  <div className="space-y-3">
                    <div className="p-4 bg-white/10 rounded-2xl border border-white/20">
                      <p className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4" /> Confirmed
                      </p>
                      <p className="text-[11px] mt-1 text-indigo-100 font-medium leading-relaxed">
                        {isRenter 
                          ? `The owner has confirmed your request. Prepare for pickup on ${formatISTDisplayDate(startDate)}.`
                          : `You have confirmed this booking. Prepare the vehicle for pickup on ${formatISTDisplayDate(startDate)}.`}
                      </p>
                    </div>
                    {isRenter && (
                      <>
                        {!confirmCancelOpen ? (
                          <Button
                            variant="secondary"
                            onClick={() => setConfirmCancelOpen(true)}
                            disabled={isActionLoading}
                            className="w-full bg-white text-rose-600 hover:bg-rose-50 border-none h-11 rounded-2xl font-bold"
                          >
                            Cancel Booking
                          </Button>
                        ) : (
                          <div className="p-3 bg-white/15 rounded-2xl border border-white/25 space-y-2">
                            <p className="text-[11px] text-white font-semibold">
                              Cancel this confirmed booking? Refund follows platform cancellation policy.
                            </p>
                            <div className="flex gap-2">
                              <Button
                                variant="secondary"
                                onClick={() => handleAction(cancelBooking, 'Booking cancelled successfully')}
                                disabled={isActionLoading}
                                className="flex-1 bg-rose-500 hover:bg-rose-600 text-white border-none h-10 rounded-xl font-bold text-xs"
                              >
                                Confirm Cancel
                              </Button>
                              <Button
                                variant="outline"
                                onClick={() => setConfirmCancelOpen(false)}
                                disabled={isActionLoading}
                                className="flex-1 border-white/30 text-white hover:bg-white/10 h-10 rounded-xl font-bold text-xs"
                              >
                                Keep
                              </Button>
                            </div>
                          </div>
                        )}
                        <Button 
                          variant="outline" 
                          onClick={() => router.push(`/my-rentals/${id}/dispute`)}
                          className="w-full border-white/20 text-white hover:bg-white/10 h-11 rounded-2xl font-bold"
                        >
                          <AlertCircle className="w-4 h-4 mr-2" /> Report Issue / Dispute
                        </Button>
                      </>
                    )}
                  </div>
                )}

                {/* RNT-05: In-Use rental actions */}
                {booking.status === 'IN_USE' && isRenter && (
                  <div className="space-y-3">
                    <Button 
                      variant="primary" 
                      onClick={() => router.push(`/my-rentals/${id}/return`)}
                      className="w-full bg-emerald-500 hover:bg-emerald-600 text-white border-none h-12 rounded-2xl font-bold shadow-lg shadow-emerald-900/20"
                    >
                      Initiate Return
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => router.push(`/my-rentals/${id}/dispute`)}
                      className="w-full border-white/20 text-white hover:bg-white/10 h-12 rounded-2xl font-bold"
                    >
                      <AlertCircle className="w-4 h-4 mr-2" /> Report Issue / Dispute
                    </Button>
                  </div>
                )}
                {booking.status === 'IN_USE' && isOwner && (
                  <div className="p-4 bg-white/10 rounded-2xl border border-white/20">
                    <p className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                      <Package className="w-4 h-4" /> Currently Renting
                    </p>
                    <p className="text-[11px] mt-1 text-indigo-100 font-medium leading-relaxed">
                      The renter currently has your vehicle. You will be notified when they initiate the return.
                    </p>
                  </div>
                )}

                {booking.status === 'COMPLETED' && (
                  <div className="space-y-3 w-full">
                    <Button 
                      variant="secondary" 
                      onClick={handleDownloadReceipt}
                      className="w-full bg-white text-indigo-600 hover:bg-indigo-50 border-none h-12 rounded-2xl font-bold flex items-center justify-center gap-2"
                    >
                      <Download className="w-4 h-4" />
                      Download Receipt
                    </Button>
                    {isRenter && (!hasReviewed ? (
                      <Button
                        variant="primary"
                        onClick={() => setIsReviewModalOpen(true)}
                        className="w-full bg-emerald-500 hover:bg-emerald-600 text-white border-none h-12 rounded-2xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/10"
                      >
                        ★ Leave a Review
                      </Button>
                    ) : (
                      <div className="p-3 bg-white/10 rounded-2xl border border-white/20 text-center text-[10px] font-extrabold text-indigo-100 uppercase tracking-widest">
                        ✓ Review Submitted
                      </div>
                    ))}
                  </div>
                )}

                {/* Info for Terminal States */}
                {(booking.status === 'CANCELLED' || booking.status === 'REJECTED') && (
                  <div className="p-4 bg-white/10 rounded-2xl border border-white/20">
                    <p className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                      <XCircle className="w-4 h-4" /> {STATUS_LABELS[booking.status]}
                    </p>
                    <p className="text-[11px] mt-1 text-indigo-100 font-medium">
                      This booking has been {booking.status.toLowerCase()}.
                    </p>
                  </div>
                )}
              </div>
            </div>
            
            {/* Decor */}
            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl" />
          </Card>

          <Card className="p-6 bg-surface-lowest border border-border-subtle rounded-3xl space-y-4">
            <Typography variant="h4">Need Help?</Typography>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
              If you encounter any issues with this rental, please contact our support team or refer to our safety guidelines.
            </p>
            <Button variant="outline" asChild className="w-full rounded-2xl h-11">
              <Link href="/help">Help Center</Link>
            </Button>
          </Card>
        </div>
      </div>
      <ReviewSubmissionModal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        bookingId={booking.id}
        listingTitle={booking.listing?.title ?? 'Vehicle'}
        onSuccess={() => setHasReviewed(true)}
      />
    </div>
  )
}
