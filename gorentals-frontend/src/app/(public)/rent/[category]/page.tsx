import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getListings as fetchListings } from '@/services/listings';
import { ListingGrid } from '@/app/(public)/components/ListingGrid';
import { CITIES } from '@/constants';
import { MapPin, Compass, ShieldCheck, HelpCircle } from 'lucide-react';
import { cache } from 'react';

// Wrap listings query in React cache to deduplicate fetches between metadata and render phase
const getListings = cache(fetchListings);

const WHITELISTED_CATEGORIES: Record<
  string,
  { label: string; dbCategory: string; desc: string; keywords: string[] }
> = {
  cars: {
    label: 'Cars',
    dbCategory: 'cars',
    desc: 'Rent high-quality commercial hatchbacks, sedans, and SUVs directly from verified fleet operators and agencies. Available self-drive and with commercial driver.',
    keywords: ['car rental hyderabad', 'commercial car hire', 'outstation car rental', 'suv rental india']
  },
  bikes: {
    label: 'Bikes',
    dbCategory: 'bikes',
    desc: 'Rent verified motorcycles, cruisers, and scooters from local fleet operators. Rent-a-motorcycle licensed commercial bikes for city rides and road trips.',
    keywords: ['bike rental hyderabad', 'rent a cruiser bike', 'two wheeler rental india']
  },
  vans: {
    label: 'Vans & Multi-Utility Vehicles',
    dbCategory: 'vans',
    desc: 'Charter 9-11 seater multi-utility passenger vans for family vacations and corporate team transit with verified commercial drivers.',
    keywords: ['van rental hyderabad', '9 seater van hire', 'tempo van charter']
  },
  'tempo-travellers': {
    label: 'Tempo Travellers',
    dbCategory: 'tempo_travellers',
    desc: 'Charter 12 to 26 seater luxury Maharaja tempo travellers with AC, pushback seats, and verified commercial drivers for tourist pilgrimages and weddings.',
    keywords: ['tempo traveller hire hyderabad', '12 seater tempo traveller', '17 seater tempo traveller', 'luxury tempo traveller']
  },
  tempo_travellers: {
    label: 'Tempo Travellers',
    dbCategory: 'tempo_travellers',
    desc: 'Charter 12 to 26 seater luxury Maharaja tempo travellers with AC, pushback seats, and verified commercial drivers for tourist pilgrimages and weddings.',
    keywords: ['tempo traveller hire hyderabad', '12 seater tempo traveller', '17 seater tempo traveller', 'luxury tempo traveller']
  },
  'mini-buses': {
    label: 'Mini Buses',
    dbCategory: 'mini_buses',
    desc: 'Hire 27 to 35 seater commercial mini buses for group excursions, corporate events, and regional travel tours across India.',
    keywords: ['mini bus rental hyderabad', '28 seater bus hire', 'tourist mini bus charter']
  },
  mini_buses: {
    label: 'Mini Buses',
    dbCategory: 'mini_buses',
    desc: 'Hire 27 to 35 seater commercial mini buses for group excursions, corporate events, and regional travel tours across India.',
    keywords: ['mini bus rental hyderabad', '28 seater bus hire', 'tourist mini bus charter']
  },
  buses: {
    label: 'Tourist Buses',
    dbCategory: 'buses',
    desc: 'Charter 36 to 55 seater luxury AC Volvo and BharatBenz tourist coaches with All India Tourist Permits (AITP) for major group travel.',
    keywords: ['bus rental hyderabad', 'tourist bus booking', 'volvo bus charter', '50 seater bus rental']
  }
};

interface Props {
  params: Promise<{
    category: string;
  }>;
}

