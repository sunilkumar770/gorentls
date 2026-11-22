import { cache, Suspense } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getListing as fetchListing, getAvailability as fetchAvailability } from '@/services/listings';
import ListingDetailClient from './ListingDetailClient';

export const preferredRegion = 'bom1'; // Pin serverless execution to Mumbai (Asia-Pacific)
export const maxDuration = 15;        // Prevent long server execution hangs


const getListing = cache(fetchListing);
const getAvailability = cache(fetchAvailability);

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const listing = await getListing(id);
  if (!listing || listing.status === 'deleted') {
    return {
      title: 'Item Not Found',
      description: 'The requested rental item could not be found.',
      robots: { index: false, follow: false },
    };
  }

  const isOffline = listing.status === 'archived' || listing.is_bookable === false;
  const title = `Rent ${listing.title}`;
  const description = listing.description 
    ? listing.description.slice(0, 155) + (listing.description.length > 155 ? '...' : '')
    : `Rent ${listing.title} from verified local owners on GoRentls. Fast, secure, and 100% refundable security deposit options.`;

  const images = listing.listing_images?.length > 0 
    ? [listing.listing_images[0].image_url] 
    : ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=900&q=85'];

  return {
    title,
    description,
    alternates: {
      canonical: `/listings/${id}`,
    },
    openGraph: {
      title,
      description,
      url: `/listings/${id}`,
      images: images.map(url => ({ url })),
    },
    ...(isOffline ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function ListingDetailPage({ params }: Props) {
  const { id } = await params;
  const [listing, availability] = await Promise.all([
    getListing(id),
    getAvailability(id),
  ]);

  if (!listing || listing.status === 'deleted') {
    notFound();
  }

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://gorentals-frontend.vercel.app';
  const images = listing.listing_images?.length > 0 
    ? listing.listing_images.map(img => img.image_url) 
    : [];

  const productSchema = {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": listing.title,
    "image": images,
    "description": listing.description || `Rent ${listing.title} from verified local owners on GoRentls.`,
    "offers": {
      "@type": "Offer",
      "price": listing.price_per_day,
      "priceCurrency": "INR",
      "priceValidUntil": new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      "availability": listing.is_available !== false ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      "url": `${baseUrl}/listings/${listing.id}`
    }
  };

  return (
    <>
      <script 
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema).replace(/</g, '\\u003c') }}
      />
      <Suspense fallback={null}>
        <ListingDetailClient 
          initialListing={listing} 
          initialBlockedRanges={availability.blockedRanges} 
          launchMode={process.env.LAUNCH_MODE || 'ENQUIRY_ONLY'}
        />
      </Suspense>
    </>
  );
}
