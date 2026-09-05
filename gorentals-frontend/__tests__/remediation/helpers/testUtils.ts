// gorentals-frontend/__tests__/remediation/helpers/testUtils.ts
import crypto from 'crypto';

export interface TestUser {
  id: string;
  fullName: string;
  email: string;
  role: 'RENTER' | 'OWNER' | 'ADMIN' | 'SUPER_ADMIN';
  userType: 'RENTER' | 'OWNER' | 'ADMIN' | 'SUPER_ADMIN';
  isVerified: boolean;
  listingCount?: number;
}

export const MOCK_USERS = {
  guest: null as TestUser | null,
  renter: {
    id: '10000000-0000-0000-0000-000000000001',
    fullName: 'Rahul Verma',
    email: 'rahul.verma@example.com',
    role: 'RENTER' as const,
    userType: 'RENTER' as const,
    isVerified: true,
    listingCount: 0,
  },
  newOwner: {
    id: '20000000-0000-0000-0000-000000000002',
    fullName: 'Ananya Rao',
    email: 'ananya.rao@example.com',
    role: 'OWNER' as const,
    userType: 'OWNER' as const,
    isVerified: false,
    listingCount: 0,
  },
  activeOwner: {
    id: '30000000-0000-0000-0000-000000000003',
    fullName: 'Sunil Teja',
    email: 'sunil.teja@example.com',
    role: 'OWNER' as const,
    userType: 'OWNER' as const,
    isVerified: true,
    listingCount: 5,
  },
  admin: {
    id: '40000000-0000-0000-0000-000000000004',
    fullName: 'Aditi Sharma',
    email: 'admin.aditi@gorentls.com',
    role: 'ADMIN' as const,
    userType: 'ADMIN' as const,
    isVerified: true,
    listingCount: 15,
  },
};

export const MOCK_STORES = [
  {
    id: 'store-1',
    name: 'Hyderabad Lens & Cinema Hub',
    owner_name: 'Vikram Reddy',
    avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100',
    city: 'hyderabad',
    listing_count: 8,
    is_verified: true,
    rating: 4.9,
    categories: ['cameras', 'electronics'],
  },
  {
    id: 'store-2',
    name: 'Banjara Hills Moto Rentals',
    owner_name: 'Karthik Raju',
    avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100',
    city: 'hyderabad',
    listing_count: 12,
    is_verified: true,
    rating: 4.8,
    categories: ['bikes'],
  },
  {
    id: 'store-3',
    name: 'Gachibowli Audio & Stage Rentals',
    owner_name: 'Neha Gupta',
    avatar_url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100',
    city: 'hyderabad',
    listing_count: 6,
    is_verified: true,
    rating: 4.7,
    categories: ['events'],
  },
];

/**
 * Checks whether a formatted currency string strictly enforces non-breaking space (\u00A0)
 * between the currency symbol and numeric amount, and has no breaking spaces (U+0020).
 */
export function isNonBreakingCurrency(formatted: string): boolean {
  if (!formatted) return false;
  // Must contain ₹
  if (!formatted.includes('₹')) return false;
  // Must contain non-breaking space (0x00A0)
  const hasNbsp = formatted.includes('\u00A0');
  // Must NOT contain normal ASCII space (0x0020) right after ₹
  const hasBreakingSpaceAfterRupee = /₹[ ]+\d/.test(formatted);
  return hasNbsp && !hasBreakingSpaceAfterRupee;
}

/**
 * Generate test Supabase JWT token
 */
export function createMockToken(user: TestUser, secret: string = 'test-jwt-secret-key-at-least-32-chars-long!'): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    app_metadata: {
      user_type: user.userType,
      role: user.role,
    },
    user_metadata: {
      full_name: user.fullName,
      user_type: user.userType,
    },
    exp: now + 3600,
    iat: now,
  };

  const encHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${encHeader}.${encPayload}`)
    .digest('base64url');

  return `${encHeader}.${encPayload}.${signature}`;
}
