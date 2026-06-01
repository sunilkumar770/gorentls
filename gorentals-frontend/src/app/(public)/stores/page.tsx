import type { Metadata } from 'next'
import StoresPage from './StoresClient'

export const metadata: Metadata = {
  title: 'Rental Stores — Browse Verified Local Owners',
  description:
    'Discover verified rental store owners on GoRentals. Browse KYC-verified profiles, view their listed inventory, ratings, and rental policies.',
  alternates: { canonical: 'https://www.gorentls.com/stores' },
}

export default function Page() {
  return <StoresPage />
}
