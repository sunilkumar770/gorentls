// MIGRATION: Read/write ops → Supabase direct (May 2026)
// Financial ops (payouts, ledger) → Spring Boot (transactional safety)

import api from '@/lib/axios';
import { supabase } from '@/lib/supabase';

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

// ── Database Row Type Definitions ──────────────────────────────────────────
interface DBUserProfile {
  kyc_status: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | null;
  kyc_document_type: string | null;
  kyc_document_id: string | null;
  kyc_document_url: string | null;
  profile_picture: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  pincode: string | null;
}

interface DBUser {
  id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  user_type: 'RENTER' | 'OWNER' | 'ADMIN';
  is_active: boolean;
  created_at: string;
  user_profiles: DBUserProfile[] | DBUserProfile | null;
}

interface DBListing {
  id: string;
  title: string;
  city: string | null;
  category: string | null;
  is_published: boolean;
  price_per_day: number;
  users: {
    full_name: string | null;
    email: string;
  } | null;
}

interface DBBooking {
  id: string;
  status: string;
  start_date: string;
  end_date: string;
  total_days: number;
  rental_amount: number;
  total_amount: number;
  payment_status: string;
  created_at: string;
  renter_id: string;
  listing_id: string;
  users: {
    full_name: string | null;
    email: string;
    phone: string | null;
  } | null;
  listings: {
    title: string;
    owner_id: string;
    city: string | null;
    users: {
      full_name: string | null;
      email: string;
    } | null;
  } | null;
}

interface DBAuditLog {
  id: string;
  admin_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  description: string | null;
  ip_address: string | null;
  created_at: string;
}

// ── Private Helper: Audit Log ──────────────────────────────────────────────
async function auditLog(action: string, targetId: string, details: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId);
  const entityType = action.split('_')[1] || 'USER';

  const { error } = await supabase.from('admin_audit_logs').insert({
    admin_user_id: user?.id || null,
    admin_email: user?.email || '',
    action,
    entity_type: entityType,
    entity_id: isValidUUID ? targetId : null,
    description: details,
    created_at: new Date().toISOString(),
  });

  if (error) {
    console.error('[auditLog] Failed to write audit log:', error.message);
  }
}

