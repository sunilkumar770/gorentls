/**
 * GoRentls Canonical Invoice Data Normalizer & PDF Download Client
 *
 * Routes all PDF invoice downloads through the server-side React-PDF endpoint
 * (/api/invoices/[id]/pdf -> services/invoicePdf.tsx).
 */

import { getTodayIST } from '@/utils/dateIST';

export interface InvoiceBookingData {
  id: string;
  renter: {
    name: string;
    email: string;
    phone?: string;
  };
  owner: {
    name: string;
    storeName?: string;
    city?: string;
  };
  listing: {
    title: string;
    pricePerDay: number;
  };
  totalDays: number;
  startDate: string;
  endDate: string;
  subtotal: number;
  platformFee: number;
  platformFeePct?: number;
  gstAmount?: number;
  gstPct?: number;
  securityDeposit?: number;
  advanceAmount?: number;
  remainingAmount?: number;
  totalAmount: number;
  bookingStatus?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paidAt?: string;
}

/**
 * Normalizes any booking representation (raw API response, DB row, or InvoiceBookingData)
 * into a strongly-typed InvoiceBookingData object.
 */
export function formatInvoiceBookingData(raw: any): InvoiceBookingData {
  if (!raw) {
    throw new Error('Cannot format undefined booking data');
  }

  const rawRenter = raw.renter || {};
  const rawListing = raw.listing || raw.listings || {};
  const rawOwner = raw.owner || rawListing.users || rawListing.owner || {};

  const renterName =
    rawRenter.full_name ||
    rawRenter.fullName ||
    rawRenter.name ||
    'Renter';
  const renterEmail = rawRenter.email || 'renter@gorentls.com';
  const renterPhone = rawRenter.phone || '—';

  const ownerName =
    rawOwner.full_name ||
    rawOwner.fullName ||
    rawOwner.name ||
    'Verified Owner';
  const ownerStore =
    rawOwner.storeName ||
    rawOwner.store_name ||
    rawListing.stores?.store_name ||
    rawListing.store_name ||
    ownerName ||
    'GoRentls Partner Store';

  const itemTitle = rawListing.title || rawListing.name || 'Charter Vehicle';
  const pricePerDay = Number(rawListing.pricePerDay || rawListing.price_per_day || 0);

  const totalDays = Number(raw.totalDays || raw.total_days || 1);
  const startDate = raw.startDate || raw.start_date || raw.checkInDate || getTodayIST();
  const endDate = raw.endDate || raw.end_date || raw.checkOutDate || startDate;

  // Subtotal calculation
  const subtotal = Number(
    raw.subtotal !== undefined
      ? raw.subtotal
      : raw.rentalAmount !== undefined
      ? raw.rentalAmount
      : raw.rental_amount !== undefined
      ? raw.rental_amount
      : raw.base_rental_paise !== undefined
      ? Number(raw.base_rental_paise) / 100
      : pricePerDay * totalDays
  );

  // Platform fee (dynamic, fallback 5%)
  const platformFee = Number(
    raw.platformFee !== undefined
      ? raw.platformFee
      : raw.platform_fee !== undefined
      ? raw.platform_fee
      : raw.platform_fee_paise !== undefined
      ? Number(raw.platform_fee_paise) / 100
      : Math.round(subtotal * 0.05)
  );

  const platformFeePct =
    raw.platformFeePct !== undefined
      ? Number(raw.platformFeePct)
      : subtotal > 0
      ? Math.round((platformFee / subtotal) * 1000) / 10
      : 5;

  // GST (dynamic, default 0%)
  const gstAmount = Number(
    raw.gstAmount !== undefined
      ? raw.gstAmount
      : raw.gst_amount !== undefined
      ? raw.gst_amount
      : raw.gst_paise !== undefined
      ? Number(raw.gst_paise) / 100
      : 0
  );

  const gstPct =
    raw.gstPct !== undefined
      ? Number(raw.gstPct)
      : subtotal > 0 && gstAmount > 0
      ? Math.round((gstAmount / subtotal) * 1000) / 10
      : 0;

  // Security deposit
  const securityDeposit = Number(
    raw.securityDeposit !== undefined
      ? raw.securityDeposit
      : raw.security_deposit !== undefined
      ? raw.security_deposit
      : raw.deposit_paise !== undefined
      ? Number(raw.deposit_paise) / 100
      : 0
  );

  const advanceAmount = Number(
    raw.advanceAmount !== undefined
      ? raw.advanceAmount
      : raw.advance_amount !== undefined
      ? raw.advance_amount
      : raw.advance_amount_paise !== undefined
      ? Number(raw.advance_amount_paise) / 100
      : 0
  );

  const remainingAmount = Number(
    raw.remainingAmount !== undefined
      ? raw.remainingAmount
      : raw.remaining_amount !== undefined
      ? raw.remaining_amount
      : raw.balance_handover_paise !== undefined
      ? Number(raw.balance_handover_paise) / 100
      : 0
  );

  // Total amount
  const totalAmount = Number(
    raw.totalAmount !== undefined
      ? raw.totalAmount
      : raw.total_amount !== undefined
      ? raw.total_amount
      : raw.total_trip_paise !== undefined
      ? Number(raw.total_trip_paise) / 100 + securityDeposit
      : subtotal + platformFee + gstAmount + securityDeposit
  );

  const bookingStatus = String(raw.bookingStatus || raw.status || 'PENDING').toUpperCase();
  const paymentStatus = String(raw.paymentStatus || raw.payment_status || 'PENDING').toUpperCase();

  const paymentMethod =
    raw.paymentMethod ||
    raw.payment_method ||
    (raw.razorpayPaymentId || raw.razorpay_payment_id ? 'Razorpay' : 'Online / Store');

  const paidAt =
    raw.paidAt ||
    raw.paid_at ||
    raw.createdAt ||
    raw.created_at ||
    new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  return {
    id: String(raw.id || 'N/A'),
    renter: {
      name: renterName,
      email: renterEmail,
      phone: renterPhone,
    },
    owner: {
      name: ownerName,
      storeName: ownerStore,
      city: rawOwner.city || rawListing.city || 'India',
    },
    listing: {
      title: itemTitle,
      pricePerDay,
    },
    totalDays,
    startDate,
    endDate,
    subtotal,
    platformFee,
    platformFeePct,
    gstAmount,
    gstPct,
    securityDeposit,
    advanceAmount,
    remainingAmount,
    totalAmount,
    bookingStatus,
    paymentStatus,
    paymentMethod,
    paidAt,
  };
}

