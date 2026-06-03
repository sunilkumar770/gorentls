import type { Metadata } from 'next'
import { HeroSection } from './components/HeroSection'
import { CategoryGrid } from './components/CategoryGrid'
import { ListingGrid } from './components/ListingGrid'
import { TestimonialsSection } from './components/TestimonialsSection'
import { TrustBand } from './components/TrustBand'
import { OwnerCTABand } from './components/OwnerCTABand'
import { catalogClient } from '@/lib/server-catalog'

// ── SEO: Homepage Metadata ────────────────────────────────────────────
export const metadata: Metadata = {
  title: 'GoRentals India - Rent Cars, Bikes, Cameras & Event Gear',
  description:
    'India\'s premier peer-to-peer rental marketplace, available exclusively in India. Rent verified cars, bikes, cameras, and event equipment from trusted local owners. Secure escrow, zero deposits.',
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
  const { data, error } = await catalogClient
    .from('listings')
    .select(`
      id, title, images, price_per_day, location, category,
      owner:users(full_name)
    `)
    .eq('is_published', true)
    .eq('is_available', true)
    .order('created_at', { ascending: false })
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
      {/* ── Structured Data: Organization + WebSite ────────────── */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'GoRentls',
            url: 'https://www.gorentls.com',
            logo: 'https://www.gorentls.com/logo.png',
            description:
              'India\'s premier secure peer-to-peer rental marketplace network.',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Hyderabad',
              addressRegion: 'Telangana',
              addressCountry: 'IN'
            },
            contactPoint: {
              '@type': 'ContactPoint',
              contactType: 'customer support',
              email: 'support@gorentls.com',
            },
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'GoRentls',
            url: 'https://www.gorentls.com',
            potentialAction: {
              '@type': 'SearchAction',
              target: {
                '@type': 'EntryPoint',
                urlTemplate:
                  'https://www.gorentls.com/search?q={search_term_string}',
              },
              'query-input': 'required name=search_term_string',
            },
          }),
        }}
      />
      <HeroSection />
      <div className="space-y-4">
        <CategoryGrid />
        <ListingGrid listings={listings} />
        <TestimonialsSection />
        <TrustBand />
        <OwnerCTABand />
      </div>
    </main>
  )
}
