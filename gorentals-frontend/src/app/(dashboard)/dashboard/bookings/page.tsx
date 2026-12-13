'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useOwnerBookings, useRenterBookings } from '@/hooks/useBookings';
import { acceptBookingAction, rejectBookingAction, acknowledgeCollectionAction, handoverBookingAction, completeReturnAction, ownerReturnBookingAction } from '@/app/actions/bookings';
import { resolveAccountType } from '@/lib/roleResolver';
import { useUserRole } from '@/hooks/useUserRole';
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

type OwnerTab = 'pending' | 'upcoming' | 'active' | 'returns' | 'history';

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

  // Centralized role resolution
  const { isVerifiedOwner, isUnverifiedOwner, isRenter, accountType } = useUserRole();
  const isOwnerUser = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';

  // Mode state: verified owners are strictly locked to 'owner' operations console
  const [viewMode, setViewMode] = useState<'owner' | 'renter'>('owner');

  // Handle defense-in-depth redirect alert from middleware
  useEffect(() => {
    if (searchParams.get('blocked') === 'renter_disabled') {
      toast.error('Renter features are disabled for verified owner accounts.');
      const newParams = new URLSearchParams(searchParams.toString());
      newParams.delete('blocked');
      const query = newParams.toString() ? `?${newParams.toString()}` : '';
      router.replace(`/dashboard/bookings${query}`);
    }
  }, [searchParams, router]);

  useEffect(() => {
    if (authLoading) return;
    if (isOwnerUser) {
      setViewMode('owner');
      return;
    }
    setViewMode('renter');
  }, [authLoading, isOwnerUser]);

  // Data queries (must be declared before any useEffect that depends on them)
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
  } = useRenterBookings(authLoading || isOwnerUser ? undefined : user?.id);

  // Tab state for owner operations
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('pending');
  const hasInitializedTabRef = useRef(false);
  const handledDeepLinkRef = useRef<string | null>(null);

  useEffect(() => {
    if (tabParam === 'pending' || tabParam === 'action_required') {
      setOwnerTab('pending');
      hasInitializedTabRef.current = true;
    } else if (tabParam === 'upcoming') {
      setOwnerTab('upcoming');
      hasInitializedTabRef.current = true;
    } else if (tabParam === 'active') {
      setOwnerTab('active');
      hasInitializedTabRef.current = true;
    } else if (tabParam === 'returns' || tabParam === 'returned') {
      setOwnerTab('returns');
      hasInitializedTabRef.current = true;
    } else if (tabParam === 'history' || tabParam === 'past') {
      setOwnerTab('history');
      hasInitializedTabRef.current = true;
    } else if (!tabParam && !bookingIdParam && !ownerLoading && !hasInitializedTabRef.current) {
      hasInitializedTabRef.current = true;
      // Smart default tab: pending > upcoming > history
      const hasPending = (ownerBookings || []).some(b => {
        const isPend = isPendingReviewStatus(b.status) || isPendingReviewStatus(b.bookingStatus);
        const exp = isPend && (!b.startDate || isDateInPastIST(b.startDate));
        return isPend && !exp;
      });
      const hasUpcoming = (ownerBookings || []).some(b => {
        const isConfirmed = b.status === 'CONFIRMED' || b.bookingStatus === 'CONFIRMED';
        const ended = b.endDate ? isDateInPastIST(b.endDate) : false;
        return isConfirmed && !ended;
      });
      if (hasPending) {
        setOwnerTab('pending');
      } else if (hasUpcoming) {
        setOwnerTab('upcoming');
      } else {
        setOwnerTab('history');
      }
    }
  }, [tabParam, bookingIdParam, ownerLoading, ownerBookings]);

  // Tab state for renter bookings
  const [renterFilter, setRenterFilter] = useState('ALL');




  // Detail Modal & Action states
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedDetailsBooking, setSelectedDetailsBooking] = useState<any | null>(null);
  const [declineConfirmBooking, setDeclineConfirmBooking] = useState<any | null>(null);
  const [handoverConfirmBooking, setHandoverConfirmBooking] = useState<any | null>(null);
  const [returnConfirmBooking, setReturnConfirmBooking] = useState<any | null>(null);
  const [completeConfirmBooking, setCompleteConfirmBooking] = useState<any | null>(null);

  // Owner Fulfillment Drawer form states
  const [collectionMode, setCollectionMode] = useState<'UPI' | 'CASH' | 'CARD_AT_STORE'>('UPI');
  const [collectionRef, setCollectionRef] = useState('');
  const [handoverOtp, setHandoverOtp] = useState('');
  const [dlVerified, setDlVerified] = useState(true);
  const [handoverOdometer, setHandoverOdometer] = useState('');
  const [handoverFuel, setHandoverFuel] = useState('100');
  const [handoverPhotos, setHandoverPhotos] = useState({ front: '', back: '', left: '', right: '' });

  const [returnOdometer, setReturnOdometer] = useState('');
  const [returnFuel, setReturnFuel] = useState('100');
  const [returnPhotos, setReturnPhotos] = useState({ front: '', back: '', left: '', right: '' });
  const [depositDeductionRupees, setDepositDeductionRupees] = useState('0');
  const [deductionReason, setDeductionReason] = useState('');
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  // Authentication redirect guard
  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/dashboard/bookings');
    }
  }, [authLoading, user, router]);

  // Owner action handlers
  const handleApprove = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    setRowErrors(prev => {
      const next = { ...prev };
      delete next[bookingId];
      return next;
    });
    try {
      const res = await acceptBookingAction(bookingId);
      if (res && (!res.success || res.error)) {
        const msg = res.message || res.error || 'Failed to approve booking';
        setRowErrors(prev => ({ ...prev, [bookingId]: msg }));
        toast.error(msg);
        return;
      }
      setRowErrors(prev => {
        const next = { ...prev };
        delete next[bookingId];
        return next;
      });
      toast.success('Booking request approved! Renter notified and dates reserved.');
      refetchOwnerBookings();
      router.refresh();
      if (selectedDetailsBooking?.id === bookingId) {
        setSelectedDetailsBooking(null);
      }
    } catch (err) {
      const errMsg = 'Connection error while approving booking.';
      setRowErrors(prev => ({ ...prev, [bookingId]: errMsg }));
      toast.error(errMsg);
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings, selectedDetailsBooking, router]);

  const handleDecline = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    setRowErrors(prev => {
      const next = { ...prev };
      delete next[bookingId];
      return next;
    });
    try {
      const res = await rejectBookingAction(bookingId);
      if (res && (!res.success || res.error)) {
        const msg = res.message || res.error || 'Failed to decline booking';
        setRowErrors(prev => ({ ...prev, [bookingId]: msg }));
        toast.error(msg);
        return;
      }
      setRowErrors(prev => {
        const next = { ...prev };
        delete next[bookingId];
        return next;
      });
      toast.success('Booking request declined. Booking advance queued for refund.');
      refetchOwnerBookings();
      router.refresh();
      setDeclineConfirmBooking(null);
      if (selectedDetailsBooking?.id === bookingId) {
        setSelectedDetailsBooking(null);
      }
    } catch (err) {
      const errMsg = 'Connection error while declining booking.';
      setRowErrors(prev => ({ ...prev, [bookingId]: errMsg }));
      toast.error(errMsg);
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings, selectedDetailsBooking, router]);

  const handleAcknowledgeCollection = useCallback(async (booking: any) => {
    setProcessingId(booking.id);
    try {
      const amountCollectedPaise = Math.round(Number(booking.rentalAmount || 0) * 100);
      const depositCollectedPaise = Math.round(Number(booking.securityDeposit || 0) * 100);
      const res = await acknowledgeCollectionAction({
        bookingId: booking.id,
        paymentMode: collectionMode,
        amountCollectedPaise,
        depositCollectedPaise,
        transactionReference: collectionRef.trim() || undefined,
      });
      if (!res?.success || res?.error) {
        toast.error(res?.message || res?.error || 'Failed to acknowledge collection.');
        return;
      }
      toast.success('Store collection acknowledged! You can now complete physical handover.');
      setHandoverConfirmBooking((prev: any) => prev ? { ...prev, paymentStatus: 'PAID' } : null);
      setCollectionRef('');
      refetchOwnerBookings();
    } catch {
      toast.error('Connection error while acknowledging store collection.');
    } finally {
      setProcessingId(null);
    }
  }, [collectionMode, collectionRef, refetchOwnerBookings]);

  const handleHandover = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    try {
      const hasAnyPhoto = Object.values(handoverPhotos).some(v => v.trim().length > 0);
      const photosPayload = hasAnyPhoto
        ? {
            front: handoverPhotos.front.trim(),
            back: handoverPhotos.back.trim(),
            left: handoverPhotos.left.trim(),
            right: handoverPhotos.right.trim(),
          }
        : undefined;
      const odoNum = handoverOdometer.trim() ? Number(handoverOdometer) : undefined;
      const fuelNum = handoverFuel.trim() ? Number(handoverFuel) : undefined;

      const res = await handoverBookingAction({
        bookingId,
        handoverOtp: handoverOtp.trim() || undefined,
        drivingLicenceVerified: dlVerified,
        odometerKm: odoNum,
        fuelPercent: fuelNum,
        photos: photosPayload,
      });
      if (!res?.success || res?.error) {
        toast.error(res?.message || res?.error || 'Failed to confirm handover.');
        return;
      }
      toast.success('Item marked as handed over to renter! Rental is now Active.');
      setHandoverConfirmBooking(null);
      setHandoverOtp('');
      setHandoverOdometer('');
      setHandoverFuel('100');
      setHandoverPhotos({ front: '', back: '', left: '', right: '' });
      refetchOwnerBookings();
    } catch {
      toast.error('Connection error while updating handover status.');
    } finally {
      setProcessingId(null);
    }
  }, [handoverOtp, dlVerified, handoverOdometer, handoverFuel, handoverPhotos, refetchOwnerBookings]);

  const handleReturn = useCallback(async (bookingId: string) => {
    setProcessingId(bookingId);
    try {
      const res = await ownerReturnBookingAction(bookingId);
      if (res && res.error) {
        toast.error(res.message || res.error);
        return;
      }
      toast.success('Vehicle marked as returned! Ready for condition verification.');
      refetchOwnerBookings();
      setReturnConfirmBooking(null);
    } catch (err) {
      toast.error('Connection error while updating return status.');
    } finally {
      setProcessingId(null);
    }
  }, [refetchOwnerBookings]);

  const handleComplete = useCallback(async (booking: any) => {
    setProcessingId(booking.id);
    try {
      const hasAnyPhoto = Object.values(returnPhotos).some(v => v.trim().length > 0);
      const photosPayload = hasAnyPhoto
        ? {
            front: returnPhotos.front.trim(),
            back: returnPhotos.back.trim(),
            left: returnPhotos.left.trim(),
            right: returnPhotos.right.trim(),
          }
        : undefined;
      const odoNum = returnOdometer.trim() ? Number(returnOdometer) : undefined;
      const fuelNum = returnFuel.trim() ? Number(returnFuel) : undefined;
      const expectedDepositPaise = Math.round(Number(booking.securityDeposit || 0) * 100);
      const deductionPaise = Math.max(0, Math.round((Number(depositDeductionRupees) || 0) * 100));
      const refundedPaise = Math.max(0, expectedDepositPaise - deductionPaise);

      const res = await completeReturnAction({
        bookingId: booking.id,
        odometerKm: odoNum,
        fuelPercent: fuelNum,
        photos: photosPayload,
        depositSettlement: {
          depositDeductionPaise: deductionPaise,
          deductionReason: deductionPaise > 0 ? (deductionReason.trim() || 'DAMAGE_DEDUCTION') : 'NONE',
          depositRefundedPaise: refundedPaise,
          settledOffline: true,
        },
      });
      if (!res?.success || res?.error) {
        toast.error(res?.message || res?.error || 'Failed to complete return.');
        return;
      }
      toast.success('Return verified and booking completed!');
      refetchOwnerBookings();
      setCompleteConfirmBooking(null);
      setReturnOdometer('');
      setReturnFuel('100');
      setReturnPhotos({ front: '', back: '', left: '', right: '' });
      setDepositDeductionRupees('0');
      setDeductionReason('');
    } catch {
      toast.error('Connection error while completing booking.');
    } finally {
      setProcessingId(null);
    }
  }, [returnOdometer, returnFuel, returnPhotos, depositDeductionRupees, deductionReason, refetchOwnerBookings]);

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

  const returnsList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const status = b.bookingStatus || b.status;
      return status === 'RETURNED';
    });
  }, [ownerBookings]);

  const historyList = useMemo(() => {
    return (ownerBookings || []).filter((b: any) => {
      const status = b.bookingStatus || b.status;
      const isTerminal = ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'DISPUTED'].includes(status);
      return isTerminal || isExpired(b) || (['CONFIRMED', 'IN_USE', 'IN_PROGRESS'].includes(status) && isEnded(b));
    });
  }, [ownerBookings, isExpired, isEnded]);

  // Deep-link auto-navigation and scrolling for bookingId query param (once per bookingId)
  useEffect(() => {
    if (!bookingIdParam || !ownerBookings || ownerBookings.length === 0) return;
    if (handledDeepLinkRef.current === bookingIdParam) return;

    const target = ownerBookings.find((b: any) => b.id === bookingIdParam);
    if (!target) return;

    handledDeepLinkRef.current = bookingIdParam;
    setViewMode('owner');

    const expired = isExpired(target);
    const isPend = (isPendingReviewStatus(target.status) || isPendingReviewStatus(target.bookingStatus)) && !expired;
    const isUp = (target.status === 'CONFIRMED' || target.bookingStatus === 'CONFIRMED') && !isEnded(target);
    const isAct = ((target.status as string) === 'IN_USE' || (target.status as string) === 'IN_PROGRESS' || (target.bookingStatus as string) === 'IN_USE' || (target.bookingStatus as string) === 'IN_PROGRESS') && !isEnded(target);
    const isRet = target.status === 'RETURNED' || target.bookingStatus === 'RETURNED';

    if (isPend) {
      setOwnerTab('pending');
    } else if (isUp) {
      setOwnerTab('upcoming');
    } else if (isAct) {
      setOwnerTab('active');
    } else if (isRet) {
      setOwnerTab('returns');
    } else {
      setOwnerTab('history');
    }

    const timer = setTimeout(() => {
      const el = document.getElementById(`booking-card-${bookingIdParam}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [bookingIdParam, ownerBookings, isExpired, isEnded]);

  // Deduplicated Renter Bookings & Tab Counts
  const uniqueRenterBookings = useMemo(() => {
    const seen = new Set();
    return (renterBookings || []).filter((b: any) => {
      const key = `${b.listing?.id || b.listing_id}-${b.startDate || b.start_date}-${b.endDate || b.end_date}-${b.status}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [renterBookings]);

  const renterTabCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: 0,
      UPCOMING: 0,
      PENDING: 0,
      COMPLETED: 0,
      EXPIRED: 0,
      CANCELLED: 0,
    };
    for (const b of uniqueRenterBookings) {
      const isPast = b.endDate ? new Date(b.endDate + 'T23:59:59') < new Date() : false;
      if (b.status !== 'EXPIRED') counts.ALL += 1;
      if (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && !isPast) counts.UPCOMING += 1;
      if (['PENDING', 'PENDING_PAYMENT'].includes(b.status) && !isPast) counts.PENDING += 1;
      if (b.status === 'COMPLETED' || (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && isPast)) counts.COMPLETED += 1;
      if (b.status === 'EXPIRED' || (['PENDING', 'PENDING_PAYMENT'].includes(b.status) && isPast)) counts.EXPIRED += 1;
      if (['CANCELLED', 'REJECTED'].includes(b.status)) counts.CANCELLED += 1;
    }
    return counts;
  }, [uniqueRenterBookings]);

  // Filtered Renter Bookings
  const filteredRenterBookings = useMemo(() => {
    return uniqueRenterBookings.filter((b: any) => {
      const isPast = b.endDate ? new Date(b.endDate + 'T23:59:59') < new Date() : false;
      if (renterFilter === 'ALL') return b.status !== 'EXPIRED';
      if (renterFilter === 'UPCOMING') return ['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && !isPast;
      if (renterFilter === 'PENDING') return ['PENDING', 'PENDING_PAYMENT'].includes(b.status) && !isPast;
      if (renterFilter === 'COMPLETED') return b.status === 'COMPLETED' || (['CONFIRMED', 'IN_USE', 'RETURNED'].includes(b.status) && isPast);
      if (renterFilter === 'EXPIRED') return b.status === 'EXPIRED' || (['PENDING', 'PENDING_PAYMENT'].includes(b.status) && isPast);
      if (renterFilter === 'CANCELLED') return ['CANCELLED', 'REJECTED'].includes(b.status);
      return true;
    });
  }, [uniqueRenterBookings, renterFilter]);

  if (authLoading || (!user && !authLoading)) {
    return <BookingsLoadingSkeleton />;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // OWNER OPERATIONS VIEW (Verified owners strictly locked here; unverified owners can toggle)
  // ──────────────────────────────────────────────────────────────────────────
  if (isOwnerUser || isVerifiedOwner || viewMode === 'owner') {
    const currentList =
      ownerTab === 'pending' ? pendingList :
      ownerTab === 'upcoming' ? upcomingList :
      ownerTab === 'active' ? activeList :
      ownerTab === 'returns' ? returnsList :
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
          <Button asChild variant="outline" className="rounded-xl font-bold min-h-[44px] shrink-0 self-start sm:self-auto">
            <Link href="/dashboard/listings">
              <Calendar className="w-4 h-4 mr-2" /> Manage Fleet &amp; Calendars
            </Link>
          </Button>
        </div>

        {/* Pending Action Banner */}
        {pendingList.length > 0 && ownerTab !== 'pending' && (
          <div
            data-testid="owner-pending-banner"
            className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold">
                {pendingList.length} pending booking {pendingList.length === 1 ? 'request requires' : 'requests require'} your approval
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOwnerTab('pending')}
              className="min-h-[44px] rounded-xl font-bold border-amber-300 dark:border-amber-700 bg-white/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 shrink-0"
            >
              Review Pending Requests
            </Button>
          </div>
        )}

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
            Awaiting Handover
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
            In Use (Active)
            {activeList.length > 0 && (
              <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs px-2.5 py-0.5 rounded-full font-bold">
                {activeList.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setOwnerTab('returns')}
            className={`pb-4 px-1 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap min-h-[44px] ${
              ownerTab === 'returns'
                ? 'border-brand-primary text-brand-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
            aria-selected={ownerTab === 'returns'}
            role="tab"
          >
            Returns Verification
            {returnsList.length > 0 && (
              <span className="bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 text-xs px-2.5 py-0.5 rounded-full font-bold">
                {returnsList.length}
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
            History & Closed
            {historyList.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-surface-subtle text-text-secondary text-xs font-black">
                {historyList.length}
              </span>
            )}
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
                ownerTab === 'returns' ? <RefreshCw className="w-12 h-12 text-text-muted opacity-40 mx-auto" /> :
                <ClipboardList className="w-12 h-12 text-text-muted opacity-40 mx-auto" />
              }
              title={
                ownerTab === 'pending' ? 'No pending review requests' :
                ownerTab === 'upcoming' ? 'No reservations awaiting handover' :
                ownerTab === 'active' ? 'No vehicles currently out with renters' :
                ownerTab === 'returns' ? 'No returned vehicles awaiting verification' :
                'No past rental history'
              }
              description={
                ownerTab === 'pending' ? 'When renters book listings that require manual approval, requests will appear here with financial details and conflict guards.' :
                ownerTab === 'upcoming' ? 'Approved reservations awaiting scheduled physical handover will appear here. Collect the handover amount directly (Cash/UPI) and mark "Handed Over" to start the rental.' :
                ownerTab === 'active' ? 'Vehicles you have physically handed over to renters will appear here until returned.' :
                ownerTab === 'returns' ? 'Vehicles returned to your depot or counter will appear here for inspection. Verify the vehicle condition and odometer reading to finalize the rental and release your booking advance payout.' :
                'Completed, returned, expired, and cancelled bookings will be preserved here for your financial records.'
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
                                : booking.status === 'IN_USE' || booking.status === 'IN_PROGRESS'
                                ? 'bg-status-success-bg text-status-success-text border-status-success-border/50'
                                : booking.status === 'RETURNED'
                                ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border-purple-300 dark:border-purple-700/60'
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
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Advance Online</p>
                        <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ₹{(booking.advanceAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">Paid via Razorpay</span>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Collect at Pickup</p>
                        <p className="text-sm font-extrabold text-brand-primary mt-0.5">
                          ₹{(booking.remainingAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">Cash / UPI at Counter</span>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Total Gross</p>
                        <p className="text-sm font-extrabold text-text-primary mt-0.5">
                          ₹{(booking.totalAmount || 0).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[9px] text-text-muted font-medium">Full Value</span>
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

                    {/* Inline Action Error Alert */}
                    {rowErrors[booking.id] && (
                      <div className="mb-3 p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 rounded-xl flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                        <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <div className="flex-1">
                          <span className="font-semibold">Action Failed: </span>
                          {rowErrors[booking.id]}
                        </div>
                        <button
                          type="button"
                          onClick={() => setRowErrors(prev => { const next = { ...prev }; delete next[booking.id]; return next; })}
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 transition-colors p-0.5"
                          title="Dismiss"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Operational Action Buttons */}
                    <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                      <Button
                        type="button"
                        onClick={() => setSelectedDetailsBooking(booking)}
                        variant="outline"
                        size="sm"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        className="rounded-xl font-bold min-h-[44px]"
                      >
                        Details
                      </Button>

                      {(booking.listing?.id || booking.listingId) && (
                        <Button asChild variant="outline" size="sm" className="rounded-xl font-bold min-h-[44px]">
                          <Link href={`/owner/listings/${booking.listing?.id || booking.listingId}/edit`}>
                            <Calendar className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                            Calendar
                          </Link>
                        </Button>
                      )}

                      {isPendingTab && !expired && (
                        <>
                          <Button
                            type="button"
                            onClick={() => handleApprove(booking.id)}
                            loading={processingId === booking.id}
                            disabled={!!processingId}
                            variant="success"
                            size="sm"
                            leftIcon={<Check className="w-3.5 h-3.5" />}
                            className="shadow-sm font-bold min-h-[44px] rounded-xl flex-1 sm:flex-none"
                          >
                            Approve Request
                          </Button>

                          <Button
                            type="button"
                            onClick={() => setDeclineConfirmBooking(booking)}
                            disabled={!!processingId}
                            variant="outline"
                            size="sm"
                            leftIcon={<X className="w-3.5 h-3.5" />}
                            className="font-bold min-h-[44px] rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 flex-1 sm:flex-none"
                          >
                            Decline
                          </Button>
                        </>
                      )}

                      {booking.status === 'CONFIRMED' && !isEnded(booking) && (
                        <Button
                          type="button"
                          onClick={() => setHandoverConfirmBooking(booking)}
                          loading={processingId === booking.id}
                          variant="primary"
                          size="sm"
                          leftIcon={<Package className="w-3.5 h-3.5" />}
                          className="font-bold min-h-[44px] rounded-xl shadow-sm bg-brand-primary hover:bg-brand-hover text-white"
                        >
                          Mark Handed Over
                        </Button>
                      )}

                      {(booking.status === 'IN_USE' || booking.status === 'IN_PROGRESS' || booking.bookingStatus === 'IN_USE' || booking.bookingStatus === 'IN_PROGRESS') && (
                        <>
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5" />
                            Rental Active
                          </span>
                          <Button
                            type="button"
                            onClick={() => setReturnConfirmBooking(booking)}
                            disabled={!!processingId}
                            variant="outline"
                            size="sm"
                            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                            className="font-bold min-h-[44px] rounded-xl border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50"
                          >
                            Mark Returned
                          </Button>
                        </>
                      )}

                      {(booking.status === 'RETURNED' || booking.bookingStatus === 'RETURNED') && (
                        <>
                          <span className="text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Returned
                          </span>
                          <Button
                            type="button"
                            onClick={() => setCompleteConfirmBooking(booking)}
                            disabled={!!processingId}
                            variant="primary"
                            size="sm"
                            leftIcon={<Check className="w-3.5 h-3.5" />}
                            className="font-bold min-h-[44px] rounded-xl shadow-sm bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            Verify & Complete
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Handover Confirmation Modal ────────────────────────────── */}
        {handoverConfirmBooking && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 max-w-md w-full my-auto max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 text-brand-primary">
                <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-950/50 flex items-center justify-center">
                  <Package className="w-5 h-5 text-brand-primary" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-text-primary">Confirm Physical Handover</h3>
                  <p className="text-xs text-text-muted font-mono">#{handoverConfirmBooking.id.slice(0, 8)}</p>
                </div>
              </div>

              <div className="bg-surface-base p-4 rounded-2xl border border-border-subtle space-y-2 text-xs">
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Rental Item:</span>
                  <strong className="text-text-primary truncate max-w-[200px]">{handoverConfirmBooking.listing?.title}</strong>
                </div>
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Renter:</span>
                  <strong className="text-text-primary">{handoverConfirmBooking.renter?.fullName}</strong>
                </div>
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Booking Advance Paid:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{handoverConfirmBooking.advanceAmount}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-border-subtle">
                  <span className="font-bold text-text-primary">Direct Collect on Handover:</span>
                  <span className="text-base font-black text-brand-primary">₹{handoverConfirmBooking.remainingAmount}</span>
                </div>
              </div>

              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-xl text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>Handover Collection Policy:</strong> The platform does not collect the handover payment. Please collect ₹{handoverConfirmBooking.remainingAmount} directly from the renter via Cash or your personal UPI before releasing the item.
              </div>

              {/* Step 1: Store Collection Acknowledgment */}
              <div className="p-4 rounded-2xl border border-border-subtle bg-surface-base space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-primary">
                    1. Store Collection
                  </span>
                  {handoverConfirmBooking.paymentStatus === 'PAID' ? (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300">
                      Collected
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-300">
                      Pending Collection
                    </span>
                  )}
                </div>

                {handoverConfirmBooking.paymentStatus !== 'PAID' && (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      {(['UPI', 'CASH', 'CARD_AT_STORE'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setCollectionMode(mode)}
                          className={`py-2 px-2 rounded-xl font-bold border text-[11px] transition-colors ${
                            collectionMode === mode
                              ? 'bg-brand-primary text-white border-brand-primary'
                              : 'bg-surface-lowest text-text-secondary border-border-subtle hover:border-brand-primary/50'
                          }`}
                        >
                          {mode === 'CARD_AT_STORE' ? 'Card' : mode}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={collectionRef}
                      onChange={(e) => setCollectionRef(e.target.value)}
                      placeholder="Transaction / UPI reference (optional)"
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs focus:outline-none focus:ring-2 focus:ring-brand-primary/30"
                    />
                    <Button
                      type="button"
                      onClick={() => handleAcknowledgeCollection(handoverConfirmBooking)}
                      loading={processingId === handoverConfirmBooking.id}
                      disabled={!!processingId}
                      variant="primary"
                      size="sm"
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold min-h-[40px]"
                    >
                      Acknowledge Collection (₹{handoverConfirmBooking.rentalAmount || 0} + ₹{handoverConfirmBooking.securityDeposit || 0} Deposit)
                    </Button>
                  </div>
                )}
              </div>

              {/* Step 2: Physical Handover Verification */}
              <div className="p-4 rounded-2xl border border-border-subtle bg-surface-base space-y-3 text-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-text-primary block">
                  2. Handover Inspection &amp; OTP
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Handover OTP</label>
                    <input
                      type="text"
                      value={handoverOtp}
                      onChange={(e) => setHandoverOtp(e.target.value)}
                      placeholder="Renter OTP"
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Odometer (km)</label>
                    <input
                      type="number"
                      min={1}
                      value={handoverOdometer}
                      onChange={(e) => setHandoverOdometer(e.target.value)}
                      placeholder="e.g. 12500"
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">Fuel Level (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={handoverFuel}
                    onChange={(e) => setHandoverFuel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={dlVerified}
                    onChange={(e) => setDlVerified(e.target.checked)}
                    className="rounded border-border-subtle text-brand-primary focus:ring-brand-primary"
                  />
                  <span className="text-xs font-semibold text-text-primary">
                    Physical Driving Licence inspected &amp; verified
                  </span>
                </label>

                <div className="space-y-1.5 pt-1">
                  <span className="block text-[11px] font-semibold text-text-secondary">
                    4-Corner Evidence Photo URLs (optional, all 4 if provided)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['front', 'back', 'left', 'right'] as const).map((side) => (
                      <input
                        key={side}
                        type="url"
                        value={handoverPhotos[side]}
                        onChange={(e) => setHandoverPhotos((prev) => ({ ...prev, [side]: e.target.value }))}
                        placeholder={`${side.charAt(0).toUpperCase() + side.slice(1)} photo URL`}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-lowest text-text-primary text-[11px]"
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setHandoverConfirmBooking(null)}
                  disabled={!!processingId}
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold min-h-[40px]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => handleHandover(handoverConfirmBooking.id)}
                  loading={processingId === handoverConfirmBooking.id}
                  disabled={!!processingId || handoverConfirmBooking.paymentStatus !== 'PAID'}
                  variant="primary"
                  size="sm"
                  className="bg-brand-primary hover:bg-brand-hover text-white rounded-xl font-bold min-h-[40px]"
                >
                  Confirm Handover & Start Rental
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Decline Confirmation Modal ────────────────────────────── */}
        {declineConfirmBooking && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 max-w-md w-full my-auto max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95">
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
                <strong className="text-emerald-600 dark:text-emerald-400">₹{declineConfirmBooking.advanceAmount}</strong> booking advance will be queued for automated refund back to the renter.
              </p>

              {rowErrors[declineConfirmBooking.id] && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 rounded-xl flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div className="flex-1">
                    <span className="font-semibold">Decline Failed: </span>
                    {rowErrors[declineConfirmBooking.id]}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setDeclineConfirmBooking(null)}
                  disabled={!!processingId}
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
                  disabled={!!processingId}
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

        {/* ── Return Confirmation Modal ────────────────────────────── */}
        {returnConfirmBooking && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 max-w-md w-full my-auto max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 text-brand-primary">
                <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-950/50 flex items-center justify-center">
                  <RefreshCw className="w-5 h-5 text-brand-primary" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-text-primary">Confirm In-Person Return</h3>
                  <p className="text-xs text-text-muted font-mono">#{returnConfirmBooking.id.slice(0, 8)}</p>
                </div>
              </div>

              <div className="bg-surface-base p-4 rounded-2xl border border-border-subtle space-y-2 text-xs">
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Rental Item:</span>
                  <strong className="text-text-primary truncate max-w-[200px]">{returnConfirmBooking.listing?.title}</strong>
                </div>
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Renter:</span>
                  <strong className="text-text-primary">{returnConfirmBooking.renter?.fullName}</strong>
                </div>
              </div>

              <div className="p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 rounded-xl text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                <strong>Return Verification Policy:</strong> Confirm that the renter has returned this vehicle to your depot. The booking will transition to <strong>RETURNED</strong>, allowing you to inspect vehicle condition, fuel level, and odometer reading before completing the booking.
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setReturnConfirmBooking(null)}
                  disabled={!!processingId}
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold min-h-[40px]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => handleReturn(returnConfirmBooking.id)}
                  loading={processingId === returnConfirmBooking.id}
                  disabled={!!processingId}
                  variant="primary"
                  size="sm"
                  className="bg-brand-primary hover:bg-brand-hover text-white rounded-xl font-bold min-h-[40px]"
                >
                  Confirm Item Returned
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Complete & Payout Verification Modal ────────────────────── */}
        {completeConfirmBooking && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 max-w-md w-full my-auto max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 text-emerald-600">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                  <Check className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-text-primary">Verify Return & Complete</h3>
                  <p className="text-xs text-text-muted font-mono">#{completeConfirmBooking.id.slice(0, 8)}</p>
                </div>
              </div>

              <div className="bg-surface-base p-4 rounded-2xl border border-border-subtle space-y-2 text-xs">
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Rental Item:</span>
                  <strong className="text-text-primary truncate max-w-[200px]">{completeConfirmBooking.listing?.title}</strong>
                </div>
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Renter:</span>
                  <strong className="text-text-primary">{completeConfirmBooking.renter?.fullName}</strong>
                </div>
                <div className="flex justify-between items-center text-text-secondary">
                  <span>Booking Advance Paid:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{completeConfirmBooking.advanceAmount}</span>
                </div>
              </div>

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                <strong>Inspection &amp; Deposit Settlement:</strong> Verify return odometer, fuel level, condition photos, and offline security deposit settlement before completing.
              </div>

              <div className="p-4 rounded-2xl border border-border-subtle bg-surface-base space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Return Odometer (km)</label>
                    <input
                      type="number"
                      min={0}
                      value={returnOdometer}
                      onChange={(e) => setReturnOdometer(e.target.value)}
                      placeholder="e.g. 12850"
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Return Fuel (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={returnFuel}
                      onChange={(e) => setReturnFuel(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                      Deposit Deduction (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={Number(completeConfirmBooking.securityDeposit || 0)}
                      value={depositDeductionRupees}
                      onChange={(e) => setDepositDeductionRupees(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                      Refund to Renter (₹)
                    </label>
                    <div className="px-3 py-2 rounded-xl border border-border-subtle bg-surface-subtle text-text-primary font-bold">
                      ₹{Math.max(0, Number(completeConfirmBooking.securityDeposit || 0) - (Number(depositDeductionRupees) || 0))}
                    </div>
                  </div>
                </div>

                {Number(depositDeductionRupees) > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">Deduction Reason</label>
                    <input
                      type="text"
                      value={deductionReason}
                      onChange={(e) => setDeductionReason(e.target.value)}
                      placeholder="Describe damage or extra charges"
                      className="w-full px-3 py-2 rounded-xl border border-border-subtle bg-surface-lowest text-text-primary text-xs"
                    />
                  </div>
                )}

                <div className="space-y-1.5 pt-1">
                  <span className="block text-[11px] font-semibold text-text-secondary">
                    4-Corner Return Photo URLs (optional, all 4 if provided)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['front', 'back', 'left', 'right'] as const).map((side) => (
                      <input
                        key={side}
                        type="url"
                        value={returnPhotos[side]}
                        onChange={(e) => setReturnPhotos((prev) => ({ ...prev, [side]: e.target.value }))}
                        placeholder={`${side.charAt(0).toUpperCase() + side.slice(1)} photo URL`}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-lowest text-text-primary text-[11px]"
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setCompleteConfirmBooking(null)}
                  disabled={!!processingId}
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold min-h-[40px]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => handleComplete(completeConfirmBooking)}
                  loading={processingId === completeConfirmBooking.id}
                  disabled={!!processingId}
                  variant="primary"
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold min-h-[40px]"
                >
                  Verify Return & Complete
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Booking Details Drawer / Modal ────────────────────────── */}
        {selectedDetailsBooking && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
            <div className="bg-surface-lowest dark:bg-slate-900 border border-border-subtle rounded-3xl p-6 sm:p-8 max-w-lg w-full my-auto shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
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
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center text-text-secondary">
                    <span>Booking Advance Paid:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{selectedDetailsBooking.advanceAmount}</span>
                  </div>
                  <div className="flex justify-between items-center text-text-secondary">
                    <span>Direct Collect on Handover (Cash/UPI to you):</span>
                    <span className="font-bold text-text-primary">₹{selectedDetailsBooking.remainingAmount}</span>
                  </div>
                  <div className="flex justify-between items-center text-text-secondary">
                    <span>Security Deposit (Direct / Refundable):</span>
                    <span className="font-bold text-text-primary">₹{selectedDetailsBooking.securityDeposit}</span>
                  </div>
                  <div className="border-t border-border-subtle pt-2 flex justify-between text-sm font-black text-text-primary">
                    <span>Total Rental Volume:</span>
                    <span>₹{selectedDetailsBooking.totalAmount}</span>
                  </div>
                </div>
                <div className="mt-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                  <strong>Direct Collect Policy:</strong> GoRentls does not process or collect the handover balance. The owner collects this amount directly from the renter (via Cash or personal UPI QR) at physical handover.
                </div>
              </div>

              {/* Transaction & Booking IDs */}
              <div className="text-[11px] text-text-muted space-y-1 font-mono">
                <p>Booking ID: {selectedDetailsBooking.id}</p>
                {selectedDetailsBooking.razorpayOrderId && <p>Razorpay Order: {selectedDetailsBooking.razorpayOrderId}</p>}
                {selectedDetailsBooking.razorpayPaymentId && <p>Razorpay Payment: {selectedDetailsBooking.razorpayPaymentId}</p>}
              </div>

              {rowErrors[selectedDetailsBooking.id] && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 rounded-xl flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div className="flex-1">
                    <span className="font-semibold">Action Failed: </span>
                    {rowErrors[selectedDetailsBooking.id]}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex justify-end gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => setSelectedDetailsBooking(null)}
                  disabled={!!processingId}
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
                      disabled={!!processingId}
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
                      disabled={!!processingId}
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
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all uppercase tracking-wider whitespace-nowrap min-h-[40px] inline-flex items-center gap-1.5 ${
                renterFilter === tab.key
                  ? 'bg-brand-primary text-white shadow-lg shadow-brand-500/20'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span>{tab.label}</span>
              {(renterTabCounts[tab.key] || 0) > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    renterFilter === tab.key
                      ? 'bg-white/20 text-white'
                      : 'bg-surface-subtle text-text-secondary'
                  }`}
                >
                  {renterTabCounts[tab.key]}
                </span>
              )}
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
            cta={renterFilter === 'ALL' ? { label: 'Explore Vehicles', href: '/search' } : undefined}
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
