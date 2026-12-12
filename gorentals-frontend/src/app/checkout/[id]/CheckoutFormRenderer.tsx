'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatCurrency, formatDate, daysBetween } from '@/lib/utils';
import {
  AlertCircle,
  ShieldCheck,
  Clock,
  MapPin,
  Calendar,
  Car,
  UserCheck,
  Lock,
  ArrowRight,
} from 'lucide-react';
import { RazorpayCheckout } from '@/components/payment/RazorpayCheckout';
import { toast } from 'react-hot-toast';

interface Props {
  bookingData: any;
  listingData: any;
  paymentConfig: {
    isPaymentsEnabled: boolean;
    isSandboxMode: boolean;
    isProductionEnabled: boolean;
    modeLabel: string;
  };
}

function toPositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function resolveRupees(rupeeVal: unknown, paiseVal?: unknown): number {
  const rupee = toPositiveNumber(rupeeVal);
  if (rupee !== null) return rupee;
  const paise = toPositiveNumber(paiseVal);
  if (paise !== null) return Math.round(paise) / 100;
  return 0;
}

export function CheckoutFormRenderer({ bookingData, listingData, paymentConfig }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const paymentKind = 'ADVANCE';

  const lockExpiresAt: string | null =
    bookingData?.lock_expires_at || bookingData?.lockExpiresAt || null;

  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!lockExpiresAt) {
      setRemainingSeconds(null);
      return;
    }

    const expiresMs = new Date(lockExpiresAt).getTime();
    if (Number.isNaN(expiresMs)) {
      setRemainingSeconds(null);
      return;
    }

    const computeRemaining = () => Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
    const initial = computeRemaining();
    setRemainingSeconds(initial);

    if (initial <= 0) return;

    const timer = setInterval(() => {
      const next = computeRemaining();
      setRemainingSeconds(next);
      if (next <= 0) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [lockExpiresAt]);

  const isExpired = lockExpiresAt !== null && remainingSeconds !== null && remainingSeconds <= 0;
  const isUrgent = remainingSeconds !== null && remainingSeconds > 0 && remainingSeconds <= 120;

  const formattedTimer =
    remainingSeconds !== null
      ? `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`
      : null;

  // Resolve vehicle summary data cleanly
  const firstImg = listingData?.images?.[0];
  const vehicleImage =
    (typeof firstImg === 'string' ? firstImg : firstImg?.image_url) ||
    listingData?.listing_images?.[0]?.image_url ||
    '/assets/images/hero/car.jpg';

  const startDateRaw = bookingData?.start_date || bookingData?.startDate || bookingData?.checkInDate;
  const endDateRaw = bookingData?.end_date || bookingData?.endDate || bookingData?.checkOutDate;
  const totalDays =
    Number(bookingData?.total_days || bookingData?.totalDays) ||
    (startDateRaw && endDateRaw ? daysBetween(new Date(startDateRaw), new Date(endDateRaw)) : 1);

  const rentalMode = String(bookingData?.rental_mode || bookingData?.rentalMode || '').toUpperCase();

  // Monetary breakdown (supports both rupee columns and paise columns)
  const totalAmount = resolveRupees(
    bookingData?.total_amount ?? bookingData?.totalAmount,
    bookingData?.total_amount_paise ?? bookingData?.totalAmountPaise
  );
  const platformFee = resolveRupees(
    bookingData?.platform_fee ?? bookingData?.platformFee,
    bookingData?.platform_fee_paise ?? bookingData?.platformFeePaise
  );
  const securityDeposit = resolveRupees(
    bookingData?.security_deposit ?? bookingData?.securityDeposit,
    bookingData?.security_deposit_paise ?? bookingData?.securityDepositPaise
  );
  const rawBaseRental = resolveRupees(
    bookingData?.rental_amount ?? bookingData?.rentalAmount,
    bookingData?.base_rental_paise ?? bookingData?.baseRentalPaise
  );
  const baseRental =
    rawBaseRental > 0 ? rawBaseRental : Math.max(0, totalAmount - platformFee - securityDeposit);

  const advanceDue = resolveRupees(
    bookingData?.advance_amount ?? bookingData?.advanceAmount,
    bookingData?.advance_amount_paise ?? bookingData?.advanceAmountPaise
  );
  const amountToPay = advanceDue > 0 ? advanceDue : totalAmount;

  const explicitCounterBalance = resolveRupees(
    bookingData?.remaining_amount ?? bookingData?.remainingAmount,
    bookingData?.balance_handover_paise ?? bookingData?.balanceHandoverPaise
  );
  const counterBalance =
    explicitCounterBalance > 0
      ? explicitCounterBalance
      : advanceDue > 0 && totalAmount > advanceDue
        ? totalAmount - advanceDue
        : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-in fade-in duration-normal">
      {/* Left Column: Lock Countdown, Payment Action & Direct Counter Settlement Notice */}
      <div className="lg:col-span-7 space-y-6 order-2 lg:order-1">
        {/* Live Hold Countdown Banner */}
        {formattedTimer !== null && (
          <div
            className={`rounded-2xl border p-4 flex items-center justify-between gap-4 ${
              isExpired
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : isUrgent
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-surface-lowest border-border-subtle text-text-primary'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  isExpired
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
                    : isUrgent
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                      : 'bg-brand-primary/10 text-brand-primary'
                }`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider">
                  {isExpired ? 'Reservation Hold Expired' : 'Date Lock Active'}
                </p>
                <p className="text-xs text-text-secondary truncate">
                  {isExpired
                    ? 'This temporary hold timed out before payment completion.'
                    : 'Complete your advance booking token before the hold expires.'}
                </p>
              </div>
            </div>
            <span
              data-testid="checkout-lock-timer"
              className={`font-mono text-base font-black px-3 py-1.5 rounded-xl shrink-0 ${
                isExpired
                  ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-200'
                  : isUrgent
                    ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200'
                    : 'bg-surface-subtle text-text-primary'
              }`}
            >
              {formattedTimer}
            </span>
          </div>
        )}

        {/* Primary Payment Card */}
        <div className="rounded-3xl border border-border-subtle bg-surface-lowest p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-text-primary tracking-tight">
                Pay Advance Booking Token
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Instant vehicle reservation powered by Razorpay Checkout
              </p>
            </div>
            <span
              className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full border ${
                paymentConfig.isPaymentsEnabled
                  ? paymentConfig.isProductionEnabled
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400'
                  : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {paymentConfig.modeLabel}
            </span>
          </div>

          {isExpired ? (
            <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/20 p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-text-primary">Reservation Hold Expired</h3>
                <p className="text-sm text-text-secondary max-w-md mx-auto">
                  Your temporary vehicle lock expired. Please return to the vehicle page to pick fresh dates and reserve again.
                </p>
              </div>
              <Link
                href={listingData?.id ? `/listings/${listingData.id}` : '/search'}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-3 rounded-xl bg-brand-primary text-white text-sm font-bold hover:bg-brand-hover transition-colors shadow-sm"
              >
                <span>Pick New Dates</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              <RazorpayCheckout
                bookingId={bookingData.id}
                paymentKind={paymentKind}
                amountToPay={amountToPay}
                paymentConfig={paymentConfig}
                onSuccess={() => {
                  toast.success('Payment completed successfully!');
                  router.push(`/payment/success?bookingId=${bookingData.id}`);
                }}
                onError={(err) => {
                  setError(err);
                  toast.error(err);
                }}
                className="w-full min-h-[52px] rounded-2xl text-base sm:text-lg shadow-md"
              />

              <div className="flex items-center justify-center gap-2 text-xs font-medium text-text-muted pt-1">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>UPI · Credit/Debit Cards · NetBanking</span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="w-full p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-xl flex items-start gap-3 text-rose-700 dark:text-rose-400 text-sm font-bold text-left animate-in fade-in"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Direct Counter Settlement & Payment Guarantee */}
        <div className="rounded-3xl border border-indigo-200/70 dark:border-indigo-900/40 bg-indigo-50/70 dark:bg-indigo-950/20 p-6 flex items-start gap-4">
          <div className="w-11 h-11 bg-brand-primary rounded-2xl flex items-center justify-center shrink-0 shadow-sm">
            <ShieldCheck className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-bold text-base text-text-primary tracking-tight">
              Verified Advance Token & Counter Pickup
            </h3>
            <p className="text-sm text-text-secondary leading-relaxed">
              Your advance booking token is processed securely via Razorpay to lock your vehicle dates immediately. Settle the remaining charter balance directly with the verified fleet operator at vehicle pickup.
            </p>
          </div>
        </div>
      </div>

      {/* Right Column: Sticky Trip Summary & Breakdown */}
      <aside className="lg:col-span-5 lg:sticky lg:top-28 order-1 lg:order-2">
        <div className="rounded-3xl border border-border-subtle bg-surface-lowest p-6 shadow-sm space-y-5">
          <div className="flex gap-4 items-center pb-5 border-b border-border-subtle">
            <div className="w-20 h-16 rounded-2xl overflow-hidden bg-surface-subtle shrink-0">
              <img
                src={vehicleImage}
                alt={listingData?.title || 'Selected commercial vehicle'}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-base font-bold text-text-primary truncate">
                {listingData?.title || 'Commercial Travel Vehicle'}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                {listingData?.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-brand-primary shrink-0" aria-hidden="true" />
                    <span>{listingData.city}</span>
                  </span>
                )}
                {rentalMode === 'WITH_DRIVER' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[11px] font-bold">
                    <UserCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>With Driver</span>
                  </span>
                )}
                {rentalMode === 'SELF_DRIVE' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold">
                    <Car className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Self-Drive</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Trip Dates & Duration */}
          <div className="grid grid-cols-2 gap-3 pb-5 border-b border-border-subtle">
            <div className="rounded-xl bg-surface-subtle p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                Pickup
              </p>
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                <Calendar className="w-3.5 h-3.5 text-brand-primary shrink-0" aria-hidden="true" />
                <span>{formatDate(startDateRaw)}</span>
              </div>
            </div>
            <div className="rounded-xl bg-surface-subtle p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                Drop-off ({totalDays} {totalDays === 1 ? 'day' : 'days'})
              </p>
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                <Calendar className="w-3.5 h-3.5 text-brand-primary shrink-0" aria-hidden="true" />
                <span>{formatDate(endDateRaw)}</span>
              </div>
            </div>
          </div>

          {/* Itemized Fare Breakdown */}
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between text-text-secondary">
              <span>Base Rental ({totalDays} {totalDays === 1 ? 'day' : 'days'})</span>
              <span className="font-semibold text-text-primary">{formatCurrency(baseRental)}</span>
            </div>

            {platformFee > 0 && (
              <div className="flex items-center justify-between text-text-secondary">
                <span>Platform Fee</span>
                <span className="font-semibold text-text-primary">{formatCurrency(platformFee)}</span>
              </div>
            )}

            {securityDeposit > 0 && (
              <div className="flex items-center justify-between text-text-secondary">
                <span>Security Deposit</span>
                <span className="font-semibold text-text-primary">{formatCurrency(securityDeposit)}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-border-subtle font-bold text-text-primary">
              <span>Total Trip Amount</span>
              <span>{formatCurrency(totalAmount)}</span>
            </div>
          </div>

          {/* Advance Token vs Remaining Counter Balance Callouts */}
          <div className="space-y-2.5 pt-2">
            <div className="rounded-2xl bg-brand-primary/10 border border-brand-primary/25 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-brand-primary">
                  Due Today (Advance Token)
                </p>
                <p className="text-[11px] text-text-secondary">Charged now via Razorpay</p>
              </div>
              <span className="text-xl font-black text-brand-primary shrink-0">
                {formatCurrency(amountToPay)}
              </span>
            </div>

            {counterBalance > 0 && (
              <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    Pay at Pickup Counter (Remaining Balance)
                  </p>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                    Settle directly with operator upon inspection
                  </p>
                </div>
                <span className="text-base font-extrabold text-emerald-800 dark:text-emerald-300 shrink-0">
                  {formatCurrency(counterBalance)}
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
