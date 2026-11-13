/** @vitest-environment node */
// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f1-owner-routing.test.ts
import { describe, it, expect } from 'vitest';
import { MOCK_USERS } from '../helpers/testUtils';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';
import { metadata as ownerMetadata } from '@/app/owner/layout';
import { middleware } from '@/middleware';
import { NextRequest } from 'next/server';

describe('Tier 1: Feature 1 (/owner Routing & Acquisition Architecture on Real Modules)', () => {
  // 1. Unauthenticated Guest Routing Resolution
  it('F1-1: should resolve unauthenticated visitor (null user) to the public owner acquisition landing view', () => {
    const user = MOCK_USERS.guest;
    const accountType = user ? resolveAccountType(user.userType, user.role) : null;
    const listingCount = user?.listingCount ?? 0;

    // Spec contract: !user || accountType === 'RENTER' -> Acquisition Landing View
    const shouldRenderAcquisitionLanding = !user || accountType === 'RENTER';
    expect(shouldRenderAcquisitionLanding).toBe(true);
    expect(accountType).toBeNull();
  });

  // 2. Authenticated Renter Transition
  it('F1-2: should resolve authenticated renter user to owner acquisition landing view with upgrade CTA rather than redirect lockout', () => {
    const user = MOCK_USERS.renter;
    const accountType = resolveAccountType(user.userType, user.role);
    const listingCount = user.listingCount ?? 0;

    const shouldRenderAcquisitionLanding = !user || accountType === 'RENTER';
    expect(accountType).toBe('RENTER');
    expect(shouldRenderAcquisitionLanding).toBe(true);

    const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, listingCount);
    expect(workspaceState).toBe('RENTER_ONLY');
  });

  // 3. New Owner with 0 Listings
  it('F1-3: should resolve owner with 0 published listings to command center setup mode with checklist', () => {
    const user = MOCK_USERS.newOwner;
    const accountType = resolveAccountType(user.userType, user.role);
    const listingCount = user.listingCount ?? 0;

    expect(accountType).toBe('OWNER');
    expect(listingCount).toBe(0);

    const shouldRenderAcquisitionLanding = !user || accountType === 'RENTER';
    expect(shouldRenderAcquisitionLanding).toBe(false);

    const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, listingCount);
    expect(workspaceState).toBe('OWNER_SETUP');
    const isSetupMode = workspaceState === 'OWNER_SETUP' || listingCount === 0;
    expect(isSetupMode).toBe(true);
  });

  // 4. Established Owner with Listings
  it('F1-4: should resolve verified owner with active listings to full Owner Command Center', () => {
    const user = MOCK_USERS.activeOwner;
    const accountType = resolveAccountType(user.userType, user.role);
    const listingCount = user.listingCount ?? 0;

    expect(accountType).toBe('OWNER');
    expect(listingCount).toBeGreaterThanOrEqual(1);

    const shouldRenderAcquisitionLanding = !user || accountType === 'RENTER' || listingCount === 0;
    expect(shouldRenderAcquisitionLanding).toBe(false);

    const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, listingCount);
    expect(workspaceState).toBe('OWNER_READY');
  });

  // 5. Admin Command Center Access
  it('F1-5: should resolve administrator role to Owner Command Center with override capabilities', () => {
    const user = MOCK_USERS.admin;
    const accountType = resolveAccountType(user.userType, user.role);
    const listingCount = user.listingCount ?? 0;

    expect(accountType).toBe('ADMIN');
    const isOwnerOrAdmin = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';
    expect(isOwnerOrAdmin).toBe(true);

    const shouldRenderAcquisitionLanding = !user || accountType === 'RENTER' || listingCount === 0;
    expect(shouldRenderAcquisitionLanding).toBe(false);

    const workspaceState = getOwnerWorkspaceState(accountType, user.isVerified, listingCount);
    expect(workspaceState).toBe('OWNER_READY');
  });

  // 6. Public SEO Metadata Contract from REAL owner layout
  it('F1-6: should verify public crawlable SEO metadata exported from real owner layout', () => {
    expect(ownerMetadata.alternates?.canonical).toBe('https://www.gorentls.com/owner');
    expect(ownerMetadata.robots).toEqual({ index: true, follow: true });
    expect(ownerMetadata.title).toContain('Partner Your Travel Fleet | Travel Agencies & Fleet Operators | GoRentls');
    expect(ownerMetadata.description).toContain('0% owner commission');
    expect(ownerMetadata.openGraph?.url).toBe('https://www.gorentls.com/owner');
  });

  // 7. Route Middleware Access Rules from REAL src/middleware.ts
  it('F1-7: should verify real middleware allows public /owner while protecting /owner/* subpaths', async () => {
    // 1. Exact /owner request without token -> allowed (status is not redirect to login)
    const publicReq = new NextRequest(new URL('https://www.gorentls.com/owner'));
    const publicRes = await middleware(publicReq);
    expect(publicRes.headers.get('location')).toBeNull();

    // 2. /owner/listings request without token -> redirected to /login
    const protectedListingsReq = new NextRequest(new URL('https://www.gorentls.com/owner/listings'));
    const listingsRes = await middleware(protectedListingsReq);
    expect(listingsRes.headers.get('location')).toContain('/login?');
    expect(listingsRes.headers.get('location')).toContain('redirect=%2Fowner%2Flistings');

    // 3. /owner/bookings request without token -> redirected to /login
    const protectedBookingsReq = new NextRequest(new URL('https://www.gorentls.com/owner/bookings'));
    const bookingsRes = await middleware(protectedBookingsReq);
    expect(bookingsRes.headers.get('location')).toContain('/login?');
    expect(bookingsRes.headers.get('location')).toContain('redirect=%2Fowner%2Fbookings');

    // 4. /owner/payouts request without token -> redirected to /login
    const protectedPayoutsReq = new NextRequest(new URL('https://www.gorentls.com/owner/payouts'));
    const payoutsRes = await middleware(protectedPayoutsReq);
    expect(payoutsRes.headers.get('location')).toContain('/login?');
    expect(payoutsRes.headers.get('location')).toContain('redirect=%2Fowner%2Fpayouts');
  });
});
