'use client';

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useFavorites } from '@/hooks/useFavorites';
import { supabase } from '@/lib/supabase';
import { getMyBookings, triggerReceiptDownload, cancelBooking } from '@/services/bookings';
import type { Booking, BookingStatus } from '@/types';
import { 
  Calendar, MapPin, Clock, XCircle, CheckCircle2, 
  Package, Check, AlertCircle, Heart, History, LayoutDashboard,
  Download, ArrowRight, Trash2, Car, UserCheck
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Skeleton } from '@/components/ui/Skeleton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getOrCreateConversation } from '@/services/messages';
import { RenterRouteGuard } from '@/components/auth/RenterRouteGuard';
import { getSwrCache, setSwrCache, invalidateSwrCache } from '@/lib/swrCache';


type TabType = 'bookings' | 'favorites';

export default function MyRentalsPage() {
  const { user, loading: authLoading } = useAuth();
  const { favorites, loading: favLoading, removeFavorite } = useFavorites();
  const router = useRouter();
  
  const [activeTab, setActiveTab] = useState<TabType>('bookings');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleChatWithOwner = async (listingId: string) => {
    try {
      const conv = await getOrCreateConversation(listingId);
      router.push(`/dashboard/messages/${conv.id}`);
    } catch (err) {
      console.error('Failed to start chat:', err);
      toast.error('Failed to start chat with owner');
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      const cacheKey = `renter-bookings:${user.id}`;
      const cached = getSwrCache<Booking[]>(cacheKey);
      if (cached) {
        setBookings(cached.data);
        setLoadingBookings(false);
        void loadBookings(true);
      } else {
        void loadBookings(false);
      }
      
      // Subscribe to real-time booking updates via Supabase Realtime
      const channel = supabase
        .channel(`my-rentals:${user.id}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'bookings',
            filter: `renter_id=eq.${user.id}`,
          },
          (payload) => {
            console.log('[Realtime] Booking update received:', payload);
            invalidateSwrCache(cacheKey);
            void loadBookings(true); // Refresh list silently on any change
            const newStatus = (payload.new as { status?: string })?.status;
            if (newStatus) {
              toast.success(`Booking status updated to ${newStatus.replace(/_/g, ' ')}`, {
                icon: '🔄',
                id: 'booking-update-toast', // Deduplicates rapid updates
              });
            }
          }
        )
        .subscribe();
      
      return () => {
        supabase.removeChannel(channel);
      };
    }
   
  }, [user, authLoading]);

  const loadBookings = async (isSilent = false) => {
    try {
      if (!isSilent) setLoadingBookings(true);
      // getMyBookings already returns normalized Booking[]
      const bookingsArray = await getMyBookings();
      
      // Secondary local sort by date just in case, though API now handles it
      const sorted = [...bookingsArray].sort((a: Booking, b: Booking) => {
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return dateB - dateA;
      });
      
      setBookings(sorted);
      if (user?.id) {
        setSwrCache(`renter-bookings:${user.id}`, sorted);
      }
    } catch (err) {
      console.error('Failed to load rentals:', err);
      toast.error('Failed to load your rentals');
    } finally {
      if (!isSilent) setLoadingBookings(false);
    }
  };

  const confirmCancelBooking = async () => {
    if (!pendingCancelId) return;
    const id = pendingCancelId;
    try {
      setCancellingId(id);
      await cancelBooking(id);
      toast.success('Booking cancelled');
      if (user?.id) {
        invalidateSwrCache(`renter-bookings:${user.id}`);
      }
      await loadBookings(true);
    } catch (err) {
      toast.error('Failed to cancel booking');
    } finally {
      setCancellingId(null);
      setPendingCancelId(null);
    }
  };

  const handleDownloadReceipt = async (id: string) => {
    try {
      setDownloadingId(id);
      await triggerReceiptDownload(id);
      toast.success('Receipt download started');
    } catch (err) {
      toast.error('Failed to download receipt');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRemoveFavorite = async (listingId: string) => {
    const success = await removeFavorite(listingId);
    if (success) toast.success('Removed from favorites');
    else toast.error('Failed to remove favorite');
  };

  // Filter bookings into active and history
  const { activeBookings, bookingHistory } = useMemo(() => {
    const active: Booking[] = [];
    const history: Booking[] = [];
    
    bookings.forEach(b => {
      if (['PENDING_PAYMENT', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_USE'].includes(b.status)) {
        active.push(b);
      } else {
        history.push(b);
      }
    });
    
    return { activeBookings: active, bookingHistory: history };
  }, [bookings]);

  const getStatusStyle = (status: BookingStatus | string) => {
    const styles: Record<string, { color: string, bg: string, icon: any, label: string }> = {
      PENDING_PAYMENT: { color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-950/40', icon: Clock, label: 'Pending Payment' },
      PENDING_OWNER_REVIEW: { color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-950/40', icon: Clock, label: 'Under Review' },
      CONFIRMED: { color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50 dark:bg-emerald-950/40', icon: CheckCircle2, label: 'Confirmed' },
      IN_USE: { color: 'text-blue-700 dark:text-blue-300', bg: 'bg-blue-50 dark:bg-blue-950/40', icon: Package, label: 'In Use' },
      RETURNED: { color: 'text-slate-700 dark:text-slate-300', bg: 'bg-slate-100 dark:bg-slate-800/70', icon: CheckCircle2, label: 'Returned' },
      COMPLETED: { color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50 dark:bg-emerald-950/40', icon: Check, label: 'Completed' },
      CANCELLED: { color: 'text-text-muted', bg: 'bg-subtle', icon: XCircle, label: 'Cancelled' },
      EXPIRED: { color: 'text-slate-600 dark:text-slate-400', bg: 'bg-slate-100 dark:bg-slate-800/70', icon: Clock, label: 'Expired' },
      REFUNDED: { color: 'text-indigo-700 dark:text-indigo-300', bg: 'bg-indigo-50 dark:bg-indigo-950/40', icon: CheckCircle2, label: 'Refunded' },
      DISPUTED: { color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-50 dark:bg-rose-950/40', icon: AlertCircle, label: 'Disputed' },
    };
    return styles[status] || { color: 'text-text-muted', bg: 'bg-subtle', icon: Clock, label: status };
  };

  if (authLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10 md:py-16 space-y-10" aria-busy="true" aria-label="Loading rentals">
        <div className="space-y-3">
          <Skeleton className="h-10 w-56 rounded-xl" />
          <Skeleton className="h-5 w-full max-w-md rounded-lg" />
        </div>
        <Skeleton className="h-12 w-64 rounded-2xl" />
        <div className="space-y-6">
          <Skeleton className="h-6 w-40 rounded-lg" />
          <div className="grid gap-6">
            <Skeleton className="h-44 w-full rounded-3xl" />
            <Skeleton className="h-44 w-full rounded-3xl" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <RenterRouteGuard>
      <div className="max-w-6xl mx-auto px-4 py-10 md:py-16">
      <header className="mb-10">
        <h1 className="text-4xl font-extrabold text-text-primary tracking-tight">My Rentals</h1>
        <p className="text-text-secondary mt-2 text-lg">Manage your active rentals, history, and favorites all in one place.</p>
      </header>

      {/* Tabs */}
      <div className="flex p-1.5 bg-subtle rounded-2xl mb-10 w-fit">
        <button
          onClick={() => setActiveTab('bookings')}
          className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold transition-all ${
            activeTab === 'bookings' ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" />
          Bookings
          {activeBookings.length > 0 && (
            <span className="ml-1 bg-brand-primary text-white text-[10px] w-5 h-5 rounded-full flex items-center justify-center">
              {activeBookings.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('favorites')}
          className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold transition-all ${
            activeTab === 'favorites' ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Heart className="w-4 h-4" />
          Favorites
          {favorites.length > 0 && (
            <span className="ml-1 bg-rose-500 text-white text-[10px] w-5 h-5 rounded-full flex items-center justify-center">
              {favorites.length}
            </span>
          )}
        </button>
      </div>

      <div className="min-h-[400px]">
        {activeTab === 'bookings' && (
          <div className="space-y-12">
            {/* Active Section */}
            <section>
              <div className="flex items-center gap-2 mb-6">
                <Clock className="w-5 h-5 text-brand-primary" />
                <h2 className="text-xl font-bold text-text-primary">Active Rentals</h2>
              </div>
              
              {loadingBookings ? (
                <div className="grid gap-4">
                  {[1, 2].map(i => <Skeleton key={i} className="h-32 w-full rounded-2xl" />)}
                </div>
              ) : activeBookings.length === 0 ? (
                <EmptyState 
                  title="No active rentals" 
                  desc="You don't have any ongoing or pending rental requests." 
                  icon={<Package className="w-8 h-8" />}
                  action={{ label: 'Browse Vehicles', href: '/search' }}
                />
              ) : (
                <div className="grid gap-6">
                  {activeBookings.map(b => (
                    <BookingCard 
                      key={b.id} 
                      booking={b} 
                      status={getStatusStyle(b.status)}
                      onCancel={() => setPendingCancelId(b.id)}
                      cancelling={cancellingId === b.id}
                      onDownload={() => handleDownloadReceipt(b.id)}
                      downloading={downloadingId === b.id}
                      onChat={() => handleChatWithOwner(b.listing.id)}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* History Section */}
            <section>
              <div className="flex items-center gap-2 mb-6">
                <History className="w-5 h-5 text-text-secondary" />
                <h2 className="text-xl font-bold text-text-primary">Rental History</h2>
              </div>
              
              {loadingBookings ? (
                <div className="grid gap-4">
                  {[1].map(i => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
                </div>
              ) : bookingHistory.length === 0 ? (
                <div className="bg-subtle rounded-2xl p-8 text-center text-text-muted border border-dashed border-border-subtle">
                  No past rentals to show.
                </div>
              ) : (
                <div className="bg-card rounded-2xl border border-border-subtle overflow-hidden divide-y divide-border-subtle shadow-sm">
                  {bookingHistory.map(b => (
                    <HistoryRow 
                      key={b.id} 
                      booking={b} 
                      status={getStatusStyle(b.status)}
                      onDownload={() => handleDownloadReceipt(b.id)}
                      downloading={downloadingId === b.id}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'favorites' && (
          <section>
            <div className="flex items-center gap-2 mb-6">
              <Heart className="w-5 h-5 text-rose-500" />
              <h2 className="text-xl font-bold text-text-primary">Saved Vehicles</h2>
            </div>

            {favLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map(i => <Skeleton key={i} className="aspect-[4/5] rounded-3xl" />)}
              </div>
            ) : favorites.length === 0 ? (
              <EmptyState 
                title="Your wishlist is empty" 
                desc="Save items you like to keep track of them for later." 
                icon={<Heart className="w-8 h-8" />}
                action={{ label: 'Explore Vehicles', href: '/search' }}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {favorites.map(f => (
                  <FavoriteCard 
                    key={f.id} 
                    fav={f} 
                    onRemove={() => handleRemoveFavorite(f.listing.id)} 
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
    <ConfirmDialog
      open={Boolean(pendingCancelId)}
      onOpenChange={(open) => {
        if (!open) setPendingCancelId(null);
      }}
      title="Cancel booking request?"
      description="Are you sure you want to cancel this booking request? This action cannot be undone."
      confirmLabel="Yes, Cancel Request"
      cancelLabel="Keep Booking"
      variant="destructive"
      loading={Boolean(cancellingId)}
      onConfirm={confirmCancelBooking}
    />
    </RenterRouteGuard>
  );
}

// ── Components ──────────────────────────────────────────────────────────────

const TRIP_PROGRESS_STEPS = [
  'Requested',
  'Token Paid',
  'Confirmed',
  'Active Trip',
  'Completed',
] as const;

function getTripProgressStepIndex(status: string): number | null {
  if (['CANCELLED', 'REJECTED', 'EXPIRED'].includes(status)) return null;
  switch (status) {
    case 'PENDING_PAYMENT':
      return 0;
    case 'PENDING':
    case 'PENDING_OWNER_REVIEW':
      return 1;
    case 'CONFIRMED':
      return 2;
    case 'IN_USE':
    case 'IN_PROGRESS':
    case 'RETURNED':
      return 3;
    case 'COMPLETED':
      return 4;
    default:
      return null;
  }
}

function BookingCard({ booking, status, onCancel, cancelling, onDownload, downloading, onChat }: any) {
  const StatusIcon = status.icon;
  const image = booking.listing?.listing_images?.[0]?.image_url || booking.listing?.images?.[0];
  const progressStepIndex = getTripProgressStepIndex(String(booking.status || ''));
  const totalAmount = Number(booking.totalAmount ?? booking.total_amount ?? 0);
  const advanceAmount = Number(booking.advanceAmount ?? booking.advance_amount ?? 0);
  const pickupBalance = Math.max(
    0,
    Number(booking.remainingAmount ?? booking.remaining_amount ?? (advanceAmount > 0 ? totalAmount - advanceAmount : 0))
  );

  return (
    <div className="bg-card rounded-3xl border border-border-subtle p-5 md:p-6 shadow-sm hover:shadow-md transition-all group">
      <div className="flex flex-col md:flex-row gap-6">
        <div className="w-full md:w-56 h-40 bg-subtle rounded-2xl overflow-hidden flex-shrink-0 relative">
          {image ? (
            <img src={image} alt={booking.listing?.title || 'Vehicle'} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-text-muted"><Package /></div>
          )}
          <div className={`absolute top-3 left-3 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${status.bg} ${status.color} shadow-sm border border-white/20`}>
            {status.label}
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex justify-between items-start gap-3 mb-2">
              <div className="min-w-0">
                <Link href={`/listings/${booking.listing?.id}`} className="text-xl font-bold text-text-primary hover:text-brand-primary transition-colors line-clamp-1">
                  {booking.listing?.title}
                </Link>
                {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (
                  <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                    <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                    <span>With Driver</span>
                  </span>
                )}
                {(booking.rentalMode === 'SELF_DRIVE' || booking.rental_mode === 'SELF_DRIVE') && (
                  <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Self Drive</span>
                  </span>
                )}
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-text-muted font-medium">TRIP TOTAL</p>
                <p className="text-lg font-black text-text-primary">₹{totalAmount.toLocaleString('en-IN')}</p>
                {advanceAmount > 0 && (
                  <p className="text-[11px] font-medium text-text-secondary mt-0.5">
                    Advance ₹{advanceAmount.toLocaleString('en-IN')} · Pickup ₹{pickupBalance.toLocaleString('en-IN')}
                  </p>
                )}
              </div>
            </div>

            {progressStepIndex !== null && (
              <div data-testid="trip-progress-bar" className="mt-4 pt-3 border-t border-border-subtle/70">
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {TRIP_PROGRESS_STEPS.map((stepLabel, idx) => {
                    const reached = idx <= progressStepIndex;
                    return (
                      <div key={stepLabel} className="min-w-0">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            reached ? 'bg-emerald-500' : 'bg-surface-subtle'
                          }`}
                        />
                        <p
                          className={`mt-1.5 text-[10px] sm:text-[11px] leading-tight text-center truncate ${
                            reached
                              ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                              : 'text-text-muted font-medium'
                          }`}
                        >
                          {stepLabel}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 mt-4">
              <div className="bg-subtle p-3 rounded-xl">
                <p className="text-[10px] font-bold text-text-muted uppercase mb-1">Duration</p>
                <div className="flex items-center text-sm font-semibold text-text-secondary">
                  <Calendar className="w-3.5 h-3.5 mr-1.5 text-brand-primary shrink-0" />
                  <span className="truncate">{format(new Date(booking.startDate), 'MMM d')} - {format(new Date(booking.endDate), 'MMM d, yyyy')}</span>
                </div>
              </div>
              <div className="bg-subtle p-3 rounded-xl">
                <p className="text-[10px] font-bold text-text-muted uppercase mb-1">Location</p>
                <div className="flex items-center text-sm font-semibold text-text-secondary">
                  <MapPin className="w-3.5 h-3.5 mr-1.5 text-brand-primary shrink-0" />
                  <span className="truncate">{booking.listing?.city || 'Hyderabad, India'}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 mt-6 pt-6 border-t border-border-subtle">
            {booking.status === 'PENDING_PAYMENT' && (
              <Link href={`/checkout/${booking.id}`} className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 bg-brand-primary text-white text-sm font-bold rounded-xl hover:bg-brand-hover shadow-sm transition-all">
                Complete Payment
              </Link>
            )}
            {/* Show receipt button if confirmed OR if we have a payment ID (handles webhook delay) */}
            {(booking.status === 'CONFIRMED' || booking.status === 'COMPLETED' || booking.razorpayPaymentId) && (
              <button 
                onClick={onDownload}
                disabled={downloading}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-text-primary text-text-inverse text-sm font-bold rounded-xl hover:opacity-90 shadow-sm transition-all disabled:opacity-50"
              >
                {downloading ? <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" /> : <Download className="w-4 h-4" />}
                Download Receipt
              </button>
            )}
            {booking.status === 'PENDING_PAYMENT' && (
              <button 
                onClick={onCancel}
                disabled={cancelling}
                className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 border border-border-subtle text-text-muted text-sm font-bold rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 transition-all disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Cancel Request'}
              </button>
            )}
            {booking.status === 'IN_USE' && (
              <Link href={`/my-rentals/${booking.id}/return`} className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl shadow-sm transition-all">
                Initiate Return
              </Link>
            )}
            {(booking.status === 'CONFIRMED' || booking.status === 'IN_USE') && (
              <Link href={`/my-rentals/${booking.id}/dispute`} className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold rounded-xl shadow-sm transition-all">
                Open Dispute
              </Link>
            )}
            <button 
              onClick={onChat}
              className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 border border-border-subtle text-text-muted text-sm font-bold rounded-xl hover:bg-subtle transition-all"
            >
              Chat with Owner
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function HistoryRow({ booking, status, onDownload, downloading }: any) {
  return (
    <div className="flex items-center justify-between p-4 md:p-5 hover:bg-subtle transition-colors">
      <div className="flex items-center gap-4 flex-1 min-w-0">
        <div className={`p-2 rounded-lg ${status.bg} ${status.color}`}>
          <status.icon className="w-5 h-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h4 className="font-bold text-text-primary truncate">{booking.listing?.title}</h4>
            {(booking.rentalMode === 'WITH_DRIVER' || booking.rental_mode === 'WITH_DRIVER') && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shrink-0">
                <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                <span>With Driver</span>
              </span>
            )}
            {(booking.rentalMode === 'SELF_DRIVE' || booking.rental_mode === 'SELF_DRIVE') && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Self Drive</span>
              </span>
            )}
          </div>
          <p className="text-xs text-text-muted">
            {format(new Date(booking.startDate), 'MMM d, yyyy')} · ₹{booking.totalAmount}
          </p>
        </div>
      </div>
      
      <div className="flex items-center gap-6">
        <span className={`hidden md:block text-[10px] font-black uppercase tracking-wider ${status.color}`}>
          {status.label}
        </span>
        <div className="flex gap-2">
          <button 
            onClick={onDownload}
            disabled={downloading}
            title="Download Receipt"
            className="p-2 text-text-muted hover:text-text-primary hover:bg-card rounded-lg border border-transparent hover:border-border-subtle transition-all"
          >
            {downloading ? <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" /> : <Download className="w-4 h-4" />}
          </button>
          <Link 
            href={`/listings/${booking.listing?.id}`}
            title="View Item"
            className="p-2 text-text-muted hover:text-brand-primary hover:bg-card rounded-lg border border-transparent hover:border-border-subtle transition-all"
          >
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function FavoriteCard({ fav, onRemove }: any) {
  const listing = fav.listing;
  const image = listing?.listing_images?.[0]?.image_url || listing?.images?.[0];

  return (
    <div className="bg-card rounded-3xl border border-border-subtle overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 group">
      <div className="aspect-[4/3] bg-subtle relative overflow-hidden">
        {image ? (
          <img src={image} alt={listing.title || 'Vehicle'} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-text-muted"><Package className="w-10 h-10" /></div>
        )}
        <button 
          onClick={onRemove}
          className="absolute top-4 right-4 w-10 h-10 bg-card/90 backdrop-blur shadow-sm rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500 hover:text-white transition-all transform hover:rotate-12"
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <div className="absolute bottom-4 left-4">
          <div className="bg-card/90 backdrop-blur px-3 py-1 rounded-full text-xs font-bold text-brand-primary shadow-sm">
            ₹{listing.pricePerDay}/day
          </div>
        </div>
      </div>
      <div className="p-5">
        <Link href={`/listings/${listing.id}`} className="block">
          <h3 className="text-lg font-bold text-text-primary hover:text-brand-primary transition-colors line-clamp-1 mb-1">
            {listing.title}
          </h3>
          <div className="flex items-center text-sm text-text-muted">
            <MapPin className="w-3.5 h-3.5 mr-1" />
            {listing.city || 'Hyderabad, India'}
          </div>
        </Link>
        
        <Link 
          href={`/listings/${listing.id}`}
          className="mt-6 w-full py-3 bg-subtle text-text-primary font-bold text-sm rounded-xl flex items-center justify-center gap-2 hover:bg-brand-primary hover:text-white transition-all"
        >
          Check Availability
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}

function EmptyState({ title, desc, icon, action }: any) {
  return (
    <div className="bg-card rounded-3xl border border-border-subtle border-dashed p-16 text-center">
      <div className="w-16 h-16 bg-subtle rounded-2xl flex items-center justify-center mx-auto mb-6 text-text-muted">
        {icon}
      </div>
      <h3 className="text-xl font-bold text-text-primary mb-2">{title}</h3>
      <p className="text-text-muted max-w-sm mx-auto mb-8">{desc}</p>
      {action && (
        <Link 
          href={action.href}
          className="inline-flex items-center justify-center px-8 py-3 bg-text-primary text-text-inverse font-bold rounded-xl hover:opacity-90 transition-all shadow-lg"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
