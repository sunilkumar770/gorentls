'use client'

import Link from 'next/link'

const CATEGORIES = [
  { slug: 'cameras',  label: 'Cameras',  icon: '📷' },
  { slug: 'laptops',  label: 'Laptops',  icon: '💻' },
  { slug: 'drones',   label: 'Drones',   icon: '🚁' },
  { slug: 'tools',    label: 'Tools',    icon: '🔧' },
  { slug: 'gaming',   label: 'Gaming',   icon: '🎮' },
  { slug: 'camping',  label: 'Camping',  icon: '⛺' },
  { slug: 'vehicles', label: 'Vehicles', icon: '🚗' },
  { slug: 'music',    label: 'Music',    icon: '🎸' },
]

export function CategoryGrid() {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <h2 className="text-headline-md font-semibold text-[#0B1C30] mb-5">
        Explore categories
      </h2>

      {/* Horizontal scroll chips on mobile, wrapping grid on desktop */}
      <div className="flex gap-3 overflow-x-auto scrollbar-hide pb-2 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {CATEGORIES.map((cat) => (
          <Link
            key={cat.slug}
            href={`/search?category=${cat.slug}`}
            className="flex flex-col items-center gap-2 px-4 py-3 min-w-[100px] rounded-xl bg-white border border-[#E2E8F0] hover:border-[#4f46e5] hover:shadow-md transition-all group shrink-0 text-center"
          >
            <span className="text-2xl group-hover:scale-110 transition-transform duration-200">
              {cat.icon}
            </span>
            <span className="text-xs font-semibold text-[#0B1C30]/70 group-hover:text-[#4f46e5] transition-colors leading-tight whitespace-nowrap">
              {cat.label}
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}
