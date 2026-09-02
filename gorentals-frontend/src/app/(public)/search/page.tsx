import type { Metadata } from 'next'
import SearchPage from './SearchPageClient'

export const metadata: Metadata = {
  title: 'Find a Rental Store Near Me — Cars, Bikes, Cameras & Gear',
  description:
    'Search verified rental stores near you on GoRentls. Find self-drive cars, superbikes, cameras, and event equipment with instant escrow booking and 100% refundable deposits.',
  alternates: { canonical: 'https://www.gorentls.com/search' },
}

export default function Page() {
  return <SearchPage />
}
