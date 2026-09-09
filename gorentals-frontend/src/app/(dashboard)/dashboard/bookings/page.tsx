'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useOwnerBookings, useRenterBookings } from '@/hooks/useBookings';
import { acceptBookingAction, rejectBookingAction, handoverBookingAction } from '@/app/actions/bookings';
import { resolveAccountType } from '@/lib/roleResolver';
import { isPendingReviewStatus, isCanonicalActiveStatus } from '@/constants/bookingStatus';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { BookingCard } from '@/app/(dashboard)/components/BookingCard';
import { isDateInPastIST } from '@/utils/dateIST';
import { toast } from 'react-hot-toast';
import {
  Loader2,
  Check,
  X,
  Clock,
  Calendar,
  AlertCircle,
  AlertTriangle,
  Inbox,
  ClipboardList,
  Package,
  Car,
  UserCheck,
  ShieldCheck,
  Info,
  RefreshCw,
  Eye,
  CreditCard,
  Building,
  ChevronRight
} from 'lucide-react';

type OwnerTab = 'pending' | 'upcoming' | 'active' | 'history';

function BookingsLoadingSkeleton() {
  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-pulse">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="h-8 bg-surface-subtle rounded-xl w-64" />
          <div className="h-4 bg-surface-subtle rounded-xl w-96" />
        </div>
        <div className="h-10 bg-surface-subtle rounded-2xl w-48" />
      </div>
      <div className="h-12 bg-surface-subtle rounded-2xl w-full max-w-md" />
      <div className="space-y-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-44 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50" />
        ))}
      </div>
    </div>
  );
}

function UnifiedBookingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();

  // Route & URL params
  const tabParam = searchParams.get('tab');
  const bookingIdParam = searchParams.get('bookingId');

  const modeParam = searchParams.get('mode');

  // Role resolution
  const accountType = resolveAccountType(user?.userType, user?.role);
  const isOwnerUser = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';

  // Mode state: owners can toggle between 'owner' operations and 'renter' bookings
  const [viewMode, setViewMode] = useState<'owner' | 'renter'>('owner');

  useEffect(() => {
    if (authLoading) return;
    if (!isOwnerUser) {
      setViewMode('renter');
    } else if (modeParam === 'renter') {
      setViewMode('renter');
    } else if (modeParam === 'owner' || tabParam || bookingIdParam) {
      setViewMode('owner');
    } else {
      try {
        const saved = window.localStorage.getItem('dashboard_mode');
        if (saved?.toUpperCase() === 'RENTER') {
          setViewMode('renter');
        } else {
          setViewMode('owner');
        }
      } catch {
        setViewMode('owner');
      }
    }
  }, [authLoading, isOwnerUser, modeParam, tabParam, bookingIdParam]);

  // Tab state for owner operations
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('pending');

  useEffect(() => {
    if (tabParam === 'pending' || tabParam === 'action_required') {
      setOwnerTab('pending');
    } else if (tabParam === 'upcoming') {
      setOwnerTab('upcoming');
    } else if (tabParam === 'active') {
      setOwnerTab('active');
    } else if (tabParam === 'history' || tabParam === 'past') {
      setOwnerTab('history');
    }
  }, [tabParam]);

  // Tab state for renter bookings
  const [renterFilter, setRenterFilter] = useState('ALL');

  // Data queries
  const {
    bookings: ownerBookings,
    loading: ownerLoading,
    error: ownerError,
    refetch: refetchOwnerBookings
  } = useOwnerBookings();

  const {
    bookings: renterBookings,
    loading: renterLoading,
    refetch: refetchRenterBookings
  } = useRenterBookings(user?.id);

  // Detail Modal & Action states
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedDetailsBooking, setSelectedDetailsBooking] = useState<any | null>(null);
  const [declineConfirmBooking, setDeclineConfirmBooking] = useState<any | null>(null);

  // Authentication redirect guard
  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/dashboard/bookings');
    }
  }, [authLoading, user, router]);

  // Owner action handlers
  const handleApprove = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    try {
      const res = await acceptBookingAction(bookingId);
      if (res && res.error) {
        toast.error(res.message || res.error);
        return;
      }
      toast.success('Booking request approved! Renter notified and dates reserved.');
      refetchOwnerBookings();
      if (selectedDetailsBooking?.id === bookingId) {
        setSelectedDetailsBooking(null);
      }
    } catch (err) {
      toast.error('Connection error while approving booking.');
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings, selectedDetailsBooking]);

  const handleDecline = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    try {
      const res = await rejectBookingAction(bookingId);
      if (res && res.error) {
        toast.error(res.message || res.error);
        return;
      }
      toast.success('Booking request declined. Escrow advance queued for refund.');
      refetchOwnerBookings();
      setDeclineConfirmBooking(null);
      if (selectedDetailsBooking?.id === bookingId) {
        setSelectedDetailsBooking(null);
      }
    } catch (err) {
      toast.error('Connection error while declining booking.');
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings, selectedDetailsBooking]);

  const handleHandover = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    try {
      const res = await handoverBookingAction(bookingId);
      if (res && res.error) {
        toast.error(res.message || res.error);
        return;
      }
      toast.success('Item marked as handed over to renter! Rental is now Active.');
      refetchOwnerBookings();
    } catch (err) {
      toast.error('Connection error while updating handover status.');
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings]);

  // Date categorization logic for Owner Bookings
  const isExpired = useCallback((b: any) => {
    const isPend = isPendingReviewStatus(b.status) || isPendingReviewStatus(b.bookingStatus);
    if (!isPend) return false;
    if (!b.startDate) return true;
    return isDateInPastIST(b.startDate);
  }, []);

  const isEnded = useCallback((b: any) => {
    if (!b.endDate) return false;
    return isDateInPastIST(b.endDate);
  }, []);

  const pendingList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const isPend = isPendingReviewStatus(b.status) || isPendingReviewStatus(b.bookingStatus);
      return isPend && !isExpired(b);
    });
  }, [ownerBookings, isExpired]);

  const upcomingList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const isConfirmed = b.status === 'CONFIRMED' || b.bookingStatus === 'CONFIRMED';
      return isConfirmed && !isEnded(b);
    });
  }, [ownerBookings, isEnded]);

  const activeList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const isActive = b.status === 'IN_USE' || b.status === 'IN_PROGRESS' || b.bookingStatus === 'IN_USE' || b.bookingStatus === 'IN_PROGRESS';
      return isActive && !isEnded(b);
    });
  }, [ownerBookings, isEnded]);

  const historyList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const status = b.bookingStatus || b.status;
      const isTerminal = ['COMPLETED', 'CANCELLED', 'REJECTED', 'RETURNED', 'NO_SHOW', 'DISPUTED'].includes(status);
      return isTerminal || isExpired(b) || (['CONFIRMED', 'IN_USE', 'IN_PROGRESS'].includes(status) && isEnded(b));
    });
  }, [ownerBookings, isExpired, isEnded]);

  // Deep-link auto-navigation and scrolling for bookingId query param
  useEffect(() => {
    if (!bookingIdParam || !ownerBookings || ownerBookings.length === 0) return;

    const target = ownerBookings.find((b: any) => b.id === bookingIdParam);
    if (!target) return;

    setViewMode('owner');

    const expired = isExpired(target);
    const isPend = (isPendingReviewStatus(target.status) || isPendingReviewStatus(target.bookingStatus)) && !expired;
    const isUp = (target.status === 'CONFIRMED' || target.bookingStatus === 'CONFIRMED') && !isEnded(target);
    const isAct = ((target.status as string) === 'IN_USE' || (target.status as string) === 'IN_PROGRESS' || (target.bookingStatus as string) === 'IN_USE' || (target.bookingStatus as string) === 'IN_PROGRESS') && !isEnded(target);

    if (isPend && ownerTab !== 'pending') {
      setOwnerTab('pending');
    } else if (isUp && ownerTab !== 'upcoming') {
      setOwnerTab('upcoming');
    } else if (isAct && ownerTab !== 'active') {
      setOwnerTab('active');
    } else if (!isPend && !isUp && !isAct && ownerTab !== 'history') {
      setOwnerTab('history');
    }

    const timer = setTimeout(() => {
      const el = document.getElementById(`booking-card-${bookingIdParam}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [bookingIdParam, ownerBookings, isExpired, isEnded, ownerTab]);

  // Filtered Renter Bookings
  const filteredRenterBookings = useMemo(() => {
    const seen = new Set();
    const unique = (renterBookings || []).filter((b: any) => {
      const key = `${b.listing?.id || b.listing_id}-${b.startDate || b.start_date}-${b.endDate || b.end_date}-${b.status}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return unique.filter((b: any) => {
      const isPast = b.endDate ? new Date(b.endDate + 'T23:59:59') < new Date() : false;
      if (renterFilter === 'ALL') return b.status !== 'EXPIRED';
      if (renterFilter === 'UPCOMING') return ['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && !isPast;
      if (renterFilter === 'PENDING') return ['PENDING', 'PENDING_PAYMENT'].includes(b.status) && !isPast;
      if (renterFilter === 'COMPLETED') return b.status === 'COMPLETED' || (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && isPast);
      if (renterFilter === 'EXPIRED') return b.status === 'EXPIRED' || (['PENDING', 'PENDING_PAYMENT'].includes(b.status) && isPast);
      if (renterFilter === 'CANCELLED') return ['CANCELLED', 'REJECTED'].includes(b.status);
      return true;
    });
  }, [renterBookings, renterFilter]);

  if (authLoading || (!user && !authLoading)) {
    return <BookingsLoadingSkeleton />;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // OWNER OPERATIONS VIEW
  // ──────────────────────────────────────────────────────────────────────────
  if (viewMode === 'owner' && isOwnerUser) {
    const currentList =
      ownerTab === 'pending' ? pendingList :
      ownerTab === 'upcoming' ? upcomingList :
      ownerTab === 'active' ? activeList :
      historyList;

    return (
      <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-16">
        {/* Header with Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border-subtle pb-6">
          <div>
            <h1 className="text-3xl font-black text-text-primary tracking-tight font-display">
              Booking Operations
            </h1>
            <p className="text-text-secondary mt-1 font-medium text-sm">
              Review, approve, and track reservations for your rental listings in real time
            </p>
          </div>

          {/* Switcher for owners who also rent gear */}
          <div className="flex items-center gap-1.5 p-1 bg-surface-base border border-border-subtle rounded-2xl self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('owner')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all min-h-[36px] flex items-center gap-1.5 ${
                (viewMode as string) === 'owner'
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Building className="w-3.5 h-3.5" />
              Owner Operations
            </button>
            <button
              type="button"
              onClick={() => setViewMode('renter')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all min-h-[36px] flex items-center gap-1.5 ${
                (viewMode as string) === 'renter'
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              My Rentals as Renter
            </button>
          </div>
        </div>

        {/* Operational Error Banner */}
        {ownerError && (
          <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-4 flex items-center justify-between gap-4 text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span className="text-sm font-semibold">{ownerError}</span>
            </div>
            <Button
              onClick={() => refetchOwnerBookings()}
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              className="border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Operations Tabs */}
        <div className="flex border-b border-border-subtle gap-6 overflow-x-auto scrollbar-hide">
          <button
            type="button"
            onClick={() => setOwnerTab('pending')}
            className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] ${
              ownerTab === 'pending'
                ? 'border-brand-primary text-brand-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
            aria-selected={ownerTab === 'pending'}
            role="tab"
          >
            Pending Review
            {pendingList.length > 0 && (
              <span className="bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs px-2.5 py-0.5 rounded-full font-black animate-pulse">
                {pendingList.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setOwnerTab('upcoming')}
            className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] ${
              ownerTab === 'upcoming'
                ? 'border-brand-primary text-brand-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
            aria-selected={ownerTab === 'upcoming'}
            role="tab"
          >
            Upcoming
            {upcomingList.length > 0 && (
              <span className="bg-brand-50 dark:bg-brand-950/40 text-brand-primary text-xs px-2.5 py-0.5 rounded-full font-bold">
                {upcomingList.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setOwnerTab('active')}
            className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] ${
              ownerTab === 'active'
                ? 'border-brand-primary text-brand-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
            aria-selected={ownerTab === 'active'}
            role="tab"
          >
            Active (In Use)
            {activeList.length > 0 && (
              <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs px-2.5 py-0.5 rounded-full font-bold">
                {activeList.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setOwnerTab('history')}
            className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] ${
              ownerTab === 'history'
                ? 'border-brand-primary text-brand-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
            aria-selected={ownerTab === 'history'}
            role="tab"
          >
            History & Expired
          </button>
        </div>

        {/* Loading State */}
        {ownerLoading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-4 text-text-muted">
            <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
            <p className="text-xs font-semibold uppercase tracking-widest">Syncing booking requests...</p>
          </div>
        ) : currentList.length === 0 ? (
          /* Empty State per Tab */
          <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle p-16">
            <EmptyState
              icon={
                ownerTab === 'pending' ? <Inbox className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
                ownerTab === 'upcoming' ? <Calendar className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
                ownerTab === 'active' ? <Package className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
                <ClipboardList className="w-12 h-12 text-text-muted opacity-40 mx-auto" />
              }
              title={
                ownerTab === 'pending' ? 'No pending review requests' :
                ownerTab === 'upcoming' ? 'No upcoming confirmed reservations' :
                ownerTab === 'active' ? 'No gear currently out with renters' :
                'No past rental history'
              }
              description={
                ownerTab === 'pending' ? 'When renters book listings that require manual approval, requests will appear here with financial details and conflict guards.' :
                ownerTab === 'upcoming' ? 'Approved reservations awaiting their scheduled start date will appear here.' :
                ownerTab === 'active' ? 'Items marked as handed over will appear here until returned.' :
                'Completed, expired, and cancelled bookings will be preserved here for your financial records.'
              }
            />
          </div>
        ) : (
          /* Bookings Card List */
          <div className="grid grid-cols-1 gap-5">
            {currentList.map((booking: any) => {
              const isTargetHighlighted = bookingIdParam && booking.id === bookingIdParam;
              const expired = isExpired(booking);
              const isPendingTab = ownerTab === 'pending';

              return (
                <div
                  key={booking.id}
                  id={`booking-card-${booking.id}`}
                  className={`group relative bg-surface-lowest dark:bg-surface-subtle rounded-3xl border transition-all p-5 sm:p-6 flex flex-col gap-5 ${
                    isTargetHighlighted
                      ? 'border-2 border-brand-primary ring-4 ring-brand-primary/20 shadow-xl'
                      : isPendingTab && !expired
                      ? 'border-amber-300 dark:border-amber-700/60 shadow-md shadow-amber-500/5 bg-amber-500/[0.02]'
                      : 'border-border-subtle hover:border-border-strong hover:shadow-sm'
                  }`}
                >
                  {/* Top Bar: Badges, Listing Info, Price Breakdown */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                    {/* Item Thumbnail & Core Info */}
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-surface-base overflow-hidden shrink-0 border border-border-subtle relative">
                        {booking.listing?.images?.[0] ? (
                          <Image
                            src={booking.listing.images[0]}
                            alt={booking.listing?.title || 'Listing'}
                            fill
                            sizes="96px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-text-muted">
                            <Package className="w-8 h-8 opacity-30" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full uppercase tracking-tight border ${
                              expired
                                ? 'bg-status-danger-bg text-status-danger-text border-status-error-border/50'
                                : booking.status === 'PENDING' || booking.status === 'PENDING_OWNER_REVIEW'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/60'
                                : booking.status === 'CONFIRMED'
                                ? 'bg-status-info-bg text-status-info-text border-status-info-border/50'
                                : booking.status === 'IN_USE'
                                ? 'bg-status-success-bg text-status-success-text border-status-success-border/50'
                                : 'bg-status-neutral-bg text-status-neutral-text border-status-neutral-border/50'
                            }`}
                          >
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

                          <span className="text-xs font-mono font-medium text-text-muted">
                            #{booking.id.slice(0, 8)}
                          </span>
                        </div>

                        <h3 className="font-bold text-text-primary text-base sm:text-lg truncate">
                          {booking.listing?.title || 'Unknown Item'}
                        </h3>

                        <p className="text-xs font-medium text-text-secondary mt-1 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-text-muted" />
                          <span>
                            {new Date(booking.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date(booking.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                          <span className="text-text-muted font-bold">({booking.totalDays || 1} {booking.totalDays === 1 ? 'day' : 'days'})</span>
                        </p>
                      </div>
                    </div>

                    {/* Financial Metrics Strip */}
                    <div className="grid grid-cols-3 gap-3 md:border-l md:border-border-subtle md:pl-6 shrink-0 bg-surface-base/50 p-3 rounded-2xl md:bg-transparent md:p-0">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Advance Held</p>
                        <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ₹{(booking.advanceAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">In Escrow</span>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">On Handover</p>
                        <p className="text-sm font-extrabold text-text-primary mt-0.5">
                          ₹{(booking.remainingAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">Direct Collect</span>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Total Gross</p>
                        <p className="text-sm font-extrabold text-text-primary mt-0.5">
                          ₹{(booking.totalAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">Rental Total</span>
                      </div>
                    </div>
                  </div>

                  {/* Conflict Warning Banner if dates collide */}
                  {booking.hasConflict && (
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl p-3.5 flex items-start gap-3 text-amber-900 dark:text-amber-200 animate-in fade-in">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-xs">
                        <span className="font-bold block">Scheduling Conflict Detected</span>
                        <span className="text-amber-800 dark:text-amber-300 leading-relaxed">
                          {booking.conflictDetails || 'This request overlaps with an existing reservation or blocked date period.'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Bottom Strip: Renter Profile & Operation Controls */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-border-subtle">
                    {/* Renter Verification Badge */}
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950/50 flex items-center justify-center font-bold text-brand-primary text-xs shrink-0">
                        {(booking.renter?.fullName || 'R').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-text-primary truncate max-w-[160px]">
                            {booking.renter?.fullName || 'Customer'}
                          </span>
                          {booking.renterVerified && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                              <ShieldCheck className="w-3 h-3" />
                              KYC Verified
                            </span>
                          )}
                        </div>
                        {booking.createdAt && (
                          <span className="text-[10px] text-text-muted block">
                            Requested {new Date(booking.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Operational Action Buttons */}
                    <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                      <Button
                        type="button"
                        onClick={() => setSelectedDetailsBooking(booking)}
                        variant="outline"
                        size="sm"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        className="rounded-xl font-bold min-h-[40px]"
                      >
                        Details
                      </Button>

                      {isPendingTab && !expired && (
                        <>
                          <Button
                            type="button"
                            onClick={() => handleApprove(booking.id)}
                            loading={processingId === booking.id}
                            variant="success"
                            size="sm"
                            leftIcon={<Check className="w-3.5 h-3.5" />}
                            className="shadow-sm font-bold min-h-[40px] rounded-xl flex-1 sm:flex-none"
                          >
                            Approve Request
                          </Button>

                          <Button
                            type="button"
                            onClick={() => setDeclineConfirmBooking(booking)}
                            disabled={processingId === booking.id}
                            variant="outline"
                            size="sm"
                            leftIcon={<X className="w-3.5 h-3.5" />}
                            className="font-bold min-h-[40px] rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 flex-1 sm:flex-none"
                          >
                            Decline
                          </Button>
                        </>
                      )}

                      {booking.status === 'CONFIRMED' && !isEnded(booking) && (
                        <Button
                          type="button"
                          onClick={() => handleHandover(booking.id)}
                          loading={processingId === booking.id}
                          variant="primary"
                          size="sm"
                          leftIcon={<Package className="w-3.5 h-3.5" />}
                          className="font-bold min-h-[40px] rounded-xl shadow-sm"
                        >
                          Mark Handed Over
                        </Button>
                      )}

                      {booking.status === 'IN_USE' && (
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5" />
                          Rental Active
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Decline Confirmation Modal ────────────────────────────── */}
        {declineConfirmBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 text-rose-600">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-text-primary">Decline Booking Request</h3>
                  <p className="text-xs text-text-muted">#{declineConfirmBooking.id.slice(0, 8)}</p>
                </div>
              </div>

              <p className="text-xs text-text-secondary leading-relaxed">
                Are you sure you want to decline this booking request for{' '}
                <strong className="text-text-primary">{declineConfirmBooking.listing?.title}</strong>? The advance payment of{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">₹{declineConfirmBooking.advanceAmount}</strong> held in escrow will be queued for automated refund back to the renter.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setDeclineConfirmBooking(null)}
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold min-h-[40px]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => handleDecline(declineConfirmBooking.id)}
                  loading={processingId === declineConfirmBooking.id}
                  variant="primary"
                  size="sm"
                  className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold min-h-[40px]"
                >
                  Confirm Decline
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Booking Details Drawer / Modal ────────────────────────── */}
        {selectedDetailsBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-border-subtle pb-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-brand-primary">Reservation Details</span>
                  <h3 className="text-lg font-bold text-text-primary mt-0.5">
                    {selectedDetailsBooking.listing?.title || 'Rental Item'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDetailsBooking(null)}
                  className="p-2 text-text-muted hover:text-text-primary rounded-xl hover:bg-surface-subtle"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Renter Section */}
              <div className="bg-surface-base p-4 rounded-2xl border border-border-subtle space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Renter Information</span>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-text-primary">{selectedDetailsBooking.renter?.fullName}</span>
                  {selectedDetailsBooking.renterVerified ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" /> KYC Verified
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      Unverified
                    </span>
                  )}
                </div>
                {selectedDetailsBooking.renter?.email && (
                  <p className="text-xs text-text-secondary">Email: {selectedDetailsBooking.renter.email}</p>
                )}
                {selectedDetailsBooking.renter?.phone && (
                  <p className="text-xs text-text-secondary">Phone: {selectedDetailsBooking.renter.phone}</p>
                )}
              </div>

              {/* Financial Ledger Breakdown */}
              <div className="bg-surface-base p-4 rounded-2xl border border-border-subtle space-y-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Financial Breakdown</span>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-text-secondary">
                    <span>Advance Paid (Escrow Held):</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{selectedDetailsBooking.advanceAmount}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary">
                    <span>Remaining Due on Handover:</span>
                    <span className="font-bold text-text-primary">₹{selectedDetailsBooking.remainingAmount}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary">
                    <span>Security Deposit (Refundable):</span>
                    <span className="font-bold text-text-primary">₹{selectedDetailsBooking.securityDeposit}</span>
                  </div>
                  <div className="border-t border-border-subtle pt-1.5 flex justify-between text-sm font-black text-text-primary">
                    <span>Total Rental Volume:</span>
                    <span>₹{selectedDetailsBooking.totalAmount}</span>
                  </div>
                </div>
              </div>

              {/* Transaction & Escrow IDs */}
              <div className="text-[11px] text-text-muted space-y-1 font-mono">
                <p>Booking ID: {selectedDetailsBooking.id}</p>
                {selectedDetailsBooking.razorpayOrderId && <p>Razorpay Order: {selectedDetailsBooking.razorpayOrderId}</p>}
                {selectedDetailsBooking.razorpayPaymentId && <p>Razorpay Payment: {selectedDetailsBooking.razorpayPaymentId}</p>}
              </div>

              {/* Actions */}
              <div className="flex justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setSelectedDetailsBooking(null)}
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold min-h-[40px]"
                >
                  Close
                </Button>
                {isPendingReviewStatus(selectedDetailsBooking.status) && (
                  <>
                    <Button
                      type="button"
                      onClick={() => {
                        setDeclineConfirmBooking(selectedDetailsBooking);
                        setSelectedDetailsBooking(null);
                      }}
                      disabled={processingId === selectedDetailsBooking.id}
                      variant="outline"
                      size="sm"
                      className="rounded-xl font-bold min-h-[40px] text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/50 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      Decline
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleApprove(selectedDetailsBooking.id)}
                      loading={processingId === selectedDetailsBooking.id}
                      variant="success"
                      size="sm"
                      className="rounded-xl font-bold min-h-[40px]"
                    >
                      Approve Request
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // RENTER BOOKINGS VIEW
  // ──────────────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-16">
      {/* Header with Switcher for Owners */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 border-b border-border-subtle pb-6">
        <div>
          <h1 className="text-3xl font-bold text-text-primary tracking-tight font-display">
            Your Bookings
          </h1>
          <p className="text-text-secondary mt-1 font-medium text-sm">
            Manage your rental requests, active reservations, and history
          </p>
        </div>

        {isOwnerUser && (
          <div className="flex items-center gap-1.5 p-1 bg-surface-base border border-border-subtle rounded-2xl self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('owner')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all min-h-[36px] flex items-center gap-1.5 ${
                viewMode === 'owner'
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Building className="w-3.5 h-3.5" />
              Owner Operations
            </button>
            <button
              type="button"
              onClick={() => setViewMode('renter')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all min-h-[36px] flex items-center gap-1.5 ${
                viewMode === 'renter'
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              My Rentals as Renter
            </button>
          </div>
        )}
      </div>

      {/* Renter Filter Tabs */}
      <div className="relative max-w-full overflow-hidden">
        <div className="flex items-center gap-2 bg-surface-base p-1.5 rounded-2xl border border-border-subtle shadow-sm overflow-x-auto scrollbar-hide flex-nowrap">
          {[
            { key: 'ALL', label: 'All' },
            { key: 'UPCOMING', label: 'Upcoming' },
            { key: 'PENDING', label: 'Awaiting Approval' },
            { key: 'COMPLETED', label: 'Completed' },
            { key: 'EXPIRED', label: 'Expired' },
            { key: 'CANCELLED', label: 'Cancelled' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setRenterFilter(tab.key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all uppercase tracking-wider whitespace-nowrap min-h-[40px] ${
                renterFilter === tab.key
                  ? 'bg-brand-primary text-white shadow-lg shadow-brand-500/20'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Renter Content */}
      {renterLoading ? (
        <div className="py-24 flex flex-col items-center justify-center gap-4 text-text-muted">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-xs font-semibold uppercase tracking-widest">Loading bookings...</p>
        </div>
      ) : filteredRenterBookings.length === 0 ? (
        <div className="bg-surface-base rounded-3xl border border-dashed border-border-subtle p-12">
          <EmptyState
            icon={<Calendar className="w-12 h-12 text-text-muted opacity-40 mx-auto" />}
            title="No bookings found"
            description={renterFilter === 'ALL' ? "You haven't booked anything yet." : `No ${renterFilter.toLowerCase()} bookings found.`}
            cta={renterFilter === 'ALL' ? { label: 'Explore Gear', href: '/search' } : undefined}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRenterBookings.map((booking: any) => (
            <BookingCard key={booking.id} booking={booking} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function BookingsPage() {
  return (
    <Suspense fallback={<BookingsLoadingSkeleton />}>
      <UnifiedBookingsContent />
    </Suspense>
  );
}
