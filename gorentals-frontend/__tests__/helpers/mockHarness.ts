// gorentals-frontend/__tests__/helpers/mockHarness.ts
import crypto from 'crypto';

export interface MockJWTOptions {
  sub: string;
  email?: string;
  fullName?: string;
  userType?: 'RENTER' | 'OWNER' | 'ADMIN';
  role?: string;
  expSeconds?: number;
  iatSeconds?: number;
}

/**
 * Generate a test JWT (HS256) matching Supabase token payload format
 */
export function generateTestJWT(options: MockJWTOptions, secret: string = 'test-jwt-secret-key-at-least-32-chars-long!'): string {
  const header = {
    alg: 'HS256',
    typ: 'JWT',
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = options.expSeconds !== undefined ? options.expSeconds : nowSec + 3600;
  const iatSec = options.iatSeconds !== undefined ? options.iatSeconds : nowSec;

  const payload = {
    sub: options.sub,
    email: options.email || 'user@example.com',
    role: 'authenticated',
    app_metadata: {
      user_type: options.userType || 'RENTER',
      role: options.role || options.userType || 'RENTER',
    },
    user_metadata: {
      full_name: options.fullName || 'Test User',
      name: options.fullName || 'Test User',
      user_type: options.userType || 'RENTER',
    },
    exp: expSec,
    iat: iatSec,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

/**
 * Generate a Razorpay payment signature
 */
export function generateRazorpaySignature(orderId: string, paymentId: string, secret: string = 'test_rzp_secret_key_123'): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

/**
 * Generate a Razorpay webhook signature
 */
export function generateWebhookSignature(rawBody: string, secret: string = 'test_webhook_secret_primary_123'): string {
  return crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
}

/**
 * Haversine formula distance in kilometers (mirrors PostGIS ST_DistanceSphere)
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Check if two date ranges overlap
 * Overlap condition: (StartA < EndB) AND (EndA > StartB)
 */
export function isDateRangeOverlapping(
  startA: string | Date,
  endA: string | Date,
  startB: string | Date,
  endB: string | Date
): boolean {
  const sA = new Date(startA).getTime();
  const eA = new Date(endA).getTime();
  const sB = new Date(startB).getTime();
  const eB = new Date(endB).getTime();

  return sA < eB && eA > sB;
}

/**
 * Double-Entry Ledger In-Memory Simulator for testing
 */
export interface LedgerEntry {
  id: string;
  bookingId: string;
  account: 'BANK_SETTLEMENT' | 'RENTER_ESCROW' | 'OWNER_ESCROW' | 'SECURITY_HOLD' | 'PLATFORM_FEE' | 'GST' | 'TDS';
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
  description: string;
  createdAt: string;
}

export class MockLedgerBook {
  private entries: LedgerEntry[] = [];

  public recordTransaction(
    bookingId: string,
    account: LedgerEntry['account'],
    direction: LedgerEntry['direction'],
    amount: number,
    description: string
  ): LedgerEntry {
    const entry: LedgerEntry = {
      id: crypto.randomUUID(),
      bookingId,
      account,
      direction,
      amount: Math.round(amount * 100) / 100,
      description,
      createdAt: new Date().toISOString(),
    };
    this.entries.push(entry);
    return entry;
  }

  public getEntriesForBooking(bookingId: string): LedgerEntry[] {
    return this.entries.filter((e) => e.bookingId === bookingId);
  }

  public getAccountBalance(account: LedgerEntry['account']): number {
    return this.entries
      .filter((e) => e.account === account)
      .reduce((sum, e) => (e.direction === 'CREDIT' ? sum + e.amount : sum - e.amount), 0);
  }

  public verifyTotalDebitsEqualCredits(): boolean {
    const totalDebits = this.entries
      .filter((e) => e.direction === 'DEBIT')
      .reduce((sum, e) => sum + e.amount, 0);
    const totalCredits = this.entries
      .filter((e) => e.direction === 'CREDIT')
      .reduce((sum, e) => sum + e.amount, 0);
    return Math.abs(totalDebits - totalCredits) < 0.001;
  }
}
