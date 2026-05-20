import { supabase } from '@/lib/supabase';
import { createClient } from '@supabase/supabase-js';

// Use service role for admin operations when available
function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(url, key);
}

export interface AdminStats {
  totalUsers: number;
  totalOwners: number;
  totalRenters: number;
  totalListings: number;
  activeListings: number;
  pendingListings: number;
  totalBookings: number;
  activeBookings: number;
  completedBookings: number;
  totalRevenue: number;
  platformCommission: number;
  pendingKYC: number;
  pendingOwnerVerifications: number;
}

export interface AdminPayout {
  id: string;
  bookingId: string;
  ownerId: string;
  grossAmount: number;
  tdsAmount: number;
  netAmount: number;
  status: 'PENDING' | 'INITIATED' | 'SUCCESS' | 'FAILED' | 'ON_HOLD';
  scheduledAt: string | null;
  executedAt: string | null;
  failureReason: string | null;
  rpPayoutId: string | null;
  fundAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  retryCount: number;
  nextRetryAt: string | null;
}

export interface AdminLedgerTransaction {
  id: string;
  bookingId: string;
  paymentId: string | null;
  account: 'BANK_SETTLEMENT' | 'RENTER_ESCROW' | 'OWNER_ESCROW' | 'SECURITY_HOLD' | 'PLATFORM_FEE' | 'TAX_TCS' | 'TAX_TDS';
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
  currency: string;
  reason: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminOwnerPayoutAccount {
  id: string;
  ownerId: string;
  accountType: 'BANK' | 'UPI';
  accountNumber: string | null;
  ifsc: string | null;
  upiId: string | null;
  fundAccountId: string | null;
  status: 'PENDING' | 'VERIFIED' | 'SUSPENDED' | 'BLOCKED';
  verificationRef: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  userType: 'RENTER' | 'OWNER' | 'ADMIN';
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  kycStatus: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | null;
  kycDocumentType: string | null;
  kycDocumentId: string | null;
  kycDocumentUrl: string | null;
  profilePicture: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  pincode: string | null;
}

export interface AdminBooking {
  id: string;
  status: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  rentalAmount: number;
  totalAmount: number;
  paymentStatus: string;
  createdAt: string;
  renter: { id: string; fullName: string; email: string; phone: string };
  listing: {
    id: string; title: string; city: string;
    owner: { id: string; fullName: string; email: string };
  };
}

export interface AuditLog {
  id: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  ipAddress: string | null;
  createdAt: string;
}

export interface AdminListing {
  id: string;
  title: string;
  city?: string;
  category?: string;
  approvalStatus?: string;
  is_published?: boolean;
  isPublished?: boolean;
  pricePerDay?: number;
  price_per_day?: number;
  rentalPricePerDay?: number;
  ownerName?: string;
  owner?: { fullName?: string; email?: string };
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

function mapUser(u: any): AdminUser {
  const profile = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
  return {
    id: String(u.id),
    fullName: u.full_name || '',
    email: u.email || '',
    phone: u.phone || '',
    userType: u.user_type || 'RENTER',
    isActive: u.is_active !== false,
    isVerified: profile?.is_verified || false,
    createdAt: u.created_at,
    kycStatus: profile?.kyc_status || null,
    kycDocumentType: profile?.kyc_document_type || null,
    kycDocumentId: profile?.kyc_document_id || null,
    kycDocumentUrl: profile?.kyc_document_url || null,
    profilePicture: profile?.profile_picture || null,
    city: profile?.city || null,
    state: profile?.state || null,
    address: profile?.address || null,
    pincode: profile?.pincode || null,
  };
}

const USER_QUERY = '*, user_profiles(*)';

export const adminService = {
  // ── Stats ────────────────────────────────────────────────────────────────
  getStats: async (): Promise<AdminStats> => {
    const db = getAdminClient();
    const [
      { count: totalUsers },
      { count: totalOwners },
      { count: totalRenters },
      { count: totalListings },
      { count: activeListings },
      { count: totalBookings },
      { count: activeBookings },
      { count: completedBookings },
      { count: pendingKYC },
      { data: revenueData },
    ] = await Promise.all([
      db.from('users').select('*', { count: 'exact', head: true }),
      db.from('users').select('*', { count: 'exact', head: true }).eq('user_type', 'OWNER'),
      db.from('users').select('*', { count: 'exact', head: true }).eq('user_type', 'RENTER'),
      db.from('listings').select('*', { count: 'exact', head: true }),
      db.from('listings').select('*', { count: 'exact', head: true }).eq('is_published', true),
      db.from('bookings').select('*', { count: 'exact', head: true }),
      db.from('bookings').select('*', { count: 'exact', head: true }).in('status', ['CONFIRMED', 'IN_USE']),
      db.from('bookings').select('*', { count: 'exact', head: true }).eq('status', 'COMPLETED'),
      db.from('user_profiles').select('*', { count: 'exact', head: true }).eq('kyc_status', 'SUBMITTED'),
      db.from('payments').select('amount').eq('status', 'CAPTURED'),
    ]);

    const totalRevenue = (revenueData || []).reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);

    return {
      totalUsers: totalUsers || 0,
      totalOwners: totalOwners || 0,
      totalRenters: totalRenters || 0,
      totalListings: totalListings || 0,
      activeListings: activeListings || 0,
      pendingListings: 0,
      totalBookings: totalBookings || 0,
      activeBookings: activeBookings || 0,
      completedBookings: completedBookings || 0,
      totalRevenue,
      platformCommission: totalRevenue * 0.05,
      pendingKYC: pendingKYC || 0,
      pendingOwnerVerifications: 0,
    };
  },