export const adminService = {
  // ── Stats ────────────────────────────────────────────────────────────────
  getStats: async (): Promise<AdminStats> => {
    const { data, error } = await supabase.rpc('get_admin_dashboard_stats');
    if (error) throw new Error(error.message);
    return data as AdminStats;
  },

  // ── Users ────────────────────────────────────────────────────────────────
  getUsers: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    let query = supabase
      .from('users')
      .select('*, user_profiles(*)', { count: 'exact' });

    if (search.trim()) {
      query = query.or(`full_name.ilike.%${search.trim()}%,email.ilike.%${search.trim()}%,phone.ilike.%${search.trim()}%`);
    }

    const { data, error, count } = await query
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawUsers = data as unknown as DBUser[];
    const content: AdminUser[] = (rawUsers || []).map((u) => {
      const profile = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
      return {
        id: u.id,
        fullName: u.full_name || '',
        email: u.email || '',
        phone: u.phone || '',
        userType: u.user_type,
        isActive: u.is_active,
        isVerified: profile?.kyc_status === 'APPROVED',
        createdAt: u.created_at,
        kycStatus: (profile?.kyc_status || 'PENDING') as AdminUser['kycStatus'],
        kycDocumentType: profile?.kyc_document_type || null,
        kycDocumentId: profile?.kyc_document_id || null,
        kycDocumentUrl: profile?.kyc_document_url || null,
        profilePicture: profile?.profile_picture || null,
        city: profile?.city || null,
        state: profile?.state || null,
        address: profile?.address || null,
        pincode: profile?.pincode || null,
      };
    });

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  verifyUserKYC: async (userId: string): Promise<unknown> => {
    const { data, error } = await supabase
      .from('user_profiles')
      .update({ kyc_status: 'APPROVED' })
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    await auditLog('VERIFY_KYC', userId, `KYC approved for user ${userId}`);
    return data;
  },

  suspendUser: async (userId: string): Promise<unknown> => {
    const { data, error } = await supabase
      .from('users')
      .update({ is_active: false })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    await auditLog('SUSPEND_USER', userId, `User ${userId} suspended by admin`);
    return data;
  },

  unsuspendUser: async (userId: string): Promise<unknown> => {
    const { data, error } = await supabase
      .from('users')
      .update({ is_active: true })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    await auditLog('UNSUSPEND_USER', userId, `User ${userId} reactivated by admin`);
    return data;
  },

  // ── Owners ───────────────────────────────────────────────────────────────
  getOwners: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    let query = supabase
      .from('users')
      .select('*, user_profiles(*)', { count: 'exact' })
      .eq('user_type', 'OWNER');

    if (search.trim()) {
      query = query.or(`full_name.ilike.%${search.trim()}%,email.ilike.%${search.trim()}%,phone.ilike.%${search.trim()}%`);
    }

    const { data, error, count } = await query
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawUsers = data as unknown as DBUser[];
    const content: AdminUser[] = (rawUsers || []).map((u) => {
      const profile = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
      return {
        id: u.id,
        fullName: u.full_name || '',
        email: u.email || '',
        phone: u.phone || '',
        userType: u.user_type,
        isActive: u.is_active,
        isVerified: profile?.kyc_status === 'APPROVED',
        createdAt: u.created_at,
        kycStatus: (profile?.kyc_status || 'PENDING') as AdminUser['kycStatus'],
        kycDocumentType: profile?.kyc_document_type || null,
        kycDocumentId: profile?.kyc_document_id || null,
        kycDocumentUrl: profile?.kyc_document_url || null,
        profilePicture: profile?.profile_picture || null,
        city: profile?.city || null,
        state: profile?.state || null,
        address: profile?.address || null,
        pincode: profile?.pincode || null,
      };
    });

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  verifyOwner: async (ownerId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/owners/${ownerId}/verify`);
    return data;
  },

  // ── Listings ─────────────────────────────────────────────────────────────
  getAllListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const { data, error, count } = await supabase
      .from('listings')
      .select('*, users!owner_id(full_name, email)', { count: 'exact' })
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawListings = data as unknown as DBListing[];
    const content: AdminListing[] = (rawListings || []).map((l) => {
      const owner = l.users;
      return {
        id: l.id,
        title: l.title,
        city: l.city || '',
        category: l.category || '',
        isPublished: l.is_published,
        is_published: l.is_published,
        pricePerDay: Number(l.price_per_day),
        price_per_day: Number(l.price_per_day),
        rentalPricePerDay: Number(l.price_per_day),
        ownerName: owner?.full_name || '',
        owner: owner ? { fullName: owner.full_name ?? undefined, email: owner.email } : undefined,
      };
    });

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  getPendingListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const { data, error, count } = await supabase
      .from('listings')
      .select('*, users!owner_id(full_name, email)', { count: 'exact' })
      .eq('is_published', false)
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawListings = data as unknown as DBListing[];
    const content: AdminListing[] = (rawListings || []).map((l) => {
      const owner = l.users;
      return {
        id: l.id,
        title: l.title,
        city: l.city || '',
        category: l.category || '',
        isPublished: l.is_published,
        is_published: l.is_published,
        pricePerDay: Number(l.price_per_day),
        price_per_day: Number(l.price_per_day),
        rentalPricePerDay: Number(l.price_per_day),
        ownerName: owner?.full_name || '',
        owner: owner ? { fullName: owner.full_name ?? undefined, email: owner.email } : undefined,
      };
    });

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  approveListing: async (listingId: string): Promise<unknown> => {
    const { data, error } = await supabase
      .from('listings')
      .update({ is_published: true, is_available: true })
      .eq('id', listingId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    await auditLog('APPROVE_LISTING', listingId, `Listing ${listingId} approved`);
    return data;
  },

  rejectListing: async (listingId: string): Promise<unknown> => {
    const { error } = await supabase
      .from('listings')
      .update({ is_published: false })
      .eq('id', listingId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    await auditLog('REJECT_LISTING', listingId, `Listing ${listingId} rejected`);
    return { success: true };
  },

  // ── Bookings ─────────────────────────────────────────────────────────────
  getAllBookings: async (page = 0, size = 20): Promise<PageResponse<AdminBooking>> => {
    const { data, error, count } = await supabase
      .from('bookings')
      .select('*, listings(title, owner_id, users!owner_id(full_name, email)), users!renter_id(full_name, email, phone)', { count: 'exact' })
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawBookings = data as unknown as DBBooking[];
    const content: AdminBooking[] = (rawBookings || []).map((b) => {
      const renter = b.users;
      const listing = b.listings;
      const owner = listing?.users;
      return {
        id: b.id,
        status: b.status,
        startDate: b.start_date,
        endDate: b.end_date,
        totalDays: b.total_days,
        rentalAmount: Number(b.rental_amount),
        totalAmount: Number(b.total_amount),
        paymentStatus: b.payment_status,
        createdAt: b.created_at,
        renter: {
          id: b.renter_id,
          fullName: renter?.full_name || '',
          email: renter?.email || '',
          phone: renter?.phone || '',
        },
        listing: {
          id: b.listing_id,
          title: listing?.title || '',
          city: listing?.city || '',
          owner: {
            id: listing?.owner_id || '',
            fullName: owner?.full_name || '',
            email: owner?.email || '',
          },
        },
      };
    });

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  // ── Audit Log ────────────────────────────────────────────────────────────
  getAuditLog: async (page = 0, size = 50): Promise<PageResponse<AuditLog>> => {
    const { data, error, count } = await supabase
      .from('admin_audit_logs')
      .select('*', { count: 'exact' })
      .range(page * size, page * size + size - 1)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    const rawAuditLogs = data as unknown as DBAuditLog[];
    const content: AuditLog[] = (rawAuditLogs || []).map((d) => ({
      id: d.id,
      adminEmail: d.admin_email || '',
      action: d.action,
      entityType: d.entity_type || '',
      entityId: d.entity_id || '',
      description: d.description || '',
      ipAddress: d.ip_address || null,
      createdAt: d.created_at,
    }));

    const totalElements = count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalElements,
      totalPages,
      number: page,
      size,
    };
  },

  // ── Secure Deletion ──────────────────────────────────────────────────────
  deleteUser: async (userId: string): Promise<void> => {
    const { error } = await supabase
      .from('users')
      .delete()
      .eq('id', userId);

    if (error) throw new Error(error.message);
    await auditLog('DELETE_USER', userId, `User ${userId} deleted by admin`);
  },

  deleteListing: async (listingId: string): Promise<void> => {
    const { error } = await supabase
      .from('listings')
      .delete()
      .eq('id', listingId);

    if (error) throw new Error(error.message);
    await auditLog('DELETE_LISTING', listingId, `Listing ${listingId} deleted`);
  },

  // ── Financial Controls: Payouts ──────────────────────────────────────────
  getPayouts: async (page = 0, size = 20, status?: string, ownerId?: string): Promise<PageResponse<AdminPayout>> => {
    const { data } = await api.get('/admin/payouts', {
      params: { page, size, status, ownerId }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  holdPayout: async (payoutId: string): Promise<AdminPayout> => {
    const { data } = await api.patch(`/admin/payouts/${payoutId}/hold`);
    return data;
  },

  releasePayout: async (payoutId: string): Promise<AdminPayout> => {
    const { data } = await api.patch(`/admin/payouts/${payoutId}/release`);
    return data;
  },

  forceSuccessPayout: async (payoutId: string): Promise<AdminPayout> => {
    const { data } = await api.patch(`/admin/payouts/${payoutId}/force-success`);
    return data;
  },

  forceFailedPayout: async (payoutId: string, reason?: string): Promise<AdminPayout> => {
    const { data } = await api.patch(`/admin/payouts/${payoutId}/force-failed`, { reason });
    return data;
  },

  // ── Financial Controls: Ledger ───────────────────────────────────────────
  getLedger: async (page = 0, size = 20, account?: string): Promise<PageResponse<AdminLedgerTransaction>> => {
    const { data } = await api.get('/admin/ledger', {
      params: { page, size, account }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  getLedgerForBooking: async (bookingId: string): Promise<AdminLedgerTransaction[]> => {
    const { data } = await api.get(`/admin/ledger/booking/${bookingId}`);
    return data;
  },

  // ── Financial Controls: Owner Payout Accounts ──────────────────────────
  getOwnerPayoutAccounts: async (page = 0, size = 20, status?: string): Promise<PageResponse<AdminOwnerPayoutAccount>> => {
    const { data } = await api.get('/admin/owner-payout-accounts', {
      params: { page, size, status }
    });
    return {
      content: data.content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  verifyOwnerPayoutAccount: async (accountId: string, fundAccountId?: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/verify`, { fundAccountId, verificationRef });
    return data;
  },

  suspendOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/suspend`);
    return data;
  },

  blockOwnerPayoutAccount: async (accountId: string): Promise<AdminOwnerPayoutAccount> => {
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/block`);
    return data;
  },

  reinstateOwnerPayoutAccount: async (accountId: string, verificationRef?: string): Promise<AdminOwnerPayoutAccount> => {
    const { data } = await api.patch(`/admin/owner-payout-accounts/${accountId}/reinstate`, { verificationRef });
    return data;
  },
};
