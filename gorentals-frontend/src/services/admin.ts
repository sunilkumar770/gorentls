// src/services/admin.ts — COMPLETE HYBRID VERSION
// Production-ready, admin-RLS-compliant, TypeScript-strict
// Routes 12 core CRUD, approval, stats, and audit log endpoints directly to Supabase & secure Server Actions
// Retains placeholders with comments for Phase 3 Financial Operations

import api from '@/lib/axios';
import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types';
import {
  verifyUserKYCAction,
  suspendUserAction,
  unsuspendUserAction,
  verifyOwnerAction,
  approveListingAction,
  rejectListingAction,
  deleteUserAction,
  deleteListingAction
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
        isVerified: profileDetails.is_verified || false,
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
        isVerified: profileDetails.is_verified || false,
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
  // ── DEPRECATION PLACEHOLDERS FOR PHASE 3: FINANCIAL OPERATIONS ───────────
  // ══════════════════════════════════════════════════════════════════════════
  
  getPayouts: async (page = 0, size = 20, status?: string, ownerId?: string): Promise<PageResponse<AdminPayout>> => {
    console.warn('[adminService] getPayouts currently routes via Spring Boot proxy rewrites. Will migrate in Phase 3.');
    const { data } = await api.get('/admin/payouts', {
      params: { page, size, status, ownerId }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size,
    };
  },

  holdPayout: async (payoutId: string): Promise<AdminPayout> => {
    console.warn('[adminService] holdPayout currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/payouts/${payoutId}/hold`);
    return data;
  },

  releasePayout: async (payoutId: string): Promise<AdminPayout> => {
    console.warn('[adminService] releasePayout currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/payouts/${payoutId}/release`);
    return data;
  },

  forceSuccessPayout: async (payoutId: string): Promise<AdminPayout> => {
    console.warn('[adminService] forceSuccessPayout currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/payouts/${payoutId}/force-success`);
    return data;
  },

  forceFailedPayout: async (payoutId: string, reason?: string): Promise<AdminPayout> => {
    console.warn('[adminService] forceFailedPayout currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/payouts/${payoutId}/force-failed`, { reason });
    return data;
  },

  getLedger: async (page = 0, size = 20, account?: string): Promise<PageResponse<AdminLedgerTransaction>> => {
    console.warn('[adminService] getLedger currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.get('/admin/ledger', {
      params: { page, size, account }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size,
    };
  },

  getLedgerForBooking: async (bookingId: string): Promise<AdminLedgerTransaction[]> => {
    console.warn('[adminService] getLedgerForBooking currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.get(`/admin/ledger/booking/${bookingId}`);
    return data;
  },

  getOwnerPayoutAccounts: async (page = 0, size = 20, status?: string): Promise<PageResponse<AdminOwnerPayoutAccount>> => {
    console.warn('[adminService] getOwnerPayoutAccounts currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.get('/admin/owner-payout-accounts', {
      params: { page, size, status }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size,
    };
  },

  verifyOwnerPayoutAccount: async (accountId: string, fundAccountId?: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    console.warn('[adminService] verifyOwnerPayoutAccount currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/verify`, { fundAccountId, verificationRef });
    return data;
  },

  suspendOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    console.warn('[adminService] suspendOwnerPayoutAccount currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/suspend`);
    return data;
  },

  blockOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    console.warn('[adminService] blockOwnerPayoutAccount currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/block`);
    return data;
  },

  reinstateOwnerPayoutAccount: async (accountId: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    console.warn('[adminService] reinstateOwnerPayoutAccount currently routes via Spring Boot proxy. Will migrate in Phase 3.');
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/reinstate`, { verificationRef });
    return data;
  },
};
