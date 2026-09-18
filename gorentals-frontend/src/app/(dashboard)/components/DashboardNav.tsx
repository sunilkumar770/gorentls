// src/app/(dashboard)/components/DashboardNav.tsx
'use client'

import React, { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import type { AuthUser } from '@/context/AuthContext'
import { Logo } from '@/components/ui/Logo'
import { Avatar } from '@/components/ui/Avatar'
import { Typography } from '@/components/ui/Typography'
import { cn } from '@/lib/utils'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { useChat } from '@/context/ChatContext'
import { buildViewer } from '@/lib/roleResolver'
import {
  Home,
  ClipboardList,
  MessageSquare,
  User,
  Shield,
} from 'lucide-react'


interface DashboardNavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
  hideForVerifiedOwner?: boolean;
}

const RENTER_NAV: DashboardNavItem[] = [
  { href: '/dashboard',           label: 'Overview',  icon: <Home className="w-4 h-4" /> },
  { href: '/dashboard/bookings',  label: 'Bookings',  icon: <ClipboardList className="w-4 h-4" /> },
  { href: '/dashboard/messages',  label: 'Messages',  icon: <MessageSquare className="w-4 h-4" /> },
  { href: '/dashboard/profile',   label: 'Profile',   icon: <User className="w-4 h-4" /> },
]

const OWNER_NAV: DashboardNavItem[] = [
  { href: '/dashboard',           label: 'Overview', icon: <Home className="w-4 h-4" /> },
  { href: '/dashboard/bookings',  label: 'Bookings',  icon: <ClipboardList className="w-4 h-4" /> },
  { href: '/dashboard/messages',  label: 'Messages',  icon: <MessageSquare className="w-4 h-4" /> },
  { href: '/dashboard/profile',   label: 'Profile',   icon: <User className="w-4 h-4" /> },
]

export function DashboardNav({ 
  user,
  unreadMessages,
  unreadNotifications
}: { 
  user: AuthUser;
  unreadMessages?: number;
  unreadNotifications?: number;
}) {
  const pathname = usePathname()
  const { user: clientUser, logout } = useAuth()
  const { totalUnread: chatUnread } = useChat()
  const totalUnread = unreadMessages ?? chatUnread
  
  // Server-verified data wins as authoritative default over stale clientUser
  const activeUser = useMemo(() => ({
    ...clientUser,
    ...user,
    userType: user?.userType ?? clientUser?.userType,
    role: user?.role ?? clientUser?.role,
    fullName: user?.fullName ?? clientUser?.fullName,
    isVerified: user?.isVerified ?? (clientUser as any)?.isVerified,
    kycStatus: (user as any)?.kycStatus ?? (clientUser as any)?.kycStatus,
  }), [user, clientUser])

  // Hydration-safe localStorage reading via mounted state
  const [savedMode, setSavedMode] = useState<string | null>(null)
  const [modeReady, setModeReady] = useState(false)

  useEffect(() => {
    try {
      const mode = window.localStorage.getItem('dashboard_mode')
      setSavedMode(mode)
    } catch {
      // ignore
    } finally {
      setModeReady(true)
    }
  }, [pathname])

  const viewer = useMemo(() => {
    return buildViewer(activeUser, pathname, savedMode)
  }, [activeUser?.id, activeUser?.userType, activeUser?.role, activeUser?.fullName, activeUser?.isVerified, activeUser?.kycStatus, pathname, savedMode])

  // Immediate authoritative badge from canonical viewer across SSR and client renders
  const roleBadge = useMemo(() => {
    if (!activeUser) return 'Loading mode...'
    return viewer.shellBadge
  }, [activeUser, viewer.shellBadge])

  const isVerifiedOwner = viewer.isOwner && viewer.isVerified;

  // Resolve baseNav dynamically based on canonical viewer object
  const nav = useMemo(() => {
    let items = RENTER_NAV
    if (viewer.isOwner) {
      items = (viewer.activeMode === 'OWNER' || viewer.isVerified || pathname?.startsWith('/owner')) ? OWNER_NAV : RENTER_NAV
    }
    if (['ADMIN', 'SUPER_ADMIN'].includes(viewer.accountType)) {
      items = [
        { href: '/admin', label: 'Control Center', icon: <Shield className="w-4 h-4" /> },
        ...items
      ]
    }
    if (isVerifiedOwner) {
      items = items.filter(item => !item.hideForVerifiedOwner)
    }
    return items
  }, [viewer.isOwner, viewer.activeMode, viewer.isVerified, viewer.accountType, pathname, isVerifiedOwner])

  return (
    <nav className="border-b border-border-subtle bg-surface-base sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Logo />

          {/* Nav items — horizontal on desktop */}
          <div className="hidden md:flex flex-1 items-center gap-1 overflow-x-auto scrollbar-hide scroll-fade-right flex-nowrap shrink px-2 mx-2">
            {nav.map((item) => {
              const isMessages = item.label === 'Messages'
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'relative shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-medium transition-all min-h-[40px] active:scale-[0.98] duration-100 ease-in-out transform',
                    pathname === item.href
                      ? 'bg-brand-selected text-brand-600 border border-brand-selected-border/30'
                      : 'text-text-secondary hover:bg-surface-subtle hover:text-text-primary'
                  )}
                >
                  <span className="flex items-center justify-center" aria-hidden="true">{item.icon}</span>
                  {item.label}
                  {isMessages && totalUnread > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center ring-2 ring-surface-base">
                      {totalUnread > 9 ? '9+' : totalUnread}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>

          {/* User section */}
          <div className="flex items-center gap-3">
            {viewer.isOwner && !viewer.isVerified && (
              <button
                type="button"
                onClick={() => {
                  const nextMode = viewer.activeMode === 'OWNER' ? 'RENTER' : 'OWNER';
                  try {
                    window.localStorage.setItem('dashboard_mode', nextMode);
                  } catch {}
                  if (nextMode === 'RENTER') {
                    window.location.href = '/dashboard?mode=renter';
                  } else {
                    window.location.href = '/dashboard';
                  }
                }}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-border-subtle bg-surface-base hover:bg-surface-subtle text-text-secondary hover:text-text-primary transition-all min-h-[36px]"
              >
                {viewer.activeMode === 'OWNER' ? 'Switch to Renter View' : 'Switch to Owner View'}
              </button>
            )}
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Avatar name={activeUser?.fullName || 'User'} size="sm" />
              </div>
              <div className="hidden sm:block text-left">
                <div className="flex items-center gap-1">
                  <Typography variant="body-xs" className="font-bold text-text-primary leading-tight">
                    {(activeUser?.fullName || 'User').split(' ')[0]}
                  </Typography>
                </div>
                <Typography variant="body-xs" className="leading-tight font-semibold text-brand-primary">
                  {roleBadge}
                </Typography>
              </div>
            </div>
            <div className="sm:hidden">
               <ThemeToggle />
            </div>
            <button
              onClick={logout}
              className="text-xs text-text-tertiary hover:text-text-primary font-medium transition-colors px-4 py-2 rounded-full hover:bg-surface-subtle min-h-[40px] active:scale-95 duration-100 ease-in-out transform"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    </nav>
  )
}