export async function generateStaticParams() {
  return Object.keys(WHITELISTED_CATEGORIES).map(cat => ({
    category: cat
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category: catRaw } = await params;
  const slug = catRaw.toLowerCase();
  const config = WHITELISTED_CATEGORIES[slug];

  if (!config) {
    return {
      title: 'Category Not Found',
      description: 'The requested category does not exist.',
      robots: { index: false, follow: false }
    };
  }

  const title = `Premium P2P ${config.label} Rentals Online`;
  const description = config.desc;

  return {
    title,
    description,
    keywords: config.keywords,
    alternates: {
      canonical: `/rent/${slug}`
    },
    openGraph: {
      title,
      description,
      url: `/rent/${slug}`,
      type: 'website'
    }
  };
}

export default async function CategoryHubPage({ params }: Props) {
  const { category: catRaw } = await params;
  const slug = catRaw.toLowerCase();
  const config = WHITELISTED_CATEGORIES[slug];

  if (!config) {
    notFound();
  }

  // Fetch listings for this category across all cities
  const rawListings = await getListings({
    category: config.dbCategory
  });

  // Map to listing grid standard DTOs
  const listings = rawListings.map(item => {
    const imagesArr = item.listing_images?.map(i => i.image_url) || [];
    return {
      id: item.id,
      title: item.title,
      images: imagesArr,
      pricePerDay: item.price_per_day,
      location: item.location || undefined,
      category: item.category || undefined,
      condition: item.condition || undefined,
      owner: item.owner
        ? {
            fullName: item.owner.fullName,
            isVerified: item.owner.kycStatus === 'APPROVED',
          }
        : undefined,
    };
  });

  const baseUrl = 'https://www.gorentls.com';
  const canonicalUrl = `${baseUrl}/rent/${slug}`;

  // Breadcrumbs schema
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
        "name": config.label,
        "item": canonicalUrl
      }
    ]
  };

  // ItemList schema
  const itemListSchema = listings.length > 0 ? {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "itemListElement": listings.map((item, idx) => ({
      "@type": "ListItem",
      "position": idx + 1,
      "url": `${baseUrl}/listings/${item.id}`,
      "name": item.title
    }))
  } : null;

  // Render 10 active cities from constant lists
  const activeCities = [
    'Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Chennai',
    'Pune', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Surat'
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-24 pt-20">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema).replace(/</g, '\\u003c') }}
      />
      {itemListSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListSchema).replace(/</g, '\\u003c') }}
        />
      )}

      {/* Breadcrumb Header Nav (Visible HTML) */}
      <nav aria-label="Breadcrumb" className="bg-[var(--bg-card)] py-4 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)]">
        <ol className="max-w-7xl mx-auto flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <li>
            <Link href="/" className="hover:text-[var(--primary)] transition-colors">Home</Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-[var(--text)] font-bold">{config.label}</li>
        </ol>
      </nav>

      {/* Hub Hero */}
      <section className="bg-[var(--bg-card)] py-14 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)] shadow-sm mb-12">
        <div className="max-w-7xl mx-auto text-center sm:text-left">
          <span className="text-xs font-bold text-[var(--primary)] uppercase tracking-widest mb-3 block">PEER-TO-PEER MARKETPLACE</span>
          <h1 className="text-4xl md:text-5xl font-display font-black text-[var(--text)] tracking-tight mb-4 animate-fade-in">
            Premium {config.label} Rentals
          </h1>
          <p className="text-[var(--text-muted)] text-lg max-w-2xl leading-relaxed font-medium">
            {config.desc}
          </p>
        </div>
      </section>

      {/* Internal Location Matrix links grid (Crawl Path Resolution) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-16">
        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-[var(--r-xl)] p-8">
          <div className="flex items-center gap-2.5 mb-6">
            <Compass className="w-5 h-5 text-[var(--primary)]" />
            <h2 className="text-xl font-display font-bold text-[var(--text)]">Rent by Location</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {activeCities.map(city => (
              <Link
                key={city}
                href={`/rent/${slug}/${city.toLowerCase()}`}
                className="flex items-center gap-2 p-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--primary)] hover:border-[var(--primary)]/30 hover:bg-[var(--primary-light)]/10 transition-all group"
              >
                <MapPin className="w-4 h-4 text-[var(--text-faint)] group-hover:text-[var(--primary)] shrink-0" />
                <span className="truncate">{city}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Category Listings */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-12">
        <div className="flex items-center gap-2 mb-6">
          <ShieldCheck className="w-5 h-5 text-[var(--primary)]" />
          <h2 className="text-xl font-display font-bold text-[var(--text)]">Verified Available Listings</h2>
        </div>
      </div>
      <ListingGrid
        listings={listings}
        emptyStateDescription={`We are currently onboarding operators for ${config.label}. Register as an owner to start listing your fleet!`}
      />
    </div>
  );
}
