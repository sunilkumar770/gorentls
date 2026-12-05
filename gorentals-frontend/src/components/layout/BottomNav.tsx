"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  LayoutDashboard, 
  Package, 
  CalendarCheck, 
  MessageCircle, 
  Bell, 
  User, 
  Search,
  Wallet
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useChat } from "@/context/ChatContext";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { buildViewer } from "@/lib/roleResolver";
import { useOwnerBookings } from "@/hooks/useBookings";
import { useUserRole } from "@/hooks/useUserRole";
import { useState, useEffect, useMemo } from "react";

export function BottomNav({
  unreadMessages,
  unreadNotifications,
  userRole
}: {
  unreadMessages?: number;
  unreadNotifications?: number;
  userRole?: string;
} = {}) {
  const pathname = usePathname();
  const { totalUnread: chatUnread } = useChat();
  const { user } = useAuth();
  const { isVerifiedOwner, isUnverifiedOwner, accountType } = useUserRole();
  const { unreadCount: notificationsUnread } = useNotifications(user?.id);

  const totalUnreadMessages = unreadMessages !== undefined ? unreadMessages : chatUnread;
  const totalUnreadNotifications = unreadNotifications !== undefined ? unreadNotifications : notificationsUnread;

  const [savedMode, setSavedMode] = useState<string | null>(null);
  useEffect(() => {
    try {
      setSavedMode(window.localStorage.getItem('dashboard_mode'));
    } catch {
      // ignore
    }
  }, [pathname]);

  const viewer = useMemo(() => {
    const overrideUser = userRole ? { ...user, role: userRole, userType: userRole } : user;
    return buildViewer(overrideUser, pathname, savedMode);
  }, [user, userRole, pathname, savedMode]);

  // Comprehensive owner context detection across viewer, role hook, layout prop, and route prefix
  const isOwnerContext = Boolean(
    viewer.isOwner ||
    isVerifiedOwner ||
    isUnverifiedOwner ||
    accountType === 'OWNER' ||
    accountType === 'ADMIN' ||
    accountType === 'SUPER_ADMIN' ||
    userRole === 'OWNER' ||
    pathname?.startsWith('/owner')
  );

  // Decoupled badge count: Only query owner bookings and subscribe to realtime when in owner context.
  // showToast: false prevents duplicate toast alerts with the bookings operations page.
  const { bookings: ownerBookings = [] } = useOwnerBookings({
    enabled: isOwnerContext,
    showToast: false,
  });

  const pendingBookingsCount = useMemo(() => {
    if (!isOwnerContext || !ownerBookings) return 0;
    try {
      return (ownerBookings || []).filter(b => 
        b.status === 'PENDING' || 
        b.status === 'PENDING_OWNER_REVIEW' || 
        b.bookingStatus === 'PENDING' || 
        b.bookingStatus === 'PENDING_OWNER_REVIEW'
      ).length;
    } catch (err) {
      console.warn('[BottomNav] Failed to compute pendingBookingsCount:', err);
      return 0;
    }
  }, [isOwnerContext, ownerBookings]);

  // On phone and tablet: owners have Overview, Bookings (/dashboard/bookings), Inbox, Alerts, Profile.
  // Search is replaced by Bookings so owners have direct access to their store booking operations and history.
  const navItems = isOwnerContext
    ? [
        { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
        { href: "/dashboard/bookings", label: "Bookings", icon: CalendarCheck, badge: pendingBookingsCount },
        { href: "/dashboard/messages", label: "Inbox", icon: MessageCircle, badge: totalUnreadMessages },
        { href: "/notifications", label: "Alerts", icon: Bell, badge: totalUnreadNotifications },
        { href: "/dashboard/profile", label: "Profile", icon: User },
      ]
    : [
        { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
        { href: "/search", label: "Search", icon: Search },
        { href: "/dashboard/messages", label: "Inbox", icon: MessageCircle, badge: totalUnreadMessages },
        { href: "/notifications", label: "Alerts", icon: Bell, badge: totalUnreadNotifications },
        { href: "/dashboard/profile", label: "Profile", icon: User },
      ];

  // Dedicated wizard flows and chat rooms with their own fixed mobile action bars / inputs:
  // 1. Suppress global BottomNav on KYC & verification wizard routes
  const isKycWizard =
    pathname?.startsWith('/dashboard/kyc') ||
    pathname?.startsWith('/owner/kyc') ||
    pathname?.startsWith('/owner/verification');
  
  // 2. Suppress inside active chat conversations
  const isChatConversation = Boolean(pathname?.match(/^\/dashboard\/messages\/[^/]+(?:\/)?$/));

  // 3. Dynamic keyboard focus listener on mobile viewports
  const [isInputFocused, setIsInputFocused] = useState(false);
  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        setIsInputFocused(true);
      }
    };
    const handleFocusOut = () => {
      if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
      setIsInputFocused(false);
    };

    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  if (isKycWizard || isChatConversation || isInputFocused) {
    return null;
  }

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-border-subtle bg-surface-base/95 backdrop-blur-md md:hidden shadow-lg pb-safe">
      <div className="flex h-16 items-center justify-around px-2">
        {navItems.map((item) => {
          const isActive =
            item.href === "/" || item.href === "/dashboard" || item.href === "/owner"
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={item.href === "/notifications" ? false : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1 text-xs font-semibold transition-all min-h-[44px] min-w-[48px] active:scale-[0.98] duration-100 ease-in-out transform",
                isActive
                  ? "text-brand-600 dark:text-brand-400 bg-brand-selected border border-brand-selected-border/30"
                  : "text-text-tertiary hover:text-text-primary hover:bg-surface-subtle"
              )}
              aria-label={item.badge && item.badge > 0 ? `${item.label}, ${item.badge} unread` : item.label}
            >
              <div className="relative">
                <item.icon
                  className={cn(
                    "h-[18px] w-[18px] transition-transform duration-200",
                    isActive ? "scale-110 fill-current text-brand-600 dark:text-brand-400" : ""
                  )}
                />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 bg-destructive text-white text-xs font-bold rounded-full min-w-[15px] h-4 flex items-center justify-center px-1 ring-2 ring-surface-base animate-in zoom-in-50 duration-200">
                    {item.badge > 9 ? "9+" : item.badge}
                  </span>
                )}
              </div>
              <span className={cn(isActive ? "text-brand-600 dark:text-brand-400 font-bold" : "")}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
      {/* iOS safe area */}
      <div className="h-[env(safe-area-inset-bottom)]" />
    </nav>
  );
}

