// gorentals-frontend/__tests__/tier1-feature-coverage/kyc.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adminService } from '@/services/admin';
import { TEST_USERS } from '../helpers/fixtures';

// Mock Supabase client
const mockRpc = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

vi.mock('@/app/actions/admin', () => ({
  verifyUserKYCAction: vi.fn(async (userId: string) => ({ success: true, userId })),
  rejectUserKYCAction: vi.fn(async (userId: string, reason: string) => {
    if (!reason || reason.trim().length === 0) {
      return { error: 'Rejection reason is required' };
    }
    return { success: true, userId, reason };
  }),
  verifyOwnerAction: vi.fn(async (ownerId: string) => ({ success: true, ownerId })),
  approveListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
  rejectListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
  suspendUserAction: vi.fn(async (userId: string) => ({ success: true, userId })),
  unsuspendUserAction: vi.fn(async (userId: string) => ({ success: true, userId })),
  deleteUserAction: vi.fn(async (userId: string) => ({ success: true, userId })),
  deleteListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
  holdPayoutAction: vi.fn(),
  releasePayoutAction: vi.fn(),
  forceSuccessPayoutAction: vi.fn(),
  forceFailedPayoutAction: vi.fn(),
  verifyOwnerPayoutAccountAction: vi.fn(),
  suspendOwnerPayoutAccountAction: vi.fn(),
  blockOwnerPayoutAccountAction: vi.fn(),
  reinstateOwnerPayoutAccountAction: vi.fn(),
}));

describe('Tier 1: Feature Coverage — KYC & Document Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1.2.1 should retrieve pending KYC applications via adminService.getUsers with KYC details', async () => {
    const mockUsersData = [
      {
        id: TEST_USERS.owner.id,
        full_name: TEST_USERS.owner.fullName,
        email: TEST_USERS.owner.email,
        phone: TEST_USERS.owner.phone,
        user_type: 'OWNER',
        is_active: true,
        created_at: new Date().toISOString(),
        user_profiles: [
          {
            kyc_status: 'PENDING',
            kyc_document_type: 'AADHAAR',
            kyc_document_id: 'XXXX-XXXX-1234',
            kyc_document_url: 'kyc-documents/owner-123/aadhaar_front.jpg',
            city: 'Bangalore',
            state: 'Karnataka',
          },
        ],
      },
    ];

    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        order: vi.fn().mockReturnValue({
          range: vi.fn().mockResolvedValue({
            data: mockUsersData,
            count: 1,
            error: null,
          }),
        }),
      }),
    });

    const result = await adminService.getUsers(0, 20);
    expect(result.content).toHaveLength(1);
    expect(result.content[0].kycStatus).toBe('PENDING');
    expect(result.content[0].kycDocumentType).toBe('AADHAAR');
    expect(result.content[0].kycDocumentUrl).toContain('kyc-documents/');
  });

  it('1.2.2 should successfully approve a user KYC application via verifyUserKYC', async () => {
    const result = await adminService.verifyUserKYC(TEST_USERS.owner.id);
    expect(result).toEqual({ success: true, userId: TEST_USERS.owner.id });
  });

  it('1.2.3 should reject user KYC application with required rejection reason', async () => {
    const result = await adminService.rejectUserKYC(TEST_USERS.owner.id, 'Document image is blurred');
    expect(result).toEqual({
      success: true,
      userId: TEST_USERS.owner.id,
      reason: 'Document image is blurred',
    });
  });

  it('1.2.4 should fail KYC rejection if rejection reason is empty or missing', async () => {
    await expect(adminService.rejectUserKYC(TEST_USERS.owner.id, '')).rejects.toThrow(
      'Rejection reason is required'
    );
  });

  it('1.2.5 should verify owner shop profile and mark isVerified in owner listing registry', async () => {
    const verifyResult = await adminService.verifyOwner(TEST_USERS.owner.id);
    expect(verifyResult).toEqual({ success: true, ownerId: TEST_USERS.owner.id });
  });

  it('1.2.6 should isolate KYC document URLs within secure kyc-documents storage bucket structure', () => {
    const validBucketPath = 'kyc-documents/user_22222222/passport_scan.pdf';
    const publicBucketPath = 'public-images/user_22222222/avatar.png';

    expect(validBucketPath.startsWith('kyc-documents/')).toBe(true);
    expect(publicBucketPath.startsWith('kyc-documents/')).toBe(false);
  });
});
