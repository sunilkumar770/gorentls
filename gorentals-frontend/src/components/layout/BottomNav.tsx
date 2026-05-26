"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Search, MessageSquare, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { useChat } from "@/context/ChatContext";
import { useAuth } from "@/hooks/useAuth";

export function BottomNav({
  unreadMessages,
  unreadNotifications
}: {
  unreadMessages?: number;
  unreadNotifications?: number;
} = {}) {
  const pathname = usePathname();
  const { totalUnread: chatUnread } = useChat();
  const { user } = useAuth();

  const totalUnread = unreadMessages !== undefined ? unreadMessages : chatUnread;

  const isOwner = user?.role === "OWNER";

  // Role-aware nav items — all routes verified to exist
  const navItems = [
    {
      href: isOwner ? "/owner" : "/dashboard",
      label: "Overview",
      icon: Home,
    },
    {
      href: "/search",
      label: "Search",
      icon: Search,
    },
    {
      href: "/dashboard/messages",
      label: "Inbox",
      icon: MessageSquare,
    },
    {
      href: "/dashboard/profile",
      label: "Profile",
      icon: User,
    },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-border-subtle bg-surface-base/95 backdrop-blur-md md:hidden shadow-lg">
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
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 rounded-full px-5 py-1.5 text-[10px] font-semibold transition-all min-h-[44px] min-w-[52px] active:scale-[0.98] duration-100 ease-in-out transform",
                isActive
                  ? "text-brand-600 dark:text-brand-400 bg-brand-selected border border-brand-selected-border/30"
                  : "text-text-tertiary hover:text-text-primary hover:bg-surface-subtle"
              )}
              aria-label={item.label}
            >
              <item.icon
                className={cn(
                  "h-5 w-5 transition-transform duration-200",
                  isActive ? "scale-110 fill-current text-brand-600 dark:text-brand-400" : ""
                )}
              />
              {item.label === "Inbox" && totalUnread > 0 && (
                <span className="absolute top-1 right-2 h-4 w-4 rounded-full bg-status-error-text text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-surface-base">
                  {totalUnread > 9 ? "9+" : totalUnread}
                </span>
              )}
              <span className={cn(isActive ? "text-brand-600 dark:text-brand-400" : "")}>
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
