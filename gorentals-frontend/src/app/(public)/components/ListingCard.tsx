import Link from 'next/link'
import Image from 'next/image'
import { MapPin } from 'lucide-react'
import { getListing, getAvailability } from '@/services/listings'

interface Listing {
  id: string
  title: string
  images?: string[]
  pricePerDay: number
  location?: string
  category?: string
  condition?: string
  owner?: { fullName: string; isVerified?: boolean }
}

export function ListingCard({ item }: { item: Listing }) {
  const hasImage = item.images && item.images.length > 0
  const ownerInitial = item.owner?.fullName?.charAt(0)?.toUpperCase() ?? '?'

  const prefetchData = () => {
    getListing(item.id);
    getAvailability(item.id);
  }

  return (
    <Link
      href={`/listings/${item.id}`}
      onMouseEnter={prefetchData}
      className="group block rounded-xl border border-[#E2E8F0] bg-white overflow-hidden hover:shadow-lg hover:border-[#4f46e5]/30 transition-all duration-300"
    >
      {/* Image container */}
      <div className="relative aspect-[4/3] bg-[#f8f9ff] overflow-hidden">
        {hasImage ? (
          <Image
            src={item.images![0]}
            alt={item.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-[#0B1C30]/30">
            <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            <span className="text-xs font-medium">No photo</span>
          </div>
        )}

        {/* Verified badge — top-left with gold checkmark */}
        <div className="absolute top-3 left-3 flex items-center gap-1 bg-white/90 backdrop-blur-sm border border-[#E2E8F0] px-2 py-1 rounded-full shadow-sm">
          <span className="text-[#F59E0B] text-xs font-bold">✓</span>
          <span className="text-[10px] font-semibold text-[#0B1C30]/80 uppercase tracking-wide">
            Verified
          </span>
        </div>

        {/* Condition badge if present */}
        {item.condition && (
          <span className="absolute top-3 right-3 text-[10px] uppercase tracking-widest font-bold px-2 py-1 rounded-lg bg-black/40 text-white backdrop-blur-sm">
            {item.condition}
          </span>
        )}
      </div>

      {/* Card body */}
      <div className="p-4 space-y-3">
        {/* Title + price row */}
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold text-[#0B1C30] text-sm leading-snug line-clamp-2 flex-1 group-hover:text-[#4f46e5] transition-colors">
            {item.title}
          </h3>
          <div className="flex flex-col items-end shrink-0">
            <span className="font-bold text-[#4f46e5] text-base">
              ₹{item.pricePerDay.toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] font-medium text-[#0B1C30]/50 uppercase tracking-tight">/day</span>
          </div>
        </div>

        {/* Location + owner row */}
        <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
          <div className="flex items-center gap-1 text-[#0B1C30]/60 min-w-0">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="text-xs font-medium truncate">{item.location || 'Hyderabad'}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-2">
            <div className="w-6 h-6 rounded-full bg-[#4f46e5]/10 flex items-center justify-center text-[#4f46e5] text-xs font-bold">
              {ownerInitial}
            </div>
            <span className="text-xs font-medium text-[#0B1C30]/70 hidden sm:block">
              {item.owner?.fullName?.split(' ')[0] || 'Owner'}
            </span>
          </div>
        </div>
      </div>
    </Link>
  )
}
