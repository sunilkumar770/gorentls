'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { DateRange } from 'react-day-picker';
import { format, parseISO } from 'date-fns';
import { 
  ShieldCheck, 
  Calendar as CalendarIcon, 
  Car, 
  UserCheck, 
  Loader2, 
  Clock, 
  Info,
  CheckCircle2
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { calculatePricing, RentalMode, ListingRates, UnavailableRange } from '@gorentals/booking-core';
import { BookingCalendar } from './BookingCalendar';

export interface BookingWidgetListing {
  id: string;
  price_per_day: number;
  security_deposit?: number | null;
  self_drive_rate_paise?: number | null;
  with_driver_rate_paise?: number | null;
  deposit_paise?: number | null;
  advance_pct?: number | null;
  min_rental_days?: number | null;
  driver_option?: 'self_drive' | 'with_driver' | 'both' | string | null;
  driver_notes?: string | null;
  fleet_total_units?: number | null;
  fleet_active_units?: number | null;
}

interface BookingWidgetProps {
  listing: BookingWidgetListing;
  initialUnavailableRanges?: UnavailableRange[];
  onDatesChange?: (range: DateRange | undefined) => void;
  className?: string;
}

export function BookingWidget({
  listing,
  initialUnavailableRanges = [],
  onDatesChange,
  className = '',
}: BookingWidgetProps) {
  const router = useRouter();

  // 1. Rental Mode State
  const defaultMode: RentalMode = listing.driver_option === 'with_driver' ? 'WITH_DRIVER' : 'SELF_DRIVE';
  const [rentalMode, setRentalMode] = useState<RentalMode>(defaultMode);
  const offersBoth = listing.driver_option === 'both' || !listing.driver_option;
  const offersWithDriver = listing.driver_option === 'with_driver' || offersBoth;
  const offersSelfDrive = listing.driver_option === 'self_drive' || offersBoth;

  // Keep rentalMode synchronized with driver_option constraints
  useEffect(() => {
    if (listing.driver_option === 'with_driver') {
      setRentalMode('WITH_DRIVER');
    } else if (listing.driver_option === 'self_drive') {
      setRentalMode('SELF_DRIVE');
    }
  }, [listing.driver_option]);

  // 2. Dates & Availability State
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>();
  const [unavailableRanges, setUnavailableRanges] = useState<UnavailableRange[]>(initialUnavailableRanges);
  const [isLoadingAvailability, setIsLoadingAvailability] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Authoritative rates
  const rates: ListingRates = useMemo(() => {
    const fallbackDailyPaise = Math.round(listing.price_per_day * 100);
    return {
      selfDriveRatePaise: listing.self_drive_rate_paise || fallbackDailyPaise,
      withDriverRatePaise: listing.with_driver_rate_paise || Math.round(fallbackDailyPaise * 1.35),
      depositPaise: listing.deposit_paise ?? Math.round((listing.security_deposit || 0) * 100),
      advancePct: Number(listing.advance_pct) || 0.20,
      minRentalDays: listing.min_rental_days || 1,
      gstRate: 0,
    };
  }, [listing]);

  // Fetch real-time unavailable ranges from Supabase RPC
  const refreshAvailability = async () => {
    setIsLoadingAvailability(true);
    try {
      const { data, error } = await supabase.rpc('get_listing_unavailable_ranges', {
        p_listing_id: listing.id,
      });
      if (error) throw error;
      if (data) {
        setUnavailableRanges(data);
      }
    } catch (err) {
      console.error('[BookingWidget] refreshAvailability error:', err);
    } finally {
      setIsLoadingAvailability(false);
    }
  };

  useEffect(() => {
    if (initialUnavailableRanges.length === 0) {
      refreshAvailability();
    }
  }, [listing.id]);

  const handleSelectRange = (range: DateRange | undefined) => {
    setSelectedRange(range);
    onDatesChange?.(range);
    if (range?.from && range?.to) {
      setCalendarOpen(false);
    }
  };

  // 3. Dynamic Pricing Calculation
  const pricing = useMemo(() => {
    if (!selectedRange?.from || !selectedRange?.to) return null;
    return calculatePricing(
      format(selectedRange.from, 'yyyy-MM-dd'),
      format(selectedRange.to, 'yyyy-MM-dd'),
      rentalMode,
      rates
    );
  }, [selectedRange, rentalMode, rates]);

  // 4. Atomic Lock & Reservation Submission
  const handleReserve = async () => {
    if (!selectedRange?.from || !selectedRange?.to) {
      toast.error('Please select pickup and drop-off dates');
      setCalendarOpen(true);
      return;
    }

    if (pricing && pricing.days < rates.minRentalDays) {
      toast.error(`Minimum rental duration is ${rates.minRentalDays} day(s)`);
      return;
    }

    setIsSubmitting(true);
    try {
      const startDateStr = format(selectedRange.from, 'yyyy-MM-dd');
      const endDateStr = format(selectedRange.to, 'yyyy-MM-dd');

      const res = await fetch('/api/bookings/lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          rentalMode,
          startDate: startDateStr,
          endDate: endDateStr,
          lockMinutes: 10,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 401) {
        toast.error(data?.error || 'Please sign in to reserve this vehicle.');
        router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
        return;
      }

      if (res.status === 403) {
        toast.error(data?.error || 'You do not have permission to book this listing.');
        return;
      }

      if (res.status === 409) {
        toast.error(data?.error || 'Selected dates are no longer available.');
        await refreshAvailability();
        return;
      }

      if (res.status === 400) {
        toast.error(data?.error || 'Invalid booking dates or rental options.');
        return;
      }

      if (!res.ok || !data?.success || !data?.bookingId) {
        toast.error(data?.error || 'Unable to hold reservation for selected dates');
        await refreshAvailability();
        return;
      }

      toast.success('Inventory held! Redirecting to secure checkout...');
      router.push(`/checkout?item=${listing.id}&booking_id=${data.bookingId}&start=${startDateStr}&end=${endDateStr}&rental_mode=${rentalMode}`);
    } catch (err: any) {
      console.error('[BookingWidget] acquire_booking_lock error:', err);
      toast.error(err?.message || 'Failed to lock dates. Please try again.');
      await refreshAvailability();
    } finally {
      setIsSubmitting(false);
    }
  };

  const dailyRatePaise = rentalMode === 'WITH_DRIVER' ? rates.withDriverRatePaise : rates.selfDriveRatePaise;

  return (
    <div
      data-testid="booking-widget"
      className={`w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl space-y-5 ${className}`}
    >
      {/* Price Header */}
      <div className="flex items-baseline justify-between">
        <div>
          <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(dailyRatePaise / 100)}
          </span>
          <span className="text-xs font-semibold text-slate-500 ml-1">/ day</span>
        </div>
        <div className="flex items-center gap-1 text-xs font-bold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full">
          <Clock className="w-3.5 h-3.5" />
          <span>Instant Lock</span>
        </div>
      </div>

      {/* Mode Switcher */}
      {offersBoth ? (
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
          <button
            type="button"
            data-testid="booking-mode-self-drive"
            onClick={() => setRentalMode('SELF_DRIVE')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
              rentalMode === 'SELF_DRIVE'
                ? 'bg-white dark:bg-slate-900 text-brand-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <Car className="w-3.5 h-3.5" />
            <span>Self-Drive</span>
          </button>
          <button
            type="button"
            data-testid="booking-mode-with-driver"
            onClick={() => setRentalMode('WITH_DRIVER')}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
              rentalMode === 'WITH_DRIVER'
                ? 'bg-white dark:bg-slate-900 text-brand-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>With Driver</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 py-2.5 px-3 bg-slate-100 dark:bg-slate-800/60 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200">
          {offersWithDriver ? (
            <>
              <UserCheck className="w-4 h-4 text-brand-600 flex-shrink-0" />
              <span>With Driver (Chauffeur Service Included)</span>
            </>
          ) : (
            <>
              <Car className="w-4 h-4 text-brand-600 flex-shrink-0" />
              <span>Self-Drive Only</span>
            </>
          )}
        </div>
      )}

      {/* Date Matrix Trigger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 grid grid-cols-1 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setCalendarOpen(!calendarOpen)}
          className="p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Pickup</span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {selectedRange?.from ? format(selectedRange.from, 'dd MMM yyyy') : 'Add Date'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setCalendarOpen(!calendarOpen)}
          className="p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Drop-off</span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {selectedRange?.to ? format(selectedRange.to, 'dd MMM yyyy') : 'Add Date'}
          </span>
        </button>
      </div>

      {/* Expandable Dual-Month Calendar */}
      {calendarOpen && (
        <div className="pt-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <BookingCalendar
            selected={selectedRange}
            onSelect={handleSelectRange}
            unavailableRanges={unavailableRanges}
            numberOfMonths={1}
            lowStockCount={
              typeof listing.fleet_total_units === 'number' &&
              listing.fleet_total_units > 1 &&
              typeof listing.fleet_active_units === 'number' &&
              listing.fleet_active_units > 0 &&
              listing.fleet_active_units <= 3
                ? listing.fleet_active_units
                : null
            }
          />
        </div>
      )}

      {/* Price Breakdown */}
      {pricing ? (
        <div className="space-y-3 pt-2 text-xs">
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>
              {formatCurrency(pricing.dailyRatePaise / 100)} × {pricing.days} day{pricing.days > 1 ? 's' : ''}
            </span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(pricing.baseRentalPaise / 100)}
            </span>
          </div>

          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1">
              <span>Platform & Trip Fee (5%)</span>
            </span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(pricing.platformFeePaise / 100)}
            </span>
          </div>

          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1">
              <span>Security Deposit</span>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1 rounded">Refundable</span>
            </span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(pricing.depositPaise / 100)}
            </span>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="flex justify-between items-baseline">
              <span className="font-bold text-slate-900 dark:text-slate-100">Total Trip Cost</span>
              <span className="text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatCurrency((pricing.tripTotalPaise + pricing.depositPaise) / 100)}
              </span>
            </div>
          </div>

          {/* Payment Split Highlight */}
          <div className="p-3 bg-brand-50/70 border border-brand-100 rounded-xl space-y-1.5">
            <div className="flex justify-between items-center text-xs font-bold text-brand-900">
              <span>Payable Now ({Math.round((Number(listing.advance_pct) || 0.20) * 100)}% Advance + Deposit):</span>
              <span className="tabular-nums text-brand-700">{formatCurrency(pricing.advanceDueTodayPaise / 100)}</span>
            </div>
            <div className="flex justify-between items-center text-[11px] text-brand-800">
              <span>Remaining at Handover:</span>
              <span className="tabular-nums font-semibold">{formatCurrency(pricing.balanceAtHandoverPaise / 100)}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl text-slate-500 text-xs">
          <CalendarIcon className="w-4 h-4 text-slate-400" />
          <span>Select dates to calculate instant price & availability</span>
        </div>
      )}

      {/* CTA Button */}
      <button
        type="button"
        data-testid="booking-submit-cta"
        onClick={handleReserve}
        disabled={isSubmitting}
        className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Locking Reservation...</span>
          </>
        ) : (
          <span>Reserve Now & Hold (10 mins)</span>
        )}
      </button>

      {/* Trust Guarantee */}
      <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="w-4 h-4" />
        <span>100% Refundable Security Deposit Guarantee</span>
      </div>
    </div>
  );
}

export default BookingWidget;
