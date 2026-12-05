"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, Bell } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";

interface MobileTopBarProps {
  title?: string;
  showBack?: boolean;
  rightAction?: React.ReactNode;
  isAuthenticated?: boolean;
}

export function MobileTopBar({ title: propTitle, showBack: propShowBack, rightAction, isAuthenticated }: MobileTopBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const { unreadCount: notificationsUnread } = useNotifications(user?.id);

  // Dynamically resolve title if not passed
  const getPageTitleFromPath = (path: string) => {
    if (path.includes('/dispute')) return 'Raise Dispute';
    if (path.includes('/return')) return 'Process Return';
    if (path.startsWith('/my-rentals')) return 'My Rentals';
    if (path.startsWith('/owner/listings')) return 'My Listings';
    if (path.startsWith('/owner/bookings')) return 'Bookings';
    if (path.startsWith('/owner/kyc')) return 'KYC Verification';
    if (path.startsWith('/owner/drafts')) return 'Drafts';
    if (path.startsWith('/owner')) return 'Dashboard';
    if (path.startsWith('/dashboard/bookings')) return 'Bookings';
    if (path.startsWith('/dashboard/messages')) return 'Messages';
    if (path.startsWith('/dashboard/profile')) return 'Profile';
    if (path.startsWith('/dashboard')) return 'Home';
    if (path.startsWith('/notifications')) return 'Alerts';
    return '';
  };

  const title = propTitle || getPageTitleFromPath(pathname);

  // Only show back button on sub-pages (not /owner, /dashboard root routes)
  const isRootPage = pathname === '/owner' || pathname === '/dashboard';
  const showBack = propShowBack !== undefined ? propShowBack : !isRootPage;

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      if (document.referrer && document.referrer.includes(window.location.host)) {
        router.back();
        return;
      }
    }
    
    // Fallback to safe parent routing
    if (pathname.startsWith('/my-rentals/')) {
      router.push('/my-rentals');
    } else if (pathname.startsWith('/owner/')) {
      router.push('/owner');
    } else if (pathname.startsWith('/dashboard/')) {
      router.push('/dashboard');
    } else {
      router.push('/dashboard');
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-background/95 backdrop-blur border-b border-border-subtle md:hidden">
      <div className="flex items-center justify-between h-14 px-4 relative">
        <div className="flex w-12 shrink-0 items-center z-10">
          {showBack ? (
            <button
              onClick={handleBack}
              className="p-2 -ml-2 text-text-secondary hover:text-text-primary hover:bg-surface-subtle rounded-full transition-all active:scale-90"
              aria-label="Back"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : (
            <Link href="/" aria-label="GoRentls Home" className="flex items-center">
              <Logo hideText size="sm" />
            </Link>
          )}
        </div>

        <h1 className="text-sm font-bold truncate absolute left-1/2 -translate-x-1/2 max-w-[55%] text-text-primary">
          {title}
        </h1>

        <div className="flex w-12 shrink-0 items-center justify-end z-10">
          {rightAction || ((isAuthenticated !== undefined ? isAuthenticated : !!user) && (
            <Link
              href="/notifications"
              prefetch={false}
              className="relative p-2 -mr-2 text-text-secondary hover:text-brand-500 transition-colors"
              aria-label="Notifications"
            >
              <Bell className="h-5 w-5" />
              {notificationsUnread > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-destructive text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-surface-base">
                  {notificationsUnread > 9 ? "9+" : notificationsUnread}
                </span>
              )}
            </Link>
          ))}
        </div>
      </div>
    </header>
  );
}

