import type { Metadata } from 'next'
import StoreDetailPage from './StoreDetailClient'

export const metadata: Metadata = {
  title: 'Store Details — Owner Profile & Listings',
  description:
    'View this verified rental store owner\u0027s profile, available listings, and rental policies on GoRentals.',
}

export default function Page() {
  return <StoreDetailPage />
}
