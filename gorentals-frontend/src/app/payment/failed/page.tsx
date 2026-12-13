'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';
import { invalidateSwrCache } from '@/lib/swrCache';

interface FailureCopy {
  title: string;
  subtitle: string;
  reassurance: string;
  canRetry: boolean;
  tone: 'rose' | 'amber';
}

const FAILURE_COPY_MAP: Record<string, FailureCopy> = {
  missing_parameters: {
    title: 'Incomplete Payment Response',
    subtitle: 'We did not receive complete confirmation details from the payment gateway.',
    reassurance: 'No booking was confirmed. If any amount was debited, your bank automatically reverses it within 5–7 business days.',
    canRetry: false,
    tone: 'amber',
  },
  signature_mismatch: {
    title: 'Payment Verification Failed',
    subtitle: 'We could not verify the payment gateway security signature for this transaction.',
    reassurance: 'For your protection, no booking was confirmed. If funds were debited, they are auto-refunded within 5–7 business days.',
    canRetry: false,
    tone: 'rose',
  },
  booking_not_found: {
    title: 'Booking Record Not Found',
    subtitle: 'We could not locate a matching booking for this payment attempt.',
    reassurance: 'Check My Rentals or contact support with your payment receipt if an amount was debited.',
    canRetry: false,
    tone: 'amber',
  },
  booking_cancelled: {
    title: 'Booking Already Cancelled',
    subtitle: 'This booking was cancelled before payment could be finalized.',
    reassurance: 'If your card or UPI account was debited, an automatic refund will be processed within 5–7 business days.',
    canRetry: false,
    tone: 'amber',
  },
  payment_failed: {
    title: 'Payment Unsuccessful',
    subtitle: 'Your payment could not be completed by your bank or payment provider.',
    reassurance: 'No charges were captured for this booking. You can retry payment or choose a different payment method.',
    canRetry: true,
    tone: 'rose',
  },
  payment_not_captured: {
    title: 'Payment Not Captured',
    subtitle: 'Your payment was authorized or left pending, but not captured by Razorpay.',
    reassurance: 'Any temporary bank hold is automatically released within 3–7 business days. You can retry payment now.',
    canRetry: true,
    tone: 'amber',
  },
  amount_mismatch: {
    title: 'Payment Amount Mismatch',
    subtitle: 'The received payment amount did not match the booking total.',
    reassurance: 'Please do not retry immediately. Check My Rentals or contact support so we can reconcile or refund any debited amount.',
    canRetry: false,
    tone: 'rose',
  },
  db_error: {
    title: 'Booking Confirmation Delayed',
    subtitle: 'Your payment was captured, but our server hit a temporary error while confirming your booking.',
    reassurance: 'Your funds are safe. Our automated reconciliation checks captured payments shortly—check My Rentals in a minute or share your Booking Reference with support.',
    canRetry: false,
    tone: 'amber',
  },
  server_error: {
    title: 'Temporary Verification Error',
    subtitle: 'An unexpected error occurred while verifying your payment.',
    reassurance: 'Please check My Rentals before retrying to confirm whether your payment went through.',
    canRetry: false,
    tone: 'amber',
  },
};

const DEFAULT_FAILURE_COPY: FailureCopy = {
  title: 'Payment Could Not Be Completed',
  subtitle: 'We were unable to complete your booking payment.',
  reassurance: 'If any amount was debited, it will be automatically refunded within 5–7 business days.',
  canRetry: true,
  tone: 'rose',
};

function PaymentFailedContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get('bookingId')?.trim() || '';
  const reason = searchParams.get('reason')?.trim() || '';
  const [copied, setCopied] = useState(false);

  const copy = FAILURE_COPY_MAP[reason] || DEFAULT_FAILURE_COPY;
  const isAmber = copy.tone === 'amber';

  useEffect(() => {
    invalidateSwrCache('renter-bookings:');
  }, []);

  const handleCopyBookingId = async () => {
    if (!bookingId) return;
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div className="min-h-dvh bg-surface-subtle flex flex-col">
      <nav className="sticky top-0 z-30 bg-surface-lowest/90 backdrop-blur border-b border-border-subtle">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoMark size={30} />
            <span className="font-display font-bold text-lg text-text-primary tracking-tight">GoRentls</span>
          </Link>
          <Link
            href="/my-rentals"
            className="text-sm font-semibold text-brand-primary hover:text-brand-hover transition-colors"
          >
            My Rentals
          </Link>
        </div>
      </nav>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-3xl bg-surface-lowest rounded-3xl shadow-xl border border-border-subtle overflow-hidden">
          <div
            className={`px-6 sm:px-10 py-10 text-center border-b border-border-subtle ${
              isAmber ? 'bg-amber-50/70 dark:bg-amber-950/30' : 'bg-rose-50/70 dark:bg-rose-950/30'
            }`}
          >
            <div
              className={`w-20 h-20 rounded-full mx-auto mb-5 flex items-center justify-center ring-8 ${
                isAmber
                  ? 'bg-amber-100 text-amber-600 ring-amber-100/50 dark:bg-amber-900/40 dark:text-amber-400 dark:ring-amber-900/20'
                  : 'bg-rose-100 text-rose-600 ring-rose-100/50 dark:bg-rose-900/40 dark:text-rose-400 dark:ring-rose-900/20'
              }`}
            >
              {isAmber ? <AlertTriangle className="w-10 h-10" /> : <XCircle className="w-10 h-10" />}
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-text-primary tracking-tight">
              {copy.title}
            </h1>
            <p className="mt-2 text-sm sm:text-base text-text-secondary max-w-xl mx-auto">
              {copy.subtitle}
            </p>
          </div>

          <div className="p-6 sm:p-10 space-y-6">
            <div className="flex items-start gap-3.5 rounded-2xl bg-surface-subtle border border-border-subtle p-4 sm:p-5">
              <ShieldAlert className="w-5 h-5 text-brand-primary shrink-0 mt-0.5" />
              <p className="text-sm text-text-secondary leading-relaxed">{copy.reassurance}</p>
            </div>

            {bookingId && (
              <div className="rounded-2xl bg-surface-subtle border border-border-subtle p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Booking Reference
                  </p>
                  <code className="text-sm font-mono font-semibold text-text-primary break-all">
                    {bookingId}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={handleCopyBookingId}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface-lowest border border-border-subtle text-text-primary hover:bg-surface-raised transition-colors shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy ID'}
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              {copy.canRetry && bookingId ? (
                <Link
                  href={`/checkout?booking_id=${encodeURIComponent(bookingId)}`}
                  className="flex-1 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-brand-primary hover:bg-brand-hover text-white text-sm font-bold transition-colors shadow-sm"
                >
                  <RefreshCw className="w-4 h-4" />
                  Retry Payment
                </Link>
              ) : (
                <Link
                  href="/my-rentals"
                  className="flex-1 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-brand-primary hover:bg-brand-hover text-white text-sm font-bold transition-colors shadow-sm"
                >
                  Check My Rentals
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}

              <Link
                href={copy.canRetry && bookingId ? '/my-rentals' : '/search'}
                className="flex-1 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-surface-subtle hover:bg-surface-raised border border-border-subtle text-text-primary text-sm font-bold transition-colors"
              >
                {copy.canRetry && bookingId ? 'View My Rentals' : 'Browse Vehicles'}
              </Link>
            </div>

            <p className="text-center text-xs text-text-muted pt-2">
              Need help? Visit{' '}
              <Link href="/help" className="text-brand-primary font-semibold hover:underline">
                GoRentls Support
              </Link>{' '}
              with your Booking Reference.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function PaymentFailedPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-surface-subtle flex items-center justify-center">
          <div className="w-10 h-10 rounded-full border-4 border-brand-primary/20 border-t-brand-primary animate-spin" />
        </div>
      }
    >
      <PaymentFailedContent />
    </Suspense>
  );
}
