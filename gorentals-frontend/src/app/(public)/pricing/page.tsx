import type { Metadata } from 'next'
import PricingPage from './PricingClient'

export const metadata: Metadata = {
  title: 'Pricing — Transparent Rental Plans for Owners & Renters',
  description:
    'Explore GoRentals pricing plans. List your first item free, enjoy zero security deposits, secure escrow payments, and transparent commission rates for peer-to-peer rentals.',
  alternates: { canonical: 'https://www.gorentls.com/pricing' },
}

export default function Page() {
  return <PricingPage />
}
