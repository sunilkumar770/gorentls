// MIGRATION: Read/write ops → Supabase direct (May 2026)
// Financial ops (payouts, ledger) → Spring Boot (transactional safety)

import api from '@/lib/axios';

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

interface DBUserResponse {
  id: string;
  fullName?: string;
  email?: string;
  phone?: string;
  userType: 'RENTER' | 'OWNER' | 'ADMIN';
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  kycStatus?: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | null;
  kycDocumentType?: string | null;
  kycDocumentId?: string | null;
  kycDocumentUrl?: string | null;
}

interface DBListingResponse {
  id: string;
  title: string;
  city?: string;
  category?: string;
  isPublished?: boolean;
  pricePerDay?: number;
  owner?: { fullName?: string; email?: string };
}

interface DBBookingResponse {
  id: string;
  status: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  rentalAmount?: number;
  totalAmount?: number;
  paymentStatus: string;
  createdAt: string;
  renter?: { id?: string; fullName?: string; email?: string; phone?: string };
  listing?: { id?: string; title?: string; city?: string };
  owner?: { id?: string; fullName?: string; email?: string };
}

interface DBAuditLogResponse {
  id: string;
  adminEmail?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  description?: string;
  ipAddress?: string | null;
  createdAt: string;
}

export const adminService = {
  // ── Stats ────────────────────────────────────────────────────────────────
  getStats: async (): Promise<AdminStats> => {
    const { data } = await api.get('/admin/dashboard/stats');
    return data as AdminStats;
  },

  // ── Users ────────────────────────────────────────────────────────────────
  getUsers: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const { data } = await api.get('/admin/users', {
      params: { page, size, search }
    });

    const content: AdminUser[] = (data.content || []).map((u: DBUserResponse) => ({
      id: u.id,
      fullName: u.fullName || '',
      email: u.email || '',
      phone: u.phone || '',
      userType: u.userType,
      isActive: u.isActive,
      isVerified: u.isVerified,
      createdAt: u.createdAt,
      kycStatus: u.kycStatus || 'PENDING',
      kycDocumentType: u.kycDocumentType || null,
      kycDocumentId: u.kycDocumentId || null,
      kycDocumentUrl: u.kycDocumentUrl || null,
      profilePicture: null,
      city: null,
      state: null,
      address: null,
      pincode: null,
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  verifyUserKYC: async (userId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/users/${userId}/verify`);
    return data;
  },

  suspendUser: async (userId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/users/${userId}/suspend`);
    return data;
  },

  unsuspendUser: async (userId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/users/${userId}/unsuspend`);
    return data;
  },

  // ── Owners ───────────────────────────────────────────────────────────────
  getOwners: async (page = 0, size = 20, search = ''): Promise<PageResponse<AdminUser>> => {
    const { data } = await api.get('/admin/owners', {
      params: { page, size, search }
    });

    const content: AdminUser[] = (data.content || []).map((u: DBUserResponse) => ({
      id: u.id,
      fullName: u.fullName || '',
      email: u.email || '',
      phone: u.phone || '',
      userType: u.userType,
      isActive: u.isActive,
      isVerified: u.isVerified,
      createdAt: u.createdAt,
      kycStatus: u.kycStatus || 'PENDING',
      kycDocumentType: u.kycDocumentType || null,
      kycDocumentId: u.kycDocumentId || null,
      kycDocumentUrl: u.kycDocumentUrl || null,
      profilePicture: null,
      city: null,
      state: null,
      address: null,
      pincode: null,
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  verifyOwner: async (ownerId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/owners/${ownerId}/verify`);
    return data;
  },

  // ── Listings ─────────────────────────────────────────────────────────────
  getAllListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const { data } = await api.get('/admin/listings', { params: { page, size } });
    const content: AdminListing[] = (data.content || []).map((l: DBListingResponse) => ({
      id: l.id,
      title: l.title,
      city: l.city || '',
      category: l.category || '',
      isPublished: l.isPublished,
      is_published: l.isPublished,
      pricePerDay: Number(l.pricePerDay || 0),
      price_per_day: Number(l.pricePerDay || 0),
      rentalPricePerDay: Number(l.pricePerDay || 0),
      ownerName: l.owner?.fullName || '',
      owner: l.owner ? { fullName: l.owner.fullName } : undefined,
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  getPendingListings: async (page = 0, size = 20): Promise<PageResponse<AdminListing>> => {
    const { data } = await api.get('/admin/listings/pending', { params: { page, size } });
    const content: AdminListing[] = (data.content || []).map((l: DBListingResponse) => ({
      id: l.id,
      title: l.title,
      city: l.city || '',
      category: l.category || '',
      isPublished: l.isPublished,
      is_published: l.isPublished,
      pricePerDay: Number(l.pricePerDay || 0),
      price_per_day: Number(l.pricePerDay || 0),
      rentalPricePerDay: Number(l.pricePerDay || 0),
      ownerName: l.owner?.fullName || '',
      owner: l.owner ? { fullName: l.owner.fullName } : undefined,
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  approveListing: async (listingId: string): Promise<unknown> => {
    const { data } = await api.patch(`/admin/listings/${listingId}/approve`);
    return data;
  },

  rejectListing: async (listingId: string): Promise<unknown> => {
    const { data } = await api.delete(`/admin/listings/${listingId}/reject`);
    return data;
  },

  // ── Bookings ─────────────────────────────────────────────────────────────
  getAllBookings: async (page = 0, size = 20): Promise<PageResponse<AdminBooking>> => {
    const { data } = await api.get('/admin/bookings', { params: { page, size } });
    const content: AdminBooking[] = (data.content || []).map((b: DBBookingResponse) => ({
      id: b.id,
      status: b.status,
      startDate: b.startDate,
      endDate: b.endDate,
      totalDays: b.totalDays,
      rentalAmount: Number(b.rentalAmount || 0),
      totalAmount: Number(b.totalAmount || 0),
      paymentStatus: b.paymentStatus,
      createdAt: b.createdAt,
      renter: {
        id: b.renter?.id || '',
        fullName: b.renter?.fullName || '',
        email: b.renter?.email || '',
        phone: b.renter?.phone || '',
      },
      listing: {
        id: b.listing?.id || '',
        title: b.listing?.title || '',
        city: b.listing?.city || '',
        owner: {
          id: b.owner?.id || '',
          fullName: b.owner?.fullName || '',
          email: b.owner?.email || '',
        },
      },
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  // ── Audit Log ────────────────────────────────────────────────────────────
  getAuditLog: async (page = 0, size = 50): Promise<PageResponse<AuditLog>> => {
    const { data } = await api.get('/admin/audit-log', { params: { page, size } });
    const content: AuditLog[] = (data.content || []).map((d: DBAuditLogResponse) => ({
      id: d.id,
      adminEmail: d.adminEmail || '',
      action: d.action,
      entityType: d.entityType || '',
      entityId: d.entityId || '',
      description: d.description || '',
      ipAddress: d.ipAddress || null,
      createdAt: d.createdAt,
    }));

    return {
      content,
      totalElements: data.totalElements,
      totalPages: data.totalPages,
      number: data.number,
      size: data.size,
    };
  },

  // ── Secure Deletion ──────────────────────────────────────────────────────
  deleteUser: async (userId: string): Promise<void> => {
    await api.delete(`/admin/users/${userId}`);
  },

  deleteListing: async (listingId: string): Promise<void> => {
    await api.delete(`/admin/listings/${listingId}`);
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
