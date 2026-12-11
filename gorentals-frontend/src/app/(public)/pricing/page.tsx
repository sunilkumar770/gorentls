import type { Metadata } from 'next'
import PricingPage from './PricingClient'

export const metadata: Metadata = {
  title: 'Pricing — Transparent Charter Plans for Fleet Operators & Travelers',
  description:
    'Explore GoRentls pricing plans. List your travel fleet free, keep 100% of your charter rate with 0% operator commission, and secure bookings with an online advance token.',
  alternates: { canonical: 'https://www.gorentls.com/pricing' },
}

export default function Page() {
  return <PricingPage />
}
