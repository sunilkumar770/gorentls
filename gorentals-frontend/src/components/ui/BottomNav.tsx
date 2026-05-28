'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Compass, MessageSquare, DollarSign, User } from 'lucide-react'

const NAV_ITEMS = [
  { href: '/',                  label: 'Explore', icon: Compass       },
  { href: '/dashboard/messages', label: 'Inbox',   icon: MessageSquare },
  { href: '/owner',              label: 'Earn',    icon: DollarSign    },
  { href: '/dashboard/profile',  label: 'Profile', icon: User          },
]

export function BottomNav() {
  const pathname = usePathname()

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 h-16 bg-white border-t border-[#E2E8F0] rounded-t-xl shadow-lg safe-bottom">
      <div className="flex items-stretch h-full">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          // Mark active if exact match OR starts with href (for nested routes), except root
          const isActive =
            href === '/' ? pathname === '/' : pathname.startsWith(href)

          return (
            <Link
              key={href}
              href={href}
              className={`flex-1 flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                isActive
                  ? 'text-[#4f46e5]'
                  : 'text-[#0B1C30]/40 hover:text-[#4f46e5]/70'
              }`}
            >
              <Icon
                className={`w-5 h-5 transition-all ${
                  isActive ? 'stroke-[2.5]' : 'stroke-[1.8]'
                }`}
              />
              <span
                className={`text-[10px] font-semibold uppercase tracking-wide leading-none ${
                  isActive ? 'text-[#4f46e5]' : 'text-[#0B1C30]/40'
                }`}
              >
                {label}
              </span>
              {/* Active indicator dot */}
              {isActive && (
                <span className="absolute bottom-1.5 w-1 h-1 bg-[#4f46e5] rounded-full" />
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
