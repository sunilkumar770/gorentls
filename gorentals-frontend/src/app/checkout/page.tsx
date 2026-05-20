'use client';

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
  ArrowRight,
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
import { toast } from 'react-hot-toast';
import { createOrderAction, confirmPaymentAction } from '@/app/actions/payments';
import { PageContainer } from '@/components/layout/PageContainer';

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
  const [step, setStep] = useState<'review' | 'confirmed'>('review');
  const [bookingId, setBookingId] = useState<string | null>(null);
  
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
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-6 text-center px-4 bg-surface-subtle">
        <div className="w-24 h-24 bg-status-warn-bg border border-status-warning-border/20 rounded-3xl flex items-center justify-center text-status-warn-text shadow-sm">
          <AlertCircle className="w-12 h-12" />
        </div>
        <div className="space-y-2">
          <h2 className="text-3xl font-black text-text-primary tracking-tight">Broken booking link</h2>
          <p className="text-text-secondary font-medium max-w-xs mx-auto">Please select your rental dates again from the listing page to continue.</p>
        </div>
        <Link href="/search" className="bg-brand-primary text-white font-bold px-10 py-4 rounded-2xl hover:bg-brand-hover transition-all active:scale-95 text-sm shadow-xl shadow-brand-500/10">
          Browse marketplace
        </Link>
      </div>
    );
  }

  if (isLoading) return <CheckoutSkeleton />;

  if (error || !listing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-6 text-center px-4 bg-surface-subtle">
        <div className="w-24 h-24 bg-status-danger-bg border border-status-error-border/20 rounded-3xl flex items-center justify-center text-status-danger-text shadow-sm">
          <AlertCircle className="w-12 h-12" />
        </div>
        <div className="space-y-2">
          <h2 className="text-3xl font-black text-text-primary tracking-tight">{error || 'Gear not found'}</h2>
          <p className="text-text-secondary font-medium max-w-xs mx-auto">The item you are trying to book is no longer available or there was a network error.</p>
        </div>
        <Link href="/search" className="bg-brand-primary text-white font-bold px-10 py-4 rounded-2xl hover:bg-brand-hover transition-all active:scale-95 text-sm shadow-xl shadow-brand-500/10">
          Back to marketplace
        </Link>
      </div>
    );
  }

  const rentalCost   = (listing.price_per_day || 0) * days;
  const platformFee  = Math.round(rentalCost * 0.1); // Using 10% for service fee consistency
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
      
      setBookingId(booking.id);
      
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
      const order = await createOrderAction({
        bookingId: booking.id,
        paymentKind: 'ADVANCE',
      });

      // 5. Build Razorpay checkout overlay options
      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: order.currency ?? 'INR',
        name: 'GoRentals Escrow',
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
            await confirmPaymentAction({
              bookingId: booking.id,
              paymentKind: 'ADVANCE',
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            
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
          color: '#4F46E5', // GoRentals premium brand indigo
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
    <div className="min-h-screen bg-surface-subtle pb-24">
      {/* Navigation Header */}
      <div className="bg-surface-base/80 backdrop-blur-md border-b border-border-subtle sticky top-0 z-40 hidden md:block">
        <div className="max-w-5xl mx-auto px-4 h-20 flex items-center justify-between">
          <Link href={`/listings/${itemId}`} className="flex items-center gap-2 text-text-secondary hover:text-brand-primary transition-colors group font-bold text-xs uppercase tracking-widest">
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Gear Details</span>
          </Link>
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-brand-primary text-white text-[10px] font-black flex items-center justify-center shadow-lg shadow-brand-500/10">1</div>
              <span className="text-[10px] font-black text-text-primary uppercase tracking-widest">Review</span>
            </div>
            <div className="w-12 h-px bg-border-subtle" />
            <div className="flex items-center gap-2 opacity-40">
              <div className="w-7 h-7 rounded-full bg-surface-raised text-text-muted text-[10px] font-black flex items-center justify-center">2</div>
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
              <h1 className="text-4xl font-black text-text-primary tracking-tight">Review & Reserve</h1>
              <p className="text-sm font-medium text-text-secondary">Secured by GoRentals Trusted Escrow System.</p>
            </div>

            {/* Item Card */}
            <div className="bg-surface-base rounded-[2.5rem] overflow-hidden shadow-sm border border-border-subtle">
              <div className="p-8 flex flex-col sm:flex-row gap-8">
                <div className="w-full sm:w-32 h-32 rounded-3xl overflow-hidden bg-surface-subtle flex-shrink-0 relative shadow-inner">
                  <Image 
                    src={listing.listing_images?.[0]?.image_url || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=400&q=80'} 
                    alt={listing.title} 
                    fill
                    className="object-cover"
                  />
                </div>
                <div className="flex-1 space-y-4">
                  <div>
                    <h2 className="text-2xl font-bold text-text-primary leading-tight tracking-tight">{listing.title}</h2>
                    <div className="flex items-center gap-1.5 text-text-secondary text-sm mt-2 font-medium">
                      <MapPin className="w-4 h-4 text-brand-primary" />
                      <span>{listing.stores?.store_city || 'Location shared on pickup'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 py-4 border-t border-border-subtle">
                    <div className="w-9 h-9 rounded-2xl bg-brand-selected flex items-center justify-center text-brand-primary font-black text-sm border border-brand-selected-border">
                      {listing.stores?.store_name?.[0] || 'O'}
                    </div>
                    <div>
                      <p className="text-[10px] text-text-muted uppercase tracking-[0.15em] font-black">Provided by</p>
                      <p className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                        {listing.stores?.store_name || 'Verified Owner'}
                        <CheckCircle2 className="w-3.5 h-3.5 text-brand-primary" />
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dates Grid */}
              <div className="grid grid-cols-2 border-t border-border-subtle bg-surface-subtle/30">
                <div className="p-8 border-r border-border-subtle">
                  <p className="text-[10px] font-black text-text-muted uppercase tracking-widest mb-2">Pick up gear</p>
                  <p className="text-lg font-bold text-text-primary">
                    {startDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
                <div className="p-8">
                  <p className="text-[10px] font-black text-text-muted uppercase tracking-widest mb-2">Return gear</p>
                  <p className="text-lg font-bold text-text-primary">
                    {endDate?.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </p>
                </div>
              </div>
            </div>

            {/* Escrow/Trust Card */}
            <div className="bg-brand-primary rounded-[2.5rem] p-10 text-white shadow-2xl shadow-brand-500/10 relative overflow-hidden group">
              <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-64 h-64 bg-white/10 rounded-full blur-3xl" />
              <div className="relative z-10 flex items-start gap-6">
                <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center flex-shrink-0 backdrop-blur-lg border border-white/20 shadow-xl">
                  <ShieldCheck className="w-8 h-8 text-white" />
                </div>
                <div>
                  <h4 className="font-black text-xl tracking-tight">Active Protection Enabled</h4>
                  <p className="text-sm text-indigo-50 leading-relaxed mt-2 font-medium opacity-90">
                    Your payment is held in a secure escrow. Funds are only released to the owner after you pick up and verify the gear. Complete 100% money-back guarantee if the item is not as described.
                  </p>
                </div>
              </div>
            </div>

            {/* Cancellation Policy */}
            <div className="bg-surface-base rounded-[2.5rem] border border-border-subtle p-10 shadow-sm">
              <h3 className="text-xl font-bold text-text-primary mb-8 flex items-center gap-3">
                <div className="w-8 h-8 bg-brand-selected border border-brand-selected-border rounded-xl flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-brand-primary" />
                </div>
                Fair Cancellation Policy
              </h3>
              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="w-6 h-6 rounded-full bg-status-success-bg flex items-center justify-center text-status-success-text shrink-0 mt-0.5 border border-status-success-border/10">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <p className="text-sm text-text-secondary font-medium">
                    <strong className="text-text-primary">Full refund</strong> if cancelled more than 24 hours before pickup time.
                  </p>
                </div>
                <div className="flex gap-4">
                  <div className="w-6 h-6 rounded-full bg-status-warn-bg flex items-center justify-center text-status-warn-text shrink-0 mt-0.5 border border-status-warning-border/10">
                    <Info className="w-4 h-4" />
                  </div>
                  <p className="text-sm text-text-secondary font-medium">
                    <strong className="text-text-primary">50% refund</strong> if cancelled within 24 hours of pickup.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar / Price Sticky */}
          <div className="lg:col-span-5">
            <div className="sticky top-28 space-y-6">
              <div className="bg-surface-base rounded-[3rem] p-10 shadow-md border border-border-subtle">
                <h3 className="text-2xl font-bold text-text-primary mb-10 tracking-tight">Booking Summary</h3>
                
                <div className="space-y-6">
                  <div className="flex justify-between text-text-secondary font-bold text-sm uppercase tracking-wider">
                    <span>Rental ({days} days)</span>
                    <span className="text-text-primary">{formatCurrency(rentalCost)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary font-bold text-sm uppercase tracking-wider">
                    <span>Service Fee (10%)</span>
                    <span className="text-text-primary">{formatCurrency(platformFee)}</span>
                  </div>
                  <div className="flex justify-between text-brand-primary font-black text-sm uppercase tracking-wider bg-brand-selected p-5 rounded-2xl border border-brand-selected-border shadow-inner">
                    <span className="flex items-center gap-1.5">
                      Refundable Deposit
                      <Info className="w-3.5 h-3.5 opacity-50" />
                    </span>
                    <span>{formatCurrency(deposit)}</span>
                  </div>
                  
                  <div className="pt-10 mt-6 border-t border-border-subtle">
                    <div className="mb-8">
                      <p className="text-[10px] font-black text-text-muted uppercase tracking-[0.2em] mb-2">Total amount due</p>
                      <p className="text-5xl font-black text-text-primary tracking-tighter">{formatCurrency(totalToday)}</p>
                    </div>

                    {submitError && (
                      <div className="mb-8 p-5 bg-status-danger-bg border border-status-error-border rounded-2xl flex gap-3 text-status-danger-text text-sm font-bold animate-in fade-in slide-in-from-top-2">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        {submitError}
                      </div>
                    )}
                    
                    <button 
                      onClick={handleBookingSubmit}
                      disabled={isSubmitting}
                      className="w-full h-20 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-3xl font-black text-xl transition-all flex items-center justify-center gap-3 shadow-2xl shadow-brand-500/10 active:scale-95 group"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          Reserve Now
                          <Zap className="w-5 h-5 group-hover:scale-125 transition-transform fill-white" />
                        </>
                      )}
                    </button>
                    <p className="text-center text-[10px] text-text-muted uppercase tracking-[0.25em] font-black mt-8">
                      Payment secured via <span className="text-text-primary font-black">Razorpay</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Secure Transaction Info */}
              <div className="flex items-center justify-center gap-2 text-[10px] font-black text-text-muted uppercase tracking-[0.2em]">
                <Lock className="w-3 h-3" />
                Military-grade SSL Encryption
              </div>
            </div>
          </div>

        </div>
      </PageContainer>

      {/* Mobile Sticky CTA */}
      <div className="fixed bottom-0 left-0 right-0 lg:hidden bg-surface-base/95 backdrop-blur-xl border-t border-border-subtle p-4 z-50 shadow-[0_-10px_30px_rgba(0,0,0,0.05)] safe-bottom">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-black text-text-muted uppercase tracking-widest mb-0.5">Total due</p>
            <p className="text-2xl font-black text-text-primary">{formatCurrency(totalToday)}</p>
          </div>
          <button 
            onClick={handleBookingSubmit}
            disabled={isSubmitting}
            className="h-12 px-6 bg-brand-primary hover:bg-brand-hover disabled:bg-brand-subtle text-white rounded-xl font-black text-sm shadow-xl active:scale-95 touch-target flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Processing...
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
    <div className="min-h-screen bg-surface-subtle pb-20 animate-pulse">
      <div className="h-20 bg-surface-base border-b border-border-subtle" />
      <div className="max-w-5xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 space-y-10">
            <div className="h-12 bg-surface-raised rounded-2xl w-64" />
            <div className="h-80 bg-surface-base rounded-[3rem]" />
            <div className="h-48 bg-brand-selected rounded-[3rem]" />
          </div>
          <div className="lg:col-span-5">
            <div className="h-[600px] bg-surface-base rounded-[3rem]" />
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
