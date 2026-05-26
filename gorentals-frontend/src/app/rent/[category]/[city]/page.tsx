import { Metadata } from 'next'
import Link from 'next/link'
import { getListings } from '@/services/listings'
import { ListingGrid } from '@/app/(public)/components/ListingGrid'
import { CITIES, CATEGORIES } from '@/constants'

interface Props {
  params: Promise<{
    category: string
    city: string
  }>
}

// Generate static routes for all category + city combinations at build time (ISR optimization)
export async function generateStaticParams() {
  const params = []
  for (const cat of CATEGORIES) {
    for (const city of CITIES) {
      params.push({
        category: cat.value,
        city: city.toLowerCase()
      })
    }
  }
  return params
}

export async function generateMetadata({ params }: { params: Promise<{ category: string; city: string }> }): Promise<Metadata> {
  const { category, city: cityRaw } = await params;
  const cat = CATEGORIES.find(c => c.value === category.toLowerCase())?.label || category;
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1);

  const title = `Verified ${cat} Rental in ${city} | GoRentals`;
  const description = `Rent high-quality ${cat.toLowerCase()} in ${city} from verified local owners. Secure escrow payments, zero security deposits, and 24/7 client protection.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
    }
  }
}

export default async function LocalLandingPage({ params }: Props) {
  const { category, city: cityRaw } = await params;
  const catValue = category.toLowerCase()
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1)
  const catLabel = CATEGORIES.find(c => c.value === catValue)?.label || catValue

  // Fetch listings matching the city and category
  const rawListings = await getListings({
    category: catValue,
    city: city
  })

  // Map database listings to ListingGrid compatible items
  const listings = rawListings.map((item) => {
    const imagesArr = item.listing_images?.map(i => i.image_url) || []
    return {
      id: item.id,
      title: item.title,
      images: imagesArr,
      pricePerDay: item.price_per_day,
      location: item.location || undefined,
      category: item.category || undefined,
      condition: item.condition || undefined,
      owner: item.owner ? {
        fullName: item.owner.fullName,
        isVerified: item.owner.kycStatus === 'APPROVED'
      } : undefined
    }
  })

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://gorentals-frontend.vercel.app'
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": baseUrl
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": catLabel,
        "item": `${baseUrl}/search?category=${catValue}`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": city,
        "item": `${baseUrl}/rent/${catValue}/${cityRaw}`
      }
    ]
  }

  return (
    <div className="min-h-screen bg-surface-base pb-24 pt-20">
      <script 
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />

      {/* Breadcrumb Header */}
      <div className="bg-surface-lowest py-4 px-4 sm:px-6 lg:px-8 border-b border-border-subtle/10">
        <div className="max-w-7xl mx-auto flex items-center gap-3 text-caption font-semibold uppercase tracking-wider text-black dark:text-slate-400">
          <Link href="/" className="hover:text-brand-primary transition-colors">Home</Link>
          <span className="text-text-muted/40">/</span>
          <Link href={`/search?category=${catValue}`} className="hover:text-brand-primary transition-colors">{catLabel}</Link>
          <span className="text-text-muted/40">/</span>
          <span className="text-text-primary font-bold">{city}</span>
        </div>
      </div>

      {/* Localized Banner Header */}
      <section className="bg-surface-lowest py-14 px-4 sm:px-6 lg:px-8 border-b border-border-subtle/30 shadow-sm mb-12">
        <div className="max-w-7xl mx-auto text-center sm:text-left">
          <span className="text-xs font-bold text-brand-primary uppercase tracking-widest mb-3 block">PEER-TO-PEER EQUIPMENT RENTALS</span>
          <h1 className="text-4xl md:text-5xl font-black text-text-primary tracking-tight mb-4">
            Premium {catLabel} Rental in {city}
          </h1>
          <p className="text-text-secondary text-lg max-w-2xl leading-relaxed font-medium">
            Rent high-quality {catLabel.toLowerCase()} directly from verified local owners in {city}. Skip heavy deposits and enjoy safe escrow protection on every transaction.
          </p>
        </div>
      </section>

      {/* Listings Grid */}
      <ListingGrid 
        listings={listings} 
        emptyStateDescription={`GoRentals is growing fast in ${city}. We are expanding to bring peer-to-peer equipment rentals to ${city}.`}
      />
    </div>
  )
}
