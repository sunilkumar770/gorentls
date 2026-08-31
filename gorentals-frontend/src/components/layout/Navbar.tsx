'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useChat } from '@/context/ChatContext';
import { useNotifications } from '@/hooks/useNotifications';
import { usePathname } from 'next/navigation';
import { useState, useRef, useEffect } from 'react';
import {
  Menu,
  X,
  Bell,
  MessageSquare,
  User,
  LayoutDashboard,
  Settings,
  LogOut,
  ShieldAlert,
  Compass,
  Store as StoreIcon,
  HelpCircle,
  PlusCircle,
  SunMoon,
  ChevronRight
} from 'lucide-react';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { Logo } from '@/components/ui/Logo';
import { cn } from '@/lib/utils';

export function Navbar() {
  const { user, logout, isLoading } = useAuth();
  const { totalUnread: chatUnread } = useChat();
  const { unreadCount: notificationUnread } = useNotifications(user?.id);
  const pathname = usePathname();

  const [scrolled, setScrolled] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);

  const accountMenuRef = useRef<HTMLDivElement>(null);

  // Handle Scroll state for glassy sticky header
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close menus on route change
  useEffect(() => {
    setAccountMenuOpen(false);
    setNavDrawerOpen(false);
  }, [pathname]);

  // Click outside listener for desktop account dropdown
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Routes where navbar should be hidden
  const hideNavbar = ['/login', '/signup', '/forgot-password'].includes(pathname);
  if (hideNavbar) return null;

  // Dashboard / Owner routes have dedicated DashboardNav
  const isDashboard = pathname.startsWith('/dashboard') || pathname.startsWith('/owner');
  if (isDashboard) return null;

  const initials =
    user?.fullName
      ?.split(' ')
      .map((w: string) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U';

  const userRole = (user?.role || 'RENTER').toLowerCase();
  const isOwner = user?.role === 'OWNER' || ['ADMIN', 'SUPER_ADMIN'].includes(user?.role || '');
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role || '');

  return (
    <>
      <nav
        className={cn(
          'fixed top-0 left-0 right-0 z-[100] transition-all duration-250',
          scrolled
            ? 'py-2.5 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md shadow-xs border-b border-slate-200/80 dark:border-slate-800'
            : 'py-3.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800'
        )}
      >
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            {/* ── 1. LEFT BRAND LOGO & DESKTOP NAV LINKS ───────────────────── */}
            <div className="flex items-center gap-6">
              <Link
                href="/"
                className="flex items-center justify-center rounded-xl p-1 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                aria-label="GoRentls Home"
              >
                <Logo textClassName="hidden xs:block text-slate-900 dark:text-white" />
              </Link>

              {/* Desktop Primary Nav Links */}
              <div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-slate-800">
                <NavLink href="/search" label="Browse" active={pathname.startsWith('/search')} />
                <NavLink href="/stores" label="Stores" active={pathname.startsWith('/stores')} />
                <NavLink href="/help" label="Help" active={pathname === '/help'} />
                {!isLoading && (
                  <>
                    {!user ? (
                      <NavLink
                        href="/signup?role=OWNER"
                        label="Become a Store Partner"
                        active={pathname === '/signup'}
                      />
                    ) : isOwner ? (
                      <NavLink
                        href="/create-listing"
                        label="+ List Item"
                        active={pathname === '/create-listing'}
                      />
                    ) : null}
                  </>
                )}
              </div>
            </div>

            {/* ── 2. RIGHT UTILITY & IDENTITY CONTROLS ─────────────────────── */}
            <div className="flex items-center gap-1.5 sm:gap-3">
              {/* Desktop Appearance Theme Toggle */}
              <div className="hidden lg:block">
                <ThemeToggle />
              </div>

              {!isLoading && (
                <>
                  {user ? (
                    <div className="flex items-center gap-1.5 sm:gap-2.5">
                      {/* Notifications Button */}
                      <Link
                        href="/notifications"
                        className="relative w-10 h-10 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        aria-label="Notifications"
                      >
                        <Bell className="w-5 h-5" />
                        {notificationUnread > 0 && (
                          <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-rose-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-xs">
                            {notificationUnread > 9 ? '9+' : notificationUnread}
                          </span>
                        )}
                      </Link>

                      {/* Messages Button */}
                      <Link
                        href="/dashboard/messages"
                        className="relative w-10 h-10 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        aria-label="Messages"
                      >
                        <MessageSquare className="w-5 h-5" />
                        {chatUnread > 0 && (
                          <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-indigo-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-xs">
                            {chatUnread > 9 ? '9+' : chatUnread}
                          </span>
                        )}
                      </Link>

                      {/* 👤 Account Avatar Trigger */}
                      <div className="relative" ref={accountMenuRef}>
                        <button
                          onClick={() => setAccountMenuOpen(!accountMenuOpen)}
                          className={cn(
                            'flex items-center gap-2 p-1 rounded-full border transition-all shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30',
                            accountMenuOpen
                              ? 'border-indigo-600 ring-2 ring-indigo-500/20'
                              : 'border-slate-200 dark:border-slate-700 hover:border-indigo-400 bg-slate-50 dark:bg-slate-800'
                          )}
                          aria-label="User Account Menu"
                        >
                          <div className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                            {initials}
                          </div>
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 pr-2 hidden lg:inline truncate max-w-[100px]">
                            {user.fullName?.split(' ')[0]}
                          </span>
                        </button>

                        {/* Desktop Account Dropdown Popover */}
                        {accountMenuOpen && (
                          <div className="hidden sm:block absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200/90 dark:border-slate-800 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                            {/* Profile Header */}
                            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 mb-1 flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
                                {initials}
                              </div>
                              <div className="truncate">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {user.fullName}
                                </p>
                                <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded-full inline-block mt-0.5">
                                  {userRole}
                                </span>
                              </div>
                            </div>

                            {/* Primary Action */}
                            <Link
                              href={isOwner ? '/owner' : '/dashboard'}
                              className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                              onClick={() => setAccountMenuOpen(false)}
                            >
                              <LayoutDashboard className="w-4 h-4 text-indigo-600" />
                              <span>{isOwner ? 'Owner Dashboard' : 'User Dashboard'}</span>
                            </Link>

                            {isAdmin && (
                              <Link
                                href="/admin"
                                className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition"
                                onClick={() => setAccountMenuOpen(false)}
                              >
                                <ShieldAlert className="w-4 h-4" />
                                <span>Control Center</span>
                              </Link>
                            )}

                            <Link
                              href="/dashboard/profile"
                              className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                              onClick={() => setAccountMenuOpen(false)}
                            >
                              <Settings className="w-4 h-4 text-slate-400" />
                              <span>Profile Settings</span>
                            </Link>

                            <div className="border-t border-slate-100 dark:border-slate-800 mt-1.5 pt-1.5">
                              <button
                                onClick={() => {
                                  logout();
                                  setAccountMenuOpen(false);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-2 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                              >
                                <LogOut className="w-4 h-4" />
                                <span>Sign out</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Guest Sign In / Get Started CTA */
                    <div className="flex items-center gap-2">
                      <Link
                        href="/login"
                        className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 transition"
                      >
                        Sign in
                      </Link>
                      <Link
                        href="/signup"
                        className="bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs sm:text-sm font-semibold px-4 py-2 rounded-full transition shadow-xs"
                      >
                        Get Started
                      </Link>
                    </div>
                  )}
                </>
              )}

              {/* ☰ Secondary Hamburger Menu Trigger (Public Site Nav) */}
              <button
                className="md:hidden w-10 h-10 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                onClick={() => setNavDrawerOpen(!navDrawerOpen)}
                aria-label="Toggle Navigation Drawer"
              >
                {navDrawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* ── 3. MOBILE ACCOUNT BOTTOM SHEET ──────────────────────────────── */}
      {accountMenuOpen && user && (
        <div className="sm:hidden fixed inset-0 z-[120] flex items-end bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-t-3xl p-6 space-y-6 shadow-2xl border-t border-slate-200 dark:border-slate-800 animate-in slide-in-from-bottom duration-250 max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Sheet Handle */}
            <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto" />

            {/* Profile Info Header */}
            <div className="flex items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="w-14 h-14 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xl shadow-md shrink-0">
                {initials}
              </div>
              <div className="truncate">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {user.fullName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 px-2 py-0.5 rounded-full inline-block mt-1">
                  Role: {userRole}
                </span>
              </div>
            </div>

            {/* Account Navigation Group */}
            <div className="space-y-1">
              <Link
                href={isOwner ? '/owner' : '/dashboard'}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 font-bold text-sm hover:bg-indigo-100 transition"
                onClick={() => setAccountMenuOpen(false)}
              >
                <div className="flex items-center gap-3">
                  <LayoutDashboard className="w-5 h-5 text-indigo-600" />
                  <span>{isOwner ? 'Owner Dashboard' : 'User Dashboard'}</span>
                </div>
                <ChevronRight className="w-4 h-4 text-indigo-400" />
              </Link>

              {isAdmin && (
                <Link
                  href="/admin"
                  className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-bold text-sm hover:bg-amber-100 transition"
                  onClick={() => setAccountMenuOpen(false)}
                >
                  <div className="flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                    <span>Control Center</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-amber-400" />
                </Link>
              )}

              <Link
                href="/dashboard/profile"
                className="w-full flex items-center justify-between p-3.5 rounded-2xl text-slate-700 dark:text-slate-200 font-semibold text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                onClick={() => setAccountMenuOpen(false)}
              >
                <div className="flex items-center gap-3">
                  <Settings className="w-5 h-5 text-slate-400" />
                  <span>Profile Settings</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </Link>
            </div>

            {/* Theme Toggle Row */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <SunMoon className="w-4 h-4 text-slate-400" />
                <span>Appearance Theme</span>
              </div>
              <ThemeToggle />
            </div>

            {/* Danger Sign Out CTA */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => {
                  logout();
                  setAccountMenuOpen(false);
                }}
                className="w-full py-3.5 flex items-center justify-center gap-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-bold text-sm hover:bg-rose-100 transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. MOBILE PUBLIC SITE NAVIGATION DRAWER ─────────────────────── */}
      {navDrawerOpen && (
        <div className="md:hidden fixed inset-0 top-[56px] z-[90] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md animate-in slide-in-from-top duration-250 overflow-y-auto border-t border-slate-200 dark:border-slate-800">
          <div className="p-6 space-y-6">
            <div className="space-y-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 mb-1">
                Explore Marketplace
              </p>
              <MobileNavLink
                href="/search"
                icon={<Compass className="w-5 h-5 text-indigo-600" />}
                label="Browse Rentals"
                active={pathname.startsWith('/search')}
                onClick={() => setNavDrawerOpen(false)}
              />
              <MobileNavLink
                href="/stores"
                icon={<StoreIcon className="w-5 h-5 text-indigo-600" />}
                label="Verified Stores"
                active={pathname.startsWith('/stores')}
                onClick={() => setNavDrawerOpen(false)}
              />
              <MobileNavLink
                href="/help"
                icon={<HelpCircle className="w-5 h-5 text-indigo-600" />}
                label="Help & FAQ"
                active={pathname === '/help'}
                onClick={() => setNavDrawerOpen(false)}
              />
              {!isLoading && (
                <>
                  {!user ? (
                    <MobileNavLink
                      href="/signup?role=OWNER"
                      icon={<PlusCircle className="w-5 h-5 text-indigo-600" />}
                      label="Become a Rental Store Owner"
                      active={pathname === '/signup'}
                      onClick={() => setNavDrawerOpen(false)}
                    />
                  ) : isOwner ? (
                    <MobileNavLink
                      href="/create-listing"
                      icon={<PlusCircle className="w-5 h-5 text-indigo-600" />}
                      label="Add New Listing"
                      active={pathname === '/create-listing'}
                      onClick={() => setNavDrawerOpen(false)}
                    />
                  ) : null}
                </>
              )}
            </div>

            {!user && (
              <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-3">
                <Link
                  href="/login"
                  className="w-full py-3 text-center text-sm font-bold text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-2xl hover:bg-slate-50 transition"
                  onClick={() => setNavDrawerOpen(false)}
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="w-full py-3 text-center text-sm font-bold text-white bg-indigo-600 rounded-2xl shadow-md hover:bg-indigo-700 transition"
                  onClick={() => setNavDrawerOpen(false)}
                >
                  Create Free Account
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function NavLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        'px-3.5 py-1.5 rounded-full text-xs font-semibold transition',
        active
          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-bold border border-indigo-200 dark:border-indigo-900'
          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
      )}
    >
      {label}
    </Link>
  );
}

function MobileNavLink({
  href,
  label,
  icon,
  active,
  onClick,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        'flex items-center gap-3.5 px-4 py-3 rounded-2xl text-sm font-semibold transition',
        active
          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 font-bold'
          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
      )}
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}
