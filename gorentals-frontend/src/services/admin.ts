// src/services/admin.ts — COMPLETE HYBRID VERSION
// Production-ready, admin-RLS-compliant, TypeScript-strict
// Routes 12 core CRUD, approval, stats, and audit log endpoints directly to Supabase & secure Server Actions
// Retains placeholders with comments for Phase 3 Financial Operations

import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types';
import {
  verifyUserKYCAction,
  rejectUserKYCAction,
  suspendUserAction,
  unsuspendUserAction,
  verifyOwnerAction,
  approveListingAction,
  rejectListingAction,
  deleteUserAction,
  deleteListingAction,
  holdPayoutAction,
  releasePayoutAction,
  forceSuccessPayoutAction,
  forceFailedPayoutAction,
  verifyOwnerPayoutAccountAction,
  suspendOwnerPayoutAccountAction,
  blockOwnerPayoutAccountAction,
  reinstateOwnerPayoutAccountAction
} from '@/app/actions/admin';

// ─── Local Interface Declarations (Preserved for Backwards Compatibility) ───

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
  userType: UserRole;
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
    id: string;
    title: string;
    city: string;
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

export const adminService = {
  // ── 12. Stats (RPC Call) ──────────────────────────────────────────────────
  getStats: async (): Promise<AdminStats> => {
    const { data, error } = await supabase.rpc('get_admin_dashboard_stats');
    
    if (error) {
      console.error('[adminService] Failed to fetch admin stats from Supabase:', error);
      throw error;
    }
    
    return {
      totalUsers: data?.totalUsers || 0,
      totalOwners: data?.totalOwners || 0,
      totalRenters: data?.totalRenters || 0,
      totalListings: data?.totalListings || 0,
      activeListings: data?.activeListings || 0,
      pendingListings: data?.pendingListings || 0,
      totalBookings: data?.totalBookings || 0,
      activeBookings: data?.activeBookings || 0,
      completedBookings: data?.completedBookings || 0,
      totalRevenue: data?.totalRevenue || 0,
      platformCommission: data?.platformCommission || 0,
      pendingKYC: data?.pendingKYC || 0,
      pendingOwnerVerifications: data?.pendingOwnerVerifications || 0,
    };
  },

  // ── 1. Users Portal (GET) ─────────────────────────────────────────────────
  getUsers: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('users')
      .select('*, user_profiles(*)', { count: 'exact' });

    if (search && search.trim() !== '') {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getUsers failed:', error);
      throw error;
    }

    const content: AdminUser[] = (data || []).map((u: any) => {
      const profileDetails = (u.user_profiles && Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      const rawRole = u.user_type || 'RENTER';
      const role = rawRole.replace(/^ROLE_/, '').toUpperCase() as UserRole;
      
      return {
        id: String(u.id),
        fullName: u.full_name || '',
        email: u.email || '',
        phone: u.phone || '',
        userType: role,
        isActive: u.is_active !== false,
        isVerified: profileDetails.kyc_status === 'APPROVED',
        createdAt: u.created_at,
        kycStatus: profileDetails.kyc_status || 'PENDING',
        kycDocumentType: profileDetails.kyc_document_type || null,
        kycDocumentId: profileDetails.kyc_document_id || null,
        kycDocumentUrl: profileDetails.kyc_document_url || null,
        profilePicture: profileDetails.profile_picture || null,
        city: profileDetails.city || null,
        state: profileDetails.state || null,
        address: profileDetails.address || null,
        pincode: profileDetails.pincode || null,
      };
    });

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── 2. User KYC Verification (MUTATION Server Action) ──────────────────────
  verifyUserKYC: async (userId: string): Promise<unknown> => {
    const res = await verifyUserKYCAction(userId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  rejectUserKYC: async (userId: string, reason: string): Promise<unknown> => {
    const res = await rejectUserKYCAction(userId, reason);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 3. Suspend User (MUTATION Server Action) ──────────────────────────────
  suspendUser: async (userId: string): Promise<unknown> => {
    const res = await suspendUserAction(userId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 4. Unsuspend User (MUTATION Server Action) ────────────────────────────
  unsuspendUser: async (userId: string): Promise<unknown> => {
    const res = await unsuspendUserAction(userId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 5. Owners Portal (GET) ────────────────────────────────────────────────
  getOwners: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('users')
      .select('*, user_profiles(*)', { count: 'exact' })
      .eq('user_type', 'OWNER');

    if (search && search.trim() !== '') {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getOwners failed:', error);
      throw error;
    }

    const content: AdminUser[] = (data || []).map((u: any) => {
      const profileDetails = (u.user_profiles && Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      
      return {
        id: String(u.id),
        fullName: u.full_name || '',
        email: u.email || '',
        phone: u.phone || '',
        userType: 'OWNER' as UserRole,
        isActive: u.is_active !== false,
        isVerified: profileDetails.kyc_status === 'APPROVED',
        createdAt: u.created_at,
        kycStatus: profileDetails.kyc_status || 'PENDING',
        kycDocumentType: profileDetails.kyc_document_type || null,
        kycDocumentId: profileDetails.kyc_document_id || null,
        kycDocumentUrl: profileDetails.kyc_document_url || null,
        profilePicture: profileDetails.profile_picture || null,
        city: profileDetails.city || null,
        state: profileDetails.state || null,
        address: profileDetails.address || null,
        pincode: profileDetails.pincode || null,
      };
    });

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── 6. Owner Shop Verification (MUTATION Server Action) ───────────────────
  verifyOwner: async (ownerId: string): Promise<unknown> => {
    const res = await verifyOwnerAction(ownerId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 7. Listings Catalog (GET) ─────────────────────────────────────────────
  getAllListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const from = page * size;
    const to = from + size - 1;

    const { data, count, error } = await supabase
      .from('listings')
      .select('*, owner:users!listings_owner_id_fkey(full_name)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getAllListings failed:', error);
      throw error;
    }

    const content: AdminListing[] = (data || []).map((l: any) => ({
      id: String(l.id),
      title: l.title,
      city: l.city || '',
      category: l.category || '',
      isPublished: l.is_published === true,
      is_published: l.is_published === true,
      pricePerDay: Number(l.price_per_day || 0),
      price_per_day: Number(l.price_per_day || 0),
      rentalPricePerDay: Number(l.price_per_day || 0),
      ownerName: l.owner?.full_name || 'Verified Owner',
      owner: l.owner ? { fullName: l.owner.full_name } : undefined,
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── 8. Pending Approvals (GET) ────────────────────────────────────────────
  getPendingListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const from = page * size;
    const to = from + size - 1;

    const { data, count, error } = await supabase
      .from('listings')
      .select('*, owner:users!listings_owner_id_fkey(full_name)', { count: 'exact' })
      .eq('is_published', false)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getPendingListings failed:', error);
      throw error;
    }

    const content: AdminListing[] = (data || []).map((l: any) => ({
      id: String(l.id),
      title: l.title,
      city: l.city || '',
      category: l.category || '',
      isPublished: l.is_published === true,
      is_published: l.is_published === true,
      pricePerDay: Number(l.price_per_day || 0),
      price_per_day: Number(l.price_per_day || 0),
      rentalPricePerDay: Number(l.price_per_day || 0),
      ownerName: l.owner?.full_name || 'Verified Owner',
      owner: l.owner ? { fullName: l.owner.full_name } : undefined,
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── 9. Approve Listing (MUTATION Server Action) ───────────────────────────
  approveListing: async (listingId: string): Promise<unknown> => {
    const res = await approveListingAction(listingId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 10. Reject Listing (MUTATION Server Action) ───────────────────────────
  rejectListing: async (listingId: string): Promise<unknown> => {
    const res = await rejectListingAction(listingId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  // ── 11. Booking History Register (GET) ────────────────────────────────────
  getAllBookings: async (page = 0, size = 20): Promise<PageResponse<AdminBooking>> => {
    const from = page * size;
    const to = from + size - 1;

    const { data, count, error } = await supabase
      .from('bookings')
      .select(`
        *,
        renter:users!bookings_renter_id_fkey(id, full_name, email, phone),
        listings(
          id, title, city,
          owner:users!listings_owner_id_fkey(id, full_name, email)
        )
      `, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getAllBookings failed:', error);
      throw error;
    }

    const content: AdminBooking[] = (data || []).map((b: any) => ({
      id: String(b.id),
      status: b.status,
      startDate: b.start_date,
      endDate: b.end_date,
      totalDays: b.total_days,
      rentalAmount: Number(b.rental_amount || 0),
      totalAmount: Number(b.total_amount || 0),
      paymentStatus: b.payment_status,
      createdAt: b.created_at,
      renter: {
        id: b.renter?.id || '',
        fullName: b.renter?.full_name || '',
        email: b.renter?.email || '',
        phone: b.renter?.phone || '',
      },
      listing: {
        id: b.listings?.id || '',
        title: b.listings?.title || '',
        city: b.listings?.city || '',
        owner: {
          id: b.listings?.owner?.id || '',
          fullName: b.listings?.owner?.full_name || '',
          email: b.listings?.owner?.email || '',
        },
      },
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── Administrative Audit Logs (GET) ───────────────────────────────────────
  getAuditLog: async (page = 0, size = 50): Promise<PageResponse<AuditLog>> => {
    const from = page * size;
    const to = from + size - 1;

    const { data, count, error } = await supabase
      .from('admin_audit_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getAuditLog failed:', error);
      throw error;
    }

    const content: AuditLog[] = (data || []).map((d: any) => ({
      id: String(d.id),
      adminEmail: d.admin_email || 'admin@gorentals.com',
      action: d.action,
      entityType: d.entity_type || '',
      entityId: d.entity_id || '',
      description: d.description || '',
      ipAddress: d.ip_address || null,
      createdAt: d.created_at,
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  // ── Mutation: Delete User (MUTATION Server Action) ────────────────────────
  deleteUser: async (userId: string): Promise<void> => {
    const res = await deleteUserAction(userId);
    if (res.error) throw new Error(res.error);
  },

  // ── Mutation: Delete Listing (MUTATION Server Action) ─────────────────────
  deleteListing: async (listingId: string): Promise<void> => {
    const res = await deleteListingAction(listingId);
    if (res.error) throw new Error(res.error);
  },

  // ══════════════════════════════════════════════════════════════════════════
  // ── PHASE 3: FINANCIAL OPERATIONS ────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════
  
  getPayouts: async (page = 0, size = 20, status?: string, ownerId?: string): Promise<PageResponse<AdminPayout>> => {
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('payouts')
      .select('*', { count: 'exact' });

    if (status && status !== '') {
      query = query.eq('status', status);
    }
    if (ownerId && ownerId !== '') {
      query = query.eq('owner_id', ownerId);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getPayouts failed:', error);
      throw error;
    }

    const content: AdminPayout[] = (data || []).map((p: any) => ({
      id: String(p.id),
      bookingId: String(p.booking_id),
      ownerId: String(p.owner_id),
      grossAmount: Number(p.gross_amount || 0),
      tdsAmount: Number(p.tds_amount || 0),
      netAmount: Number(p.net_amount || 0),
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
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  holdPayout: async (payoutId: string): Promise<any> => {
    const res = await holdPayoutAction(payoutId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  releasePayout: async (payoutId: string): Promise<any> => {
    const res = await releasePayoutAction(payoutId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  forceSuccessPayout: async (payoutId: string): Promise<any> => {
    const res = await forceSuccessPayoutAction(payoutId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  forceFailedPayout: async (payoutId: string, reason?: string): Promise<any> => {
    const res = await forceFailedPayoutAction(payoutId, reason || '');
    if (res.error) throw new Error(res.error);
    return res;
  },

  getLedger: async (page = 0, size = 20, account?: string): Promise<PageResponse<AdminLedgerTransaction>> => {
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('ledger_transactions')
      .select('*', { count: 'exact' });

    if (account && account !== '') {
      if (account === 'BANK_SETTLEMENT') {
        query = query.or('description.ilike.%captured%,description.ilike.%transferred%,description.ilike.%payout%,description.ilike.%refund%');
      } else {
        let dbAccount = account;
        if (account === 'SECURITY_HOLD') dbAccount = 'SECURITY_DEPOSIT';
        else if (account === 'TAX_TDS') dbAccount = 'TDS';
        else if (account === 'TAX_TCS') dbAccount = 'GST';
        query = query.eq('account', dbAccount);
      }
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getLedger failed:', error);
      throw error;
    }

    const content: AdminLedgerTransaction[] = (data || []).map((l: any) => {
      let feAccount = l.account;
      if (l.account === 'SECURITY_DEPOSIT') feAccount = 'SECURITY_HOLD';
      else if (l.account === 'TDS') feAccount = 'TAX_TDS';
      else if (l.account === 'GST') feAccount = 'TAX_TCS';

      return {
        id: String(l.id),
        bookingId: String(l.booking_id),
        paymentId: l.reference_id || null,
        account: feAccount as any,
        direction: inferLedgerDirection(l.account, l.description),
        amount: Number(l.amount || 0),
        currency: 'INR',
        reason: l.description || '',
        metadata: null,
        createdAt: l.created_at,
      };
    });

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  getLedgerForBooking: async (bookingId: string): Promise<AdminLedgerTransaction[]> => {
    const { data, error } = await supabase
      .from('ledger_transactions')
      .select('*')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error(`[adminService] getLedgerForBooking failed for ${bookingId}:`, error);
      throw error;
    }

    return (data || []).map((l: any) => {
      let feAccount = l.account;
      if (l.account === 'SECURITY_DEPOSIT') feAccount = 'SECURITY_HOLD';
      else if (l.account === 'TDS') feAccount = 'TAX_TDS';
      else if (l.account === 'GST') feAccount = 'TAX_TCS';

      return {
        id: String(l.id),
        bookingId: String(l.booking_id),
        paymentId: l.reference_id || null,
        account: feAccount as any,
        direction: inferLedgerDirection(l.account, l.description),
        amount: Number(l.amount || 0),
        currency: 'INR',
        reason: l.description || '',
        metadata: null,
        createdAt: l.created_at,
      };
    });
  },

  getOwnerPayoutAccounts: async (page = 0, size = 20, status?: string): Promise<PageResponse<AdminOwnerPayoutAccount>> => {
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('owner_payout_accounts')
      .select('*, owner:users(id, full_name, email)', { count: 'exact' });

    if (status && status !== '') {
      query = query.eq('status', status);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('[adminService] getOwnerPayoutAccounts failed:', error);
      throw error;
    }

    const content: AdminOwnerPayoutAccount[] = (data || []).map((o: any) => ({
      id: String(o.id),
      ownerId: String(o.owner_id),
      accountType: o.account_type as any,
      accountNumber: o.account_number,
      ifsc: o.ifsc,
      upiId: o.upi_id,
      fundAccountId: o.fund_account_id,
      status: o.status as any,
      verificationRef: o.verification_ref,
      verifiedAt: o.verified_at,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    }));

    return {
      content,
      totalElements: count || 0,
      totalPages: Math.ceil((count || 0) / size),
      number: page,
      size,
    };
  },

  verifyOwnerPayoutAccount: async (accountId: string, fundAccountId?: string, verificationRef?: string): Promise<any> => {
    const res = await verifyOwnerPayoutAccountAction(accountId, fundAccountId, verificationRef);
    if (res.error) throw new Error(res.error);
    return res;
  },

  suspendOwnerPayoutAccount: async (accountId: string): Promise<any> => {
    const res = await suspendOwnerPayoutAccountAction(accountId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  blockOwnerPayoutAccount: async (accountId: string): Promise<any> => {
    const res = await blockOwnerPayoutAccountAction(accountId);
    if (res.error) throw new Error(res.error);
    return res;
  },

  reinstateOwnerPayoutAccount: async (accountId: string, verificationRef?: string): Promise<any> => {
    const res = await reinstateOwnerPayoutAccountAction(accountId, verificationRef);
    if (res.error) throw new Error(res.error);
    return res;
  },
};

// Helper function to infer transaction direction since Supabase ledger_transactions does not have a direction column.
function inferLedgerDirection(account: string, description: string): 'DEBIT' | 'CREDIT' {
  const desc = description ? description.toLowerCase() : '';
  
  if (account === 'RENTER_ESCROW') {
    // Escrow increases when payment is captured
    if (desc.includes('held') || desc.includes('captured')) {
      return 'CREDIT';
    }
    // Escrow decreases when payout split or refund occurs
    return 'DEBIT';
  }
  
  if (account === 'OWNER_ESCROW') {
    // Owner escrow increases when split allocates to owner
    if (desc.includes('split') || desc.includes('allocated') || desc.includes('forfeit')) {
      return 'CREDIT';
    }
    // Owner escrow decreases when net payout is transferred
    if (desc.includes('transferred') || desc.includes('payout')) {
      return 'DEBIT';
    }
    return 'DEBIT';
  }
  
  if (account === 'SECURITY_DEPOSIT') {
    // Security deposit increases when captured
    if (desc.includes('captured')) {
      return 'CREDIT';
    }
    // Decreases when returned/refunded
    return 'DEBIT';
  }
  
  // Platform fee, TDS, GST are generally credited when split from escrow
  return 'CREDIT';
}
