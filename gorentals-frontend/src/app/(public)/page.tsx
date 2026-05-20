import { HeroSection } from './components/HeroSection'
import { CategoryGrid } from './components/CategoryGrid'
import { ListingGrid } from './components/ListingGrid'
import { TrustBand } from './components/TrustBand'
import { OwnerCTABand } from './components/OwnerCTABand'
import { catalogClient } from '@/lib/server-catalog'

// ISR: Serve from Vercel Edge CDN for 60s without hitting Supabase
export const revalidate = 60

interface Listing {
  id: string
  title: string
  images: string[] | null
  price_per_day: number
  location: string | null
  category: string | null
  condition: string | null
  owner: {
    full_name: string | null
    is_verified: boolean | null
  } | null
}

async function getPublishedListings(): Promise<Listing[]> {
  const { data, error } = await catalogClient
    .from('listings')
    .select(`
      id, title, images, price_per_day, location, category, condition,
      owner:users(full_name, is_verified)
    `)
    .eq('is_published', true)
    .eq('is_available', true)
    .order('created_at', { ascending: false })
    .limit(12)

  if (error) {
    console.error('[HomePage] Catalog fetch failed:', error)
    return []
  }

  return (data as any[])?.map((item) => ({
    ...item,
    owner: Array.isArray(item.owner) ? item.owner[0] : item.owner,
  })) || []
}

export default async function HomePage() {
  const listings = await getPublishedListings()

  return (
    <main className="min-h-screen bg-surface-base">
      <HeroSection />
      <div className="space-y-4">
        <CategoryGrid />
        <ListingGrid listings={listings} />
        <TrustBand />
        <OwnerCTABand />
      </div>
    </main>
  )
}
