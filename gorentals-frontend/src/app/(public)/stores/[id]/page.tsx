import type { Metadata } from 'next'
import StoreDetailPage from './StoreDetailClient'

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return {
    title: 'Store Details — Owner Profile & Listings',
    description:
      'View this verified rental store owner\'s profile, available listings, and rental policies on GoRentals.',
    alternates: {
      canonical: `/stores/${id}`,
    },
    openGraph: {
      title: 'Store Details — Owner Profile & Listings',
      description:
        'View this verified rental store owner\'s profile, available listings, and rental policies on GoRentals.',
      url: `/stores/${id}`,
    },
  };
}

export default function Page() {
  return <StoreDetailPage />
}
