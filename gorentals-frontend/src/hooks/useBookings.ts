'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Booking } from '@/types';

import { resolveImageUrl } from '@/lib/utils';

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (userId === undefined) return;
    if (!userId) {
      setBookings([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await supabase
        .from('bookings')
        .select(BOOKING_QUERY)
        .eq('renter_id', userId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setBookings((data || []).map(mapBooking));
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { refetch(); }, [refetch]);

  return { bookings, loading, error, refetch };
}

// ── Owner: their listings' bookings ────────────────────────────────
export function useOwnerBookings() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setBookings([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      const { data, error: err } = await supabase
        .from('bookings')
        .select(OWNER_BOOKING_QUERY)
        .or(`renter_id.eq.${user.id},listings.owner_id.eq.${user.id}`)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setBookings((data || []).map(mapBooking));
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load bookings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  return { bookings, loading, error, refetch };
}
