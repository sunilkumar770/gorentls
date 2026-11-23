import type { Metadata } from 'next'
import { HeroSection } from './components/HeroSection'
import { CategoryGrid } from './components/CategoryGrid'
import { ListingGrid } from './components/ListingGrid'
import { TestimonialsSection } from './components/TestimonialsSection'
import { TrustBand } from './components/TrustBand'
import { OwnerCTABand } from './components/OwnerCTABand'
import { supabase } from '@/lib/supabase'

// ── SEO: Homepage Metadata ────────────────────────────────────────────
export const metadata: Metadata = {
  title: {
    absolute: 'Rent Travel Vehicles in India — Cars, Bikes, Vans, Tempo Travellers & Buses | GoRentls',
  },
  description:
    'India\'s dedicated marketplace for travel agencies and tourists. Rent verified commercial cars, bikes, vans, tempo travellers, and buses with trusted drivers or self-drive.',
  alternates: { canonical: 'https://www.gorentls.com' },
}

// ISR: Serve from Vercel Edge CDN for 60s without hitting Supabase
export const revalidate = 60

interface Listing {
  id: string
  title: string
  images?: string[]
  pricePerDay: number
  location?: string
  category?: string
  owner?: {
    fullName: string
    isVerified?: boolean
  }
}

async function getPublishedListings(): Promise<Listing[]> {
  const { data, error } = await supabase
    .from('listings')
    .select(`
      id, title, images, price_per_day, location, category,
      owner:users(full_name)
    `)
    .eq('is_published', true)
    .eq('is_available', true)
    .neq('status', 'draft')
    .neq('status', 'archived')
    .neq('status', 'deleted')
    .neq('is_bookable', false)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(12)

  if (error) {
    console.error('[HomePage] Catalog fetch failed:', error)
    return []
  }

  return (data as any[])?.map((item) => {
    const ownerData = Array.isArray(item.owner) ? item.owner[0] : item.owner
    
    let imagesArr: string[] = []
    if (Array.isArray(item.images)) {
      imagesArr = item.images
    } else if (typeof item.images === 'string') {
      try {
        imagesArr = JSON.parse(item.images)
      } catch {
        imagesArr = []
      }
    }

    return {
      id: item.id,
      title: item.title,
      images: imagesArr,
      pricePerDay: Number(item.price_per_day || 0),
      location: item.location || undefined,
      category: item.category || undefined,
      owner: ownerData ? {
        fullName: ownerData.full_name || 'GoRentls User',
        isVerified: false,
      } : undefined
    }
  }) || []
}

export default async function HomePage() {
  const listings = await getPublishedListings()

  return (
    <main className="min-h-screen bg-surface-base">
      <HeroSection />
      <div className="space-y-8 md:space-y-12">
        <CategoryGrid />
        <ListingGrid listings={listings} />
        <TestimonialsSection />
        <TrustBand />
        <OwnerCTABand />
      </div>
    </main>
  )
}
