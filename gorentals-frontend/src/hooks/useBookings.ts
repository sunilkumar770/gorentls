'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase, subscribeToOwnerBookings } from '@/lib/supabase';
import type { Booking } from '@/types';
import { toast } from 'react-hot-toast';

import { resolveImageUrl } from '@/lib/utils';
import { getOwnerBookingsAction, type OwnerBookingItem } from '@/app/actions/bookings';
import { getSwrCache, setSwrCache } from '@/lib/swrCache';

function getOwnerCacheUserId(): string {
  try {
    if (typeof window !== 'undefined') {
      const userStr = window.localStorage.getItem('gorentals_user');
      if (userStr) {
        const u = JSON.parse(userStr);
        if (u && u.id) return String(u.id);
      }
    }
  } catch {
    // ignore storage access errors
  }
  return 'owner';
}

function mapBooking(data: any): Booking {
  const listingData = Array.isArray(data.listings) ? data.listings[0] : data.listings;
  const renterData = Array.isArray(data.renter) ? data.renter[0] : data.renter;
  const ownerData = listingData ? (Array.isArray(listingData.users) ? listingData.users[0] : listingData.users) : undefined;
  const rawImages = listingData ? (Array.isArray(listingData.images) ? listingData.images : []) : [];
  const listingImages = rawImages.map(resolveImageUrl).filter(Boolean) as string[];

  return {
    id: String(data.id),
    listing: {
      id: String(listingData?.id || ''),
      title: listingData?.title || '',
      city: listingData?.city || '',
      state: listingData?.state || '',
      pricePerDay: Number(listingData?.price_per_day) || 0,
      securityDeposit: Number(listingData?.security_deposit) || 0,
      images: listingImages,
      listing_images: listingImages.map((url: string, idx: number) => ({
        id: `${listingData?.id}-img-${idx}`,
        image_url: url,
        is_primary: idx === 0,
      })),
      type: listingData?.type || 'General',
    },
    renter: {
      id: String(renterData?.id || ''),
      fullName: renterData?.full_name || '',
      email: renterData?.email || '',
      phone: renterData?.phone || '',
    },
    owner: {
      id: String(ownerData?.id || ''),
      fullName: ownerData?.full_name || '',
      email: ownerData?.email || '',
      phone: ownerData?.phone || '',
    },
    startDate: data.start_date,
    endDate: data.end_date,
    totalDays: Number(data.total_days),
    rentalAmount: Number(data.rental_amount),
    securityDeposit: Number(data.security_deposit),
    totalAmount: Number(data.total_amount),
    gstAmount: Number(data.gst_amount),
    platformFee: Number(data.platform_fee),
    status: data.status,
    paymentStatus: data.payment_status,
    message: data.message ?? '',
    razorpayOrderId: data.razorpay_order_id ?? undefined,
    razorpayPaymentId: data.razorpay_payment_id ?? undefined,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

const BOOKING_QUERY = `
  *,
  listings (
    id, title, city, state, price_per_day, security_deposit, images, type,
    users (id, full_name, email, phone)
  ),
  renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
`;

const OWNER_BOOKING_QUERY = `
  *,
  listings!inner (
    id, title, city, state, price_per_day, security_deposit, images, type,
    owner_id,
    users (id, full_name, email, phone)
  ),
  renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
`;

// ── Renter: my bookings ─────────────────────────────────────────────
export function useRenterBookings(userId?: string) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async (isSilent = false) => {
    if (userId === undefined) {
      setLoading(false);
      return;
    }
    if (!userId) {
      setBookings([]);
      setLoading(false);
      return;
    }
    try {
      if (!isSilent) setLoading(true);
      setError(null);
      const { data, error: err } = await supabase
        .from('bookings')
        .select(BOOKING_QUERY)
        .eq('renter_id', userId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      const mapped = (data || []).map(mapBooking);
      setBookings(mapped);
      setSwrCache(`renter-bookings:${userId}`, mapped);
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load bookings.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      if (userId === '') {
        setBookings([]);
      }
      setLoading(false);
      return;
    }
    const cached = getSwrCache<Booking[]>(`renter-bookings:${userId}`);
    if (cached) {
      setBookings(cached.data);
      setLoading(false);
      void refetch(true);
    } else {
      void refetch(false);
    }
  }, [userId, refetch]);

  return { bookings, loading, error, refetch };
}


export interface EnrichedOwnerBooking extends Booking {
  advanceAmount?: number;
  remainingAmount?: number;
  escrowStatus?: string;
  hasConflict?: boolean;
  conflictDetails?: string | null;
  renterVerified?: boolean;
}

function mapOwnerItemToBooking(item: OwnerBookingItem): EnrichedOwnerBooking {
  const listingImages = item.listingImage ? [item.listingImage] : [];
  return {
    id: item.id,
    listing: {
      id: item.listingId,
      title: item.listingTitle,
      city: item.city,
      state: item.state,
      pricePerDay: item.pricePerDay,
      securityDeposit: item.securityDeposit,
      images: listingImages,
      listing_images: listingImages.map((url, idx) => ({
        id: `${item.listingId}-img-${idx}`,
        image_url: url,
        is_primary: idx === 0,
      })),
      type: item.listingType || 'General',
    },
    renter: {
      id: item.renterId,
      fullName: item.renterName,
      email: item.renterEmail,
      phone: item.renterPhone,
    },
    owner: {
      id: '',
      fullName: '',
      email: '',
      phone: '',
    },
    startDate: item.startDate,
    endDate: item.endDate,
    checkInDate: item.startDate,
    checkOutDate: item.endDate,
    totalDays: item.totalDays,
    rentalAmount: item.rentalAmount,
    securityDeposit: item.securityDeposit,
    totalAmount: item.totalAmount,
    advanceAmount: item.advanceAmount,
    remainingAmount: item.remainingAmount,
    platformFee: item.platformFee,
    status: item.status as any,
    bookingStatus: item.bookingStatus || item.status,
    paymentStatus: item.paymentStatus as any,
    escrowStatus: item.escrowStatus,
    message: item.message || '',
    razorpayOrderId: item.razorpayOrderId ?? undefined,
    razorpayPaymentId: item.razorpayPaymentId ?? undefined,
    hasConflict: item.hasConflict,
    conflictDetails: item.conflictDetails,
    renterVerified: item.renterVerified,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export interface UseOwnerBookingsOptions {
  enabled?: boolean;
  showToast?: boolean;
}

// ── Owner: their listings' bookings ────────────────────────────────
export function useOwnerBookings(options: UseOwnerBookingsOptions = {}) {
  const { enabled = true, showToast = true } = options;
  const [bookings, setBookings] = useState<EnrichedOwnerBooking[]>([]);
  const [rawItems, setRawItems] = useState<OwnerBookingItem[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      setError(null);
      const res = await getOwnerBookingsAction();
      if (res.error) {
        if (res.error === 'UNAUTHORIZED') {
          setBookings([]);
          setRawItems([]);
          setError('UNAUTHORIZED');
          return;
        }
        throw new Error(res.error);
      }
      const data = res.data || [];
      const mapped = data.map(mapOwnerItemToBooking);
      setRawItems(data);
      setBookings(mapped);
      setSwrCache(`owner-bookings:${getOwnerCacheUserId()}`, { bookings: mapped, rawItems: data });
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load bookings.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    const cached = getSwrCache<{ bookings: EnrichedOwnerBooking[]; rawItems: OwnerBookingItem[] }>(
      `owner-bookings:${getOwnerCacheUserId()}`
    );
    if (cached) {
      setRawItems(cached.data.rawItems);
      setBookings(cached.data.bookings);
      setLoading(false);
      refetch(true);
    } else {
      refetch();
    }

    let userId = 'anon';
    try {
      if (typeof window !== 'undefined') {
        const userStr = window.localStorage.getItem('gorentals_user');
        if (userStr) {
          const u = JSON.parse(userStr);
          if (u && u.id) userId = u.id;
        }
      }
    } catch (e) {
      // ignore storage access errors
    }

    let unsubscribe: (() => void) | undefined;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    const startPollingFallback = () => {
      if (!pollInterval) {
        pollInterval = setInterval(() => {
          refetch(true);
        }, 30000);
      }
    };

    try {
      unsubscribe = subscribeToOwnerBookings(
        userId,
        (payload) => {
          try {
            refetch(true);
            if (showToast && payload?.eventType === 'INSERT') {
              toast.success('New booking request received!');
            }
          } catch (listenerErr) {
            console.warn('[useOwnerBookings] Listener callback error:', listenerErr);
          }
        },
        (err) => {
          // Runtime channel failure or error callback degradation to periodic polling
          console.warn('[useOwnerBookings] Realtime channel failure, degrading to periodic polling:', err);
          startPollingFallback();
        }
      );
    } catch (realtimeErr) {
      // Defensive degradation: if realtime setup throws, fall back to 30s polling
      console.warn('[useOwnerBookings] Realtime subscription threw, degrading to periodic polling:', realtimeErr);
      startPollingFallback();
    }

    return () => {
      if (pollInterval) {
        clearInterval(pollInterval);
      }
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch (unsubErr) {
          console.warn('[useOwnerBookings] Error during realtime unsubscribe:', unsubErr);
        }
      }
    };
  }, [enabled, showToast, refetch]);

  return { bookings, rawItems, loading, error, refetch };
}


