import type { Metadata } from 'next'
import PricingPage from './PricingClient'

export const metadata: Metadata = {
  title: 'Pricing — Transparent Rental Plans for Owners & Renters',
  description:
    'Explore GoRentls pricing plans. List your first item free, enjoy 100% refundable security deposits held in escrow, and transparent 0% owner commission rates for peer-to-peer rentals.',
  alternates: { canonical: 'https://www.gorentls.com/pricing' },
}

export default function Page() {
  return <PricingPage />
}
