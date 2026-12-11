import React, { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { getSupabaseServerClient } from '@/lib/supabase';
import { CheckoutFormRenderer } from './CheckoutFormRenderer';
import Link from 'next/link';
import { ChevronLeft, Check } from 'lucide-react';
import { getSafePaymentConfig } from '@/config/payments';

export const preferredRegion = 'bom1'; // Pin execution directly adjacent to our database in Mumbai
export const maxDuration = 15;

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CheckoutPaymentPage({ params }: PageProps) {
  const { id: bookingId } = await params;
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) {
    redirect(`/login?redirect=/checkout/${bookingId}`);
  }

  // Launch Mode Check: Fail-closed redirect (explicit opt-in to ONLINE_CHECKOUT or TRANSACTIONAL required)
  if (process.env.LAUNCH_MODE !== 'ONLINE_CHECKOUT' && process.env.LAUNCH_MODE !== 'TRANSACTIONAL') {
    redirect(`/?enquiry=required`);
  }

  // Load booking details on the server using non-cached client (Server Action context equivalent)
  const supabase = getSupabaseServerClient(token);
  const { data: booking, error } = await supabase
    .from('bookings')
    .select('*, listings(*)')
    .eq('id', bookingId)
    .single();

  if (error || !booking) {
    console.error(`[Checkout] Failed to fetch booking:`, error);
    notFound();
  }

  // Redirect if booking is not in pending payment status
  if (booking.status !== 'PENDING_PAYMENT') {
    redirect(`/payment/success?bookingId=${bookingId}`);
  }

  const paymentConfig = getSafePaymentConfig();

  return (
    <div className="min-h-dvh bg-surface-subtle pb-24 dark:bg-slate-950">
      {/* Navigation Header (Desktop only; mobile uses CheckoutLayout MobileTopBar) */}
      <div className="hidden md:block bg-surface-lowest/90 backdrop-blur-md border-b border-border-subtle sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between">
          <Link href="/my-rentals" className="flex items-center gap-2 text-text-secondary hover:text-brand-primary transition-colors group font-bold text-xs uppercase tracking-widest">
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Back to Rentals</span>
          </Link>
          <span className="text-xs font-semibold text-text-muted">
            Ref #{booking.id.split('-')[0].toUpperCase()}
          </span>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="space-y-8">
          {/* 3-Step Checkout Progress Bar */}
          <nav aria-label="Checkout progress" className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>1. Dates Selected</span>
            </span>
            <span className="text-text-muted" aria-hidden="true">→</span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-primary text-white shadow-xs">
              <span>2. Advance Token Payment</span>
            </span>
            <span className="text-text-muted" aria-hidden="true">→</span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-lowest text-text-muted border border-border-subtle">
              <span>3. Confirmed</span>
            </span>
          </nav>

          <div className="space-y-1">
            <h1 className="text-3xl sm:text-4xl font-black text-text-primary tracking-tight">Complete Payment</h1>
            <p className="text-sm font-medium text-text-secondary">Booking #{booking.id.split('-')[0].toUpperCase()}</p>
          </div>

          <Suspense fallback={
            <div className="min-h-[300px] bg-surface-lowest rounded-3xl border border-border-subtle flex items-center justify-center animate-pulse">
              <span className="text-sm font-semibold text-text-muted animate-pulse">Streaming secure payment channel...</span>
            </div>
          }>
            <CheckoutFormRenderer bookingData={booking} listingData={booking.listings} paymentConfig={paymentConfig} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
