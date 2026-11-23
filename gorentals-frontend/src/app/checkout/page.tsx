'use client';

// Enforce serverless function execution to sit directly next to the Supabase Mumbai instance
export const preferredRegion = 'bom1'; // Vercel Mumbai (bom1) regional routing hook
export const maxDuration = 15;        // Prevent long server execution hangs

import React, { useState, useEffect, Suspense, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Link from 'next/link';
import Image from 'next/image';
import { 
  ChevronLeft, 
  ShieldCheck, 
  MapPin, 
  CheckCircle2, 
  Info, 
  Lock,
  Clock,
  Calendar,
  AlertCircle,
  Loader2,
  Zap,
  MessageCircle,
  AlertTriangle,
  Check,
  Car,
  UserCheck
} from 'lucide-react';
import { getListing } from '@/services/listings';
import { createBooking } from '@/services/bookings';
import type { Listing } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { PRICING_CONFIG } from '@/lib/pricing';
import { trackEvent } from '@/lib/analytics';
import { toast } from 'react-hot-toast';
import { createOrderAction, confirmPaymentAction } from '@/app/actions/payments';
import { PageContainer } from '@/components/layout/PageContainer';
import { supabase } from '@/lib/supabase';
import { ComplianceGateService, EnvMode } from '@/services/compliance';
import { computeTripAdvancePct } from '@gorentals/booking-core/pricing';
import { getToken } from '@/lib/cookies';

const loadRazorpayScript = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && (window as any).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

function CheckoutContent() {
  const params = useSearchParams();
  const router = useRouter();
  const { user, token: contextToken } = useAuth();

  const itemId   = params.get('item');
  const startStr = params.get('start');
  const endStr   = params.get('end');
  const rentalMode = (params.get('rentalMode') || params.get('rental_mode')) as 'SELF_DRIVE' | 'WITH_DRIVER' | null;
  const bookingId = params.get('booking_id');

  const [listing, setListing] = useState<Listing | null>(null);
  const [lockedBooking, setLockedBooking] = useState<any>(null);
  const [holdSecondsRemaining, setHoldSecondsRemaining] = useState<number | null>(null);
  const [isHoldExpired, setIsHoldExpired] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  
  // Pivot States
  const [activeMode, setActiveMode] = useState<EnvMode>('sandbox');
  const [advancePct, setAdvancePct] = useState<number>(0.20); // Default 20% advance
  const [minAdvancePct, setMinAdvancePct] = useState<number>(0.20);
  const [acceptTerms, setAcceptTerms] = useState<boolean>(false);
  const [termsError, setTermsError] = useState<boolean>(false);
  const [quote, setQuote] = useState<any>(null);
  const [isQuoteLoading, setIsQuoteLoading] = useState(true);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);

  const submittingRef = useRef(false);
  const termsCheckboxRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  // Parse dates
  const effectiveStartDateStr = lockedBooking ? lockedBooking.start_date : startStr;
  const effectiveEndDateStr = lockedBooking ? lockedBooking.end_date : endStr;
  const startDate = effectiveStartDateStr ? new Date(effectiveStartDateStr) : null;
  const endDate   = effectiveEndDateStr   ? new Date(effectiveEndDateStr)   : null;
  const days = lockedBooking?.total_days || (startDate && endDate
    ? Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / 86400000))
    : 0);

  useEffect(() => {
    if (!user && !isLoading) {
      let checkoutPath = bookingId 
        ? `/checkout?booking_id=${bookingId}&item=${itemId || ''}`
        : `/checkout?item=${itemId}&start=${startStr}&end=${endStr}`;
      if (rentalMode) checkoutPath += `&rentalMode=${rentalMode}`;
      const returnUrl = encodeURIComponent(checkoutPath);
      router.push(`/login?redirect=${returnUrl}`);
    }
  }, [user, isLoading, bookingId, itemId, startStr, endStr, rentalMode, router]);

  // Load atomic locked booking if booking_id is provided
  useEffect(() => {
    if (!bookingId || !user) return;
    let active = true;

    async function loadLockedBooking() {
      try {
        setIsLoading(true);
        const { data, error: bErr } = await supabase
          .from('bookings')
          .select('*, listing:listings(*)')
          .eq('id', bookingId)
          .maybeSingle();

        if (bErr || !data) {
          throw new Error('Reservation hold not found or has been released.');
        }

        if (data.renter_id !== user.id) {
          throw new Error('Unauthorized access: this reservation hold belongs to another user.');
        }

        if (!active) return;
        setLockedBooking(data);
        if (data.listing) {
          setListing(data.listing);
        }

        const derivedPct = computeTripAdvancePct(data, data.listing);
        setAdvancePct(derivedPct);
        setMinAdvancePct(derivedPct);

        if (data.lock_expires_at) {
          const remainingSec = Math.max(0, Math.floor((new Date(data.lock_expires_at).getTime() - Date.now()) / 1000));
          setHoldSecondsRemaining(remainingSec);
          if (remainingSec <= 0 || data.status === 'EXPIRED') {
            setIsHoldExpired(true);
          }
        }
      } catch (err: any) {
        console.error('[checkout] loadLockedBooking error:', err);
        setError(err.message || 'Failed to load reservation hold');
      } finally {
        if (active) {
          setIsLoading(false);
          setIsQuoteLoading(false);
        }
      }
    }

    loadLockedBooking();

    return () => {
      active = false;
    };
  }, [bookingId, user]);

  // Countdown timer for atomic lock hold
  useEffect(() => {
    if (!lockedBooking?.lock_expires_at) return;

    const expiresMs = new Date(lockedBooking.lock_expires_at).getTime();

    const interval = setInterval(() => {
      const remainingSec = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      setHoldSecondsRemaining(remainingSec);
      if (remainingSec <= 0) {
        setIsHoldExpired(true);
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [lockedBooking?.lock_expires_at]);

  useEffect(() => {
    if (bookingId) {
      setIsQuoteLoading(false);
      return;
    }
    if (!itemId || !startStr || !endStr || !user) {
      return;
    }

    let active = true;

    async function fetchBackendQuote() {
      try {
        setIsQuoteLoading(true);
        setQuoteError(null);
        const token = getToken() || contextToken;
        if (!token) {
          throw new Error('Authentication token is missing. Please log in again.');
        }

        let url = `/api/payments/quote?listingId=${itemId}&startDate=${startStr}&endDate=${endStr}&advancePct=${advancePct}`;
        if (rentalMode) {
          url += `&rentalMode=${rentalMode}`;
        }
        
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          }
        });

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(errText || 'Failed to fetch price quote from backend');
        }

        const data = await response.json();
        if (active) {
          setQuote(data);
        }
      } catch (err: any) {
        console.error('[checkout] Quote fetch failed:', err);
        if (active) {
          setQuoteError(err.message || 'Failed to fetch quote from backend');
        }
      } finally {
        if (active) {
          setIsQuoteLoading(false);
        }
      }
    }

    fetchBackendQuote();

    return () => {
      active = false;
    };
  }, [itemId, startStr, endStr, advancePct, rentalMode, user, contextToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
        setIsInputFocused(true);
      }
    };
    const handleFocusOut = () => {
      setIsInputFocused(false);
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  // Pre-warm Razorpay SDK so the checkout modal opens instantly
  useEffect(() => {
    loadRazorpayScript().catch(() => {
      console.warn('[checkout] Razorpay SDK preload failed — will retry on submit');
    });
  }, []);

  useEffect(() => {
    if (isMobileDrawerOpen && closeBtnRef.current) {
      closeBtnRef.current.focus();
    }
  }, [isMobileDrawerOpen]);

  useEffect(() => {
    if (!itemId && !bookingId) { 
      setError('Invalid booking parameters');
      setIsLoading(false); 
      return; 
    }

    async function fetchListingAndCompliance() {
      try {
        if (!bookingId && itemId) {
          setIsLoading(true);
          // Load vehicle
          const data = await getListing(itemId as string);
          if (data) {
            setListing(data);
            const { data: advanceRule } = await supabase.rpc('get_advance_percent', {
              p_category_name: data.category,
              p_city_name: data.city ?? null,
              p_owner_id: data.owner_id ?? null
            });
            const minPct = advanceRule ? (Number(advanceRule) / 100) : 0.20;
            setMinAdvancePct(minPct);
            setAdvancePct(minPct);
          } else {
            setError('Listing not found');
          }
        }

        // Fetch compliance state directly via RPC or Client fetcher
        const { data: gates } = await supabase
          .from('compliance_gates')
          .select('*')
          .eq('id', 'GLOBAL_CONFIG')
          .maybeSingle();

        const { data: flags } = await supabase
          .from('feature_flags')
          .select('*')
          .eq('id', 'GLOBAL_FLAGS')
          .maybeSingle();

        const isNodeProd = process.env.NODE_ENV === 'production';
        const canFinalizeProd = gates && 
          gates.company_registered &&
          gates.marketplace_settlement_provider_approved &&
          gates.kyc_provider_connected &&
          gates.legal_tripartite_agreement_signed &&
          gates.gst_tds_pipeline_ready &&
          gates.insurance_or_liability_policy_ready;

        if (isNodeProd) {
          if (!canFinalizeProd) {
            setActiveMode('production_locked');
          } else if (flags?.payments_enabled && !flags?.sandbox_enabled) {
            setActiveMode('production_enabled');
          } else {
            setActiveMode('restricted_beta');
          }
        } else {
          setActiveMode('sandbox');
        }

      } catch (err) {
        console.error('Failed to fetch data:', err);
        setError('Connection error while fetching vehicle details');
      } finally {
        if (!bookingId) {
          setIsLoading(false);
        }
      }
    }
    fetchListingAndCompliance();
  }, [itemId, bookingId]);

  if (!bookingId && (!itemId || !startStr || !endStr)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-6 text-center px-6 bg-surface-base">
        <div className="w-20 h-20 bg-status-warn-bg border border-status-warning-border/20 rounded-[2rem] flex items-center justify-center text-status-warn-text shadow-sm">
          <AlertCircle className="w-10 h-10" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-black text-text-primary tracking-tight">Broken Booking Link</h2>
          <p className="text-sm text-text-secondary font-medium max-w-xs mx-auto">Please select your rental dates again from the listing page to continue.</p>
        </div>
        <Link href="/search" className="bg-brand-primary text-white font-bold px-8 py-3.5 rounded-full hover:bg-brand-hover transition-all active:scale-95 text-sm shadow-md">
          Browse Vehicles
        </Link>
      </div>
    );
  }

  if (isLoading) return <CheckoutSkeleton />;

  if (error || !listing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-6 text-center px-6 bg-surface-base">
        <div className="w-20 h-20 bg-status-danger-bg border border-status-error-border/20 rounded-[2rem] flex items-center justify-center text-status-danger-text shadow-sm">
          <AlertCircle className="w-10 h-10" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-black text-text-primary tracking-tight">{error || 'Vehicle not found'}</h2>
          <p className="text-sm text-text-secondary font-medium max-w-xs mx-auto">The vehicle is no longer available or there was a network error.</p>
        </div>
        <Link href="/search" className="bg-brand-primary text-white font-bold px-8 py-3.5 rounded-full hover:bg-brand-hover transition-all active:scale-95 text-sm shadow-md">
          Back to Search
        </Link>
      </div>
    );
  }

  const isAtomicLock = Boolean(lockedBooking);

  const rentalCost = lockedBooking
    ? Number(lockedBooking.base_rental_paise) / 100
    : quote ? Number(quote.base_rental) : ((listing.price_per_day || 0) * days);

  const platformFee = lockedBooking
    ? Number(lockedBooking.platform_fee_paise) / 100
    : quote ? Number(quote.platform_fee) : Math.round(rentalCost * PRICING_CONFIG.PLATFORM_FEE_RATE);

  const gstAmount = lockedBooking
    ? Number(lockedBooking.gst_paise) / 100
    : quote ? Number(quote.gst) : Math.round(rentalCost * PRICING_CONFIG.GST_RATE);

  const deposit = lockedBooking
    ? Number(lockedBooking.deposit_paise) / 100
    : quote ? Number(quote.deposit) : (listing.security_deposit || 0);

  const tripTotal = lockedBooking
    ? Number(lockedBooking.total_trip_paise) / 100
    : (rentalCost + platformFee + gstAmount);

  const totalInvoiceAmount = lockedBooking
    ? tripTotal + deposit
    : quote ? Number(quote.total_amount) : (rentalCost + platformFee + gstAmount + deposit);

  const totalToday = lockedBooking
    ? (advancePct >= 0.99
        ? totalInvoiceAmount
        : Number(lockedBooking.advance_amount_paise) / 100)
    : quote ? Number(quote.advance_due) : (tripTotal * advancePct + deposit);

  const remainingDue = lockedBooking
    ? (advancePct >= 0.99
        ? 0
        : Number(lockedBooking.balance_handover_paise) / 100)
    : quote ? Number(quote.remaining_due) : (tripTotal * (1 - advancePct));

  const handleBookingSubmit = async () => {
    if (submittingRef.current) return;

    if (isHoldExpired) {
      toast.error('Reservation hold has expired. Please select new dates.');
      return;
    }

    if (!acceptTerms) {
      setTermsError(true);
      if (termsCheckboxRef.current) {
        termsCheckboxRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(() => setTermsError(false), 2000);
      toast.error('Please accept the lease agreement and liability conditions.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    
    try {
      trackEvent('booking_started', {
        listing_id: itemId || lockedBooking?.listing_id,
        amount: rentalCost,
        days: days,
        deposit: deposit,
      });

      let targetBookingId: string;

      if (lockedBooking) {
        targetBookingId = lockedBooking.id;
      } else {
        if (!quote) {
          throw new Error('Pricing quote is not ready yet. Please try again.');
        }

        // 1. Create the booking reservation on the backend
        const booking = await createBooking({
          listingId: itemId!,
          startDate: startStr!,
          endDate: endStr!,
          quoteId: quote.quote_id,
          rentalMode: rentalMode || undefined,
        });
        targetBookingId = booking.id;
      }

      // Write acceptance of liability terms
      await supabase
        .from('liability_acceptances')
        .insert({
          user_id: user?.id,
          booking_intent_id: targetBookingId,
          terms_version: 'v1.0-india'
        });

      // ── SIMULATION BRANCH (Sandbox or Locked Beta) ──
      if (activeMode === 'sandbox' || activeMode === 'restricted_beta') {
        const order = await createOrderAction({
          bookingId: targetBookingId,
          paymentKind: 'ADVANCE',
          advancePct: advancePct
        });

        if (order.error) throw new Error(order.error);

        // Instantly trigger simulated success flow (bypass Checkout SDK)
        const randomId = Math.random().toString(36).substring(2, 10);
        const confirmRes = await confirmPaymentAction({
          bookingId: targetBookingId,
          paymentKind: 'ADVANCE',
          razorpayOrderId: order.id,
          razorpayPaymentId: `pay_sim_${randomId}`,
          razorpaySignature: `sig_sim_${randomId}`,
        });

        if (confirmRes.error) throw new Error(confirmRes.error);

        toast.success('Sandbox Booking Successful!');
        trackEvent('payment_success', { bookingId: targetBookingId, amount: totalToday, mode: 'sandbox' });
        trackEvent('booking_completed', { bookingId: targetBookingId, amount: totalToday, mode: 'sandbox' });
        router.push(`/payment/success?bookingId=${targetBookingId}`);
        return;
      }

      // ── PRODUCTION GATED CHECKOUT ──
      if (activeMode === 'production_locked') {
        throw new Error('Payments are currently locked for compliance setup.');
      }

      // Live Checkout Loader
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        throw new Error('Payment gateway failed to load.');
      }

      const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      if (!razorpayKey) {
        throw new Error('Payment gateway credentials missing.');
      }

      const order = await createOrderAction({
        bookingId: targetBookingId,
        paymentKind: 'ADVANCE',
        advancePct: advancePct
      });

      if (order.error) throw new Error(order.error);

      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.gorentls.com';

      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: order.currency ?? 'INR',
        name: 'GoRentls Escrow',
        description: `Advance Payment for Booking #${targetBookingId}`,
        order_id: order.id,
        callback_url: `${baseUrl}/api/razorpay/callback`,
        redirect: true,
        modal: {
          ondismiss: async () => {
            setIsSubmitting(false);
            submittingRef.current = false;
            toast.error('Payment cancelled.');

            if (targetBookingId && !lockedBooking) {
              try {
                await fetch('/api/payments/cancel-pending', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ bookingId: targetBookingId })
                });
                console.log('[checkout] Booking cancelled on modal dismiss', targetBookingId);
              } catch (err) {
                console.warn('[checkout] Could not cancel pending booking on dismiss', err);
              }
            }
          },
        },
        handler: async function (response: any) {
          // Fallback handler if redirect mode doesn't trigger (e.g. UPI/wallet flows)
          try {
            setIsSubmitting(true);
            const confirmRes = await confirmPaymentAction({
              bookingId: targetBookingId,
              paymentKind: 'ADVANCE',
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });

            if (confirmRes.error) throw new Error(confirmRes.error);
            
            toast.success('Payment verified & booking confirmed!');
            trackEvent('payment_success', { bookingId: targetBookingId, amount: totalToday, mode: 'live' });
            trackEvent('booking_completed', { bookingId: targetBookingId, amount: totalToday, mode: 'live' });
            router.push(`/payment/success?bookingId=${targetBookingId}`);
          } catch (confirmError: any) {
            setSubmitError(confirmError.message);
            toast.error(confirmError.message);
          } finally {
            setIsSubmitting(false);
            submittingRef.current = false;
          }
        },
        prefill: {
          name: user?.fullName || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        theme: {
          color: '#3525CD', // GoRentls premium deep indigo
        },
        config: {
          display: {
            hide: [],
            preferences: { show_default_blocks: true },
          },
        },
      };

      const paymentObject = new (window as any).Razorpay(options);
      paymentObject.open();

    } catch (err: any) {
      setSubmitError(err.message || 'Verification or booking failed');
      trackEvent('payment_failure', { item_id: itemId || lockedBooking?.listing_id, error: err.message || 'Verification or booking failed' });
      toast.error(err.message || 'Error occurred');
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-surface-base pb-24">
      {/* Active Compliance Mode Warning Bar */}
      <div className="w-full select-none sticky top-0 z-50">
        {process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.startsWith('rzp_test_') ? (
          <div className="bg-yellow-500 text-black text-center py-2 px-4 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2">
            <AlertTriangle className="w-4 h-4" /> ⚠ TEST MODE ACTIVE — Sandbox Booking. No real money transaction.
          </div>
        ) : (
          <div className="bg-emerald-600 text-white text-center py-2 px-4 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> ✅ PRODUCTION CHECKOUT ACTIVATED — LIVE SETTLEMENTS ACTIVE
          </div>
        )}
      </div>

      <PageContainer className="py-6 md:py-12 max-w-5xl pb-32 md:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          
          {/* Main Content */}
          <div className="lg:col-span-7 space-y-8">
            {/* 10-Minute Atomic Hold Countdown Banner */}
            {lockedBooking && (
              <div className={`p-5 rounded-2xl flex items-center justify-between gap-4 border shadow-sm ${
                isHoldExpired 
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-100'
              }`}>
                <div className="flex items-center gap-3">
                  <Clock className={`w-6 h-6 shrink-0 ${isHoldExpired ? 'text-rose-600' : 'text-indigo-600 animate-pulse'}`} />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider">
                      {isHoldExpired ? 'Reservation Hold Expired' : 'Inventory Reserved for You'}
                    </div>
                    <p className="text-xs font-medium opacity-90">
                      {isHoldExpired 
                        ? 'Your 10-minute hold window has elapsed. These dates have been released.' 
                        : 'Complete payment to confirm your booking before the hold timer expires.'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className={`text-2xl font-black font-mono tracking-tight ${isHoldExpired ? 'text-rose-600' : 'text-indigo-600'}`}>
                    {isHoldExpired 
                      ? '00:00' 
                      : `${Math.floor((holdSecondsRemaining ?? 0) / 60).toString().padStart(2, '0')}:${((holdSecondsRemaining ?? 0) % 60).toString().padStart(2, '0')}`}
                  </span>
                  <span className="block text-[10px] uppercase font-bold text-text-tertiary">Time Remaining</span>
                </div>
              </div>
            )}

            {isHoldExpired && (
              <div className="p-8 rounded-3xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-center space-y-4">
                <AlertTriangle className="w-12 h-12 text-rose-600 mx-auto" />
                <h3 className="text-2xl font-black text-rose-900 dark:text-rose-100">Reservation Hold Expired</h3>
                <p className="text-sm text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                  The 10-minute temporary inventory hold has expired and the dates were released back to the availability pool.
                </p>
                <Link
                  href={`/listings/${lockedBooking?.listing_id || itemId}`}
                  className="inline-flex items-center justify-center px-6 py-3 rounded-full bg-brand-600 hover:bg-brand-500 text-white font-bold text-sm shadow-md transition-all cursor-pointer"
                >
                  Select New Dates on Listing
                </Link>
              </div>
            )}

            <div className="space-y-1">
              <h1 className="text-3xl font-black text-text-primary tracking-tight md:text-4xl">Review & Reserve</h1>
              <p className="text-sm font-semibold text-text-secondary">Secured by GoRentls Trusted Escrow System.</p>
            </div>

            {/* Item Card */}
            <div className="bg-surface-lowest rounded-3xl overflow-hidden shadow-md border border-border-subtle/50 transition-all hover:shadow-lg">
              <div className="p-6 md:p-8 flex flex-col sm:flex-row gap-6 md:gap-8">
                <div className="w-full sm:w-28 h-28 rounded-2xl overflow-hidden bg-surface-subtle flex-shrink-0 relative shadow-inner">
                  <Image 
                    src={listing.listing_images?.[0]?.image_url || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=400&q=80'} 
                    alt={listing.title} 
                    fill
                    sizes="(max-width: 640px) 100vw, 112px"
                    priority={true}
                    placeholder="blur"
                    blurDataURL="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9IiNGM0Y0RjYiLz48L3N2Zz4="
                    className="object-cover transition-opacity duration-300 hover:opacity-95"
                  />
                </div>
                <div className="flex-1 space-y-4 min-w-0">
                  <div>
                    <h2 className="text-xl font-bold text-text-primary leading-snug tracking-tight truncate">{listing.title}</h2>
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <div className="flex items-center gap-1.5 text-text-secondary text-sm font-medium">
                        <MapPin className="w-4 h-4 text-brand-primary" />
                        <span className="truncate">{listing.stores?.store_city || 'Hyderabad'}</span>
                      </div>
                      {rentalMode === 'WITH_DRIVER' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-xs font-bold border border-purple-200 dark:border-purple-800">
                          <UserCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span>With Driver</span>
                        </span>
                      )}
                      {rentalMode === 'SELF_DRIVE' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-bold border border-blue-200 dark:border-blue-800">
                          <Car className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Self Drive</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 pt-4 border-t border-border-subtle/40">
                    <div className="w-9 h-9 rounded-xl bg-brand-selected flex items-center justify-center text-brand-primary font-black text-xs border border-brand-selected-border/30">
                      {listing.stores?.store_name?.[0] || 'O'}
                    </div>
                    <div>
                      <p className="text-[9px] text-text-muted uppercase tracking-[0.15em] font-black">Provided by</p>
                      <p className="text-sm font-bold text-text-primary flex items-center gap-1">
                        {listing.stores?.store_name || 'Verified Owner'}
                        <CheckCircle2 className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dates Grid */}
              <div className="grid grid-cols-2 border-t border-border-subtle/40 bg-surface-subtle/20">
                <div className="p-6 md:p-8 border-r border-border-subtle/40">
                  <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-1">Pickup Vehicle</p>
                  <p className="text-base font-bold text-text-primary">
                    {startDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
                <div className="p-6 md:p-8">
                  <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-1">Return Vehicle</p>
                  <p className="text-base font-bold text-text-primary">
                    {endDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
              </div>

              {rentalMode === 'WITH_DRIVER' && (listing.driver_notes || listing.driverNotes) && (
                <div className="p-4 border-t border-border-subtle/40 bg-purple-50/50 dark:bg-purple-950/20 text-xs text-purple-900 dark:text-purple-200 flex items-start gap-2">
                  <UserCheck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Driver Guidelines:</span>{' '}
                    <span>{listing.driver_notes || listing.driverNotes}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Escrow/Trust Card */}
            <div className="bg-brand-primary rounded-[2rem] p-8 md:p-10 text-white shadow-xl shadow-brand-500/10 relative overflow-hidden group">
              <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-64 h-64 bg-white/10 rounded-full blur-3xl transition-transform duration-slow group-hover:scale-110" />
              <div className="relative z-10 flex items-start gap-5">
                <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center flex-shrink-0 backdrop-blur-lg border border-white/20 shadow-lg">
                  <ShieldCheck className="w-8 h-8 text-white" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-black text-lg tracking-tight">Escrow Safeguard Enabled</h4>
                  <p className="text-xs text-indigo-100 leading-relaxed font-medium">
                    Payments are locked securely in compliance-verified holding rails. Platform acts strictly as a neutral intermediary under Indian IT Act regulations. Payout releases occur only after dispute-windows clear.
                  </p>
                </div>
              </div>
            </div>

            {/* Renter compliance checklist */}
            <div className="bg-surface-lowest rounded-3xl p-6 md:p-8 border border-border-subtle/50 shadow-md space-y-6">
              <h3 className="text-xl font-bold text-text-primary tracking-tight">{listing?.city || 'India'} Intermediary Safe Harbor Consent</h3>
              <p className="text-xs text-text-secondary leading-relaxed font-medium">
                GoRentls operates strictly as an intermediary under Section 79 of the Information Technology Act. We provide automated escrow-based safety holds. By proceeding, you confirm compliance with the terms below.
              </p>

              <div className="space-y-4">
                {[
                  'I will perform structural handover inspection before marking items "In Use".',
                  'I acknowledge that failure to return the item on time triggers auto-billing of late fees.',
                  'I accept that security deposit holds are strictly managed under standard dispute windows.',
                ].map((text, idx) => (
                  <div key={idx} className="flex gap-3 text-xs text-text-secondary font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{text}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Booking advance details */}
            <div className="bg-surface-lowest rounded-3xl p-6 md:p-8 border border-border-subtle/50 shadow-md space-y-6">
              <h3 className="text-xl font-bold text-text-primary tracking-tight">Flexible Payment Options</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { pct: minAdvancePct, label: `Pay ${Math.round(minAdvancePct * 100)}% Booking Advance`, desc: 'Secure booking immediately, pay balance at pickup' },
                  { pct: 1.0, label: 'Pay 100% Full Payment', desc: 'Settle everything today for faster handover' }
                ].map((opt) => {
                  const isSelected = advancePct === opt.pct;
                  const nowAmount = (rentalCost + platformFee + gstAmount) * opt.pct + deposit;
                  const laterAmount = (rentalCost + platformFee + gstAmount) * (1 - opt.pct);
                  return (
                    <button
                      key={opt.pct}
                      type="button"
                      onClick={() => {
                        setAdvancePct(opt.pct);
                        trackEvent('booking_intent', { advance_percent: opt.pct });
                      }}
                      className={`flex flex-col items-start text-left p-5 rounded-2xl border-2 transition-all hover:scale-[1.01] ${
                        isSelected 
                          ? 'border-brand-primary bg-brand-selected/20 dark:bg-brand-950/10' 
                          : 'border-border-subtle hover:border-border-strong bg-surface-lowest'
                      }`}
                    >
                      <span className={`text-xs font-black uppercase tracking-wider ${isSelected ? 'text-brand-primary' : 'text-text-secondary'}`}>{opt.label}</span>
                      <span className="text-xs text-text-tertiary font-medium mt-1 leading-normal">{opt.desc}</span>
                      <span className="text-xs font-semibold text-indigo-600 mt-1 whitespace-nowrap">₹{'\u00A0'}{Math.round(nowAmount)} now</span>
                      <span className="text-xs text-slate-400 mt-0.5 whitespace-nowrap">₹{'\u00A0'}{Math.round(laterAmount)} later</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Legal Tripartite Lease Consent (Correction 5) */}
            <div
              ref={termsCheckboxRef}
              className={`rounded-2xl p-4 bg-white dark:bg-slate-800 transition-all duration-200 ${
                termsError
                  ? 'ring-2 ring-red-500 border border-red-500'
                  : 'border border-slate-200 dark:border-slate-700'
              }`}
              style={termsError ? { animation: 'shake 0.5s ease-in-out' } : undefined}
            >
              <h3 className="text-lg font-bold text-text-primary mb-3">Legal Terms & Liability Acknowledgement</h3>
              <div 
                onClick={() => {
                  setAcceptTerms(!acceptTerms);
                  if (!acceptTerms) setTermsError(false);
                }}
                className="flex gap-3 items-start cursor-pointer group select-none"
                role="checkbox"
                aria-checked={acceptTerms}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setAcceptTerms(!acceptTerms);
                    if (!acceptTerms) setTermsError(false);
                  }
                }}
              >
                <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                  acceptTerms 
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' 
                    : termsError 
                      ? 'border-red-500 bg-red-500/10' 
                      : 'border-slate-300 dark:border-slate-600 hover:border-indigo-500 bg-surface-lowest'
                }`}>
                  {acceptTerms && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={acceptTerms}
                  onChange={(e) => {
                    setAcceptTerms(e.target.checked);
                    if (e.target.checked) setTermsError(false);
                  }}
                  tabIndex={-1}
                />
                <span className={`text-xs font-medium leading-relaxed ${
                  termsError ? 'text-red-500' : 'text-text-secondary'
                }`}>
                  I accept the Digital P2P Lease terms. I acknowledge that GoRentls acts strictly as a payment facilitator and intermediary under the IT Act, and is not liable for any asset damages, theft, or wear. I consent to secure identity verification matching my booking profile.
                </span>
              </div>
              {termsError && (
                <p className="text-red-500 text-xs font-semibold mt-1">⚠ You must accept the terms to proceed.</p>
              )}
            </div>
          </div>

          {/* Right sidebar summary */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-24">
              <div className="bg-surface-lowest rounded-3xl border border-border-subtle/50 shadow-md p-6 md:p-8 space-y-6">
                <h3 className="text-xl font-bold text-text-primary tracking-tight">Invoice Summary</h3>

                <div className="space-y-4">
                  <div className="flex justify-between text-xs font-bold text-text-secondary uppercase tracking-wider">
                    <span>
                      Rental ({days} days)
                      {rentalMode === 'WITH_DRIVER' && ' • With Driver'}
                      {rentalMode === 'SELF_DRIVE' && ' • Self Drive'}
                    </span>
                    <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(rentalCost)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold text-text-secondary uppercase tracking-wider">
                    <span>Platform Protection Fee (5%)</span>
                    <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(platformFee)}</span>
                  </div>
                  {gstAmount > 0 && (
                    <div className="flex justify-between text-xs font-bold text-text-secondary uppercase tracking-wider">
                      <span>GST ({(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%)</span>
                      <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(gstAmount)}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-2 border-t border-border-subtle/50 font-bold text-text-primary text-sm">
                    <span>Trip Total</span>
                    <span className="text-base font-black text-text-primary">{formatCurrency(tripTotal)}</span>
                  </div>

                  {/* Emerald Refundable Security Deposit Trust Badge */}
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div>
                        <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 block">Refundable Security Deposit</span>
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400">100% refunded after safe return</span>
                      </div>
                    </div>
                    <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                      {deposit > 0 ? formatCurrency(deposit) : '₹0'}
                    </span>
                  </div>
                  
                  <div className="pt-6 border-t border-border-subtle/40">
                    <div className="flex justify-between text-text-secondary text-xs font-semibold mb-2">
                      <span>Total Invoice Amount:</span>
                      <span className="font-sans whitespace-nowrap">{formatCurrency(totalInvoiceAmount)}</span>
                    </div>
                    <div className="flex justify-between text-text-secondary text-xs font-semibold mb-6">
                      <span>Balance Due at Handover:</span>
                      <span className="font-sans whitespace-nowrap font-bold text-text-primary">{formatCurrency(remainingDue)}</span>
                    </div>
                    
                    <div className="mb-6 p-4 bg-surface-subtle border border-border-subtle rounded-2xl">
                      <p className="text-xs font-bold text-text-muted uppercase tracking-[0.2em] mb-1">Payable Now (Advance + Deposit)</p>
                      <p className="text-3xl font-black text-brand-primary tracking-tight font-sans whitespace-nowrap">{formatCurrency(totalToday)}</p>
                    </div>

                    {/* Trust Notice Warning copy */}
                    {activeMode !== 'production_enabled' && (
                      <div className="mb-6 p-4 bg-status-warn-bg border border-status-warning-border/40 rounded-xl flex gap-3 text-status-warn-text text-[11px] font-bold">
                        <Info className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>Note: Active payment environment is running in Sandbox simulation mode. Production gateway checkouts are blocked.</span>
                      </div>
                    )}

                    {submitError && (
                      <div className="mb-6 p-4 bg-status-danger-bg border border-status-error-border rounded-xl flex gap-3 text-status-danger-text text-xs font-bold animate-in fade-in slide-in-from-top-2">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <span>{submitError}</span>
                      </div>
                    )}

                    {quoteError && (
                      <div className="mb-6 p-4 bg-status-danger-bg border border-status-error-border rounded-xl flex gap-3 text-status-danger-text text-xs font-bold animate-in fade-in slide-in-from-top-2">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <span>{quoteError}</span>
                      </div>
                    )}

                    {/* Desktop Primary Submission CTA Button */}
                    <div className="pt-2">
                      {isHoldExpired ? (
                        <button 
                          disabled
                          className="w-full h-14 bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-full font-black text-base cursor-not-allowed flex items-center justify-center gap-2 border border-rose-300 dark:border-rose-800"
                        >
                          <AlertTriangle className="w-5 h-5" />
                          <span>Reservation Hold Expired</span>
                        </button>
                      ) : activeMode === 'production_locked' ? (
                        <button 
                          disabled
                          className="w-full h-14 bg-slate-200 text-slate-400 rounded-full font-black text-base cursor-not-allowed flex items-center justify-center gap-2 border border-slate-300"
                        >
                          <Lock className="w-4 h-4" />
                          <span>Payments Disabled</span>
                        </button>
                      ) : activeMode === 'production_enabled' ? (
                        <button 
                          onClick={handleBookingSubmit}
                          disabled={isSubmitting}
                          className="w-full h-14 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-full font-black text-base transition-all flex items-center justify-center gap-2 shadow-lg active:scale-[0.98]"
                        >
                          {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Lock className="w-4 h-4" /> <span>Pay {formatCurrency(totalToday)} Now 🔒</span></>}
                        </button>
                      ) : (
                        <button 
                          onClick={handleBookingSubmit}
                          disabled={isSubmitting}
                          className="w-full h-14 bg-amber-500 hover:bg-amber-600 disabled:bg-amber-200 text-slate-950 rounded-full font-black text-base transition-all flex items-center justify-center gap-2 shadow-lg active:scale-[0.98]"
                        >
                          {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <span>🧪 Pay {formatCurrency(totalToday)} (Test Mode) 🔒</span>}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* WhatsApp Support Entry Point */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-500 rounded-2xl flex items-center justify-center text-white shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-emerald-950 tracking-tight">WhatsApp Support</h5>
                    <p className="text-[10px] text-emerald-800 font-semibold mt-0.5">Instant help for Hyderabad users</p>
                  </div>
                </div>
                <a 
                  href="https://wa.me/919491484248" 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-full transition-all"
                >
                   Chat Now
                </a>
              </div>
            </div>
          </div>
      </PageContainer>

      {!isInputFocused && !quoteError && (
        <div className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-surface-lowest/95 backdrop-blur-md border-t border-border-subtle/80 p-4 pb-safe shadow-[0_-8px_30px_rgba(11,28,48,0.08)] flex items-center justify-between animate-in slide-in-from-bottom duration-200">
          <div>
            <p className="text-[9px] font-black text-text-muted uppercase tracking-wider">Due Today</p>
            <p className="text-xl font-black text-brand-primary font-sans">{formatCurrency(totalToday)}</p>
          </div>
          {isHoldExpired ? (
            <button
              disabled
              className="px-6 py-3.5 bg-rose-100 text-rose-600 font-bold rounded-full text-xs cursor-not-allowed min-h-[44px] flex items-center justify-center"
            >
              Hold Expired
            </button>
          ) : (
            <button
              onClick={() => {
                if (!acceptTerms) {
                  setTermsError(true);
                  if (termsCheckboxRef.current) {
                    termsCheckboxRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                  setTimeout(() => setTermsError(false), 2000);
                  toast.error('Please accept the lease agreement and liability conditions.');
                  return;
                }
                setIsMobileDrawerOpen(true);
              }}
              className="px-6 py-3.5 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-full text-xs transition-all active:scale-95 shadow-md shadow-brand-600/10 min-h-[44px] flex items-center justify-center cursor-pointer"
            >
              Review & Pay
            </button>
          )}
        </div>
      )}

      {/* MOBILE BOTTOM SHEET MODAL */}
      {isMobileDrawerOpen && (
        <>
          <div 
            onClick={() => setIsMobileDrawerOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm transition-opacity duration-300"
          />

          <div className="fixed bottom-0 left-0 right-0 z-50 max-h-[85vh] bg-surface-lowest rounded-t-[2.5rem] border-t border-border-subtle p-6 pb-safe shadow-[0_-15px_40px_rgba(11,28,48,0.15)] flex flex-col transition-transform duration-300 animate-in slide-in-from-bottom duration-300">
            <div className="flex justify-between items-center pb-4 border-b border-border-subtle/40">
              <h3 className="text-lg font-black text-text-primary">Booking Invoice Details</h3>
              <button
                ref={closeBtnRef}
                onClick={() => setIsMobileDrawerOpen(false)}
                className="p-2 rounded-full hover:bg-surface-subtle font-bold text-xs text-text-secondary transition-colors"
                aria-label="Close invoice details"
              >
                ✕ Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1 text-sm font-medium">
              
              <div className="space-y-3.5">
                <div className="flex justify-between text-text-secondary text-xs uppercase tracking-wider font-bold">
                  <span>
                    Rental ({days} days)
                    {rentalMode === 'WITH_DRIVER' && ' • With Driver'}
                    {rentalMode === 'SELF_DRIVE' && ' • Self Drive'}
                  </span>
                  <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(rentalCost)}</span>
                </div>
                <div className="flex justify-between text-text-secondary text-xs uppercase tracking-wider font-bold">
                  <span>GST ({(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%)</span>
                  <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(gstAmount)}</span>
                </div>
                <div className="flex justify-between text-text-secondary text-xs uppercase tracking-wider font-bold">
                  <span>Platform Fee ({(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)</span>
                  <span className="text-text-primary font-sans whitespace-nowrap">{formatCurrency(platformFee)}</span>
                </div>
                <div className="flex justify-between text-brand-primary text-xs uppercase tracking-wider font-black bg-brand-selected/60 p-3 rounded-lg border border-brand-selected-border/30">
                  <span>Security Deposit Hold</span>
                  <span className="font-sans whitespace-nowrap">{formatCurrency(deposit)}</span>
                </div>
                
                <div className="pt-4 border-t border-border-subtle/40 space-y-2">
                  <div className="flex justify-between text-text-secondary text-xs font-semibold">
                    <span>Total Invoice Amount:</span>
                    <span className="font-sans whitespace-nowrap">{formatCurrency(rentalCost + platformFee + gstAmount + deposit)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary text-xs font-semibold">
                    <span>Payable at Handover ({Math.round((1-advancePct)*100)}%):</span>
                    <span className="font-sans whitespace-nowrap">{formatCurrency(remainingDue)}</span>
                  </div>
                  
                  <div className="p-4 bg-surface-subtle border border-border-subtle rounded-xl text-center">
                    <p className="text-xs font-bold text-text-muted uppercase tracking-[0.2em] mb-1">Due Immediately Today ({Math.round(advancePct*100)}% + Deposit)</p>
                    <p className="text-2xl font-black text-brand-primary tracking-tight font-sans whitespace-nowrap">{formatCurrency(totalToday)}</p>
                  </div>
                </div>
              </div>

              <div 
                onClick={() => setAcceptTerms(!acceptTerms)}
                className="flex gap-3 p-4 bg-surface-subtle/40 border border-border-subtle/50 rounded-2xl cursor-pointer select-none group"
                role="checkbox"
                aria-checked={acceptTerms}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setAcceptTerms(!acceptTerms);
                  }
                }}
              >
                <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                  acceptTerms 
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' 
                    : 'border-slate-300 dark:border-slate-600 hover:border-indigo-500 bg-surface-lowest'
                }`}>
                  {acceptTerms && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <input 
                  type="checkbox" 
                  className="sr-only"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  tabIndex={-1}
                />
                <span className="text-xs text-text-secondary font-semibold leading-relaxed">
                  I accept the Digital P2P Lease terms. I acknowledge that GoRentals acts strictly as a neutral payment facilitator under the IT Act, and consent to identity verification matching my profile.
                </span>
              </div>

              {activeMode !== 'production_enabled' && (
                <div className="p-3.5 bg-status-warn-bg border border-status-warning-border/40 rounded-xl flex gap-2.5 text-status-warn-text text-[10px] font-bold">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Note: Payment gateway is in Sandbox simulation mode. Production checkouts are gated.</span>
                </div>
              )}

              {submitError && (
                <div className="p-4 bg-status-danger-bg border border-status-error-border rounded-xl flex gap-3 text-status-danger-text text-xs font-bold">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-border-subtle/40">
              {isHoldExpired ? (
                <button 
                  disabled
                  className="w-full h-14 bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-full font-black text-base cursor-not-allowed flex items-center justify-center gap-2 border border-rose-300 dark:border-rose-800"
                >
                  <AlertTriangle className="w-5 h-5" />
                  <span>Reservation Hold Expired</span>
                </button>
              ) : activeMode === 'production_locked' ? (
                <button 
                  disabled
                  className="w-full h-14 bg-slate-200 text-slate-400 rounded-full font-black text-base cursor-not-allowed flex items-center justify-center gap-2 border border-slate-300"
                >
                  <Lock className="w-4 h-4" />
                  <span>Payments Disabled</span>
                </button>
              ) : activeMode === 'production_enabled' ? (
                <button 
                  onClick={handleBookingSubmit}
                  disabled={isSubmitting}
                  className="w-full h-14 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-full font-black text-base transition-all flex items-center justify-center gap-2 shadow-lg active:scale-[0.98]"
                >
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Lock className="w-4 h-4" /> <span>Pay {formatCurrency(totalToday)} Now 🔒</span></>}
                </button>
              ) : (
                <button 
                  onClick={handleBookingSubmit}
                  disabled={isSubmitting}
                  className="w-full h-14 bg-amber-500 hover:bg-amber-600 disabled:bg-amber-200 text-slate-950 rounded-full font-black text-base transition-all flex items-center justify-center gap-2 shadow-lg active:scale-[0.98]"
                >
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <span>🧪 Pay {formatCurrency(totalToday)} (Test Mode) 🔒</span>}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CheckoutSkeleton() {
  return (
    <div className="min-h-screen bg-surface-base pb-20 animate-pulse">
      <div className="h-20 bg-surface-lowest border-b border-border-subtle" />
      <div className="max-w-5xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 space-y-10">
            <div className="h-12 bg-surface-subtle rounded-2xl w-64" />
            <div className="h-80 bg-surface-lowest rounded-[3rem]" />
          </div>
          <div className="lg:col-span-5">
            <div className="h-[600px] bg-surface-lowest rounded-[3rem]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <CheckoutContent />
    </Suspense>
  );
}
