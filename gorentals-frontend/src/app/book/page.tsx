'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { ChevronLeft, Calendar, Info, ShieldCheck, MapPin, CheckCircle2, Truck, Zap, Loader2 } from 'lucide-react';
import { getListing } from '@/services/listings';
import type { Listing } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { PageContainer } from '@/components/layout/PageContainer';
import { PRICING_CONFIG, calcRentalQuote } from '@/lib/pricing';
import { toast } from 'react-hot-toast';

const SHIPPING_OPTIONS = [
  { id: 'standard', name: 'Self Pickup', time: 'Pickup from store', price: 0 },
];

function BookContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const id = searchParams.get('id');
  const queryStart = searchParams.get('start') || '';
  const queryEnd = searchParams.get('end') || '';

  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [startDate, setStartDate] = useState(queryStart);
  const [endDate, setEndDate] = useState(queryEnd);
  const [shipping, setShipping] = useState('standard');

  useEffect(() => {
    if (!user && !authLoading) {
      const returnUrl = encodeURIComponent(`/book?id=${id}&start=${startDate}&end=${endDate}`);
      router.push(`/login?redirect=${returnUrl}`);
    }
  }, [user, authLoading, id, startDate, endDate, router]);

  useEffect(() => {
    if (!id) {
      setError('No listing ID provided');
      setLoading(false);
      return;
    }

    async function fetchListing() {
      try {
        setLoading(true);
        const data = await getListing(id as string);
        if (data) {
          setListing(data);
        } else {
          setError('Gear details not found');
        }
      } catch (err) {
        setError('Failed to load gear for booking');
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    fetchListing();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-6 bg-surface-base">
        <div className="relative flex items-center justify-center">
          <Loader2 className="w-12 h-12 text-brand-primary animate-spin" />
          <div className="absolute w-6 h-6 rounded-full bg-brand-100 animate-ping" />
        </div>
        <p className="text-text-secondary font-medium tracking-wide">Preparing your elite booking...</p>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center bg-surface-base">
        <div className="w-20 h-20 bg-status-danger-bg border border-status-error-border/20 rounded-[2rem] flex items-center justify-center text-status-danger-text mb-6 shadow-sm">
          <Info className="w-10 h-10" />
        </div>
        <h1 className="text-2xl font-bold text-text-primary tracking-tight mb-2">Booking Unavailable</h1>
        <p className="text-text-secondary max-w-sm mb-8 font-medium">{error || 'Unable to load gear details'}</p>
        <Link href="/search" className="px-8 py-3.5 bg-brand-primary hover:bg-brand-hover text-white rounded-full font-bold shadow-md transition-all active:scale-95 text-sm">
          Return to Search
        </Link>
      </div>
    );
  }

  const days = startDate && endDate ? Math.max(1, Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000)) : 0;
  const price = listing.price_per_day || 0;
  const deposit = listing.security_deposit || 0;
  const quote = days > 0 ? calcRentalQuote(price, days, deposit) : null;
  const subtotal = quote ? quote.base : (days * price);
  const shippingPrice = SHIPPING_OPTIONS.find(s => s.id === shipping)?.price || 0;
  const serviceFee = quote ? quote.platformFee : Math.round(subtotal * PRICING_CONFIG.PLATFORM_FEE_RATE);
  const securityDeposit = quote ? quote.deposit : deposit;
  const total = (quote ? quote.total : (subtotal + serviceFee + securityDeposit)) + shippingPrice;
  const advanceDue = (quote ? quote.advanceDue : (Math.round((subtotal + serviceFee) * 0.3) + securityDeposit)) + shippingPrice;

  const handleProceedToCheckout = (e: React.MouseEvent) => {
    if (days === 0) {
      e.preventDefault();
      toast.error('Please select rental start and end dates to continue');
      const dateSection = document.getElementById('rental-dates-section');
      if (dateSection) {
        dateSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  };

  const thumbnail = listing.listing_images?.[0]?.image_url || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=400&q=80';

  return (
    <div className="min-h-screen bg-surface-base pb-20">
      {/* Header / Nav */}
      <div className="bg-surface-lowest/80 backdrop-blur-md px-6 py-5 sticky top-0 z-50 border-b border-border-subtle/30 shadow-sm hidden md:block">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Link href={id ? `/listings/${id}` : "/search"} className="flex items-center gap-2 text-text-secondary hover:text-brand-primary font-bold transition-all text-xs uppercase tracking-widest group">
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Cancel</span>
          </Link>
          <h1 className="text-lg font-black text-text-primary tracking-tight">Confirm Booking</h1>
          <div className="w-10"></div> {/* Spacer */}
        </div>
      </div>

      <PageContainer className="py-6 md:py-10 max-w-5xl pb-32 md:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
          
          {/* Left Column: Form */}
          <div className="lg:col-span-7 space-y-8">
            
            {/* Item Summary Card */}
            <div className="bg-surface-lowest rounded-3xl p-6 flex gap-5 items-center shadow-md border border-border-subtle/50 transition-all hover:shadow-lg">
              <div className="w-24 h-24 rounded-2xl overflow-hidden bg-surface-subtle flex-shrink-0 relative shadow-inner">
                <Image src={thumbnail} alt={listing.title} fill className="object-cover" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-brand-600 bg-brand-selected px-2.5 py-1 rounded-full border border-brand-selected-border/30">
                    {listing.subcategory || 'Gear'}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-text-primary truncate">{listing.title}</h2>
                <div className="flex items-center gap-1.5 text-text-secondary text-sm mt-1.5">
                  <MapPin className="w-4 h-4 text-brand-primary" />
                  <span className="truncate">{listing.stores?.store_city || 'Location available on request'}</span>
                </div>
                <p className="text-xs text-text-muted mt-2 font-medium">
                  Provided by <span className="text-brand-primary font-bold">{listing.stores?.store_name || 'Verified Owner'}</span>
                </p>
              </div>
            </div>

            {/* Date Selection */}
            <div id="rental-dates-section" className="bg-surface-lowest rounded-[2rem] p-6 md:p-8 space-y-6 shadow-md border border-border-subtle/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-brand-selected rounded-xl flex items-center justify-center text-brand-600 shadow-sm border border-brand-selected-border/20">
                  <Calendar className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-text-primary tracking-tight">Select rental dates</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-text-muted uppercase tracking-widest ml-1">Start Date</label>
                  <div className="relative group">
                    <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted group-focus-within:text-brand-primary transition-colors pointer-events-none" />
                    <input 
                      type="date" 
                      value={startDate} 
                      onChange={e => setStartDate(e.target.value)}
                      min={new Date().toISOString().split('T')[0]}
                      className="w-full h-14 pl-12 pr-4 bg-surface-subtle/60 rounded-2xl text-sm font-bold text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all border border-border-subtle/40 hover:border-border-default focus:border-brand-primary focus:bg-surface-lowest" 
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-text-muted uppercase tracking-widest ml-1">End Date</label>
                  <div className="relative group">
                    <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted group-focus-within:text-brand-primary transition-colors pointer-events-none" />
                    <input 
                      type="date" 
                      value={endDate} 
                      onChange={e => setEndDate(e.target.value)}
                      min={startDate || new Date().toISOString().split('T')[0]}
                      className="w-full h-14 pl-12 pr-4 bg-surface-subtle/60 rounded-2xl text-sm font-bold text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all border border-border-subtle/40 hover:border-border-default focus:border-brand-primary focus:bg-surface-lowest" 
                    />
                  </div>
                </div>
              </div>

              {days > 0 && (
                <div className="p-4 bg-brand-selected/50 border border-brand-selected-border/20 rounded-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
                  <Info className="w-5 h-5 text-brand-primary shrink-0" />
                  <p className="text-sm font-semibold text-text-primary">
                    You&apos;re renting this item for <span className="text-brand-primary font-black">{days} day{days > 1 ? 's' : ''}</span>
                  </p>
                </div>
              )}
            </div>

            {/* Shipping Options */}
            <div className="bg-surface-lowest rounded-[2rem] p-6 md:p-8 space-y-6 shadow-md border border-border-subtle/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-brand-selected rounded-xl flex items-center justify-center text-brand-600 shadow-sm border border-brand-selected-border/20">
                  <Truck className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-text-primary tracking-tight">Fulfillment method</h3>
              </div>

              <div className="space-y-3">
                {SHIPPING_OPTIONS.map((opt) => (
                  <label key={opt.id} className={`group relative flex items-center justify-between p-5 rounded-2xl cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-sm border ${shipping === opt.id ? 'bg-brand-selected border-brand-selected-border' : 'bg-surface-subtle/40 border-border-subtle/50 hover:bg-surface-subtle/70'}`}>
                    <input type="radio" name="shipping" value={opt.id} checked={shipping === opt.id} onChange={() => setShipping(opt.id)} className="sr-only" />
                    <div className="flex items-center gap-4">
                      <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${shipping === opt.id ? 'border-brand-primary bg-brand-primary' : 'border-border-default bg-surface-lowest group-hover:border-border-strong'}`}>
                        {shipping === opt.id && <CheckCircle2 className="w-3.5 h-3.5 text-white fill-brand-primary" />}
                      </div>
                      <div>
                        <p className="font-bold text-text-primary text-sm">{opt.name}</p>
                        <p className="text-xs text-text-secondary font-medium mt-0.5">{opt.time}</p>
                      </div>
                    </div>
                    <p className="font-black text-text-primary text-sm">{opt.price === 0 ? 'FREE' : formatCurrency(opt.price)}</p>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Order Summary */}
          <div className="lg:col-span-5">
            <div className="sticky top-28 space-y-6">
              <div className="bg-surface-lowest rounded-[2.5rem] p-8 shadow-lg border border-border-subtle/50">
                <h3 className="text-xl font-black text-text-primary mb-8 tracking-tight">Booking Summary</h3>
                
                <div className="space-y-5">
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                    <span>Rental ({formatCurrency(price)}/day)</span>
                    <span className="text-text-primary">{formatCurrency(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                    <span>Fulfillment</span>
                    <span className="text-text-primary">{shippingPrice === 0 ? 'FREE' : formatCurrency(shippingPrice)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                    <span>Service fee ({(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)</span>
                    <span className="text-text-primary">{formatCurrency(serviceFee)}</span>
                  </div>
                  {securityDeposit > 0 && (
                    <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider">
                      <span>Security deposit <span className="text-status-success-text font-normal normal-case">(refundable)</span></span>
                      <span className="text-text-primary">{formatCurrency(securityDeposit)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider pb-4 border-b border-border-subtle/40">
                    <span>Duration</span>
                    <span className="text-brand-primary font-black">{days} day{days > 1 ? 's' : ''}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary font-bold text-xs uppercase tracking-wider pb-2">
                    <span>Advance due today (30% + deposit)</span>
                    <span className="text-brand-primary font-bold">{formatCurrency(advanceDue)}</span>
                  </div>

                  {/* Mobile-only clean text summary row */}
                  <div className="flex justify-between items-center pt-5 border-t border-border-subtle/40 lg:hidden">
                    <span className="text-text-secondary font-bold text-xs uppercase tracking-wider">Total Amount</span>
                    <span className="text-xl font-black text-text-primary">{formatCurrency(total)}</span>
                  </div>
                  
                  {/* Desktop-only premium action banner */}
                  <div className="hidden lg:block pt-8 mt-4 bg-brand-primary -mx-8 px-8 py-8 rounded-b-[2.5rem] text-white">
                    <div className="flex justify-between items-center gap-4">
                      <div>
                        <p className="text-[9px] font-black uppercase tracking-[0.2em] mb-1 opacity-80">Total Amount</p>
                        <p className="text-3xl font-black tracking-tight">{formatCurrency(total)}</p>
                      </div>
                      <Link 
                        href={`/checkout?item=${id}&start=${startDate}&end=${endDate}`} 
                        onClick={handleProceedToCheckout}
                        className={`h-14 px-6 bg-white text-brand-primary hover:bg-brand-selected rounded-full font-black text-sm transition-all flex items-center justify-center gap-2 shadow-xl shadow-brand-900/20 ${days === 0 ? 'opacity-70 grayscale cursor-pointer' : 'active:scale-95'}`}
                      >
                        <span>Book Now</span>
                        <Zap className="w-4 h-4 fill-brand-primary text-brand-primary" />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>

              {/* Trust Badge */}
              <div className="bg-surface-lowest rounded-[2rem] p-6 flex items-start gap-4 border border-border-subtle/50 shadow-md">
                <div className="w-12 h-12 bg-brand-selected rounded-2xl flex items-center justify-center flex-shrink-0 text-brand-primary border border-brand-selected-border/20 shadow-inner">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-text-primary text-sm tracking-tight">GoRentls Escrow Protected</h4>
                  <p className="text-xs text-text-secondary leading-relaxed mt-1 font-medium">
                    Your funds are secured in escrow and only released to the owner after successful gear receipt. 100% money-back guarantee.
                  </p>
                </div>
              </div>
            </div>
          </div>

        </div>

        {/* Mobile Floating Sticky CTA */}
        <div className="fixed bottom-6 left-4 right-4 p-4 bg-surface-lowest/90 backdrop-blur-md rounded-3xl border border-border-subtle/50 shadow-[0_10px_30px_rgba(0,0,0,0.08)] lg:hidden z-50 flex items-center justify-between safe-bottom">
          <div>
            <p className="text-[9px] font-black text-text-muted uppercase tracking-widest mb-0.5">Total Amount</p>
            <p className="text-xl font-black text-text-primary tracking-tight">{formatCurrency(total)}</p>
          </div>
          <Link 
            href={`/checkout?item=${id}&start=${startDate}&end=${endDate}`} 
            onClick={handleProceedToCheckout}
            className={`h-12 px-6 bg-brand-primary text-white hover:bg-brand-hover rounded-full font-bold text-xs transition-all flex items-center gap-2 shadow-lg shadow-brand-500/20 active:scale-95 ${days === 0 ? 'opacity-70 grayscale cursor-pointer' : ''}`}
          >
            <span>Confirm & Pay Deposit</span>
            <Zap className="w-4 h-4 fill-white" />
          </Link>
        </div>
      </PageContainer>
    </div>
  );
}

export default function BookPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-surface-base pb-20 flex flex-col items-center justify-center gap-6">
        <div className="relative flex items-center justify-center">
          <Loader2 className="w-12 h-12 text-brand-primary animate-spin" />
          <div className="absolute w-6 h-6 rounded-full bg-brand-100 animate-ping" />
        </div>
        <p className="text-text-secondary font-medium tracking-wide">Loading booking environment...</p>
      </div>
    }>
      <BookContent />
    </Suspense>
  );
}
