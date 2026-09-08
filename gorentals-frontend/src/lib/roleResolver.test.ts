import { describe, it, expect } from 'vitest'
import {
  resolveAccountType,
  resolveActiveMode,
  getShellRoleBadge,
  buildViewer,
  getOwnerWorkspaceState
} from './roleResolver'

describe('roleResolver Matrix Tests', () => {
  describe('resolveAccountType', () => {
    it('should resolve OWNER from userType or role with or without prefix', () => {
      expect(resolveAccountType('OWNER', null)).toBe('OWNER')
      expect(resolveAccountType(null, 'OWNER')).toBe('OWNER')
      expect(resolveAccountType('ROLE_OWNER', null)).toBe('OWNER')
      expect(resolveAccountType(' owner ', null)).toBe('OWNER')
    })

    it('should resolve ADMIN and SUPER_ADMIN', () => {
      expect(resolveAccountType('ADMIN', null)).toBe('ADMIN')
      expect(resolveAccountType('SUPER_ADMIN', null)).toBe('SUPER_ADMIN')
    })

    it('should default to RENTER for renter or empty inputs', () => {
      expect(resolveAccountType('RENTER', null)).toBe('RENTER')
      expect(resolveAccountType(null, null)).toBe('RENTER')
      expect(resolveAccountType(undefined, undefined)).toBe('RENTER')
      expect(resolveAccountType('', '')).toBe('RENTER')
    })
  })

  describe('resolveActiveMode', () => {
    it('should force OWNER mode on any /owner pathname regardless of savedMode', () => {
      expect(resolveActiveMode('OWNER', '/owner', 'renter')).toBe('OWNER')
      expect(resolveActiveMode('OWNER', '/owner/listings', 'renter')).toBe('OWNER')
    })

    it('should default an OWNER account to OWNER mode when no savedMode is set', () => {
      expect(resolveActiveMode('OWNER', '/dashboard', null)).toBe('OWNER')
      expect(resolveActiveMode('OWNER', '/dashboard/profile', undefined)).toBe('OWNER')
    })

    it('should allow an OWNER account to activate RENTER mode when savedMode is renter', () => {
      expect(resolveActiveMode('OWNER', '/dashboard', 'renter')).toBe('RENTER')
      expect(resolveActiveMode('OWNER', '/dashboard/profile', 'RENTER')).toBe('RENTER')
    })

    it('should prevent a RENTER account from activating OWNER mode (reject bogus preference)', () => {
      expect(resolveActiveMode('RENTER', '/dashboard', 'owner')).toBe('RENTER')
      expect(resolveActiveMode('RENTER', '/dashboard/profile', 'OWNER')).toBe('RENTER')
    })

    it('should respect databaseMode if savedMode is absent', () => {
      expect(resolveActiveMode('OWNER', '/dashboard', null, 'RENTER')).toBe('RENTER')
      expect(resolveActiveMode('OWNER', '/dashboard', null, 'OWNER')).toBe('OWNER')
    })
  })

  describe('getShellRoleBadge', () => {
    it('should return "Loading mode..." when isUserLoaded is false or state is OWNER_LOADING', () => {
      expect(getShellRoleBadge('OWNER', 'OWNER_LOADING', 'OWNER', false)).toBe('Loading mode...')
      expect(getShellRoleBadge('RENTER', 'RENTER_ONLY', 'RENTER', false)).toBe('Loading mode...')
    })

    it('should display "Owner" for an OWNER_READY account', () => {
      expect(getShellRoleBadge('OWNER', 'OWNER_READY', 'OWNER', true)).toBe('Owner')
      expect(getShellRoleBadge('OWNER', 'OWNER_READY', 'RENTER', true)).toBe('Owner')
    })

    it('should display "Owner" on /dashboard routes when Owner mode is active', () => {
      expect(getShellRoleBadge('OWNER', 'OWNER_READY', 'OWNER', true)).toBe('Owner')
      expect(getShellRoleBadge('OWNER', 'OWNER_READY', 'RENTER', true)).toBe('Owner')
    })

    it('should display "Owner setup" when in OWNER_SETUP state', () => {
      expect(getShellRoleBadge('OWNER', 'OWNER_SETUP', 'OWNER', true)).toBe('Owner setup')
    })

    it('should display "Renter" for RENTER accounts regardless of path', () => {
      expect(getShellRoleBadge('RENTER', 'RENTER_ONLY', 'RENTER', true)).toBe('Renter')
    })

    it('should display "Admin" for ADMIN or SUPER_ADMIN accounts regardless of workspaceState', () => {
      expect(getShellRoleBadge('ADMIN', 'OWNER_READY', 'OWNER', true)).toBe('Admin')
      expect(getShellRoleBadge('SUPER_ADMIN', 'OWNER_READY', 'OWNER', true)).toBe('Admin')
      expect(getShellRoleBadge('ADMIN', 'OWNER_LOADING', 'OWNER', true)).toBe('Admin')
      expect(getShellRoleBadge('SUPER_ADMIN', 'OWNER_LOADING', 'OWNER', true)).toBe('Admin')
    })

    it('should display "Owner" for loaded OWNER even if workspaceState is OWNER_LOADING', () => {
      expect(getShellRoleBadge('OWNER', 'OWNER_LOADING', 'OWNER', true)).toBe('Owner')
      expect(getShellRoleBadge('OWNER', null, 'OWNER', true)).toBe('Owner')
    })

    it('should return "Loading mode..." if accountType is null or empty', () => {
      expect(getShellRoleBadge(null, 'OWNER_LOADING', 'OWNER', true)).toBe('Loading mode...')
      expect(getShellRoleBadge('', 'OWNER_READY', 'OWNER', true)).toBe('Loading mode...')
    })
  })

  describe('buildViewer', () => {
    it('should produce canonical viewer for OWNER_READY with no saved mode', () => {
      const viewer = buildViewer(
        { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner', isVerified: true, listingCount: 2 },
        '/dashboard/profile',
        null
      )
      expect(viewer.accountType).toBe('OWNER')
      expect(viewer.workspaceState).toBe('OWNER_READY')
      expect(viewer.shellBadge).toBe('Owner')
      expect(viewer.isOwner).toBe(true)
    })

    it('should produce canonical viewer with Owner badge even when viewing as customer', () => {
      const viewer = buildViewer(
        { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner', isVerified: true, listingCount: 2 },
        '/dashboard/profile',
        'renter'
      )
      expect(viewer.accountType).toBe('OWNER')
      expect(viewer.workspaceState).toBe('OWNER_READY')
      expect(viewer.activeMode).toBe('RENTER')
      expect(viewer.shellBadge).toBe('Owner')
      expect(viewer.isOwner).toBe(true)
    })

    it('should produce canonical viewer for OWNER in OWNER_SETUP', () => {
      const viewer = buildViewer(
        { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner', isVerified: false, listingCount: 0 },
        '/owner',
        null
      )
      expect(viewer.workspaceState).toBe('OWNER_SETUP')
      expect(viewer.shellBadge).toBe('Owner setup')
    })

    it('should produce canonical viewer for RENTER with bogus owner preference', () => {
      const viewer = buildViewer(
        { id: 'usr-2', role: 'RENTER', userType: 'RENTER', fullName: 'Bob Renter' },
        '/dashboard',
        'owner'
      )
      expect(viewer.accountType).toBe('RENTER')
      expect(viewer.activeMode).toBe('RENTER')
      expect(viewer.workspaceState).toBe('RENTER_ONLY')
      expect(viewer.shellBadge).toBe('Renter')
      expect(viewer.isOwner).toBe(false)
    })

    it('should return "Loading mode..." for null or uninitialized user identity', () => {
      const viewer = buildViewer(null, '/dashboard', null)
      expect(viewer.shellBadge).toBe('Loading mode...')
      expect(viewer.workspaceState).toBe('OWNER_LOADING')
      expect(viewer.accountType).toBe('RENTER')
    })

    it('should immediately resolve shell badge to Owner on /owner for authenticated owners even when workspace is loading', () => {
      const viewer = buildViewer(
        { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner' },
        '/owner',
        null
      )
      expect(viewer.accountType).toBe('OWNER')
      expect(viewer.workspaceState).toBe('OWNER_LOADING')
      expect(viewer.shellBadge).toBe('Owner')
      expect(viewer.isOwner).toBe(true)
    })

    it('should immediately resolve shell badge to Owner on /owner for authenticated verified owners with listings', () => {
      const viewer = buildViewer(
        { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner', isVerified: true, listingCount: 3 },
        '/owner/listings',
        null
      )
      expect(viewer.accountType).toBe('OWNER')
      expect(viewer.workspaceState).toBe('OWNER_READY')
      expect(viewer.shellBadge).toBe('Owner')
      expect(viewer.isOwner).toBe(true)
    })

    it('should resolve shell badge to Owner across all /owner subpaths even when listing count is loading', () => {
      const subpaths = [
        '/owner/listings',
        '/owner/bookings',
        '/owner/kyc',
        '/owner/payouts',
        '/owner/profile',
        '/owner/drafts'
      ]

      for (const path of subpaths) {
        const viewer = buildViewer(
          { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner' },
          path,
          null
        )
        expect(viewer.accountType).toBe('OWNER')
        expect(viewer.shellBadge).toBe('Owner')
      }
    })

    it('should resolve shell badge to Owner across /dashboard subpaths for authenticated owners even when listing count is loading', () => {
      const dashPaths = [
        '/dashboard',
        '/dashboard/messages',
        '/dashboard/profile',
        '/dashboard/bookings'
      ]

      for (const path of dashPaths) {
        const viewer = buildViewer(
          { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner' },
          path,
          null
        )
        expect(viewer.accountType).toBe('OWNER')
        expect(viewer.shellBadge).toBe('Owner')
      }
    })

    it('should resolve shell badge to Owner setup across subpaths when owner is unverified', () => {
      const paths = ['/owner/kyc', '/owner/profile', '/dashboard/profile']
      for (const path of paths) {
        const viewer = buildViewer(
          { id: 'usr-1', role: 'OWNER', userType: 'OWNER', fullName: 'Alice Owner', isVerified: false, listingCount: 0 },
          path,
          null
        )
        expect(viewer.shellBadge).toBe('Owner setup')
      }
    })

    it('should immediately resolve shell badge to Admin on /owner for authenticated admin even when workspace is loading', () => {
      const viewer = buildViewer(
        { id: 'admin-1', role: 'ADMIN', userType: 'ADMIN', fullName: 'Admin User' },
        '/owner',
        null
      )
      expect(viewer.accountType).toBe('ADMIN')
      expect(viewer.shellBadge).toBe('Admin')
      expect(viewer.isOwner).toBe(true)
    })

    it('should resolve shell badge to Admin on /admin and /dashboard for authenticated admin', () => {
      const viewerAdmin = buildViewer(
        { id: 'admin-1', role: 'ADMIN', userType: 'ADMIN', fullName: 'Admin User' },
        '/admin',
        null
      )
      expect(viewerAdmin.shellBadge).toBe('Admin')

      const viewerDash = buildViewer(
        { id: 'admin-1', role: 'SUPER_ADMIN', userType: 'SUPER_ADMIN', fullName: 'Super Admin' },
        '/dashboard',
        null
      )
      expect(viewerDash.shellBadge).toBe('Admin')
    })
  })

  describe('getOwnerWorkspaceState', () => {
    it('should return RENTER_ONLY for renter accounts', () => {
      expect(getOwnerWorkspaceState('RENTER', true, 5)).toBe('RENTER_ONLY')
      expect(getOwnerWorkspaceState(null, false, 0)).toBe('RENTER_ONLY')
    })

    it('should return OWNER_LOADING when verification or listing count is null or undefined', () => {
      expect(getOwnerWorkspaceState('OWNER', undefined, 2)).toBe('OWNER_LOADING')
      expect(getOwnerWorkspaceState('OWNER', null, 2)).toBe('OWNER_LOADING')
      expect(getOwnerWorkspaceState('OWNER', true, undefined)).toBe('OWNER_LOADING')
      expect(getOwnerWorkspaceState('OWNER', true, null)).toBe('OWNER_LOADING')
    })

    it('should return OWNER_SETUP when owner is not verified', () => {
      expect(getOwnerWorkspaceState('OWNER', false, 3)).toBe('OWNER_SETUP')
    })

    it('should return OWNER_SETUP when owner has 0 listings', () => {
      expect(getOwnerWorkspaceState('OWNER', true, 0)).toBe('OWNER_SETUP')
    })

    it('should return OWNER_READY when owner is verified and has at least 1 listing', () => {
      expect(getOwnerWorkspaceState('OWNER', true, 1)).toBe('OWNER_READY')
      expect(getOwnerWorkspaceState('OWNER', true, 12)).toBe('OWNER_READY')
    })

    it('should return OWNER_READY for admin and super_admin accounts', () => {
      expect(getOwnerWorkspaceState('ADMIN', false, 0)).toBe('OWNER_READY')
      expect(getOwnerWorkspaceState('ADMIN', true, 5)).toBe('OWNER_READY')
      expect(getOwnerWorkspaceState('SUPER_ADMIN', false, 0)).toBe('OWNER_READY')
      expect(getOwnerWorkspaceState('SUPER_ADMIN', true, 10)).toBe('OWNER_READY')
    })
  })
})
