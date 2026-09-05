/** @vitest-environment node */
// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f1-owner-routing-boundaries.test.ts
import { describe, it, expect } from 'vitest';
import { resolveAccountType, getOwnerWorkspaceState } from '@/lib/roleResolver';
import { middleware } from '@/middleware';
import { NextRequest } from 'next/server';

describe('Tier 2: Feature 1 Boundaries (/owner Routing Edge Cases on Real Modules)', () => {
  // F1-B1: Boundary between 0 listings and 1 listing in roleResolver
  it('F1-B1: should switch from acquisition landing to command center precisely at 1 published listing', () => {
    // 0 listings: Must render acquisition/setup landing
    const state0 = getOwnerWorkspaceState('OWNER', true, 0);
    expect(state0).toBe('OWNER_SETUP');

    // 1 listing: Must transition to OWNER_READY command center
    const state1 = getOwnerWorkspaceState('OWNER', true, 1);
    expect(state1).toBe('OWNER_READY');

    // 2 listings: Remains OWNER_READY
    const state2 = getOwnerWorkspaceState('OWNER', true, 2);
    expect(state2).toBe('OWNER_READY');
  });

  // F1-B2: Unverified KYC with listings in roleResolver
  it('F1-B2: should remain in OWNER_SETUP if KYC is unverified even if listings exist', () => {
    const unverifiedState = getOwnerWorkspaceState('OWNER', false, 3);
    expect(unverifiedState).toBe('OWNER_SETUP');
  });

  // F1-B3: Null or Undefined listingCount in roleResolver
  it('F1-B3: should treat null or undefined listingCount as OWNER_LOADING state while awaiting data', () => {
    const stateUndefined = getOwnerWorkspaceState('OWNER', true, undefined as any);
    expect(stateUndefined).toBe('OWNER_LOADING');

    const stateNull = getOwnerWorkspaceState('OWNER', true, null as any);
    expect(stateNull).toBe('OWNER_LOADING');
  });

  // F1-B4: Unknown or Malformed Role Resolution
  it('F1-B4: should safely resolve unrecognized role types to RENTER and render acquisition view', () => {
    const malformedRole = resolveAccountType('GUEST', 'UNKNOWN_ROLE');
    expect(malformedRole).toBe('RENTER');

    const emptyRole = resolveAccountType(undefined, undefined);
    expect(emptyRole).toBe('RENTER');

    const stateMalformed = getOwnerWorkspaceState(malformedRole, false, 0);
    expect(stateMalformed).toBe('RENTER_ONLY');
  });

  // F1-B5: Middleware Trailing Slash and Deep Subpath Edge Cases
  it('F1-B5: should allow /owner/ with trailing slash while protecting deep subpaths in real middleware', async () => {
    // Trailing slash on public /owner/
    const trailingSlashReq = new NextRequest(new URL('https://www.gorentls.com/owner/'));
    const trailingSlashRes = await middleware(trailingSlashReq);
    expect(trailingSlashRes.headers.get('location')).toBeNull();

    // Deep subpath /owner/listings/123/edit
    const deepSubpathReq = new NextRequest(new URL('https://www.gorentls.com/owner/listings/123/edit'));
    const deepSubpathRes = await middleware(deepSubpathReq);
    expect(deepSubpathRes.headers.get('location')).toContain('/login?');
    expect(deepSubpathRes.headers.get('location')).toContain('redirect=%2Fowner%2Flistings%2F123%2Fedit');
  });
});
