// src/services/bookings.ts — COMPLETE SUPABASE-ONLY FILE
// Direct Supabase query and transactional safety

import { supabase } from '@/lib/supabase';
import type { Booking, BookingStatus, PaymentStatus } from '@/types';
import { PRICING_CONFIG } from '@/lib/pricing';
import { initiateRefundAction } from '@/app/actions/payments';


export interface CreateBookingRequest {
  listingId:       string;
  startDate:       string;   // YYYY-MM-DD
  endDate:         string;   // YYYY-MM-DD
  totalDays:       number;
  rentalAmount:    number;
  securityDeposit: number;
  totalAmount:     number;
  message?:        string;
  gstAmount?:      number;
  platformFee?:    number;
  advancePercentSnapshot?: number;
  advance_percent_snapshot?: number;
}

function mapBookingResponse(data: any): Booking {
  const listingData = data.listings;
  const renterData = data.renter;
  const ownerData = listingData?.users;

  const listingImages = Array.isArray(listingData?.images) ? listingData.images : [];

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
  // STEP 1: Authenticate user — reject if no session
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('You must be logged in to create a booking reservation.');
  }

  // STEP 2: Overlap/conflict check
  const { data: conflicts, error: conflictsError } = await supabase
    .from('blocked_dates')
    .select('id')
    .eq('listing_id', data.listingId)
    .lt('start_date', data.endDate)
    .gt('end_date', data.startDate);

  if (conflictsError) {
    console.error('[bookings] Overlap check failed:', conflictsError);
  } else if (conflicts && conflicts.length > 0) {
    throw new Error('These dates are already booked. Please choose different dates.');
  }

  // Fetch listing details to resolve category, city, owner_id
  const { data: listing, error: listingError } = await supabase
    .from('listings')
    .select('category, city, owner_id')
    .eq('id', data.listingId)
    .single();

  if (listingError || !listing) {
    throw new Error('Failed to find listing details for booking reservation.');
  }

  // Query advance rules from DB (resolves Category, City, Owner hierarchy)
  const { data: advPercent, error: advPercentError } = await supabase
    .rpc('get_advance_percent', {
      p_category_name: listing.category || 'General',
      p_city_name: listing.city || 'Hyderabad',
      p_owner_id: listing.owner_id
    });

  const dbAdvancePercent = advPercent !== null && advPercentError === null ? Number(advPercent) : 20.00;
  const passedAdvance = data.advancePercentSnapshot ?? data.advance_percent_snapshot;
  
  // If the user passed a fraction (e.g. 0.20), use it. If they passed a percentage (e.g. 20.00), convert it.
  const selectedAdvanceDec = passedAdvance !== undefined 
    ? (passedAdvance > 1.0 ? passedAdvance / 100 : passedAdvance) 
    : (dbAdvancePercent / 100);

  const advanceAmount = Math.round(data.rentalAmount * selectedAdvanceDec);
  const remainingAmount = data.rentalAmount - advanceAmount;

  // Insert direct booking into database
  const insertData = {
    listing_id: data.listingId,
    renter_id: user.id,
    start_date: data.startDate,
    end_date: data.endDate,
    starts_at: new Date(data.startDate + 'T00:00:00Z').toISOString(),
    ends_at: new Date(data.endDate + 'T23:59:59Z').toISOString(),
    total_days: data.totalDays,
    rental_amount: data.rentalAmount,
    security_deposit: data.securityDeposit,
    total_amount: data.totalAmount,
    status: 'PENDING_PAYMENT',
    payment_status: 'PENDING',
    booking_status: 'PENDING_PAYMENT',
    escrow_status: 'PENDING',
    advance_amount: advanceAmount,
    remaining_amount: remainingAmount,
    platform_fee: data.platformFee ?? Math.round(data.rentalAmount * PRICING_CONFIG.PLATFORM_FEE_RATE),
    gst_amount: data.gstAmount ?? 0,
    cancellation_policy_snapshot: '50% penalty if cancelled within 24 hours of start',
    advance_percent_snapshot: selectedAdvanceDec,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const { data: insertedBooking, error: insertErr } = await supabase
    .from('bookings')
    .insert(insertData)
    .select()
    .single();

  if (insertErr || !insertedBooking) {
    console.error('[bookings] Direct booking creation failed:', insertErr);
    throw new Error(`Failed to create booking reservation: ${insertErr?.message || 'Unknown database error'}`);
  }

  // Block the dates in blocked_dates table
  const { error: blockErr } = await supabase
    .from('blocked_dates')
    .insert({
      listing_id: data.listingId,
      booking_id: insertedBooking.id,
      start_date: data.startDate,
      end_date: data.endDate,
      reason: 'BOOKING'
    });

  if (blockErr) {
    console.warn('[bookings] Direct date blocking failed, rolling back booking:', blockErr);
    // Cleanup transaction: Delete the created booking to preserve transaction safety
    const { error: deleteErr } = await supabase
      .from('bookings')
      .delete()
      .eq('id', insertedBooking.id);
    if (deleteErr) {
      console.error('[bookings] Failed to rollback orphaned booking:', deleteErr);
    }
    throw new Error(`Failed to block dates for booking: ${blockErr.message}`);
  }

  // Fetch and populate details so mapBookingResponse works perfectly
  const fullBooking = await getBooking(insertedBooking.id);
  return fullBooking;
}

export async function getBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, price_per_day, security_deposit, images, type,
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
        id, title, city, state, price_per_day, security_deposit, images, type,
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
        id, title, city, state, price_per_day, security_deposit, images, type,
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

export async function cancelBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status: 'CANCELLED' })
    .eq('id', bookingId)
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .single();

  if (error) throw error;

  // Release blocked dates
  const { error: bdError } = await supabase
    .from('blocked_dates')
    .delete()
    .eq('booking_id', bookingId);
  if (bdError) console.warn('[bookings] Failed to release blocked dates:', bdError);

  // Initiate gateway-level refund
  try {
    await initiateRefundAction(bookingId, 'CUSTOMER');
  } catch (refErr) {
    console.error('[bookings] Failed to initiate refund:', refErr);
  }

  return mapBookingResponse(data);
}

export async function acceptBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status: 'CONFIRMED' })
    .eq('id', bookingId)
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .single();

  if (error) throw error;
  return mapBookingResponse(data);
}

export async function rejectBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status: 'CANCELLED' })
    .eq('id', bookingId)
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .single();

  if (error) throw error;

  // Release blocked dates
  const { error: bdError } = await supabase
    .from('blocked_dates')
    .delete()
    .eq('booking_id', bookingId);
  if (bdError) console.warn('[bookings] Failed to release blocked dates:', bdError);

  // Initiate gateway-level refund
  try {
    await initiateRefundAction(bookingId, 'OWNER');
  } catch (refErr) {
    console.error('[bookings] Failed to initiate refund:', refErr);
  }

  return mapBookingResponse(data);
}

export async function completeBooking(bookingId: string): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status: 'COMPLETED' })
    .eq('id', bookingId)
    .select(`
      *,
      renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
      listings (
        id, title, city, state, price_per_day, security_deposit, images, type,
        users!listings_owner_id_fkey (id, full_name, email, phone)
      )
    `)
    .single();

  if (error) throw error;
  return mapBookingResponse(data);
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
Platform Fee (${(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%): ₹${booking.platformFee || 0}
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
