import type { Metadata } from 'next'
import SearchPage from './SearchPageClient'

export const metadata: Metadata = {
  title: 'Search Rentals — Find Cars, Bikes, Cameras & Event Gear',
  description:
    'Search and discover verified rental listings near you on GoRentals. Filter by category, city, price range, and availability to find the perfect gear.',
  alternates: { canonical: 'https://www.gorentls.com/search' },
}

export default function Page() {
  return <SearchPage />
}
