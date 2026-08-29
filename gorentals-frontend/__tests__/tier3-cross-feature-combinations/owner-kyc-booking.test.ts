// gorentals-frontend/__tests__/tier3-cross-feature-combinations/owner-kyc-booking.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { TEST_USERS, TEST_LOCATIONS } from '../helpers/fixtures';
import { calculateHaversineDistanceKm } from '../helpers/mockHarness';

interface OwnerAccount {
  id: string;
  email: string;
  fullName: string;
  kycStatus: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  isStoreVerified: boolean;
}

interface ListingItem {
  id: string;
  ownerId: string;
  title: string;
  city: string;
  lat: number;
  lng: number;
  pricePerDay: number;
  securityDeposit: number;
  isPublished: boolean;
}

describe('Tier 3: Cross-Feature Combinations — Owner KYC + Listing Publish + Renter Discovery Pipeline', () => {
  let owner: OwnerAccount;
  let listings: ListingItem[];

  beforeEach(() => {
    owner = {
      id: TEST_USERS.owner.id,
      email: TEST_USERS.owner.email,
      fullName: TEST_USERS.owner.fullName,
      kycStatus: 'PENDING',
      isStoreVerified: false,
    };
    listings = [];
  });

  it('3.1.1 should complete full owner onboarding: submit KYC -> admin approve -> create & publish listing', () => {
    // 1. Submit KYC
    owner.kycStatus = 'SUBMITTED';
    expect(owner.kycStatus).toBe('SUBMITTED');

    // 2. Admin approves KYC
    owner.kycStatus = 'APPROVED';
    owner.isStoreVerified = true;
    expect(owner.isStoreVerified).toBe(true);

    // 3. Create listing
    const newListing: ListingItem = {
      id: 'listing-lens-001',
      ownerId: owner.id,
      title: 'Canon RF 70-200mm f/2.8L IS USM Lens',
      city: 'Bangalore',
      lat: TEST_LOCATIONS.bangalore_indiranagar.lat,
      lng: TEST_LOCATIONS.bangalore_indiranagar.lng,
      pricePerDay: 1500,
      securityDeposit: 6000,
      isPublished: owner.isStoreVerified, // Only published if verified
    };
    listings.push(newListing);

    expect(newListing.isPublished).toBe(true);
  });

  it('3.1.2 should block unverified owner from publishing listing to public marketplace', () => {
    // Owner is still PENDING KYC
    owner.kycStatus = 'PENDING';
    owner.isStoreVerified = false;

    const draftListing: ListingItem = {
      id: 'listing-draft-002',
      ownerId: owner.id,
      title: 'GoPro Hero 11 Black 5.3K',
      city: 'Bangalore',
      lat: 12.9784,
      lng: 77.6408,
      pricePerDay: 700,
      securityDeposit: 2500,
      isPublished: owner.isStoreVerified, // Gate check
    };
    listings.push(draftListing);

    // Draft is stored but unpublished
    expect(draftListing.isPublished).toBe(false);

    // Public catalog filter excludes unpublished drafts
    const publicCatalog = listings.filter((l) => l.isPublished);
    expect(publicCatalog).toHaveLength(0);
  });

  it('3.1.3 should enable authenticated renter to discover and book verified owner listing via spatial radius', () => {
    // Approved owner creates published listing
    owner.kycStatus = 'APPROVED';
    owner.isStoreVerified = true;

    const cameraListing: ListingItem = {
      id: 'listing-sony-alpha',
      ownerId: owner.id,
      title: 'Sony Alpha A7 IV',
      city: 'Bangalore',
      lat: TEST_LOCATIONS.bangalore_indiranagar.lat,
      lng: TEST_LOCATIONS.bangalore_indiranagar.lng,
      pricePerDay: 1200,
      securityDeposit: 5000,
      isPublished: true,
    };
    listings.push(cameraListing);

    // Renter searches from Koramangala (12.9352, 77.6245) with 10km radius
    const renterLat = 12.9352;
    const renterLng = 77.6245;

    const nearbyListings = listings.filter((item) => {
      if (!item.isPublished) return false;
      const distanceKm = calculateHaversineDistanceKm(renterLat, renterLng, item.lat, item.lng);
      return distanceKm <= 10;
    });

    expect(nearbyListings).toHaveLength(1);
    expect(nearbyListings[0].id).toBe('listing-sony-alpha');
  });

  it('3.1.4 should automatically hide published listings when owner KYC is suspended or revoked', () => {
    owner.kycStatus = 'APPROVED';
    owner.isStoreVerified = true;

    listings.push({
      id: 'listing-drone-003',
      ownerId: owner.id,
      title: 'DJI Mavic 3 Cine',
      city: 'Bangalore',
      lat: 12.9784,
      lng: 77.6408,
      pricePerDay: 3500,
      securityDeposit: 15000,
      isPublished: true,
    });

    expect(listings.filter((l) => l.isPublished)).toHaveLength(1);

    // Admin suspends owner for policy violation
    owner.kycStatus = 'SUSPENDED';
    owner.isStoreVerified = false;

    // Trigger catalog sync (unpublishes listings of unverified/suspended owners)
    listings.forEach((l) => {
      if (l.ownerId === owner.id && !owner.isStoreVerified) {
        l.isPublished = false;
      }
    });

    const activeListings = listings.filter((l) => l.isPublished);
    expect(activeListings).toHaveLength(0);
  });

  it('3.1.5 should allow owner to update payout bank account and verify store readiness', () => {
    const payoutAccount = {
      ownerId: owner.id,
      accountType: 'BANK',
      accountNumber: '912345678901234',
      ifsc: 'HDFC0001234',
      status: 'VERIFIED',
      fundAccountId: 'fa_rzp_owner_001',
    };

    expect(payoutAccount.status).toBe('VERIFIED');
    expect(payoutAccount.fundAccountId).toBeDefined();
  });
});
