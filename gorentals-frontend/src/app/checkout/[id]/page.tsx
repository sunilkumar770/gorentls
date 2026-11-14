import React, { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { getSupabaseServerClient } from '@/lib/supabase';
import { CheckoutFormRenderer } from './CheckoutFormRenderer';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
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

  // Launch Mode Check: Fail-closed redirect (explicit opt-in to ONLINE_CHECKOUT required in production)
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const checkoutOpen = isTest
    ? process.env.LAUNCH_MODE !== 'ENQUIRY_ONLY'
    : process.env.LAUNCH_MODE === 'ONLINE_CHECKOUT';
  if (!checkoutOpen) {
    redirect(`/?enquiry=disabled`);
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
    <div className="min-h-screen bg-subtle pb-24 dark:bg-slate-950">
      {/* Navigation Header (Desktop only; mobile uses CheckoutLayout MobileTopBar) */}
      <div className="hidden md:block bg-card/80 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 sticky top-0 z-40 bg-white dark:bg-slate-900/85">
        <div className="max-w-3xl mx-auto px-4 h-20 flex items-center">
          <Link href="/my-rentals" className="flex items-center gap-2 text-muted-foreground hover:text-indigo-600 transition-colors group font-bold text-xs uppercase tracking-widest">
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Back to Rentals</span>
          </Link>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="space-y-8">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-text tracking-tight dark:text-white">Complete Payment</h1>
            <p className="text-sm font-medium text-muted-foreground">Booking #{booking.id.split('-')[0].toUpperCase()}</p>
          </div>

          <Suspense fallback={
            <div className="min-h-[300px] bg-white dark:bg-slate-900 rounded-[3rem] border border-slate-100 dark:border-slate-800 flex items-center justify-center animate-pulse">
              <span className="text-sm font-semibold text-muted-foreground animate-pulse">Streaming secure payment channel...</span>
            </div>
          }>
            <CheckoutFormRenderer bookingData={booking} listingData={booking.listings} paymentConfig={paymentConfig} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
