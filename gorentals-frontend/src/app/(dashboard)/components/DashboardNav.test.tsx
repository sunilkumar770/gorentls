import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { DashboardNav } from './DashboardNav'
import type { AuthUser } from '@/context/AuthContext'
import { afterEach } from 'vitest'

let mockPathname = '/owner'

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: null,
    logout: vi.fn(),
  }),
}))

vi.mock('@/context/ChatContext', () => ({
  useChat: () => ({
    totalUnread: 0,
  }),
}))

vi.mock('@/components/ui/ThemeToggle', () => ({
  ThemeToggle: () => <div data-testid="theme-toggle" />,
}))

vi.mock('@/components/ui/Logo', () => ({
  Logo: () => <div data-testid="logo">GoRentls</div>,
}))

const createMockUser = (role: 'OWNER' | 'RENTER' | 'ADMIN' = 'OWNER', extra = {}): AuthUser => ({
  id: 'usr-123',
  fullName: 'John Doe',
  email: 'john@example.com',
  role,
  userType: role,
  phone: '',
  kycStatus: 'APPROVED',
  isActive: true,
  isVerified: true,
  profilePicture: '',
  avatarUrl: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  subscriptionStatus: 'NONE',
  autoApproveBookings: false,
  ...extra,
})

describe('DashboardNav Shell Role Badge Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPathname = '/owner'
  })

  afterEach(() => {
    cleanup()
  })

  it('immediately resolves shell badge to Owner on /owner without showing Loading mode...', () => {
    mockPathname = '/owner'
    const ownerUser = createMockUser('OWNER')

    render(<DashboardNav user={ownerUser} />)

    expect(screen.getByText('Owner')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('immediately resolves shell badge to Owner on /owner/listings subpath', () => {
    mockPathname = '/owner/listings'
    const ownerUser = createMockUser('OWNER')

    render(<DashboardNav user={ownerUser} />)

    expect(screen.getByText('Owner')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('immediately resolves shell badge to Owner on /owner/profile subpath', () => {
    mockPathname = '/owner/profile'
    const ownerUser = createMockUser('OWNER')

    render(<DashboardNav user={ownerUser} />)

    expect(screen.getByText('Owner')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('resolves shell badge to Owner on /dashboard for authenticated owner', () => {
    mockPathname = '/dashboard'
    const ownerUser = createMockUser('OWNER')

    render(<DashboardNav user={ownerUser} />)

    expect(screen.getByText('Owner')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('resolves shell badge to Admin on /owner, /admin, and /dashboard for admin accounts', () => {
    const adminUser = createMockUser('ADMIN')

    mockPathname = '/owner'
    const { unmount } = render(<DashboardNav user={adminUser} />)
    expect(screen.getByText('Admin')).toBeDefined()
    unmount()

    mockPathname = '/admin'
    const { unmount: unmountAdmin } = render(<DashboardNav user={adminUser} />)
    expect(screen.getByText('Admin')).toBeDefined()
    unmountAdmin()

    mockPathname = '/dashboard'
    render(<DashboardNav user={adminUser} />)
    expect(screen.getByText('Admin')).toBeDefined()
  })

  it('resolves shell badge to Renter on /dashboard for renter accounts', () => {
    mockPathname = '/dashboard'
    const renterUser = createMockUser('RENTER')

    render(<DashboardNav user={renterUser} />)

    expect(screen.getByText('Renter')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('resolves shell badge to Owner setup when owner is in setup state', () => {
    mockPathname = '/owner'
    const setupOwner = createMockUser('OWNER', { isVerified: false, listingCount: 0 })

    render(<DashboardNav user={setupOwner} />)

    expect(screen.getByText('Owner setup')).toBeDefined()
    expect(screen.queryByText('Loading mode...')).toBeNull()
  })

  it('renders OWNER_NAV and resolves roleBadge to Owner setup for unverified owner with stale renter mode in localStorage', () => {
    mockPathname = '/dashboard'
    window.localStorage.setItem('dashboard_mode', 'renter')
    const pendingOwner = createMockUser('OWNER', { isVerified: false, kycStatus: 'PENDING', listingCount: 0 })

    render(<DashboardNav user={pendingOwner} />)

    // Confirms roleBadge is Owner setup (never Renter)
    expect(screen.getByText('Owner setup')).toBeDefined()
    expect(screen.queryByText('Renter')).toBeNull()

    // Confirms nav items are active
    expect(screen.getByText('Overview')).toBeDefined()
    expect(screen.getByText('Bookings')).toBeDefined()
    expect(screen.getByText('Messages')).toBeDefined()
    expect(screen.getByText('Profile')).toBeDefined()
    
    window.localStorage.clear()
  })
})
