// src/app/(dashboard)/components/DashboardNav.tsx
'use client'

import React, { useState, useEffect } from 'react'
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
import { resolveAccountType, resolveActiveMode, getShellRoleBadge } from '@/lib/roleResolver'
import {
  Home,
  ClipboardList,
  MessageSquare,
  User,
  Tags,
  ShieldCheck,
  Banknote,
  Store,
  Shield
} from 'lucide-react'

const RENTER_NAV = [
  { href: '/dashboard',           label: 'Overview',  icon: <Home className="w-4 h-4" /> },
  { href: '/dashboard/bookings',  label: 'Bookings',  icon: <ClipboardList className="w-4 h-4" /> },
  { href: '/dashboard/messages',  label: 'Messages',  icon: <MessageSquare className="w-4 h-4" /> },
  { href: '/dashboard/profile',   label: 'Profile',   icon: <User className="w-4 h-4" /> },
]

const OWNER_NAV = [
  { href: '/owner',               label: 'Overview',  icon: <Home className="w-4 h-4" /> },
  { href: '/owner/listings',      label: 'Listings',  icon: <Tags className="w-4 h-4" /> },
  { href: '/owner/bookings',      label: 'Bookings',  icon: <ClipboardList className="w-4 h-4" /> },
  { href: '/owner/kyc',           label: 'Verify Store', icon: <ShieldCheck className="w-4 h-4" /> },
  { href: '/owner/payouts',       label: 'Payouts',   icon: <Banknote className="w-4 h-4" /> },
  { href: '/dashboard/messages',  label: 'Messages',  icon: <MessageSquare className="w-4 h-4" /> },
  { href: '/owner/profile',       label: 'Store Profile', icon: <Store className="w-4 h-4" /> },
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
  const { logout } = useAuth()
  const { totalUnread: chatUnread } = useChat()
  const totalUnread = unreadMessages !== undefined ? unreadMessages : chatUnread
  const accountType = resolveAccountType(user.userType, user.role);
  const isOwner = accountType === 'OWNER' || ['ADMIN', 'SUPER_ADMIN'].includes(accountType);
  
  const [activeMode, setActiveMode] = useState<'renter' | 'owner'>(() => {
    if (pathname?.startsWith('/owner')) return 'owner';
    return isOwner ? 'owner' : 'renter';
  })

  useEffect(() => {
    if (pathname === '/owner' || pathname?.startsWith('/owner/')) {
      localStorage.setItem('dashboard_mode', 'owner')
      setActiveMode('owner')
    } else if (pathname === '/dashboard') {
      const savedMode = localStorage.getItem('dashboard_mode') as 'renter' | 'owner' | null
      if (savedMode) {
        setActiveMode(savedMode)
      } else {
        setActiveMode(isOwner ? 'owner' : 'renter')
      }
    } else {
      const savedMode = localStorage.getItem('dashboard_mode') as 'renter' | 'owner' | null
      if (savedMode) {
        setActiveMode(savedMode)
      } else {
        setActiveMode(isOwner ? 'owner' : 'renter')
      }
    }
  }, [pathname, isOwner])

  const roleBadgeText = getShellRoleBadge(accountType, pathname, activeMode);

  // Resolve baseNav dynamically based on current mode
  let baseNav = RENTER_NAV;
  if (isOwner) {
    if (activeMode === 'owner') {
      baseNav = OWNER_NAV;
    } else {
      baseNav = RENTER_NAV;
    }
  }

  if (['ADMIN', 'SUPER_ADMIN'].includes(user.role || '')) {
    baseNav = [
      { href: '/admin', label: 'Control Center', icon: <Shield className="w-4 h-4" /> },
      ...baseNav
    ];
  }
  
  const nav = [...baseNav];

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
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Avatar name={user.fullName} size="sm" />
              </div>
              <div className="hidden sm:block text-left">
                <div className="flex items-center gap-1">
                  <Typography variant="body-xs" className="font-bold text-text-primary leading-tight">
                    {(user?.fullName || 'User').split(' ')[0]}
                  </Typography>
                </div>
                <Typography variant="body-xs" className="leading-tight font-semibold text-brand-primary">
                  {roleBadgeText}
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
