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

const RENTER_NAV = [
  { href: '/dashboard',           label: 'Overview',  icon: '🏠' },
  { href: '/dashboard/bookings',  label: 'Bookings',  icon: '📋' },
  { href: '/dashboard/messages',  label: 'Messages',  icon: '💬' },
  { href: '/dashboard/profile',   label: 'Profile',   icon: '👤' },
]

const OWNER_NAV = [
  { href: '/owner',               label: 'Listings',  icon: '🏠' },
  { href: '/owner/listings',      label: 'Listings',  icon: '🏷️' },
  { href: '/owner/bookings',      label: 'Bookings',  icon: '📋' },
  { href: '/owner/kyc',           label: 'Verify Store', icon: '🛡️' },
  { href: '/owner/payouts',       label: 'Payouts',   icon: '💰' },
  { href: '/dashboard/messages',  label: 'Messages',  icon: '💬' },
  { href: '/dashboard/profile',   label: 'Profile',   icon: '👤' },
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
  const isOwner = user.role === 'OWNER' || ['ADMIN', 'SUPER_ADMIN'].includes(user.role || '');
  
  const [activeMode, setActiveMode] = useState<'renter' | 'owner'>('renter')

  useEffect(() => {
    if (pathname.startsWith('/owner')) {
      localStorage.setItem('dashboard_mode', 'owner')
      setActiveMode('owner')
    } else if (pathname === '/dashboard') {
      localStorage.setItem('dashboard_mode', 'renter')
      setActiveMode('renter')
    } else {
      const savedMode = localStorage.getItem('dashboard_mode') as 'renter' | 'owner' | null
      if (savedMode) {
        setActiveMode(savedMode)
      } else {
        setActiveMode(isOwner ? 'owner' : 'renter')
      }
    }
  }, [pathname, isOwner])

  const handleSwitchRole = async (e: React.MouseEvent<HTMLAnchorElement>, label: string, href: string) => {
    if (label.startsWith('Switch to')) {
      e.preventDefault();
      const targetRole = label.includes('Owner') ? 'owner' : 'renter';
      try {
        await fetch('/api/auth/switch-role', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: targetRole }),
        });
      } catch (err) {
        console.error('Role switch failed:', err);
      }
      window.location.href = href;
    }
  };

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
      { href: '/admin', label: 'Control Center', icon: '🛡️' },
      ...baseNav
    ];
  }
  
  let nav = [...baseNav];

  // Append View Switcher for Owners
  if (isOwner) {
    if (activeMode === 'owner') {
      nav = [...nav, { href: '/dashboard?mode=renter', label: 'Switch to Renter', icon: '🔄' }];
    } else {
      nav = [...nav, { href: '/owner', label: 'Switch to Owner', icon: '🔄' }];
    }
  }

  return (
    <nav className="border-b border-border-subtle bg-surface-base sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Logo />

          {/* Nav items — horizontal on desktop */}
          <div className="hidden md:flex items-center gap-1 overflow-x-auto scrollbar-hide max-w-[45%] lg:max-w-[60%] xl:max-w-none flex-nowrap shrink-0">
            {nav.map((item) => {
              const isMessages = item.label === 'Messages'
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={(e) => handleSwitchRole(e, item.label, item.href)}
                  className={cn(
                    'relative shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-medium transition-all min-h-[40px] active:scale-[0.98] duration-100 ease-in-out transform',
                    pathname === item.href
                      ? 'bg-brand-selected text-brand-600 border border-brand-selected-border/30'
                      : 'text-text-secondary hover:bg-surface-subtle hover:text-text-primary'
                  )}
                >
                  <span className="text-base" aria-hidden="true">{item.icon}</span>
                  {item.label}
                  {isMessages && totalUnread > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-surface-base">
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
                <Typography variant="body-xs" className="capitalize leading-tight">
                  {(user.role || 'RENTER').toLowerCase()}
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

        {/* Mobile bottom nav */}
        <div className="md:hidden flex items-center gap-1.5 pb-2 overflow-x-auto scrollbar-hide -mx-4 px-4 sm:-mx-6 sm:px-6 scroll-smooth flex-nowrap">
          {nav.map((item) => {
            const isMessages = item.label === 'Messages'
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={(e) => handleSwitchRole(e, item.label, item.href)}
                className={cn(
                  'relative shrink-0 flex flex-col items-center gap-0.5 px-4 py-2 rounded-full text-[10px] font-bold transition-all min-h-[44px] justify-center active:scale-[0.98] duration-100 ease-in-out transform',
                  pathname === item.href
                    ? 'bg-brand-selected text-brand-600 border border-brand-selected-border/30'
                    : 'text-text-tertiary hover:text-text-primary hover:bg-surface-subtle'
                )}
              >
                <span className="text-base" aria-hidden="true">{item.icon}</span>
                {item.label === 'Switch to Renter' ? 'Renter Mode' :
                 item.label === 'Switch to Owner' ? 'Owner Mode' :
                 item.label === 'Verify Store' ? 'Verify' :
                 item.label}
                {isMessages && totalUnread > 0 && (
                  <span className="absolute top-1 right-2 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-surface-base">
                    {totalUnread > 9 ? '9+' : totalUnread}
                  </span>
                )}
              </Link>
            )
          })}
        </div>
      </div>
    </nav>
  )
}
