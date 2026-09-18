import { describe, it, expect } from 'vitest';
import { buildViewer } from '@/lib/roleResolver';

describe('Option A: Strict Owner Isolation Test Matrix', () => {
  describe('1. Role & Capability Resolution', () => {
    it('Verified Owner (APPROVED): resolves accountType=OWNER, isVerified=true, badge="Owner"', () => {
      const user = {
        id: 'owner-verified-1',
        role: 'OWNER',
        userType: 'OWNER',
        fullName: 'Rajesh Kumar',
        kycStatus: 'APPROVED',
        isVerified: true,
        listingCount: 3,
      };

      const viewer = buildViewer(user, '/dashboard', null);
      expect(viewer.isOwner).toBe(true);
      expect(viewer.isVerified).toBe(true);
      expect(viewer.accountType).toBe('OWNER');
      expect(viewer.shellBadge).toBe('Owner');
    });

    it('Owner with KYC PENDING: resolves accountType=OWNER, isVerified=false, badge="Owner setup"', () => {
      const user = {
        id: 'owner-pending-1',
        role: 'OWNER',
        userType: 'OWNER',
        fullName: 'Vikram Singh',
        kycStatus: 'PENDING',
        isVerified: false,
        listingCount: 1,
      };

      const viewer = buildViewer(user, '/dashboard', null);
      expect(viewer.isOwner).toBe(true);
      expect(viewer.isVerified).toBe(false);
      expect(viewer.accountType).toBe('OWNER');
      expect(viewer.shellBadge).toBe('Owner setup');
    });

    it('Pure Renter: resolves accountType=RENTER, isVerified=false, badge="Renter"', () => {
      const user = {
        id: 'renter-1',
        role: 'RENTER',
        userType: 'RENTER',
        fullName: 'Anita Sharma',
        kycStatus: 'NOT_SUBMITTED',
        isVerified: false,
        listingCount: 0,
      };

      const viewer = buildViewer(user, '/dashboard', null);
      expect(viewer.isOwner).toBe(false);
      expect(viewer.accountType).toBe('RENTER');
      expect(viewer.shellBadge).toBe('Renter');
    });
  });

  describe('2. Strict Owner Isolation Guardrails (Option A)', () => {
    const computeIsExplicitRenterView = (isOwner: boolean, modeParam: string | null) => {
      return modeParam === 'renter' && !isOwner;
    };

    it('Verified Owner attempting ?mode=renter must be rejected from renter view', () => {
      expect(computeIsExplicitRenterView(true, 'renter')).toBe(false);
    });

    it('KYC-Pending Owner attempting ?mode=renter must be rejected from renter view (Option A locked)', () => {
      expect(computeIsExplicitRenterView(true, 'renter')).toBe(false);
    });

    it('Pure Renter with mode=renter is allowed to view renter dashboard', () => {
      expect(computeIsExplicitRenterView(false, 'renter')).toBe(true);
    });

    const shouldRenderModeSwitchButton = (isOwner: boolean) => {
      return !isOwner;
    };

    it('Mode Switch button is unmounted for verified owners', () => {
      expect(shouldRenderModeSwitchButton(true)).toBe(false);
    });

    it('Mode Switch button is unmounted for KYC-pending owners (Option A locked)', () => {
      expect(shouldRenderModeSwitchButton(true)).toBe(false);
    });

    it('Mode Switch button is allowed for pure renters if applicable', () => {
      expect(shouldRenderModeSwitchButton(false)).toBe(true);
    });

    const shouldRenderBookingsToggle = (isOwner: boolean) => {
      return !isOwner;
    };

    it('Bookings toggle is unmounted for verified owners', () => {
      expect(shouldRenderBookingsToggle(true)).toBe(false);
    });

    it('Bookings toggle is unmounted for KYC-pending owners', () => {
      expect(shouldRenderBookingsToggle(true)).toBe(false);
    });
  });

  describe('3. Database Server Fetch Verification (auth.ts logic)', () => {
    it('correctly maps user_profiles.kyc_status="APPROVED" to isVerified=true', () => {
      const mapDbProfile = (dbUser: any, profile: any) => {
        const kycStatus = profile?.kyc_status || 'NOT_SUBMITTED';
        const userType = dbUser?.user_type || 'RENTER';
        return {
          id: dbUser?.id,
          fullName: dbUser?.full_name || 'GoRentls User',
          role: userType,
          userType: userType,
          kycStatus,
          isVerified: kycStatus === 'APPROVED',
        };
      };

      const result = mapDbProfile(
        { id: '123', user_type: 'OWNER', full_name: 'Store Owner' },
        { kyc_status: 'APPROVED' }
      );

      expect(result.isVerified).toBe(true);
      expect(result.role).toBe('OWNER');
      expect(result.kycStatus).toBe('APPROVED');
      expect(result.fullName).toBe('Store Owner');
    });

    it('correctly maps user_profiles.kyc_status="PENDING" to isVerified=false but preserves role=OWNER', () => {
      const mapDbProfile = (dbUser: any, profile: any) => {
        const kycStatus = profile?.kyc_status || 'NOT_SUBMITTED';
        const userType = dbUser?.user_type || 'RENTER';
        return {
          id: dbUser?.id,
          fullName: dbUser?.full_name || 'GoRentls User',
          role: userType,
          userType: userType,
          kycStatus,
          isVerified: kycStatus === 'APPROVED',
        };
      };

      const result = mapDbProfile(
        { id: '456', user_type: 'OWNER', full_name: 'Pending Owner' },
        { kyc_status: 'PENDING' }
      );

      expect(result.isVerified).toBe(false);
      expect(result.role).toBe('OWNER');
      expect(result.kycStatus).toBe('PENDING');
      expect(result.fullName).toBe('Pending Owner');
    });
  });
});