export interface DownloadInvoiceOptions {
  filename?: string;
}

/**
 * Downloads invoice for the specified booking directly as a vector PDF file
 * rendered by services/invoicePdf.tsx via /api/invoices/[id]/pdf.
 */
export async function downloadRenterInvoice(
  rawBooking: InvoiceBookingData | any,
  options?: DownloadInvoiceOptions
): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Invoice download cannot run during server-side rendering.');
  }

  if (!rawBooking) {
    throw new Error('Booking data is required to generate an invoice.');
  }

  const booking = formatInvoiceBookingData(rawBooking);
  const cleanBookingId = String(booking.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const filename = options?.filename || `GoRentls_Invoice_${cleanBookingId || 'download'}.pdf`;

  const endpoint = `/api/invoices/${booking.id}/pdf`;
  const url =
    window.location?.origin &&
    !window.location.origin.includes('null') &&
    !window.location.origin.includes('blank')
      ? `${window.location.origin}${endpoint}`
      : endpoint;

  let headers: Record<string, string> = {};
  try {
    const { supabase } = await import('@/lib/supabase');
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers = { Authorization: `Bearer ${session.access_token}` };
    }
  } catch {
    // Fall back to cookie authentication
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Failed to download invoice (status ${res.status})`);
  }

  const blob = await res.blob();
  if (blob.size < 1000) {
    throw new Error('Generated PDF appears blank or corrupted (payload size under 1KB threshold).');
  }

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}
