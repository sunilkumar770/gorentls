import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { getTodayIST } from '@/utils/dateIST';

const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'text-color': [
        'text-text-primary',
        'text-text-secondary',
        'text-text-tertiary',
        'text-text-muted',
        'text-text-inverse',
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return customTwMerge(clsx(inputs));
}

/**
 * Safely serialize an object for embedding inside `<script type="application/ld+json">`.
 * Escapes `<`, `>`, `&`, and Unicode line terminators to prevent stored XSS / script breakout.
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ── Date utilities ────────────────────────────────────────────
export function formatDate(dateString: string | undefined | null): string {
  if (!dateString) return '—';
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

export function formatDateShort(dateString: string | undefined | null): string {
  if (!dateString) return '—';
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short',
  });
}

/** Minimum 1 day between start and end */
export function daysBetween(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  return Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)));
}

/** Returns today's date as YYYY-MM-DD in IST for HTML date input min= */
export function todayISO(): string {
  return getTodayIST();
}

/** Returns tomorrow's date as YYYY-MM-DD in IST */
export function tomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return getTodayIST(d);
}

// ── Currency ──────────────────────────────────────────────────
export function formatCurrency(amount: number): string {
  const num = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const isNeg = num < 0;
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(abs);
  return `${isNeg ? '-' : ''}₹\u00A0${formatted}`;
}

// ── Booking date normaliser ───────────────────────────────────
// Backend may send startDate OR checkInDate — always use these helpers.
export function getBookingStart(b: {
  startDate?: string; checkInDate?: string;
}): string {
  return b.startDate ?? b.checkInDate ?? '';
}

export function getBookingEnd(b: {
  endDate?: string; checkOutDate?: string;
}): string {
  return b.endDate ?? b.checkOutDate ?? '';
}

// ── Payment status helpers ────────────────────────────────────
export function isPaid(paymentStatus: string | undefined): boolean {
  return paymentStatus === 'COMPLETED' || paymentStatus === 'PAID';
}

export function isActiveBooking(status: string | undefined): boolean {
  return (
    status === 'CONFIRMED' ||
    status === 'IN_USE'
  );
}

// ── Listing image resolver ────────────────────────────────────
// Backend returns `images: string[] | null` (plain URLs).
// Legacy type had `listing_images: { image_url }[]`.
// This helper normalises both so components never break.
const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=600&q=80';

export function getListingImage(
  listing: {
    images?: string[] | null;
    listing_images?: { image_url: string; is_primary?: boolean }[];
  } | null | undefined,
): string {
  if (!listing) return FALLBACK_IMAGE;
  if (listing.images && listing.images.length > 0) return listing.images[0];
  if (listing.listing_images && listing.listing_images.length > 0) {
    const primary = listing.listing_images.find(i => i.is_primary);
    return primary?.image_url ?? listing.listing_images[0].image_url;
  }
  return FALLBACK_IMAGE;
}

export function resolveImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('//')) return `https:${path}`;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://snxcehmbwdqrsyxjhene.supabase.co';
  const cleanPath = path.replace(/^\//, '');
  if (cleanPath.startsWith('storage/v1/object/public/')) {
    return `${supabaseUrl}/${cleanPath}`;
  }
  if (cleanPath.startsWith('listing-images/')) {
    return `${supabaseUrl}/storage/v1/object/public/${cleanPath}`;
  }
  return `${supabaseUrl}/storage/v1/object/public/listing-images/${cleanPath}`;
}

/** Format a number as Indian Rupees (₹1,23,456) */
export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount).replace(/\s+/g, '\u00A0');
}