  // ── Users ────────────────────────────────────────────────────────────────
  getUsers: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    let query = db.from('users').select(USER_QUERY, { count: 'exact' });
    if (search.trim()) {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
    }
    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) throw error;
    return {
      content: (data || []).map(mapUser),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  verifyUserKYC: async (userId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('user_profiles').update({ kyc_status: 'APPROVED', is_verified: true }).eq('user_id', userId);
    if (error) throw error;
    return { success: true };
  },

  suspendUser: async (userId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('users').update({ is_active: false }).eq('id', userId);
    if (error) throw error;
    return { success: true };
  },

  unsuspendUser: async (userId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('users').update({ is_active: true }).eq('id', userId);
    if (error) throw error;
    return { success: true };
  },

  // ── Owners ───────────────────────────────────────────────────────────────
  getOwners: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    let query = db.from('users').select(USER_QUERY, { count: 'exact' }).eq('user_type', 'OWNER');
    if (search.trim()) {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
    }
    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) throw error;
    return {
      content: (data || []).map(mapUser),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  verifyOwner: async (ownerId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('user_profiles').update({ is_verified: true, kyc_status: 'APPROVED' }).eq('user_id', ownerId);
    if (error) throw error;
    return { success: true };
  },

  // ── Listings ─────────────────────────────────────────────────────────────
  getAllListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    const { data, count, error } = await db
      .from('listings')
      .select('*, users(full_name, email)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) throw error;
    return {
      content: (data || []).map((l: any) => ({
        ...l,
        ownerName: l.users?.full_name,
        owner: { fullName: l.users?.full_name, email: l.users?.email },
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  getPendingListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    const { data, count, error } = await db
      .from('listings')
      .select('*, users(full_name, email)', { count: 'exact' })
      .eq('is_published', false)
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) throw error;
    return {
      content: (data || []).map((l: any) => ({
        ...l,
        ownerName: l.users?.full_name,
        owner: { fullName: l.users?.full_name, email: l.users?.email },
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  approveListing: async (listingId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('listings').update({ is_published: true }).eq('id', listingId);
    if (error) throw error;
    return { success: true };
  },

  rejectListing: async (listingId: string) => {
    const db = getAdminClient();
    const { error } = await db.from('listings').update({ is_published: false }).eq('id', listingId);
    if (error) throw error;
    return { success: true };
  },

  // ── Bookings ─────────────────────────────────────────────────────────────
  getAllBookings: async (page = 0, size = 20): Promise<PageResponse<AdminBooking>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    const { data, count, error } = await db
      .from('bookings')
      .select(`
        *,
        listings (id, title, city, users (id, full_name, email)),
        renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
      `, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) throw error;
    return {
      content: (data || []).map((b: any) => ({
        id: b.id,
        status: b.status,
        startDate: b.start_date,
        endDate: b.end_date,
        totalDays: b.total_days,
        rentalAmount: b.rental_amount,
        totalAmount: b.total_amount,
        paymentStatus: b.payment_status,
        createdAt: b.created_at,
        renter: {
          id: b.renter?.id,
          fullName: b.renter?.full_name,
          email: b.renter?.email,
          phone: b.renter?.phone,
        },
        listing: {
          id: b.listings?.id,
          title: b.listings?.title,
          city: b.listings?.city,
          owner: {
            id: b.listings?.users?.id,
            fullName: b.listings?.users?.full_name,
            email: b.listings?.users?.email,
          },
        },
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── Audit Log ────────────────────────────────────────────────────────────
  getAuditLog: async (page = 0, size = 50): Promise<PageResponse<AuditLog>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    const { data, count, error } = await db
      .from('admin_audit_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) {
      // Table may not exist yet
      console.warn('[adminService] audit log table error:', error.message);
      return { content: [], totalElements: 0, totalPages: 0, number: page, size };
    }
    return {
      content: (data || []).map((l: any) => ({
        id: l.id,
        adminEmail: l.admin_email || '',
        action: l.action || '',
        entityType: l.entity_type || '',
        entityId: l.entity_id || '',
        description: l.description || '',
        ipAddress: l.ip_address || null,
        createdAt: l.created_at,
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── Secure Deletion ──────────────────────────────────────────────────────
  deleteUser: async (userId: string): Promise<void> => {
    const db = getAdminClient();
    const { error } = await db.from('users').delete().eq('id', userId);
    if (error) throw error;
  },

  deleteListing: async (listingId: string): Promise<void> => {
    const db = getAdminClient();
    const { error } = await db.from('listings').delete().eq('id', listingId);
    if (error) throw error;
  },

  // ── Financial Controls: Payouts ──────────────────────────────────────────
  getPayouts: async (page = 0, size = 20, status?: string, ownerId?: string): Promise<PageResponse<AdminPayout>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    let query = db.from('owner_payouts').select('*', { count: 'exact' });
    if (status) query = query.eq('status', status);
    if (ownerId) query = query.eq('owner_id', ownerId);
    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) {
      console.warn('[adminService] payouts query error:', error.message);
      return { content: [], totalElements: 0, totalPages: 0, number: page, size };
    }
    return {
      content: (data || []).map((p: any) => ({
        id: p.id,
        bookingId: p.booking_id,
        ownerId: p.owner_id,
        grossAmount: p.gross_amount,
        tdsAmount: p.tds_amount,
        netAmount: p.net_amount,
        status: p.status,
        scheduledAt: p.scheduled_at,
        executedAt: p.executed_at,
        failureReason: p.failure_reason,
        rpPayoutId: p.rp_payout_id,
        fundAccountId: p.fund_account_id,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        retryCount: p.retry_count || 0,
        nextRetryAt: p.next_retry_at,
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  holdPayout: async (payoutId: string): Promise<AdminPayout> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payouts').update({ status: 'ON_HOLD' }).eq('id', payoutId).select().single();
    if (error) throw error;
    return data as AdminPayout;
  },

  releasePayout: async (payoutId: string): Promise<AdminPayout> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payouts').update({ status: 'PENDING' }).eq('id', payoutId).select().single();
    if (error) throw error;
    return data as AdminPayout;
  },

  forceSuccessPayout: async (payoutId: string): Promise<AdminPayout> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payouts').update({ status: 'SUCCESS', executed_at: new Date().toISOString() }).eq('id', payoutId).select().single();
    if (error) throw error;
    return data as AdminPayout;
  },

  forceFailedPayout: async (payoutId: string, reason?: string): Promise<AdminPayout> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payouts').update({ status: 'FAILED', failure_reason: reason || 'Forced failure' }).eq('id', payoutId).select().single();
    if (error) throw error;
    return data as AdminPayout;
  },

  // ── Financial Controls: Ledger ───────────────────────────────────────────
  getLedger: async (page = 0, size = 20, account?: string): Promise<PageResponse<AdminLedgerTransaction>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    let query = db.from('ledger_transactions').select('*', { count: 'exact' });
    if (account) query = query.eq('account', account);
    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) {
      console.warn('[adminService] ledger query error:', error.message);
      return { content: [], totalElements: 0, totalPages: 0, number: page, size };
    }
    return {
      content: (data || []).map((t: any) => ({
        id: t.id,
        bookingId: t.booking_id,
        paymentId: t.payment_id,
        account: t.account,
        direction: t.direction,
        amount: t.amount,
        currency: t.currency || 'INR',
        reason: t.reason || '',
        metadata: t.metadata,
        createdAt: t.created_at,
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  getLedgerForBooking: async (bookingId: string): Promise<AdminLedgerTransaction[]> => {
    const db = getAdminClient();
    const { data, error } = await db.from('ledger_transactions').select('*').eq('booking_id', bookingId);
    if (error) {
      console.warn('[adminService] getLedgerForBooking error:', error.message);
      return [];
    }
    return (data || []) as AdminLedgerTransaction[];
  },

  // ── Financial Controls: Owner Payout Accounts ──────────────────────────
  getOwnerPayoutAccounts: async (page = 0, size = 20, status?: string): Promise<PageResponse<AdminOwnerPayoutAccount>> => {
    const db = getAdminClient();
    const from = page * size;
    const to = from + size - 1;
    let query = db.from('owner_payout_accounts').select('*', { count: 'exact' });
    if (status) query = query.eq('status', status);
    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) {
      console.warn('[adminService] getOwnerPayoutAccounts error:', error.message);
      return { content: [], totalElements: 0, totalPages: 0, number: page, size };
    }
    return {
      content: (data || []).map((a: any) => ({
        id: a.id,
        ownerId: a.owner_id,
        accountType: a.account_type,
        accountNumber: a.account_number,
        ifsc: a.ifsc,
        upiId: a.upi_id,
        fundAccountId: a.fund_account_id,
        status: a.status,
        verificationRef: a.verification_ref,
        verifiedAt: a.verified_at,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
      })),
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  verifyOwnerPayoutAccount: async (accountId: string, fundAccountId?: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    const db = getAdminClient();
    const { data, error } = await db
      .from('owner_payout_accounts')
      .update({ status: 'VERIFIED', fund_account_id: fundAccountId, verification_ref: verificationRef, verified_at: new Date().toISOString() })
      .eq('id', accountId)
      .select()
      .single();
    if (error) throw error;
    return data as AdminOwnerPayoutAccount;
  },

  suspendOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payout_accounts').update({ status: 'SUSPENDED' }).eq('id', accountId).select().single();
    if (error) throw error;
    return data as AdminOwnerPayoutAccount;
  },

  blockOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payout_accounts').update({ status: 'BLOCKED' }).eq('id', accountId).select().single();
    if (error) throw error;
    return data as AdminOwnerPayoutAccount;
  },

  reinstateOwnerPayoutAccount: async (accountId: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    const db = getAdminClient();
    const { data, error } = await db.from('owner_payout_accounts').update({ status: 'VERIFIED', verification_ref: verificationRef }).eq('id', accountId).select().single();
    if (error) throw error;
    return data as AdminOwnerPayoutAccount;
  },
};
