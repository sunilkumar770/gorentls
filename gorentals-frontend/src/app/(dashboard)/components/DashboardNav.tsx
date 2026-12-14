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
import { useNotifications } from '@/hooks/useNotifications'
import { buildViewer } from '@/lib/roleResolver'
import {
  Home,
  ClipboardList,
  MessageSquare,
  User,
  Shield,
  Bell,
  Package,
  Wallet,
} from 'lucide-react'


interface DashboardNavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const DASHBOARD_NAV: DashboardNavItem[] = [
  { href: '/dashboard',           label: 'Overview',  icon: <Home className="w-4 h-4" /> },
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
  const { unreadCount: hookUnreadCount } = useNotifications(user?.id || clientUser?.id)
  const notificationUnread = unreadNotifications ?? hookUnreadCount
  
  // Server-verified data wins as authoritative default over stale clientUser
  const activeUser = useMemo(() => ({
    ...clientUser,
    ...user,
    userType: user?.userType ?? clientUser?.userType,
    role: user?.role ?? clientUser?.role,
    fullName: user?.fullName ?? clientUser?.fullName,
    isVerified: user?.isVerified ?? (clientUser as any)?.isVerified,
    kycStatus: (user as any)?.kycStatus ?? (clientUser as any)?.kycStatus,
    listingCount: (user as any)?.listingCount ?? (clientUser as any)?.listingCount,
  }), [user, clientUser])

  // Hydration-safe localStorage reading via mounted state
  const [savedMode, setSavedMode] = useState<string | null>(null)
  const [modeReady, setModeReady] = useState(false)
  const [pendingHref, setPendingHref] = useState<string | null>(null)

  useEffect(() => {
    setPendingHref(null)
  }, [pathname])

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
  }, [activeUser?.id, activeUser?.userType, activeUser?.role, activeUser?.fullName, activeUser?.isVerified, activeUser?.kycStatus, activeUser?.listingCount, pathname, savedMode])

  // Immediate authoritative badge from canonical viewer across SSR and client renders
  const roleBadge = useMemo(() => {
    if (!activeUser) return 'Loading mode...'
    return viewer.shellBadge
  }, [activeUser, viewer.shellBadge])

  // Resolve baseNav dynamically based on canonical viewer object
  const nav = useMemo(() => {
    let items = [...DASHBOARD_NAV]
    if (['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(viewer.accountType)) {
      items = [
        items[0],
        { href: '/dashboard/listings', label: 'Listings', icon: <Package className="w-4 h-4" /> },
        items[1],
        { href: '/dashboard/payouts', label: 'Payouts', icon: <Wallet className="w-4 h-4" /> },
        ...items.slice(2),
      ]
    }
    if (['ADMIN', 'SUPER_ADMIN'].includes(viewer.accountType)) {
      items = [
        { href: '/admin', label: 'Control Center', icon: <Shield className="w-4 h-4" /> },
        ...items
      ]
    }
    return items
  }, [viewer.accountType])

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
              const isActive = (pendingHref ?? pathname) === item.href
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => {
                    if (item.href !== pathname) {
                      setPendingHref(item.href)
                    }
                  }}
                  className={cn(
                    'relative shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-medium transition-all min-h-[40px] active:scale-[0.98] duration-100 ease-in-out transform',
                    isActive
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
            {/* Notifications Bell */}
            <Link
              href="/notifications"
              prefetch={false}
              className="relative p-2 text-text-secondary hover:text-brand-500 hover:bg-surface-subtle rounded-full transition-colors flex items-center justify-center min-h-[40px] min-w-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5" />
              {notificationUnread > 0 && (
                <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-surface-base">
                  {notificationUnread > 9 ? '9+' : notificationUnread}
                </span>
              )}
            </Link>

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
