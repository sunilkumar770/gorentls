// src/services/bookings.ts — COMPLETE SUPABASE-ONLY FILE
// Direct Supabase query and transactional safety

import { supabase } from '@/lib/supabase';
import type { Booking, BookingStatus, PaymentStatus } from '@/types';
import { PRICING_CONFIG } from '@/lib/pricing';


import { createBookingAction } from '@/app/actions/bookings';

export interface CreateBookingRequest {
  listingId:       string;
  startDate:       string;   // YYYY-MM-DD
  endDate:         string;   // YYYY-MM-DD
  quoteId:         string;
  rentalMode?:     string;
}

import { resolveImageUrl } from '@/lib/utils';

function mapBookingResponse(data: any): Booking {
  const listingData = Array.isArray(data.listings) ? data.listings[0] : data.listings;
  const renterData = Array.isArray(data.renter) ? data.renter[0] : data.renter;
  const ownerData = listingData ? (Array.isArray(listingData.users) ? listingData.users[0] : listingData.users) : undefined;

  const rawImages = listingData ? (Array.isArray(listingData.images) ? listingData.images : []) : [];
  const resolvedImages = rawImages.map(resolveImageUrl).filter(Boolean) as string[];

  return {
    id: String(data.id),
    listing: {
      id: String(listingData?.id || ''),
      title: listingData?.title || '',
      city: listingData?.city || listingData?.location || '',
      state: listingData?.state || '',
      location: listingData?.location || listingData?.city || '',
      pricePerDay: Number(listingData?.price_per_day) || 0,
      securityDeposit: Number(listingData?.security_deposit) || 0,
      offers_self_drive: listingData?.offers_self_drive ?? listingData?.offersSelfDrive,
      offers_with_driver: listingData?.offers_with_driver ?? listingData?.offersWithDriver,
      self_drive_price_per_day: listingData?.self_drive_price_per_day !== undefined && listingData?.self_drive_price_per_day !== null ? Number(listingData.self_drive_price_per_day) : null,
      with_driver_price_per_day: listingData?.with_driver_price_per_day !== undefined && listingData?.with_driver_price_per_day !== null ? Number(listingData.with_driver_price_per_day) : null,
      images: resolvedImages,
      listing_images: resolvedImages.map((url: string, idx: number) => ({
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
    rental_mode: data.rental_mode ?? data.rentalMode ?? null,
    rentalMode: data.rental_mode ?? data.rentalMode ?? null,
    status: data.status as BookingStatus,
    paymentStatus: data.payment_status as PaymentStatus,
    message: data.message ?? '',
    razorpayOrderId: data.razorpay_order_id ?? undefined,
    razorpayPaymentId: data.razorpay_payment_id ?? undefined,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function createBooking(data: CreateBookingRequest): Promise<Booking> {
  const result = await createBookingAction({
    listingId: data.listingId,
    startDate: data.startDate,
    endDate: data.endDate,
    quoteId: data.quoteId,
    rentalMode: data.rentalMode,
  });

  if (result.error) {
    throw new Error(result.error);
  }

  if (!result.data || !result.data.id) {
    throw new Error('Failed to create booking reservation: No booking ID returned.');
  }

  const bookingId = String(result.data.id);
  return getBooking(bookingId);
}

export async function getBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, location, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .eq('id', bookingId)
    .single();

  if (error) throw error;
  return mapBookingResponse(data);
}

export function normaliseBookings(data: unknown): Booking[] {
  if (Array.isArray(data)) return data as Booking[];
  if (data && typeof data === 'object' && 'content' in data) {
    return (data as { content: Booking[] }).content;
  }
  return [];
}

export async function getMyBookings(page = 0, size = 20): Promise<Booking[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const from = page * size;
  const to = from + size - 1;

  const { data, error } = await supabase
    .from('bookings')
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, location, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .eq('renter_id', user.id)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw error;
  return (data || []).map(mapBookingResponse);
}

export async function getOwnerBookings(page = 0, size = 20): Promise<Booking[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const from = page * size;
  const to = from + size - 1;

  const { data, error } = await supabase
    .from('bookings')
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings!inner (
        id, title, city, state, location, price_per_day, security_deposit, images, type,
        owner_id,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .eq('listings.owner_id', user.id)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw error;
  return (data || []).map(mapBookingResponse);
}

import {
  cancelBookingAction,
  acceptBookingAction,
  rejectBookingAction,
  completeBookingAction
} from '@/app/actions/bookings';

export async function cancelBooking(bookingId: string): Promise<Booking> {
  const result = await cancelBookingAction(bookingId);
  if (result.error) {
    throw new Error(result.error);
  }
  return getBooking(bookingId);
}

export async function acceptBooking(bookingId: string): Promise<Booking> {
  const result = await acceptBookingAction(bookingId);
  if (result.error) {
    throw new Error(result.error);
  }
  return getBooking(bookingId);
}

export async function rejectBooking(bookingId: string): Promise<Booking> {
  const result = await rejectBookingAction(bookingId);
  if (result.error) {
    throw new Error(result.error);
  }
  return getBooking(bookingId);
}

export async function completeBooking(bookingId: string): Promise<Booking> {
  const result = await completeBookingAction(bookingId);
  if (result.error) {
    throw new Error(result.error);
  }
  return getBooking(bookingId);
}

export async function downloadReceipt(bookingId: string): Promise<Blob> {
  const booking = await getBooking(bookingId);
  const invoiceText = `
--------------------------------------------------
                 GORENTALS RECEIPT                
--------------------------------------------------
Invoice Date: ${new Date(booking.createdAt).toLocaleDateString()}
Booking ID: ${booking.id}
Listing: ${booking.listing.title}

Renter: ${booking.renter.fullName} (${booking.renter.email})
Owner: ${booking.owner.fullName} (${booking.owner.email})

Duration: ${booking.totalDays} days (${booking.startDate} to ${booking.endDate})

Rental Amount: ₹${booking.rentalAmount}
Security Deposit: ₹${booking.securityDeposit}
GST (${(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%): ₹${booking.gstAmount || 0}
Platform Fee: ₹${booking.platformFee || 0} ${!booking.platformFee ? '(Beta 0%)' : `(${(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)`}
--------------------------------------------------
TOTAL PAID: ₹${booking.totalAmount}
--------------------------------------------------
Status: ${booking.status}
Payment Status: ${booking.paymentStatus}
Thank you for renting with GoRentls!
`;
  return new Blob([invoiceText], { type: 'text/plain' });
}

export async function triggerReceiptDownload(bookingId: string): Promise<void> {
  const blob = await downloadReceipt(bookingId);
  const url  = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}
