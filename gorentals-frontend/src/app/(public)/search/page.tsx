import type { Metadata } from 'next'
import SearchPage from './SearchPageClient'

export const metadata: Metadata = {
  title: 'Find Travel Vehicles Near Me — Cars, Bikes, Vans, Tempo Travellers & Buses',
  description:
    'Search verified travel vehicle fleet operators near you on GoRentls. Find commercial cars, bikes, vans, tempo travellers, and luxury buses for travel and tourism.',
  alternates: { canonical: 'https://www.gorentls.com/search' },
}

export default function Page() {
  return <SearchPage />
}
