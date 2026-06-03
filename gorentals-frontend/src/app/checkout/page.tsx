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
  Calendar,
  AlertCircle,
  Loader2,
  Zap
} from 'lucide-react';
import { getListing } from '@/services/listings';
import { createBooking } from '@/services/bookings';
import type { Listing } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { PRICING_CONFIG } from '@/lib/pricing';
import { toast } from 'react-hot-toast';
import { createOrderAction, confirmPaymentAction } from '@/app/actions/payments';
import { PageContainer } from '@/components/layout/PageContainer';
import { supabase } from '@/lib/supabase';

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
  const { user } = useAuth();

  const itemId   = params.get('item');
  const startStr = params.get('start');
  const endStr   = params.get('end');

  const [listing, setListing] = useState<Listing | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  
  const submittingRef = useRef(false);

  // Parse dates
  const startDate = startStr ? new Date(startStr) : null;
  const endDate   = endStr   ? new Date(endStr)   : null;
  const days = startDate && endDate
    ? Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / 86400000))
    : 0;

  useEffect(() => {
    if (!user && !isLoading) {
      const returnUrl = encodeURIComponent(`/checkout?item=${itemId}&start=${startStr}&end=${endStr}`);
      router.push(`/login?redirect=${returnUrl}`);
    }
  }, [user, isLoading, itemId, startStr, endStr, router]);

  useEffect(() => {
    if (!itemId) { 
      setError('Invalid booking parameters');
      setIsLoading(false); 
      return; 
    }

    async function fetchListing() {
      try {
        setIsLoading(true);
        const data = await getListing(itemId as string);
        if (data) {
          setListing(data);
        } else {
          setError('Listing not found');
        }
      } catch (err) {
        console.error('Failed to fetch listing:', err);
        setError('Connection error while fetching gear details');
      } finally {
        setIsLoading(false);
      }
    }
    fetchListing();
  }, [itemId]);

  if (!itemId || !startStr || !endStr) {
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
          Browse Marketplace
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
          <h2 className="text-2xl font-black text-text-primary tracking-tight">{error || 'Gear not found'}</h2>
          <p className="text-sm text-text-secondary font-medium max-w-xs mx-auto">The item you are trying to book is no longer available or there was a network error.</p>
        </div>
        <Link href="/search" className="bg-brand-primary text-white font-bold px-8 py-3.5 rounded-full hover:bg-brand-hover transition-all active:scale-95 text-sm shadow-md">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  const rentalCost   = (listing.price_per_day || 0) * days;
  const platformFee  = Math.round(rentalCost * PRICING_CONFIG.PLATFORM_FEE_RATE);
  const deposit      = listing.security_deposit || 0;
  const totalToday   = rentalCost + platformFee + deposit;

  const handleBookingSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    
    try {
      // 1. Create the booking reservation on the backend
      const booking = await createBooking({
        listingId: itemId,
        startDate: startStr,
        endDate: endStr,
        totalDays: days,
        rentalAmount: rentalCost,
        securityDeposit: deposit,
        totalAmount: totalToday,
      });
      
      // 2. Load Razorpay Web SDK
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        throw new Error(
          'Payment gateway failed to load. Check your internet connection and try again.'
        );
      }

      // 3. Retrieve and validate Razorpay Key
      const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      if (!razorpayKey || razorpayKey.trim() === '' || razorpayKey === 'rzp_test_YOUR_KEY_ID_HERE') {
        throw new Error(
          'Payment system is not configured. Please contact support. (Error: missing payment key)'
        );
      }

      // 4. Create a payment order via backend API
      let order = await createOrderAction({
        bookingId: booking.id,
        paymentKind: 'ADVANCE',
      });

      if (order.error === 'SESSION_EXPIRED') {
        console.warn('[checkout] Stale token detected during order creation, attempting client-side refresh...');
        const { data: { session }, error: refreshError } = await supabase.auth.getSession();
        
        if (session && !refreshError) {
          const Cookies = (await import('js-cookie')).default;
          Cookies.set('gorentals_token', session.access_token, {
            expires: 7,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/'
          });
          
          console.info('[checkout] Cookie token refreshed, retrying createOrderAction...');
          order = await createOrderAction({
            bookingId: booking.id,
            paymentKind: 'ADVANCE',
          });
        } else {
          throw new Error('Your session has expired. Please refresh the page and sign in again.');
        }
      }

      if (order.error) {
        throw new Error(order.error);
      }

      // 5. Build Razorpay checkout overlay options
      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: order.currency ?? 'INR',
        name: 'GoRentls Escrow',
        description: `Advance Payment for Booking #${booking.id}`,
        order_id: order.id,
        modal: {
          ondismiss: () => {
            setIsSubmitting(false);
            submittingRef.current = false;
            toast.error('Payment cancelled. You can complete this payment later from your dashboard.');
          },
        },
        handler: async function (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
          try {
            setIsSubmitting(true);
            
            // 6. Confirm and verify payment on the backend
            let confirmRes = await confirmPaymentAction({
              bookingId: booking.id,
              paymentKind: 'ADVANCE',
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });

            if (confirmRes.error === 'SESSION_EXPIRED') {
              console.warn('[checkout] Session expired during payment verification, attempting client-side refresh...');
              const { data: { session }, error: refreshError } = await supabase.auth.getSession();
              
              if (session && !refreshError) {
                const Cookies = (await import('js-cookie')).default;
                Cookies.set('gorentals_token', session.access_token, {
                  expires: 7,
                  sameSite: 'lax',
                  secure: process.env.NODE_ENV === 'production',
                  path: '/'
                });
                
                console.info('[checkout] Cookie token refreshed, retrying confirmPaymentAction...');
                confirmRes = await confirmPaymentAction({
                  bookingId: booking.id,
                  paymentKind: 'ADVANCE',
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                });
              } else {
                throw new Error('Your session has expired. Please contact support to manually verify your payment.');
              }
            }

            if (confirmRes.error) {
              throw new Error(confirmRes.error);
            }
            
            toast.success('Payment verified & booking confirmed!');
            router.push(`/payment/success?bookingId=${booking.id}`);
          } catch (confirmError: any) {
            const msg = confirmError.message || 'Payment verification failed';
            setSubmitError(msg);
            toast.error(msg);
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

      paymentObject.on('payment.failed', function (response: any) {
        const errorDesc = response.error?.description || 'Payment transaction failed';
        setSubmitError(errorDesc);
        toast.error(errorDesc);
        setIsSubmitting(false);
        submittingRef.current = false;
      });

      paymentObject.open();

    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Booking or payment initiation failed';
      setSubmitError(msg);
      toast.error(msg);
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-surface-base pb-24">
      {/* Navigation Header */}
      <div className="bg-surface-lowest/80 backdrop-blur-md border-b border-border-subtle/30 sticky top-0 z-45 hidden md:block">
        <div className="max-w-5xl mx-auto px-6 h-20 flex items-center justify-between">
          <Link href={`/book?id=${itemId}&start=${startStr}&end=${endStr}`} className="flex items-center gap-2 text-text-secondary hover:text-brand-primary transition-colors group font-bold text-xs uppercase tracking-widest">
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Booking options</span>
          </Link>
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-brand-primary text-white text-[10px] font-black flex items-center justify-center shadow-md shadow-brand-500/10">1</div>
              <span className="text-[10px] font-black text-text-primary uppercase tracking-widest">Review</span>
            </div>
            <div className="w-12 h-px bg-border-subtle/50" />
            <div className="flex items-center gap-2 opacity-40">
              <div className="w-7 h-7 rounded-full bg-surface-subtle border border-border-subtle/50 text-text-muted text-[10px] font-black flex items-center justify-center">2</div>
              <span className="text-[10px] font-black text-text-muted uppercase tracking-widest">Done</span>
            </div>
          </div>
        </div>
      </div>

      <PageContainer className="py-6 md:py-12 max-w-5xl pb-32 md:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          
          {/* Main Content */}
          <div className="lg:col-span-7 space-y-8">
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
                    priority={true} // Forces immediate prioritization of critical visual fold data
                    placeholder="blur"
                    blurDataURL="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9IiNGM0Y0RjYiLz48L3N2Zz4="
                    className="object-cover transition-opacity duration-300 hover:opacity-95"
                  />
                </div>
                <div className="flex-1 space-y-4 min-w-0">
                  <div>
                    <h2 className="text-xl font-bold text-text-primary leading-snug tracking-tight truncate">{listing.title}</h2>
                    <div className="flex items-center gap-1.5 text-text-secondary text-sm mt-2 font-medium">
                      <MapPin className="w-4 h-4 text-brand-primary" />
                      <span className="truncate">{listing.stores?.store_city || 'Location shared on pickup'}</span>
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
                  <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-1">Pick up gear</p>
                  <p className="text-base font-bold text-text-primary">
                    {startDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
                <div className="p-6 md:p-8">
                  <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-1">Return gear</p>
                  <p className="text-base font-bold text-text-primary">
                    {endDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
              </div>
            </div>

            {/* Escrow/Trust Card */}
            <div className="bg-brand-primary rounded-[2rem] p-8 md:p-10 text-white shadow-xl shadow-brand-500/10 relative overflow-hidden group">
              <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-64 h-64 bg-white/10 rounded-full blur-3xl transition-transform duration-slow group-hover:scale-110" />
              <div className="relative z-10 flex items-start gap-5">
                <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center flex-shrink-0 backdrop-blur-lg border border-white/20 shadow-lg">
                  <ShieldCheck className="w-8 h-8 text-white" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-black text-lg tracking-tight">Active Protection Enabled</h4>
                  <p className="text-xs text-indigo-100 leading-relaxed font-medium">
                    Your payment is held in a secure escrow. Funds are only released to the owner after you pick up and verify the gear. Complete 100% money-back guarantee if the item is not as described.
                  </p>
                </div>
              </div>
            </div>

            {/* Cancellation Policy */}
            <div className="bg-surface-lowest rounded-3xl border border-border-subtle/50 p-6 md:p-8 shadow-md">
              <h3 className="text-lg font-bold text-text-primary mb-6 flex items-center gap-3">
                <div className="w-8 h-8 bg-brand-selected border border-brand-selected-border/20 rounded-xl flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-brand-primary" />
                </div>
                Fair Cancellation Policy
              </h3>
              <div className="space-y-4">
                <div className="flex gap-3.5">
                  <div className="w-6 h-6 rounded-full bg-status-success-bg flex items-center justify-center text-status-success-text shrink-0 mt-0.5 border border-status-success-border/10">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </div>
                  <p className="text-sm text-text-secondary font-medium leading-relaxed">
                    <strong className="text-text-primary">Full refund</strong> if cancelled more than 24 hours before pickup time.
                  </p>
                </div>
                <div className="flex gap-3.5">
                  <div className="w-6 h-6 rounded-full bg-status-warning-bg flex items-center justify-center text-status-warning-text shrink-0 mt-0.5 border border-status-warning-border/10">
                    <Info className="w-3.5 h-3.5" />
                  </div>
                  <p className="text-sm text-text-secondary font-medium leading-relaxed">
                    <strong className="text-text-primary">50% refund</strong> if cancelled within 24 hours of pickup.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar / Price Sticky */}
          {/* Hardened against Cumulative Layout Shift (CLS) using layout boundaries */}
          <div className="lg:col-span-5 min-h-[520px] w-full contain-intrinsic-size-[520px]">
            <div className="sticky top-28 space-y-6 animate-in fade-in duration-200">
              <div className="bg-surface-lowest rounded-[2.5rem] p-8 md:p-10 shadow-lg border border-border-subtle/50">
                <h3 className="text-xl font-black text-text-primary mb-8 tracking-tight">Booking Summary</h3>
                
                <div className="space-y-5">
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                    <span>Rental ({days} days)</span>
                    <span className="text-text-primary">{formatCurrency(rentalCost)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                    <span>Service Fee ({(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)</span>
                    <span className="text-text-primary">{formatCurrency(platformFee)}</span>
                  </div>
                  <div className="flex justify-between text-brand-primary font-black text-xs uppercase tracking-wider bg-brand-selected/60 p-4 rounded-xl border border-brand-selected-border/30 shadow-inner">
                    <span className="flex items-center gap-1.5">
                      Refundable Deposit
                      <Info className="w-3.5 h-3.5 opacity-55" />
                    </span>
                    <span>{formatCurrency(deposit)}</span>
                  </div>
                  
                  <div className="pt-8 mt-4 border-t border-border-subtle/40">
                    <div className="mb-6">
                      <p className="text-[9px] font-black text-text-muted uppercase tracking-[0.2em] mb-1">Total amount due</p>
                      <p className="text-4xl font-black text-text-primary tracking-tight">{formatCurrency(totalToday)}</p>
                    </div>

                    {submitError && (
                      <div className="mb-6 p-4 bg-status-danger-bg border border-status-error-border rounded-xl flex gap-3 text-status-danger-text text-xs font-bold animate-in fade-in slide-in-from-top-2">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <span>{submitError}</span>
                      </div>
                    )}
                    
                    <button 
                      onClick={handleBookingSubmit}
                      disabled={isSubmitting}
                      className="w-full h-16 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-full font-black text-base transition-all flex items-center justify-center gap-2 shadow-xl shadow-brand-500/10 active:scale-[0.98] group"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <>
                          <span>Reserve Now</span>
                          <Zap className="w-4 h-4 group-hover:scale-125 transition-transform fill-white text-white" />
                        </>
                      )}
                    </button>
                    <p className="text-center text-[9px] text-text-muted uppercase tracking-[0.25em] font-black mt-6">
                      Payment secured via <span className="text-text-primary font-black">Razorpay</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Secure Transaction Info */}
              <div className="flex items-center justify-center gap-2 text-[9px] font-black text-text-muted uppercase tracking-[0.2em]">
                <Lock className="w-3.5 h-3.5" />
                Military-grade SSL Encryption
              </div>
            </div>
          </div>

        </div>
      </PageContainer>

      {/* Mobile Sticky CTA */}
      <div className="fixed bottom-6 left-4 right-4 bg-surface-lowest/90 backdrop-blur-md border border-border-subtle/50 rounded-3xl p-4 z-50 shadow-[0_10px_30px_rgba(0,0,0,0.08)] lg:hidden safe-bottom">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-0.5">Total due</p>
            <p className="text-xl font-black text-text-primary tracking-tight">{formatCurrency(totalToday)}</p>
          </div>
          <button 
            onClick={handleBookingSubmit}
            disabled={isSubmitting}
            className="h-12 px-6 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-full font-black text-xs shadow-lg shadow-brand-500/20 active:scale-95 touch-target flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <span>Pay Deposit</span>
                <Zap className="w-4 h-4 fill-white text-white" />
              </>
            )}
          </button>
        </div>
      </div>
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
            <div className="h-48 bg-brand-selected rounded-[3rem]" />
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
