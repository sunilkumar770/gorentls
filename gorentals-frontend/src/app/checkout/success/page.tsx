'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, ArrowRight, Calendar, IndianRupee, Shield, Copy } from 'lucide-react';
import { getBooking } from '@/services/bookings';
import type { Booking } from '@/types';
import { formatDate } from '@/lib/utils';
import toast from 'react-hot-toast';
import { InvoiceDownloadButton } from '@/components/InvoiceDownloadButton';
import { GORENTLS_INVOICE_TEMPLATE_INNER_HTML } from '@/utils/downloadInvoice';

function CheckoutSuccessContent() {
  const params = useSearchParams();
  const bookingId = params.get('bookingId') || '';
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!bookingId) {
      setLoading(false);
      return;
    }

    let active = true;
    getBooking(bookingId)
      .then((data) => {
        if (active) {
          setBooking(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('[CheckoutSuccess] Failed to load booking:', err);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[#10b981]/20 border-t-[#10b981] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col">
      <nav className="bg-card border-b border-[#e2e8f0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold text-xl text-[#0f172a]">
            <div className="w-8 h-8 bg-[#10b981] rounded-lg flex items-center justify-center text-white text-xs font-black shadow-sm">
              G
            </div>
            GoRentls
          </Link>
          <Link
            href="/dashboard/bookings"
            className="text-sm font-medium text-[#64748b] hover:text-[#10b981] transition-colors"
          >
            My Bookings
          </Link>
        </div>
      </nav>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-12 md:py-20">
        <div className="bg-card rounded-3xl shadow-xl shadow-slate-200/50 border border-border overflow-hidden">
          {/* Header */}
          <div className="bg-[#f0fdf4] px-8 py-10 text-center border-b border-[#d1fae5]">
            <div className="w-20 h-20 bg-card rounded-full flex items-center justify-center shadow-md mx-auto mb-6 ring-8 ring-emerald-50">
              <CheckCircle2 className="w-12 h-12 text-[#10b981]" />
            </div>
            <h1 className="text-3xl font-extrabold text-[#0f172a] mb-2">Booking Confirmed!</h1>
            <p className="text-[#065f46] font-medium">Your rental is confirmed and your payment is secured in escrow.</p>
          </div>

          <div className="p-8 md:p-10">
            {booking ? (
              <div className="space-y-8">
                {/* Summary */}
                <div className="flex gap-6 items-start pb-8 border-b border-border">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-xl font-bold text-[#0f172a] truncate">{booking.listing?.title}</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 mt-3">
                      <div className="flex items-center text-sm text-[#64748b]">
                        <Calendar className="w-4 h-4 mr-2 text-[#10b981]" />
                        {formatDate(booking.startDate)} - {formatDate(booking.endDate)}
                      </div>
                      <div className="flex items-center text-sm text-[#64748b]">
                        <IndianRupee className="w-4 h-4 mr-2 text-[#10b981]" />
                        Total Paid: <span className="ml-1 font-bold text-[#0f172a]">₹{booking.totalAmount.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <InvoiceDownloadButton
                    booking={booking}
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-[#0f172a] text-white font-bold rounded-2xl hover:bg-[#1e293b] active:scale-[0.98] transition-all shadow-lg shadow-slate-200 dark:shadow-none disabled:opacity-70 group cursor-pointer"
                    buttonText="Download Invoice"
                    loadingText="Generating PDF..."
                  />
                  <Link
                    href="/dashboard/bookings"
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-card border-2 border-[#e2e8f0] text-[#0f172a] font-bold rounded-2xl hover:border-[#10b981] hover:text-[#10b981] transition-all group"
                  >
                    Go to My Bookings
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="text-center py-10">
                <p className="text-muted mb-6">Booking details not available.</p>
                <Link href="/dashboard" className="text-[#10b981] font-bold hover:underline">
                  Return to Dashboard
                </Link>
              </div>
            )}

            <div className="mt-12 pt-8 border-t border-border flex items-center justify-center gap-3 text-[#94a3b8] text-xs font-medium uppercase tracking-wider">
              <Shield className="w-4 h-4" />
              Secured Escrow Payment · GoRentls Trust & Safety
            </div>
          </div>
        </div>

        {bookingId && (
          <div className="mt-8 flex items-center justify-center gap-2 text-sm text-slate-500">
            <span>Booking Reference:</span>
            <code className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded text-xs font-mono truncate max-w-[200px] font-bold text-slate-800 dark:text-slate-200">
              {bookingId}
            </code>
            <button
              onClick={() => {
                navigator.clipboard.writeText(bookingId);
                toast.success('Reference copied to clipboard!');
              }}
              className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-600 transition-colors"
              title="Copy Reference"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Hidden GoRentls Invoice DOM Template for Direct PDF Generation (All inline styles only) */}
        <div
          id="gorentls-invoice"
          style={{ display: 'none' }}
          dangerouslySetInnerHTML={{ __html: GORENTLS_INVOICE_TEMPLATE_INNER_HTML }}
          aria-hidden="true"
        />
      </main>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
          <div className="w-10 h-10 rounded-full border-4 border-[#10b981]/20 border-t-[#10b981] animate-spin" />
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  );
}
